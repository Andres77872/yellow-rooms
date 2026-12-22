// Samples of indirect light, placed where surfaces are. Two lattices share one
// integer texture: a fine one that holds only the cells next to a surface, and
// a coarse one that fills the level for whatever moves through open air.

// A row of every table that a shader reads by index has this many texels. An
// index then splits into a column and a row with a mask and a shift.
export const ROW_BITS = 11
export const ROW = 1 << ROW_BITS
export const rows = (texels) => Math.max(1, Math.ceil(texels / ROW))

// Metres between samples, and how many of them a preset can hold.
const spacings = { low: 1.6, medium: 1.25, high: 1, ultra: 0.81, cinematic: 0.68 }
const limits = { low: 110e3, medium: 150e3, high: 280e3, ultra: 440e3, cinematic: 640e3 }
const COARSE = 20000
// Floors and ceilings are close together. Sample the height more often.
const SQUASH = 0.81
// A surface is lit from a point this far out in the air, in spacings.
export const REACH = 0.3

function bounds(layers) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity]
  for (const { bodies } of layers)
    for (const { position: p } of bodies)
      for (let i = 0; i < p.length; i++) {
        const a = i % 3
        if (p[i] < lo[a]) lo[a] = p[i]
        if (p[i] > hi[a]) hi[a] = p[i]
      }
  return lo[0] <= hi[0] ? { lo, hi } : { lo: [-1, -1, -1], hi: [1, 1, 1] }
}

// Probes come in bricks of two by two by two. An offset keeps the lattice off
// the round coordinates where most walls stand.
function level({ lo, hi }, spacing) {
  const step = [spacing, spacing * SQUASH, spacing]
  const origin = lo.map((x, a) => x - step[a] * 1.37)
  const size = hi.map((x, a) => Math.ceil(((x - origin[a]) / step[a] + 2.4) / 2))
  return { origin, step, size }
}

// Finds the bricks that some point just off a surface will read. Follows each
// triangle along the axis it faces, one column of cells at a time.
export function occupied(layers, { origin, step, size }) {
  const [bx, by, bz] = size
  const marks = new Uint8Array(bx * by * bz)
  const reach = step.map((s) => (REACH * step[0]) / s + 0.02)
  const box = (x0, x1, y0, y1, z0, z1) => {
    x0 = Math.max(0, x0 >> 1)
    y0 = Math.max(0, y0 >> 1)
    z0 = Math.max(0, z0 >> 1)
    x1 = Math.min(bx - 1, (x1 + 1) >> 1)
    y1 = Math.min(by - 1, (y1 + 1) >> 1)
    z1 = Math.min(bz - 1, (z1 + 1) >> 1)
    for (let z = z0; z <= z1; z++)
      for (let y = y0; y <= y1; y++) marks.fill(1, x0 + bx * (y + by * z), x1 + 1 + bx * (y + by * z))
  }
  const t = new Float64Array(9),
    min = [0, 0, 0],
    max = [0, 0, 0],
    from = [0, 0, 0],
    to = [0, 0, 0]
  const seen = new Set()
  for (const { bodies } of layers)
    for (const body of bodies) {
      if (seen.has(body)) continue
      seen.add(body)
      const p = body.position
      for (let s = 0; s < p.length; s += 9) {
        for (let k = 0; k < 9; k++) t[k] = (p[s + k] - origin[k % 3]) / step[k % 3]
        let small = true
        for (let a = 0; a < 3; a++) {
          min[a] = Math.min(t[a], t[a + 3], t[a + 6])
          max[a] = Math.max(t[a], t[a + 3], t[a + 6])
          from[a] = Math.floor(min[a] - reach[a])
          to[a] = Math.floor(max[a] + reach[a])
          small &&= to[a] - from[a] < 3
        }
        const nx = (t[4] - t[1]) * (t[8] - t[2]) - (t[5] - t[2]) * (t[7] - t[1])
        const ny = (t[5] - t[2]) * (t[6] - t[0]) - (t[3] - t[0]) * (t[8] - t[2])
        const nz = (t[3] - t[0]) * (t[7] - t[1]) - (t[4] - t[1]) * (t[6] - t[0])
        const ax = Math.abs(nx),
          ay = Math.abs(ny),
          az = Math.abs(nz)
        const w = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2
        const facing = [nx, ny, nz]
        if (small || Math.abs(facing[w]) < 1e-9) {
          box(from[0], to[0], from[1], to[1], from[2], to[2])
          continue
        }
        const u = (w + 1) % 3,
          v = (w + 2) % 3
        const du = -facing[u] / facing[w],
          dv = -facing[v] / facing[w]
        const d0 = t[w] - du * t[u] - dv * t[v]
        const half = Math.abs(du) * (0.5 + reach[u]) + Math.abs(dv) * (0.5 + reach[v])
        for (let j = from[v]; j <= to[v]; j++)
          for (let i = from[u]; i <= to[u]; i++) {
            // Skip the columns that lie outside one of the three edges.
            let inside = true
            for (let e = 0; e < 9 && inside; e += 3) {
              const f = (e + 3) % 9,
                g = (e + 6) % 9
              let a = t[f + v] - t[e + v],
                b = t[e + u] - t[f + u]
              const c = a * (t[g + u] - t[e + u]) + b * (t[g + v] - t[e + v])
              if (c < 0) {
                a = -a
                b = -b
              }
              const x = (a > 0 ? i + 1 + reach[u] : i - reach[u]) - t[e + u]
              const y = (b > 0 ? j + 1 + reach[v] : j - reach[v]) - t[e + v]
              inside = a * x + b * y >= 0
            }
            if (!inside) continue
            const mid = d0 + du * (i + 0.5) + dv * (j + 0.5)
            from[w] = Math.floor(Math.max(min[w], mid - half) - reach[w])
            to[w] = Math.floor(Math.min(max[w], mid + half) + reach[w])
            const lo = [0, 0, 0],
              hi = [0, 0, 0]
            lo[u] = hi[u] = i
            lo[v] = hi[v] = j
            lo[w] = from[w]
            hi[w] = to[w]
            box(lo[0], hi[0], lo[1], hi[1], lo[2], hi[2])
          }
      }
    }
  return marks
}

