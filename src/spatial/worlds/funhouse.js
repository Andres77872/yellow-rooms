import {
  add,
  lerp,
  angle,
  railing,
  strip,
  wall,
  box,
  column,
  deck,
  lift,
  mix,
  polar,
  sample,
  skin,
  TAU,
  tube,
} from '../shape.js'
import { model, switchbox, threshold } from '../kit.js'
import { terrain } from '../terrain.js'
import { beam, collar, globe, pin } from '../stock.js'

// Looking down the well from the top ring reveals more of the drive
// than the ride. Everything within this 4.8 m radius turns on the same
// axle. The spiral and the route behind the mirrors remain stationary.
function organ(b, origin, step, levels) {
  const at = (t, r, y) => polar(origin, t * TAU, r, y)
  const top = levels * step - 0.12
  pin(b, 'brass', lift(origin, 4.52), lift(origin, top), 0.384, true)
  const count = 28
  for (let k = 1; k < levels; k++) {
    const y = k * step - 0.88
    const radius = k === 1 ? 4.79 : 3.32
    const high = y + 2.33
    for (const dy of [0.16, 0.44])
      tube(
        b,
        'brass',
        sample(56, (t) => at(t, radius, y + dy)),
        0.061,
        7,
        'detail',
        false,
      )
    for (let j = 0; j < count; j++) {
      const t = j / count
      const hood = sample(5, (f) => {
        const r = radius * (1 - f) + 0.32 * f
        const h = mix(y + 0.44, high, f) - 0.34 * Math.sin(f * Math.PI)
        return [at(t, r, h), at((j + 1) / count, r, h)]
      })
      strip(b, j % 2 ? 'cream' : k % 2 ? 'candy' : 'blue', hood, 'detail')
      tube(
        b,
        'brass',
        hood.map(([p]) => p),
        0.034,
        6,
      )
      const scallop = sample(6, (f) => {
        const a = t + f / count
        return [at(a, radius, y + 0.46), at(a, radius, y + 0.14 - 0.143 * Math.sin(f * Math.PI))]
      })
      strip(b, j % 2 ? 'green' : 'rose', scallop, 'detail')
      if (j % 2) continue
      const foot = at(t, 2.18, high - 1.39)
      const length = 2.34 + 0.61 * Math.sin(3 * TAU * t + k)
      const end = lift(foot, length)
      pin(b, 'brass', foot, end, 0.161)
      collar(b, 'black', end, [0, 1, 0], 0.134, 0.038)
      for (const dy of [0.61, length - 0.16]) collar(b, 'cream', lift(foot, dy), [0, 1, 0], 0.192, 0.087)
      beam(b, 'green', lift(foot, 0.71), lift(origin, high - 0.68), 0.114, 0.139, false)
      pin(b, 'brass', at(t, radius, y + 0.36), lift(origin, y + 0.36), 0.051)
    }
    collar(b, 'green', lift(origin, high), [0, 1, 0], 0.64, 0.41)
    for (let j = 0; j < 7; j++) {
      const p = at(j / 7 + 0.033, 2.32, high + 0.54)
      pin(b, 'brass', p, lift(origin, high + 0.54), 0.057)
      globe(b, j % 3 ? 'bulb' : 'cold', p, 0.262, 0.324, 0.262)
    }
  }
}

function panelTrim(b, u, v, a, glass, parity) {
  const at = (t, y) => lift(lerp(u, v, t), y)
  const hue = parity ? 'candy' : 'green'
  beam(b, hue, at(0, 0.118), at(1, 0.118), 0.141, 0.184, false)
  beam(b, 'brass', at(0, 0.226), at(1, 0.226), 0.155, 0.029, false)
  // Keep all the filigree in the shallow frame, outside the body route.
  for (const dy of [0.21, 2.46, 3.19]) collar(b, 'brass', lift(u, dy), [0, 1, 0], 0.129, 0.101)
  const diamond = [at(0.5, 0.61), at(0.852, 1.522), at(0.5, 2.46), at(0.148, 1.522)]
  for (const sign of [-1, 1]) {
    const project = (p) => polar(p, a + Math.PI / 2, sign * 0.054)
    const arch = sample(8, (f) => project(at(f, 2.44 + 0.69 * Math.sin(f * Math.PI))))
    strip(
      b,
      hue,
      arch.map((p, i) => [p, project(at(i / 8, 3.24))]),
      'detail',
    )
    for (let j = 1; j < arch.length; j++) beam(b, 'brass', arch[j - 1], arch[j], 0.046, 0.059, false)
    if (glass && parity) continue
    const line = [...diamond, diamond[0]].map(project)
    for (let j = 1; j < line.length; j++) beam(b, 'brass', line[j - 1], line[j], 0.027, 0.033, false)
    const centre = project(at(0.5, 1.522))
    b.relief(21, () => {
      for (let j = 0; j < 4; j++) {
        const p = lerp(centre, line[j], 0.36)
        globe(b, j % 2 ? hue : 'brass', p, 0.128, 0.13, 0.051, a)
      }
    })
  }
}

