import { angle, box, column, dist, lerp, lift, local, polar, sample, strip, TAU, tube, wall } from '../shape.js'
import { model, switchbox, threshold } from '../kit.js'
import { fabric } from '../fabric.js'
import { stairs } from '../stairs.js'
import { beam, collar, globe, pin, plate } from '../stock.js'

function wallpaper(b, a, c, h) {
  const schemes = [0xfffadc, 0xb2caba, 0xca9092, 0xb9ccf2, 0xebc696, 0xb2c2ad, 0xbd806b]
  const index = Math.min(schemes.length - 1, Math.round(a[1] / 3.37))
  b.tint(schemes[index], () => wall(b, index % 3 === 1 ? 'paper' : 'wallpaper', a, c, h, 0.13))
  for (const y of [0, 0.84, h - 0.09])
    wall(b, 'veneer', lift(a, y), lift(c, y), y === 0 ? 0.14 : 0.078, 0.19, 'detail')
  const length = dist(a, c)
  if (length < 0.31) return
  const yaw = angle(a, c), at = local(lerp(a, c, 0.5), yaw)
  const n = Math.ceil(length / 1.23)
  plate(b, 'veneer', at(0, 0.926, 0), length, 0.028, 0.248, yaw)
  const cornice = h === 3.37 ? 3.16 : h
  for (let i = 0; i < 3; i++)
    plate(b, i === 0 ? 'veneer' : 'cream', at(0, cornice - 0.144 + 0.048 * i, 0),
      length, 0.051, 0.195 + 0.082 * i, yaw, false)
  for (const s of [-1, 1]) {
    const x = s * 0.076
    b.tint(schemes[index], () => plate(b, 'fabric', at(0, 0.49, x), length, 0.71, 0.021, yaw, false))
    for (let i = 0; i <= n; i++) {
      const u = (length - 0.053) * (i / n - 0.5)
      plate(b, 'veneer', at(u, 0.49, x), 0.064, 0.73, 0.066, yaw, false)
    }
    b.relief(18, () => {
      for (let j = 0; j < n; j++) {
        const u = length * ((j + 0.5) / n - 0.5), w = length / n - 0.17
        for (const sign of [-1, 1]) {
          plate(b, 'cream', at(u, 0.49 + sign * 0.281, s * 0.092), w, 0.016, 0.014, yaw)
          plate(b, 'cream', at(u + w * sign / 2, 0.49, s * 0.092), 0.016, 0.58, 0.014, yaw)
        }
      }
    })
  }
}

function fixture(b, p, height, circuit) {
  const y = height - 0.58
  for (let i = 0; i < 3; i++)
    collar(b, i ? 'cream' : 'brass', lift(p, height + i * 0.032 - 0.059), [0, 1, 0], 0.113 + 0.071 * i, 0.049)
  b.fixture = true
  tube(b, 'black', [lift(p, height), lift(p, y)], 0.014)
  column(b, 'plastic', lift(p, y - 0.17), 0.28, 0.27, 18, 'detail', 0.17)
  for (let i = 0; i < 18; i++) {
    const a = i * TAU / 18
    pin(b, 'brass', polar(p, a, 0.28, y - 0.174), polar(p, a, 0.171, y + 0.103), 0.006)
  }
  for (const [dy, r] of [[-0.172, 0.282], [0.101, 0.178]])
    tube(b, 'brass', sample(18, (f) => polar(p, f * TAU, r, y + dy)), 0.013, 7)
  pin(b, 'brass', [p[0] + 0.176, p[1] + y, p[2]], [p[0] + 0.176, p[1] + y - 0.358, p[2]], 0.005)
  globe(b, 'brass', [p[0] + 0.176, p[1] + y - 0.351, p[2]], 0.036, 0.071, 0.036)
  b.lamp(lift(p, y - 0.33), 0xffc88a, 19, 8, { circuit, down: 0.46, size: 0.13 }, () =>
    column(b, 'bulb', lift(p, y - 0.19), 0.134, 0.075, 12, 'detail'),
  )
  b.fixture = false
}

function windowFrame(b, p, a, w) {
  const at = local(p, a)
  const half = w / 2
  b.quad('nightGlass', at(0.044, 0.72, -half), at(0.044, 0.72, half),
    at(0.044, 2.42, half), at(0.044, 2.42, -half), 'detail',
    [[-half, -0.85], [half, -0.85], [half, 0.85], [-half, 0.85]])
  pin(b, 'brass', at(0.145, 2.64, -half - 0.27), at(0.145, 2.64, half + 0.27), 0.027)
  box(b, 'pane', at(0, 0.72, 0), 0.08, 1.7, w, a, 'glass')
  for (const z of [-w * 0.5, 0, w * 0.5]) box(b, 'paint', at(0, 0.68, z), 0.135, 1.79, 0.065, a, 'detail')
  for (const y of [0.68, 1.5, 2.4]) box(b, 'paint', at(0, y, 0), 0.145, 0.068, w, a, 'detail')
  box(b, 'veneer', at(0.055, 0.61, 0), 0.29, 0.067, w + 0.2, a, 'detail')
  // Pleated curtains leave a thin stripe of blue on the floor.
  for (const s of [-1, 1]) {
    globe(b, 'brass', at(0.145, 2.64, s * (half + 0.27)), 0.112, 0.112, 0.112)
    pin(b, 'brass', at(-0.071, 2.64, s * half), at(0.154, 2.64, s * half), 0.033)
    for (let j = 0; j < 7; j++) {
      const z = s * w * (0.184 + 0.058 * j)
      tube(b, 'brass', sample(10, (t) =>
        at(0.145 + Math.cos(TAU * t) * 0.047, 2.64 + Math.sin(TAU * t) * 0.051, z)), 0.008, 6)
    }
    const points = sample(28, (t) => {
      const z = s * w * (0.17 + 0.4 * t)
      const x = 0.12 + 0.045 * Math.cos(t * TAU * 7)
      return [at(x + 0.044, 0.4 + 0.033 * Math.sin(13 * t), z), at(x, 2.62, z)]
    })
    strip(b, 'curtain', points, 'detail')
  }
  b.lamp(at(0.46, 1.56, 0), 0x6399ee, 12, 7, {
    pattern: 2,
    direction: [Math.cos(a), -0.31, Math.sin(a)],
    cutoff: 0.19,
    span: w * 0.71,
    heading: a + Math.PI * 0.5,
    size: 0.23,
  })
}

