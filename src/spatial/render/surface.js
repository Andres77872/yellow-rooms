import {
  Color,
  DoubleSide,
  GLSL3,
  RepeatWrapping,
  ShaderMaterial,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  Vector4,
} from 'three'
import { opticsGLSL } from './lighting/optics.js'
import { shelterGLSL } from './lighting/rain.js'
import { homesteadGLSL, interiorGLSL } from './lighting/interior.js'
import { solarGLSL, penumbraGLSL } from './lighting/sunlight.js'
import { cloudGLSL } from './lighting/sky.js'
import { visibilityGLSL, localLightingGLSL, directGLSL } from './lighting/illumination.js'

// The diving hall may sit directly above the inlet. Match a surface to
// the nearest *vertical* tide inside the footprint of each local basin.
const MAX_BATHS = 28
const MAX_RINGS = 6

// Keep the level of each impact. A lower bath may be directly under a
// higher one. A moving waterline may rise a little during the same ring.
export class Footprints {
  constructor() {
    this.contacts = Array.from({ length: MAX_RINGS }, () => new Vector4(0, 0, 0, -10))
    this.cursor = 0
  }
  disturb(space, feet, time) {
    const d = space.depth(feet)
    if (d < 0.012) return
    this.contacts[this.cursor].set(feet.x, feet.y + d, feet.z, time)
    this.cursor = (this.cursor + 1) % this.contacts.length
  }
}
export function tideUniforms(tide) {
  const list = tide?.ponds ?? []
  const baths = Array.from({ length: MAX_BATHS }, (_, i) => {
    const p = list[i]
    return p ? new Vector4(p.x, p.z, p.low, p.radius) : new Vector4(0, 0, 0, 0)
  })
  return {
    baths: { value: baths },
    tideBase: { value: list.length ? tide.low : -1000 },
    tideRise: { value: list.length ? tide.rise : 0 },
  }
}

// The UV unit is one metre. Convert to the scanned area only at sampling.
const sets = {
  brick: ['medieval_red_brick', 2],
  moss: ['mossy_brick', 1.45],
  stone: ['dirty_concrete', 3],
  concrete: ['concrete_wall_004', 2],
  rust: ['rusty_metal_05', 1.25],
  iron: ['metal_plate', 0.5],
  wood: ['old_wooden_floor_02', 2.03],
  carpet: ['dirty_carpet', 0.6],
  tiles: ['interior_tiles', 1.9],
  asphalt: ['asphalt_02', 3],
  marble: ['terrazzo_tiles', 2],
  grass: ['grass_ground', 2.51],
  veneer: ['fine_grained_wood', 0.6],
  leather: ['fabric_leather_02', 0.5],
}

// Scan, diffuse multiplier, roughness, metalness, reflected fraction, emission.
const surfaces = {
  brick: ['brick', 0xc4bfb7, 0.72, 0, 0.045],
  moss: ['moss', 0xc4bc99, 0.58, 0.04, 0.09],
  stone: ['stone', 0xbdb7ab, 0.58, 0, 0.09],
  concrete: ['concrete', 0xe5e3d9, 0.88],
  rust: ['rust', 0xd3bd9e, 0.54, 0.47, 0.06],
  iron: ['iron', 0xa09787, 0.48, 0.78, 0.12],
  trim: [null, 0x8c9699, 0.38, 0.65, 0.11],
  steel: ['rust', 0x505356, 0.281, 0.78, 0.23],
  flange: ['rust', 0x89847b, 0.31, 0.78, 0.24],
  safety: ['rust', 0xc58639, 0.365, 0.32, 0.12],
  rubber: [null, 0x222428, 0.37, 0.09, 0.08],
  grate: [null, 0x696e6f, 0.36, 0.7, 0.16],
  guard: [null, 0x626a6c, 0.48, 0.57, 0.06],
  black: [null, 0x242124, 0.68, 0.13],
  root: [null, 0x47301b, 0.78],
  red: [null, 0x9d3119, 0.39, 0.56, 0.11],
  hazard: [null, 0xf1ad33, 0.4, 0.53],
  water: [null, 0x273a32, 0.16, 0.12, 0.91],
  bulb: [null, 0xffce83, 0.45, 0, 0, 6],
  fluoro: [null, 0xfff8e8, 0.4, 0, 0, 4],
  sodium: [null, 0xffb15f, 0.4, 0, 0, 6],
  cold: [null, 0xb5ceff, 0.4, 0, 0, 6],
  signal: [null, 0xffb13b, 0.44, 0, 0, 3.4],
  exit: [null, 0x8dffcd, 0.5, 0, 0, 4.8],
  skyhole: [null, 0xb8e5ff, 0.5, 0, 0, 3.6],
  wood: ['wood', 0xf6d4a7, 0.49, 0, 0.17],
  veneer: ['veneer', 0xba865b, 0.48, 0, 0.11],
  carpet: ['carpet', 0xedc896, 0.92],
  tiles: ['tiles', 0xedf4ef, 0.34, 0, 0.34],
  asphalt: ['asphalt', 0xffffff, 0.42, 0, 0.37],
  marble: ['marble', 0xe4dccc, 0.325, 0, 0.28],
  grass: ['grass', 0xc3d4ad, 0.9],
  leather: ['leather', 0x996547, 0.46, 0, 0.12],
  plaster: [null, 0xcac4ae, 0.81],
  paint: [null, 0xe0ddd6, 0.59, 0.06, 0.04],
  plastic: [null, 0xf3e9d4, 0.36, 0, 0.115],
  fabric: [null, 0xb8aa9d, 0.94],
  glass: [null, 0x628b9c, 0.2, 0.51, 0.77],
  silvered: [null, 0x476070, 0.117, 0.65, 0.9],
  pane: [null, 0x7395ac, 0.19, 0.47, 0.21],
  mirror: [null, 0xafbbc2, 0.075, 0.95, 1],
  chequer: [null, 0xe4d9b6, 0.24, 0.08, 0.39],
  cream: [null, 0xe3cc98, 0.46],
  wallpaper: [null, 0xcfba72, 0.83],
  paper: [null, 0xd8c980, 0.84],
  ochre: ['carpet', 0xe2cb9e, 0.93],
  skirt: [null, 0x766140, 0.69],
  tube: [null, 0xfff7d6, 0.45, 0, 0, 4.3],
  reserve: [null, 0xe5faf3, 0.45, 0, 0, 4.3],
  ceiling: [null, 0xaea998, 0.91],
  mesh: [null, 0x778188, 0.48, 0.42],
  stripe: [null, 0xe1d79e, 0.55],
  green: [null, 0x3d5c4e, 0.47, 0.11],
  litWindow: [null, 0xffbf79, 0.27, 0.02, 0.19, 1.61],
  frost: [null, 0x8eafce, 0.33, 0.07, 0.17, 0.83],
  clerestory: [null, 0x605e54, 0.23, 0.41, 0.67, 1.06],
  wiredGlass: [null, 0x475955, 0.25, 0.38, 0.62, 1.24],
  nightGlass: [null, 0x17243a, 0.19, 0.61, 0.83, 0.65],
  landscape: [null, 0xf7ead1, 0.53, 0, 0.12],
  porcelain: [null, 0xe6e9de, 0.33, 0, 0.09],
  mosaic: [null, 0xceebed, 0.29, 0, 0.22],
  lapis: [null, 0x214e79, 0.31, 0.08, 0.18],
  poolwater: [null, 0x378e9c, 0.12, 0.12, 0.76],
  bindings: [null, 0xcc9c68, 0.78, 0.02],
  siding: [null, 0xe7e2dd, 0.76],
  shingles: [null, 0x514945, 0.75],
  foam: [null, 0x24796b, 0.52, 0, 0.075],
  blue: [null, 0x235181, 0.38, 0, 0.116],
  candy: [null, 0xab4034, 0.37, 0, 0.092],
  lemon: [null, 0xe7a631, 0.41, 0, 0.093],
  rope: [null, 0x99764c, 0.74],
  rose: [null, 0xae7064, 0.77],
  brocade: ['carpet', 0xd45b40, 0.89],
  brass: [null, 0xd19952, 0.35, 0.7, 0.14],
  leaf: [null, 0x406335, 0.7],
  reed: [null, 0x6e7745, 0.86],
  bark: [null, 0x49362d, 0.87],
  curtain: [null, 0x841d26, 0.71],
  streamer: [null, 0xffffff, 0.78],
  unbound: [null, 0xffffff, 0.86],
}

