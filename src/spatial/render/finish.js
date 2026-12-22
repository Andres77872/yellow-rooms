import {
  Color,
  DepthTexture,
  HalfFloatType,
  LinearMipmapLinearFilter,
  NearestFilter,
  UnsignedByteType,
  Vector2,
  Vector3,
  WebGLRenderTarget,
} from 'three'
import { imageTarget, Stage } from './lighting/pass.js'
import { CameraPass } from './lighting/camera.js'
import { TemporalCamera } from './lighting/temporal.js'
import { Bounce } from './lighting/bounce.js'
import { Bloom } from './lighting/bloom.js'
import { Occlusion } from './lighting/contact.js'
import { Scattering } from './lighting/atmosphere.js'

import { cloudGLSL, shaftGLSL, skyGLSL } from './lighting/sky.js'

const composite = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 frag;
uniform highp sampler2D bounced,receiver;
uniform float localBounce;
uniform sampler2D picture,depthMap,normals,sourceInfo,ao,contact,fogLight,glareSmall,glareWide,glareTail;
uniform mat4 invProjection, projection, eyeToWorld;
uniform vec2 resolution;
uniform float time,density,doAO,bloom,reflection,danger,fade,rain,volumeCount,turn;
uniform vec3 sky,horizon,haze,sun,sunDir,bloomWeights,stratum;
vec3 viewPos(vec2 uv) {
  vec4 clip=invProjection*vec4(uv*2.-1.,texture(depthMap,uv).r*2.-1.,1.);
  return clip.xyz/clip.w;
}
float hash(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));}
${cloudGLSL}
${skyGLSL}
${shaftGLSL}
float showers(vec2 coord,float rate){
  vec2 cell=vec2(coord.x-coord.y*.114,coord.y+time*rate);
  cell.y+=hash(vec2(floor(cell.x),rate))*71.;
  float random=hash(floor(cell/vec2(1.,36.))+rate);
  float y=fract(cell.y/36.);
  return smoothstep(.988,1.,random)*y*y;
}
vec3 reflections(vec3 p,vec3 n,float rough,vec3 fallback,float jitter) {
  vec3 r=reflect(normalize(p),n);
  vec3 origin=p+n*.042;
  // A shorter first step retains narrow highlights where a column
  // meets a wet tile. Both tiers cover the same distance in metres.
  bool fine=reflection>1.5;
  float t=fine?.047+jitter*.028:.083+jitter*.067;
  float prev=0.;
  int steps=fine?60:34;
  for(int i=0;i<steps;i++){
    vec3 q=origin+r*t;
    if(q.z>-.08) break;
    vec4 projected=projection*vec4(q,1.);
    vec2 xy=.5+.5*projected.xy/projected.w;
    if(any(lessThan(xy,vec2(.001))) || any(greaterThan(xy,vec2(.999)))) break;
    float gap=viewPos(xy).z-q.z;
    if(gap>0. && gap<.16+t*.155) {
      float hi=t;
      vec2 hitUV=xy;
      int refine=fine?6:4;
      for(int j=0;j<refine;j++) {
        float mid=(prev+hi)*.5;
        q=origin+r*mid;
        projected=projection*vec4(q,1.);
        xy=.5+.5*projected.xy/projected.w;
        if(viewPos(xy).z>q.z) { hi=mid; hitUV=xy; } else prev=mid;
      }
      // The last midpoint can lie on the far side of a silhouette.
      // Read the last confirmed hit, never the background behind it.
      vec2 edge=smoothstep(vec2(0.),vec2(.085),min(hitUV,1.-hitUV));
      float lod=clamp((rough-.1)*7.+log2(1.+hi)*.28,0.,5.);
      vec3 hit=textureLod(picture,hitUV,lod).rgb;
      return mix(fallback,hit,edge.x*edge.y*(1.-smoothstep(16.,35.,hi)));
    }
    prev=t;
    t=fine?t*1.082+.026:t*1.148+.05;
  }
  return fallback;
}

