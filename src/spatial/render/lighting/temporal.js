import {
  BufferGeometry,
  DataTexture,
  FloatType,
  InstancedBufferAttribute,
  Matrix4,
  RGBAFormat,
  Vector2,
} from 'three'
import { Stage, imageTarget } from './pass.js'

// Subpixel samples of the temporal camera, from High upwards. Never change
// the gameplay camera's projection outside a single render call.
function radicalInverse(i, base) {
  let v = 0,
    w = 1
  for (; i > 0; i = Math.floor(i / base)) {
    w /= base
    v += (i % base) * w
  }
  return v
}
export const samples = Array.from(
  { length: 16 },
  (_, i) => new Vector2(radicalInverse(i + 1, 2) - 0.5, radicalInverse(i + 1, 3) - 0.5),
)
const mean = samples.reduce((sum, v) => sum.add(v), new Vector2()).multiplyScalar(1 / samples.length)
for (const v of samples) v.sub(mean)

// Accumulate scene-linear light before camera noise, vignetting or tape.
// Reject occlusions with reprojected depth. Clamp the old sample to the
// current neighbourhood in YCoCg so a moving lamp cannot stain a wall.
const resolve = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 resolved;
uniform highp sampler2D lit,history,depthMap,normals,movers,steps,behind,behindMovers;
uniform mat4 invProjection,eyeToWorld,priorClip;
// Offset of this frame's samples from the pixel centres, in UV.
uniform vec2 offset;
uniform float frames;
// Blend compressed highlights. One bright sample must not outweigh the
// other fifteen of its pixel, or every small lamp gets a jagged edge.
vec3 components(vec3 c){
  c/=1.+max(c.r,max(c.g,c.b));
  return vec3(.25*c.r+.5*c.g+.25*c.b,.5*(c.r-c.b),.5*c.g-.25*(c.r+c.b));
}
vec3 radiance(vec3 c){
  c=max(vec3(0.),vec3(c.r+c.g-c.b,c.r+c.b,c.r-c.g-c.b));
  return c/max(.016,1.-max(c.r,max(c.g,c.b)));
}
// Weights of three texels under a bell on the true centre of the pixel. The
// samples of this frame lie a shift away from it.
vec3 bell(float shift,float narrow){
  vec3 d=vec3(-1.,0.,1.)+shift,w=exp(-narrow*d*d);
  return w/(w.x+w.y+w.z);
}
// Cubic filter in five bilinear reads. A bilinear history loses sharpness
// again on every frame of a turn. This one is a touch sharper than
// Catmull-Rom, whose own small loss also adds up. The same reads, weighted
// as a B-spline, give the blurred history.
vec4 remembered(vec2 st,vec2 dim,out vec3 blurred){
  const float C=.65;
  vec2 p=st*dim,c=floor(p-.5)+.5,f=p-c,g=1.-f;
  vec2 a=C*f*(f*(2.-f)-1.),b=1.+f*f*(C-3.+(2.-C)*f);
  vec2 d=f*(C+f*(3.-2.*C+(C-2.)*f)),e=C*f*f*(f-1.);
  vec2 mid=b+d,lo=(c-1.)/dim,at=(c+d/mid)/dim,hi=(c+2.)/dim;
  vec4 core=textureLod(history,at,0.);
  vec3 up=textureLod(history,vec2(at.x,lo.y),0.).rgb;
  vec3 left=textureLod(history,vec2(lo.x,at.y),0.).rgb;
  vec3 right=textureLod(history,vec2(hi.x,at.y),0.).rgb;
  vec3 down=textureLod(history,vec2(at.x,hi.y),0.).rgb;
  vec3 sum=core.rgb*mid.x*mid.y+(up*a.y+down*e.y)*mid.x+(left*a.x+right*e.x)*mid.y;
  float total=mid.x*mid.y+mid.x*(a.y+e.y)+mid.y*(a.x+e.x);
  a=g*g*g/6.;
  e=f*f*f/6.;
  mid=1.-a-e;
  blurred=(components(core.rgb)*mid.x*mid.y
    +(components(up)*a.y+components(down)*e.y)*mid.x
    +(components(left)*a.x+components(right)*e.x)*mid.y)
    /(mid.x*mid.y+mid.x*(a.y+e.y)+mid.y*(a.x+e.x));
  return vec4(max(vec3(0.),sum/total),core.a);
}
void main(){
  vec2 dim=vec2(textureSize(lit,0)),texel=1./dim;
  vec3 centre=textureLod(lit,vUv,0.).rgb;
  // Follow the nearest surface around the pixel. A silhouette then moves
  // with the object that owns it and keeps its smooth edge.
  vec2 owner=vUv;
  float depth=textureLod(depthMap,vUv,0.).x;
  for(int i=0;i<4;i++){
    vec2 q=vUv+texel*vec2(i%2*2-1,i/2*2-1);
    float d=textureLod(depthMap,q,0.).x;
    if(d<depth){depth=d;owner=q;}
  }
  vec4 p=invProjection*vec4(owner*2.-1.,depth*2.-1.,1.);
  p/=p.w;
  ivec2 at=ivec2(owner*dim);
  int piece=255-int(texelFetch(movers,at,0).a*255.+.5);
  // A pane shows what lies behind it and a mirror what stands before it.
  // Both images shift at their own distance, not with the glass.
  bool mirrored=piece==253;
  if(mirrored||piece==254){
    float far=mirrored?texelFetch(lit,at,0).a:texelFetch(behind,at,0).a;
    p.xyz*=(far<.001?225.:far)/max(.001,-p.z);
    piece=mirrored?0:255-int(texelFetch(behindMovers,at,0).r*255.+.5);
  }
  resolved=vec4(centre,-p.z);
  if(frames<=0.)return;
  vec4 world=eyeToWorld*p;
  // Take back the last step of a door, a conveyor or the lift we ride in.
  if(piece>0&&piece<textureSize(steps,0).y)
    world=mat4(texelFetch(steps,ivec2(0,piece),0),texelFetch(steps,ivec2(1,piece),0),
               texelFetch(steps,ivec2(2,piece),0),texelFetch(steps,ivec2(3,piece),0))*world;
  // Both ends of the motion are measured without their subpixel offset.
  // A still camera reads its own pixel again and never blurs or shakes.
  vec4 prev=priorClip*world;
  vec2 motion=owner+offset-.5-.5*prev.xy/max(.001,prev.w),st=vUv-motion;
  if(prev.w<.02||any(lessThan(st,vec2(.001)))||any(greaterThan(st,vec2(.999))))return;
  // Reflections slide over the surface that shows them. In a clean mirror
  // they may move even while the glass itself stands still.
  float mirror=mirrored?.5:textureLod(normals,vUv,0.).a;
  float travel=length(motion*dim),moving=smoothstep(mirrored||mirror>.85?-.8:0.,.8,travel);
  bool still=travel<.02;
  vec3 blurred=vec3(0.);
  vec4 old=still?textureLod(history,vUv,0.):remembered(st,dim,blurred);
  float changed=smoothstep(.014,.136+.018*prev.w,abs(prev.w-old.w));
  // A fraction of still-camera coverage survives at a fine silhouette
  // even if consecutive samples are on opposite sides of its depth edge.
  float confidence=1.-changed*mix(.29,1.,smoothstep(1.27,4.,travel));
  // The narrow filter steadies a sample in motion. The wide one matches the
  // blurred history.
  vec2 shift=offset*dim;
  vec3 u=bell(shift.x,5.),v=bell(shift.y,5.),wideU=bell(shift.x,1.5),wideV=bell(shift.y,1.5);
  vec3 now=components(centre),low=now,high=now;
  vec3 mean=vec3(0.),square=vec3(0.),steady=vec3(0.),broad=vec3(0.);
  for(int i=0;i<9;i++){
    vec3 a=i==4?now:components(textureLod(lit,vUv+texel*vec2(i%3-1,i/3-1),0.).rgb);
    mean+=a;
    square+=a*a;
    low=min(a,low);
    high=max(a,high);
    steady+=a*u[i%3]*v[i/3];
    broad+=a*wideU[i%3]*wideV[i/3];
  }
  mean/=9.;
  vec3 spread=max(vec3(0.),square/9.-mean*mean);
  vec3 bound=sqrt(spread)*mix(2.6,1.1,moving)+vec3(.0005);
  now=mix(now,steady,moving);
  vec3 previous=components(old.rgb);
  if(!still){
    // Reflections, highlights and haze slide over the surface that the history
    // follows, so it shows them late. Bring its blurred part up to date where
    // the difference is larger than the aliasing of this neighbourhood.
    vec3 late=broad-blurred;
    float gap=dot(late,late);
    previous+=late*moving*gap/(gap+.6*(spread.x+spread.y+spread.z)+1e-7);
  }
  previous=clamp(previous,max(low,mean-bound),min(high,mean+bound));
  // Resampling ages a moving history. Reflections age it faster.
  float keep=mix(.91,.78*(1.-.45*mirror),moving);
  float weight=min(keep,frames/(frames+1.))*confidence;
  resolved.rgb=radiance(mix(now,previous,weight));
}`

// Rigid pieces that the resolve can tell apart. The busiest world has thirty
// moving assemblies and three creatures.
const PIECES = 64
const undo = new Matrix4()

// Give every drawn part of a piece the same number. Each copy holds its own
// value: one value with a divisor as long as the batch leaves the fast path of
// the driver. Instanced stock lends its geometry to several pieces and needs a
// wrapper around the same buffers.
export function stamp(object, id) {
  object.traverse((mesh) => {
    if (!mesh.isMesh) return
    if (mesh.isInstancedMesh) {
      const { index, attributes } = mesh.geometry
      mesh.geometry = new BufferGeometry().setIndex(index)
      for (const name in attributes) mesh.geometry.setAttribute(name, attributes[name])
    }
    const ids = new Float32Array(mesh.isInstancedMesh ? mesh.count : 1).fill(id)
    mesh.geometry.setAttribute('mover', new InstancedBufferAttribute(ids, 1))
  })
}

export class TemporalCamera {
  constructor(camera, buffer, radiance, hdr) {
    this.camera = camera
    this.hdr = hdr
    this.pieces = new Map()
    this.steps = new DataTexture(new Float32Array(16 * PIECES), 4, PIECES, RGBAFormat, FloatType)
    for (let i = 0; i < PIECES; i++) undo.identity().toArray(this.steps.image.data, i * 16)
    this.steps.needsUpdate = true
    this.buffers = [imageTarget(true), imageTarget(true)]
    this.resolve = new Stage(resolve, {
      lit: radiance.texture,
      depthMap: buffer.depthTexture,
      normals: buffer.textures[1],
      movers: buffer.textures[3],
      steps: this.steps,
      behind: null,
      behindMovers: null,
      invProjection: camera.projectionMatrixInverse,
      eyeToWorld: camera.matrixWorld,
      offset: new Vector2(),
      frames: 0,
      priorClip: new Matrix4(),
      history: null,
    })
    this.normalProjection = new Matrix4()
    this.normalInverse = new Matrix4()
    this.enabled = false
    this.width = this.height = 1
    this.reset()
  }
  configure(s, signal) {
    // Follow the occlusion tier, so AUTO and CUSTOM profiles qualify as well.
    this.enabled = this.hdr && ['high', 'ultra'].includes(s.aoQuality) && s.fxaa && !signal
    this.resize(this.width, this.height)
  }
  // Follow an object that moves in one piece from now on.
  track(object, id) {
    if (id >= PIECES) return
    stamp(object, id)
    this.pieces.set(id, { object, last: object.matrixWorld.clone() })
  }
  retrace() {
    for (const [id, piece] of this.pieces) {
      const now = piece.object.matrixWorld,
        moving = !now.equals(piece.last)
      // One more update after the last step puts the piece at rest.
      if (!moving && !piece.moving) continue
      piece.moving = moving
      undo.copy(now).invert().premultiply(piece.last).toArray(this.steps.image.data, id * 16)
      piece.last.copy(now)
      this.steps.needsUpdate = true
    }
  }
  resize(w, h) {
    this.width = w
    this.height = h
    const x = this.enabled ? w : 1,
      y = this.enabled ? h : 1
    if (this.buffers[0].width === x && this.buffers[0].height === y) return
    for (const t of this.buffers) t.setSize(x, y)
    this.reset()
  }
  reset() {
    this.ping = 0
    this.sample = 0
    this.frames = 0
    this.time = null
  }
  begin(rotation) {
    if (!this.enabled) {
      rotation.set(1, 0)
      return
    }
    const { projectionMatrix: p, projectionMatrixInverse: inv } = this.camera
    this.normalProjection.copy(p)
    this.normalInverse.copy(inv)
    const offset = samples[this.sample]
    p.elements[8] += (2 * offset.x) / this.width
    p.elements[9] += (2 * offset.y) / this.height
    this.resolve.u.offset.value.set(offset.x / this.width, offset.y / this.height)
    inv.copy(p).invert()
    const angle = 2.39996323 * this.sample
    rotation.set(Math.cos(angle), Math.sin(angle))
    this.sample = (this.sample + 1) % samples.length
  }
  end() {
    if (!this.enabled) return
    this.camera.projectionMatrix.copy(this.normalProjection)
    this.camera.projectionMatrixInverse.copy(this.normalInverse)
  }
  render(renderer, time, amount, torch) {
    const pass = this.resolve,
      u = pass.u
    if (!this.enabled) return u.lit.value
    const valid =
      this.time !== null &&
      time >= this.time &&
      time - this.time < 0.31 &&
      Math.abs(amount - this.amount) < 0.051 &&
      torch === this.torch
    this.retrace()
    this.frames = valid ? this.frames + 1 : 0
    u.frames.value = this.frames
    u.history.value = valid ? this.buffers[this.ping].texture : null
    const next = this.buffers[1 - this.ping]
    pass.run(renderer, next)
    u.priorClip.value.multiplyMatrices(this.normalProjection, this.camera.matrixWorldInverse)
    this.time = time
    this.amount = amount
    this.torch = torch
    this.ping = 1 - this.ping
    return next.texture
  }
  dispose() {
    this.resolve.dispose()
    this.steps.dispose()
    for (const t of this.buffers) t.dispose()
  }
}