function barrel(b, z, length, twist) {
  const center = [0, 1.31, z]
  const ring = (t, a, rad = 2.43) => [rad * Math.cos(a), 1.31 + rad * Math.sin(a), z - length * t]
  b.motion({ roll: TAU * 1.72, pivot: center, decor: true }, () => {
    const shell = sample(32, (t) => sample(36, (f) => ring(t, f * TAU + t * twist)))
    skin(b, (_, j) => (j % 2 ? 'black' : 'cream'), shell, 'detail')
    for (let j = 1; j < 32; j += 5) {
      const t = j / 32
      for (const r of [2.369, 2.409])
        tube(b, r > 2.4 ? 'red' : 'brass', sample(48, f => ring(t, TAU * f, r)), 0.042, 7, 'detail', false)
      for (let i = 0; i < 18; i++)
        globe(b, 'brass', ring(t, TAU * i / 18 + twist * t, 2.346), 0.124, 0.124, 0.076)
    }
    for (const t of [0.012, 0.99]) {
      for (let i = 0; i < 36; i++)
        tube(b, 'bulb', [ring(t, (i * TAU) / 36, 2.35), ring(t, (i * TAU) / 36, 2.48)], 0.042, 7)
    }
  })
  // Rotating scenery and a fixed footbridge are independent. The solid
  // shell is rotationally invariant even with reduced motion enabled.
  skin(
    b,
    null,
    sample(2, (t) => sample(28, (f) => ring(t, f * TAU))),
  )
  deck(b, 'brocade', [0, 0, z + 0.67], [0, 0, z - length - 0.42], 3.61, 0)
  for (const x of [-1.62, 1.62]) {
    const a = [x, 0, z],
      c = [x, 0, z - length]
    tube(b, 'brass', [lift(a, 0.81), lift(c, 0.81)], 0.034, 7)
    b.quad(null, a, c, lift(c, 0.81), lift(a, 0.81), 'rail')
    for (let k = 0; k <= 8; k++) column(b, 'brass', [x, 0, z - (length * k) / 8], 0.025, 0.81, 6, 'detail')
  }
  for (const t of [0.11, 0.57, 0.91])
    b.lamp([0, 2.54, z - length * t], 0xffbf84, 13, 7, { pattern: 4, size: 0.15 })
}

function mirror(b, side, w, mid, half, distort) {
  const x = side * w
  const arc = (t) => mid + half * 2 * (t - 0.5)
  const frame = sample(36, (t) => {
    const z = arc(t)
    const u = 2 * t - 1
    const p = [x, 0, z]
    const h = 2.78 + 1.41 * Math.sqrt(Math.max(0, 1 - u * u))
    return sample(12, (f) => [
      x - side * distort * Math.sin(f * TAU) * Math.cos((Math.PI * u) / 2),
      p[1] + h * f,
      z,
    ])
  })
  skin(b, 'mirror', frame)
  tube(
    b,
    'brass',
    frame.map((r) => r.at(-1)),
    0.081,
    8,
  )
  tube(
    b,
    'green',
    frame.map((r) => lift(r.at(-1), 0.17)),
    0.118,
    8,
  )
  for (const i of [0, frame.length - 1]) {
    tube(b, 'brass', frame[i], 0.082, 8)
    const p = frame[i][0]
    column(b, 'green', p, 0.21, 0.63, 10, 'detail', 0.17)
    column(b, 'brass', lift(p, 0.63), 0.115, 3.82, 12, 'detail')
    for (const y of [0.61, 0.78, 2.76, 3.05, 4.36])
      collar(b, 'green', lift(p, y), [0, 1, 0], 0.168, 0.086)
    globe(b, 'brass', lift(p, 4.53), 0.331, 0.43, 0.331)
    pin(b, 'brass', lift(p, 4.42), lift(p, 5.02), 0.089)
  }
  for (let i = 2; i < frame.length; i += 4)
    column(b, 'bulb', lift(frame[i].at(-1), 0.16), 0.054, 0.127, 7, 'detail')
}

