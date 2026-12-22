import { REACH, ROW, ROW_BITS } from './probes.js'

// Shaders that follow light through a level while it loads. Values are kept
// as the surface shader uses them: a diffuse surface sends back its
// reflectance times the sum of direct and indirect light. Every result is
// packed into 32-bit integers, which any WebGL 2 device can write.
//
// Leave the texels past the end with a return. After a discard, Vulkan keeps
// some of them at work with no data, and they walk through the whole tree.
//
// Bound a loop that traces rays by a uniform, even where the number never
// changes. The OpenGL driver writes out each turn of a loop whose length it
// knows, and a traversal is long.

export const quadVertex = /* glsl */ `#version 300 es
void main(){
  gl_Position=vec4(vec2(gl_VertexID&1,gl_VertexID>>1)*4.-1.,0.,1.);
}`

// Closest hit through a binary tree. The nearer child goes first, and the
// other waits on a short stack.
const traversal = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
uniform sampler2D nodes,tris,quads;
// Two, the ends of the way of a mechanism.
uniform int stops;
const float FAR=1e5;
ivec2 at(int i){ return ivec2(i&${ROW - 1},i>>${ROW_BITS}); }

// Distance, barycentric coordinates, and the triangle counted from one. The
// sign tells which of its two sides was hit. Zero is open sky. There is one
// hit for each stop of the mechanisms.
struct Hits{ vec4 a; vec4 b; };

Hits closest(vec3 o,vec3 d,float reach){
  vec3 inv=1./mix(d,vec3(1e-9),lessThan(abs(d),vec3(1e-9)));
  vec4 a=vec4(reach,0.,0.,0.),b=a;
  int stack[32];
  int top=0,node=0;
  for(int guard=0;guard<2048;guard++){
    if(node>=0){
      vec4 l=texelFetch(nodes,at(4*node),0),r=texelFetch(nodes,at(4*node+2),0);
      vec3 l0=(l.xyz-o)*inv,l1=(texelFetch(nodes,at(4*node+1),0).xyz-o)*inv;
      vec3 r0=(r.xyz-o)*inv,r1=(texelFetch(nodes,at(4*node+3),0).xyz-o)*inv;
      vec3 ln=min(l0,l1),lf=max(l0,l1),rn=min(r0,r1),rf=max(r0,r1);
      float far=max(a.x,b.x);
      float left=max(max(ln.x,ln.y),max(ln.z,0.)),right=max(max(rn.x,rn.y),max(rn.z,0.));
      bool goLeft=left<=min(min(lf.x,lf.y),min(lf.z,far));
      bool goRight=right<=min(min(rf.x,rf.y),min(rf.z,far));
      int near=int(l.w),other=int(r.w);
      if(goLeft&&goRight){
        if(right<left){ int swap=near;near=other;other=swap; }
        stack[top++]=other;
        node=near;
        continue;
      }
      if(goLeft||goRight){ node=goLeft?near:other; continue; }
    }else{
      int i=-1-node;
      for(int leaf=0;leaf<256;leaf++,i++){
        vec4 p=texelFetch(tris,at(3*i),0),u=texelFetch(tris,at(3*i+1),0),v=texelFetch(tris,at(3*i+2),0);
        vec3 h=cross(d,v.xyz);
        float det=dot(u.xyz,h);
        if(abs(det)>1e-12){
          float k=1./det;
          vec3 s=o-p.xyz,q=cross(s,u.xyz);
          vec2 w=vec2(dot(s,h),dot(d,q))*k;
          float t=dot(v.xyz,q)*k;
          if(t>1e-4&&w.x>-1e-5&&w.y>-1e-5&&w.x+w.y<1.00001){
            vec4 hit=vec4(t,w,(p.w+1.)*sign(det));
            int there=int(u.w);
            if((there&1)!=0&&t<a.x)a=hit;
            if((there&2)!=0&&t<b.x)b=hit;
          }
        }
        if(v.w>.5)break;
      }
    }
    if(top==0)break;
    node=stack[--top];
  }
  return Hits(a,b);
}

