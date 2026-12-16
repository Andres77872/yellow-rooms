import { add, angle, cross, dist, lerp, lift, sample, sub, TAU, tube, unit, UP } from '../shape.js'
import { across, collar, plate, rod } from '../stock.js'

export { beam, collar, plate, rod } from '../stock.js'

// Split flange with an exposed gasket, through bolts and oxidised shoulders.
export function flange(b, p, axis, r, bolts = 0) {
  const u = across(axis),
    v = cross(u, axis)
  collar(b, 'rubber', p, axis, 1.24 * r, r * 0.22)
  for (const sign of [-1, 1]) collar(b, 'flange', add(p, axis, sign * r * 0.19), axis, 1.37 * r, r * 0.29)
  for (let j = 0; j < bolts; j++) {
    const a = (j * TAU) / bolts
    const x = add(add(p, u, 1.18 * r * Math.cos(a)), v, 1.18 * r * Math.sin(a))
    collar(b, 'steel', x, axis, r * 0.109, r * 0.89)
  }
}

// Tangency points are inset from the intersection. A ferrule covers each
// junction between a curved section and its straight run.
export function elbow(b, p, corner, q, radius, bend) {
  const u = unit(sub(p, corner)),
    v = unit(sub(q, corner))
  const a = add(corner, u, bend),
    c = add(corner, v, bend)
  const centre = add(a, v, bend)
  const curve = sample(8, (t) => {
    const theta = t * Math.PI * 0.5
    return add(add(centre, u, -bend * Math.sin(theta)), v, -bend * Math.cos(theta))
  })
  rod(b, 'steel', p, a, radius)
  tube(b, 'steel', curve, radius, 16, 'detail', false)
  rod(b, 'steel', c, q, radius)
  for (const [x, axis] of [
    [a, u],
    [c, v],
  ])
    collar(b, 'flange', x, axis, radius * 1.09, radius * 0.45)
}

// The unsupported part of the cable is strictly between the two anchors.
// Sampling the same parameter for each strand also seats the binding straps.
export function loom(b, p, q, sag, r, pair = true) {
  const path = sample(Math.max(7, Math.ceil(dist(p, q) / 1.75)), (t) =>
    lift(lerp(p, q, t), -4 * t * (1 - t) * sag),
  )
  tube(b, 'rubber', path, r, 7, 'detail', false)
  if (!pair) return
  const other = path.map((x, j) => lift(x, -r * (1.53 + 1.95 * Math.sin((j * Math.PI) / (path.length - 1)))))
  tube(b, 'rubber', other, r * 0.69, 6, 'detail', false)
  for (let j = 2; j < path.length - 1; j += 3) {
    const height = path[j][1] - other[j][1] + 1.55 * r
    plate(b, 'flange', lerp(other[j], path[j], 0.5), r, height, 2.09 * r, angle(p, q), false)
  }
}

// Edge beams follow every change in width and elevation. Sharing each
// section between adjacent bays leaves neither daylight nor open mitres.
export function stringer(b, path, outward, depth = 0.31) {
  const profile = [
    [-0.11, 0.024],
    [0.09, 0.024],
    [0.09, -0.046],
    [0.019, -0.046],
    [0.019, -depth + 0.049],
    [0.096, -depth + 0.049],
    [0.096, -depth],
    [-0.11, -depth],
  ]
  let last
  for (const p of path) {
    const row = profile.map(([x, y]) => add(lift(p, y), outward, x))
    if (last) {
      for (let i = 0; i < row.length; i++) {
        const j = (i + 1) % row.length
        b.quad(i === 0 ? 'flange' : 'steel', last[i], row[i], row[j], last[j], 'detail')
      }
    }
    last = row
  }
}

export function clamp(b, p, yaw, size) {
  plate(b, 'flange', p, size, size * 0.75, size, yaw, false)
  collar(b, 'steel', lift(p, size * 0.39), UP, size * 0.21, size * 0.22)
}