// Beyond the barrel the paths coil back on themselves. Two contrary spiral
// ramps run inside the roundabout, then the only ascent is outside the tent.
// The route alternates between following a reflection and walking behind it.
// Painted optical dials are fixed to the rotating partitions. Their
// centres are eccentric: the spiral shifts through the reflection as
// the door turns, revealing whether the next aisle is a physical opening.
function dial(b, p, a, s, k) {
  const at = (t, r, h = 0) => {
    const origin = polar(p, a, 0.135 * s, 1.78 + h)
    return polar(origin, a + Math.PI / 2, r * Math.cos(t), r * Math.sin(t))
  }
  for (let i = 0; i < 10; i++) {
    const coil = sample(21, (t) => {
      const angle = TAU * (i / 10 + t * (0.27 + 0.067 * k)) * s
      return [at(angle, 1.03 * t), at(angle + TAU / 10, 1.03 * t)]
    })
    strip(b, i % 2 ? 'cream' : k === 1 ? 'candy' : 'green', coil, 'detail')
  }
  tube(
    b,
    'brass',
    sample(40, (t) => at(TAU * t, 1.051)),
    0.042,
    6,
  )
  for (let i = 0; i < 14; i++) {
    const glow = lift(at((i * TAU) / 14, 1.13), -0.044)
    column(b, i % 2 ? 'tube' : 'reserve', glow, 0.047, 0.083, 7, 'detail')
  }
}
function midway(b, r, d) {
  const levels = b.plan?.levels ?? 3
  const lanes = r.int(4, 5) + b.sizeStep,
    rad = 11.58 + lanes * 4.71,
    step = 5.48
  const origin = [0, 0, -d - rad + 0.12]
  // The turning canopy is scenery inside the rail. A horizontal body
  // ray can see straight through it. Frame the approach along the aisle
  // instead of looking into the row of bulbs at arm's length.
  b.viewLimit = (eye, direction) => {
    const dx = origin[0] - eye.x, dz = origin[2] - eye.z
    const proj = dx * direction.x + dz * direction.z
    const side = dx * direction.z - dz * direction.x
    const radius = eye.y < 7 ? 5.04 : 3.4
    if (proj <= 0 || Math.abs(side) >= radius) return 32
    return Math.max(0, Math.min(32, proj - Math.sqrt(radius * radius - side * side)))
  }
  const at = (a, radius, y = 0) => polar(origin, a, radius, y)
  const arc = (radius, y, lo, hi, n = 112) => sample(n, (t) => at(mix(lo, hi, t), radius, y))
  const band = (mat, inner, outer, y, kind = 'floor') =>
    strip(
      b,
      mat,
      sample(152, (t) => [at(t * TAU, inner, y), at(t * TAU, outer, y)]),
      kind,
    )
  const edge = (mat, points, h) =>
    strip(
      b,
      mat,
      points.map((p) => [p, lift(p, h)]),
    )
  function corkscrew(y, low, high, outer) {
    const f = r.range(-0.74, 1.46)
    for (const sign of [1, -1]) {
      const begin = f + (sign > 0 ? 0 : Math.PI)
      const slope = outer ? r.range(0.97, 1.66) : 2.78
      const line = sample(56, (t) => {
        const u = begin + slope * t
        const lift = y + step * Math.min(1, Math.max(0, (t - 0.1) / 0.8))
        return [at(u, low, lift), at(u, high, lift)]
      })
      strip(b, outer ? 'brocade' : 'chequer', line, 'floor')
      const wall = outer ? 1 : 0
      // The open edge overlaps the lower aisle by 21–24 cm. A traveller
      // can stand next to this ramp as it rises past eye level.
      const ribs = line.map(pair => lerp(pair[1 - wall], pair[wall], 0.142))
      for (const edge of [line.map(pair => pair[wall]), ribs]) {
        strip(b, 'veneer', edge.map(p => [p, lift(p, -0.189)]), 'detail')
        tube(b, 'brass', edge.map(p => lift(p, -0.134)), 0.039, 7)
      }
      for (let i = 0; i <= 56; i += 2)
        beam(b, 'green', lift(line[i][wall], -0.124), lift(ribs[i], -0.124), 0.089, 0.141, false)
      railing(
        b,
        'brass',
        line.map((pair) => pair[wall]),
        1.21,
        0.043,
        1.31,
      )
      railing(
        b,
        'green',
        line.slice(5, -5).map((pair) => pair[1 - wall]),
        1.06,
      )
      for (const j of [0, 56]) railing(b, 'brass', line[j], 1.13)
      for (let i = 1; i < 56; i += 6) {
        const p = lift(line[i][wall], 1.17)
        column(b, i % 4 ? 'bulb' : 'cold', p, 0.122, 0.19, 7, 'detail')
        if (i % 12 === 1) b.lamp(lift(p, 0.91), outer ? 0xf98e63 : 0xffebb1, 8.5, 6)
      }
      b.mark(outer ? 'Fly gallery' : 'Carousel ramp', line[0][0])
    }
  }
  for (let k = 0; k < levels - 1; k++) {
    if (k % 2) corkscrew(step * k, rad - 0.24, rad + 2.91, true)
    else corkscrew(step * k, 5.31, 8.21, false)
  }
  column(b, 'plaster', lift(origin, -0.3), 5.17, 0.26, 39, 'detail')
  b.motion({ pivot: origin, spin: TAU * 0.42 }, () => {
    organ(b, origin, step, levels)
    b.prop('props/still-carousel', origin, 0, 1.12)
    // The lamps run backwards on the return rotation.
    b.effect('marquee', lift(origin, 4.54), { radius: 4.91 })
    // Cluster adjacent bulbs on the moving rim. Each sector shares the
    // phase and local-space rotation of the row it represents.
    for (let j = 0; j < 14; j++) {
      const angle = (j * TAU) / 14
      b.lamp(polar(origin, angle, 5.06, 4.54), j % 2 ? 0xffc98b : 0xee5a41, 7.1, 4.8, {
        cue: 'carousel',
        order: angle,
        span: 1.29,
        heading: angle + Math.PI / 2,
        size: 0.094,
      })
    }
    column(b, 'brass', lift(origin, 4.4), 4.81, 0.26, 56, 'detail')
    for (let j = 0; j < 7; j++) {
      const p = at((j * TAU) / 7, 4.07)
      b.prop('props/ride-car', lift(p, 0.27), (j * TAU) / 7, 0.77)
      tube(b, 'brass', [p, lift(p, 6.95)], 0.047, 7)
    }
  })
  b.lamp(lift(origin, 4.48), 0xea7081, 83, 12, { pattern: 4, size: 0.27, down: 0.58 })
  b.effect('winch', origin)
  for (let k = 0; k < levels; k++) {
    const top = k === levels - 1
    const y = k * step
    b.storey(!k ? 'Hall of glass' : top ? 'Last performance' : 'False midway ' + k, y)
    band(k === 1 ? 'brocade' : 'chequer', 8, rad, y)
    band(
      top ? 'green' : 'curtain',
      top ? 0.001 : 7.96,
      top ? rad + 3.33 : rad,
      y + step - 0.13,
      'solid',
    )
    if (!k) {
      const h = 1.83 / rad
      const points = arc(rad, 0, Math.PI / 2 + h, Math.PI / 2 + TAU - h)
      edge('curtain', points, step)
      for (const s of [-1, 1]) {
        b.prop('props/handrail-terminal', [s * 1.55, 0, -d - 0.56], (s * Math.PI) / 2)
        tube(
          b,
          'brass',
          [
            [s * 1.7, 0, -d + 0.31],
            [s * 1.7, 4, -d + 0.31],
          ],
          0.081,
        )
      }
    } else {
      edge('curtain', arc(rad + 3.31, y, 0, TAU), step)
      if (k === 1) band('black', rad, rad + 3.32, y - 2.31, 'solid')
    }
    if (top && !(k % 2)) railing(b, 'brass', arc(8.14, y, 0, TAU), 1.05)
    const decor = b.random('festoon/' + k)
    for (let j = 0; j < 38; j++) {
      const a = (j * TAU) / 38
      const ring = rad - (k === 0 ? 1.73 : 1.17)
      const x = at(a, ring, y + 3.75)
      const yoke = sample(12, (t) => at(a + (t * TAU) / 38, ring, y + 3.75 - 0.74 * Math.sin(Math.PI * t)))
      tube(b, 'black', yoke, 0.033, 6)
      const festoon = b.lamp(lift(x, -0.76), j % 3 ? 0xffba7f : 0x6cc2f8, 18.4, 8, {
        flicker: j % 7 === 1 ? 0.12 : 0,
        cue: 'marquee',
        order: j * 0.44 + k,
        span: 1.16,
        heading: a + Math.PI / 2,
      })
      for (let m = 1; m < 12; m += 2) {
        const q = lift(yoke[m], -0.16)
        b.diffuser(festoon, () =>
          column(b, m % 3 === 0 ? 'cold' : 'bulb', q, 0.079, 0.16, 6, 'detail', 0.039),
        )
        if (k === 1 && m % 3 === 1) {
          const p = at(a + ((m - 1) * TAU) / (38 * 12), ring, y + 3.05)
          b.tri(m % 2 ? 'red' : 'lemon', p, add(p, [-0.28, -0.45, 0.16]), add(p, [-0.37, 0, 0.25]), 'detail')
        }
      }
      if (k === 0 && j !== 9 && j !== 10) {
        column(b, 'candy', at(a, rad - 0.31, y), 0.19, 4.73, 13)
        for (let m = 0; m < 6; m++)
          column(b, 'cream', at(a, rad - 0.31, y + 0.78 * m), 0.197, 0.35, 12, 'detail')
      }
    }
    const offset = r.range(0, TAU)
    for (let j = 0; j < lanes; j++) {
      const radius = 11.91 + j * 4.58
      const gates = r.int(2, 3)
      const angles = Array.from(
        { length: gates },
        (_, i) => offset + (j % 2 ? 1.17 : 0) + r.range(-0.34, 0.34) + (i * TAU) / gates,
      )
      for (let i = 0; i < gates; i++) {
        const lo = angles[i] + 1.27 / radius,
          hi = (angles[i + 1] ?? angles[0] + TAU) - 1.22 / radius
        const count = Math.ceil((radius * (hi - lo)) / 1.86)
        const frames = arc(radius, y, lo, hi, count)
        for (let m = 1; m < frames.length; m++) {
          const u = frames[m - 1],
            v = frames[m]
          const a = angle(u, v)
          const glass = (m + j + k) % 4 !== 0
          panelTrim(b, u, v, a, glass, (m + j + k) % 2)
          wall(
            b,
            glass ? 'silvered' : k === 1 ? 'curtain' : 'green',
            u,
            v,
            3.28,
            0.08,
            glass ? 'glass' : 'solid',
          )
          wall(b, 'brass', lift(u, 3.19), lift(v, 3.19), 0.117, 0.157, 'detail')
          box(b, 'brass', u, 0.12, 3.32, 0.125, a, 'detail')
          const bulb = lift(u, 3.54 + 0.21 * Math.sin(m))
          pin(b, 'brass', lift(u, 3.262), lift(bulb, 0.021), 0.046)
          collar(b, 'black', bulb, [0, 1, 0], 0.083, 0.061)
          const lens = () => column(b, m % 2 ? 'bulb' : 'cold', bulb, 0.086, 0.12, 7, 'detail')
          if (m % 4 !== 1) lens()
          if (m % 4 === 1) {
            const lamp = polar(bulb, a + Math.PI / 2, 1.26, 0.3)
            b.lamp(
              lamp,
              j % 2 ? 0xffce78 : 0x80c2fa,
              18,
              9,
              { circuit: (m + k) % 3, cue: 'marquee', order: m * 0.22 + j },
              lens,
            )
            if (m % 3 === 1) b.prop('props/distorting-mirror', polar(u, a, 0.86, 0.21), a, [1.33, 2.8, 0.16])
            const side = polar(bulb, a - Math.PI / 2, 1.75, -0.18)
            b.lamp(side, j % 2 ? 0xff9375 : 0xffde9a, 19, 8)
            const q = lerp(u, v, 0.5)
            const color = decor.pick(['lemon', 'rose', 'blue', 'candy'])
            for (const s of [-1, 1]) {
              const waypoint = polar(q, a + s * Math.PI * 0.5, 0.068)
              box(b, color, waypoint, 1.71, 0.26, 0.023, a, 'detail')
              for (let f = 0; f < 3; f++) {
                const hinge = polar(waypoint, a, (f - 1) * 0.51, 2.95)
                b.tri(color, polar(hinge, a, 0.23), polar(hinge, a, -0.23), lift(hinge, -0.5), 'detail')
              }
            }
          }
        }
        // False mouths have the same brass posts as open ones.
        for (const a of [lo, hi]) column(b, 'candy', at(a, radius, y), 0.139, 3.57, 10)
        if (i === 0 || hi - lo > 2.25) {
          const midway = at((lo + hi) * 0.5, radius + 1.21, y)
          const a = (lo + hi) * 0.5
          if (i === 1) {
            model(b, 'props/ticket-counter', midway, a - Math.PI / 2, 2.51, 1.14, 0.91)
            b.prop('props/prize-wall', at(a, radius + 0.055, y + 0.03), a - Math.PI / 2, [2.41, 2.59, 0.19])
            b.lamp(lift(midway, 2.81), 0xffd083, 18, 7)
          } else if (j === 1 || j === 3) {
            model(b, 'props/midway-booth', midway, a - Math.PI / 2, 3.62, 2.88, 1.91)
            b.mark('Ticket office', midway)
          } else model(b, 'props/ride-car', midway, a, 1.35, 1.54, 1.86)
        }
      }
      // Offset radial curtains steal one direction round a ring, leaving
      // several physically different ways to reach the next aperture.
      if (j && r.chance(0.76)) {
        const a = angles[0] + 0.61
        const v = at(a, radius - 4.5, y),
          q = at(a, radius, y)
        wall(b, 'curtain', v, q, 4.9, 0.11)
        b.prop('props/poster-frame', at(a, radius - 2.18, y + 0.95), a)
        b.prop('funhouse/cctv', at(a - 0.05, radius - 2.34, y + 2.95), a)
      }
      if (j % 2 === 0) {
        const a = angles.at(-1)
        const mid = at(a, radius, y)
        b.motion({ spin: Math.PI * 0.5, pivot: mid, reverse: k === 1 }, () => {
          box(b, 'brass', mid, 0.15, 3.29, 2.88, a, 'glass')
          for (const s of [-1, 1]) {
            box(b, 'silvered', polar(mid, a, 0.1 * s), 0.06, 3.08, 2.71, a, 'detail')
            if (j === 0 || j === 4) dial(b, mid, a, s, k)
          }
        })
        b.effect('winch', lift(mid, 3.37))
        switchbox(b, at(a + 1.95 / radius, radius + 0.28, y + 1.23), a, 'Turn the looking glass')
      }
    }
  }
  const chosen = r.range(0, TAU),
    end = at(chosen, 8.49, step * (levels - 1))
  threshold(b, end, chosen, 'brass')
  b.mark('The last turn', end)
}

