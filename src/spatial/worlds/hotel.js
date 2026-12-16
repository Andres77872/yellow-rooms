import { stairs } from '../stairs.js'
import {
  angle,
  railing,
  wall,
  box,
  column,
  lerp,
  lift,
  local,
  polar,
  sample,
  smooth,
  strip,
  TAU,
  tube,
} from '../shape.js'
import { cage, model, switchbox, threshold } from '../kit.js'
import { beam, collar, globe, pin, plate } from '../stock.js'

const origin = [0, 0, 0]

// A sunburst is repeated on the lift, the gallery and the desk. In the
// spiral both ends of a bay have a different elevation and tangent.
function balcony(b, p, q, i) {
  const foot = (t, y) => lift(lerp(p, q, t), y)
  for (const dy of [-0.203, 0.196, 0.28])
    beam(b, dy === 0.196 ? 'veneer' : 'brass', lift(p, dy), lift(q, dy), 0.147, 0.052, false)
  const bloom = foot(0.5, 0.291)
  for (let j = 1; j <= 3; j++) pin(b, 'brass', bloom, foot(j / 4, 1), 0.014)
  const curve = sample(8, (t) =>
    foot(0.5 - 0.45 * Math.cos(t * Math.PI), 0.299 + 0.416 * Math.sin(t * Math.PI)),
  )
  tube(b, 'brass', curve, 0.017, 6)
  if (i % 3) return
  globe(b, 'brass', lift(q, 1.024), 0.12, 0.137, 0.12)
  collar(b, 'veneer', lift(q, 0.637), [0, 1, 0], 0.037, 0.694)
}

// A colonnade follows each scallop of the spiral. The two ends of a bay
// are at different heights, so every rib is sampled against the soffit.
// The columns stay on the atrium side of the rail and clear both flights.
function arcade(b, ring, start, count, rise, light, last) {
  const at = (u, y, inset = -0.086) => ring(start + (9 * u) / count, inset, y)
  const post = (u) => {
    const foot = at(u, 0.13)
    pin(b, 'veneer', foot, at(u, rise - 0.106), 0.156, true)
    for (const [y, radius, height] of [
      [0.19, 0.247, 0.23],
      [0.33, 0.214, 0.081],
      [0.94, 0.19, 0.096],
      [rise - 1.61, 0.196, 0.086],
      [rise - 1.48, 0.221, 0.121],
      [rise - 0.34, 0.236, 0.372],
    ]) {
      collar(b, 'brass', at(u, y), [0, 1, 0], radius, height)
    }
    for (let i = 0; i < 12; i++) {
      const angle = (TAU * i) / 12
      const pos = polar(foot, angle, 0.157, 0.22)
      pin(b, 'rose', pos, lift(pos, rise - 1.91), 0.029)
    }
  }
  post(0)
  if (last) post(1)
  const arch = sample(36, (u) => {
    const t = 0.5 - 0.5 * Math.cos(Math.PI * u)
    const y = rise - 1.49 + 1.04 * Math.sin(Math.PI * u)
    return [at(t, y), at(t, rise - 0.12)]
  })
  strip(b, 'veneer', arch, 'detail')
  for (const height of [0, 0.113])
    tube(
      b,
      'brass',
      arch.map(([p]) => lift(p, height)),
      0.038,
      8,
    )
  for (const s of [-1, 1]) {
    const fan = at(0.5 + s * 0.497, rise - 0.214)
    for (let i = 0; i < 6; i++) pin(b, 'brass', fan, arch[s < 0 ? 2 + i * 2 : 34 - i * 2][0], 0.021)
  }
  const a = TAU * start
  const mount = at(0, 1.94, -0.213)
  const bulb = polar(mount, a, -0.274)
  beam(b, 'brass', mount, bulb, 0.124, 0.117, false)
  for (const dy of [-0.32, 0.32]) collar(b, 'brass', lift(bulb, dy), [0, 1, 0], 0.168, 0.09)
  for (let j = 0; j < 6; j++) {
    const p = polar(bulb, (TAU * j) / 6, 0.134)
    pin(b, 'brass', lift(p, -0.31), lift(p, 0.31), 0.016)
  }
  b.lamp(polar(bulb, a, -0.23), 0xffb867, 6.6, 6.86, { circuit: light, size: 0.18, cue: 'aisle' }, () =>
    column(b, 'bulb', lift(bulb, -0.284), 0.128, 0.568, 12, 'detail'),
  )
}

function lantern(b, roof, petals, radius) {
  const crown = lift(origin, roof - 0.25)
  // The open centre keeps the view from the piano all the way to the
  // roof. Light from the ring washes over the crystals in three drops.
  for (let k = 0; k < 3; k++) {
    const reach = 4.82 - k * 1.12
    const y = -0.77 - k * 0.68
    const loop = sample(72, (t) => polar(crown, TAU * t, reach, y))
    tube(b, 'brass', loop, 0.104, 10)
    for (let j = 0; j < petals * 2; j++) {
      const a = (TAU * j) / (petals * 2)
      const p = polar(crown, a, reach, y)
      pin(b, 'brass', p, polar(crown, a, reach, 0.121), 0.036)
      if (k || j % 2) continue
      pin(b, 'brass', p, polar(crown, a, radius + 5, 0.11), 0.062)
      b.lamp(lift(p, -0.37), 0xffc878, 30, 11, { down: 0.71, size: 0.24 }, () =>
        column(b, 'bulb', lift(p, -0.28), 0.191, 0.207, 12, 'detail'),
      )
    }
    const n = petals * (24 - k * 4)
    for (let j = 0; j < n; j++) {
      const a = ((j + 0.5) * TAU) / n
      const head = polar(crown, a, reach, y)
      const tip = lift(head, -0.59 - 0.33 * Math.cos(a * petals) - 0.098 * (j % 3))
      pin(b, 'trim', head, tip, 0.032)
      globe(b, j % 7 === 0 ? 'bulb' : 'brass', tip, 0.102, 0.212, 0.102)
    }
  }
}

