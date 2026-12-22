export const opticsGLSL = /* glsl */ `
uniform highp sampler2D behind, reflectedScene;
uniform mat4 reflectedClip,lensProjection;
uniform int opticalQuality;
uniform float hazeDensity;
uniform vec3 backgroundHaze,backgroundTop,backgroundHorizon;
uniform bool hasInterface;
vec3 distant(vec3 ray){
  return mix(backgroundHorizon,backgroundTop,smoothstep(-.04,.62,ray.y));
}
// Reflection of the incident field on rough metals and lacquer. Probe
// colour is taken on the air side. A closed ceiling suppresses the sky.
vec3 surroundings(vec3 p,vec3 n,vec3 v,vec3 albedo,float rough,float metal,
                  float level,vec3 room,vec3 shine,float skyExposure){
  vec3 r=reflect(-v,n);
  vec3 f0=mix(vec3(.041),albedo,metal);
  if(traced>.5){
    // Metal has hardly any other light than this. Share of the surroundings
    // that a rough surface reflects: Karis, 2014.
    if(metal<.05&&(opticalQuality==0||level<.02))return vec3(0.);
    vec4 k=rough*vec4(-1.,-.0275,-.572,.022)+vec4(1.,.0425,1.04,-.04);
    float edge=min(k.x*k.x,exp2(-9.28*clamp(dot(n,v),0.,1.)))*k.x+k.y;
    vec2 share=vec2(-1.04,1.04)*edge+k.zw;
    return mix(shine,distant(r),skyExposure*smoothstep(-.17,.37,r.y))*(f0*share.x+share.y);
  }
  if(opticalQuality==0||level<.02||rough>.84)return vec3(0.);
  float rim=pow(1.-clamp(dot(v,n),0.,1.),5.);
  vec3 f=mix(f0,max(vec3(1.-rough),f0),rim);
  float air=skyExposure*smoothstep(-.17,.37,r.y);
  vec3 reflected=mix(room*.64,distant(r),air);
  return reflected*f*(1.-rough*.87)*min(1.,level*3.4);
}
vec3 projectedReflection(vec3 p,vec3 n,vec3 v,vec3 fallback,out float strength) {
  strength=0.;
  if(waterPlane.y==0.||abs(n.y)<.53)return fallback;
  float confidence=1.-smoothstep(.032,.32,abs(p.y-waterPlane.x));
  if(confidence<=.001)return fallback;
  vec4 q=reflectedClip*vec4(p,1.);
  if(q.w<=.012)return fallback;
  vec2 uv=q.xy/q.w*.5+.5;
  vec3 normalOffset=mat3(viewMatrix)*(n-vec3(0.,1.,0.));
  uv+=normalOffset.xy*vec2(.163,-.293)*min(1.,q.w*.47);
  vec2 edge=smoothstep(vec2(.001),vec2(.037),min(uv,1.-uv));
  vec4 sampleValue=textureLod(reflectedScene,uv,0.);
  vec3 light=sampleValue.a<.001?distant(reflect(-v,n)):sampleValue.rgb;
  strength=edge.x*edge.y*confidence;
  return mix(fallback,light,strength);
}
vec3 transmittedLight(vec3 p,vec3 n,vec3 v,vec3 light,vec3 room,bool pool) {
  vec2 uv=gl_FragCoord.xy/vec2(textureSize(behind,0));
  vec4 initial=textureLod(behind,uv,0.);
  vec3 start=(viewMatrix*vec4(p,1.)).xyz;
  float gap=max(.0,initial.a+start.z);
  vec4 hit=initial;
  vec3 incoming=refract(-v,n,pool?.7502:.6667);
  vec3 ray=mat3(viewMatrix)*incoming;
  float path=gap/max(.19,-ray.z);
  if(pool && gap>.003 && ray.z<-.04&&opticalQuality>0){
    // March through the submerged pixels instead of guessing a depth
    // for an oblique floor. Keep the nearest crossing, not the wall on
    // the opposite bank. Discard hits on objects in front of the water.
    float nearT=.0;
    for(int i=1;i<=12;i++){
      float t=.012+float(i*i)*.036;
      vec3 q=start+ray*t;
      vec4 clip=lensProjection*vec4(q,1.);
      vec2 st=clip.xy/clip.w*.5+.5;
      if(any(lessThanEqual(st,vec2(0.)))||any(greaterThanEqual(st,vec2(1.))))break;
      vec4 sampleAt=textureLod(behind,st,0.);
      if(sampleAt.a<-start.z-.014)break;
      if(sampleAt.a+q.z<=.0){
        float farT=t;
        for(int j=0;j<4;j++){
          float mid=(nearT+farT)*.5;
          q=start+ray*mid;
          clip=lensProjection*vec4(q,1.);
          st=clip.xy/clip.w*.5+.5;
          sampleAt=textureLod(behind,st,0.);
          if(sampleAt.a+q.z<0.)farT=mid;else nearT=mid;
        }
        float confidence=1.-smoothstep(.15,.65,abs(sampleAt.a+q.z));
        vec2 border=smoothstep(vec2(.001),vec2(.056),min(st,1.-st));
        confidence*=border.x*border.y;
        hit=mix(initial,sampleAt,confidence);
        path=mix(path,farT,confidence);
        break;
      }
      nearT=t;
    }
  }
  float eyeZ=max(.001,-start.z);
  float distanceBehind=max(0.,hit.a-eyeZ)*length(start)/eyeZ;
  vec3 colour=hit.rgb;
  if(!pool){
    float air=hit.a>224.?0.:distanceBehind*hazeDensity;
    colour=mix(colour,backgroundHaze,1.-exp(-air*(.23+.34*air)));
    float rim=pow(1.-clamp(dot(n,v),0.,1.),5.);
    float dust=.058+.12*noise(vUv*vec2(4.,31.))+.052*noise(vUv*vec2(61.,1.21));
    float opacity=mix(dust,.58,rim);
    return mix(colour*vec3(.90,.959,.986),light,opacity);
  }
  float fresnel=.0204+.9796*pow(1.-max(.0,min(1.,dot(n,v))),5.);
  vec3 tint=exp(-min(vec3(8.),path*vec3(.91,.224,.143)));
  vec3 scattered=light*.39+room*vec3(.016,.24,.27);
  vec3 through=mix(scattered,colour,tint);
  float confidence=0.;
  vec3 mirror=projectedReflection(p,n,v,room,confidence);
  float w=opticalQuality>0?fresnel*mix(.34,1.,confidence):0.;
  return mix(through,mirror,w)+light*(.062+.155*(1.-fresnel));
}
`