export function funhouse(b) {
  const r = b.random('illusions')
  const w = r.range(4.27, 5.81),
    count = r.int(6, 9),
    d = count * 2.33,
    travel = r.range(8.1, 12.12)
  Object.assign(b.data, {
    variant: count + ' looking glasses',
    surface: 'deck',
    spacing: 0.46,
    reflectors: [-w, w],
    climate: {
      sky: 0x241c17,
      fog: 0x33211b,
      density: 0.038,
      ambient: 0xf3c5ae,
      bounce: 0xb88363,
      intensity: 0.25,
    },
    cycle: {
      initial: 0,
      period: 51,
      travel: 8,
      warning: 7,
      names: ['Straight passage', 'Crooked passage'],
    },
  })
  barrel(b, d + travel, travel, r.range(1.11, 2.68))
  box(b, 'curtain', [0, 0, d + travel + 0.58], 6, 5, 0.14)
  const sway = b.random('canted tiles')
  const phase = sway.range(0, TAU),
    rise = sway.range(0.29, 0.47)
  // The check pattern is actually bent with the floor. Flatten the ends
  // and the side-room threshold so they meet the stationary decking.
  const at = terrain(
    b,
    2 * w + 0.51,
    2 * d + 0.12,
    0.41,
    (x, z) => {
      const weight = Math.min(
        1,
        Math.max(0, (d - Math.abs(z) - 2.28) / 3.6),
        Math.max(0, (w - Math.abs(x)) / 1.53),
      )
      return weight * (rise * Math.sin(z * 0.66 + x * 0.28 + phase) + 0.15 * Math.sin(x * 0.97 - z * 0.15))
    },
    'chequer',
  )
  box(b, 'green', [0, 4.98, 0], 2 * w + 1, 0.19, 2 * d + 0.82)
  for (const side of [-1, 1]) {
    box(b, 'curtain', [(side * (w + 1.7)) / 2, 0, d], w - 1.7, 5, 0.21)
    for (let i = 0; i < count; i++) {
      const z = mix(-d, d, (i + 0.5) / count)
      if (side === -1 && i === Math.floor(count / 2)) {
        // A single real side room among the reflections. The off-centre
        // opening lines up differently in even and odd galleries.
        box(b, 'chequer', [-w - 4.2, -0.19, z], 8.71, 0.19, 8.64, 0, 'floor')
        box(b, 'green', [-w - 8.43, 0, z], 0.19, 5.2, 8.7)
        for (const sign of [-1, 1]) box(b, 'green', [-w - 4.24, 0, z + sign * 4.2], 8.5, 5.3, 0.19)
        box(b, 'curtain', [-w - 4.2, 4.98, z], 8.71, 0.14, 8.64)
        column(b, null, [-w - 4.37, 0, z], 2.37, 3.9, 28)
        b.prop('props/still-carousel', [-w - 4.37, 0, z], 0, 0.87)
        b.lamp([-w - 1.62, 3.6, z], 0xff9361, 29, 8)
        b.mark('Stopped carousel', [-w - 1.04, 0, z])
      } else mirror(b, side, w, z, d / count, r.range(-0.43, 0.43))
      const p = [side * (w - 1.78), 0, z]
      if (i % 2 === 0) {
        const dx = side > 0 ? Math.PI : 0
        switchbox(b, at(side * (w - 0.52), z + 1.82, 1.19), dx, 'Turn the mirrors')
        column(b, 'brass', at(side * (w - 0.47), z + 1.83, -0.17), 0.091, 1.3, 9)
      }
      b.lamp(lift(p, 3.68), 0xffb571, 13, 8, { circuit: i % 3, cue: 'marquee', order: i * 0.59, size: 0.083 })
    }
  }
  for (const side of [-1, 1]) box(b, 'curtain', [side * (w + 1.74) * 0.5, 0, -d], w - 1.74, 5, 0.33)
  for (let i = 0; i < count - 1; i++) {
    const z = d - 4.66 * (i + 1)
    const side = i % 2 ? 1 : -1
    const pivot = [side * r.range(0.98, 1.83), -0.67, z]
    const a = r.range(-0.28, 0.28),
      span = r.range(2.06, 2.87)
    b.motion({ spin: side * 1.42, pivot, reverse: i % 3 === 2 }, () => {
      box(b, 'silvered', pivot, span, 4.17, 0.13, a)
      for (const s of [-1, 1]) {
        column(b, 'brass', polar(pivot, a, (s * span) / 2), 0.086, 4.19, 8)
        tube(
          b,
          'brass',
          [polar(pivot, a, (s * span) / 2, 0.19), polar(pivot, a, (-s * span) / 2, 0.19)],
          0.044,
        )
      }
    })
    const swag = sample(38, (t) => [
      w * (t * 2 - 1),
      4.77 - 0.71 * Math.sin(t * Math.PI),
      z + 0.44 * Math.sin(t * TAU),
    ])
    tube(b, 'brass', swag, 0.032, 6)
    b.lamp(
      [0, 3.79, z],
      0xffce96,
      21,
      7,
      { cue: 'marquee', order: 1.21 * i, size: 0.091, span: 2.55 },
      () => {
        for (let j = 1; j < swag.length; j += 2)
          column(b, 'bulb', lift(swag[j], -0.092), 0.062, 0.12, 7, 'detail')
      },
    )
  }
  model(b, 'funhouse/ball_track', [-2.96, 0, -d + 2.34], 0.58, 1.44, 1.11, 1.13)
  b.prop('props/pendulum', [0.17, 3.16, -d + 0.62], 0, 1.12)
  model(b, 'funhouse/cctv', [w - 0.63, 3.28, d - 0.73], Math.PI, 0.69, 0.47, 0.63, 'detail')
  b.start([0, 0, d + travel * 0.42], [0, 0, 0])
  midway(b, b.random('midway'), d)
}
