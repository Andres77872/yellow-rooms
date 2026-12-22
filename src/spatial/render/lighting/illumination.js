import { probeGLSL } from './probes.js'

// Bound a sampling loop by the number of samples of the preset, not by the
// largest one with a break. The OpenGL driver writes out every turn of a loop
// with a constant bound, once more for each place that calls the function, and
// that took a quarter of the time to build the main program. Read several
// samples per turn, because the card waits for each turn before the next. So
// every count is a multiple of four, or of two for the torch.

// Both the main camera and the atmospheric pass resolve the same cluster
// and lamp records. Packed IDs remain stable when a live shadow is evicted.
export const visibilityGLSL = /* glsl */ `
uniform highp usampler2D cellTable;
uniform highp sampler2D emitters, shadowAtlas, bakedShadow, torchMap;
uniform vec4 cellBase, liveLayout, bakedLayout, focus, actorOccluder[3];
uniform vec3 cellExtent, torchOrigin;
uniform mat4 torchClip;
uniform float torchPower, torchTexel, amount;
uniform int torchQuality, shadowQuality, actorCount;
uniform vec2 clipWall,diskRotation;
uniform vec4 waterPlane;
uniform vec4 actorCapsules[18];

uint cellWord(int address){
  int width=textureSize(cellTable,0).x;
  return texelFetch(cellTable,ivec2(address%width,address/width),0).r;
}
ivec2 lightRange(vec3 p){
  vec3 v=floor((p-cellBase.xyz)*cellBase.w);
  if(any(lessThan(v,vec3(0.)))||any(greaterThanEqual(v,cellExtent)))return ivec2(0);
  int c=int(v.x+cellExtent.x*(v.y+cellExtent.y*v.z));
  return ivec2(cellWord(c),cellWord(c+1));
}
vec4 lamp(int id,int component){
  return texelFetch(emitters,ivec2(component,id),0);
}

vec3 cubeFace(vec3 d) {
  vec3 a=max(abs(d),vec3(1e-6));
  if(a.x>=a.y && a.x>=a.z)
    return vec3(vec2(d.x>0.?d.z:-d.z,d.y)/a.x,d.x>0.?0.:1.);
  if(a.y>=a.z)
    return vec3(vec2(-d.x,d.y>0.?-d.z:d.z)/a.y,d.y>0.?2.:3.);
  return vec3(vec2(d.z>0.?-d.x:d.x,d.y)/a.z,d.z>0.?4.:5.);
}
vec2 cubeTile(float id,float face,vec4 layoutInfo){
  return vec2(6.*mod(id,layoutInfo.y)+face,floor(id/layoutInfo.y))*layoutInfo.x;
}
// Static cube lookup with separate endpoint visibility. Interpolating
// visibility avoids a virtual occluder between two distant endpoints.
float coarseShadow(int id,vec3 d,float radius,vec3 face,float cosine,bool filterEdges){
  vec2 tile=cubeTile(float(id),face.z,bakedLayout);
  float n=bakedLayout.x;
  vec2 t=(face.xy*.5+.5)*n;
  float z=max(max(abs(d.x),abs(d.y)),abs(d.z))/radius;
  float limit=z-.0048-(1.1-cosine)*z*2.2/n;
  vec2 visibility=vec2(0.);
  if(!filterEdges){
    vec2 coord=(tile+clamp(t,vec2(.5),vec2(n-.5)))*bakedLayout.zw;
    visibility=step(vec2(limit),textureLod(bakedShadow,coord,0.).rg);
  }else{
    vec2 ij=floor(t-.5)+.5,w=fract(t-.5);
    for(int j=0;j<4;j++){
      vec2 ds=vec2(j%2,j/2);
      vec2 coord=(tile+clamp(ij+ds,vec2(.5),vec2(n-.5)))*bakedLayout.zw;
      vec2 k=mix(1.-w,w,ds);
      visibility+=k.x*k.y*step(vec2(limit),textureLod(bakedShadow,coord,0.).rg);
    }
  }
  return mix(visibility.x,visibility.y,amount);
}
const vec2 DISK[16]=vec2[16](
 vec2(.078,.234),vec2(-.409,-.108),vec2(.347,-.407),vec2(-.156,.719),
 vec2(-.712,-.55),vec2(.856,.189),vec2(-.848,.333),vec2(.313,-.902),
 vec2(.531,.626),vec2(-.287,-.633),vec2(.403,.036),vec2(-.362,.305),
 vec2(-.08,-.245),vec2(.728,-.365),vec2(-.631,.729),vec2(.152,.956));
vec2 diskTap(int i){
  vec2 d=DISK[i];
  return mat2(diskRotation,vec2(-diskRotation.y,diskRotation.x))*d;
}
float readMetres(vec2 bytes){
  // A single-channel FP target returns 0 in G.
  return dot(bytes,vec2(64.,64./255.));
}
float cubeRead(vec2 tile,vec2 texel){
  vec2 uv=tile+clamp(texel,vec2(.5),vec2(liveLayout.x-.5));
  return readMetres(textureLod(shadowAtlas,uv*liveLayout.zw,0.).rg);
}
float fineShadow(vec3 face,float slot,float distanceToLight,float cosine,float sourceSize){
  float n=liveLayout.x;
  vec2 tile=cubeTile(slot,face.z,liveLayout), t=(face.xy*.5+.5)*n;
  float bias=.009+(1.63-cosine)*distanceToLight*2.9/n;
  float limit=distanceToLight-bias;
  float width=.79;
  int taps=4;
  if(shadowQuality>=3 && clipWall.y==.0 && waterPlane.z==.0) {
    // PCSS: estimate penumbra width from the separation of caster and
    // receiver, with the fixture's authored size in metres.
    float blockers=0.,sum=0.;
    float search=clamp(.28*n*sourceSize/max(.35,distanceToLight),1.4,5.);
    for(int i=0;i<6;i++){
      float t0=cubeRead(tile,t+diskTap(i)*search);
      if(t0<limit-bias){sum+=t0;blockers+=1.;}
    }
    if(blockers>0.){
      float mean=sum/blockers;
      width=clamp(n*.5*sourceSize*(distanceToLight-mean)/max(.15,mean*distanceToLight),.78,shadowQuality>3?5.7:3.9);
    }
    taps=shadowQuality>=5?16:shadowQuality==4?12:8;
  }
  float result=0.;
  for(int i=0;i<taps;i+=4){
    vec2 a=diskTap(i)*width,b=diskTap(i+1)*width,c=diskTap(i+2)*width,d=diskTap(i+3)*width;
    vec4 z=vec4(cubeRead(tile,t+a),cubeRead(tile,t+b),cubeRead(tile,t+c),cubeRead(tile,t+d));
    vec4 reach=vec4(length(a),length(b),length(c),length(d));
    result+=dot(step(limit-bias*.44*reach,z),vec4(1.));
  }
  return result/float(taps);
}
float sourceShadow(int id,vec3 d,float r,float slot,float cosine,float sourceSize,float blend){
  vec3 f=cubeFace(d);
  if(slot<0.)return coarseShadow(id,d,r,f,cosine,shadowQuality>=2);
  float precise=fineShadow(f,slot,length(d),cosine,sourceSize);
  if(blend>=1.)return precise;
  return mix(coarseShadow(id,d,r,f,cosine,true),precise,blend);
}

float actorShade(vec3 p,vec3 toward,float distanceToLight) {
  if(actorCount==0)return 1.;
  float visibility=1.;
  int capsules=shadowQuality<2?1:3;
  for(int j=0;j<actorCount;j++){
    vec3 centre=actorOccluder[j].xyz+vec3(0.,actorOccluder[j].w*.5,0.)-p;
    vec3 delta=centre-toward*clamp(dot(centre,toward),.0,distanceToLight);
    if(dot(delta,delta)>2.56)continue;
    for(int i=0;i<capsules;i++){
      int idx=6*j+2*i;
      vec4 cap=actorCapsules[idx];
      vec3 axis=actorCapsules[idx+1].xyz-cap.xyz;
      vec3 start=cap.xyz-p;
      // Closest points of the light segment and the capsule spine.
      float a=dot(axis,toward), aa=dot(axis,axis);
      float t=clamp((a*dot(start,toward)-dot(axis,start))/max(.00001,aa-a*a),0.,1.);
      float s=clamp(dot(start+axis*t,toward),0.,distanceToLight);
      t=clamp(dot(toward*s-start,axis)/max(aa,.00001),0.,1.);
      float sep=length(start+t*axis-s*toward);
      visibility=min(visibility,mix(.09,1.,smoothstep(cap.w*.81,cap.w+.038+.044*s,sep)));
    }
  }
  return visibility;
}
float beamDepth(vec2 uv){
  return readMetres(textureLod(torchMap,uv,0.).rg);
}
float cone(vec2 uv) {
  float r=length(uv);
  float hotspot=exp(-r*r*26.);
  float spill=(1.-smoothstep(.42,1.,r))*.42;
  float ring=.092*exp(-pow(abs(r-.38)*14.,2.))+.029*exp(-pow(abs(r-.68)*22.,2.));
  return spill+.58*hotspot+ring;
}
float beamInAir(vec3 p){
  vec4 q=torchClip*vec4(p,1.);
  if(q.w<=.04)return 0.;
  vec2 uv=q.xy/q.w;
  float intensity=cone(uv);
  if(intensity==0.||torchQuality==0)return intensity;
  return intensity*step(length(p-torchOrigin)-.019,beamDepth(uv*.5+.5));
}
`

