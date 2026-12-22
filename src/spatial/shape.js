// Metres, Y up. A heading of zero travels east, +π/2 south. Keep these
// independent of the graphics API so synthesis also runs in a module worker.
export const TAU = Math.PI * 2
export const UP = [0, 1, 0]
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const mix = (a, b, f) => a + (b - a) * f
export const smooth = (x) => ((x = clamp(x)), x * x * (3 - 2 * x))
export const add = ([x, y, z], [u, v, w], t = 1) => [x + u * t, y + v * t, z + w * t]
export const sub = (a, b) => add(a, b, -1)
export const lerp = (a, b, t) => add(a, sub(b, a), t)
export const dist = (a, b) => Math.hypot(...sub(a, b))
export const lengthXZ = ([x, , z]) => Math.hypot(x, z)
export const dot = ([x, y, z], [u, v, w]) => x * u + y * v + z * w
export const cross = ([x, y, z], [u, v, w]) => [y * w - z * v, z * u - x * w, x * v - y * u]
export function unit([x, y, z]) {
  const r = Math.hypot(x, y, z) || 1
  return [x / r, y / r, z / r]
}
export const lift = (p, y) => add(p, UP, y)
export const dir = (a) => [Math.cos(a), 0, Math.sin(a)]
export const angle = (p, q) => Math.atan2(q[2] - p[2], q[0] - p[0])
export const yawTo = (p, q) => -angle(p, q) - Math.PI / 2
export const side = ([x, , z]) => [-z, 0, x]
export const polar = (p, a, r, y = 0) => add(lift(p, y), dir(a), r)
export function local(p, heading) {
  const f = dir(heading),
    s = side(f)
  return (x, y, z) => add(add(lift(p, y), f, x), s, z)
}
export function bezier(a, b, c, d, t) {
  const mid = lerp(b, c, t)
  return lerp(lerp(lerp(a, b, t), mid, t), lerp(mid, lerp(c, d, t), t), t)
}
export function sample(n, fn) {
  return Array.from({ length: n + 1 }, (_, i) => fn(i / n, i))
}

// Follow the long axis even when a ceiling sags or a channel narrows.
export function strip(b, mat, rails, kind = 'solid', start = 0, swap = false) {
  let u = start
  for (let i = 1; i < rails.length; i++) {
    const [a, d] = rails[i - 1],
      [p, c] = rails[i]
    const end = u + (dist(a, p) + dist(d, c)) * 0.5
    const uv = [
      [u, 0],
      [end, 0],
      [end, dist(p, c)],
      [u, dist(a, d)],
    ]
    b.quad(mat, a, p, c, d, kind, swap ? uv.map(([x, y]) => [y, x]) : uv)
    u = end
  }
}

// Surface of a swept profile. Accumulate UV lengths independently along
// every ring. Flat joins may meet an oval without rescaling the brickwork.
// A regular grid shears when neighbouring rings differ in length, so tiled
// work supplies its own layout: (point, u, v, ring, column, band) => uv.
export function skin(b, mat, rings, kind = 'solid', swap = false, lay = null) {
  let u = 0
  for (let i = 0; i < rings.length - 1; i++) {
    const a = rings[i],
      p = rings[i + 1]
    let va = 0,
      vp = 0
    const end = u + (dist(a[0], p[0]) + dist(a.at(-1), p.at(-1))) * 0.5
    for (let j = 1; j < a.length; j++) {
      const na = va + dist(a[j - 1], a[j]),
        np = vp + dist(p[j - 1], p[j])
      const uv = lay
        ? [
            lay(a[j - 1], u, va, i, j - 1, i),
            lay(p[j - 1], end, vp, i + 1, j - 1, i),
            lay(p[j], end, np, i + 1, j, i),
            lay(a[j], u, na, i, j, i),
          ]
        : [
            [u, va],
            [end, vp],
            [end, np],
            [u, na],
          ]
      const material = typeof mat === 'function' ? mat(i, j - 1) : mat
      if (material !== false)
        b.quad(material, a[j - 1], p[j - 1], p[j], a[j], kind, swap ? uv.map(([x, y]) => [y, x]) : uv)
      va = na
      vp = np
    }
    u = end
  }
}

// Tiles per metre of the two ceramic finishes. The surface shader draws the
// joints from the same numbers.
export const TILES = { porcelain: 6.5, mosaic: 9.3 }

// One square grid seen from above, for floors and shallow domes.
export const plan = ([x, , z]) => [x, z]

const girth = (ring) => ring.reduce((sum, p, i) => sum + (i ? dist(ring[i - 1], p) : 0), 0)

// Courses start at both springing lines of a vault and are cut at the crown.
export function springing(rings) {
  const spans = rings.map(girth)
  return (_, u, v, ring) => [u, Math.min(v, spans[ring] - v)]
}

