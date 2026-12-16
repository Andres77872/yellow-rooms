import { add, cross, dir, lerp, side, sub, unit } from './shape.js'

// Repeated stock is centred on its anchor. Local Y runs from socket to socket,
// local X across the member. Scale lives in the three basis vectors.
function fit(b, mat, form, p, x, y, z, cast) {
  b.part(mat, form, [...x, 0, ...y, 0, ...z, 0, ...p, 1], cast)
}
const scale = (u, a) => [u[0] * a, u[1] * a, u[2] * a]
export function across(axis) {
  return Math.abs(axis[1]) > 0.999 ? unit(cross(axis, [0, 0, 1])) : unit(side(axis))
}

export function plate(b, mat, p, w, h, d, yaw = 0, cast = true) {
  const u = dir(yaw)
  fit(b, mat, 'box', p, scale(u, w), [0, h, 0], scale(side(u), d), cast)
}

function member(b, mat, form, p, q, w, h, cast) {
  const span = sub(q, p)
  const y = unit(span)
  const x = across(y)
  fit(b, mat, form, lerp(p, q, 0.5), scale(x, w), span, scale(cross(x, y), h), cast)
}

export function beam(b, mat, p, q, w, h, cast = true) {
  member(b, mat, 'box', p, q, w, h, cast)
}
export function rod(b, mat, p, q, r, cast = true) {
  member(b, mat, r >= 0.12 ? 'pipe' : 'rod', p, q, r, r, cast)
}
export function collar(b, mat, p, axis, r, length, cast = false) {
  member(b, mat, r < 0.09 ? 'nut' : 'band', add(p, axis, -length / 2), add(p, axis, length / 2), r, r, cast)
}

// A capped spindle, unlike the open pipes seated in a pair of sockets.
// A small, long spindle must retain its silhouette at a distance.
export function pin(b, mat, p, q, radius, cast = false) {
  member(b, mat, 'pin', p, q, radius, radius, cast)
}

export function globe(b, mat, p, w, h, d, yaw = 0, cast = false) {
  const u = dir(yaw)
  fit(b, mat, 'globe', p, scale(u, w), [0, h, 0], scale(side(u), d), cast)
}