export const localLightingGLSL = /* glsl */ `
uniform bool actorSkin,windowShadows;
uniform vec4 indirectPoint;
float bodyContact(vec3 p,vec3 n){
  if(actorCount==0||actorSkin)return 1.;
  float occlusion=0.;
  int capsules=shadowQuality<2?1:3;
  for(int j=0;j<actorCount;j++){
    if(distance(p,actorOccluder[j].xyz)>2.7)continue;
    for(int i=0;i<capsules;i++){
      int idx=6*j+2*i;
      vec4 a=actorCapsules[idx];
      vec3 line=actorCapsules[idx+1].xyz-a.xyz;
      vec3 d=a.xyz-p;
      vec3 q=d+line*clamp(-dot(line,d)/max(1e-6,dot(line,line)),0.,1.);
      float dist=max(.002,length(q));
      occlusion+=max(.0,dot(n,q/dist))*min(1.,a.w*a.w/(dist*dist));
    }
  }
  return 1.-min(.84,.73*occlusion);
}
uniform vec3 indirectNormal,indirectColor;
uniform vec4 radiometry;
// One where the reflected light was followed through the level. The solver of
// the CPU still needs a constant light and a gain.
uniform float traced;
${probeGLSL}float torchShadow(vec3 p,float d,float cosine){
  vec4 clip=torchClip*vec4(p,1.);
  if(clip.w<=.02) return 0.;
  vec2 q=clip.xy/clip.w;
  float beam=cone(q);
  if(beam<=0.||torchQuality==0)return beam;
  vec2 uv=q*.5+.5;
  float bias=.005+d*torchTexel*(3.8-2.6*cosine);
  float limit=d-bias;
  float width=1.;
  int taps=4;
  if(torchQuality>=3){
    float blocker=0.,sum=0.;
    for(int j=0;j<8;j++){
      float z=beamDepth(uv+diskTap(j)*torchTexel*5.);
      if(z<limit-bias){blocker+=1.;sum+=z;}
    }
    if(blocker>0.){
      float mean=sum/blocker;
      width=clamp(.023*(d-mean)/(max(.16,d*mean)*torchTexel),1.,9.);
    }
    taps=torchQuality>=4?16:10;
  }
  float sum=0.;
  for(int i=0;i<taps;i+=2){
    vec2 a=diskTap(i)*torchTexel*width,b=diskTap(i+1)*torchTexel*width;
    sum+=dot(step(vec2(limit-bias*.45*width),vec2(beamDepth(uv+a),beamDepth(uv+b))),vec2(1.));
  }
  return beam*sum/float(taps);
}

vec3 beamReturn(vec3 p,vec3 n){
  float r=indirectPoint.w;
  vec3 ray=p-indirectPoint.xyz;
  float dd=dot(ray,ray);
  if(dd>r*r*4.||dd<1e-5||r<=0.)return vec3(0.);
  vec3 l=-ray*inversesqrt(dd);
  float factor=max(0.,dot(l,n))*max(0.,-dot(l,indirectNormal));
  if(factor<=0.)return vec3(0.);
  // Reject rays blocked in the beam's own depth map.
  if(torchQuality>=2)for(int j=1;j<=4;j++){
    vec3 a=indirectPoint.xyz+indirectNormal*.045+ray*(float(j)*.2);
    vec4 q=torchClip*vec4(a,1.);
    if(q.w<.05)break;
    vec2 v=q.xy/q.w;
    if(max(abs(v.x),abs(v.y))<=1.&&beamDepth(v*.5+.5)<distance(a,torchOrigin)-.084)return vec3(0.);
  }
  return indirectColor*factor*(1.-smoothstep(.5,4.,dd/(r*r)))/(dd+.52);
}
`