function picture(b, p, a, shade) {
  const at = local(p, a)
  box(b, 'veneer', p, 0.083, 0.78, 1.09, a, 'detail')
  box(b, 'hazard', at(0.045, 0.048, 0), 0.021, 0.67, 0.98, a, 'detail')
  b.tint(shade, () => plate(b, 'fabric', at(0.064, 0.388, 0), 0.019, 0.654, 0.96, a, false))
  b.quad('landscape', at(0.077, 0.092, -0.446), at(0.077, 0.092, 0.446),
    at(0.077, 0.68, 0.446), at(0.077, 0.68, -0.446), 'detail', [[0, 0], [1, 0], [1, 1], [0, 1]])
  for (const s of [-1, 1]) {
    plate(b, 'brass', at(0.068, 0.386 + s * 0.298, 0), 0.026, 0.016, 0.916, a, false)
    plate(b, 'brass', at(0.068, 0.386, s * 0.45), 0.026, 0.608, 0.014, a, false)
    pin(b, 'black', at(0, 0.74, s * 0.33), at(-0.03, 0.92, 0), 0.006)
  }
  pin(b, 'brass', at(-0.091, 0.92, 0), at(-0.015, 0.92, 0), 0.021)
}

function kitchen(b, x, y, z, level) {
  const at = local([x, y, z], 0)
  box(b, 'wallpaper', at(0.19, 0, -0.16), 0.11, 3.26, 6.39)
  for (let i = 0; i < 4; i++) {
    const s = (i - 1.5) * 1.1
    box(b, 'veneer', at(0.55, 0, s), 0.81, 0.88, 1.09)
    box(b, 'marble', at(0.55, 0.88, s), 0.94, 0.067, 1.1)
    box(b, 'paint', at(0.43, 1.66, s), 0.59, 0.77, 1.08)
    for (const sign of [-1, 1]) {
      box(b, 'veneer', at(0.74, 1.71, s + sign * 0.257), 0.033, 0.67, 0.495, 0, 'detail')
      box(b, 'trim', at(0.785, 1.87, s + sign * 0.081), 0.063, 0.102, 0.027, 0, 'detail')
      box(b, 'trim', at(0.97, 0.62, s + sign * 0.19), 0.053, 0.032, 0.179, 0, 'detail')
    }
  }
  model(b, 'furniture/fridge', at(0.68, 0, -2.92), Math.PI / 2, 0.98, 2.09, 0.88)
  // Leave the same shopping list under a different number of magnets.
  plate(b, 'paint', at(1.169, 1.043, -2.92), 0.037, 2.026, 0.831)
  plate(b, 'black', at(1.193, 1.54, -2.92), 0.016, 0.023, 0.827, 0, false)
  for (const y of [1.07, 1.68])
    plate(b, 'trim', at(1.213, y, -2.594), 0.085, 0.346, 0.043, 0, false)
  plate(b, 'cream', at(1.19, 1.22, -2.98), 0.009, 0.324, 0.243, 0, false)
  for (let j = 0; j < 6; j++)
    plate(b, 'skirt', at(1.196, 1.309 - j * 0.035, -2.98), 0.004, 0.008, 0.111 + 0.051 * Math.sin(j * 7), 0, false)
  for (let j = 0; j <= level; j++)
    pin(b, 'red', at(1.193, 1.36, -3.06 + j * 0.059), at(1.223, 1.36, -3.06 + j * 0.059), 0.026)
  plate(b, 'tiles', at(0.259, 1.301, -0.01), 0.04, 0.72, 4.38)
  plate(b, 'trim', at(0.666, 0.958, -0.58), 0.539, 0.023, 0.881)
  plate(b, 'black', at(0.661, 0.971, -0.58), 0.448, 0.007, 0.777, 0, false)
  for (let j = 0; j < 8; j++)
    plate(b, 'trim', at(0.66, 0.965, -1.121 - j * 0.11), 0.51, 0.035, 0.048, 0, false)
  for (const x of [0.498, 0.798])
    for (const z of [0.321, 0.74]) {
      collar(b, 'black', at(x, 0.963, z), [0, 1, 0], 0.144, 0.033)
      for (const size of [0.076, 0.114])
        tube(b, 'trim', sample(16, (t) => polar(at(x, 0.986, z), t * TAU, size)), 0.008, 6)
    }
  for (let j = 0; j < 4; j++) {
    const q = at(0.77, 0.947, 1.6 + j * 0.168)
    column(b, 'cream', q, 0.076, 0.231, 16, 'detail')
    collar(b, 'veneer', lift(q, 0.236), [0, 1, 0], 0.08, 0.029)
    collar(b, 'green', lift(q, 0.133), [0, 1, 0], 0.077, 0.059)
  }
  model(b, 'furniture/table', at(3.18, 0, 0.21), 0, 1.56, 0.77, 1.18)
  model(b, 'furniture/chair', at(3.24, 0, -0.81), 0, 0.59, 0.97, 0.54)
  model(b, 'furniture/chair', at(3.24, 0, 1.23), Math.PI, 0.59, 0.97, 0.54)
  // Evidence of a second setting for dinner on the repeated floor.
  for (let i = 0; i <= level; i++) {
    const plate = at(3.15 + i * 0.18, 0.778, -0.16 + i * 0.36)
    column(b, 'paint', plate, 0.151, 0.022, 20, 'detail')
    column(b, 'glass', lift(plate, 0.022), 0.103, 0.011, 16, 'detail')
    column(b, 'plastic', at(2.8, 0.778, -0.16 + i * 0.36), 0.041, 0.114, 12, 'detail')
  }
  model(b, 'house/radio', at(0.6, 0.96, 1.42), Math.PI / 2, 0.32, 0.26, 0.18, 'detail')
  b.prop('props/wall-clock', at(0.3, 1.56, 2.68), -Math.PI / 2, 1.13)
  b.prop(level ? 'props/ball-of-thread' : 'props/instant-camera', at(3.65, 0.784, -0.31))
  tube(
    b,
    'trim',
    [at(0.47, 0.95, -0.58), at(0.47, 1.26, -0.58), at(0.65, 1.26, -0.58), at(0.65, 1.19, -0.58)],
    0.022,
  )
  fixture(b, at(3.15, 0, 0.23), 2.94, (level % 2) + 1)
  b.effect('clock', at(0.41, 1.56, 2.68))
  b.mark('Kitchen ' + (level + 1), at(2.04, 0, 0.21))
}

