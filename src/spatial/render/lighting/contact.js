import { GTAO_FRAG } from '../../../render/shaders/gtao.js'
import { OCC_RESOLVE_FRAG } from '../../../render/shaders/occResolve.js'
import { DEPTH_PX, IGN } from '../../../render/shaders/common.js'
import { AO_TIERS, SHADOW_TIERS } from '../../../core/graphics.js'
import { Stage, imageTarget } from './pass.js'

// The dominant incident direction is already known after the forward
// pass. March the last few centimetres for small objects missed by the
// shadow atlas. Only darken the part of the signal owned by this source.
const trace = /* glsl */ `
 precision highp float;
 precision highp int;
 out vec4 result;
 uniform sampler2D tDepth,tKey;
 uniform mat4 uProjInverse,uProj;
 uniform int taps;
 uniform float uScale;
 ${DEPTH_PX}
 ${IGN}
 vec3 decode(vec2 uv) {
   vec2 v=2.*uv-1.;
   vec3 a=vec3(v,1.-abs(v.x)-abs(v.y));
   a.xy-=sign(a.xy)*max(0.,-a.z);
   return normalize(a);
 }
 void main() {
   ivec2 sz=textureSize(tDepth,0);
   ivec2 xy=halfTexelToFull(ivec2(gl_FragCoord.xy),uScale,sz);
   vec4 src=texelFetch(tKey,xy,0);
   result=vec4(1.);
   if(src.r<.04||src.a>.1||texelFetch(tDepth,xy,0).r>=1.)return;
   vec3 p=viewPosPx(xy,sz);
   if(p.z< -28.)return;
   vec3 n=geomNormalPx(xy,sz,p,normalize(-p));
   vec3 l=decode(src.gb);
   if(dot(n,l)<.05)return;
   float jitter=ign(gl_FragCoord.xy);
   float shade=0.;
   float bias=.004-p.z*.0018;
   for(int j=0;j<24;j++){
     if(j>=taps)break;
     float t=(float(j)+jitter)/float(taps);
     vec3 a=p+n*bias+l*(t*t*.49+.013);
     vec4 w=uProj*vec4(a,1.);
     if(w.w<.06)break;
     vec2 uv=w.xy/w.w*.5+.5;
     if(any(lessThanEqual(uv,vec2(.0)))||any(greaterThanEqual(uv,vec2(1.))))break;
     vec3 b=viewPosPx(ivec2(uv*vec2(sz)),sz);
     float delta=b.z-a.z;
     if(delta>bias&&dot(b-p,n)>bias){
       float thin=1.-smoothstep(bias+.038,bias+.11,delta);
       shade=max(shade,thin*(1.-smoothstep(.48,1.,t)));
     }
   }
   result.b=1.-shade*src.r*.76;
 }
`

export class Occlusion {
  constructor(camera, buffer) {
    this.raw = imageTarget()
    this.local = imageTarget()
    this.resolved = imageTarget(false, 2)
    const shared = { uProjInverse: camera.projectionMatrixInverse, tDepth: buffer.depthTexture, uScale: 0.5 }
    this.horizon = new Stage(GTAO_FRAG, {
      ...shared,
      uSlices: 3,
      uSteps: 6,
      uProjScale: 1,
      uRadius: 1,
      uPower: 1.46,
    })
    this.trace = new Stage(trace, {
      ...shared,
      tKey: buffer.textures[2],
      uProj: camera.projectionMatrix,
      taps: 12,
    })
    this.resolve = new Stage(OCC_RESOLVE_FRAG, {
      ...shared,
      tAORaw: this.raw.texture,
      tContactRaw: this.local.texture,
    })
  }
  configure(s) {
    const ao = AO_TIERS[s.aoQuality] ?? AO_TIERS.high
    const shadow = SHADOW_TIERS[s.shadowQuality] ?? SHADOW_TIERS.high
    this.enabled = ao.enabled
    this.horizon.u.uSteps.value = ao.steps
    this.horizon.u.uSlices.value = ao.slices
    this.horizon.u.uRadius.value = ao.radius
    this.trace.u.taps.value = shadow.enabled ? shadow.contactSteps : 0
  }
  resize(w, h) {
    for (const rt of [this.raw, this.local, this.resolved]) rt.setSize(Math.ceil(w / 2), Math.ceil(h / 2))
  }
  render(renderer, camera, h) {
    if (!this.enabled) return
    this.horizon.u.uProjScale.value = 0.5 * h * camera.projectionMatrix.elements[5]
    this.horizon.run(renderer, this.raw)
    this.trace.run(renderer, this.local)
    this.resolve.run(renderer, this.resolved)
  }
  dispose() {
    for (const p of [this.raw, this.local, this.resolved, this.horizon, this.trace, this.resolve]) p.dispose()
  }
}
