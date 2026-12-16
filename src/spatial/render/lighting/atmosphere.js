import { solarGLSL } from './sunlight.js'
import { Color, Vector2, Vector4 } from 'three'
import { IGN } from '../../../render/shaders/common.js'
import { visibilityGLSL } from './illumination.js'
import { Stage, imageTarget } from './pass.js'

const scatter = /* glsl */ `
 precision highp float;
 precision highp int;
 in vec2 vUv;
 out vec4 result;
 ${visibilityGLSL}
 ${IGN}
 ${solarGLSL}
 uniform mat4 invProj,eyeToWorld;
 uniform vec3 eye,skyColor,sun,sunDir;
 uniform sampler2D depthMap;
 uniform vec4 mediumParams;
 uniform vec4 opening[6];
 uniform vec2 openingInfo[6];
 uniform float clock,shaftGain;
 uniform int taps,openCount,lightCount;
 uniform int contributors[8];

 float phaseTerm(float a,float g) {
   float v=max(.015,1.+g*g-2.*a*g);
   return min(3.6,(1.-g*g)/(v*sqrt(v)));
 }
 float visibility(int id, vec3 d, float r, vec4 col){
   vec3 f=cubeFace(d);
   if(col.w<0.)return coarseShadow(id,d,r,f,.85,false);
   float z=cubeRead(cubeTile(col.w,f.z,liveLayout),(f.xy*.5+.5)*liveLayout.x);
   return step(length(d)-.012,z);
 }
 vec3 sampleMedium(vec3 p,vec3 ray,float t) {
   vec3 c=vec3(0.);
   if(torchPower>.01&&t<13.)c+=vec3(1.,.945,.81)*torchPower*beamInAir(p)*.0025/(1.+.18*t*t);
   if(sunTexel>0.)c+=sun*sunAt(p)*phaseTerm(dot(ray,sunDir),mediumParams.w)*.023;
   for(int k=0;k<8;k++){
     if(k>=lightCount)break;
     int id=contributors[k];
     vec4 l=lamp(id,0);
     vec3 d=p-l.xyz;
     float dd=dot(d,d);
     if(dd>=l.w*l.w)continue;
     vec4 col=lamp(id,1);
     float a=1.-dd/(l.w*l.w);
     vec3 unitDirection=d*inversesqrt(dd+.001);
     float align=phaseTerm(-dot(unitDirection,ray),mediumParams.w);
     vec4 spot=lamp(id,4);
     if(spot.w>=0.)a*=smoothstep(spot.w,mix(spot.w,1.,.45),dot(unitDirection,spot.xyz));
     a*=mix(1.,max(0.,-unitDirection.y),lamp(id,3).x);
     if(a<=.001)continue;
     float seen=visibility(id,d,l.w,col)*actorShade(p,-unitDirection,sqrt(dd));
     c+=min(vec3(4.),col.rgb*(a*a*seen*align*.0071/(dd+.38)));
   }
   for(int i=0;i<6;i++){
     if(i>=openCount)break;
     vec3 d=opening[i].xyz-p;
     if(d.y<0.||d.y>openingInfo[i].x)continue;
     bool follow=opening[i].w<0.;
     float width=follow?.116+d.y*focus.w:opening[i].w*(1.+.056*d.y);
     vec2 off=d.xz+(follow?focus.xy*d.y:vec2(0.));
     float r=dot(off,off)/(width*width);
     if(r>1.)continue;
     int source=int(openingInfo[i].y);
     vec3 colour=skyColor;
     if(source>=0){
       vec4 l=lamp(source,0),rgb=lamp(source,1);
       vec3 v=l.xyz-p;
       if(length(v)>.16){
         float occ=visibility(source,-v,l.w,rgb)*actorShade(p,normalize(v),length(v));
         colour=mix(skyColor,rgb.rgb/max(.01,max(rgb.r,max(rgb.g,rgb.b))),follow?.69:.23)*occ*lamp(source,3).y;
       }
     }
     float rim=1.-smoothstep(.01,1.,r);
     float floorFade=1.-smoothstep(.66,1.,d.y/openingInfo[i].x);
     c+=colour*rim*floorFade*(follow?1.93:shaftGain);
   }
   return c;
 }
 void main(){
   float depth=textureLod(depthMap,vUv,0.).x;
   vec4 point=invProj*vec4(vUv*2.-1.,depth*2.-1.,1.);
   vec3 dir=mat3(eyeToWorld)*(point.xyz/point.w);
   float dist=length(dir);
   vec3 ray=dir/max(.001,dist);
   float end=min(38.,dist);
   float jitter=ign(gl_FragCoord.xy);
   float travel=0.;
   vec3 illumination=vec3(0.);
   for(int i=0;i<32;i++){
     if(i>=taps)break;
     float fraction=(float(i)+1.)/float(taps);
     float next=end*fraction*(.31+.69*fraction);
     float t=mix(travel,next,.08+.84*jitter);
     vec3 p=eye+t*ray;
     float drift=.54*sin(dot(p,vec3(.77,.18,.42))+clock*.159)+.46*cos(p.y*1.94-p.z*.27-clock*.201);
     float haze=mediumParams.x*(1.+mediumParams.y*drift*.51);
     float transmittance=exp(-mediumParams.z*t);
     illumination+=sampleMedium(p,ray,t)*(next-travel)*haze*transmittance;
     travel=next;
   }
   result=vec4(illumination,min(1.,dist/48.));
 }
`