function portal(b, p, heading) {
  const at = local(p, heading)
  for (const s of [-1, 1]) {
    box(b, 'veneer', at(0.27, 0, s * 0.68), 0.54, 2.34, 0.085, heading)
    box(b, 'veneer', at(0.52, 0, s * 0.46), 0.087, 2.23, 0.43, heading)
    column(b, 'hazard', at(0.607, 1.02, s * 0.35), 0.036, 0.167, 8, 'detail')
    for (let j = 0; j < 16; j++)
      plate(b, 'wood', at(0.573, 1.29 + 0.052 * j, s * 0.46), 0.049, 0.036, 0.35, heading, false)
    plate(b, 'brass', at(0.576, 0.11, s * 0.46), 0.048, 0.044, 0.39, heading, false)
    for (const y of [0.31, 1.94])
      pin(b, 'brass', at(0.572, y, s * 0.669), at(0.572, y + 0.17, s * 0.669), 0.027)
  }
  box(b, 'veneer', at(0.31, 2.26, 0), 0.71, 0.144, 1.54, heading)
  box(b, 'black', at(0.11, 0, 0), 0.18, 2.27, 1.32, heading)
  pin(b, 'brass', at(0.328, 2.197, -0.682), at(0.328, 2.197, 0.682), 0.039)
  b.lamp(at(0.35, 1.92, 0), 0xffc073, 3.88, 2.6, { circuit: 1 })
  b.lamp(at(0.31, 1.14, 0.09), 0x85b0ff, 3.14, 2.6, { circuit: 2 })
  for (let i = -2; i <= 2; i++) {
    const z = i * 0.078
    const offset = b.random('coat ' + p + i).range(-0.24, 0.163)
    const lapel = at(0.332, 2.04, z)
    for (const side of [-1, 1]) {
      const shoulder = at(0.33 + side * 0.111, 1.93, z)
      beam(b, 'veneer', lapel, shoulder, 0.022, 0.031, false)
    }
    pin(b, 'brass', at(0.328, 2.19, z), lapel, 0.009)
    const hem = sample(13, (t) => {
      const x = (t - 0.5) * 0.23
      const fold = 0.026 * Math.sin(t * 19 + i)
      return [at(0.33 + x, 2.018 - Math.abs(x), z), at(0.37 + x, 0.64 + offset + fold, z + fold)]
    })
    strip(b, i % 3 ? 'fabric' : 'leather', hem, 'detail')
    tube(
      b,
      i % 2 ? 'red' : 'fabric',
      [at(0.31, 2.19, z), at(0.38, 1.31, z + 0.032), at(0.34, 0.32, z)],
      0.052,
      5,
    )
  }
  // The pull inside the wardrobe swings toward the floor it remembers.
  b.effect('pendulum', at(0.498, 2.19, 0.26), { heading })
  b.effect('clock', at(0.39, 1.82, 0))
  const control = {
    p: at(0.65, 1.16, 0),
    radius: 1.65,
    name: 'Slip between coats',
    arrival: at(1.54, 0, 0),
    heading,
  }
  b.data.mechanisms.push(control)
  return control
}