function receptionDesk(b, floor) {
  const r = b.random('keys left behind')
  for (let j = 0; j < 32; j++) {
    const a = (TAU * (j + 0.5)) / 32
    const at = local(polar(floor, a, 2.638), a)
    plate(b, 'veneer', at(0, 0.46, 0), 0.088, 0.778, 0.481, a)
    for (const y of [0.146, 0.779]) plate(b, 'brass', at(0.051, y, 0), 0.037, 0.023, 0.49, a, false)
    for (const s of [-1, 1]) plate(b, 'brass', at(0.051, 0.47, s * 0.217), 0.039, 0.631, 0.026, a, false)
    if (j % 8 === 0) {
      const foot = at(-0.19, 1.057, 0)
      collar(b, 'black', foot, [0, 1, 0], 0.161, 0.042)
      globe(b, 'brass', lift(foot, 0.054), 0.247, 0.171, 0.247)
      collar(b, 'brass', lift(foot, 0.166), [0, 1, 0], 0.033, 0.081)
    } else if (r.chance(0.47)) {
      plate(b, 'cream', at(-0.14, 1.052, 0), 0.22, 0.019, 0.144, a + r.range(-0.8, 0.5), false)
    }
  }
  // One empty pigeonhole at the same position in every row.
  const at = local(lift(floor, 1.046), 0)
  plate(b, 'veneer', at(0, 0.734, 0), 0.41, 1.469, 2.74)
  for (const s of [-1, 1]) {
    for (let i = 0; i < 11; i++)
      for (let j = 0; j < 7; j++) {
        const z = (i - 5) * 0.237,
          y = 0.189 + j * 0.181
        plate(b, 'black', at(s * 0.203, y, z), 0.024, 0.159, 0.213, 0, false)
        if (i === 3 || !r.chance(0.81)) continue
        plate(b, 'brass', at(s * 0.226, y + 0.024, z), 0.067, 0.057, 0.037, 0, false)
        plate(b, 'cream', at(s * 0.247, y - 0.027, z), 0.019, 0.075, 0.058, 0, false)
      }
    b.sign(at(s * 0.223, 1.354, 0), s > 0 ? 0 : Math.PI, 0.74, 'MESSAGES', '', 'theatre')
  }
  plate(b, 'brass', at(0, 1.478, 0), 0.52, 0.064, 2.83)
}

function guestDoor(b, p, angle, number) {
  const at = local(p, angle)
  for (const s of [-1, 1]) box(b, 'veneer', at(0.055, 0, s * 0.57), 0.18, 2.46, 0.094, angle, 'detail')
  box(b, 'veneer', at(0.055, 2.4, 0), 0.18, 0.12, 1.24, angle, 'detail')
  box(b, 'wood', p, 0.14, 2.42, 1.055, angle, 'detail')
  for (const y of [0.23, 1.07])
    box(b, 'veneer', at(0.087, y, 0), 0.035, y === 0.23 ? 0.58 : 1.09, 0.85, angle, 'detail')
  box(b, 'brass', at(0.156, 1.51, 0), 0.055, 0.105, 0.24, angle, 'detail')
  b.sign(at(0.186, 1.563, 0), angle, 0.33, number, '', 'theatre')
  box(b, 'brass', at(0.158, 1.01, 0.36), 0.11, 0.043, 0.19, angle, 'detail')
  for (const s of [-1, 1]) {
    plate(b, 'brass', at(0.153, 1.18, s * 0.571), 0.021, 2.37, 0.022, angle, false)
    for (const y of [0.481, 1.786])
      plate(b, 'wood', at(0.113, y, s * 0.229), 0.027, y < 1 ? 0.41 : 0.59, 0.324, angle, false)
  }
  plate(b, 'brass', at(0.123, 1.016, 0.367), 0.071, 0.291, 0.103, angle, false)
  globe(b, 'black', at(0.173, 0.953, 0.367), 0.026, 0.047, 0.022, angle)
  const r = b.random('do not disturb ' + p)
  if (r.chance(0.42)) {
    const card = at(0.197, 0.862, 0.305)
    plate(b, 'cream', card, 0.018, 0.26, 0.136, angle, false)
    for (let j = 0; j < 4; j++)
      plate(b, 'red', lift(polar(card, angle, 0.012), 0.028 - j * 0.021), 0.007, 0.01, 0.096, angle, false)
  }
  if (r.chance(0.38))
    b.lamp(at(0.23, 0.054, 0), 0xffbc66, 1.26, 2.6, { circuit: 2, span: 0.91, heading: angle + Math.PI / 2 }, () =>
      box(b, 'bulb', at(0.103, 0.019, 0), 0.046, 0.038, 0.96, angle, 'detail'))
}

function drape(b, p, a, r, fold = null) {
  const at = local(p, a)
  const pleats = sample(26, (t) => {
    const z = (t - 0.5) * 1.42,
      x = 0.087 * Math.cos(t * 16 * Math.PI)
    if (fold) return fold(x, z)
    return [at(x, -0.023, z), at(x, 3.47, z * 0.9)]
  })
  if (pleats[0]) strip(b, 'curtain', pleats, 'detail')
  if (r.chance(0.62)) model(b, 'furniture/plant', at(0.68, 0, 0.29), a, 0.78, 1.45, 0.81)
}

const cabinHalf = 1.28
function elevator(b, rise, x) {
  // Express cabin, open towards the outside at both ends of the helix.
  // The curved gallery remains usable when the car is at the other end.
  const at = local([x, 0, 0], 0)
  for (const z of [-1.36, 1.36]) {
    for (const u of [1.12, -1.12]) column(b, 'brass', at(u, -2.5, z), 0.077, rise + 6.6, 12)
    box(b, 'pane', at(0, -1, z), 2.36, rise + 4.36, 0.05, 0, 'glass')
  }
  b.motion({ delta: [0, rise, 0], carry: true }, () => {
    box(b, 'marble', at(0, -0.16, 0), 2 * cabinHalf, 0.16, 2.66, 0, 'floor')
    box(b, 'brass', at(0, 2.74, 0), 2.52, 0.17, 2.65)
    box(b, 'bulb', at(0, 2.68, 0), 1.85, 0.066, 1.72, 0, 'detail')
    box(b, 'pane', at(-1.18, 0, 0), 0.08, 2.74, 2.66, 0, 'glass')
    for (const z of [-1.21, 1.21]) tube(b, 'brass', [at(-1.17, 0.94, z), at(1.19, 0.94, z)], 0.04)
    b.lamp(at(0, 2.44, 0), 0xffc792, 11, 4)
    b.data.probes.push({ type: 'lift', group: b.group, p: at(0, 0, 0) })
  })
  for (const y of [0, rise]) switchbox(b, at(1.25, y + 1.25, 1.39), 0, 'Call express lift')
  b.prop('props/call-panel', at(-1.07, 1.06, 0.71), -Math.PI / 2)
  b.mark('Panoramic lift', at(0, 0, 0))
}

