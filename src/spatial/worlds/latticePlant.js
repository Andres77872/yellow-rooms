import { add, angle, box, dir, dist, lerp, lift, local, polar, sample, side, strip, sub, TAU, tube, unit, UP } from '../shape.js'
import { pin } from '../stock.js'
import { beam, collar, flange, loom, plate, rod } from './latticeSteel.js'

// The bevelled work windows interrupt the long, cold runs of risers.
// Their frames face inwards. A bracket on the *outside* of the service
// gallery carries the cabin, leaving the catwalk and its guard intact.
function watchRoom(b, base, end, h, circuit) {
  const foot = lerp(base, end, 0.52)
  const at = local(foot, h)
  const normal = side(dir(h))
  const front = -1.02
  plate(b, 'steel', at(0, -0.159, -2.32), 5.68, 0.318, 3.32, h, false)
  plate(b, 'steel', at(0, 2.91, -2.39), 5.87, 0.214, 3.389, h, false)
  plate(b, 'steel', at(0, 1.43, -3.79), 5.44, 2.94, 0.21, h, false)
  for (const s of [-1, 1]) {
    plate(b, 'steel', at(2.63 * s, 1.46, -2.34), 0.218, 2.97, 2.84, h, false)
    const knee = at(2.38 * s, -0.21, -3.73)
    const pier = lift(s < 0 ? base : end, -3.76)
    beam(b, 'steel', pier, knee, 0.31, 0.29, false)
    beam(b, 'steel', knee, at(s * 2.38, -0.21, 0), 0.28, 0.35, false)
    plate(b, 'flange', knee, 0.379, 0.398, 0.397, h, false)
    for (let j = 0; j < 6; j++)
      plate(b, 'flange', at(s * 2.738, 0.78 + j * 0.169, -2.21), 0.076, 0.091, 1.86, h, false)
    const socket = at(s * 2.464, 3.37, -2.67)
    plate(b, 'steel', lift(socket, -0.21), 0.31, 0.62, 0.38, h, false)
    collar(b, 'flange', socket, UP, 0.211, 0.129)
    loom(b, socket, lift(pier, 8.41), 0.93, 0.055)
  }
  plate(b, 'steel', at(0, 0.509, front), 5.42, 1.021, 0.149, h, false)
  plate(b, 'safety', at(0, 0.66, front + 0.079), 5.36, 0.094, 0.032, h, false)
  plate(b, 'steel', at(0, 2.608, front), 5.42, 0.511, 0.164, h, false)
  for (let i = -3; i <= 3; i++) plate(b, 'flange', at(i * 0.846, 1.697, front), 0.099, 1.54, 0.17, h, false)
  b.lamp(
    at(0, 1.66, front + 0.29),
    circuit === 1 ? 0xffbf78 : 0x99d0ee,
    31,
    9.2,
    { circuit, cue: 'winch', span: 4.34, heading: h, direction: normal, cutoff: 0.082, size: 0.46 },
    () =>
      b.quad(
        circuit === 1 ? 'clerestory' : 'wiredGlass',
        at(2.54, 0.99, front),
        at(-2.54, 0.99, front),
        at(-2.54, 2.38, front),
        at(2.54, 2.38, front),
        'detail',
        [
          [-2.54, 0.99],
          [2.54, 0.99],
          [2.54, 2.38],
          [-2.54, 2.38],
        ],
      ),
  )
  for (let j = -2; j <= 2; j++)
    plate(b, 'steel', at(0, 2.19 + j * 0.082, front + 0.061), 5.18, 0.038, 0.091, h, false)
  b.sign(at(0, 2.615, front + 0.094), h + Math.PI / 2, 1.46, 'CONTROL', 'UNATTENDED', 'warning')
}

// Service galleries outside the playable web. Each run uses the very same
// pair of piers for the deck, support knees, guardrails and cable saddles.
function gallery(b, p, q, distant = false) {
  const h = angle(p, q),
    s = side(dir(h))
  const bays = Math.ceil(dist(p, q) / (distant ? 5 : 2.7))
  beam(b, 'steel', lift(p, -0.19), lift(q, -0.19), 1.94, 0.38, false)
  for (const k of [-1, 1]) {
    const a = add(p, s, k * 0.89),
      c = add(q, s, k * 0.89)
    rod(b, 'safety', lift(a, 1.09), lift(c, 1.09), 0.051, false)
    rod(b, 'flange', lift(a, 0.53), lift(c, 0.53), 0.035, false)
    for (let j = 0; j <= bays; j++) {
      const x = lerp(a, c, j / bays)
      rod(b, 'steel', lift(x, -0.14), lift(x, 1.09), 0.052, false)
    }
    beam(
      b,
      'steel',
      lift(k < 0 ? p : q, -2.33),
      lift(lerp(p, q, k < 0 ? 0.21 : 0.79), -0.22),
      0.22,
      0.25,
      false,
    )
  }
  for (const x of [p, q]) {
    // The rails terminate on a crosshead even in a blind inspection bay.
    beam(b, 'steel', add(lift(x, 1.09), s, -0.96), add(lift(x, 1.09), s, 0.96), 0.14, 0.118, false)
    plate(b, 'steel', lift(x, -0.17), 2.05, 0.43, 2.05, h, false)
  }
}