export class Scattering {
  constructor(camera, buffer, hdr, profile) {
    this.target = imageTarget(hdr)
    this.width = this.height = 1
    this.sourceSet = new Int32Array(8)
    this.pass = new Stage(scatter, {
      depthMap: buffer.depthTexture,
      invProj: camera.projectionMatrixInverse,
      eyeToWorld: camera.matrixWorld,
      eye: camera.position,
      clock: 0,
      shaftGain: profile.shaftGain ?? 0.82,
      skyColor: new Color(profile.skyTint),
      mediumParams: new Vector4(...profile.air),
      openCount: 0,
      opening: Array.from({ length: 6 }, () => new Vector4()),
      openingInfo: Array.from({ length: 6 }, () => new Vector2()),
      taps: 16,
      lightCount: 0,
      contributors: this.sourceSet,
    })
  }
  attach(common) {
    for (const k of [
      'cellTable',
      'cellExtent',
      'cellBase',
      'emitters',
      'bakedShadow',
      'bakedLayout',
      'liveLayout',
      'shadowAtlas',
      'shadowQuality',
      'torchClip',
      'torchPower',
      'torchOrigin',
      'torchMap',
      'torchQuality',
      'torchTexel',
      'sunMap',
      'sunTexel',
      'sunClip',
      'sunTile',
      'sunDir',
      'sun',
      'actorOccluder',
      'actorCount',
      'actorCapsules',
      'amount',
      'focus',
    ])
      this.pass.u[k] = common[k]
  }
  configure(s) {
    this.resolution = s.volResolution
    this.taps = { off: 0, low: 6, medium: 10, high: 14, ultra: 20 }[s.volQuality] ?? 14
    this.pass.u.taps.value = s.preset === 'cinematic' ? 30 : this.taps
    this.lights = { off: 0, low: 2, medium: 3, high: 5, ultra: 8 }[s.volQuality] ?? 5
    this.resize(this.width, this.height)
  }
  resize(w, h) {
    this.width = w
    this.height = h
    const scale = this.resolution === 'half' || (this.resolution !== 'quarter' && h < 1000) ? 0.5 : 0.25
    this.target.setSize(Math.ceil(w * scale), Math.ceil(h * scale))
  }
  render(renderer, lamps, shafts, time) {
    if (!this.taps) return
    const u = this.pass.u
    u.clock.value = time
    let count = 0
    for (const l of lamps.ranked) {
      if (l.energy < 0.005) continue
      this.sourceSet[count++] = l.index
      if (count === this.lights) break
    }
    u.lightCount.value = count
    const n = Math.min(shafts.length, 6)
    u.openCount.value = n
    for (let i = 0; i < n; i++) {
      const s = shafts[i]
      u.opening.value[i].set(...s.p, s.follow ? -s.radius : s.radius)
      u.openingInfo.value[i].set(s.height, s.source)
    }
    this.pass.run(renderer, this.target)
  }
  dispose() {
    this.pass.dispose()
    this.target.dispose()
  }
}