// The back of the public balcony is a service gallery. The open guest
// rooms widen away from the atrium, so the doors follow the curves without
// offsetting a whole room across a neighbouring suite.
function suite(b, p, a, room, r, front = true) {
  const at = local(p, a),
    h = 3.44
  const face = a - Math.PI / 2
  const wall = (x, z, u, v) => panel(b, at(x, 0, z), at(u, 0, v), h)
  for (const s of [-1, 1]) {
    wall(0, 1.12 * s, 0, 3.49 * s)
    wall(0, 3.49 * s, 8.56, 3.49 * s)
    box(b, 'brass', at(0, 0, 1.13 * s), 0.23, 2.61, 0.08, a)
  }
  box(b, 'brocade', at(4.27, -0.139, 0), 8.61, 0.139, 6.96, a, 'floor')
  box(b, 'plaster', at(4.27, h, 0), 8.61, 0.15, 6.97, a)
  box(b, 'green', at(0, 2.51, 0), 0.21, h - 2.51, 2.3, a)
  box(b, 'pane', at(8.54, 0, 0), 0.11, h, 7, a, 'glass')
  for (const s of [-1, 1]) drape(b, at(8.34, 0.03, s * 2.14), a + Math.PI, r)
  b.lamp(at(7.86, 2.73, 0), 0x99cdf6, 14, 7)
  b.mark('Suite ' + room, at(2.1, 0, 0))
  if (front && r.chance(0.66)) {
    box(b, 'wood', at(0.77, 0, 1.69), 1.72, 1.09, 3.46, a)
    box(b, 'marble', at(0.79, 1.08, 1.69), 1.77, 0.09, 3.46, a, 'detail')
    for (let i = 0; i < 3; i++)
      model(b, 'furniture/armchair', at(4.69 + i * 1.26, 0, -2.56), face, 1.13, 1.09, 1.1)
    model(b, 'furniture/table', at(5.43, 0, -0.76), a, 2.74, 0.62, 1.16)
    b.prop('props/instant-camera', at(5.43, 0.63, -0.76), a + 0.24)
  } else {
    const s = r.pick([-1, 1])
    wall(3.21, 3.43 * s, 3.21, 0.91 * s)
    model(b, 'furniture/sink', at(2.32, 0, 2.81 * s), a + (s > 0 ? Math.PI : 0), 1.13, 0.87, 0.67)
    model(b, 'furniture/wardrobe', at(0.91, 0, -2.54 * s), face, 1.81, 2.27, 0.7)
    for (const x of [4.69, 6.77]) {
      model(b, 'furniture/bed', at(x, 0, 1.92 * s), a + (s > 0 ? Math.PI : 0), 1.56, 0.97, 2.54)
      box(b, 'fabric', at(x, 0.478, 1.29 * s), 1.46, 0.077, 1.26, a, 'detail')
      box(b, 'brocade', at(x, 0.554, 1.1 * s), 1.51, 0.031, 0.48, a, 'detail')
    }
    model(b, 'furniture/table', at(5.69, 0, -2.61 * s), a, 2.15, 0.76, 0.86)
    model(b, 'furniture/tv', at(5.61, 0.76, -2.67 * s), a + (s > 0 ? 0 : Math.PI), 0.83, 0.58, 0.4, 'detail')
    model(b, 'furniture/chair', at(4.94, 0, -1.81 * s), a + 0.41, 0.56, 0.91, 0.61)
    b.prop('props/ball-of-thread', at(3.94, 0.001, 0.57 * s), a)
  }
  b.sign(at(-0.175, 2.79, 0), a + Math.PI, 0.77, room, 'SUITE', 'theatre')
  column(b, 'bulb', at(4.39, h - 0.21, 0.25), 0.26, 0.19, 9, 'detail')
  b.lamp(at(4.39, h - 0.43, 0.25), 0xffd99d, 15, 6.81)
}

function panel(b, a, c, h) {
  wall(b, 'rose', a, c, h, 0.143)
  wall(b, 'veneer', a, c, 0.18, 0.196, 'detail')
  wall(b, 'brass', lift(a, 0.91), lift(c, 0.91), 0.043, 0.18, 'detail')
}

// Two neighbouring addresses are really a pair of service doors on
// successive turns. A loaded linen landing cuts one lap off the spiral.
function laundry(b, p, a, rise) {
  const at = local(p, a)
  // The brass laundry screen occupies the lower threshold when the lift
  // is upstairs. Two facing calls let someone inside release the screen.
  const travel = 2.42
  const sign = Math.sin(a) > 0 ? 1 : -1
  const delta = [-Math.sin(a) * sign * travel, 0, Math.cos(a) * sign * travel]
  b.motion({ delta, reverse: true, from: 0.14, to: 0.76 }, () => {
    box(b, null, at(0, 0, 0), 0.087, 2.46, 2.34, a, 'rail')
    for (const y of [0.034, 0.279, 1.12, 2.37]) box(b, 'veneer', at(0, y, 0), 0.12, 0.077, 2.36, a, 'detail')
    for (let j = -8; j <= 8; j++) column(b, 'brass', at(0, 0.059, j * 0.142), 0.024, 2.36, 7, 'detail')
  })
  for (const side of [-1, 1])
    switchbox(b, at(side * 0.091, 1.17, -sign * 1.47), side > 0 ? a : a + Math.PI, 'Recall the linen lift')
  b.data.probes.push({ type: 'linen screen', p: at(0, 0, 0) })
  const bottom = at(3.29, 0, -1.28),
    top = at(3.29, rise, 1.28)
  for (const y of [0, rise]) {
    box(b, 'tiles', at(1.62, y - 0.16, 0), 3.34, 0.16, 7.19, a, 'floor')
    for (const s of [-1, 1]) {
      panel(b, at(0, y, s * 1.17), at(0, y, s * 3.64), rise - 0.08)
      panel(b, at(0, y, s * 3.64), at(12.48, y, s * 3.64), rise - 0.08)
    }
    panel(b, at(12.48, y, -3.64), at(12.48, y, 3.64), rise)
    const side = y ? 1 : -1
    railing(b, 'brass', [at(3.21, y, side * 2.37), at(3.21, y, side * 3.63)])
    railing(b, 'brass', [at(3.23, y, side * 0.189), at(3.23, y, -side * 3.61)])
    const name = y ? 'LINEN   /   DOWN' : 'LINEN   /   UP'
    b.effect('sign', at(-0.13, y + 2.74, 0), {
      heading: a + Math.PI,
      width: 1.75,
      messages: [
        { name, sub: 'STAFF ONLY', style: 'safety' },
        { name, sub: 'LOWER GATE SHUT', style: 'warning' },
        { name, sub: 'LIFT IN TRANSIT', style: 'theatre' },
      ],
    })
    box(b, 'tube', at(1.53, y + 3.29, 0), 1.75, 0.089, 0.28, a, 'detail')
    b.lamp(at(1.46, y + 3.1, 0), 0xd2ebf2, 24, 7)
    model(b, 'furniture/rack', at(1.68, y, side * 3.18), a, 1.76, 1.92, 0.71)
    for (let i = 0; i < 6; i++)
      box(b, 'fabric', at(1.48, y + 1.94 + i * 0.072, side * 3.18), 0.78, 0.066, 0.57, a + 0.11 * i, 'detail')
  }
  stairs(b, bottom, at(8.68, rise * 0.5, -1.28), 2.12, 'tiles', 'trim')
  stairs(b, at(8.68, rise * 0.5, 1.28), top, 2.12, 'tiles', 'trim')
  box(b, 'tiles', at(10.59, rise * 0.5 - 0.16, 0), 3.89, 0.16, 7.34, a, 'floor')
  box(b, 'ceiling', at(6.24, 2 * rise - 0.13, 0), 12.49, 0.112, 7.29, a)
  for (const j of [-1, 0, 1]) {
    model(b, 'furniture/washer', at(11.77, rise * 0.5, j * 1.14), a + Math.PI * 0.5, 1.07, 1.21, 0.94)
    box(b, 'iron', at(11.77, rise * 0.5 + 1.17, j * 1.14), 1.13, 0.081, 1.11, a, 'detail')
  }
  const mark = at(9.71, rise * 0.5, 0)
  b.prop('props/laundry-chute', at(11.98, rise * 0.5, 2.34), a + Math.PI * 0.5, 0.88)
  b.effect('transformer', at(11.56, rise * 0.5 + 0.4, 0))
  b.mark('Linen landing', mark)
  b.effect('vapour', at(10.81, rise * 0.5 + 1.54, 0), { radius: 2.41, height: 1.24, density: 0.072 })
  b.lamp(lift(mark, 2.39), 0x98e0e2, 31, 9)
  b.data.serviceStairs = { bottom: at(1.51, 0, 0), top: at(1.51, rise, 0) }
}