vec3 airAt(vec2 uv,float depth){
  vec2 dim=vec2(textureSize(fogLight,0));
  vec2 q=uv*dim-.5, texel=floor(q)+.5;
  vec2 f=fract(q);
  vec3 sum=vec3(0.);
  float total=0.;
  float d=min(depth,48.);
  for(int i=0;i<4;i++){
    vec2 a=vec2(i%2,i/2);
    vec2 w=mix(1.-f,f,a);
    vec4 p=texture(fogLight,(texel+a)/dim);
    float delta=abs(p.a*48.-d);
    float confidence=1.-smoothstep(.04+.01*d,.34+.14*d,delta);
    float k=w.x*w.y*confidence;
    sum+=p.rgb*k;
    total+=k;
  }
  return sum/max(.021,total);
}
vec3 octNormal(vec2 q) {
  vec2 v=2.*q-1.;
  vec3 p=vec3(v,1.-abs(v.x)-abs(v.y));
  p.xy-=sign(p.xy)*max(-p.z,0.);
  return normalize(p);
}
void main(){
  vec2 tc=vUv;
  vec3 p=viewPos(tc);
  vec4 normal=texture(normals,tc);
  vec3 n=normal.rgb*2.-1.;
  vec3 ray=mat3(eyeToWorld)*normalize(p);
  vec4 color=textureLod(picture,tc,0.);
  vec3 c=color.rgb;
  float distanceToEye=length(p), noise=fract(hash(gl_FragCoord.xy)+turn);
  bool shaft=shaftLimits.y>shaftLimits.x;
  if(texture(depthMap,tc).r>=.999999) {
    c=shaft?haze:outside(eyeToWorld[3].xyz,ray);
  }else{
    vec4 info=texture(sourceInfo,tc);
    if(localBounce>.0 && info.a<.11&&p.z> -25.){
      vec4 b=textureLod(bounced,tc,0.);
      vec3 transfer=textureLod(receiver,tc,0.).rgb;
      float valid=1.-smoothstep(.035,.18-.04*p.z,abs(b.w+p.z));
      c+=localBounce*transfer*transfer*b.rgb*valid*(1.-smoothstep(16.,25.,-p.z));
    }
    if(doAO>.5 && info.a<.11){
      vec3 mask=texture(ao,tc).rgb;
      float contactMask=texture(contact,tc).b;
      vec3 bent=octNormal(mask.gb);
      float diffuseOpen=.82+.18*max(.0,dot(bent,n));
      // Corners block the light of the room. A lamp has its own shadows.
      float share=min(1.,info.a/.098);
      c*=mix(1.,clamp(mask.r*diffuseOpen,0.,1.),share)*contactMask;
    }
    if(reflection>.5 && normal.a>.03 && distanceToEye<42. && info.a<.11) {
      float f=pow(1.-clamp(dot(n,normalize(-p)),0.,1.),3.);
      float weight=normal.a*(.31+.63*f);
      if(normal.a>.985)weight=.92;
      vec3 env=reflections(p,n,color.a,mix(c,haze,.2),noise);
      c=mix(c,env,weight);
    }
    if(!shaft){
      float d=distanceToEye*density;
      c=mix(c,haze,1.-exp(-d*(.23+.34*d)));
    }
  }
  if(shaft)c=shaftAir(c,eyeToWorld[3].xyz,ray,distanceToEye);
  else c=stratifiedMist(c,eyeToWorld[3].xyz,ray,distanceToEye,stratum);
  if(volumeCount>.5)c+=airAt(tc,distanceToEye);
  if(bloom>.0){
    vec3 a=texture(glareSmall,tc).rgb;
    vec3 b=texture(glareWide,tc).rgb;
    vec3 d=texture(glareTail,tc).rgb;
    c+=bloom*(a*bloomWeights.x+b*bloomWeights.y+d*bloomWeights.z);
  }
  if(rain>0.) {
    float wet=showers(gl_FragCoord.xy,1260.)+.41*showers(gl_FragCoord.xy*1.9,880.);
    c+=(vec3(.035,.046,.063)+c*.33)*rain*wet*smoothstep(.3,5.,distanceToEye);
  }
  c+=vec3(.18,.007,.003)*danger*pow(length(tc-.5),2.);
  frag=vec4(max(c*fade,vec3(0.)),color.a);
}`
const duplicate = /* glsl */ `
precision highp float;
uniform highp sampler2D picture;
out vec4 frag;
void main(){frag=texelFetch(picture,ivec2(gl_FragCoord.xy),0);}`
// Blend along high-contrast silhouettes only. Work on the graded frame so
// the bright HDR bulbs cannot broaden the edge of an unlit handrail.
const antialias = `
precision highp float;
in vec2 vUv;
#define tc vUv
out vec4 frag;
uniform sampler2D graded;
uniform vec2 resolution;
float luma(vec3 c){return dot(c,vec3(.299,.587,.114));}
void main(){
  vec2 d=1./resolution;
  vec3 center=texture(graded,tc).rgb;
  float a=luma(texture(graded,tc-d).rgb);
  float b=luma(texture(graded,tc+vec2(d.x,-d.y)).rgb);
  float c=luma(texture(graded,tc+vec2(-d.x,d.y)).rgb);
  float e=luma(texture(graded,tc+d).rgb);
  float lo=min(luma(center),min(min(a,b),min(c,e)));
  float hi=max(luma(center),max(max(a,b),max(c,e)));
  if(hi-lo<max(.047,hi*.085)){ frag=vec4(center,1.);return; }
  vec2 line=vec2((c+e)-(a+b),(a+c)-(b+e));
  float damping=max(.008,(a+b+c+e)*.03125);
  line=clamp(line/(min(abs(line.x),abs(line.y))+damping),-7.,7.)*d;
  vec3 first=(texture(graded,tc-line*.167).rgb+texture(graded,tc+line*.167).rgb)*.5;
  vec3 second=first*.5+(texture(graded,tc-line*.5).rgb+texture(graded,tc+line*.5).rgb)*.25;
  float l=luma(second);
  frag=vec4(l<lo || l>hi?first:second,1.);
}`

export class Finish {
  constructor(renderer, camera, climate, profile) {
    this.hdr = renderer.extensions.has('EXT_color_buffer_float')
    this.profile = profile
    this.buffer = new WebGLRenderTarget(1, 1, {
      count: 4,
      type: this.hdr ? HalfFloatType : UnsignedByteType,
      depthTexture: new DepthTexture(1, 1),
    })
    this.buffer.texture.generateMipmaps = true
    this.buffer.texture.minFilter = LinearMipmapLinearFilter
    // R = direct fraction, GB = octahedral key direction, A = class.
    const key = this.buffer.textures[2]
    key.type = UnsignedByteType
    key.minFilter = key.magFilter = NearestFilter
    this.buffer.textures[3].type = UnsignedByteType
    this.bounce = new Bounce(camera, this.buffer, this.hdr)
    this.radiance = imageTarget(this.hdr)
    this.temporal = new TemporalCamera(camera, this.buffer, this.radiance, this.hdr)
    this.graded = imageTarget()
    this.occlusion = new Occlusion(camera, this.buffer)
    this.lens = new CameraPass(this.buffer, this.hdr, profile, climate.exposure ?? 1)
    this.glare = new Bloom(this.hdr, this.buffer)
    this.fog = new Scattering(camera, this.buffer, this.hdr, profile)
    this.film = new Stage(composite, {
      resolution: new Vector2(),
      time: 0,
      picture: this.buffer.texture,
      normals: this.buffer.textures[1],
      bounced: null,
      receiver: this.buffer.textures[3],
      localBounce: 0,
      depthMap: this.buffer.depthTexture,
      sourceInfo: key,
      ao: this.occlusion.resolved.texture,
      contact: this.occlusion.resolved.textures[1],
      fogLight: this.fog.target.texture,
      glareSmall: this.glare.bands[0].done.texture,
      glareWide: this.glare.bands[1].done.texture,
      glareTail: this.glare.bands[2].done.texture,
      bloomWeights: new Vector3(),
      invProjection: camera.projectionMatrixInverse,
      projection: camera.projectionMatrix,
      eyeToWorld: camera.matrixWorld,
      sky: new Color(climate.sky),
      haze: new Color(climate.fog),
      horizon: new Color(climate.horizon ?? climate.fog),
      stratum: new Vector3(...(climate.mist ?? [0, 0, 0])),
      shaftLimits: new Vector2(...(climate.shaftLimits ?? [0, 0])),
      density: profile.air[2],
      rain: climate.rain ?? 0,
      sun: new Color(climate.sun ?? 0).multiplyScalar(climate.sunPower ?? 1),
      sunDir: new Vector3(...(climate.direction ?? [1, 2, -1])).normalize(),
      doAO: 1,
      bloom: 1,
      grain: 0,
      reflection: 1,
      danger: 0,
      fade: 1,
      volumeCount: 6,
      turn: 0,
    })
    this.uniforms = this.film.u
    this.copy = new Stage(duplicate, { picture: null })
    this.edges = new Stage(antialias, {
      graded: this.graded.texture,
      resolution: this.uniforms.resolution.value,
    })
  }
  // The screen passes among the parts of the camera.
  get materials() {
    const { bounce, temporal, occlusion, lens, glare, fog, transmission } = this
    const parts = [this, bounce, temporal, occlusion, lens, glare, fog, transmission ?? {}]
    const stages = parts.flatMap((part) => Object.values(part)).filter((item) => item instanceof Stage)
    return [...stages.map((stage) => stage.quad.material), ...(lens.meter?.materials ?? [])]
  }
  configure(s) {
    this.lens.configure(s)
    this.bounce.configure(s)
    this.occlusion.configure(s)
    this.fog.configure(s)
    const u = this.uniforms,
      look = this.lens.look
    u.bounced.value = this.bounce.enabled ? this.bounce.output.texture : null
    u.localBounce.value = this.bounce.enabled ? 0.84 : 0
    u.volumeCount.value = this.fog.taps
    u.doAO.value = Number(this.occlusion.enabled)
    u.bloom.value = s.bloom ? this.profile.glow : 0
    u.bloomWeights.value.set(look.bloom, look.bloomWide, look.camera.bloomTail)
    const glossy = s.look !== 'classic' && s.reflectionQuality === 'high'
    u.reflection.value = glossy ? (s.preset === 'cinematic' ? 2 : 1) : 0
    u.grain.value = s.noise === 'always' ? 0.026 : 0
    this.temporal.configure(s, this.lens.camcorder)
    // The screen-space rain of the lower tiers would be averaged away.
    if (this.motes)
      this.motes.enabled =
        !!s.cameraFx &&
        (['high', 'ultra'].includes(s.volQuality) || (this.motes.rain && this.temporal.enabled))
    this.fxaa = !!s.fxaa && !this.lens.camcorder && !this.temporal.enabled
  }
  resize(w, h) {
    this.transmission?.resize(w, h)
    for (const rt of [this.buffer, this.radiance, this.graded]) rt.setSize(w, h)
    for (const stage of [this.occlusion, this.bounce, this.temporal, this.lens, this.glare, this.fog])
      stage.resize(w, h)
    this.uniforms.resolution.value.set(w, h)
  }
  render(renderer, scene, camera, lamps, shafts, time) {
    const u = this.uniforms
    u.time.value = time
    // Move the dither of reflections and lit air on every frame, so that the
    // temporal camera averages it. A fixed pattern would stay on the screen.
    u.turn.value = this.fog.pass.u.turn.value = this.temporal.enabled ? (this.temporal.sample * 0.618034) % 1 : 0
    renderer.setRenderTarget(this.buffer)
    renderer.render(scene, camera)
    if (this.transmission) {
      this.transmission.draw(renderer, scene, camera)
      const { behind, behindMovers } = this.temporal.resolve.u
      ;[behind.value, behindMovers.value] = this.transmission.frame.textures
    }
    this.bounce.render(renderer, camera, time, lamps.amount, lamps.uniforms.torchPower.value)
    this.occlusion.render(renderer, camera, this.buffer.height)
    if (u.bloom.value > 0) this.glare.render(renderer, this.lens.look)
    this.fog.render(renderer, lamps, shafts)
    this.film.run(renderer, this.radiance)
    const ldr = this.fxaa || this.lens.camcorder ? this.graded : null
    let sceneLinear = this.temporal.render(renderer, time, lamps.amount, lamps.uniforms.torchPower.value)
    const airborne = [this.drops, this.motes].filter((layer) => layer?.enabled)
    if (airborne.length) {
      // Drops and dust cross several pixels in a frame, and averaging would
      // erase them. Add them to a copy, because the history must stay clean.
      if (this.temporal.enabled) {
        this.copy.u.picture.value = sceneLinear
        this.copy.run(renderer, this.radiance)
        this.temporal.end()
      }
      for (const layer of airborne) layer.draw(renderer, camera, this.radiance)
      sceneLinear = this.radiance.texture
    }
    this.lens.render(renderer, sceneLinear, this.glare.pre.texture, ldr, time, u.grain.value, u.danger.value)
    if (this.fxaa) this.edges.run(renderer, null)
  }
  dispose() {
    this.transmission?.dispose()
    this.motes?.dispose()
    this.drops?.dispose()
    for (const obj of [
      this.buffer,
      this.radiance,
      this.graded,
      this.bounce,
      this.temporal,
      this.occlusion,
      this.lens,
      this.glare,
      this.fog,
      this.film,
      this.copy,
      this.edges,
    ])
      obj.dispose()
  }
}