function manifold(b, p, q, radius) {
  const axis = unit(sub(q, p))
  rod(b, 'steel', p, q, radius, false)
  for (const x of [p, q]) collar(b, 'steel', x, axis, radius * 1.15, radius * 1.35)
  const joins = Math.ceil(dist(p, q) / 5.7)
  for (let i = 1; i < joins; i++) {
    const x = lerp(p, q, i / joins)
    if (i === 1) flange(b, x, axis, radius)
    else collar(b, 'flange', x, axis, radius * 1.12, radius * 0.32)
  }
}

// A lamp has a shoe and a stem even on the far galleries. Only the near
// work lights need an entry in the shadow atlas and the irradiance field.
function pendant(b, p, live, cool) {
  const lamp = lift(p, -0.86)
  rod(b, 'steel', p, lamp, 0.062, false)
  collar(b, 'steel', lamp, UP, 0.37, 0.211)
  const lens = () => box(b, cool ? 'fluoro' : 'bulb', lift(lamp, -0.235), 0.39, 0.14, 0.39, 0, 'detail')
  if (!live) {
    lens()
    return
  }
  const centre = lift(lamp, -0.36)
  b.lamp(centre, cool ? 0xb6dafa : 0xffae59, cool ? 61 : 40, 12, { down: 0.79, size: 0.24 }, lens)
  if (cool) b.effect('shaft', centre, { radius: 0.34, spread: 0.28, height: 10.2 })
}

function riser(b, p, h, r, distant, { roof, sump }) {
  const axis = dir(h),
    normal = side(axis)
  const radius = r.range(0.36, 0.68)
  rod(b, 'steel', lift(p, sump), lift(p, roof), radius, false)
  for (let y = sump + 4; y < roof - 2; y += 8.3) {
    collar(b, 'flange', lift(p, y), UP, radius * 1.15, 0.27)
    if (!distant) collar(b, 'steel', lift(p, y + 0.26), UP, radius * 1.21, 0.174)
  }
  if (distant) return
  const x = add(p, axis, 0.96)
  for (const k of [-1, 1]) {
    const a = add(x, normal, k * 0.26)
    rod(b, k === 1 ? 'flange' : 'steel', lift(a, sump), lift(a, roof), k === 1 ? 0.119 : 0.19, false)
  }
  for (let y = sump; y < roof; y += 5.87) {
    beam(b, 'steel', lift(p, y), lift(x, y), 0.86, 0.129, false)
  }
  beam(b, 'steel', lift(p, roof), lift(x, roof), 0.86, 0.17, false)
}

function galleryBay(b, p, q, r, distant, frame) {
  const { roof, sump } = frame
  const h = angle(p, q)
  riser(b, p, h, r, distant, frame)
  // Both boundaries close back onto themselves including the four corners.
  for (const y of [roof, sump]) beam(b, 'steel', lift(p, y), lift(q, y), 0.78, 0.91, false)
  for (let i = 0; i < (distant ? 4 : 2); i++) {
    const x = lerp(p, q, r.range(0.13, 0.88))
    rod(b, 'rubber', lift(x, sump), lift(x, roof), r.range(0.046, 0.122), false)
  }
  const pitch = distant ? 12.8 : 14.91
  for (let deck = -27.3; deck < roof - 8.6; deck += pitch) {
    const base = lift(p, deck),
      end = lift(q, deck)
    const level = r.range(2.8, 6.3)
    const a = lift(base, level),
      c = lift(end, level)
    if (r.chance(0.64)) {
      gallery(b, base, end, distant)
      if (!distant && deck > -14 && deck < roof - 24) {
        const night = b.random('watch room ' + base)
        if (night.chance(0.31)) watchRoom(b, base, end, h, night.pick([1, 2]))
      }
      const hook = lerp(base, end, r.range(0.14, 0.87))
      const live = !distant && deck > -8 && deck < roof - 27 && r.chance(0.44)
      pendant(b, lift(hook, -0.33), live, r.chance(0.32))
      if (r.chance(0.33)) {
        const x = lerp(base, end, 0.13)
        plate(b, 'steel', lift(x, 1.17), 2.44, 2.34, 1.81, h, false)
        plate(b, 'safety', lift(x, 2.35), 2.65, 0.16, 1.93, h, false)
        for (let i = 0; i < 4; i++) plate(b, 'flange', lift(x, 0.64 + i * 0.23), 1.71, 0.09, 1.86, h, false)
      }
    } else beam(b, 'steel', base, end, 0.39, 0.44, false)
    if (r.chance(0.47)) {
      manifold(b, a, c, r.range(0.28, 0.62))
      if (r.chance(0.63)) rod(b, 'flange', lift(a, 0.92), lift(c, 0.92), 0.138, false)
    } else {
      const reverse = r.chance(0.5)
      beam(b, 'steel', lift(reverse ? end : base, -4.8), reverse ? a : c, 0.26, 0.33, false)
    }
    if (r.chance(0.78)) loom(b, lift(a, 2.2), lift(c, 2.2), r.range(1.12, 4.37), 0.087, !distant)
  }
}