function conservatory(b, at, h, end) {
  const mid = end * 0.5
  // Suspended glass leaves over the long pool. The lighting and reflections
  // are visible from the upper suites, not just the bottom of the atrium.
  for (let i = 0; i <= 10; i++) {
    const x = 6.04 + ((end - 12.08) * i) / 10
    const arch = sample(16, (t) =>
      at(x, h - 0.12 + 5.56 * Math.sin(t * Math.PI), 12.87 * Math.cos(Math.PI * t)),
    )
    tube(b, 'brass', arch, 0.112, 7)
    if (!i || i === 10) {
      const centre = at(x, h - 0.13, 0)
      for (let j = 0; j < arch.length - 1; j++) {
        b.tri('frost', centre, arch[j], arch[j + 1], 'detail')
        pin(b, 'brass', centre, arch[j], 0.091)
      }
      plate(b, 'veneer', centre, 0.26, 0.27, 25.86)
      pin(b, 'brass', at(x - 0.18, h - 0.13, 0), at(x + 0.18, h - 0.13, 0), 0.67)
    }
    if (i === 10) continue
    const offset = (end - 12.08) / 10
    const next = sample(16, (t) =>
      at(x + offset, h - 0.12 + 5.56 * Math.sin(t * Math.PI), 12.87 * Math.cos(Math.PI * t)),
    )
    strip(
      b,
      'pane',
      arch.map((p, j) => [p, next[j]]),
      'glass',
    )
    for (const s of [-1, 1]) {
      const origin = at(x, h - 0.18, 11.96 * s)
      tube(b, 'brass', [origin, at(x, -0.11, 11.96 * s)], 0.073, 8)
      if (i % 2) continue
      b.prop('furniture/plant', at(x, -0.02, 11.96 * s), 0, 1.63)
    }
  }
  for (const sign of [-1, 1]) {
    for (const x of [4.68, end - 4.95]) {
      const p = at(x, 0, sign * 7.83)
      model(b, 'furniture/armchair', p, sign, 1.1, 1.11, 1.16)
      model(b, 'furniture/table', at(x, 0, sign * 9.48), 0, 0.92, 0.73, 0.76)
      column(b, 'brass', at(x, 0.73, sign * 9.48), 0.039, 0.56, 8, 'detail')
      column(b, 'bulb', at(x, 1.29, sign * 9.48), 0.21, 0.27, 9, 'detail')
      b.lamp(at(x, 1.43, sign * 9.48), 0xffca87, 12, 6)
    }
    for (const x of [mid - 9.7, mid + 9.7]) {
      const p = at(x, h - 4.12, 7.46 * sign)
      b.prop('props/chandelier', p, 0, 1.35)
      tube(b, 'brass', [lift(p, 0.66), lift(p, 8.72)], 0.031, 6)
      b.lamp(lift(p, 0.77), 0xf5ac66, 59, 12)
    }
  }
  b.effect('shaft', at(mid, h + 4.86, 0), { height: h + 11, radius: 4.92 })
  b.effect('vapour', at(mid, 0.46, 0), { radius: 10.18, height: 1.99, density: 0.062 })
  b.lamp(at(mid, h + 1.61, 0), 0x84bacc, 276, 24, { down: 0.9, pattern: 1, size: 0.74, span: 4.8 })
}