// Every course of a round column holds the same number of tiles, so the
// joints climb straight over a flare. Tiles split in two once the flare has
// stretched them by about half, always at the end of a whole course.
export function courses(rings, density) {
  const last = rings.length - 1,
    sides = rings[0].length - 1
  const lengths = rings.map(girth)
  const count = Math.max(4, Math.round(Math.min(...lengths) * density))
  const splits = sample(last - 1, (_, i) =>
    Math.max(0, Math.round(Math.log2(((lengths[i] + lengths[i + 1]) * density) / (2 * count)))),
  )
  const rows = [0]
  let from = 0,
    climb = 0
  for (let i = 1; i <= last; i++) {
    climb += dist(rings[i - 1][0], rings[i][0])
    rows[i] = rows[from] + climb
    if (i < last && splits[i] === splits[i - 1]) continue
    const start = Math.round(rows[from] * density)
    const end = i === last ? rows[i] : Math.max(start + 1, Math.round(rows[i] * density)) / density
    const scale = (end - rows[from]) / climb
    for (let j = from + 1; j <= i; j++) rows[j] = rows[from] + (rows[j] - rows[from]) * scale
    from = i
    climb = 0
  }
  return (_, u, v, ring, column, band) => [rows[ring], (column / sides) * (count * 2 ** splits[band]) / density]
}

// A free tube through arbitrary 3D points. Transport the ring normal to
// avoid a quarter turn when a pipe changes from vertical to horizontal.
export function tube(b, mat, path, radius, n = 8, kind = 'detail', cap = true) {
  let normal
  const rings = path.map((p, i) => {
    const tangent = unit(sub(path[Math.min(i + 1, path.length - 1)], path[Math.max(0, i - 1)]))
    if (!normal || Math.abs(dot(normal, tangent)) > 0.999)
      normal = Math.abs(tangent[1]) > 0.94 ? [1, 0, 0] : UP
    const v = unit(cross(tangent, normal))
    normal = unit(cross(v, tangent))
    return sample(n, (t) => add(add(p, normal, radius * Math.cos(t * TAU)), v, radius * Math.sin(t * TAU)))
  })
  // A swept normal keeps highlights continuous around bends and across
  // the UV seam. End caps retain a distinct flat normal. Sloping water
  // goes through tri() to retain the fluid query faces used for wading.
  if (kind === 'detail' && typeof mat === 'string' && mat !== 'water' && b.sweep) b.sweep(mat, rings, path)
  else skin(b, mat, rings, kind)
  if (cap)
    for (const i of [0, path.length - 1]) {
      for (let j = 1; j <= n; j++) b.tri(mat, path[i], rings[i][j - 1], rings[i][j], kind)
    }
}

// Boxes use a bottom-centre anchor. 'floor' boxes have a walkable top and
// solid sides. Decoration can share a cheaper, deliberate collision hull.
export function box(b, mat, p, w, h, d, heading = 0, kind = 'solid') {
  const at = local(p, heading)
  const base = [at(-w / 2, 0, -d / 2), at(w / 2, 0, -d / 2), at(w / 2, 0, d / 2), at(-w / 2, 0, d / 2)]
  const top = base.map((q) => lift(q, h))
  const wall = kind === 'floor' ? 'solid' : kind
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    b.quad(mat, base[i], base[j], top[j], top[i], kind === 'floor' ? 'riser' : wall)
  }
  b.quad(mat, ...top, kind)
  b.quad(mat, ...base, wall)
}

export function wall(b, mat, p, q, height, thickness = 0.15, kind = 'solid') {
  box(b, mat, lerp(p, q, 0.5), lengthXZ(sub(q, p)), height, thickness, angle(p, q), kind)
}

export function column(b, mat, p, r, h, n = 16, kind = 'solid', top = r, start = 0) {
  const bottomRing = sample(n, (t) => polar(p, start + t * TAU, r))
  const topRing = sample(n, (t) => polar(p, start + t * TAU, top, h))
  const wall = kind === 'floor' ? 'solid' : kind
  strip(
    b,
    mat,
    bottomRing.map((q, i) => [q, topRing[i]]),
    kind === 'floor' ? 'riser' : wall,
  )
  for (let i = 0; i < n; i++) {
    b.tri(mat, lift(p, h), topRing[i], topRing[i + 1], kind)
    b.tri(mat, p, bottomRing[i], bottomRing[i + 1], wall)
  }
}

export function deck(b, mat, p, q, width, depth = 0.16, kind = 'floor') {
  const s = side(dir(angle(p, q)))
  const a = add(p, s, -width * 0.5),
    d = add(p, s, width * 0.5)
  const c = add(q, s, width * 0.5),
    f = add(q, s, -width * 0.5)
  b.quad(mat, a, f, c, d, kind)
  if (depth) {
    const base = [a, f, c, d, a]
    strip(
      b,
      mat,
      base.map((v) => [v, lift(v, -depth)]),
      kind === 'floor' ? 'solid' : kind,
    )
    b.quad(mat, ...base.slice(0, 4).map((v) => lift(v, -depth)), kind === 'floor' ? 'solid' : kind)
  }
}

export function railing(b, mat, points, h = 1, r = 0.034, spacing = 1.7) {
  const top = points.map((p) => lift(p, h))
  tube(b, mat, top, r)
  tube(
    b,
    mat,
    points.map((p) => lift(p, h * 0.48)),
    r * 0.6,
    6,
  )
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      c = points[i]
    // The barrier behind the rail stops a body, but it transmits sight.
    b.quad(null, a, c, top[i], top[i - 1], 'rail')
    const n = Math.max(1, Math.round(dist(a, c) / spacing))
    for (let j = i === 1 ? 0 : 1; j <= n; j++) {
      const p = lerp(a, c, j / n)
      tube(b, mat, [p, lift(p, h)], r * 0.84, 6, 'detail', false)
    }
  }
}