// Numbers the bricks in use. Each place of the fine lattice has a texel that
// finds its own brick and the seven beyond it, so that a surface looks up all
// the probes around it at once. A word covers two bricks along x: a bit for
// each that is in use, and the number of the first one above them. The coarse
// lattice comes next and has no gaps.
function number(levels, marks) {
  const bricks = []
  const index = new Uint32Array(4 * ROW * rows(marks[0].length))
  for (const [i, l] of levels.entries()) {
    const [nx, ny] = l.size,
      used = marks[i]
    l.first = bricks.length
    for (let k = 0; k < used.length; k++) {
      const x = k % nx,
        y = Math.floor(k / nx) % ny,
        z = Math.floor(k / (nx * ny))
      const pair = used[k] | (x + 1 < nx ? used[k + 1] << 1 : 0)
      if (pair && !i)
        for (let j = 0; j < 4; j++) {
          const dy = j & 1,
            dz = j >> 1
          if (y >= dy && z >= dz) index[4 * (k - nx * (dy + ny * dz)) + j] = (bricks.length << 2) | pair
        }
      if (used[k]) bricks.push(x | (y << 11) | (z << 21))
    }
  }
  return { levels, index, bricks: Uint32Array.from(bricks), count: 8 * bricks.length }
}

const total = (marks) => marks.reduce((n, x) => n + x, 0)

export function placeProbes(layers, quality = 'high') {
  const box = bounds(layers)
  const limit = limits[quality] ?? limits.high
  let spacing = spacings[quality] ?? 1
  let fine, marks
  for (;;) {
    fine = level(box, spacing)
    // A brick keeps its three coordinates in 11, 10 and 11 bits.
    if (Math.max(fine.size[0], fine.size[1] * 2, fine.size[2]) < ROW) {
      marks = occupied(layers, fine)
      if (8 * total(marks) <= limit) break
    }
    spacing *= 1.12
  }
  return withCoarse(box, fine, marks)
}