// The runner folds over the sides of the mattress, with the last row
// below the frame. The odd bed has been made in a hurry.
function coverlet(b, base, a, width, height, untucked) {
  const at = local(base, a)
  const point = (u, v) => {
    const side = 2 * u - 1
    const turn = Math.max(0, (Math.abs(side) - 0.81) / 0.19)
    const fold = Math.sin(v * TAU * 4 + side) * Math.sin(u * Math.PI * 7)
    const x = width * 0.5 * (side - Math.sign(side) * 0.176 * turn ** 2)
    const y = height + 0.036 + 0.018 * fold - 0.26 * turn ** 2
    return at(x, y, 0.11 + 0.74 * v + (untucked ? 0.13 * side + 0.077 * fold : 0))
  }
  b.tint(untucked ? 0x803e39 : 0x5d715b, () => fabric(b, 'fabric', 40, 18, point))
  for (const v of [0, 0.089, 0.91, 1])
    tube(
      b,
      'cream',
      sample(40, (u) => point(u, v)),
      0.009,
      5,
    )
  for (let j = 0; j < 39; j++) {
    const p = point((j + 0.5) / 39, 0)
    const end = point((j + 0.5) / 39, -0.113)
    pin(b, 'cream', p, lift(end, -0.013), 0.006)
  }
}

