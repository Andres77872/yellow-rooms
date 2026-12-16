import { add, angle, dir, lerp, lift, side, strip, tube } from './shape.js'

// Visible tread, riser, sloped underside and physical handrail share the
// same endpoints. No invisible ramp stretching across the landing.
export function stairs(b, p, q, w, mat = 'concrete', rail = 'trim', sides = [-1, 1], maxRise = 0.172) {
  // Build risers from below in either authored direction. Descending
  // treads must not dip through the sloping underside at their leading edge.
  if (q[1] < p[1])
    return stairs(
      b,
      q,
      p,
      w,
      mat,
      rail,
      sides.map((side) => -side),
      maxRise,
    )
  const n = Math.max(1, Math.ceil(Math.abs(q[1] - p[1]) / maxRise))
  const s = side(dir(angle(p, q)))
  const top = (t, i) => add(lerp(p, q, t), s, (i * w) / 2)
  const a = top(0, -1),
    c = top(0, 1),
    d = top(1, 1),
    f = top(1, -1)
  const rise = (q[1] - p[1]) / n
  for (let i = 0; i < n; i++) {
    const r = i / n,
      t = (i + 1) / n
    const left = top(r, -1),
      right = top(r, 1)
    const u = lift(left, rise),
      v = lift(right, rise)
    b.quad(mat, left, right, v, u, 'riser')
    b.quad(mat, u, v, top(t, 1), top(t, -1), 'floor')
    b.quad(rail, u, v, lift(v, -0.028), lift(u, -0.028), 'detail')
  }
  b.quad(mat, ...[a, c, d, f].map((p) => lift(p, -0.14)))
  for (const i of [-1, 1]) {
    const start = top(0, i),
      end = top(1, i)
    strip(
      b,
      mat,
      [start, end].map((v) => [lift(v, -0.15), lift(v, 0.12)]),
      'riser',
    )
    if (!sides.includes(i)) continue
    b.quad(null, start, end, lift(end, 0.92), lift(start, 0.92), 'rail')
    const line = [lift(start, 1.01), lift(end, 1.01)]
    tube(b, rail, line, 0.052, 10)
    for (let j = 0; j <= n; j++) {
      const foot = lerp(start, end, j / n)
      const r = j === 0 || j === n ? 0.059 : 0.023
      tube(b, rail, [foot, lift(foot, 1.01)], r, 8)
      if (j % 2 === 0) tube(b, rail, [lift(foot, 0.18), lift(foot, 0.69)], r * 1.65, 8)
    }
  }
}
