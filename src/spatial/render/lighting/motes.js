import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  GLSL3,
  LineSegments,
  Points,
  ShaderMaterial,
  Vector3,
} from 'three'
import { RNG } from '../../../core/rng.js'
import { visibilityGLSL } from './illumination.js'
import { solarGLSL } from './sunlight.js'
import { shelterGLSL } from './rain.js'

// Density, settling velocity (m/s), highlight response. Keep the swimming
// pool, outdoor rain and the open suspended decks clear of indoor dust.
const air = {
  office: [1810, 0.021, 0.13],
  hotel: [1220, 0.032, 0.17],
  stairwell: [1460, 0.047, 0.085],
  showroom: [1240, 0.019, 0.11],
  babel: [4310, 0.046, 0.215],
  terminal: [1610, 0.028, 0.11],
  theater: [5050, 0.038, 0.23],
  playplace: [2160, 0.041, 0.138],
  train: [1130, 0.029, 0.116],
  house: [2040, 0.04, 0.16],
  funhouse: [2270, 0.047, 0.13],
  nightlot: [26400, 8.7, 0.46],
}

const vertexShader = /* glsl */ `
${visibilityGLSL}
${solarGLSL}
uniform float motionTime;
uniform vec3 sun,grainSize;
#ifdef RAIN
${shelterGLSL}
out float drop;
#endif
out vec3 scatter;
void main(){
  vec3 p=position;
  float phase=dot(p,vec3(23.1,47.7,14.6));
  float speed=fract(phase);
  #ifdef RAIN
  // Both ends of a streak wrap as one. Move the wind in world space,
  // with less deflection for faster drops. Do not rain through a roof.
  vec3 travel=vec3(1.3-speed*.69,-grainSize.y*(.64+.52*speed),.69);
  p+=travel*motionTime;
  vec3 dim=vec3(38.,24.,38.);
  #else
  p.y+=.08*sin(phase+motionTime*.42)-motionTime*grainSize.y*(.6+speed);
  p.x+=.26*sin(p.z+motionTime*.27+phase);
  p.z+=.32*cos(motionTime*.21+phase+p.y);
  // Tile around the viewer. The grid is in world coordinates, and every
  // point fades out before wrapping, even during a fast head turn.
  vec3 dim=vec3(22.,16.,22.);
  #endif
  vec3 to=mod(p-cameraPosition+dim*.5,dim)-dim*.5;
  p=cameraPosition+to;
  #ifdef RAIN
  drop=float(gl_VertexID%2);
  bool dry=covered(p);
  p-=travel*.026*drop;
  #endif
  vec4 q=viewMatrix*vec4(p,1.);
  gl_Position=projectionMatrix*q;
  float d=length(to);
  #ifdef RAIN
  float cover=dry?0.:smoothstep(.63,1.83,d)*(1.-smoothstep(11.,18.9,d))*(1.-smoothstep(8.,11.9,abs(to.y)));
  #else
  float cover=smoothstep(.28,.82,d)*(1.-smoothstep(6.4,10.75,d))*(1.-smoothstep(6.,7.9,abs(to.y)));
  #endif
  gl_PointSize=1.;
  scatter=vec3(0.);
  if(cover<.001||q.z>-.04||any(greaterThan(abs(gl_Position.xy),vec2(gl_Position.w*1.03))))return;
  if(sunTexel>0.)scatter+=sun*.16*sunAt(p);
  #ifdef RAIN
  scatter+=vec3(.121,.163,.221);
  #endif
  ivec2 range=lightRange(p);
  for(int i=range.x;i<range.y;i++){
    int id=int(cellWord(i));
    vec4 s=lamp(id,0);
    vec3 path=p-s.xyz;
    float r2=dot(path,path);
    if(r2>=s.w*s.w)continue;
    vec4 rgb=lamp(id,1),spot=lamp(id,4);
    float w=1.-r2/(s.w*s.w);
    vec3 dir=path*inversesqrt(r2+.00001);
    if(spot.w>=0.)w*=smoothstep(spot.w,mix(spot.w,1.,.6),dot(spot.xyz,dir));
    w*=mix(1.,max(0.,-dir.y),lamp(id,3).x);
    if(w<=.001)continue;
    vec3 f=cubeFace(path);
    float visible=rgb.w<.0?coarseShadow(id,path,s.w,f,.9,false)
      :step(sqrt(r2),cubeRead(cubeTile(rgb.w,f.z,liveLayout),(f.xy*.5+.5)*liveLayout.x));
    scatter+=rgb.rgb*(w*w*visible/(r2+.21));
  }
  if(torchPower>0.)scatter+=vec3(1.,.92,.77)*torchPower*beamInAir(p)/(d*d+1.);
  float size=grainSize.x*(.0011+.0022*speed)/max(.01,d);
  gl_PointSize=clamp(size,1.25,5.6);
  float intensity=grainSize.z*cover*min(.95,size)*(.18+.82*speed);
  scatter=(1.-exp(-scatter*.37))*intensity;
}`

const fragmentShader = /* glsl */ `
precision highp float;
uniform highp sampler2D depthMap;
in vec3 scatter;
#ifdef RAIN
in float drop;
#endif
out vec4 colour;
void main(){
  if(gl_FragCoord.z>=texelFetch(depthMap,ivec2(gl_FragCoord.xy),0).r)discard;
  #ifdef RAIN
  float alpha=1.-.91*drop;
  #else
  vec2 xy=gl_PointCoord*2.-1.;
  float alpha=1.-smoothstep(.0,1.,dot(xy,xy));
  #endif
  colour=vec4(scatter,alpha);
}`

export function motes(data, common, depthMap) {
  const params = air[data.family]
  if (!params) return null
  const [count, fall, strength] = params
  const roofs = common.canopy.value.length
  const rain = !!data.climate.rain && roofs > 0
  const geometry = new BufferGeometry(),
    v = new Float32Array(count * (rain ? 6 : 3))
  const r = RNG.fromString('particles/' + data.family + '/' + data.seed + '/' + data.level)
  const size = rain ? [38, 24, 38] : [22, 16, 22]
  for (let i = 0; i < v.length; i += rain ? 6 : 3) {
    for (let j = 0; j < 3; j++) v[i + j] = r.next() * size[j]
    if (rain) v.copyWithin(i + 3, i, i + 3)
  }
  geometry.setAttribute('position', new BufferAttribute(v, 3))
  const scale = new Vector3(1, fall, strength)
  const material = new ShaderMaterial({
    glslVersion: GLSL3,
    defines: rain ? { RAIN: 1, ROOFS: roofs } : {},
    uniforms: {
      ...common, depthMap: { value: depthMap }, grainSize: { value: scale },
    },
    vertexShader,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: AdditiveBlending,
  })
  const points = rain ? new LineSegments(geometry, material) : new Points(geometry, material)
  points.frustumCulled = false
  return {
    enabled: false,
    draw(renderer, camera, target) {
      if (!this.enabled) return
      const clear = renderer.autoClear
      scale.x = target.height
      renderer.autoClear = false
      try {
        renderer.setRenderTarget(target)
        renderer.render(points, camera)
      } finally {
        renderer.autoClear = clear
      }
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}