// Shared shader variant. Keeping a single program for the architectural
// finishes avoids recompiling the lighting stack per scanned surface.
const surfaceKind = {
  water: 1,
  wallpaper: 2,
  ceiling: 3,
  mesh: 4,
  asphalt: 5,
  brick: 6,
  moss: 6,
  stone: 6,
  sodium: 7,
  cold: 8,
  pane: 9,
  paper: 10,
  tube: 7,
  reserve: 8,
  ochre: 11,
  carpet: 11,
  poolwater: 12,
  porcelain: 13,
  mosaic: 14,
  bindings: 15,
  siding: 16,
  shingles: 17,
  rope: 18,
  mirror: 19,
  chequer: 20,
  rose: 22,
  green: 23,
  plaster: 23,
  paint: 23,
  blue: 24,
  lemon: 24,
  candy: 24,
  foam: 24,
  brocade: 25,
  concrete: 26,
  curtain: 27,
  streamer: 28,
  unbound: 29,
  litWindow: 30,
  frost: 31,
  fluoro: 32,
  steel: 33,
  flange: 34,
  safety: 35,
  rubber: 36,
  grate: 37,
  guard: 38,
  clerestory: 39,
  wiredGlass: 40,
  nightGlass: 41,
  landscape: 42,
  silvered: 43,
}

const vertexShader = `
#include <skinning_pars_vertex>
out vec3 vWorld, vNormal, vTint, vLocal;
#ifdef CREATURE
in vec2 surface;
out vec2 vSurface;
#endif
out vec2 vUv;
#ifdef USE_INSTANCING
in float stockBox;
#endif
flat out vec2 vFaceSize;
in float emitterIndex;
flat out int vEmitter;
uniform int kind;
uniform float motionTime;
void main(){
  vec3 transformed=position, objectNormal=normal;
  vFaceSize=vec2(0.);
  vUv=uv;
  #ifdef CREATURE
    vSurface=surface;
  #endif
  #include <skinbase_vertex>
  #include <skinning_vertex>
  #include <skinnormal_vertex>
  #ifdef USE_INSTANCING
    transformed=(instanceMatrix*vec4(transformed,1.)).xyz;
    mat3 m=mat3(instanceMatrix);
    objectNormal=m*(objectNormal/max(vec3(1e-9),vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]))));
    if(stockBox>.5){
      vec3 extent=vec3(length(m[0]),length(m[1]),length(m[2]));
      vFaceSize=abs(normal.x)>.5?extent.zy:abs(normal.y)>.5?extent.xz:extent.xy;
      vUv*=vFaceSize;
    }
  #endif
  vLocal=transformed;
  vWorld=(modelMatrix*vec4(transformed,1.)).xyz;
  #ifdef USE_INSTANCING
    if(kind==29){
      vec3 root=instanceMatrix[3].xyz;
      float gust=sin(motionTime*1.73+dot(root.xz,vec2(.57,.89)));
      float wave=sin(motionTime*3.1+root.x*2.3-root.z*1.64);
      float h=length(instanceMatrix[1].xyz);
      vWorld.xz+=uv.x*uv.x*h*vec2(.14*gust+.057*wave,.073*gust);
    }
  #else
  // Airflow bends the unsecured fabric. The pinned edge is always at u=0.
  if(kind==28 || kind==29){
    float t=motionTime;
    float gust=sin(t*2.08+position.x*.21+position.z*.317);
    float f=sin(t*5.13-uv.x*7.+position.z*1.2)+.43*cos(t*9.7-uv.x*13.+position.x*.79);
    float reach=uv.x*uv.x;
    if(kind==28){
      vWorld.z+=reach*(.25*gust+.106*f);
      vWorld.y+=reach*(.123*f+.072*gust);
    }else{
      vWorld.xz+=reach*vec2(.091+.021*f,.056*gust+.019*f);
      vWorld.y+=reach*(.018*f+.021);
    }
  }
  #endif
  vNormal=normalize(transpose(mat3(viewMatrix))*normalMatrix*objectNormal);
  vEmitter=int(emitterIndex)-1;
  #ifdef USE_COLOR
    vTint=color.rgb;
  #else
    vTint=vec3(1.);
  #endif
  #ifdef USE_INSTANCING_COLOR
    vTint*=instanceColor;
  #endif
  gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);
}`

