// A sealed window is a shallow object on an opaque wall. Continue the
// sightline into a second, unreachable run of rooms. The ray is in metres
// relative to the sill, so the view changes with the eye, not the screen.
export const interiorGLSL = /* glsl */ `
vec3 behindGlass(vec2 uv, vec3 v, vec3 face, bool cold, float power) {
  vec2 slope=-vec2(dot(v,cross(face,vec3(0.,1.,0.))),v.y)/max(.07,dot(v,face));
  float pitch=cold?3.81:4.27;
  float halfWidth=cold?2.67:3.51;
  float roof=cold?3.19:2.79;
  vec2 end=vec2(slope.x>0.?halfWidth:-halfWidth,slope.y>0.?roof:0.);
  vec2 t=abs(end-uv)/max(abs(slope),vec2(1e-6));
  float wall=min(t.x,t.y);
  float depth=min(wall,pitch*5.);
  float blur=clamp(length(fwidth(uv))*(1.+length(slope))*.83,.004,.15);
  vec3 pigment=cold?vec3(.38,.62,.75):vec3(.79,.62,.35);
  vec3 key=cold?vec3(.45,.71,1.):vec3(1.,.9,.62);
  float trans=1.;
  vec3 result=vec3(0.);
  // Alternating partitions with a wide central gap. See the next door
  // through the previous one, even with the pane viewed at an angle.
  for(int i=1;i<=5;i++){
    float z=pitch*float(i)-1.;
    if(z>=depth)break;
    vec2 pt=uv+slope*z;
    float x=abs(pt.x-(cold?0.:.46*cos(float(i)*3.14)));
    float rim=max(x-(cold?1.08:1.42),pt.y-2.24);
    float solid=smoothstep(-blur,blur,rim);
    float reveal=smoothstep(.05,.094+blur,rim);
    vec3 panel=mix(vec3(.076,.064,.041),pigment,reveal);
    if(cold&&pt.y<1.06)panel*=vec3(.29,.51,.45);
    float top=1.-smoothstep(.046,.076+blur,abs(pt.y-2.48));
    float lamp=top*(1.-smoothstep(.43,.51+blur,x));
    float live=mix(1.,power,mod(float(i),2.));
    vec3 lit=panel*(.065+.26*pt.y/roof)+key*(2.63*lamp);
    result+=trans*solid*lit*exp(-z*.074)*(.12+.88*live);
    trans*=1.-solid;
    if(trans<.001)break;
  }
  vec2 p=uv+slope*depth;
  vec2 bay=vec2(p.x,mod(depth+pitch*.5,pitch)-pitch*.5);
  float pool=exp(-.43*dot(bay,bay));
  vec3 room;
  if(depth>=pitch*5.)room=key*.26;
  else if(t.x<t.y){
    float door=step(abs(bay.y),.65)*step(p.y,2.22);
    room=pigment*(.63-.52*door)*(.13+.38*p.y/roof);
    if(cold&&p.y<1.06)room*=vec3(.26,.53,.49);
    room*=.78+.22*cos(depth*6.283/pitch);
  }else if(slope.y>0.){
    vec2 tile=abs(fract(vec2(p.x,depth)/.611)-.5);
    float seam=smoothstep(.431,.49,max(tile.x,tile.y));
    float bulb=1.-smoothstep(-blur,blur,max(abs(bay.x)-.75,abs(bay.y)-.21));
    room=key*(.081-.025*seam+pool*.46+5.*bulb);
  }else{
    room=pigment*(.044+pool*.19);
    if(cold)room+=key*pow(pool,3.)*.28;
  }
  result+=trans*room*exp(-.061*depth)*(.21+.79*power);
  float frost=noise(uv*vec2(112.,13.))*.06+noise(uv*5.13)*.11;
  return result*(.97-frost)+key*(.009+.085*frost);
}
`

// A framed print repeats the house seen from its own upstairs windows.
// Pigment, roofs and the treeline all live in the frame's coordinates.
export const homesteadGLSL = /* glsl */ `
vec3 homestead(vec2 p, float night, float phase) {
  float horizon=.4+.055*sin(4.*p.x)+.041*noise(vec2(p.x*12.,1.73));
  float trees=noise(vec2(p.x*27.,.78))*.12+noise(vec2(p.x*112.,.23))*.031;
  float y=p.y-horizon;
  vec3 sky=mix(vec3(.33,.38,.46),vec3(.035,.071,.14),smoothstep(.31,1.,p.y));
  sky+=.079*noise(p*vec2(2.,13.));
  vec3 hill=mix(vec3(.18,.17,.12),vec3(.024,.046,.052),smoothstep(-.4,.1,y));
  vec3 c=mix(hill,sky,smoothstep(trees,trees+.009,y));
  vec2 q=p-vec2(.51,.392);
  float x=abs(q.x);
  float roof=.25-x*.6;
  if(q.y>0.&&q.y<.161&&x<.168) {
    c=vec3(.47,.42,.32)*(.51+.17*sin(225.*q.y));
    if(x<.024 && q.y<.076)c*=.14;
    vec2 panes=abs(fract((q+vec2(.027,.017))*vec2(9.1,12.))-.5);
    if(x>.021&&x<.136&&max(panes.x,panes.y)<.21){
      bool occupied=q.x>.0&&q.y>.075;
      c=occupied?vec3(1.,.61,.27)*(.87+.21*phase):vec3(.026,.028,.027);
    }
  }
  if((q.y<roof&&q.y>.151&&x<.188)||(q.x<-.071&&q.x>-.094&&q.y>.16&&q.y<.261))
    c=vec3(.057,.041,.038);
  if(q.y<0.&&abs(q.x-.066*sin(24.*q.y))<.014-q.y*.19)c*=1.81;
  return mix(c*vec3(1.3,1.11,.88),c*vec3(.18,.39,.78),night);
}
`