// The same residents' things reappear in different rooms. Leave a clear
// band around the centrepiece so a player can double back around the sofa.
function contents(b, p, zWall, kind, s, r, k) {
  const a = s === 1 ? Math.PI : 0
  const at = local(p, a)
  const item = (name, x, z, w, h, d, yaw = 0) => model(b, 'furniture/' + name, at(x, 0, z), a + yaw, w, h, d)
  const back = [p[0], p[1], zWall - s * 0.16]
  const edge = local(back, a)
  b.mark(kind, p)
  // Different possessions and the traces around them occupy the perimeter
  // of the room, away from the alternate openings in its side walls.
  const history = b.random('owners ' + p)
  if (kind === 'Washroom') {
    box(b, 'porcelain', at(0, 0.019, 0), 4.72, 0.014, 3.91, a, 'detail')
    const curtain = sample(29, (t) => [
      at(0.884 + 0.046 * Math.sin(t * 41), 0.52, -0.94 + t * 1.26),
      at(0.884, 2.35, -0.94 + t * 1.23),
    ])
    strip(b, 'fabric', curtain, 'detail')
    tube(b, 'trim', [at(0.884, 2.36, -1.18), at(0.884, 2.36, 1.13)], 0.031)
    b.lamp(at(0.21, 2.74, 0), 0x91aecc, 8.41, 5)
  } else if (kind === 'Study' || kind === 'Storage') {
    for (let i = 0; i < 18; i++) {
      const x = history.range(-2.47, 2.37),
        z = history.range(1.22, 2.96)
      box(
        b,
        i % 4 ? 'plastic' : 'paper',
        at(x, 0.014 + 0.00033 * i, z),
        0.28,
        0.002,
        0.36,
        a + history.next() * TAU,
        'detail',
      )
    }
    const hook = at(1.95, 2.87, 1.06)
    tube(b, 'black', [hook, lift(hook, -0.56)], 0.012, 6)
    column(b, 'green', lift(hook, -0.78), 0.27, 0.24, 11, 'detail', 0.13)
    b.lamp(lift(hook, -0.84), 0xccc677, 7.4, 5)
  } else if (kind === 'Nursery') {
    // A ceiling mobile turns by half a revolution at the chime.
    const hook = at(0.71, 2.72, -0.31)
    b.motion({ spin: Math.PI, pivot: hook, decor: true }, () => {
      tube(b, 'brass', [lift(hook, 0.51), hook], 0.011, 5)
      for (let j = 0; j < 5; j++) {
        const t = (j * TAU) / 5
        const end = at(0.71 + Math.cos(t) * 0.62, 2.67, -0.31 + Math.sin(t) * 0.62)
        const toy = lift(end, -0.27 - 0.028 * j)
        tube(b, 'wood', [hook, end], 0.017, 5)
        tube(b, 'rope', [end, toy], 0.009, 4)
        column(b, j % 2 ? 'lemon' : 'candy', toy, 0.086, 0.077, 5, 'detail', 0.041)
      }
    })
  } else {
    model(b, 'furniture/plant', edge(2.52, 0, 0.91), a, 0.69, 1.41, 0.71)
    for (const z of [-0.8, 0.8]) {
      const x = z > 0 ? 1.72 : -1.78
      box(b, 'leather', at(x, 0.002, 2.02 + z * 0.14), 0.17, 0.109, 0.29, a + z * 0.51, 'detail')
    }
  }
  if (kind === 'Nursery') {
    item('bed', 0.89, -0.43, 1.54, 0.85, 2.32)
    coverlet(b, at(0.89, 0, -0.43), a, 1.54, 0.413, true)
    b.prop('props/ball-of-thread', at(-0.87, 0.006, 0.16), 0, 1.36)
    for (let i = 0; i < 11; i++)
      box(
        b,
        r.pick(['blue', 'rose', 'lemon', 'wood']),
        at(r.range(-1.31, 0.03), 0.006, r.range(-1.01, 1.18)),
        0.124,
        0.125,
        0.12,
        r.next(),
        'detail',
      )
    model(b, 'playplace/child_table', edge(0, 0.026, 0.61), a, 1.09, 0.54, 0.85)
    b.prop('props/chalk', edge(0, 0.56, 0.59), a + 0.32, 1)
    b.prop('props/height-chart', edge(-1.7, 0.2, 0.04), a, 0.76)
    b.prop('props/tape-measure', at(-1.24, 0.014, -1.56), r.next(), 1.33)
  } else if (kind === 'Washroom') {
    item('tub', 0.47, 0, 1.02, 0.72, 2.15)
    model(b, 'furniture/washer', edge(-1.12, 0, 0.54), a, 0.78, 0.99, 0.82)
    model(b, 'furniture/sink', edge(0.26, 0, 0.49), a, 1.16, 0.94, 0.71)
    b.prop('props/laundry-chute', edge(1.15, 0.96, 0.16), a, 1.1)
    tube(b, 'iron', [edge(-0.56, 1.29, 0.23), edge(-0.56, 2.66, 0.23), edge(1.37, 2.66, 0.23)], 0.042)
    b.effect('drips', edge(-0.3, 2.01, 0.3), { width: 0.34, height: 1.36 })
  } else if (kind === 'Sitting room') {
    item('sofa', -0.32, 1.18, 2.81, 1.04, 1.06, Math.PI)
    item('table', 0.09, -0.07, 1.48, 0.49, 0.73)
    b.prop('props/instant-camera', at(0.51, 0.511, 0.08), a - 0.27, 1.02)
    model(b, 'furniture/tv', edge(0.23, 0, 0.66), a, 1.09, 0.91, 0.65)
    b.lamp(edge(0.22, 0.6, 1.01), 0x87bff0, 5.86, 4.6, {
      cue: 'tv',
      size: 0.25,
      span: 0.81,
      heading: a,
      flicker: 0.14,
      pattern: 5,
    })
    b.effect('transformer', edge(0.22, 0.6, 0.56))
    item('armchair', -1.36, -1.12, 0.96, 0.92, 0.92, 1.44)
    picture(b, edge(-1.47, 1.33, 0.023), a + Math.PI * 0.5, 0x886861)
  } else if (kind === 'Twin beds') {
    for (const x of [-1.13, 1.13]) {
      item('bed', x, 0.08, 1.41, 0.89, 2.15)
      coverlet(b, at(x, 0, 0.08), a, 1.41, 0.431, x > 0)
    }
    item('table', 0, 0.74, 0.58, 0.64, 0.71)
    model(b, 'house/radio', at(0, 0.64, 0.74), a, 0.36, 0.26, 0.2, 'detail')
    // A single reading lamp remains on when the pendant goes dark.
    const post = at(0, 0.643, 0.992)
    collar(b, 'brass', post, [0, 1, 0], 0.094, 0.024)
    pin(b, 'brass', post, lift(post, 0.43), 0.023)
    const shade = lift(post, 0.334)
    b.lamp(lift(shade, -0.085), 0xff9e53, 2.31, 4.84, { size: 0.153, down: 0.41 },
      () => column(b, 'bulb', shade, 0.161, 0.18, 14, 'detail', 0.093))
    for (const [y, r] of [[0, 0.159], [0.18, 0.093]])
      tube(b, 'brass', sample(24, t => polar(shade, t * TAU, r, y)), 0.009, 5)
    model(b, 'furniture/wardrobe', edge(-1.36, 0, 0.49), a, 1.82, 2.34, 0.76)
    if (k % 2) b.prop('props/ball-of-thread', at(0.38, 0.013, -1.33), a, 1)
  } else if (kind === 'Study') {
    item('table', 0, -0.28, 2.19, 0.79, 0.91)
    item('chair', 0, 0.54, 0.61, 0.92, 0.66, Math.PI + 0.59)
    b.prop('props/library-globe', at(0.54, 0.802, -0.21), a, 0.52)
    for (let j = 0; j < 6; j++)
      box(
        b,
        'plastic',
        at(-0.57, 0.8 + j * 0.013, -0.28),
        0.39,
        0.014,
        0.31,
        a + r.range(-0.23, 0.23),
        'detail',
      )
    model(b, 'props/reading-closet', edge(-1.19, 0, 0.56), a, 1.37, 2.32, 1.04)
    model(b, 'furniture/bookshelf', edge(0.88, 0, 0.44), a, 2.14, 2.28, 0.64)
  } else {
    for (let j = 0; j < 6 + k; j++) {
      const f = (j % 5) * 0.53 - 1.07,
        z = Math.floor(j / 5) * 0.68 - 0.73
      box(b, 'veneer', at(f, 0.001, z), 0.495, 0.64, 0.55, a + r.range(-0.11, 0.11))
      box(b, 'stripe', at(f, 0.642, z), 0.074, 0.012, 0.55, a, 'detail')
    }
    model(b, 'furniture/rack', edge(0.24, 0, 0.42), a, 2.96, 2.11, 0.65)
    b.prop('props/attic-hatch', at(0, 2.68, 0), a)
  }
  if (!['Study', 'Washroom'].includes(kind)) windowFrame(b, edge(1.39, 0, 0.014), a + Math.PI * 0.5, 1.49)
  b.tint(r.pick([0x8e6e75, 0x709178, 0x8f743e]), () =>
    box(b, 'brocade', at(0, 0.002, 0), 4.44, 0.011, 3.62, a, 'detail'),
  )
}