const fragmentShader = `
precision highp float;
in vec3 vWorld, vNormal, vTint, vLocal;
#ifdef CREATURE
in vec2 vSurface;
#endif
in vec2 vUv;
flat in vec2 vFaceSize;
flat in int vEmitter;
layout(location=0) out vec4 colorBuffer;
layout(location=1) out vec4 normalBuffer;
layout(location=2) out vec4 sourceBuffer;
layout(location=3) out vec4 diffuseBuffer;
precision highp sampler2D;
${visibilityGLSL}
${localLightingGLSL}
uniform sampler2D albedo, packedArm, normalMap;
uniform float time, materialScale, emission, neutral;
uniform vec4 baths[${MAX_BATHS}];
uniform float tideBase,tideRise,motionTime;
uniform vec4 wake[${MAX_RINGS}];
${shelterGLSL}
${solarGLSL}
${cloudGLSL}
uniform float sunDisk;
uniform sampler2D mirrorA,mirrorB;
uniform mat4 clipA,clipB;
uniform vec3 diffuse, response, upper, lower, sun, sunDir;
uniform int kind;
uniform bool scan;

float hash(vec2 p) {
  vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  p3+=dot(p3,p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
// A short dispersing wave packet per footfall. Its slope perturbs the
// reflected ray. Use world metres, so the ring survives a camera turn.
vec2 ripples(vec3 p){
  vec2 slope=vec2(0.);
  for(int i=0;i<${MAX_RINGS};i++){
    vec4 event=wake[i];
    float age=time-event.w;
    if(age<=0. || age>2.15 || abs(p.y-event.y)>.39)continue;
    vec2 d=p.xz-event.xz;
    float r=length(d);
    float k=r-age*1.5;
    float envelope=(1.-smoothstep(.09,.51,abs(k)))*(1.-smoothstep(.05,2.15,age));
    slope+=d/max(.06,r)*cos(29.*k)*envelope*.17;
  }
  return slope;
}

vec2 splatter(vec3 p){
  if(garage.x==0. || covered(p))return vec2(0.);
  vec2 uv=p.xz*2.17;
  float tag=hash(floor(uv));
  vec2 d=fract(uv)-.33-.34*vec2(tag,fract(tag*27.3));
  float age=fract(motionTime*(1.06+tag)+tag*41.1);
  float k=length(d)-age*.42;
  return d*(1.-smoothstep(.011,.098,abs(k)))*cos(58.*k)*(1.-age)*.51;
}
${penumbraGLSL}
${opticsGLSL}
${interiorGLSL}
${homesteadGLSL}

vec3 shade(vec3 l,vec3 v,vec3 n,vec3 base,float rough,float metal) {
  float nl=max(dot(n,l),0.), nv=max(dot(n,v),.001);
  vec3 h=normalize(v+l);
  float nh=clamp(dot(n,h),0.,1.), vh=clamp(dot(v,h),0.,1.);
  float a2=pow(rough,4.);
  float w=nh*nh*(a2-1.)+1.;
  float D=a2/max(3.14159*w*w,.00001);
  float k=(rough+1.)*(rough+1.)*.125;
  float vis=.25/(mix(nl,1.,k)*mix(nv,1.,k));
  vec3 f0=mix(vec3(.041),base,metal);
  vec3 f=mix(f0,vec3(1.),pow(1.-vh,5.));
  return nl*((1.-f)*base*(1.-metal)/3.14159 + f*(D*vis));
}

${directGLSL}
void main(){
  #ifdef SECONDARY_VIEW
  if(waterPlane.z>.5 && (vWorld.y<waterPlane.x+.003||kind==1||kind==12))discard;
  if((vWorld.x-clipWall.x)*clipWall.y<-.012) discard;
  #endif
  vec3 n=normalize(vNormal);
  vec3 v=normalize(cameraPosition-vWorld);
  if(dot(n,v)<0.) n=-n;
  vec3 face=n;
  vec2 uv=vUv*materialScale;
  vec3 base=diffuse*vTint;
  float rough=response.x, metal=response.y, reflectivity=response.z, occ=1.;
  #ifdef CREATURE
    rough=vSurface.x;
    metal=vSurface.y;
  #endif
  vec2 grain=vWorld.xz+vWorld.y*vec2(.33,.51);
  if(scan && kind<33) {
    vec3 col=texture(albedo,uv).rgb;
    vec3 arm=texture(packedArm,uv).rgb;
    vec3 detail=texture(normalMap,uv).xyz*2.-1.;
    if(kind==11 || kind==25){
      // Raise the reflectance of the dark brown scan to the faded ochre
      // carpet used in the occupied rooms, preserving its knotted pile.
      col=(col*6.4+.033)*(.74+.39*noise(grain*.94));
      col*=1.-.24*smoothstep(.37,.88,noise(grain*.38)+.18*noise(grain*4.5));
    }
    if(kind==5) {
      // A second, oblique course breaks the long parallel scan seam.
      vec2 other=mat2(.63,.78,-.78,.63)*uv*.72;
      float seam=smoothstep(.33,.71,noise(grain*.23)+.16*noise(grain*1.3));
      col=mix(col,texture(albedo,other).rgb,seam);
      vec3 d=texture(normalMap,other).rgb*2.-1.;
      detail=mix(detail,vec3(mat2(.63,-.78,.78,.63)*d.xy,d.z),seam);
      arm=mix(arm,texture(packedArm,other).rgb,seam);
    }
    vec3 dx=dFdx(vWorld), dy=dFdy(vWorld);
    vec2 tx=dFdx(uv),ty=dFdy(uv);
    vec3 s=cross(dy,n), t=cross(n,dx);
    vec3 tangent=s*tx.x+t*ty.x, bitangent=s*tx.y+t*ty.y;
    float inv=inversesqrt(max(1e-16,max(dot(tangent,tangent),dot(bitangent,bitangent))));
    n=normalize(n*max(detail.z,.26)+(tangent*detail.x+bitangent*detail.y)*inv*1.24);
    base*=col*(.76+.38*noise(grain*.64));
    rough=clamp(rough+.54*(arm.g-.57),.145,.98);
    metal=max(metal,arm.b*.74);
    occ=mix(.3,1.,arm.r);
  }
  if(kind==1 || kind==12) { // The water mesh follows each local hydraulic gradient.
    vec2 flow=vWorld.xz*vec2(1.,1.42)+vec2(motionTime*.03,motionTime*(kind==1?.27:.049));
    float ripple=noise(flow*3.4)+.46*noise(flow.yx*8.1+motionTime*.42);
    vec2 heading=vec2(.427,.905);
    vec2 waves=.028*heading*cos(dot(vWorld.xz,heading)*5.98-motionTime*2.06+ripple);
    heading=vec2(.85,-.527);
    waves+=.016*heading*cos(dot(vWorld.xz,heading)*13.51+motionTime*3.07-ripple*.62);
    heading=vec2(-.23,.973);
    waves+=.009*heading*cos(dot(vWorld.xz,heading)*32.68-motionTime*4.15+ripple);
    n=normalize(n+vec3(waves.x,0.,waves.y)*(kind==1?1.51:.68));
    n=normalize(n+vec3(.075*(noise(flow*4.7)-.5),0.,.09*(ripple-.71)));
    if(length(cameraPosition-vWorld)<16.) {
      vec2 rip=ripples(vWorld)+splatter(vWorld);
      n=normalize(n+vec3(rip.x,0.,rip.y));
      base+=vec3(.21,.28,.29)*length(rip);
    }
    base*=.45+ripple*.42;
    rough=.135+.037*ripple;
  } else if(kind==13 || kind==14) {
    vec2 tiles=uv*(kind==13?6.5:9.3);
    vec2 unitTile=fract(tiles);
    float grout=max(abs(unitTile.x-.5),abs(unitTile.y-.5));
    float gap=max(fwidth(grout),.009);
    float seam=smoothstep(.466-gap,.499+gap,grout);
    base*=(.91+.09*hash(floor(tiles)))*(1.-.39*seam);
    rough+=.34*seam;
    vec2 water=vWorld.xz+vWorld.y*vec2(.53,.88);
    float phase=motionTime*.83;
    water+=.084*sin(water.yx*3.31+phase)*vec2(.81,1.);
    float a=dot(water,vec2(4.8,2.7))+.86*phase;
    float b=dot(water,vec2(-2.3,6.8))-phase;
    float c=dot(water,vec2(6.5,-5.3))+1.32*phase;
    // Folds of the ray bundle in two crossing swell directions.
    vec3 wave=cos(vec3(a,b,c)+.49*sin(vec3(c,a,b)+phase));
    vec2 curv=vec2(1.)+vec2(.64,.21)*wave.x+vec2(.20,1.08)*wave.y+vec2(.61,.39)*wave.z;
    float tilt=.31*wave.x-.3*wave.y-.42*wave.z;
    float jac=abs(curv.x*curv.y-tilt*tilt);
    float caustic=(1./(1.+24.*jac*jac))*(.68+.32*cos(c-b));
    caustic*=1.-smoothstep(.022,.21,length(fwidth(water)));
    float rise=tideRise*smoothstep(0.,1.,amount);
    float level=tideBase+rise;
    for(int i=0;i<${MAX_BATHS};i++){
      vec4 bath=baths[i];
      if(bath.w==0.)break;
      float d=distance(vWorld.xz,bath.xy);
      float candidate=bath.z+rise;
      if(d<bath.w&&abs(vWorld.y-candidate)<abs(vWorld.y-level))level=candidate;
    }
    float shore=vWorld.y-level;
    base*=.92+vec3(.49,1.02,1.14)*caustic*(.54+.46*amount)*exp(-abs(shore)*.68);
    base*=mix(vec3(.33,.69,.77),vec3(1.),smoothstep(-1.6,.43,shore));
    rough=mix(.17,rough,smoothstep(-.08,.29,shore));
  } else if(kind==16) {
    float slat=fract(vWorld.y*5.76);
    base*=(.73+.27*slat)*(.81+.22*noise(grain*26.));
    base*=.53+.47*smoothstep(.0,.084,slat);
    base*=1.-.31*noise(grain*.57);
  } else if(kind==17) {
    vec2 slate=uv*vec2(3.6,5.);
    slate.x+=mod(floor(slate.y),2.)*.5;
    vec2 t=fract(slate);
    base*=(.65+.4*hash(floor(slate)))*(.58+.42*smoothstep(0.,.124,min(t.x,t.y)));
  } else if(kind==15) {
    vec2 shelf=uv*vec2(14.,2.72);
    float seed=hash(floor(shelf));
    vec2 f=fract(shelf);
    float bind=hash(floor(shelf)+vec2(13.,7.));
    vec3 dye=bind<.27?vec3(.055,.24,.22):bind<.45?vec3(.115,.12,.22):
      bind<.68?vec3(.68,.19,.068):bind<.88?vec3(.37,.085,.055):vec3(.83,.68,.415);
    float spine=sin(f.x*3.1416);
    base*=.69+.31*spine;
    base+=vec3(.032)*pow(max(0.,spine),14.);
    float label=smoothstep(.38,.4,f.y)*(1.-smoothstep(.54,.56,f.y))*step(.28,bind)*step(.83,seed);
    dye=mix(dye,vec3(.94,.86,.67),label*.71);
    float band=smoothstep(.91,.97,cos(f.y*38.))*step(.26,seed);
    base*=mix(dye,vec3(1.,.87,.47),band*.83)*(.56+.59*seed);
    base*=.12+.88*smoothstep(.0,.16,min(f.x,1.-f.x));
    base*=1.-smoothstep(.64+.31*seed,.66+.31*seed,f.y)*.89;
    base*=.69+.31*noise(uv*149.);
  } else if(kind==22 || kind==25) {
    vec2 leaf=fract(uv*vec2(2.8,1.68))-.5;
    float r=length(leaf*vec2(1.,1.46)),a=atan(leaf.y,leaf.x);
    float ornament=r+.072*cos(6.*a)+.026*sin(12.*a);
    float gilding=(1.-smoothstep(.012,.038,abs(ornament-.287)))*smoothstep(.15,.25,r);
    base*=.86+.14*noise(uv*115.);
    base=mix(base,vec3(.63,.41,.18),gilding*(kind==25?.29:.17));
    base*=1.-.21*(1.-smoothstep(.12,.39,r));
  } else if(kind==23 || kind==24) {
    vec2 q=vWorld.xz+vec2(.32,.67)*vWorld.y;
    float patina=noise(q*.83)*.54+noise(q*4.1)*.33+noise(q*33.)*.13;
    float chips=smoothstep(.645,.71,patina+.07*noise(q*113.));
    if(kind==23) {
      base=mix(base,base*vec3(.44,.35,.32),chips*.67);
      base*=.89+.21*noise(uv*94.);
      rough=clamp(rough+.14*chips,.15,.98);
    } else {
      float seam=max(abs(fract(uv.x)-.5),abs(fract(uv.y)-.5));
      base*=(.76+.27*patina)*(.87+.13*noise(uv*158.));
      base*=1.-.35*smoothstep(.493,.499,seam);
      rough+=.22*chips;
    }
  } else if(kind==26) {
    // Mineral blooms and runnels follow gravity even on turned tower faces.
    float runoff=noise(vWorld.xz*3.+vWorld.y*.023)*.61+noise(vWorld.xz*19.)*.37;
    float wear=.47*runoff+.32*noise(grain*.32)+.21*noise(grain*32.);
    base*=.57+.51*wear;
    base*=mix(vec3(1.),vec3(.44,.42,.36),smoothstep(.57,.73,wear));
    if(abs(face.y)>.82) rough=mix(.38,.84,smoothstep(.32,.61,wear));
  } else if(kind==28 || kind==29){
    n=normalize(cross(dFdx(vWorld),dFdy(vWorld)));
    if(dot(n,v)<0.)n=-n;
    base*=(.87+.13*noise(uv*118.));
    if(kind==28){
      base*=mix(vec3(.86,.095,.019), vec3(1.),mod(floor(uv.x*5.),2.));
      base*=.79+.21*smoothstep(.0,.035,fract(uv.x*5.));
    }
  } else if(kind==27) {
    base*=(.65+.26*noise(uv*88.))*(.91+.09*cos(uv.x*73.));
    base+=vec3(.053,.013,.011)*pow(1.-min(1.,abs(dot(v,n))),2.);
  } else if(kind==21) {
    base=texture(albedo,uv).rgb;
  } else if(kind==20) {
    vec2 q=floor(vWorld.xz*1.61);
    base*=mix(.043,.89,mod(q.x+q.y,2.))*(.73+.27*noise(uv*68.));
  } else if(kind==2) {
    vec2 tile=fract(uv*vec2(1.8,1.2))-.5;
    float pattern=sin(tile.y*12.566)*.115;
    float chevron=abs(abs(tile.x)-(.21+pattern));
    base*=(.8+.2*noise(uv*23.))*(.86+.14*smoothstep(.009,.017,chevron));
  } else if(kind==3) {
    vec2 sheet=uv/.61;
    vec2 fw=max(fwidth(sheet),vec2(.0001));
    vec2 edge=.5-abs(fract(sheet)-.5);
    // Analytic coverage of the metal seams. The distant grid must not
    // break into rows of isolated dots as the camera moves under it.
    vec2 seam=(1.-smoothstep(vec2(.001),vec2(.018)+fw*.55,edge))*min(vec2(1.),vec2(.033)/fw);
    float fissure=mix(noise(uv*168.),.5,smoothstep(.006,.027,max(fw.x,fw.y)));
    float shadeTile=hash(floor(sheet));
    float damage=smoothstep(.59,.84,noise(grain*.36)*.7+noise(grain*1.37)*.3+.04*fissure);
    base*=(.79+.21*fissure)*(.94+.08*shadeTile)*(1.-.48*max(seam.x,seam.y));
    base*=mix(vec3(1.),vec3(.65,.54,.39),damage*.64);
  } else if(kind==10) {
    vec2 rep=uv*vec2(9.6,6.8);
    float pixel=max(fwidth(rep.x),fwidth(rep.y));
    float wave=abs(fract(rep.x)-.5)*.82;
    float fold=abs(fract(rep.y+wave)-.5);
    float printInk=1.-smoothstep(.032,.152+pixel*.32,fold);
    printInk=mix(printInk,.19,smoothstep(.22,.7,pixel));
    float fibre=mix(noise(uv*127.),.5,smoothstep(.04,.16,pixel));
    float stain=smoothstep(.51,.91,noise(grain*.86)+noise(uv*16.)*.13);
    float seam=1.-smoothstep(.003,.012+pixel*.04,abs(fract(uv.x/.548)-.5));
    base*=(1.-.158*printInk)*(.8+.2*fibre)*(1.-stain*.26)*(1.-.084*seam);
    base*=1.-(1.-smoothstep(.09,.54,uv.y))*.14;
  } else if(kind>=33 && kind<=38) {
    // Weathering in metres, independent of the length of each instanced
    // section. Streaks run down the steel. Pits break up the reflected rim.
    float pixel=max(length(dFdx(vLocal)),length(dFdy(vLocal)));
    float streak=noise(vLocal.xz*19.+vLocal.y*.47);
    vec2 q=vec2(vLocal.x+vLocal.z*.77,vLocal.y+vLocal.z*.25);
    float grit=mix(noise(q*181.),.5,smoothstep(.003,.016,pixel));
    float wear=.23*noise(q*2.4)+.24*noise(vLocal.zy*3.2)+.19*noise(vLocal.xz*15.7)+.18*streak+.16*grit;
    float chips=smoothstep(.65,.76,wear+.132*(grit-.5));
    if(scan) {
      // Triplanar in assembly coordinates. The patina follows the cabin
      // through its stroke and wraps around barrels without a UV seam.
      vec3 weights=face*face;
      weights*=weights;
      weights/=dot(weights,vec3(1.));
      vec3 p=vLocal*materialScale;
      vec3 rust=texture(albedo,p.zy).rgb*weights.x+texture(albedo,p.xz).rgb*weights.y+texture(albedo,p.xy).rgb*weights.z;
      vec3 pits=texture(normalMap,p.zy).xyz*weights.x+texture(normalMap,p.xz).xyz*weights.y+texture(normalMap,p.xy).xyz*weights.z;
      float scuff=clamp((rust.r-rust.b)*3.4,0.,1.);
      float damage=smoothstep(.48,.67,scuff*(.24+wear)+.4*chips);
      chips=mix(chips,damage,.78);
      base*=.72+.5*scuff+.34*rust;
      vec2 bump=(pits.xy-.5)*(.42+.61*chips);
      n=normalize(n+vec3(bump.x,bump.y,-bump.x)*.65);
    }
    if(kind>=37){
      // Deep bearing bars close up at a grazing angle. The net over a
      // safety basket uses finer wire and stays open when viewed edge-on.
      vec2 grid=uv*(kind==37?vec2(6.5,11.5):vec2(11.,10.));
      vec2 line=.5-abs(fract(grid)-.5);
      vec2 px=fwidth(grid);
      float grazing=1.-abs(dot(face,v));
      vec2 width=kind==37?vec2(.075,.117)+vec2(.104,.27)*grazing*grazing:vec2(.055);
      if(kind==37)width=mix(width,vec2(.51),smoothstep(.53,1.36,px));
      #ifdef MASKED
        if(all(greaterThan(line,width)))discard;
      #endif
      float ridge=min(line.x/width.x,line.y/width.y);
      base*=.46+.54*(1.-smoothstep(.41,1.,ridge));
    }
    base*=.66+.44*wear+.32*(grit-.5);
    if(kind!=36) {
      base=mix(base,kind==35?vec3(.074,.057,.042):vec3(.125,.047,.018),chips);
      metal=mix(metal,kind==35?.65:.08,chips);
    }
    rough=clamp(rough+.23*(wear-.5)+.27*chips+.055*(grit-.5),.21,.72);
    vec3 scratch=vec3(streak-.5,grit-.5,wear-.5);
    n=normalize(n+scratch*(.098+.28*chips)*(1.-smoothstep(.008,.075,pixel)));
  } else if(kind==43){
    // Fine pitting at the foot of a mirror where the backing has lifted.
    // Distortion lives in the panel, so the reflection moves with it.
    vec2 q=vec2(vLocal.x+.67*vLocal.z,vLocal.y);
    float grime=noise(q*4.3)+.24*noise(q*65.)+.13*noise(q*117.);
    float stain=smoothstep(.83,1.05,grime+.29*(1.-smoothstep(.1,.81,uv.y)));
    base=mix(base,vec3(.059,.032,.011),stain);
    rough=mix(rough,.68,stain);
    reflectivity*=1.-stain*.91;
    n=normalize(n+vec3(.019*sin(q.y*3.),.015*cos(q.x*4.37),.017*sin(q.y*3.26)));
  } else if(kind==42){
    vec2 paint=uv+.005*(noise(uv*vec2(241.,113.))-.5);
    base*=homestead(paint,0.,1.)*(.75+.38*noise(uv*221.));
  } else if(kind==4 || kind==18) {
    vec2 hole=abs(fract(uv*9.)-.5);
    #ifdef MASKED
      if(max(hole.x,hole.y)<.415) discard;
    #endif
  } else if(kind==5) {
    float cracks=noise(grain*3.84)*.117+noise(grain*11.74)*.064;
    float exposure=garage.x>0.?.13:.011;
    float puddle=smoothstep(.54,.74,noise(grain*.36)+exposure+.12*amount+cracks);
    rough=mix(rough,.135,puddle);
    reflectivity=mix(.05,.8,puddle);
    base*=1.-puddle*.37;
    n=normalize(mix(n,face,puddle*.84));
    if(puddle>.13 && length(cameraPosition-vWorld)<10.){
      vec2 rip=splatter(vWorld)*puddle;
      n=normalize(n+vec3(rip.x,0.,rip.y));
    }
  } else if(kind==6) {
    // Capillary staining follows the lower courses of the vault.
    float streak=noise(vWorld.xz*vec2(8.2,6.1)+vWorld.y*.45);
    float wet=smoothstep(.21,.91,noise(grain*.84)+noise(uv*9.)*.19+.18*streak);
    float lichen=smoothstep(.46,.86,noise(grain*.94+2.)*.61+.26*streak+.18*noise(grain*53.));
    base=mix(base,vec3(dot(base,vec3(.23,.72,.05))),.37);
    base*=mix(vec3(1.),vec3(.32,.44,.29),wet*.87);
    base*=mix(vec3(1.),vec3(.21,.38,.23),lichen);
    rough=mix(rough,.34,wet*.87);
  }
  // Round the light over the last few millimetres of an extrusion. Recover
  // both directions from the face itself, including on a sloping brace.
  // Filter the lip away before it can sparkle at long range.
  if(vFaceSize.x>0.) {
    vec2 px=fwidth(vUv);
    vec2 inset=min(vUv,vFaceSize-vUv);
    float radius=min(.014,.17*min(vFaceSize.x,vFaceSize.y));
    vec2 lip=(1.-smoothstep(vec2(0.),vec2(radius)+px*.36,inset))
             *(1.-smoothstep(vec2(.5),vec2(2.4),px/max(.0001,radius)));
    vec3 dx=dFdx(vWorld),dy=dFdy(vWorld);
    vec2 a=dFdx(vUv),c=dFdy(vUv);
    float det=a.x*c.y-a.y*c.x;
    vec2 slope=lip*sign(vUv-.5*vFaceSize)*sign(det);
    vec3 roll=dx*(c.y*slope.x-c.x*slope.y)+dy*(a.x*slope.y-a.y*slope.x);
    n=normalize(n+.87*roll/max(1e-12,abs(det)));
    rough=mix(rough,.34,.31*max(lip.x,lip.y));
  }
  if(neutral>0.) {
    base=vec3(.46);
    metal=0.; rough=.78; n=face; reflectivity=0.;
  }
  vec4 gi=probeLight(vWorld,face);
  vec3 ambient=mix(lower,upper,.5+.5*n.y);
  float sky=sunTexel>0.?gi.w:0.;
  vec3 room=ambient*(radiometry.x+sky*radiometry.z)+gi.rgb*radiometry.y;
  vec3 light=base*room*occ*(1.-metal*.85)*bodyContact(vWorld,n);
  if(kind!=1&&kind!=12)light+=surroundings(vWorld,n,v,base,rough,metal,reflectivity,room,sky);
  if(kind>=33 && kind<=38 && neutral<.5 && opticalQuality>0) {
    // Narrow reflections of the cold overhead runs on the oiled stock.
    // Wider, duller reflections where the oxide has broken the finish.
    vec3 r=reflect(-v,n);
    float width=.009+.16*rough*rough;
    vec2 slope=abs(vec2(r.x+.32*r.z,r.z-.46*r.y));
    vec2 strip=1.-smoothstep(vec2(.0),vec2(width),slope);
    float sheen=pow(1.-clamp(dot(n,v),0.,1.),4.);
    float polish=1.-smoothstep(.24,.57,rough);
    light+=upper*(.14+.86*sky)*(.04+.26*metal+.42*sheen)*polish*
           ((strip.x+.71*strip.y)*smoothstep(-.24,.47,r.y)+.39*sheen);
  }
  vec4 key=vec4(0.);
  if(sunTexel>0.){
    vec3 daylightFlux=shade(sunDir,v,n,base,rough,metal)*sun*daylight(vWorld,face)*cloudShade(vWorld,sunDir)*(actorSkin?1.:actorShade(vWorld,sunDir,45.));
    light+=daylightFlux;
    rememberKey(daylightFlux,sunDir,key);
  }
  light+=directLights(vWorld,face,n,v,base,rough,metal,key)*radiometry.w;
  if(torchPower>0.){
    vec3 beam= torchOrigin-vWorld;
    float d=max(.02,length(beam));
    vec3 l=beam/d;
    vec3 spot=shade(l,v,n,base,rough,metal)*vec3(1.,.937,.815)*torchShadow(vWorld,d,max(.0,dot(l,face)))*torchPower/(d*d+.65);
    light+=spot;
    rememberKey(spot,l,key);
    light+=base*beamReturn(vWorld,n)*occ*vec3(1.,.92,.78);
  }
  float circuit=kind==7?1.-amount:kind==8?amount:1.;
  vec3 filament=base;
  #ifdef CREATURE
    // Only polished eye and warning highlights retain light in the dark.
    filament*=1.+6.*(1.-smoothstep(.22,.29,rough));
  #endif
  if(vEmitter>=0 && emission>0.){
    vec3 watts=lamp(vEmitter,1).rgb;
    circuit=lamp(vEmitter,3).y;
    vec3 sourceTint=watts/max(.0001,max(watts.x,max(watts.y,watts.z)));
    filament=mix(base,sourceTint,.87);
    float rib=abs(fract(uv.x*82.)-.5);
    float diffuser=1.-smoothstep(.19,.43,rib);
    filament*=1.+.16*(diffuser-.5)*(1.-smoothstep(.003,.02,fwidth(uv.x)));
    // The dark diffuser remains visible when its circuit is open.
    light*=mix(.35,1.,min(1.,circuit));
  }
  if(kind==41){
    vec2 gaze=vec2(dot(v,cross(face,vec3(0.,1.,0.))),v.y);
    vec2 p=uv*.083-.98*gaze/max(dot(face,v),.16);
    p+=vec2(.51,.542);
    p.x=fract(p.x);
    filament=homestead(p,1.,cos(motionTime*.27))*(.9+.11*noise(uv*vec2(57.,2.3)));
  } else if(kind==39||kind==40){
    filament=behindGlass(uv,v,face,kind==40,circuit);
    light*=.57;
    circuit=.75+.25*circuit;
  } else if(kind==30){
    // Deep sill behind two layers of glass. The slats are displaced by
    // the viewing angle, so they move relative to the actual mullions.
    vec2 window=vUv/vec2(1.82,1.48);
    vec2 gaze=vec2(dot(v,cross(vec3(0.,1.,0.),face)),v.y);
    vec2 inner=window-.044*gaze/max(.21,abs(dot(v,face)));
    float slats=inner.y*15.8;
    float blind=smoothstep(.04,.19,fract(slats))*(1.-smoothstep(.58,.89,fract(slats)));
    blind=mix(blind,.62,smoothstep(.1,.6,fwidth(slats)));
    float edge=smoothstep(.01,.097,min(min(inner.x,1.-inner.x),min(inner.y,1.-inner.y)));
    float veil=smoothstep(.09,.26,abs(.5-inner.x));
    float curtain=mix(1.,.31+.11*sin(61.*inner.x),veil);
    float behindLamp=exp(-5.6*dot(inner-vec2(.42,.54),inner-vec2(.42,.54)));
    filament*=.033+edge*(.11+.52*blind)*(.4+1.4*behindLamp)*curtain;
    light*=.41;
  } else if(kind==31){
    vec2 cell=fract(vUv*vec2(19.,4.));
    float rib=.84+.16*cos(cell.x*6.283);
    float film=.68+.32*noise(vUv*vec2(2.31,1.64));
    filament*=film*rib*(.32+.68*smoothstep(.0,.7,vUv.y));
  } else if(kind==32||kind==7||kind==8) {
    if(vEmitter>=0&&emission>0.){
      vec3 rel=vWorld-lamp(vEmitter,0).xyz;
      vec3 axis=lamp(vEmitter,2).xyz;
      float width=length(axis);
      if(width>.32){
        float end=abs(dot(rel,axis))/(width*width);
        float age=hash(floor(lamp(vEmitter,0).xz));
        filament*=1.-(.12+.43*age)*smoothstep(.62,1.,end);
        float u=dot(rel,cross(axis,vec3(0.,1.,0.)))/width;
        float tube=.5+.5*cos(u*33.);
        filament*=mix(.61,1.08,tube);
      }
    }
  }
  if(neutral<.5) light+=emission*filament*circuit;
  colorBuffer=vec4(min(light,vec3(48.)),rough);
  float directPart=key.w/max(.006,dot(light,vec3(.213,.715,.072)));
  sourceBuffer=vec4(directPart,encodeKey(mat3(viewMatrix)*key.xyz),emission*circuit>.35?1./3.:0.);
  normalBuffer=vec4(mat3(viewMatrix)*n*.5+.5,reflectivity);
  diffuseBuffer=vec4(sqrt(clamp(base*occ*(1.-metal),vec3(0.),vec3(1.))),1.);
  if(kind==19 && neutral<.5){
    vec4 proj=(vWorld.x<0.?clipA:clipB)*vec4(vWorld,1.);
    vec2 st=proj.xy/proj.w*.5+.5;
    st+=vec2(n.z*(vWorld.x<0.?1.:-1.),n.y)*.144;
    vec3 image=vWorld.x<0.?texture(mirrorA,st).rgb:texture(mirrorB,st).rgb;
    float patina=.071+.086*noise(uv*8.);
    colorBuffer.rgb=mix(image*vec3(.8,.91,.87),colorBuffer.rgb,patina);
    normalBuffer.a=.01;
  }
  if(kind==1&&opticalQuality>0&&neutral<.5){
    float confidence;
    vec3 reflected=projectedReflection(vWorld,n,v,room*.27,confidence);
    float rim=pow(1.-clamp(dot(v,n),.0,1.),4.);
    float sheen=mix(.123,.74,rim)*confidence;
    colorBuffer.rgb=mix(colorBuffer.rgb*vec3(.69,.88,.85),reflected*vec3(.8,.94,.89),sheen);
    normalBuffer.a*=1.-.80*confidence;
  }
  if((kind==12||kind==9)&&hasInterface){
    colorBuffer.rgb=transmittedLight(vWorld,n,v,light,room,kind==12);
    normalBuffer.a=kind==12&&abs(vWorld.y-waterPlane.x)<.17&&waterPlane.y>.5?.02:kind==9?.157:.67;
  }else if(kind==12)colorBuffer.a=.39;
  else if(kind==9) {
    float grime=.16+.12*noise(uv*7.)+.08*noise(uv*vec2(71.,1.1));
    colorBuffer.a=grime;
    normalBuffer.a=grime;
  }
}`