// Evaluated after the material normal, wetness and micro-surface response.
export const directGLSL = /* glsl */ `
float cookie(int pattern,vec3 q,vec3 axis) {
  if(pattern==0||(!windowShadows&&(pattern==1||pattern==2||pattern==6)))return 1.;
  // Recessed grille, slatted shutters and agitation under a waterline.
  if(pattern==1) {
    vec2 grid=abs(fract(q.xz*1.34+.5)-.5);
    return .29+.71*(1.-smoothstep(.36,.47,max(grid.x,grid.y)));
  }
  if(pattern==2)return .18+.82*smoothstep(.05,.21,abs(fract(q.y*3.4-q.x*.31)-.5));
  if(pattern==3){
    vec2 pos=q.xz+q.y*.59;
    float t=motionTime*.54;
    float a=sin(pos.x*3.+sin(pos.y*2.+t)+t)+sin(pos.y*3.6+cos(pos.x*1.5-t)-t);
    return .81+.85*exp(-abs(a)*4.);
  }
  if(pattern==4){
    float x=sin(6.*atan(q.x,q.z)+motionTime*.68+amount*3.);
    return .24+.76*smoothstep(-.76,.3,x);
  }
  if(pattern==6){
    float slot=abs(fract(dot(q,normalize(axis))*4.35+.5)-.5);
    return .48+.52*(1.-smoothstep(.366,.49,slot));
  }
  if(pattern==5){
    float a=cos(q.y*14.5-2.*q.x);
    return .63+.37*smoothstep(-.82,.12,a);
  }
  return 1.;
}
void rememberKey(vec3 contribution,vec3 direction,inout vec4 key) {
  float intensity=dot(contribution,vec3(.213,.715,.072));
  if(intensity>key.w)key=vec4(direction,intensity);
}
vec2 encodeKey(vec3 v) {
  v/=max(1e-5,abs(v.x)+abs(v.y)+abs(v.z));
  vec2 q=v.z<0.?(1.-abs(v.yx))*mix(vec2(-1.),vec2(1.),step(vec2(0.),v.xy)):v.xy;
  return q*.5+.5;
}
vec3 directLights(vec3 p,vec3 face,vec3 n,vec3 v,vec3 base,float rough,float metal,inout vec4 key) {
  ivec2 range=lightRange(p);
  vec3 reflected=reflect(-v,n);
  vec3 result=vec3(0.);
  for(int j=range.x;j<range.y;j++){
    int id=int(cellWord(j));
    vec4 source=lamp(id,0);
    vec3 d=source.xyz-p;
    float dist2=dot(d,d),r2=source.w*source.w;
    if(dist2>=r2)continue;
    vec4 rgb=lamp(id,1);
    if(max(max(rgb.r,rgb.g),rgb.b)<.0001)continue;
    float inv=inversesqrt(max(.00001,dist2));
    vec3 l=d*inv;
    float cosine=dot(face,l);
    if(cosine<=-.03)continue;
    vec4 shape=lamp(id,2),options=lamp(id,3),spot=lamp(id,4);
    // The probes of a traced level hold what the lamp loses before its radius,
    // so it can keep most of its light until close to the end.
    float far=dist2/r2,falloff=1.-far*mix(1.,far,traced);
    float strength=falloff*falloff*mix(1.,max(0.,l.y),options.x);
    if(spot.w>=0.)strength*=smoothstep(spot.w,mix(spot.w,1.,.51),-dot(l,spot.xyz));
    if(strength<.001)continue;
    vec3 offsetRay=-d+face*.012;
    float shadow=sourceShadow(id,offsetRay,source.w,rgb.w,cosine,shape.w,options.z);
    if(dot(shape.xyz,shape.xyz)>.0784&&rgb.w>=0.&&shadowQuality>=3&&clipWall.y==0.&&waterPlane.z==.0){
      vec2 edge=lamp(id,5).xy;
      if(edge.x>=0.) {
        // Keep both calls. A loop over the two builds a little sooner, and
        // costs every frame a tenth of a millisecond in Vulkan.
        vec3 left=offsetRay+.61*shape.xyz,right=offsetRay-.61*shape.xyz;
        float a=fineShadow(cubeFace(left),edge.x,length(left),cosine,shape.w);
        float b=fineShadow(cubeFace(right),edge.x+1.,length(right),cosine,shape.w);
        shadow=mix(shadow,.5*(a+b),.59*edge.y);
      }
    }
    if(shadow<=.0001)continue;
    if(!actorSkin&&actorCount>0)shadow*=actorShade(p,l,dist2*inv);
    float emission=strength*shadow*cookie(int(options.w),-d,shape.xyz);
    vec3 axis=shape.xyz;
    float length2=dot(axis,axis);
    // A tube's highlight follows its reflected segment. The finite
    // source size broadens the microfacet lobe at close range.
    float a=dot(axis,reflected);
    float loc=clamp(dot(reflected*dot(reflected,d)-d,axis)/max(.0001,length2-a*a),-1.,1.);
    vec3 nearest=d+axis*loc;
    vec3 toward=normalize(nearest+vec3(.000001));
    float lobe=sqrt(min(1.,rough*rough+.39*shape.w*inv));
    vec3 brdf=shade(l,v,n,base,lobe,metal);
    if(length2>.0001){
      vec3 diffusePart=base*max(0.,dot(n,l))*(1.-metal)*.305;
      vec3 tubeSpec=shade(toward,v,n,base,lobe,metal)-base*max(0.,dot(n,toward))*(1.-metal)*.305;
      brdf=diffusePart+max(vec3(0.),tubeSpec)*mix(.36,.68,rough);
    }
    vec3 contribution=brdf*rgb.rgb*(emission/(dist2+.24+.07*length2+shape.w*shape.w));
    rememberKey(contribution,l,key);
    result+=contribution;
  }
  return result;
}
`