function withCoarse(box, fine, marks) {
  const volume = box.hi.reduce((v, x, a) => v * (x - box.lo[a] + 2 * fine.step[a]), 1)
  const coarse = level(box, Math.max(3 * fine.step[0], Math.cbrt(volume / SQUASH / COARSE)))
  const all = new Uint8Array(coarse.size[0] * coarse.size[1] * coarse.size[2]).fill(1)
  return number([fine, coarse], [marks, all])
}

// Sections of the finished texture, in texels: the index, the light at each
// stop, and two texels per cell with the walls that cross it. Most cells need
// no more than the first of these.
export function sections(plan, stops) {
  const start = plan.index.length / 4
  const stride = ROW * rows(plan.count)
  const light = [start, start + (stops - 1) * stride]
  const walls = start + stops * stride
  return { light, walls: [walls, walls + stride], stride, height: walls / ROW + 2 * (stride / ROW) }
}

// Mean light in nine bits per channel with a shared exponent.
export function packShared(r, g, b) {
  const top = Math.max(r, g, b, 1e-9)
  let e = Math.max(-15, Math.floor(Math.log2(top)) + 1)
  if (Math.round(top * 2 ** (9 - e)) > 511) e++
  const k = 2 ** (9 - e)
  const m = (x) => Math.min(511, Math.round(Math.max(0, x) * k))
  return (m(r) | (m(g) << 9) | (m(b) << 18) | ((e + 15) << 27)) >>> 0
}
export function unpackShared(v) {
  const k = 2 ** ((v >>> 27) - 24)
  return [(v & 511) * k, ((v >>> 9) & 511) * k, ((v >>> 18) & 511) * k]
}

// The same texture for a lattice that the CPU solved. That one knows the mean
// light around each point and the open sky above it, but neither where the
// light comes from nor what stands in between.
export function packVolume(layers, { dims, origin, step, n, pixels }) {
  const own = { origin, step, size: dims.map((d) => Math.ceil(d / 2)) }
  const plan = withCoarse(bounds(layers), own, occupied(layers, own))
  const layout = sections(plan, 2)
  const out = new Uint32Array(4 * ROW * layout.height)
  out.set(plan.index)
  for (const [k, brick] of plan.bricks.entries()) {
    const level = plan.levels[Number(k >= plan.levels[1].first)]
    for (let i = 0; i < 8; i++) {
      const cell = [
        2 * (brick & 2047) + (i & 1),
        2 * ((brick >>> 11) & 1023) + ((i >> 1) & 1),
        2 * (brick >>> 21) + (i >> 2),
      ]
      const [x, y, z] = cell.map((c, a) => {
        const at = (level.origin[a] + c * level.step[a] - origin[a]) / step[a]
        return Math.max(0, Math.min(dims[a] - 1, Math.round(at)))
      })
      const from = 4 * (x + dims[0] * (y + dims[1] * z))
      for (let stop = 0; stop < 2; stop++) {
        const px = from + 4 * n * stop
        const [r, g, b] = [0, 1, 2].map((c) => 2 * (pixels[px + c] / 255) ** 2)
        out.set(
          [packShared(r, g, b), 0x7f7f7f7f, 0x7f7f7f7f, (0x7f | (pixels[px + 3] << 8) | (r + g + b > 0 ? 2 << 30 : 0)) >>> 0],
          4 * (layout.light[stop] + 8 * k + i),
        )
      }
    }
  }
  return {
    pixels: out,
    height: layout.height,
    levels: plan.levels,
    texel: [...layout.light, ...layout.walls],
    count: plan.count,
    traced: false,
  }
}