function boundary(b, r, x, z, distant, frame) {
  // Walk clockwise, emitting each corner once.
  const path = [
    ...x.slice(0, -1).map((u) => [u, 0, z[0]]),
    ...z.slice(0, -1).map((v) => [x.at(-1), 0, v]),
    ...x
      .slice(1)
      .reverse()
      .map((u) => [u, 0, z.at(-1)]),
    ...z
      .slice(1)
      .reverse()
      .map((v) => [x[0], 0, v]),
  ]
  for (const [i, p] of path.entries()) galleryBay(b, p, path[(i + 1) % path.length], r, distant, frame)
}

// A staggered service level beyond each playable extreme. Carry the decks
// from the cross-grid on hangers. Below, the guardrails also stay beyond
// the fall threshold so that the player never falls through a false floor.
function suspendedBay(b, p, q, r, upper) {
  const drop = upper ? -6.94 : -3.76
  const a = lift(p, drop),
    c = lift(q, drop)
  for (const [eye, foot] of [
    [p, a],
    [q, c],
  ]) {
    rod(b, 'steel', eye, lift(foot, -2.38), 0.21, false)
    collar(b, 'flange', lift(foot, -2.36), UP, 0.31, 0.24)
    collar(b, 'steel', lift(foot, 1.33), UP, 0.32, 0.24)
  }
  gallery(b, a, c, true)
  if (upper) pendant(b, lift(lerp(a, c, 0.5), -0.32), true, true)
  else {
    const x = lerp(p, q, r.range(0.31, 0.78))
    pendant(b, lift(x, -0.29), true, false)
  }
  loom(b, lift(a, 2.93), lift(c, 2.93), 1.38, 0.062)
}

// Intakes hang *below* the fall plane, between the sump manifolds. Each
// vane is swept from heel to tip and pitched across its chord. All four
// saddles sit on the existing pipe grid, never on a traversable span.
function intake(b, p, dx, dz, clockwise) {
  const radius = 0.324 * Math.min(dx, dz)
  const at = (a, r, h) => polar(p, a, r * radius, h)
  const ring = (r, h) => sample(72, (t) => at(t * TAU, r, h))
  const bell = [
    [0.87, -5.68],
    [0.87, -1.2],
    [0.91, -0.41],
    [1, 0.04],
    [1.09, 0.12],
    [1.12, 0.03],
  ]
  for (let i = 1; i < bell.length; i++) {
    const low = ring(...bell[i - 1]),
      high = ring(...bell[i])
    strip(
      b,
      i < 4 ? 'steel' : 'flange',
      low.map((v, j) => [v, high[j]]),
      'detail',
    )
  }
  for (const [r, y] of [
    [0.87, -5.38],
    [0.87, -2.61],
    [1.11, 0.014],
  ])
    tube(b, 'rust', ring(r, y), 0.142, 9)
  pin(b, 'black', lift(p, -5.76), lift(p, -5.56), 0.89 * radius)
  for (const x of [-1, 1])
    for (const z of [-1, 1]) {
      const a = Math.atan2(z * dz, x * dx)
      const seat = add(p, [x * dx * 0.5, 1.71, z * dz * 0.5])
      plate(b, 'steel', seat, 1.18, 0.69, 1.18, 0, false)
      for (const [r, dy] of [
        [1.05, 0.09],
        [0.87, -2.61],
      ])
        beam(b, 'steel', seat, at(a, r, dy), 0.34, 0.44, false)
      pin(b, 'safety', at(a, 1.04, -0.139), at(a, 1.04, 0.26), 0.187)
    }
  const count = clockwise ? 11 : 9
  b.motion({ pivot: p, spin: (clockwise ? 1 : -1) * TAU * 1.64, decor: true }, () => {
    for (let i = 0; i < count; i++) {
      const start = (TAU * i) / count
      const blade = sample(12, (t) => {
        const angle = start + 0.47 * t * t
        const r = 0.11 + t * 0.724
        return [at(angle, r, -1.61), at(angle + (0.27 + 0.067 * t), r, -1.1 - 0.27 * t)]
      })
      strip(b, 'flange', blade, 'detail')
      strip(
        b,
        'safety',
        blade.slice(-2).map((pair) => pair.map((v) => lift(v, 0.009))),
        'detail',
      )
      for (let j = 0; j < blade.length - 1; j++)
        beam(b, 'steel', blade[j][0], blade[j + 1][0], 0.067, 0.084, false)
    }
  })
  pin(b, 'steel', lift(p, -5.62), lift(p, -0.671), radius * 0.144)
  collar(b, 'safety', lift(p, -0.71), UP, radius * 0.16, 0.18)
  for (let i = 0; i < 7; i++) {
    const a = (TAU * i) / 7
    beam(b, 'steel', at(a, 0.08, -0.76), at(a, 0.994, 0), 0.174, 0.183, false)
    for (const s of [-1, 1]) {
      const lens = at(a + s * 0.109, 1.022, 0.126)
      collar(b, 'flange', lens, UP, 0.156, 0.113)
      collar(b, clockwise ? 'signal' : 'cold', lift(lens, 0.086), UP, 0.113, 0.132)
    }
  }
  b.lamp(lift(p, 1.86), clockwise ? 0xff994b : 0x9dccff, 137, 11.9, {
    cue: 'winch',
    circuit: clockwise ? 1 : 2,
    down: 0.84,
    size: 0.87,
  })
  b.effect('vapour', lift(p, 2.33), { radius: radius * 1.4, height: 4.27, density: 0.143 })
}

