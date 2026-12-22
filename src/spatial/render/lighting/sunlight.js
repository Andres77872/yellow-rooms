// Pixel offsets in sunTile.xy, side in texels and world metres per texel.
// The same projections drive surface shadows, shafts and suspended dust.
export const solarGLSL = /* glsl */ `
uniform highp sampler2D sunMap;
uniform mat4 sunClip[3];
uniform vec4 sunTile[3];
uniform float sunTexel;
vec3 projectSun(vec3 p,int ring) {
  return (sunClip[ring]*vec4(p,1.)).xyz*.5+.5;
}
float coverage(vec3 q) {
  return .5-max(max(abs(q.x-.5),abs(q.y-.5)),abs(q.z-.5));
}
float sunDepth(vec2 st,vec4 tile) {
  vec2 uv=(tile.xy+clamp(st,vec2(.5),vec2(tile.z-.5)))*vec2(.66666667,1.)*sunTexel;
  return textureLod(sunMap,uv,0.).r;
}
float sunAt(vec3 p) {
  for(int i=0;i<3;i++) {
    vec3 uv=projectSun(p,i);
    if(coverage(uv)<.009)continue;
    return step(uv.z-.000014,sunDepth(uv.xy*sunTile[i].z,sunTile[i]));
  }
  return 0.;
}
`

export const penumbraGLSL = /* glsl */ `
float softSun(vec3 p,vec3 n,int ring,float cosine) {
  vec4 tile=sunTile[ring];
  vec3 uv=projectSun(p+n*tile.w*(1.46-.98*cosine),ring);
  vec2 xy=uv.xy*tile.z;
  float bias=.000004+.0032*tile.w*(1.36-cosine);
  float limit=uv.z-bias;
  float radius=1.13;
  int count=4;
  if(ring<2&&shadowQuality>1){
    // Estimate the angular blur from the separation of silhouette and
    // receiver. Thin roof bars remain crisp at contact.
    float total=0.,countBlocker=0.;
    for(int i=0;i<5;i++){
      float z=sunDepth(xy+diskTap(i)*3.6,tile);
      if(z<limit-bias){total+=z;countBlocker+=1.;}
    }
    if(countBlocker>0.){
      float metres=456.*(limit-total/countBlocker);
      radius=clamp(metres*sunDisk/tile.w,1.,ring==0?8.:3.6);
    }
    count=shadowQuality>3?16:8;
  }
  float visibility=0.;
  for(int i=0;i<count;i+=4){
    vec2 a=diskTap(i)*radius,b=diskTap(i+1)*radius,c=diskTap(i+2)*radius,d=diskTap(i+3)*radius;
    vec4 z=vec4(sunDepth(xy+a,tile),sunDepth(xy+b,tile),sunDepth(xy+c,tile),sunDepth(xy+d,tile));
    vec4 reach=vec4(length(a),length(b),length(c),length(d));
    visibility+=dot(step(limit-bias*.59*reach,z),vec4(1.));
  }
  return visibility/float(count);
}
float daylight(vec3 p,vec3 normal) {
  float nl=dot(normal,sunDir);
  if(nl<-.02)return 0.;
  float shade=0.,remain=1.;
  for(int i=0;i<3;i++) {
    float edge=coverage(projectSun(p,i));
    if(edge<=.012)continue;
    float w=smoothstep(.012,.104,edge)*remain;
    shade+=w*softSun(p,normal,i,max(.0,nl));
    remain-=w;
    if(remain<=.001)break;
  }
  return shade+remain;
}
`