function court(b, p, rise, wing, second, end, r) {
  const at = local(p, Math.PI)
  const h = rise - 0.18
  function carpet(x, z, l, d, y = 0, mat = 'brocade') {
    box(b, mat, at(x, y - 0.15, z), l, 0.15, d, 0, 'floor')
    if (second) box(b, 'plaster', at(x, h, z), l, 0.135, d)
  }
  carpet(3.11, 0, 6.3, 34.54)
  carpet(end - 3.24, 0, 6.54, 34.54, 0, 'marble')
  b.mark('Winter garden', at(3.04, 0, 0))
  if (second) conservatory(b, at, h, end)
  if (!second) {
    // Carry the iron greenhouse down into the tiled cistern. Along its
    // sides the repeating arch is seen through the whole length of water.
    const run = end - 12.08
    // Step the end posts back into the pool, behind the actual rail.
    // The long cornice stays under both the posts and the roof ribs.
    const postX = (u) => 6.66 + (end - 13.69) * u
    for (const s of [-1, 1]) {
      const edge = (u, y) => at(postX(u), y, s * 11.96)
      const mid = (y) => at(end / 2, y, s * 11.96)
      plate(b, 'tiles', mid(-2.31), run + 0.24, 4.31, 0.22)
      for (const y of [-1.12, -0.42, rise - 0.28]) {
        plate(b, 'veneer', mid(y), run, 0.31, 0.41)
        plate(b, 'brass', mid(y - 0.094), run, 0.036, 0.45)
      }
      for (let j = 0; j <= 10; j++) {
        const u = j / 10
        pin(b, 'green', edge(u, -4.42), edge(u, rise - 0.17), 0.165)
        for (const y of [-1.14, -0.11, 2.17, rise - 0.32])
          collar(b, 'brass', edge(u, y), [0, 1, 0], 0.225, 0.236)
        if (j === 10) break
        const arch = sample(20, t => edge(u + t * 0.1, 2.21 + (rise - 2.49) * Math.sin(Math.PI * t)))
        tube(b, 'green', arch, 0.107, 9)
        tube(b, 'brass', arch.map(p => lift(p, -0.105)), 0.032, 7)
        if (j % 3 !== 1) continue
        const lamp = edge(u, 1.82)
        b.lamp(at(postX(u), 1.82, s * 12.36), 0xffbb77, 17, 8.7, { size: 0.26 }, () =>
          column(b, 'bulb', lift(lamp, -0.256), 0.213, 0.512, 12, 'detail'))
      }
    }
    // The suite below projects 8.6 m into the garden. Return both walls
    // around its footprint and leave its glazed end overlooking the water.
    const sill = 8.69
    for (const s of [-1, 1]) {
      plate(b, 'tiles', at(6.04, -2.3, s * 7.81), 0.219, 4.36, 8.38)
      plate(b, 'tiles', at((6.04 + sill) / 2, -2.3, s * 3.71), sill - 6.04, 4.36, 0.158)
      plate(b, 'veneer', at(sill, -2.29, s * 3.54), 0.24, 4.31, 0.31)
    }
    const lintel = rise - 3.44
    plate(b, 'veneer', at(sill, -lintel / 2, 0), 0.26, lintel, 7.32)
    plate(b, 'tiles', at(sill, -4.16, 0), 0.22, 0.61, 7.33)
    plate(b, 'tiles', at(end - 6.04, -2.3, 0), 0.219, 4.36, 24)
    b.effect('vapour', at(end / 2, -3.64, 0), { radius: 13.12, height: 2.11, density: 0.137 })
    for (let i = 0; i < 12; i++) {
      const x = r.range(7, end - 7), z = r.range(-8.9, 8.9)
      const q = at(Math.abs(z) > 5.37 ? x : Math.max(x, sill + 1.54), -4.31, z)
      column(b, 'marble', q, 0.79, 4.92, 14, 'detail', 0.49)
      b.prop('furniture/plant', lift(q, 4.84), r.next(), 3.08)
    }
    for (const [mat, y, depth] of [['tiles', -4.46, 0.12], ['poolwater', -4.22, 0.02]]) {
      const length = end - 6.04 - sill
      box(b, mat, at(sill + length / 2, y, 0), length, depth, 24, 0, 'detail')
      for (const s of [-1, 1])
        box(b, mat, at((sill + 6.04) / 2, y, s * 7.86), sill - 6.04, depth, 8.28, 0, 'detail')
    }
    b.lamp(at(end * 0.52, -1.4, 0), 0x76c3ed, 158, 24)
    for (const x of [6.17, end - 6.48]) {
      railing(b, 'brass', [at(x, 0, -12.62), at(x, 0, 12.62)])
    }
  }
  for (const s of [-1, 1]) {
    panel(b, at(0, 1.23 * s), at(0, 17.29 * s), h)
    panel(b, at(end, 0), at(end, 17.29 * s), h)
    if (second && s === 1)
      for (const x of [6.17, end - 6.48]) railing(b, 'brass', [at(x, 0, -12.62), at(x, 0, 12.62)])
    const z = 14.95 * s
    if (second && b.plan?.levels !== 3) {
      carpet(13.54, z, 14.73, 4.53)
      carpet((end + 23.6) * 0.5, z, end - 36.47, 4.53)
      // Gap over the upper landing of the two service stairs.
    } else carpet(end * 0.5, z, end - 12.31, 4.53)
    const chan = at(6.16, 0, 12.72 * s),
      to = at(end - 6.39, 0, 12.72 * s)
    railing(b, 'brass', [chan, to], 1.07)
    const through = 17.17 * s
    panel(b, at(0, through), at(7.21, through), h)
    panel(b, at(16.88, through), at(end - 15.91, through), h)
    panel(b, at(end - 7.68, through), at(end, through), h)
    for (const x of [12.02, end - 11.79]) {
      const a = (-s * Math.PI) / 2
      const frame = at(x, 0, through)
      suite(
        b,
        frame,
        a,
        String(710 + Number(second) * 100 + (s > 0 ? 3 : 0) + (x === 12.02 ? 1 : 2)),
        r,
        false,
      )
      for (const edge of [-1, 1]) panel(b, at(x + edge * 3.45, through), at(x + edge * 4.92, through), h)
      cage(b, at(x, 2.21, s * 16.83), a + Math.PI, 11)
    }
    for (const x of [2.33, 7.41, 18.2, end - 5.14, end - 2.71]) {
      const place = at(x, 2.95, s * 13.39)
      pin(b, 'brass', lift(place, 0.203), at(x, h, s * 13.39), 0.031)
      for (const dy of [0, 0.301])
        collar(b, 'brass', lift(place, dy), [0, 1, 0], 0.171, 0.041)
      column(b, 'bulb', place, 0.13, 0.31, 7, 'detail')
      b.lamp(lift(place, -0.17), 0xffe1a1, 16, 8)
    }
    for (const x of [1.47, end - 1.34]) model(b, 'furniture/plant', at(x, 0, s * 9.37), s, 0.91, 2.01, 0.91)
    for (const x of [0.23, end - 0.23]) {
      const z = s * 8.16
      const dir = x < 1 ? 1 : -1
      const plateX = x - dir * 0.134
      plate(b, 'brass', at(plateX, 2.24, z), 0.128, 1.42, 0.43)
      b.lamp(at(x + dir * 0.238, 2.21, z), 0xffc887, 17.6, 9.36, { size: 0.247, cue: 'aisle' },
        () => column(b, 'bulb', at(x, 1.77, z), 0.143, 0.871, 12, 'detail'))
      for (const y of [1.78, 2.64])
        collar(b, 'brass', at(x, y, z), [0, 1, 0], 0.179, 0.116)
    }
    if (!second) {
      stairs(b, at(20.74, 0, z), at(30.08, rise, z), 2.71, 'wood', 'brass')
      for (const u of [-1, 1])
        railing(b, 'brass', [at(20.81, rise, z + 1.42 * u), at(30.22, rise, z + 1.42 * u)])
      b.sign(at(19.49, 2.24, s * 16.88), (s * Math.PI) / 2, 1.28, 'STAFF', 'UPPER SUITES', 'safety')
    } else if (b.plan?.levels !== 3) {
      // The carpet returns beside the flight at its own elevation.
      for (const u of [-1, 1]) carpet(25.47, z + u * 1.84, 9.34, 0.86)
      railing(b, 'brass', [at(20.85, 0, z - 1.41), at(20.85, 0, z + 1.41)])
    }
    if (second && wing === s) threshold(b, at(end - 1.16, 0, s * 3.44), 0, 'veneer')
    else model(b, 'furniture/sofa', at(end - 1.26, 0, s * 4.92), -Math.PI / 2, 2.96, 1.17, 0.98)
    b.lamp(at(end - 3.2, 2.42, s * 4), 0xffc590, 21, 9)
  }
}