function doorway(b, start, end, h, r, opening) {
  if (!opening) return wallpaper(b, start, end, h)
  const a = local(start, 0),
    span = end[2] - start[2]
  const off = opening * span
  const d = r.range(0.74, 1.17)
  wallpaper(b, start, a(0, 0, off - d), h)
  wallpaper(b, a(0, 0, off + d), end, h)
  box(b, 'wallpaper', a(0, 2.28, off), 0.14, h - 2.28, 2 * d)
  for (const i of [-1, 1]) box(b, 'veneer', a(0, 0, off + d * i), 0.23, 2.28, 0.073)
  box(b, 'veneer', a(0, 2.19, off), 0.23, 0.123, 2 * d + 0.14)
  for (const s of [-1, 1]) {
    plate(b, 'veneer', a(0.083 * s, 2.62, off), 0.053, 0.56, d * 2 + 0.24)
    for (let j = -3; j <= 3; j++)
      plate(b, 'glass', a(0.117 * s, 2.62, off + d * j * 0.28), 0.036, 0.418, d * 0.242, 0, false)
    plate(b, 'veneer', a(0.079 * s, 2.317, off), 0.17, 0.108, 2 * d + 0.51)
    plate(b, 'brass', a(0.166 * s, 2.311, off), 0.022, 0.024, 2 * d + 0.44, 0, false)
    plate(b, 'cream', a(0, 1.141, off + s * (d + 0.092)), 0.251, 2.242, 0.11)
    plate(b, 'cream', a(0, 0.156, off + s * (d + 0.091)), 0.325, 0.311, 0.193)
  }
  if (r.chance(0.54)) box(b, 'wood', a(0.54, 0, off + d - 0.16), 1.08, 2.13, 0.061, -0.26)
}

// The short flight and its return share a half-storey. A further bedroom
// behind the landing has no corresponding volume on the floor below.
function halfLanding(b, s, x, y, z, run, h, i, r) {
  const a = s === 1 ? 0 : Math.PI,
    at = local([x, y, z], a)
  const d = r.range(3.79, 5.41),
    size = r.range(6.75, 8.46)
  const mid = h * 0.5
  stairs(b, at(0, 0, -1.06), at(run, mid, -1.06), 1.88, 'carpet', 'veneer')
  stairs(b, at(run, mid, 1.06), at(0, h, 1.06), 1.88, 'carpet', 'veneer')
  for (const side of [-1, 1]) {
    wallpaper(b, at(0, 0, 2.06 * side), at(run, 0, 2.06 * side), h + 1.97)
    wallpaper(b, at(run, mid, d * side), at(run + size, mid, d * side), 3.01)
    wallpaper(b, at(run + 2.18, mid, d * side), at(run + 2.18, mid, 0.98 * side), 3.01)
    wallpaper(b, at(run, mid, d * side), at(run, mid, side * 2.09), 3.01)
  }
  box(b, 'wood', at(run * 0.5, h + 1.89, 0), run, 0.13, 4.18, a)
  box(b, 'wood', at(run + size * 0.5, mid - 0.14, 0), size, 0.14, d * 2, a, 'floor')
  box(b, 'ceiling', at(run + size * 0.5, mid + 2.97, 0), size, 0.12, d * 2, a)
  wallpaper(b, at(run + size, mid, -d), at(run + size, mid, d), 3.02)
  windowFrame(b, at(run + size - 0.13, mid, -1.12), a + Math.PI, 2.08)
  model(b, 'furniture/bed', at(run + size - 1.41, mid, 1.16), a - Math.PI / 2, 1.43, 1.1, 2.51)
  model(b, 'furniture/nightstand', at(run + size - 0.39, mid, -0.03), a, 0.64, 0.73, 0.65)
  model(b, 'furniture/wardrobe', at(run + 3.69, mid, -d + 0.76), a, 2.1, 2.28, 0.97)
  picture(b, at(run + 2.08, mid + 1.25, 2.12), a + Math.PI, 0x80724f)
  fixture(b, at(run + 1.1, mid, 0), 2.91, 0)
  fixture(b, at(run + 4.19, mid, 0.21), 2.91, 2)
  b.mark('Guest room ' + (i + 1), at(run + 1.1, mid, 0))
  b.prop('props/wall-clock', at(run + 2.04, mid + 1.49, -2.31), a + Math.PI / 2)
}