// Whether something stands in the way at each stop.
bvec2 blocked(vec3 o,vec3 d,float far){
  vec3 inv=1./mix(d,vec3(1e-9),lessThan(abs(d),vec3(1e-9)));
  bvec2 done=bvec2(false);
  int stack[32];
  int top=0,node=0;
  for(int guard=0;guard<2048;guard++){
    if(node>=0){
      vec4 l=texelFetch(nodes,at(4*node),0),r=texelFetch(nodes,at(4*node+2),0);
      vec3 l0=(l.xyz-o)*inv,l1=(texelFetch(nodes,at(4*node+1),0).xyz-o)*inv;
      vec3 r0=(r.xyz-o)*inv,r1=(texelFetch(nodes,at(4*node+3),0).xyz-o)*inv;
      vec3 ln=min(l0,l1),lf=max(l0,l1),rn=min(r0,r1),rf=max(r0,r1);
      bool goLeft=max(max(ln.x,ln.y),max(ln.z,0.))<=min(min(lf.x,lf.y),min(lf.z,far));
      bool goRight=max(max(rn.x,rn.y),max(rn.z,0.))<=min(min(rf.x,rf.y),min(rf.z,far));
      if(goLeft){
        if(goRight)stack[top++]=int(r.w);
        node=int(l.w);
        continue;
      }
      if(goRight){ node=int(r.w); continue; }
    }else{
      int i=-1-node;
      for(int leaf=0;leaf<256;leaf++,i++){
        vec4 p=texelFetch(tris,at(3*i),0),u=texelFetch(tris,at(3*i+1),0),v=texelFetch(tris,at(3*i+2),0);
        vec3 h=cross(d,v.xyz);
        float det=dot(u.xyz,h);
        if(abs(det)>1e-12){
          float k=1./det;
          vec3 s=o-p.xyz,q=cross(s,u.xyz);
          vec2 w=vec2(dot(s,h),dot(d,q))*k;
          float t=dot(v.xyz,q)*k;
          if(t>1e-4&&t<far&&w.x>-1e-5&&w.y>-1e-5&&w.x+w.y<1.00001){
            int there=int(u.w);
            done=bvec2(done.x||(there&1)!=0,done.y||(there&2)!=0);
            if(all(done))return done;
          }
        }
        if(v.w>.5)break;
      }
    }
    if(top==0)break;
    node=stack[--top];
  }
  return done;
}