export class Surfaces {
  constructor(common, anisotropy) {
    this.common = common
    this.reflected = new Map()
    this.anisotropy = anisotropy
    this.materials = new Map()
    this.maps = new Map()
    this.loaded = new Set()
    this.queue = []
    this.loader = new TextureLoader()
    this.missing = []
  }
  load(id, type) {
    const name = type === 'diff' && id === 'fine_grained_wood' ? 'col' : type
    const url = `/worlds/${id}/${id}_${name}_1k.jpg`
    const ready = this.loader
      .loadAsync(url)
      .then((texture) => {
        if (this.disposed) {
          texture.dispose()
          return null
        }
        this.loaded.add(texture)
        texture.wrapS = texture.wrapT = RepeatWrapping
        texture.anisotropy = this.anisotropy
        if (type === 'diff') texture.colorSpace = SRGBColorSpace
        return texture
      })
      .catch(() => {
        this.missing.push(url)
        return null
      })
    return ready
  }
  material(key, override = null) {
    if (this.materials.has(key)) return this.materials.get(key)
    if (!override && !surfaces[key]) throw Error('Unknown surface ' + key)
    const [type, color, rough, metal = 0, reflectivity = 0, emission = 0] = override || surfaces[key]
    const [id, metres] = sets[type] || [null, 1]
    const kind = surfaceKind[key] || 0
    const uniforms = {
      ...this.common,
      diffuse: { value: color?.isColor ? color : new Color(color) },
      response: { value: new Vector3(rough, metal, reflectivity) },
      materialScale: { value: 1 / metres },
      emission: { value: emission },
      kind: { value: kind },
      hasInterface: { value: false },
      actorSkin: { value: key.startsWith('actor/') },
      scan: { value: false },
      albedo: { value: null },
      normalMap: { value: null },
      packedArm: { value: null },
    }
    if (id) {
      if (!this.maps.has(id))
        this.maps.set(id, Promise.all(['diff', 'nor_gl', 'arm'].map((t) => this.load(id, t))))
      this.queue.push(
        this.maps.get(id).then(([albedo, normal, arm]) => {
          if (!albedo || !normal || !arm) return
          uniforms.scan.value = true
          uniforms.albedo.value = albedo
          uniforms.normalMap.value = normal
          uniforms.packedArm.value = arm
        }),
      )
    }
    // Keep the main opaque program free of discard, so hidden floors
    // fail the early depth test before evaluating the room's lights.
    const defines = {}
    if (this.common.canopy?.value.length) defines.ROOFS = this.common.canopy.value.length
    if ([4, 18, 37, 38].includes(kind)) defines.MASKED = 1
    const mat = new ShaderMaterial({
      defines,
      uniforms,
      vertexShader,
      fragmentShader,
      side: DoubleSide,
      glslVersion: GLSL3,
      vertexColors: !override,
      transparent: kind === 9 || kind === 12,
      depthWrite: kind !== 9 && kind !== 12,
    })
    mat.defaultAttributeValues.emitterIndex = [0]
    mat.defaultAttributeValues.stockBox = [0]
    this.materials.set(key, mat)
    return mat
  }
  // Clipping belongs exclusively to a reflected camera. Resolve its
  // materials once after loading the models. Both programs see the same
  // uniforms, texture handles, instance colours and skinning streams.
  reflectionPass(scene) {
    const bindings = []
    scene.traverse((mesh) => {
      const m = mesh.material
      if (!mesh.isMesh || !mesh.layers.isEnabled(0) || m.fragmentShader !== fragmentShader) return
      if (!this.reflected.has(m)) {
        const reflected = new ShaderMaterial({
          uniforms: m.uniforms,
          defines: { ...m.defines, SECONDARY_VIEW: 1 },
          vertexShader,
          fragmentShader,
          side: m.side,
          glslVersion: m.glslVersion,
          vertexColors: m.vertexColors,
          transparent: m.transparent,
          depthWrite: m.depthWrite,
        })
        reflected.defaultAttributeValues = m.defaultAttributeValues
        this.reflected.set(m, reflected)
      }
      bindings.push({ mesh, direct: m, reflected: this.reflected.get(m) })
    })
    return (active) => {
      for (const entry of bindings)
        entry.mesh.material = active ? entry.reflected : entry.direct
    }
  }
  dispose() {
    this.disposed = true
    for (const m of this.materials.values()) m.dispose()
    for (const m of this.reflected.values()) m.dispose()
    this.reflected.clear()
    for (const texture of this.loaded) texture.dispose()
    this.loaded.clear()
    this.maps.clear()
    this.materials.clear()
  }
}
