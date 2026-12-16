import { clamp, lift, strip } from './shape.js'

// Sample the sculpt once. Posts, drainage, paint and navigation subsequently
// ask the triangle itself for its elevation, not a second noise function.
export function terrain(b, width, depth, step, sculpt, material) {
  const nx = Math.ceil(width / step),
    nz = Math.ceil(depth / step)
  const sx = width / nx,
    sz = depth / nz
  const index = (x, z) => x + z * (nx + 1)
  const points = []
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const x = i * sx - width / 2,
        z = j * sz - depth / 2
      points.push([x, sculpt(x, z), z])
    }
  const corner = (i, j) => points[index(i, j)]
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const a = corner(i, j),
        q = corner(i + 1, j),
        c = corner(i + 1, j + 1),
        d = corner(i, j + 1)
      const mat = typeof material === 'string' ? material : material(a[0] + sx * 0.5, a[2] + sz * 0.5)
      b.quad(
        mat,
        a,
        q,
        c,
        d,
        'floor',
        [a, q, c, d].map(([x, , z]) => [x, z]),
      )
    }
  const ground = (x, z) => {
    const u = clamp((x + width / 2) / sx, 0, nx),
      v = clamp((z + depth / 2) / sz, 0, nz)
    const i = Math.min(nx - 1, Math.floor(u)),
      j = Math.min(nz - 1, Math.floor(v))
    const dx = u - i,
      dz = v - j
    const a = corner(i, j)[1],
      c = corner(i + 1, j + 1)[1]
    const m = dx > dz ? corner(i + 1, j)[1] : corner(i, j + 1)[1]
    return a * (1 - Math.max(dx, dz)) + m * Math.abs(dx - dz) + c * Math.min(dx, dz)
  }
  return (x, z, y = 0) => [x, ground(x, z) + y, z]
}

// A thin stripe follows every metre of the road, including transverse falls.
export function paint(b, at, from, to, width = 0.115, mat = 'stripe') {
  const dx = to[0] - from[0],
    dz = to[1] - from[1]
  const d = Math.hypot(dx, dz)
  const n = Math.ceil(d / 0.6),
    u = (width * 0.5 * dz) / d,
    v = (-width * 0.5 * dx) / d
  let prev
  for (let i = 0; i <= n; i++) {
    const x = from[0] + (dx * i) / n,
      z = from[1] + (dz * i) / n
    const pair = [at(x - u, z - v, 0.024), at(x + u, z + v, 0.024)]
    if (i) b.quad(mat, ...prev, pair[1], pair[0], 'detail')
    prev = pair
  }
}

export function perimeter(b, at, w, d, mat = 'concrete', h = 1.2) {
  for (const sign of [-1, 1]) {
    const pairs = (q) => [lift(q, -0.32), lift(q, h)]
    strip(
      b,
      mat,
      Array.from({ length: w + 1 }, (_, i) => pairs(at(i - w / 2, (sign * d) / 2))),
    )
    strip(
      b,
      mat,
      Array.from({ length: d + 1 }, (_, i) => pairs(at((sign * w) / 2, i - d / 2))),
    )
  }
}