function headframes(b, xs, zs, r, { roof, sump, anchors }) {
  const fans = b.random('sump intakes')
  for (let i = 1; i < xs.length - 2; i++)
    for (let j = 1; j < zs.length - 2; j++) {
      if (i + j > 2 && !fans.chance(0.37)) continue
      const p = [(xs[i] + xs[i + 1]) / 2, sump + 19.69, (zs[j] + zs[j + 1]) / 2]
      intake(b, p, xs[i + 1] - xs[i], zs[j + 1] - zs[j], (i + j) % 2 === 0)
    }
  for (const y of [roof, sump]) {
    const sign = y === roof ? -1 : 1
    const depth = y + sign * (y === roof ? 24.1 : 21.4)
    for (const [i, x] of xs.entries()) {
      const p = [x, y, zs[0]],
        q = [x, y, zs.at(-1)]
      beam(b, 'steel', p, q, 1.06, 0.9, false)
      if (i === 0 || i === xs.length - 1) continue
      const a = [x, depth, zs[0]],
        c = [x, depth, zs.at(-1)]
      if (i % 3) manifold(b, a, c, r.range(0.51, 0.87))
      else gallery(b, a, c, true)
      for (const z of zs.slice(1, -1)) {
        const high = [x, y, z],
          low = [x, depth, z]
        rod(b, 'steel', high, low, r.range(0.074, 0.199), false)
        collar(b, 'flange', low, UP, 0.27, 0.35)
        if (r.chance(0.47)) pendant(b, lift(low, -0.29), false, sign < 0)
      }
    }
    for (const [i, z] of zs.slice(1, -1).entries()) {
      const p = [xs[0], depth, z],
        q = [xs.at(-1), depth, z]
      if (i % 2) beam(b, 'steel', p, q, 0.85, 0.73, false)
      else manifold(b, p, q, 0.47)
      for (let j = 1; j < xs.length; j++) {
        const a = [xs[j - 1], depth, z],
          c = [xs[j], depth, z]
        if (j % 2 === i % 2 && r.chance(0.56)) suspendedBay(b, a, c, r, y === roof)
        else loom(b, a, c, r.range(1.7, 4.4), 0.097, false)
      }
    }
  }
  for (const end of anchors) {
    const nearest = xs.reduce((a, x) => (Math.abs(a - end[0]) < Math.abs(x - end[0]) ? a : x))
    if (Math.abs(nearest - end[0]) > 0.36) beam(b, 'steel', end, [nearest, end[1], end[2]], 0.47, 0.39, false)
  }
}

export function plant(b) {
  const frame = b.rig
  const r = b.random('service galleries')
  const axis = (index, margin, spacing) => {
    const positions = frame.hubs.map(({ p }) => p[index])
    const min = Math.min(...positions) - margin,
      max = Math.max(...positions) + margin
    return sample(Math.ceil((max - min) / spacing), (t) => min + t * (max - min))
  }
  const xs = axis(0, 14, 18.7),
    zs = axis(2, 13, 18.7)
  boundary(b, r, xs, zs, false, frame)
  boundary(b, r, axis(0, 36, 22.6), axis(2, 39, 22.6), true, frame)
  headframes(b, xs, zs, r, frame)
}