// Decoding, for the surface shader and for the tests of the solver.
export const probeGLSL = /* glsl */ `
uniform highp usampler2D probeMap;
// Fine and coarse lattice: origin and number of the first brick, metres
// between probes, bricks per axis. Then the first texel of each section.
uniform vec4 probeOrigin[2];
uniform vec3 probeStep[2];
uniform ivec3 probeSize[2];
uniform ivec4 probeTexel;
// Two lattices and eight corners. A driver writes out every turn of a loop
// whose length it knows, which here would double the time to build a program.
uniform ivec2 probeLoops;
uvec4 probeWord(int i){ return texelFetch(probeMap,ivec2(i&${ROW - 1},i>>${ROW_BITS}),0); }
// The bricks around a cell: four rows of two. See number.
uvec4 bricksAt(ivec3 cell,int level){
  ivec3 b=cell>>1,size=probeSize[level];
  if(any(lessThan(b,ivec3(0)))||any(greaterThanEqual(b,size)))return uvec4(0u);
  int i=b.x+size.x*(b.y+size.y*b.z);
  if(level==0)return probeWord(i);
  return uvec4(i+int(probeOrigin[1].w)+ivec4(0,size.x,size.x*size.y,size.x*(size.y+1)))<<2|3u;
}
// One corner of the cell, or less than zero where there is no probe.
int probeAt(uvec4 bricks,ivec3 cell,ivec3 corner){
  ivec3 c=(cell&1)+corner,b=c>>1;
  uint row=bricks[b.y+2*b.z];
  if((row>>b.x&1u)==0u)return -1;
  return 8*int((row>>2)+(row&uint(b.x)))+(c.x&1)+2*(c.y&1)+4*(c.z&1);
}
vec4 signedBytes(uint v){ return vec4(v&255u,(v>>8)&255u,(v>>16)&255u,v>>24)/127.-1.; }
// Adds one probe. Each channel keeps its mean light in w and, in xyz, the mean
// of the light times the direction it comes from.
void addProbe(uvec4 v,float w,inout vec4 r,inout vec4 g,inout vec4 b,inout float sky){
  vec3 mean=vec3(v.x&511u,(v.x>>9)&511u,(v.x>>18)&511u)*exp2(float(int(v.x>>27)-24))*w;
  vec4 i=signedBytes(v.y),j=signedBytes(v.z);
  r+=vec4(i.xyz,1.)*mean.r;
  g+=vec4(i.w,j.xy,1.)*mean.g;
  b+=vec4(j.zw,float(v.w&255u)/127.-1.,1.)*mean.b;
  sky+=float((v.w>>8)&255u)*(w/255.);
}
// How far in front of a wall a point is. The word holds the normal and the
// distance of the wall to the middle of the cell.
float wallGap(uint v,vec3 at,float span){
  vec2 e=vec2(v&511u,(v>>9)&511u)/255.-1.;
  vec3 n=vec3(e.x,1.-abs(e.x)-abs(e.y),e.y);
  if(n.y<0.)n.xz=(1.-abs(n.zx))*vec2(n.x<0.?-1.:1.,n.z<0.?-1.:1.);
  return dot(at,normalize(n))-(float(v>>18&8191u)/8191.-.5)*span;
}
// Indirect light on a point that faces n, and the share of sky above it. Face
// is the plain side of the surface, without its relief, and v looks at the eye.
// Shine is what a rough reflection sees in the mirrored direction.
vec4 probeLight(vec3 p,vec3 face,vec3 n,vec3 v,out vec3 shine){
  vec4 r=vec4(0.),g=r,b=r;
  float sky=0.,left=1.,late=probeTexel.x==probeTexel.y?0.:amount;
  // The fine lattice, and then the coarse one for things in open air.
  for(int level=0;level<probeLoops.x&&left>.01;level++){
    vec3 pitch=probeStep[level],q=(p+face*(${REACH}*pitch.x)-probeOrigin[level].xyz)/pitch;
    // Scenery beyond the last probes gets the light of the nearest ones.
    if(level==1)q=clamp(q,vec3(0.),vec3(2*probeSize[1])-1.01);
    vec3 base=floor(q),f=q-base,ahead=face*pitch/pitch.x;
    ivec3 cell=ivec3(base);
    uvec4 bricks=bricksAt(cell,level);
    uvec2 modes=uvec2(0u);
    // How far in front of each wall the point is.
    vec2 near=vec2(0.);
    vec4 far=vec4(0.);
    int own=probeAt(bricks,cell,ivec3(0));
    if(own>=0){
      uvec4 walls=probeWord(probeTexel.z+own);
      modes=walls.zw;
      if(modes!=uvec2(0u)){
        // Seen from the middle of the cell. Off the surface, and towards the
        // eye, so that a corner between two walls lies on the side of the air.
        vec3 at=(f-.5)*pitch-face*(${REACH}*pitch.x-.03)+v*.03;
        float span=1.1*length(pitch);
        near=vec2(wallGap(walls.x,at,span),wallGap(walls.y,at,span));
        if(walls.x>>31==1u){
          walls=probeWord(probeTexel.w+own);
          far=vec4(wallGap(walls.x,at,span),wallGap(walls.y,at,span),wallGap(walls.z,at,span),wallGap(walls.w,at,span));
        }
      }
    }
    vec4 lr=vec4(0.),lg=lr,lb=lr;
    float up=0.,sum=0.,placed=0.,dark=0.;
    for(int i=0;i<probeLoops.y;i++){
      ivec3 corner=ivec3(i&1,(i>>1)&1,i>>2);
      int id=probeAt(bricks,cell,corner);
      if(id<0)continue;
      vec3 to=vec3(corner)-f,e=1.-abs(to);
      float w=e.x*e.y*e.z;
      placed+=w;
      // Nothing behind the surface itself can light it.
      w=max(w,1e-4)*clamp(10.*(dot(to,ahead)+${REACH}),0.,1.);
      if(w<=0.)continue;
      float open=1.;
      int m=int((i<4?modes.x:modes.y)>>(8*(i&3))&255u);
      if(m==1)open=0.;
      if(m>1){
        // Two walls, and on which side of each one the corner lies.
        ivec2 pair=ivec2(m>>4,m&15)-1,wall=pair>>1;
        vec2 gap=vec2(wall.x<2?near[wall.x]:far[wall.x-2],wall.y<2?near[wall.y]:far[wall.y-2])*(1.-2.*vec2(pair&1));
        float past=pair.x<pair.y?max(gap.x,gap.y):min(gap.x,gap.y);
        open=(1.-smoothstep(.04,.1,past))*mix(1.,.02,smoothstep(-.01,.01,past));
      }
      // A hidden probe helps only where no other one is left, in a slot that is
      // too narrow to hold any.
      open=w*max(open,1e-5);
      uvec4 first=probeWord((late<1.?probeTexel.x:probeTexel.y)+id);
      // Sealed inside a solid, or in a room without any light.
      if(first.w>>31==0u){ dark+=open*float(first.w>>30); continue; }
      if(late>0.&&late<1.){
        addProbe(first,open*(1.-late),lr,lg,lb,up);
        first=probeWord(probeTexel.y+id);
      }
      addProbe(first,late>0.&&late<1.?open*late:open,lr,lg,lb,up);
      sum+=open;
    }
    // A dark room is black. It has no use for the light behind its walls.
    bool black=dark>.05&&sum<2e-5;
    if(sum<1e-9&&!black)continue;
    float share=min(1.,placed*1.5),k=black?0.:left*share/sum;
    r+=lr*k; g+=lg*k; b+=lb*k; sky+=up*k;
    left*=1.-share;
  }
  // Two bands of the light around the point and a third one that they imply.
  // Roughton, Sloan, Silvennoinen, Iwanicki and Shirley, 2024.
  vec3 mean=vec3(r.w,g.w,b.w),axis=.213*r.xyz+.715*g.xyz+.072*b.xyz;
  axis*=inversesqrt(max(1e-12,dot(axis,axis)));
  vec3 s=abs(vec3(dot(r.xyz,axis),dot(g.xyz,axis),dot(b.xyz,axis))),m=reflect(-v,n);
  s*=.0387+.503*s/max(mean,vec3(1e-6));
  float c=dot(axis,n),d=dot(axis,m);
  vec3 light=mean+2.*vec3(dot(r.xyz,n),dot(g.xyz,n),dot(b.xyz,n))+s*(3.*c*c-1.);
  // A lobe narrower than that of a dull surface keeps more of each band.
  shine=max(vec3(0.),mean+2.6*vec3(dot(r.xyz,m),dot(g.xyz,m),dot(b.xyz,m))+s*(6.*d*d-2.));
  return vec4(max(light,vec3(0.)),sky);
}
`