export function hotel(b) {
  const r = b.random('atrium'),
    leaves = b.random('creepers')
  const petals = r.int(5, 8),
    radius = r.range(10.31, 12.61) + (b.sizeStep < 0 ? -0.48 : b.sizeStep * 3),
    usual = r.int(4, 5) + Number(b.data.level > 3),
    turns = b.plan?.levels ? b.plan.levels - 2 : usual
  const rise = r.range(3.91, 4.36),
    top = turns * rise,
    phase = r.range(-0.53, 0.53)
  const count = petals * 18
  const width = r.range(3.3, 4.35)
  const edge = (a) => radius + 1.04 * Math.cos(petals * a + phase) + 0.4 * Math.sin(3 * a)
  const liftX = edge(0) - 1.16
  const ring = (t, d, y = 0) => {
    const a = t * TAU,
      f = t - Math.floor(t)
    const h = rise * (Math.floor(t) + smooth((f - 0.074) / 0.852))
    const p = polar(origin, a, edge(a) + d, h + y)
    // The landing and its soffit meet a straight cabin sill at both stops.
    // The outer walls retain the scallop. A narrow radial gap is enough
    // to strand a slow passenger even if a long navigation step spans it.
    const stop = Math.min(Math.abs(t), Math.abs(t - 1))
    if (stop < 0.064 && d < width) {
      const weight = (1 - smooth((stop - 0.034) / 0.03)) * (1 - Math.max(0, d) / width)
      p[0] += (liftX + cabinHalf - 0.002 + d - p[0]) * weight
    }
    return p
  }
  const route = Array.from(
    { length: turns * count + Math.floor(count * 0.17) + 1 },
    (_, i) => (i - Math.floor(count * 0.08)) / count,
  )
  Object.assign(b.data, {
    variant: petals + ' bays / ' + turns + ' turns',
    spacing: 0.347,
    surface: 'carpet',
    climate: {
      sky: 0x211716,
      horizon: 0x1b100d,
      weather: [0, 0, 0, 0.34],
      fog: 0x4b2d29,
      density: 0.036,
      ambient: 0xffdfce,
      bounce: 0xf5b6a1,
      intensity: 0.44,
    },
    cycle: { initial: 0, period: 51, travel: 7.27, warning: 6, names: ['Lobby lift', 'Mezzanine lift'] },
  })
  const band = (mat, d0, d1, y0, y1, kind) =>
    strip(
      b,
      mat,
      route.map((t) => [ring(t, d0, y0), ring(t, d1, y1)]),
      kind,
    )
  band('brocade', 0, width, 0, 0, 'floor')
  for (const offset of [0.426, width - 0.46]) {
    band('brass', offset, offset + 0.018, 0.004, 0.004, 'detail')
    band('rose', offset + 0.034, offset + 0.104, 0.004, 0.004, 'detail')
  }
  band('tiles', width, width + 2.49, 0, 0, 'floor')
  band('plaster', 0, width + 2.49, -0.23, -0.23, 'solid')
  const service = b.random('chambers')
  const wing = service.pick([-1, 1]),
    end = service.range(49, 55) + 9 * b.sizeStep
  const open = new Set()
  const staff = b.random('linen')
  const short = turns >= 2 ? staff.int(turns > 2 ? 1 : 0, turns - 2) : null
  const drift = staff.chance(0.5) ? 2 : 0
  const door = drift === 0 ? staff.range(0.175, 0.278) : staff.range(0.712, 0.823)
  for (let level = 0; level <= turns; level++) {
    b.storey(level === 0 ? 'Reception' : level === turns ? 'Lantern' : 'Gallery ' + (level + 1), level * rise)
    if (level === turns) continue
    const slots = [service.range(0.186, 0.284), 0.5, service.range(0.702, 0.813)]
    if (short !== null && (level === short || level === short + 1)) slots[drift] = door
    for (const f of slots) {
      const station = level * count + Math.round(f * count)
      const t = station / count,
        a = t * TAU
      const q = ring(t, width + 2.49)
      const join = polar([0, q[1], 0], a, radius + 10)
      const plan = local(join, a)
      const left = ring((station - 2) / count, width + 2.49)
      const right = ring((station + 2) / count, width + 2.49)
      for (let j = -1; j <= 2; j++) open.add(station + j)
      for (let j = -2; j < 2; j++) {
        const pair = [j, j + 1].map((m) => [
          ring((station + m) / count, width + 2.49),
          plan(0.022, 0, m * 0.613),
        ])
        strip(b, 'brocade', pair, 'floor')
        strip(
          b,
          'plaster',
          pair.map((points) => points.map((v) => lift(v, rise - 0.31))),
        )
      }
      panel(b, left, plan(0, 0, -1.226), rise - 0.23)
      panel(b, right, plan(0, 0, 1.226), rise - 0.23)
      b.lamp(plan(-1.21, 2.64, 0), 0xffda92, 13, 7)
      if (f === door) {
        if (level === short) laundry(b, join, a, rise)
      } else if (f === 0.5 && level >= turns - 2) {
        court(b, join, rise, wing, level === turns - 1, end, service)
        b.sign(plan(-1.2, 2.78, 0), a + Math.PI, 1.79, 'WINTER GARDEN', 'ANNEX', 'theatre')
      } else suite(b, join, a, String(100 * (level + 1) + Math.round(f * 20)), service)
    }
  }
  const doorways = new Set([2, Math.floor(petals * 0.74), petals - 1])
  // Recess two flights into the parapet where the radius is largest.
  // The upholstered lobby, once only scenery, can be traversed below it.
  const lobbyCuts = new Set(),
    flights = []
  const reception = -1.79
  b.storey('Piano bar', reception)
  for (const t0 of [0.17, 0.353]) {
    // A deep notch in a scallop shortens the available run. Leave enough
    // going for the toe of the tall actor even at a very low input speed.
    // Search earlier bays before extending the flight into the landing.
    const minTread = 0.319
    const span = flights.length ? Math.ceil(0.104 * count) : 5
    const stations = Array.from({ length: span + 6 }, (_, i) => Math.round(count * t0) + i - span)
    const candidates = stations
      .map((k) => {
        const t = k / count,
          a = t * TAU
        const available = edge(a) - 5.54 - 0.87
        const rise = ring(t, 0)[1] - reception
        const maxRise = available >= minTread * Math.ceil(rise / 0.172) ? 0.172 : 0.191
        const deficit = Math.max(0, minTread * Math.ceil(rise / maxRise) - available)
        return { k, t, a, maxRise, deficit, score: available - 20 * deficit }
      })
      .filter(({ a }) => !flights.length || a - flights[0].a >= 0.087 * TAU)
    const { k, t, a, maxRise, deficit } = candidates.sort((a, b) => b.score - a.score)[0]
    const q = ring(t, -0.87 + deficit)
    const at = local(q, a)
    const foot = polar(origin, a, 5.54, reception)
    stairs(b, foot, q, 2.23, 'marble', 'brass', [-1, 1], maxRise)
    b.data.probes.push({ type: 'bar flight', p: foot, top: q })
    flights.push({ a, q })
    const countSide = Math.ceil((1.33 * count) / (edge(a) * TAU))
    const fan = sample(countSide * 2, (f, i) => {
      const u = (k - countSide + i) / count
      if (i) lobbyCuts.add(k - countSide + i)
      return [at(-0.019, 0, 2.27 * (f - 0.5)), ring(u, 0.081)]
    })
    strip(b, 'brocade', fan, 'floor')
    for (const pair of [fan[0], fan.at(-1)]) railing(b, 'brass', pair)
    b.sign(at(-0.62, 2.41, 0), a, 1.37, 'PIANO BAR', 'RECEPTION', 'theatre')
    tube(b, 'brass', [at(-0.62, 2.34, 0), at(-0.62, 3.83, 0)], 0.021, 6)
    b.mark('Lobby stairs', q)
  }
  let previous
  for (let i = 0; i < route.length; i++) {
    const t = route[i],
      a = t * TAU
    const opening = Math.abs(t) < 0.03 || Math.abs(t - 1) < 0.03 || lobbyCuts.has(Math.round(t * count))
    const j = ((Math.round(t * count) % count) + count) % count
    const access = open.has(Math.round(t * count))
    const guestGap = access || (doorways.has(Math.floor(j / 18)) && j % 18 >= 6 && j % 18 <= 11)
    if (i) {
      const t0 = route[i - 1]
      if (!access)
        strip(
          b,
          'rose',
          [t0, t].map((t) => [ring(t, width + 2.49), ring(t, width + 2.49, rise - 0.22)]),
        )
      if (!guestGap) {
        for (const [y, depth] of [[0.93, 0.051], [rise - 0.41, 0.127]])
          beam(b, 'veneer', ring(t0, width - 0.031, y), ring(t, width - 0.031, y), depth, depth, false)
        if (j % 3 === 0) {
          plate(b, 'veneer', ring(t, width - 0.014, 0.537), 0.107, 0.756, 0.068, a, false)
          plate(b, 'brass', ring(t, width - 0.031, rise - 0.46), 0.167, 0.215, 0.137, a, false)
        }
        strip(
          b,
          'rose',
          [t0, t].map((f) => [ring(f, width), ring(f, width, rise - 0.22)]),
        )
        strip(
          b,
          'veneer',
          [t0, t].map((f) => [ring(f, width - 0.026), ring(f, width - 0.026, 0.19)]),
          'detail',
        )
      }
      if (!opening) {
        const p = ring(t0, 0.065),
          q = ring(t, 0.065)
        balcony(b, p, q, j)
        b.quad('rose', lift(p, -0.23), lift(q, -0.23), lift(q, 0.27), lift(p, 0.27), 'solid')
        b.quad(null, p, q, lift(q, 1.02), lift(p, 1.02), 'rail')
        tube(b, 'brass', [lift(p, 1), lift(q, 1)], 0.033, 6, 'detail', false)
        for (const u of [p, q]) tube(b, 'brass', [lift(u, 0.21), lift(u, 1)], 0.019, 6, 'detail', false)
      }
    }
    if (j % 18 === 4 && !access) {
      const p = ring(t, width - 0.07)
      // Fit the frame to the local tangent. The normal on the flanks
      // of a scallop can be quite different from the lobby's radius.
      const normal = angle(ring(t - 1 / count, width), ring(t + 1 / count, width)) + Math.PI / 2
      if (!open.has(Math.round(t * count) + 1))
        guestDoor(
          b,
          ring(t, width + 0.011),
          normal,
          String(100 * (1 + Math.floor(t)) + Math.floor(j / 18) + 1),
        )
      cage(b, ring(t, width - 0.42, 2.23), a + Math.PI, 18)
      b.lamp(ring(t, width + 1.29, 2.73), 0xd9f1ff, 6, 5.2, { circuit: 1 })
      if (previous && r.chance(0.35)) {
        const cart = ring(t, width + 1.79)
        model(b, 'furniture/rack', cart, a + Math.PI * 0.5, 0.92, 1.61, 0.52)
        for (let k = 0; k < 4; k++)
          box(b, 'fabric', lift(cart, 1.44 + 0.084 * k), 0.69, 0.073, 0.43, a + Math.PI * 0.5, 'detail')
      }
      previous = p
    }
    if (j % 18 === 14)
      drape(b, ring(t, width - 0.09), a + Math.PI, r, (x, z) => {
        if (access || open.has(Math.round(t * count) + 1)) return null
        const s = t - z / (TAU * (edge(a) + width))
        const line = ring(s, width - 0.061 - x * 0.61)
        return [lift(line, -0.023), lift(line, 3.47)]
      })
    if (j % 9 === 1) {
      // Keep whole bays clear over the bar stair, the lift and the ends
      // of the spiral. No hanging plaster across the top of a flight.
      const next = t + 9 / count
      if (t > 1.041 && next + 1 < route.at(-1) && j + 9 < count) {
        const last = next + 9 / count + 1 >= route.at(-1) || j + 18 >= count
        arcade(b, ring, t, count, rise, (Math.floor(t) + Math.floor(j / 9)) % 3, last)
      }
      const start = ring(t, -0.1, 0.28)
      for (let k = 0; k < 5; k++) {
        const h = r.range(0.27, 1.33)
        const q = polar(start, a - 1.55, r.range(-0.48, 0.48))
        tube(b, 'root', [q, polar(q, a, -0.12, -h)], 0.017, 5)
        for (let s = 0.08; s < h; s += 0.107) {
          const base = polar(q, a, (-0.12 * s) / h, -s)
          const f = a + leaves.range(-1.31, 1.31)
          const tip = polar(base, f, -0.21, -0.15)
          const one = polar(base, f + 0.74, -0.128, -0.045),
            two = polar(base, f - 0.74, -0.128, -0.045)
          b.quad('leaf', base, one, tip, two, 'detail')
        }
      }
    }
  }
  // Open roof lantern, radial ribs and a cascade of warm pendant globes.
  const roof = top + 4.4
  lantern(b, roof, petals, radius)
  b.prop('props/chandelier', [0, roof - 5.98, 0], 0, 2.94)
  column(b, 'skyhole', lift(origin, roof), radius + 8, 0.19, 64, 'detail')
  for (let i = 0; i < petals * 2; i++) {
    const a = (i * TAU) / (petals * 2)
    tube(b, 'brass', [lift(origin, roof - 0.12), polar(origin, a, radius + 8, roof - 0.12)], 0.052)
    const x = polar(origin, a, r.range(1, 3.6), r.range(1.66, top + 2.7))
    tube(b, 'trim', [x, [x[0], roof, x[2]]], 0.016, 6)
    column(b, 'bulb', x, 0.14, 0.45, 12, 'detail')
    if (i % 2 === 0) b.lamp(lift(x, -0.21), 0xffcb94, 23, 13)
  }
  // The underside of the spiral has little headroom near its lower
  // landing. The lobby ends at the inside rim with a continuous wall.
  column(b, 'marble', lift(origin, -2.16), radius - 0.68, 0.37, 64, 'floor')
  // Below the two flights the old continuous lip could protrude through
  // a descending tread. Recess both the plaster and the cap under each
  // stair soffit, including the full width of the last pair of handrails.
  const rim = radius - 0.76
  const notch = Math.asin(1.33 / rim)
  const arc = (start, end, h) => {
    const curtain = sample(Math.max(2, Math.ceil((end - start) * 18)), (t) =>
      polar(origin, start + (end - start) * t, rim, reception),
    )
    strip(
      b,
      'rose',
      curtain.map((p) => [p, lift(p, h)]),
    )
    tube(
      b,
      'brass',
      curtain.map((p) => lift(p, h + 0.01)),
      0.068,
      6,
    )
  }
  let begin = 0
  for (const { a, q } of flights) {
    const run = Math.hypot(q[0], q[2]) - 5.54
    const fraction = (rim * Math.cos(notch) - 5.54) / run
    const clearance = Math.min(1.62, (q[1] - reception) * fraction - 0.29)
    arc(begin, a - notch, 1.62)
    arc(a - notch, a + notch, clearance)
    begin = a + notch
  }
  arc(begin, TAU, 1.62)
  // The lower lobby is seen from every landing. A circular reception desk
  // and abandoned seating mark the depth below successive identical doors.
  const floor = lift(origin, -1.79)
  column(b, 'brocade', floor, 4.91, 0.035, 44, 'detail')
  for (let j = 0; j < 5; j++) {
    const a = (TAU * j) / 5
    model(b, 'furniture/armchair', polar(floor, a, 3.72, 0.046), -a - Math.PI / 2, 1.03, 1.2, 1.03, 'solid')
    model(b, 'furniture/plant', polar(floor, a + 0.63, 4.44, 0.05), a, 0.81, 2.7, 0.92, 'solid')
  }
  column(b, 'veneer', floor, 2.65, 0.88, 32, 'solid')
  receptionDesk(b, floor)
  b.mark('Lobby lounge', polar(floor, Math.PI, 6.12))
  b.prop('props/wall-clock', [0, 0.78, -0.11], Math.PI, 0.87)
  b.effect('clock', lift(floor, 1.15))
  // Ebony upright with an uneven row of keys and a solitary stool.
  const piano = local(polar(floor, Math.PI, 7.27), 0)
  box(b, 'black', piano(0, 0, 0), 0.83, 1.51, 2.37)
  box(b, 'black', piano(0.47, 0.68, 0), 0.42, 0.16, 2.38)
  const pianoPhase = b.random('player piano').range(0, 6)
  b.effect('piano', piano(0.51, 0.86, 0), { phase: pianoPhase })
  for (let key = 0; key < 48; key++) {
    if (key % 7 !== 2 && key % 7 !== 6)
      box(b, 'black', piano(0.431, 0.868, (key - 23) * 0.046), 0.226, 0.04, 0.026, 0, 'detail')
  }
  box(b, 'leather', piano(1.13, 0, 0.32), 0.41, 0.54, 0.98, 0.12)
  // A low shaded music lamp spills onto the same keys that play the note.
  tube(b, 'brass', [piano(0.15, 1.48, 0), piano(0.15, 1.78, 0), piano(0.47, 1.78, 0)], 0.02, 8)
  box(b, 'brass', piano(0.47, 1.7, 0), 0.18, 0.13, 0.94, 0, 'detail')
  b.lamp(
    piano(0.54, 1.6, 0),
    0xffb063,
    5.6,
    4,
    { cue: 'piano', start: pianoPhase, down: 0.82, span: 0.86, heading: Math.PI / 2, size: 0.058 },
    () => box(b, 'bulb', piano(0.47, 1.684, 0), 0.154, 0.021, 0.89, 0, 'detail'),
  )
  b.lamp(piano(1.12, 2.21, 0), 0xe59649, 14, 6, { size: 0.16 })
  column(b, 'marble', lift(floor, 0.881), 2.78, 0.16, 32, 'detail')
  b.lamp(lift(floor, 3.91), 0xffc997, 52, 10)
  elevator(b, rise, liftX)
  for (const t of [route[0], route.at(-1)])
    strip(b, 'rose', [
      [ring(t, 0), ring(t, 0, rise - 0.19)],
      [ring(t, width + 2.49), ring(t, width + 2.49, rise - 0.19)],
    ])
  model(b, 'furniture/plant', ring(route.at(-1) - 0.012, width * 0.46), 0, 1.07, 2.22, 1.07)
  const t0 = Math.round(count * 0.117) / count
  b.start(ring(t0, 1.16), ring(t0 + 0.238, -0.38))
}
