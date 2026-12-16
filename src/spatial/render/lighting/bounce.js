import { Matrix4, UnsignedByteType } from 'three'
import { IGN } from '../../../render/shaders/common.js'
import { Stage, imageTarget } from './pass.js'

// The volume carries the room-scale solution, including hidden surfaces.
// Trace a short extra bounce for current direct illumination (the hand
// light, a moving gate, lit furniture). No recursion through the history.
const trace = /* glsl */ `
precision highp float;
precision highp int;
in vec2 vUv;
layout(location=0) out vec4 returnDepth;
layout(location=1) out vec4 normalGuide;
uniform highp sampler2D sceneLinear,depthMap,normals,material,history,previousGuide;
uniform mat4 invProjection,projection,eyeToWorld,priorClip;
uniform float reuse,rotation;
uniform int rays,steps;
${IGN}
float viewZ(float value){
  return 1./(invProjection[2].w*(value*2.-1.)+invProjection[3].w);
}
vec3 gatherRay(vec3 start,vec3 ray,float offset) {
  vec3 samplePoint;
  vec2 uv;
  float lastT=.0;
  for(int i=0;i<14;i++){
    if(i==steps)break;
    float k=(float(i)+.26+.74*offset)/float(steps);
    float t=.033+k*(.48+k*3.21);
    samplePoint=start+ray*t;
    if(samplePoint.z>=-.06)break;
    vec4 clip=projection*vec4(samplePoint,1.);
    uv=.5+.5*clip.xy/clip.w;
    if(any(lessThanEqual(uv,vec2(.0)))||any(greaterThanEqual(uv,vec2(1.))))break;
    float z=viewZ(textureLod(depthMap,uv,0.).r);
    float gap=-samplePoint.z-z;
    if(gap>.0) {
      // Do not tunnel through the first occluder to find a brighter one.
      if(gap>.118+t*.32)return vec3(0.);
      float hi=t;
      for(int j=0;j<3;j++){
        float mid=(hi+lastT)*.5;
        samplePoint=start+ray*mid;
        clip=projection*vec4(samplePoint,1.);
        uv=.5+.5*clip.xy/clip.w;
        z=viewZ(textureLod(depthMap,uv,0.).r);
        if(-samplePoint.z>z)hi=mid;else lastT=mid;
      }
      float contact=1.-smoothstep(.042,.18+t*.042,abs(-samplePoint.z-z));
      vec3 n=textureLod(normals,uv,0.).rgb*2.-1.;
      float visible=smoothstep(.08,.52,-dot(n,ray));
      vec2 border=smoothstep(vec2(0.),vec2(.042),min(uv,1.-uv));
      vec4 m=textureLod(material,uv,0.);
      // Emitting surfaces are already accounted for by the light lists.
      float incident=m.a>.1?.0:sqrt(clamp(m.r,0.,1.));
      if(visible*incident<=.0)return vec3(0.);
      vec3 light=textureLod(sceneLinear,uv,.0).rgb;
      light/=1.+dot(light,vec3(.17,.53,.1));
      return light*(visible*contact*border.x*border.y*incident*(1.-smoothstep(.42,3.62,t)));
    }
    lastT=t;
  }
  return vec3(0.);
}
void main(){
  float depth=textureLod(depthMap,vUv,0.).x;
  vec4 q=invProjection*vec4(vUv*2.-1.,depth*2.-1.,1.);
  vec3 p=q.xyz/q.w;
  vec3 n=normalize(textureLod(normals,vUv,0.).xyz*2.-1.);
  vec3 worldNormal=mat3(eyeToWorld)*n;
  float light=dot(textureLod(sceneLinear,vUv,0.).rgb,vec3(.213,.715,.072));
  float guide=clamp(.59+.084*log2(.004+light),0.,1.);
  normalGuide=vec4(worldNormal*.5+.5,guide);
  returnDepth=vec4(0.,0.,0.,-p.z);
  if(p.z< -25.||depth>=.999999||textureLod(material,vUv,0.).a>.1)return;
  vec3 tangent=normalize(cross(n,abs(n.y)>.94?vec3(1.,0.,0.):vec3(0.,1.,0.)));
  vec3 bitangent=cross(n,tangent);
  float seq=fract(ign(gl_FragCoord.xy)+rotation);
  float stepJitter=fract(ign(gl_FragCoord.yx+41.)+rotation*.73);
  vec3 origin=p+n*(.012-.0016*p.z);
  vec3 sum=vec3(0.);
  for(int i=0;i<10;i++){
    if(i>=rays)break;
    float az=6.2831853*(seq+float(i)*.61803399);
    float u=(float(i)+stepJitter)/float(rays);
    vec3 hemisphere=sqrt(u)*(tangent*cos(az)+bitangent*sin(az))+sqrt(1.-u)*n;
    sum+=gatherRay(origin,hemisphere,seq);
  }
  sum*=1./float(rays);
  if(reuse>0.) {
    vec4 prev=priorClip*eyeToWorld*vec4(p,1.);
    vec2 st=.5+.5*prev.xy/max(.001,prev.w);
    if(prev.w>.03&&all(greaterThan(st,vec2(.0)))&&all(lessThan(st,vec2(1.)))){
      vec4 old=textureLod(history,st,0.);
      vec4 g=textureLod(previousGuide,st,0.);
      float zWeight=1.-smoothstep(.009,.051+.013*prev.w,abs(prev.w-old.w));
      float sameNormal=smoothstep(.77,.96,dot(worldNormal,g.xyz*2.-1.));
      float agreement=1.-smoothstep(.018,.11,abs(guide-g.a));
      // Fast changes (e.g. a moving flashlight) must not leave a stain.
      vec3 guard=vec3(.087)+sum*.88;
      sum=mix(sum,clamp(old.rgb,sum-guard,sum+guard),reuse*zWeight*sameNormal*agreement);
    }
  }
  returnDepth.rgb=sum;
}`