export function house(b) {
  const r = b.random('renovation')
  const usual = r.int(5, 6) + Number(b.data.level > 2),
    floors = b.plan?.levels ?? usual,
    h = 3.37
  const depth = r.range(9.56, 11.06)
  const slope = r.pick([-1, 1])
  const width = r.range(24.5, 29.41) + b.sizeStep * 7.1
  const stairsAt = Array.from({ length: floors - 1 }, (_, i) => ({
    s: i % 2 ? -slope : slope,
    z: r.pick([-1, 1]) * r.range(3.17, 5.81),
    run: r.range(3.76, 4.74),
  }))
  const doors = []
  const wings = [
    'Vestibule',
    ...r
      .shuffle(['Sleepers', 'Stolen rooms', 'Laundry', 'Blue wing', 'West annex', 'Family archive'])
      .slice(0, floors - 2),
    'Loft',
  ]
  while (wings.length < floors) wings.splice(-1, 0, 'Annex ' + wings.length)
  Object.assign(b.data, {
    climate: {
      sky: 0x13192b,
      fog: 0x261d1c,
      density: 0.037,
      ambient: 0xffe0bb,
      bounce: 0xd7ba9f,
      intensity: 0.28,
    },
    variant: floors + ' houses · ' + (floors - 1) + ' hidden bedrooms',
    surface: 'deck',
    spacing: 0.42,
    cycle: { initial: 0, travel: 2.1, period: 59, warning: 5, names: ['Kitchen clock', 'Landing clock'] },
  })
  for (let i = 0; i < floors; i++) {
    const y = i * h,
      upper = i === floors - 1
    b.storey(wings[i], y)
    const up = stairsAt[i],
      dn = stairsAt[i - 1]
    const res = up?.s ?? -dn.s
    box(b, i % 2 ? 'carpet' : 'wood', [0, y - 0.14, 0], 2 * width, 0.14, 2 * depth, 0, 'floor')
    if (!upper) box(b, 'ceiling', [0, y + h - 0.21, 0], 2 * width, 0.059, 2 * depth)
    const offset = r.range(-0.28, 0.28)
    // Different door positions on the two sides of the same wall. Crossing
    // the dividing wall skips a blocked suite but may lose the stairs.
    const gaps = [
      -width + 2.61,
      r.range(-width * 0.62, -width * 0.14),
      r.range(-2.2, 2.2),
      r.range(width * 0.16, width * 0.55),
      width - 2.61,
    ]
    let x = -width
    for (const [index, g] of gaps.entries()) {
      if (g - x < 2.25) continue
      wallpaper(b, [x, y, offset], [g - 0.88, y, offset], h)
      box(b, 'veneer', [g, y + 2.23, offset], 1.81, h - 2.23, 0.22)
      if (index === 1 || index === 3) {
        // The doors trade places along opposite pockets at the same moment
        // the closets change their destination. End passageways stay open.
        const sign = index === 1 ? -1 : 1
        const reverse = (index === 1) === (i % 2 === 0)
        b.motion({ joint: 'pocket ' + sign + ' ' + reverse, delta: [sign * 1.87, 0, 0], reverse }, () => {
          box(b, 'veneer', [g, y, offset], 1.78, 2.22, 0.122)
          for (const s of [-1, 1]) {
            box(b, 'wood', [g, y + 0.21, offset + 0.068 * s], 1.49, 1.82, 0.052, 0, 'detail')
            box(b, 'trim', [g - sign * 0.71, y + 0.89, offset + 0.096 * s], 0.18, 0.16, 0.063, 0, 'detail')
          }
        })
        for (const s of [-1, 1]) box(b, 'veneer', [g + s * 0.88, y, offset], 0.126, 2.23, 0.21, 0, 'detail')
      }
      x = g + 0.88
    }
    wallpaper(b, [x, y, offset], [width, y, offset], h)
    const passage = r.pick([-1, 1])
    for (const s of [-1, 1]) {
      wallpaper(b, [-width, y, s * depth], [width, y, s * depth], h)
      const stair = s === up?.s ? up : s === dn?.s ? dn : null
      const entryZ = stair?.z + s * (stair === up ? -1.06 : 1.06)
      if (stair) {
        wallpaper(b, [s * width, y, -depth], [s * width, y, entryZ - 0.956], h)
        wallpaper(b, [s * width, y, entryZ + 0.956], [s * width, y, depth], h)
        box(b, 'veneer', [s * width, y + 2.33, entryZ], 0.16, h - 2.33, 1.93)
        b.lamp([s * (width - 0.68), y + 2.44, entryZ], 0xffc477, 9.8, 5.8)
      } else wallpaper(b, [s * width, y, -depth], [s * width, y, depth], h)
      const span = width * 2 - 10.61
      const count = Math.floor(span / r.range(7.35, 9.31))
      const dx = span / count
      const mood = r.shuffle(['Nursery', 'Washroom', 'Sitting room', 'Twin beds', 'Study', 'Storage'])
      const cook = r.int(0, count - 1)
      const cuts = Array.from(
        { length: count + 1 },
        (_, j) => -span / 2 + dx * j + (j && j < count ? r.range(-0.52, 0.52) : 0),
      )
      for (const [j, c] of cuts.entries()) {
        if (r.chance(0.87) || !j || j === count) {
          const off = r.pick([0.24, 0.47, 0.72])
          doorway(b, [c, y, Math.min(depth * s, offset)], [c, y, Math.max(depth * s, offset)], h, r, off)
          const zPicture =
            (off > 0.44 ? 0.184 : 0.759) * Math.abs(depth * s - offset) + Math.min(depth * s, offset)
          picture(b, [c - 0.111, y + 1.32, zPicture], Math.PI, i % 2 ? 0x736960 : 0x6d5b5c)
          picture(b, [c + 0.111, y + 1.32, zPicture], 0, 0x46585a)
        }
        if (j === count) break
        const mid = (c + cuts[j + 1]) * 0.5,
          z = s * depth * 0.5
        if (j === cook && s === passage) kitchen(b, c + 1.13, y, z, i % 4)
        else {
          contents(b, [mid, y, z], depth * s, mood[j % mood.length], s, r, i)
          fixture(b, [mid, y, z], 3.13, j % 3 === 0 ? 0 : s > 0 ? 1 : 2)
        }
      }
      const outside = s * width
      const closetZ = (stair?.z > 0 ? -1 : 1) * depth * 0.57
      if (stair && s === res) {
        const d = portal(b, [outside - s * 0.15, y, closetZ], s === 1 ? Math.PI : 0)
        doors.push(d)
        b.mark('Coat room', d.arrival)
      } else {
        windowFrame(b, [outside - s * 0.14, y, closetZ], s === 1 ? Math.PI : 0, 2.54)
        model(
          b,
          'furniture/sofa',
          [outside - s * 1.12, y, closetZ - 1.07],
          s * Math.PI * 0.5,
          2.64,
          0.94,
          0.96,
        )
      }
      for (const q of [-1, 1]) fixture(b, [outside - s * 2.71, y, q * depth * 0.42], 3.13, 0)
      const a = s === 1 ? Math.PI : 0
      if (!i && s === -res) {
        b.start([outside - s * 3.69, y, -1.23], [outside - s * 2.09, y, -6.86])
        b.data.spawn.pitch = -0.11
        box(b, 'veneer', [outside - s * 2.6, y, -depth + 0.16], 4.93, 1.04, 0.17)
        windowFrame(b, [outside - s * 2.54, y, -depth + 0.21], Math.PI * 0.5, 2.82)
        model(b, 'furniture/table', [outside - s * 3.17, y, -depth + 1.02], 0, 1.78, 0.85, 0.78)
        b.prop('props/instant-camera', [outside - s * 3.54, y + 0.85, -depth + 1.02], Math.PI * 0.83, 1.17)
        b.prop('props/ball-of-thread', [outside - s * 2.64, y + 0.85, -depth + 1.12], 0, 1.8)
        const line = sample(40, (t) => [
          outside - s * (2.6 + 0.63 * Math.sin(t * 12)),
          y + 0.026,
          -depth + 1.42 + 6 * t,
        ])
        tube(
          b,
          'red',
          [
            [outside - s * 2.64, y + 0.89, -depth + 1.12],
            [outside - s * 2.64, y + 0.87, -depth + 1.49],
            ...line,
          ],
          0.013,
          4,
        )
        b.tint(0x945632, () =>
          box(
            b,
            'brocade',
            [outside - s * 2.71, y + 0.002, -depth * 0.45],
            2.08,
            0.017,
            depth * 0.8,
            0,
            'detail',
          ),
        )
        model(b, 'furniture/plant', [outside - s * 0.64, y, -depth + 1.77], 0, 1.02, 1.6, 1.02)
        for (const q of [-1, 1]) picture(b, [outside - s * 0.125, y + 1.33, -3.68 + q * 1.32], a, 0x636b57)
        const p = [outside - s * 0.56, y, -3.71]
        model(b, 'house/hall_clock', p, a - Math.PI / 2, 0.79, 2.32, 0.56)
        b.effect('clock', lift(p, 1.57))
        switchbox(b, [outside - s * 0.98, y + 1.16, -3.71], a, 'Wind the clock')
      }
      if (upper && s === res) threshold(b, [outside - s * 0.24, y, -3.27], a, 'veneer')
    }
    if (up) halfLanding(b, up.s, up.s * width, y, up.z, up.run, h, i, r)
  }
  const eave = (floors - 1) * h + 2.78
  for (const s of [-1, 1]) {
    const z = depth * s
    b.quad('wood', [-width, eave, z], [width, eave, z], [width, eave + 2.63, 0], [-width, eave + 2.63, 0])
    for (let x = -width; x < width; x += 1.41)
      tube(
        b,
        'veneer',
        [
          [x, eave - 0.04, z],
          [x, eave + 2.53, 0],
        ],
        0.096,
        6,
      )
    for (const x of [-width, width]) b.tri('wallpaper', [x, eave, z], [x, eave + 2.63, 0], [x, eave, 0])
  }
  // No chain of E presses can skip the house. The back of each cupboard
  // opens on a staircase or into an earlier room, away from a second door.
  for (let i = 0; i < doors.length; i++) {
    const { s, z, run } = stairsAt[i]
    const landing = stairsAt[Math.max(0, i - 1)]
    const forward = { p: [s * (width - 2.62), (i + 1) * h, z + 1.06 * s], yaw: (s * Math.PI) / 2 }
    const backward = i
      ? {
          p: [landing.s * (width + landing.run + 1.1), h * (i - 0.5), landing.z],
          yaw: (landing.s * Math.PI) / 2,
        }
      : { p: [s * (width + run + 1.1), h * 0.5, z], yaw: (s * Math.PI) / 2 }
    doors[i].destinations = [forward, backward]
  }
}