uint scramble(uint v){
  uint s=v*747796405u+2891336453u;
  uint w=((s>>((s>>28u)+4u))^s)*277803737u;
  return (w>>22u)^w;
}
vec4 randoms(int id){
  uint a=scramble(uint(id)),b=scramble(a),c=scramble(b),e=scramble(c);
  return vec4(uvec4(a,b,c,e)>>8)/16777216.;
}
// Additive recurrence over four dimensions. Successive points fill the gaps.
vec4 sequence(vec4 start,int i){
  return fract(start+float(i)*vec4(.8566748838545,.7338918566271,.6287067210378,.5385972572236));
}
void frame(vec3 n,out vec3 t,out vec3 b){
  float s=n.z<0.?-1.:1.,k=-1./(s+n.z),m=n.x*n.y*k;
  t=vec3(1.+s*n.x*n.x*k,s*m,-s*n.x);
  b=vec3(m,s+n.y*n.y*k,-n.y);
}
vec3 cosineRay(vec2 r,vec3 n){
  vec3 t,b;
  frame(n,t,b);
  float a=6.2831853*r.x,q=sqrt(r.y);
  return normalize(t*(cos(a)*q)+b*(sin(a)*q)+n*sqrt(max(0.,1.-r.y)));
}
// Light at both stops as half floats, and a word for flags.
uvec4 pack(vec3 a,vec3 b,uint flags){
  return uvec4(packHalf2x16(a.rg),packHalf2x16(vec2(a.b,b.r)),packHalf2x16(b.gb),flags);
}
void unpack(uvec4 v,out vec3 a,out vec3 b){
  vec2 x=unpackHalf2x16(v.x),y=unpackHalf2x16(v.y),z=unpackHalf2x16(v.z);
  a=vec3(x,y.x);
  b=vec3(y.y,z);
}
`

// A quad and the grid of patches that hold its light, one set per side.
const patches = /* glsl */ `
struct Quad{ vec3 a,b,c,d; vec4 grid; bool whole; };
Quad quadAt(int q){
  vec4 a=texelFetch(quads,at(5*q+1),0);
  return Quad(a.xyz,texelFetch(quads,at(5*q+2),0).xyz,texelFetch(quads,at(5*q+3),0).xyz,
    texelFetch(quads,at(5*q+4),0).xyz,texelFetch(quads,at(5*q),0),a.w>.5);
}
// Lifted a little off the surface, along the side that is asked for.
vec3 pointOn(Quad q,vec2 cell,vec2 r,float side,out vec3 normal){
  vec2 st=(cell+r)/q.grid.yz;
  if(!q.whole)st=vec2(max(st.x,st.y),min(st.x,st.y));
  bool first=st.x>=st.y;
  vec3 u=q.c-q.a,v=first?q.b-q.a:q.d-q.a;
  normal=normalize(first?cross(v,u):cross(u,v))*side;
  return q.a+u*min(st.x,st.y)+v*abs(st.x-st.y)+normal*.004;
}
bvec2 between(vec3 a,vec3 b){
  vec3 d=b-a;
  float far=length(d);
  return far<.002?bvec2(false):blocked(a,d/far,far-.001);
}
`

// Light leaving the patch that a ray has hit, or arriving from the sky.
const arriving = /* glsl */ `
uniform highp usampler2D glow;
uniform vec3 skyUp,skyDown;
uniform int tries;
vec3 outside(vec3 d){
  return mix(skyDown,skyUp,smoothstep(-.046,.59,d.y));
}
void leaving(vec4 hit,vec3 o,vec3 d,out vec3 a,out vec3 b){
  int source=int(abs(hit.w))-1;
  vec4 grid=texelFetch(quads,at(5*(source>>1)),0);
  vec2 st=((source&1)==0?vec2(hit.y+hit.z,hit.z):vec2(hit.y,hit.y+hit.z))*grid.yz;
  ivec2 cells=ivec2(grid.yz),cell=clamp(ivec2(st),ivec2(0),cells-1);
  int first=int(grid.x)+(hit.w<0.?cells.x*cells.y:0);
  uvec4 light=texelFetch(glow,at(first+cell.x+cells.x*cell.y),0);
  #ifndef ROUGH
  if((light.w&1u)!=0u){
    // A wall stands on this patch, and its light is that of the side where its
    // middle lies. From the other side, read a neighbour that is in view. The
    // inside of a small thing has none, and stays dark.
    Quad q=quadAt(source>>1);
    float side=hit.w<0.?-1.:1.;
    vec2 off=st-vec2(cell)-.5;
    ivec2 along=ivec2(off.x<0.?-1:1,0),across=ivec2(0,off.y<0.?-1:1),next=cell;
    if(abs(off.y)>abs(off.x)){ ivec2 swap=along;along=across;across=swap; }
    bool found=false;
    for(int i=0;i<tries&&!found;i++){
      if(i>0)next=cell+(i==1?along:across);
      if(any(lessThan(next,ivec2(0)))||any(greaterThanEqual(next,cells)))continue;
      vec3 n,middle=pointOn(q,vec2(next),vec2(.5),side,n)+n*.016;
      found=!any(between(o+d*hit.x+n*.02,middle));
    }
    light=found?texelFetch(glow,at(first+next.x+cells.x*next.y),0):uvec4(0u);
  }
  #endif
  unpack(light,a,b);
}
void arrive(Hits h,vec3 o,vec3 d,out vec3 a,out vec3 b){
  a=b=outside(d);
  bool same=h.a==h.b;
  for(int stop=0;stop<stops;stop++){
    vec4 hit=stop==0?h.a:h.b;
    if(hit.w!=0.){
      vec3 x,y;
      leaving(hit,o,d,x,y);
      if(stop==0)a=x;
      if(stop==1||same)b=y;
    }
    if(same)break;
  }
}
float brightest(vec3 a,vec3 b){
  vec3 c=max(a,b);
  return max(c.r,max(c.g,c.b));
}
// Less light than this is black at any exposure. It gets into closed things
// through their cracks.
const float DARK=6e-4;
`

// Lamps as the surfaces see them, with the falloff, cone and tube response of
// directLights. There the light of a lamp fades to nothing at its radius, to
// keep the lists short. The rest of it goes on here, several times as far, and
// is part of what the probes hold.
const lamplight = (most) => /* glsl */ `
uniform highp usampler2D cellTable,farTable;
uniform sampler2D lamps;
uniform vec4 cellBase,farBase;
uniform vec3 cellExtent,farExtent;
uniform float farther;
uniform int picks;
vec4 lamp(int row,int part){ return texelFetch(lamps,ivec2(part,row),0); }
uint word(highp usampler2D table,int i){ return texelFetch(table,ivec2(i&1023,i>>10),0).r; }
ivec2 listAt(highp usampler2D table,vec4 base,vec3 extent,vec3 p){
  vec3 v=floor((p-base.xyz)*base.w);
  if(!all(greaterThanEqual(v,vec3(0.)))||!all(lessThan(v,extent)))return ivec2(0);
  int c=int(v.x+extent.x*(v.y+extent.y*v.z));
  return ivec2(word(table,c),word(table,c+1));
}
// Light on a surface that faces the lamp, for one of its stops. The fade is
// the part that surfaces draw, and what is left at this distance.
vec3 lampAt(int row,vec3 p,out vec3 dir,out vec2 fade){
  vec4 place=lamp(row,0),rgb=lamp(row,1);
  vec3 to=place.xyz-p;
  float dist2=dot(to,to),r2=place.w*place.w;
  dir=to*inversesqrt(max(1e-5,dist2));
  vec2 far=dist2/vec2(r2,r2*farther);
  far*=far;
  fade=max(vec2(0.),1.-far*vec2(1.,far.y));
  fade*=fade;
  if(fade.y<=0.||max(rgb.r,max(rgb.g,rgb.b))<=0.)return vec3(0.);
  vec4 shape=lamp(row,2),spot=lamp(row,3);
  float strength=mix(1.,max(0.,dir.y),rgb.w);
  if(spot.w>=0.)strength*=smoothstep(spot.w,mix(spot.w,1.,.51),-dot(dir,spot.xyz));
  return rgb.rgb*strength*.305/(dist2+.24+.07*dot(shape.xyz,shape.xyz)+shape.w*shape.w);
}
// The way to a point of the lamp, and how far to look for something before it.
vec4 toLamp(int row,vec3 p,float r){
  vec3 to=lamp(row,0).xyz+lamp(row,2).xyz*.92*(2.*r-1.)-p;
  float d=length(to);
  return vec4(to/max(d,1e-4),d-.02);
}
// A lamp that travels needs a ray from each of its places.
bool travels(int row){ return lamp(row,0)!=lamp(row+1,0)||lamp(row,2)!=lamp(row+1,2); }
// The part of a lamp that surfaces leave out, at both stops, before shadows.
// Patches ask for the lamps past their radius. The others have a ray each.
struct Rest{ vec3 a,b,toA,toB; float weight; };
Rest restOf(int row,vec3 p,vec3 n,bool patched){
  vec2 near,last;
  Rest r;
  r.a=lampAt(row,p,r.toA,near);
  r.b=lampAt(row+1,p,r.toB,last);
  r.a*=patched?(near.x>0.?0.:near.y*max(0.,dot(n,r.toA))):near.y-near.x;
  r.b*=patched?(last.x>0.?0.:last.y*max(0.,dot(n,r.toB))):last.y-last.x;
  r.weight=dot(r.a+r.b,vec3(.213,.715,.072));
  return r;
}
// Picks a few lamps of a long list by the light that they would send, and
// fewer of them where they add little to what is there already.
int chosen[${most}],picked;
float choose(vec3 p,vec3 n,bool patched,float u,float there){
  ivec2 list=listAt(farTable,farBase,farExtent,p);
  float total=0.,sum=0.;
  for(int j=list.x;j<list.y;j++)total+=restOf(2*int(word(farTable,j)),p,n,patched).weight;
  picked=0;
  if(!(total>1e-6))return 0.;
  float part=total/(total+there);
  int wanted=clamp(int(ceil(float(picks)*part*part)),4,picks);
  float share=total/float(wanted),next=share*u;
  for(int j=list.x;j<list.y&&picked<wanted;j++){
    int row=2*int(word(farTable,j));
    sum+=restOf(row,p,n,patched).weight;
    for(;picked<wanted&&sum>next;picked++){ chosen[picked]=row; next+=share; }
  }
  return share;
}
`

const ownPatch = /* glsl */ `
uniform highp usampler2D owner;
uniform int count;
Quad quad;
vec2 cell;
float side;
vec3 colour;
bool findPatch(int id){
  if(id>=count)return false;
  quad=quadAt(int(texelFetch(owner,at(id),0).r));
  int m=int(quad.grid.y),n=int(quad.grid.z),k=id-int(quad.grid.x),rgb=int(quad.grid.w);
  side=1.;
  if(k>=m*n){ k-=m*n; side=-1.; }
  cell=vec2(k%m,k/m);
  colour=vec3(rgb>>16,(rgb>>8)&255,rgb&255)/255.;
  return true;
}
`

// Lamps and sun on every patch, with a shadow ray to a point of the source.
export const directFragment = /* glsl */ `#version 300 es
${traversal}
${patches}
${ownPatch}
${lamplight(16)}
layout(location=0) out highp uvec4 result;
uniform vec3 sun,sunDir;
uniform float sunDisk;
uniform int samples,sides;
vec3 received(int row,vec3 p,vec3 n){
  vec3 dir;
  vec2 fade;
  vec3 light=lampAt(row,p,dir,fade);
  return fade.x>0.?light*fade.y*max(0.,dot(n,dir)):vec3(0.);
}
void main(){
  int id=int(gl_FragCoord.x)+${ROW}*int(gl_FragCoord.y);
  result=uvec4(0u);
  if(!findPatch(id))return;
  // A patch that lies across a wall keeps the light of one side only, and then
  // the points where it samples the lamps have to be on that side too.
  vec4 start=randoms(id);
  vec3 n,middle=pointOn(quad,cell,vec2(.5),side,n)+n*.016;
  bool split=false;
  uint behind=0u;
  for(int i=0;i<sides+samples&&(i<sides||split);i++){
    float turn=6.2831853*float(i)/float(sides);
    vec2 r=vec2(cos(turn),sin(turn));
    r=i<sides?.5+r*(.46/max(abs(r.x),abs(r.y))):sequence(start,i-sides).xy;
    if(!any(between(middle,pointOn(quad,cell,r,side,n)+n*.016)))continue;
    if(i>=sides)behind|=1u<<(i-sides);
    else{ split=true; i=sides-1; }
  }
  // Lamps past their radius, a few of them for the whole patch.
  float share=choose(middle,n,true,start.x,0.)*float(samples);
  vec3 a=vec3(0.),b=vec3(0.);
  float taken=0.;
  for(int s=0;s<samples;s++){
    if((behind>>s&1u)!=0u)continue;
    vec4 r=sequence(start,s);
    vec3 p=pointOn(quad,cell,r.xy,side,n);
    taken+=1.;
    ivec2 list=listAt(cellTable,cellBase,cellExtent,p);
    // First the lamps, then this part of those that are far, and then the sun.
    // One loop for all: a program holds a traversal for each place that asks.
    int far=list.y+(picked+samples-1-s)/samples;
    for(int j=list.x;j<=far;j++){
      int row=-1;
      vec3 x=vec3(0.),y=x;
      if(j<list.y){
        row=2*int(word(cellTable,j));
        x=received(row,p,n);
        y=received(row+1,p,n);
      }else if(j<far){
        row=chosen[(j-list.y)*samples+s];
        Rest rest=restOf(row,middle,n,true);
        if(rest.weight>0.){ x=rest.a*(share/rest.weight); y=rest.b*(share/rest.weight); }
      }else x=y=sun*.305*max(0.,dot(n,sunDir));
      if(x==vec3(0.)&&y==vec3(0.))continue;
      bool two=row>=0&&travels(row);
      for(int i=0;i<stops&&(i==0||two);i++){
        vec4 to=vec4(0.,0.,0.,FAR);
        if(row<0){
          vec3 t,u;
          frame(sunDir,t,u);
          float turn=6.2831853*r.z;
          to.xyz=normalize(sunDir+(t*cos(turn)+u*sin(turn))*sunDisk*sqrt(r.w));
        }else to=toLamp(row+i,p,fract(r.z+.618034*float(max(0,j-list.y))));
        bvec2 shut=blocked(p,to.xyz,to.w);
        if(i==0&&!shut.x)a+=x;
        if((i==1||!two)&&!shut.y)b+=y;
      }
    }
  }
  taken=max(1.,taken);
  result=pack(a/taken,b/taken,split?1u:0u);
}`

// One more bounce. The result is what each patch sends back to the room.
export const bounceFragment = /* glsl */ `#version 300 es
${traversal}
${patches}
${arriving}
${ownPatch}
layout(location=0) out highp uvec4 result;
uniform highp usampler2D direct;
uniform int rays,offset;
uniform float blend;
void main(){
  ivec2 texel=ivec2(gl_FragCoord.xy);
  int id=texel.x+${ROW}*texel.y;
  result=uvec4(0u);
  if(!findPatch(id))return;
  uvec4 own=texelFetch(direct,texel,0);
  bool split=(own.w&1u)!=0u;
  vec4 start=randoms(id);
  vec3 a=vec3(0.),b=vec3(0.),x,y;
  for(int i=0;i<rays;i++){
    vec4 r=sequence(start,offset+i);
    vec3 n,p=pointOn(quad,cell,split?mix(vec2(.5),r.zw,.1):r.zw,side,n),d=cosineRay(r.xy,n);
    arrive(closest(p,d,FAR),p,d,x,y);
    a+=x;
    b+=y;
  }
  float k=1./float(rays);
  unpack(own,x,y);
  a=colour*(x+a*k);
  b=colour*(y+b*k);
  if(blend<1.){
    unpack(texelFetch(glow,texel,0),x,y);
    a=mix(x,a,blend);
    b=mix(y,b,blend);
  }
  result=pack(a,b,own.w);
}`

// Where a probe stands, by its place in the list of a pass.
const places = /* glsl */ `
uniform highp usampler2D bricks,order;
uniform vec3 probeOrigin[2],probeStep[2];
uniform int coarse,count;
vec3 pitch;
bool findProbe(int i,out vec3 p){
  if(i>=count)return false;
  int id=int(texelFetch(order,at(i),0).r),level=id>=coarse?1:0;
  uint k=texelFetch(bricks,at(id>>3),0).r;
  ivec3 c=2*ivec3(k&2047u,(k>>11)&1023u,k>>21)+ivec3(id&1,(id>>1)&1,(id>>2)&1);
  pitch=probeStep[level];
  p=probeOrigin[level]+pitch*vec3(c);
  return true;
}
`

// What the longer passes can leave out. A probe inside a solid or behind the
// walls of a building sees surfaces that no lamp reaches, but for a crack.
// State two is a probe in the light, one a dark room, and zero the inside of a
// thing or the void around the building. Four more if anything stands in the
// cell that begins at the probe.
export const scanFragment = /* glsl */ `#version 300 es
${traversal}
${patches}
${arriving}
${places}
layout(location=0) out highp uvec4 result;
uniform int looks;
bool occupied(vec3 low,vec3 high){
  int stack[32];
  int top=0,node=0;
  for(int guard=0;guard<4096;guard++){
    if(node<0){
      int i=-1-node;
      for(int leaf=0;leaf<256;leaf++,i++){
        vec4 p=texelFetch(tris,at(3*i),0),v=texelFetch(tris,at(3*i+2),0);
        vec3 a=p.xyz+texelFetch(tris,at(3*i+1),0).xyz,b=p.xyz+v.xyz;
        if(all(lessThan(min(p.xyz,min(a,b)),high))&&all(greaterThan(max(p.xyz,max(a,b)),low)))return true;
        if(v.w>.5)break;
      }
      if(top==0)break;
      node=stack[--top];
      continue;
    }
    vec4 l=texelFetch(nodes,at(4*node),0),r=texelFetch(nodes,at(4*node+2),0);
    bool goLeft=all(lessThan(l.xyz,high))&&all(greaterThan(texelFetch(nodes,at(4*node+1),0).xyz,low));
    bool goRight=all(lessThan(r.xyz,high))&&all(greaterThan(texelFetch(nodes,at(4*node+3),0).xyz,low));
    if(goLeft&&goRight)stack[top++]=int(r.w);
    if(goLeft||goRight)node=int(goLeft?l.w:r.w);
    else if(top>0)node=stack[--top];
    else break;
  }
  return false;
}
void main(){
  vec3 p;
  result=uvec4(0u);
  if(!findProbe(int(gl_FragCoord.x)+${ROW}*int(gl_FragCoord.y),p))return;
  int found=0,away=0;
  float room=0.;
  for(int i=0;i<looks;i++){
    float z=1.-(2.*float(i)+1.)/float(looks),s=sqrt(1.-z*z),turn=2.3999632*float(i);
    vec3 d=vec3(cos(turn)*s,z,sin(turn)*s),x,y;
    Hits h=closest(p,d,FAR);
    arrive(h,p,d,x,y);
    found+=int(brightest(x,y)>DARK);
    away+=int(h.a.w==0.||h.b.w==0.);
    room+=min(2.,min(h.a.x,h.b.x))/float(looks);
  }
  result.r=(found>3?2u:room>1.&&away==0?1u:0u)|(occupied(p-.02*pitch,p+1.02*pitch)?4u:0u);
}`

// Light around each probe, gathered over several passes: the mean of each stop
// and, per channel, the mean of the light times its direction.
export const gatherFragment = /* glsl */ `#version 300 es
${traversal}
${patches}
${arriving}
${places}
layout(location=0) out highp uvec4 out0;
layout(location=1) out highp uvec4 out1;
layout(location=2) out highp uvec4 out2;
uniform highp usampler2D sum0,sum1,sum2;
uniform int rays,offset,total;
void main(){
  ivec2 texel=ivec2(gl_FragCoord.xy);
  vec3 p;
  out0=out1=out2=uvec4(0u);
  if(!findProbe(texel.x+${ROW}*texel.y,p))return;
  vec3 a=vec3(0.),b=a,x,y;
  mat3 leanA=mat3(0.),leanB=leanA;
  for(int i=offset;i<total;i+=total/rays){
    // The same spiral for every probe. Its error then changes smoothly.
    float z=1.-(2.*float(i)+1.)/float(total),s=sqrt(1.-z*z),turn=2.3999632*float(i);
    vec3 d=vec3(cos(turn)*s,z,sin(turn)*s);
    arrive(closest(p,d,FAR),p,d,x,y);
    a+=x;
    b+=y;
    leanA+=outerProduct(d,x);
    leanB+=outerProduct(d,y);
  }
  // Earlier passes, as a running mean.
  float k=1./float(rays),old=float(offset)/float(offset+1);
  uvec4 u=pack(a*k,b*k,0u),v=pack(leanA[0]*k,leanA[1]*k,0u);
  uvec4 w=pack(leanA[2]*k,leanB[0]*k,0u),z=pack(leanB[1]*k,leanB[2]*k,0u);
  if(offset>0){
    uvec4 q0=texelFetch(sum0,texel,0),q1=texelFetch(sum1,texel,0),q2=texelFetch(sum2,texel,0);
    vec3 c,e;
    unpack(uvec4(q0.xyz,0u),c,e);
    u=pack(mix(a*k,c,old),mix(b*k,e,old),0u);
    unpack(uvec4(q1.xyz,0u),c,e);
    v=pack(mix(leanA[0]*k,c,old),mix(leanA[1]*k,e,old),0u);
    unpack(uvec4(q2.xyz,0u),c,e);
    w=pack(mix(leanA[2]*k,c,old),mix(leanB[0]*k,e,old),0u);
    unpack(uvec4(q0.w,q1.w,q2.w,0u),c,e);
    z=pack(mix(leanB[1]*k,c,old),mix(leanB[2]*k,e,old),0u);
  }
  out0=uvec4(u.xyz,z.x);
  out1=uvec4(v.xyz,z.y);
  out2=uvec4(w.xyz,z.z);
}`

// The gathered light in the form that surfaces read, with the share of open
// sky above each probe.
export const packFragment = /* glsl */ `#version 300 es
${traversal}
${places}
${lamplight(128)}
layout(location=0) out highp uvec4 first;
layout(location=1) out highp uvec4 last;
uniform highp usampler2D sum0,sum1,sum2;
uniform int skyRays;
uint packShared(vec3 c){
  float top=max(max(c.r,c.g),max(c.b,1e-9));
  int e=max(-15,int(floor(log2(top)))+1);
  if(floor(top*exp2(float(9-e))+.5)>511.)e++;
  uvec3 m=uvec3(min(c*exp2(float(9-e))+.5,vec3(511.)));
  return m.r|(m.g<<9)|(m.b<<18)|(uint(e+15)<<27);
}
uint packSigned(vec4 v){
  uvec4 b=uvec4(clamp(v,-1.,1.)*127.+127.5);
  return b.x|(b.y<<8)|(b.z<<16)|(b.w<<24);
}
uvec4 packLight(vec3 mean,vec3 r,vec3 g,vec3 b,float sky){
  r/=max(mean.r,1e-7);
  g/=max(mean.g,1e-7);
  b/=max(mean.b,1e-7);
  return uvec4(packShared(mean),packSigned(vec4(r,g.x)),packSigned(vec4(g.yz,b.xy)),
    (packSigned(vec4(b.z,0.,0.,0.))&255u)|(uint(min(1.,sky)*255.+.5)<<8)|(2u<<30));
}
void main(){
  ivec2 texel=ivec2(gl_FragCoord.xy);
  vec3 p;
  first=last=uvec4(0u);
  if(!findProbe(texel.x+${ROW}*texel.y,p))return;
  uvec4 q0=texelFetch(sum0,texel,0),q1=texelFetch(sum1,texel,0),q2=texelFetch(sum2,texel,0);
  vec3 a,b,ar,ag,ab,br,bg,bb;
  unpack(q0,a,b);
  unpack(q1,ar,ag);
  unpack(q2,ab,br);
  unpack(uvec4(q0.w,q1.w,q2.w,0u),bg,bb);
  // The light of the lamps that surfaces leave out. A quarter is the mean over
  // the sphere of what falls on a surface that faces it.
  float share=.25*choose(p,vec3(0.),false,.5,4.*dot(a+b,vec3(.213,.715,.072)));
  vec2 sky=vec2(0.);
  for(int k=0;k<picked+skyRays;k++){
    Rest rest;
    bool lit=k<picked,two=false;
    if(lit){
      rest=restOf(chosen[k],p,vec3(0.),false);
      if(rest.weight<=0.)continue;
      two=travels(chosen[k]);
    }
    vec2 seen=vec2(0.);
    for(int i=0;i<stops&&(i==0||two);i++){
      float turn=2.3999632*float(k-picked),r=(float(k-picked)+.5)/float(max(1,skyRays));
      vec4 to=lit?toLamp(chosen[k]+i,p,fract(.5+.618034*float(k))):vec4(cos(turn)*sqrt(r),sqrt(1.-r),sin(turn)*sqrt(r),FAR);
      bvec2 shut=blocked(p,to.xyz,to.w);
      if(i==0)seen.x=shut.x?0.:1.;
      if(i==1||!two)seen.y=shut.y?0.:1.;
    }
    if(!lit){ sky+=seen/float(skyRays); continue; }
    vec3 x=rest.a*(seen.x*share/rest.weight),y=rest.b*(seen.y*share/rest.weight);
    a+=x;
    b+=y;
    ar+=rest.toA*x.r;
    ag+=rest.toA*x.g;
    ab+=rest.toA*x.b;
    br+=rest.toB*y.r;
    bg+=rest.toB*y.g;
    bb+=rest.toB*y.b;
  }
  first=packLight(a,ar,ag,ab,sky.x);
  last=packLight(b,br,bg,bb,sky.y);
}`

// Up to six planes that cut each cell, and which of them hide every corner.
// Trace from the corners to points of the cell, then keep the rule of one or
// two planes that tells the hidden points best.
export const TARGETS = 40
export const wallFragment = /* glsl */ `#version 300 es
#define ROUGH
${traversal}
${patches}
${arriving}
${places}
layout(location=0) out highp uvec4 rules;
layout(location=1) out highp uvec4 others;
// How many points to try, and the corners that this pass takes on.
uniform int points,firstCorner,endCorner;
int ones(uvec2 v){
  v-=(v>>1)&0x55555555u;
  v=(v&0x33333333u)+((v>>2)&0x33333333u);
  v=((v+(v>>4))&0x0f0f0f0fu)*0x01010101u;
  return int((v.x>>24)+(v.y>>24));
}
uvec2 bit(int j){ return j<32?uvec2(1u<<j,0u):uvec2(0u,1u<<(j-32)); }
uint packWall(vec4 w,float span){
  vec3 n=w.xyz/(abs(w.x)+abs(w.y)+abs(w.z));
  vec2 e=n.y<0.?(1.-abs(n.zx))*vec2(n.x<0.?-1.:1.,n.z<0.?-1.:1.):n.xz;
  uvec2 u=uvec2(clamp(e,-1.,1.)*255.+255.5);
  return u.x|(u.y<<9)|(uint(clamp(w.w/span+.5,0.,1.)*8191.+.5)<<18);
}
vec3 cornerAt(int i){ return vec3(i&1,(i>>1)&1,i>>2)-.5; }
bool within(vec3 e){ return all(lessThan(abs(e)/pitch,vec3(.52))); }
uvec2 near,lit;
// Wrong guesses. Lit surfaces that will read this cell count most, and then
// the air right next to the corner.
int cost(uvec2 m,int i){ return ones(m&near&lit)*6+ones(m&lit)*2+ones(m)+((m.x&lit.x&(1u<<i))==0u?0:16); }
void main(){
  int id=int(gl_FragCoord.x)+${ROW}*int(gl_FragCoord.y);
  vec3 base;
  rules=others=uvec4(0u);
  if(!findProbe(id,base))return;
  vec3 middle=base+.5*pitch,targets[${TARGETS}];
  float size=length(pitch);
  uvec2 open[8],shut[8];
  vec4 walls[6];
  int votes[6],used=0;
  near=lit=uvec2(0u);
  bool hides=false;
  float light[${TARGETS}],top=0.;
  for(int i=0;i<8;i++)open[i]=shut[i]=uvec2(0u);
  for(int k=0;k<6;k++){ walls[k]=vec4(0.,1.,0.,0.); votes[k]=0; }
  for(int j=0;j<points;j++){
    // Few surfaces read this cell, or nothing in it hides anything. A pass for
    // some of the corners cannot tell, and must find the same planes.
    if(j==24&&near==uvec2(0u)||j==32&&!hides&&endCorner-firstCorner==8)break;
    // A surface that will read this cell if a random ray meets one, or else
    // thin air. Five dimensions, so that places and directions do not agree,
    // and the same ones in every cell, which keeps the rays together.
    vec3 o=base+pitch*fract(.5+float(j)*vec3(.8812714616,.7766393891,.6844301295)),n=vec3(0.),x,y;
    // The first eight stay by the corners, so that a thin slice is not missed.
    if(j<8)o=middle+cornerAt(j)*pitch*mix(.8,.96,fract(.618*float(j)));
    vec2 r=fract(.5+float(j)*vec2(.6031687406,.5315553978));
    float z=1.-2.*r.y;
    vec3 d=vec3(vec2(cos(6.2831853*r.x),sin(6.2831853*r.x))*sqrt(max(0.,1.-z*z)),z);
    Hits both=closest(o,d,FAR);
    arrive(both,o,d,x,y);
    uvec2 mine=bit(j);
    light[j]=brightest(x,y);
    top=max(top,light[j]);
    vec4 h=both.a.x<=both.b.x?both.a:both.b;
    if(h.w!=0.&&h.x<size){
      int source=int(abs(h.w))-1;
      Quad q=quadAt(source>>1);
      vec3 e=o+d*h.x-middle,m=normalize((source&1)==0?cross(q.b-q.a,q.c-q.a):cross(q.c-q.a,q.d-q.a));
      if(dot(m,d)>0.)m=-m;
      if(within(e)){
        float reach=dot(e,m);
        int place=-1,low=0;
        for(int k=0;k<used;k++){
          float same=dot(m,walls[k].xyz);
          if(abs(same)>.985&&abs(reach-sign(same)*walls[k].w)<.035){ place=k; break; }
          if(votes[k]<votes[low])low=k;
        }
        if(place>=0)votes[place]++;
        else if(used<6){ walls[used]=vec4(m,reach); votes[used++]=1; }
        // Small faces give way, so the six that fill most of the cell remain.
        else if(--votes[low]<0){ walls[low]=vec4(m,reach); votes[low]=1; }
      }
      if(j>7&&within(e+m*(${REACH}*pitch.x))){
        near|=mine;
        n=m;
        o=middle+e+m*.03;
      }
    }
    targets[j]=o-middle;
    for(int i=firstCorner;i<endCorner;i++){
      vec3 corner=middle+cornerAt(i)*pitch,to=o-corner;
      // Behind the surface itself. The shader rejects those without a record.
      if(n!=vec3(0.)&&dot(n,to)>0.)continue;
      bvec2 hidden=between(corner,o);
      if(any(hidden)){ shut[i]|=mine; hides=true; }
      else open[i]|=mine;
    }
  }
  // The two walls that fill most of the cell go first. Many cells need no more.
  for(int k=1;k<used;k++)for(int j=k;j>0&&votes[j]>votes[j-1];j--){
    vec4 wall=walls[j];
    walls[j]=walls[j-1];
    walls[j-1]=wall;
    int vote=votes[j];
    votes[j]=votes[j-1];
    votes[j-1]=vote;
  }
  // Next to a bright room, a dim place is most likely the inside of a wall.
  for(int j=0;j<points;j++)if(light[j]>max(DARK,.08*top))lit|=bit(j);
  uvec2 past[6];
  for(int k=0;k<used;k++){
    past[k]=uvec2(0u);
    for(int j=0;j<points;j++)if(dot(targets[j],walls[k].xyz)>walls[k].w)past[k]|=bit(j);
  }
  uint modes[8];
  bool more=endCorner-firstCorner<8&&used>2;
  for(int i=0;i<8;i++)modes[i]=0u;
  for(int i=firstCorner;i<endCorner;i++){
    // Zero is in full view and one is hidden. The rest name two walls and the
    // sides where the corner lies. In rising order, being past either of them
    // hides a point, and otherwise it takes both.
    uint mode=0u;
    int errors=cost(shut[i],i),wrong=cost(open[i],i);
    if(wrong<errors){ errors=wrong; mode=1u; }
    vec3 corner=cornerAt(i)*pitch;
    for(int a=0;a<used&&errors>0;a++)for(int b=a;b<used;b++){
      bool over=dot(corner,walls[a].xyz)>walls[a].w,above=dot(corner,walls[b].xyz)>walls[b].w;
      uvec2 x=over?~past[a]:past[a],y=above?~past[b]:past[b];
      uint first=uint(2*a+1)+(over?1u:0u),second=uint(2*b+1)+(above?1u:0u);
      wrong=cost((shut[i]&~(x|y))|(open[i]&(x|y)),i);
      if(wrong<errors){ errors=wrong; mode=first<<4|second; }
      wrong=cost((shut[i]&~(x&y))|(open[i]&x&y),i);
      if(wrong<errors){ errors=wrong; mode=second<<4|first; }
    }
    modes[i]=mode;
    more=more||max(mode>>4,mode&15u)>4u;
  }
  float span=1.1*size;
  rules=uvec4(packWall(walls[0],span)|(more?1u<<31:0u),packWall(walls[1],span),
    modes[0]|modes[1]<<8|modes[2]<<16|modes[3]<<24,modes[4]|modes[5]<<8|modes[6]<<16|modes[7]<<24);
  others=uvec4(packWall(walls[2],span),packWall(walls[3],span),packWall(walls[4],span),packWall(walls[5],span));
}`
