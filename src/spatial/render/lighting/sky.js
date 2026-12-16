// Low-frequency advection is shared between the background and the
// solar transmittance on the ground. Positions are in metres throughout.
export const cloudGLSL = /* glsl */ `
uniform vec4 weather;
uniform float weatherTime;
float weatherNoise(vec2 cell) {
  vec3 a=fract(cell.xyx*vec3(.1031,.103,.0973));
  a+=dot(a,a.yzx+33.3);
  return fract((a.x+a.y)*a.z);
}
float layer(vec2 p){
  vec2 c=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(weatherNoise(c),weatherNoise(c+vec2(1.,0.)),f.x),
      mix(weatherNoise(c+vec2(0.,1.)),weatherNoise(c+1.),f.x),f.y);
}
vec2 bankUV(vec3 p,vec3 ray) {
  float t=max(3.,weather.x-p.y)/max(.052,ray.y+.022);
  vec2 wind=vec2(.61,-.29)*weather.z*weatherTime;
  return (p.xz+ray.xz*t+wind)*vec2(.0094,.0136)+vec2(5.2,6.7);
}
float cloudLayer(vec2 p){
  return .57*layer(p)+.258*layer(mat2(1.6,1.4,-1.4,1.6)*p+1.83)+.172*layer(p*4.45);
}
float cloudShade(vec3 p,vec3 lightDir) {
  if(weather.y<=.0)return 1.;
  float w=cloudLayer(bankUV(p,lightDir));
  return 1.-weather.y*smoothstep(.31,.67,w);
}
`

export const shaftGLSL = /* glsl */ `
// Inside the shaft there is no sky/ground boundary. Integrate over the
// same intervals for a surface and a miss. At infinity both rays converge
// to the same air colour. World-space layers slide past the fixed steel.
uniform vec2 shaftLimits;
vec3 shaftAir(vec3 c, vec3 eye, vec3 ray, float range) {
  vec3 radiance=vec3(0.);
  float transmission=1.;
  float start=0.;
  vec2 wind=vec2(.19,-.13)*weatherTime;
  float forwardLight=pow(max(0.,dot(ray,sunDir)),5.);
  for(int i=0;i<7;i++){
    float end=min(range,start+9.+float(i)*3.);
    float t=(start+end)*.5;
    vec3 p=eye+ray*t;
    vec2 uv=p.xz+wind;
    float bank=layer(uv*.064+p.y*vec2(.058,-.14));
    float fold=layer(vec2(uv.x-uv.y,p.y*2.4+uv.y*.31)*.127+.79*bank);
    float fringe=layer(uv*.47+vec2(.081,p.y*.73)+fold*1.87);
    float steam=smoothstep(.24,.76,bank*.43+fold*.41+fringe*.16);
    float rim=max(shaftLimits.x-p.y,p.y-shaftLimits.y);
    float pool=smoothstep(-4.,24.,rim);
    // Integral of the distance falloff over this segment. The additional
    // height term conceals the very ends of the well on vertical views.
    float tau=(end-start)*(density*(.15+.68*density*t)*(.55+.89*steam)+.107*pool);
    vec3 scatter=haze*(.4+steam*1.09+.19*forwardLight);
    scatter+=sun*(.009+.042*forwardLight)*steam;
    scatter*=1.-.31*pool;
    float tr=exp(-tau);
    radiance+=transmission*scatter*(1.-tr);
    transmission*=tr;
    if(end>=range||transmission<.001)break;
    start=end;
  }
  return radiance+transmission*c;
}
`

export const skyGLSL = /* glsl */ `
vec3 outside(vec3 p,vec3 ray) {
  float height=smoothstep(-.046,.59,ray.y);
  float centre=max(0.,dot(sunDir,ray));
  vec3 clear=mix(horizon,sky,height);
  float amount=0.;
  if(weather.x>0.&&ray.y>-.017) {
    vec2 q=bankUV(p,ray);
    float cloud=cloudLayer(q);
    float light=cloudLayer(q+.21*sunDir.xz);
    vec2 fine=q*8.+weatherTime*.004;
    for(int i=0;i<3;i++){
      cloud+=.122*(layer(fine)-.5)/exp2(float(i));
      fine=mat2(1.61,-1.27,1.27,1.61)*fine+8.;
    }
    float cover=smoothstep(.298,.644,cloud);
    amount=cover*smoothstep(.008,.139,ray.y);
    float edge=clamp((cloud-light)*4.+.43,.04,1.);
    vec3 tops=mix(sky,horizon,.49+.37*edge);
    vec3 thick=mix(clear,tops,.73)*(.31+.98*edge);
    vec3 silver=(.3+.7*centre)*.146*sun*(1.-cover)*edge;
    clear=mix(clear,thick+silver,amount);
  }
  clear+=sun*(1.-.83*amount)*(.039*pow(centre,14.)+.44*pow(centre,460.)+5.*smoothstep(.99989,.99998,centre));
  // Open atria, elevator shafts and suspended towers all extend below
  // the player. Keep the abyss distinguishable from a flat sky dome.
  float mist=weather.w*smoothstep(.006,.7,-ray.y);
  if(mist>0.){
    vec2 st=(p.xz+ray.xz*max(8.,60.+p.y)/max(.099,-ray.y)+vec2(weatherTime*.33,0.))*.011;
    float patches=cloudLayer(st);
    clear=mix(clear,haze*(.57+.76*patches),mist);
  }
  return clear;
}

// The integrated density of an exponential layer between the eye and
// the surface. Keep the sign for upward rays when the viewer is inside
// the fog. World-space wind offsets do not follow a camera turn.
vec3 stratifiedMist(vec3 c,vec3 eye,vec3 ray,float distanceToEye,vec3 stratum) {
  if(stratum.y<=.0)return c;
  float t=min(163.,distanceToEye);
  float distanceDown=t*ray.y*stratum.z;
  float z=clamp((stratum.x-eye.y)*stratum.z,-31.,12.);
  float end=clamp(z-distanceDown,-31.,12.);
  if(max(z,end)<-6.9)return c;
  float integral=abs(distanceDown)<.0002?exp(z):(exp(z)-exp(end))/distanceDown;
  float tau=t*stratum.y*integral;
  if(tau<.0005)return c;
  float anchor=abs(ray.y)>.003?clamp((stratum.x-eye.y)/ray.y,0.,t):t*.5;
  vec3 samplePoint=eye+ray*mix(.66*t,anchor,.83);
  vec2 st=samplePoint.xz*.063+vec2(weatherTime*.043,weatherTime*-.019);
  float variation=cloudLayer(st);
  vec3 colour=haze*(.69+.56*variation)+sun*(.018*pow(max(0.,dot(sunDir,ray)),5.));
  return mix(c,colour,1.-exp(-tau*(.31+variation*1.34)));
}
`