const reconstruct = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 filtered;
uniform highp sampler2D current,guide;
void main(){
  vec4 middle=textureLod(current,vUv,0.);
  vec3 normal=textureLod(guide,vUv,0.).xyz*2.-1.;
  vec2 dim=vec2(textureSize(current,0));
  vec3 sum=vec3(0.);
  float total=0.;
  for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){
    float r2=float(i*i+j*j);
    if(r2>5.)continue;
    vec2 st=vUv+vec2(i,j)/dim;
    vec4 neighbour=textureLod(current,st,0.);
    vec3 axis=textureLod(guide,st,0.).xyz*2.-1.;
    float depth=abs(neighbour.w-middle.w);
    float w=exp(-.24*r2-depth/(.046+.023*middle.w))*smoothstep(.62,.95,dot(axis,normal));
    sum+=neighbour.rgb*w;
    total+=w;
  }
  filtered=vec4(sum/max(.001,total),middle.a);
}`

export function bounceBudget(s, hdr) {
  if (!hdr || !['high', 'ultra'].includes(s.aoQuality)) return { divisor: 1, rays: 0, steps: 0 }
  if (s.preset === 'cinematic') return { divisor: 2, rays: 8, steps: 14 }
  return s.aoQuality === 'ultra' ? { divisor: 3, rays: 5, steps: 10 } : { divisor: 4, rays: 3, steps: 7 }
}
export class Bounce {
  constructor(camera, buffer, hdr) {
    this.hdr = hdr
    this.history = [imageTarget(true, 2), imageTarget(true, 2)]
    for (const pair of this.history) pair.textures[1].type = UnsignedByteType
    this.output = imageTarget(true)
    this.trace = new Stage(trace, {
      sceneLinear: buffer.texture,
      depthMap: buffer.depthTexture,
      normals: buffer.textures[1],
      material: buffer.textures[2],
      eyeToWorld: camera.matrixWorld,
      projection: camera.projectionMatrix,
      invProjection: camera.projectionMatrixInverse,
      priorClip: new Matrix4(),
      rotation: 0,
      reuse: 0,
      rays: 0,
      steps: 0,
      history: null,
      previousGuide: null,
    })
    this.filter = new Stage(reconstruct, { current: null, guide: null })
    this.width = this.height = 1
    this.divisor = 1
    this.enabled = false
    this.reset()
  }
  configure(s) {
    const { divisor, rays, steps } = bounceBudget(s, this.hdr)
    this.enabled = rays > 0
    this.divisor = divisor
    this.trace.u.rays.value = rays
    this.trace.u.steps.value = steps
    this.resize(this.width, this.height)
  }
  reset() {
    this.last = null
    this.ping = 0
    this.sequence = 0
  }
  resize(width, height) {
    this.width = width
    this.height = height
    const w = this.enabled ? Math.ceil(width / this.divisor) : 1,
      h = this.enabled ? Math.ceil(height / this.divisor) : 1
    if (w === this.output.width && h === this.output.height) return
    for (const rt of [...this.history, this.output]) rt.setSize(w, h)
    this.reset()
  }
  render(renderer, camera, time, amount, torch) {
    if (!this.enabled) return
    const r = this.history[this.ping],
      w = this.history[1 - this.ping]
    const u = this.trace.u
    const valid =
      this.last !== null &&
      time >= this.last &&
      time - this.last < 0.34 &&
      Math.abs(amount - this.amount) < 0.026 &&
      torch === this.torch
    u.reuse.value = valid ? (torch ? 0.57 : 0.84) : 0
    u.history.value = valid ? r.texture : null
    u.previousGuide.value = valid ? r.textures[1] : null
    u.rotation.value = (this.sequence * 0.754877666) % 1
    this.sequence = (this.sequence + 1) % 256
    this.trace.run(renderer, w)
    u.priorClip.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.filter.u.current.value = w.texture
    this.filter.u.guide.value = w.textures[1]
    this.filter.run(renderer, this.output)
    this.ping = 1 - this.ping
    this.last = time
    this.amount = amount
    this.torch = torch
  }
  dispose() {
    for (const handle of [...this.history, this.output, this.trace, this.filter]) handle.dispose()
  }
}
