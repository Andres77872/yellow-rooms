import { Matrix4, Vector2 } from 'three'
import { Stage, imageTarget } from './pass.js'

// Subpixel samples for the optional Cinematic camera. Never change the
// gameplay camera's projection outside a single render call.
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
uniform highp sampler2D lit,history,depthMap,normals;
uniform mat4 invProjection,eyeToWorld,priorClip;
uniform float reuse;
vec3 components(vec3 c){
  return vec3(.25*c.r+.5*c.g+.25*c.b,.5*(c.r-c.b),.5*c.g-.25*(c.r+c.b));
}
vec3 rgb(vec3 c){
  return vec3(c.r+c.g-c.b,c.r+c.b,c.r-c.g-c.b);
}
void main(){
  vec3 centre=textureLod(lit,vUv,0.).rgb;
  float depth=textureLod(depthMap,vUv,0.).x;
  vec4 p=invProjection*vec4(vUv*2.-1.,depth*2.-1.,1.);
  p/=p.w;
  resolved=vec4(centre,-p.z);
  if(reuse<=0.)return;
  vec4 prev=priorClip*eyeToWorld*p;
  vec2 st=.5+.5*prev.xy/max(.001,prev.w);
  if(prev.w<.02||any(lessThan(st,vec2(.001)))||any(greaterThan(st,vec2(.999))))return;
  vec4 old=textureLod(history,st,0.);
  vec2 dim=vec2(textureSize(lit,0));
  float travel=length((vUv-st)*dim);
  float changed=smoothstep(.014,.136+.018*prev.w,abs(prev.w-old.w));
  // A fraction of still-camera coverage survives at a fine silhouette
  // even if consecutive samples are on opposite sides of its depth edge.
  float confidence=1.-changed*mix(.29,1.,smoothstep(1.27,4.,travel));
  if(confidence<.01)return;
  vec3 mean=vec3(.0),square=vec3(.0);
  vec3 low=components(centre),high=low;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    vec3 a=components(textureLod(lit,vUv+vec2(x,y)/dim,0.).rgb);
    mean+=a;
    square+=a*a;
    low=min(a,low);
    high=max(a,high);
  }
  mean/=9.;
  vec3 sigma=sqrt(max(vec3(0.),square/9.-mean*mean));
  float wet=textureLod(normals,vUv,0.).a;
  vec3 bound=sigma*mix(1.57,.98,smoothstep(1.,22.,travel))+vec3(.00065);
  vec3 previous=clamp(components(old.rgb),max(low,mean-bound),min(high,mean+bound));
  float response=abs(previous.x-components(centre).x)/(.09+max(previous.x,components(centre).x));
  float weight=reuse*confidence*(1.-.42*wet)*(1.-.61*smoothstep(.15,.87,response));
  resolved.rgb=mix(centre,max(vec3(.0),rgb(previous)),weight);
}`

export class TemporalCamera {
  constructor(camera, buffer, radiance, hdr) {
    this.camera = camera
    this.hdr = hdr
    this.buffers = [imageTarget(true), imageTarget(true)]
    this.resolve = new Stage(resolve, {
      lit: radiance.texture,
      depthMap: buffer.depthTexture,
      normals: buffer.textures[1],
      invProjection: camera.projectionMatrixInverse,
      eyeToWorld: camera.matrixWorld,
      reuse: 0,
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
    this.enabled = this.hdr && s.preset === 'cinematic' && s.fxaa && !signal
    this.resize(this.width, this.height)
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
    u.reuse.value = valid ? (torch ? 0.68 : 0.879) : 0
    u.history.value = valid ? this.buffers[this.ping].texture : null
    const next = this.buffers[1 - this.ping]
    pass.run(renderer, next)
    u.priorClip.value.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse)
    this.time = time
    this.amount = amount
    this.torch = torch
    this.ping = 1 - this.ping
    return next.texture
  }
  dispose() {
    this.resolve.dispose()
    for (const t of this.buffers) t.dispose()
  }
}
