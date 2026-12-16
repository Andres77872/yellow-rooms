import { add, box, column, deck, dir, lift, local, railing, tube } from '../shape.js'
import { floodlight, model, switchbox, threshold } from '../kit.js'
import { stairs } from '../stairs.js'
import { beam, collar, pin, plate } from '../stock.js'
import { interiorWindow } from './glazing.js'

// Pallets travel above the walkways whenever the displays turn. No
// hanging carton is lower than 2.3 m over the top deck, even at maximum
// storey pitch. The two chains run in opposite directions.
function conveyor(b, d, roof) {
  const r = b.random('despatch')
  for (const s of [-1, 1]) {
    const x = s * 1.48
    const at = (u, y, z) => [x + u, roof + y, z]
    for (const y of [-1.61, -1.318]) plate(b, 'hazard', at(0, y, 0), 0.246, 0.078, d * 2)
    plate(b, 'steel', at(0, -1.47, 0), 0.067, 0.271, d * 2)
    for (let z = -d + 2; z < d; z += 6.15) {
      plate(b, 'steel', at(0, -0.93, z), 0.142, 0.83, 0.189)
      for (const u of [-0.073, 0.073])
        beam(b, 'trim', at(u, -1.28, z), at(u * 9, -0.56, z), 0.079, 0.079, false)
    }
    b.motion({ delta: [0, 0, s * 4.31], decor: true }, () => {
      for (let z = -d + 7; z < d - 7; z += 8.31) {
        if (r.chance(0.29)) continue
        for (const sign of [-1, 1]) {
          const v = z + sign * 0.672
          plate(b, 'steel', at(0, -1.71, v), 0.326, 0.193, 0.283)
          for (const u of [-1, 1]) {
            plate(b, 'steel', at(u * 0.14, -1.587, v), 0.052, 0.213, 0.199, 0, false)
            pin(b, 'trim', at(u * 0.14, -1.49, v), at(u * 0.434, -2.65, v), 0.024)
          }
          plate(b, 'hazard', at(0, -2.627, v), 1.011, 0.088, 0.129)
        }
        const count = r.int(2, 4)
        for (let j = 0; j < count; j++) plate(b, 'veneer', at(0, -2.513 + 0.146 * j, z), 0.794, 0.139, 1.91)
        for (const offset of [-0.419, 0.419])
          plate(b, 'paint', at(0, -2.582 + count * 0.073, z + offset), 0.803, count * 0.147, 0.054, 0, false)
      }
    })
  }
}

function displayTrim(b, at, a, type, i) {
  // Thin facades stop at the sales floor. On the reverse the cabling,
  // ballast box, screws and braced uprights give the reset away.
  plate(b, 'lapis', at(1.602, 3.082, 0), 0.144, 0.37, 7.87, a)
  plate(b, 'hazard', at(1.684, 2.927, 0), 0.047, 0.073, 7.91, a, false)
  for (const s of [-1, 1]) {
    plate(b, 'veneer', at(0.88, 1.61, s * 3.837), 0.103, 3.22, 0.186, a)
    plate(b, 'paint', at(-0.72, 0.11, s * 3.769), 3.08, 0.181, 0.067, a, false)
    beam(b, 'lapis', at(0.84, 2.51, s * 3.84), at(1.601, 3.08, s * 3.84), 0.137, 0.157)
    for (const v of [-1, 1]) {
      const foot = at(-2.542, 2.71, s * 2 + v)
      plate(b, 'trim', foot, 0.086, 0.284, 0.184, a, false)
      pin(b, 'steel', foot, at(-2.617, 2.71, s * 2 + v), 0.032)
    }
  }
  plate(b, 'steel', at(-2.507, 2.67, 0), 0.228, 0.37, 0.544, a)
  for (const offset of [-0.148, 0, 0.148])
    tube(
      b,
      'black',
      [
        at(-2.51, 2.61, offset),
        at(-2.61, 2.41, offset),
        at(-2.62, 2.19, offset + 0.52),
        at(-2.56, 2.41, offset + 1.16),
        at(-2.45, 3.08, offset + 1.16),
      ],
      0.021,
      7,
    )
  if (type === 'living') {
    interiorWindow(b, at(-2.256, 0, -0.36), a, 2.82, false, 1 + (i % 2))
  } else if (type === 'sleep') {
    for (const s of [-1, 1]) {
      const q = at(-2.21, 1.96, 0.14 + s * 0.63)
      plate(b, 'wood', q, 0.093, 0.94, 1.14, a, false)
      plate(b, 'cream', add(q, dir(a), 0.051), 0.012, 0.81, 1.02, a, false)
      const z = 0.14 + s * 0.63
      b.quad(
        'landscape',
        at(-2.144, 1.61, z - 0.46),
        at(-2.144, 1.61, z + 0.46),
        at(-2.144, 2.31, z + 0.46),
        at(-2.144, 2.31, z - 0.46),
        'detail',
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
      )
    }
    for (let j = 0; j < 3; j++)
      plate(b, 'fabric', at(-1.7, 0.713 + 0.083 * j, 1.68), 0.382, 0.079, 0.459, a + 0.038 * j, false)
  } else {
    for (let j = 0; j < 6; j++) {
      const z = -1.54 + j * 0.61
      plate(b, 'cream', at(-1.737, 2.052, z), 0.061, 0.851, 0.571, a)
      plate(b, 'trim', at(-1.694, 1.891, z + (j % 2 ? -0.211 : 0.211)), 0.062, 0.168, 0.034, a, false)
    }
    for (const z of [-0.681, 0.26]) {
      collar(b, 'cream', at(0.53, 1.021, z), [0, 1, 0], 0.165, 0.049)
      pin(b, 'lapis', at(0.38, 1.009, z + 0.292), at(0.38, 1.19, z + 0.292), 0.069)
    }
  }
}

function set(b, p, a, type, i, r) {
  const at = local(p, a)
  displayTrim(b, at, a, type, i)
  // One-sided domestic scene. Unfinished flats expose the braces, fasteners
  // and unlit service aisle when seen from behind.
  b.tint(r.pick([0xf0e2c4, 0x929c7f, 0xaa6758, 0xd1b394]), () => {
    box(b, 'plaster', at(-2.32, 0, 0), 0.128, 3.19, 7.8, a)
    for (const z of [-3.84, 3.84]) box(b, 'paint', at(-0.74, 0, z), 3.26, 3.24, 0.136, a)
  })
  for (let j = -3; j <= 3; j++) {
    box(b, 'veneer', at(-2.46, 0, j), 0.17, 3.18, 0.095, a, 'detail')
    if (j % 2) tube(b, 'veneer', [at(-3.28, 0, j), at(-2.54, 2.71, j)], 0.068, 4, 'solid')
  }
  for (const y of [0.18, 1.27, 3.05]) box(b, 'wood', at(-2.48, y, 0), 0.096, 0.087, 7.57, a, 'detail')
  box(b, 'wood', at(0.063, 0.002, 0), 4.65, 0.016, 7.61, a, 'detail')
  box(b, 'plaster', at(-0.4, 3.18, 0), 4.11, 0.12, 7.84, a)
  floodlight(b, at(0.13, 3.02, 0), a + Math.PI / 2, {
    w: 2.38,
    power: 32,
    circuit: 1 + (i % 2),
    cue: 'model',
    down: 0.8,
    color: type === 'living' ? 0xffddae : type === 'sleep' ? 0xffbe95 : 0xe7f4ff,
  })
  // The track spot faces the display and leaves the rear braces dark.
  const lamp = at(1.65, 2.97, -2.71)
  b.lamp(
    lamp,
    0xffe2c1,
    11,
    5.1,
    { direction: dir(a).map((v, j) => (j === 1 ? -1 : -v * 0.86)), cutoff: 0.78, size: 0.052 },
    () => column(b, 'bulb', lift(lamp, 0.05), 0.065, 0.047, 12, 'detail'),
  )
  if (type === 'living') {
    model(b, 'furniture/sofa', at(-1.42, 0.025, -0.32), a - Math.PI / 2, 2.49, 0.98, 1.03)
    model(b, 'furniture/table', at(0.21, 0.025, -0.23), a, 0.98, 0.52, 1.62)
    model(b, 'furniture/plant', at(-1.28, 0.025, 2.43), a, 0.83, 1.54, 0.84)
    model(b, 'furniture/armchair', at(0.57, 0.02, -2.11), a + 0.42, 0.98, 0.87, 0.94)
    model(b, 'furniture/tv', at(0.29, 0.56, -0.26), a, 0.96, 0.61, 0.19, 'detail')
  } else if (type === 'sleep') {
    model(b, 'furniture/bed', at(-0.83, 0.025, 0.17), a - Math.PI / 2, 1.94, 0.94, 2.59)
    model(b, 'furniture/nightstand', at(-1.72, 0.02, 1.68), a, 0.64, 0.64, 0.58)
    model(b, 'furniture/wardrobe', at(-1.36, 0.02, -2.59), a - Math.PI / 2, 1.43, 2.27, 0.78)
    model(b, 'showroom/bag_bin', at(0.79, 0.03, 2.84), a, 0.68, 0.96, 0.62)
  } else {
    for (const [j, asset] of ['fridge', 'sink', 'stove', 'washer'].entries())
      model(
        b,
        'furniture/' + asset,
        at(-1.5, 0.017, -2.43 + j * 1.19),
        a - Math.PI / 2,
        1.03,
        j === 0 ? 1.98 : 0.96,
        0.83,
      )
    model(b, 'furniture/counter', at(0.48, 0.02, -0.27), a, 1.11, 0.97, 2.35)
    for (let j = 0; j < 3; j++)
      box(b, 'green', at(-1.98, 1.59, -1.23 + 1.22 * j), 0.47, 0.92, 1.19, a, 'detail')
  }
  // Little price cards are repeated at exactly the same height.
  for (const z of [-2.14, 1.61]) {
    tube(b, 'trim', [at(1.52, 0.016, z), at(1.52, 0.73, z)], 0.014, 6)
    box(b, 'paint', at(1.52, 0.73, z), 0.033, 0.16, 0.23, a, 'detail')
    box(b, 'lapis', at(1.54, 0.853, z), 0.014, 0.04, 0.23, a, 'detail')
    b.relief(11, () => {
      for (let j = -7; j <= 7; j++)
        plate(b, 'black', at(1.538, 0.766, z + j * 0.012), 0.004, 0.036, (i + j) % 2 ? 0.005 : 0.01, a)
      plate(b, 'skirt', at(1.538, 0.828, z), 0.004, 0.013, 0.18, a)
    })
  }
}

function storage(b, x, d, r, extraHeight) {
  // Extend the original five tiers up to the new roof without changing
  // the seed stream that lays out the model homes and connecting bridges.
  const upper = b.random('upper inventory ' + x)
  const tiers = 5 + Math.floor(extraHeight / 2.68)
  for (let i = -d + 3; i <= d - 3; i += 5.43) {
    for (const z of [i - 2.68, i + 2.68])
      for (const s of [-1, 1]) box(b, 'lapis', [x + s * 1.28, 0, z], 0.17, 14 + extraHeight, 0.17)
    for (let j = 0; j < tiers; j++) {
      const stock = j < 5 ? r : upper
      const y = 0.22 + 2.68 * j
      box(b, 'hazard', [x, y, i], 2.8, 0.18, 5.36)
      for (const s of [-1, 1]) {
        const q = [x + s * 1.28, y + 0.11, i - 2.66]
        const c = [x + s * 1.28, y + 0.11, i + 2.66]
        if (j + 1 < tiers)
          beam(b, 'trim', j % 2 ? q : c, lift(j % 2 ? c : q, 2.68), 0.081, 0.11, false)
        for (const foot of [q, c]) plate(b, 'steel', foot, 0.264, 0.42, 0.238, 0, false)
      }
      for (const z of [-1.23, 1.23]) {
        if (stock.chance(0.22)) continue
        const p = [x, y + 0.23, i + z]
        model(b, 'showroom/flatpack', p, 0, 2.18, stock.range(0.64, 1.89), 2.21, 'detail')
      }
    }
    box(b, null, [x, 0, i], 2.78, 12.87 + extraHeight, 5.36)
  }
}

// Beyond the last imitation kitchen the pallet aisles run perpendicular
// to the sales floor. Each rack has its own picking gaps. Swinging flats
// and the full-height loading shutter reconnect to different stock aisles.
function picking(b, d, r) {
  const n = r.int(7, 10),
    depth = n * 6.7 + 14.64,
    end = d + depth
  box(b, 'concrete', [0, -0.23, d + depth * 0.5], 44, 0.23, depth, 0, 'floor')
  box(b, 'black', [0, 15.37, d + depth * 0.5], 44, 0.27, depth)
  for (const x of [-21.91, 21.91]) box(b, 'concrete', [x, 0, d + depth * 0.5], 0.19, 15.58, depth)
  box(b, 'iron', [0, 0, end], 44, 15.34, 0.31)
  for (let j = 0; j < n; j++) {
    const z = d + 8.46 + j * 6.7
    const broad = r.int(-4, 4),
      narrow = (j % 2 ? 1 : -1) * r.int(1, 5)
    for (let i = -6; i <= 6; i++) {
      const x = i * 3.28
      if (i === narrow || Math.abs(i - broad) < 1.13) continue
      model(b, 'props/pallet-rack', [x, 0, z], j % 2 ? 0 : Math.PI, 3.26, 10.26, 1.27)
      for (let m = 0; m < 4; m++) {
        if (r.chance(0.25)) continue
        const a = [x, 0.32 + 2.48 * m, z]
        b.tint(r.pick([0x917e62, 0xc2a16b, 0xb59772]), () =>
          box(b, 'veneer', a, 2.94, r.range(0.82, 1.85), 1.04, 0, 'detail'),
        )
        for (const sign of [-1, 1])
          box(b, 'plastic', add(a, [sign * 0.93, 0, -0.538]), 0.081, 0.81, 0.038, 0, 'detail')
      }
    }
    const code = 'PICK   ' + String(1 + j).padStart(2, '0')
    const x = r.pick([-1, 1]) * 14.12
    b.sign([x, 3.39, z - 0.76], -Math.PI / 2, 2.6, code, 'SELF SERVICE', 'blue')
    b.mark(code, [broad * 3.28, 0, z])
    model(b, 'street/cart', [x, 0, z - 2.26], r.range(-0.38, 1.9), 1.19, 1.17, 0.72)
    for (const u of [-12.1, 0, 12.1])
      floodlight(b, [u, 8.77, z - 2.87], 0, { w: 4.52, power: 85, range: 18, color: 0xc5d9e6 })
    box(b, 'trim', [0, 10.93, z], 44, 0.31, 0.27, 0, 'detail')
    box(b, 'hazard', [0, 0.006, z - 1.48], 43.21, 0.007, 0.083, 0, 'detail')
  }
  const sign = r.pick([-1, 1])
  for (let j = -4; j <= 4; j++) {
    const p = [j * 4.35, 0, end - 5.16]
    model(b, 'props/checkout', p, 0, 1.38, 1.39, 3.68)
    b.prop('props/led-panel', lift(p, 2.21))
    b.lamp(lift(p, 3.86), 0xedf1fd, 26, 8)
  }
  const exit = [sign * 13.43, 0, end - 0.45]
  threshold(b, exit, -Math.PI / 2, 'lapis')
  b.sign([0, 4.38, end - 1.71], -Math.PI / 2, 4.46, 'RETURNS', 'NO RECEIPT', 'warning')
}

export function showroom(b) {
  const r = b.random('flats')
  const levels = b.plan?.levels ?? 3
  const n = r.int(8, 11) + 2 * b.sizeStep,
    d = n * 5 + 8.46
  const h = r.range(4.5, 5.16)
  const roof = 15.4 + h * (levels - 3)
  const departments = r.shuffle(['sleep', 'living', 'kitchen'])
  Object.assign(b.data, {
    variant: n * levels * 2 + ' displays · self service warehouse',
    surface: 'deck',
    spacing: 0.46,
    climate: {
      sky: 0x18181a,
      fog: 0x383334,
      density: 0.029,
      ambient: 0xf1f0ea,
      bounce: 0xd0ac87,
      intensity: 0.36,
    },
    cycle: { initial: 0, period: 57, travel: 4.4, warning: 6, names: ['Show floor', 'Behind the flats'] },
  })
  box(b, 'concrete', [0, -0.23, 0], 44, 0.23, d * 2, 0, 'floor')
  box(b, 'black', [0, roof, 0], 44, 0.27, d * 2)
  box(b, 'concrete', [0, 0, -d], 44, roof + 0.04, 0.18)
  box(b, 'concrete', [0, 3.62, d], 44, roof - 3.48, 0.19)
  for (const side of [-1, 1]) {
    storage(b, side * 19.39, d, r, roof - 15.4)
    box(b, 'iron', [21.91 * side, 0, 0], 0.19, roof + 0.04, 2 * d)
    box(b, 'iron', [16.03 * side, 0, d], 11.96, 3.71, 0.21)
    box(b, 'iron', [3.64 * side, 0, d], 3.77, 3.71, 0.21)
    for (let i = 0; i < n; i++) {
      const z = 10 * (i - (n - 1) * 0.5)
      column(b, 'trim', [side * 14.99, 0, z + 4.63], 0.13, roof - 0.03, 9)
    }
  }
  const flip = r.pick([1, -1])
  const displays = b.random('endcaps')
  for (let k = 0; k < levels; k++) {
    const y = k * h
    b.storey(['Order collection', 'Model homes', 'Display loft'][k] ?? 'Gallery ' + (k + 1), y)
    const bridges = [-d * 0.47 + r.range(-6, 6), d * 0.29 + r.range(-8.3, 9.33)]
    for (const side of [-1, 1]) {
      const x = 10.48 * side
      if (k) {
        box(b, 'concrete', [x, y - 0.38, 0], 11.3, 0.38, d * 2 - 2.4, 0, 'floor')
        box(b, 'hazard', [side * 4.85, y - 0.38, 0], 0.129, 0.258, d * 2 - 2.4, 0, 'detail')
        for (let j = 0; j < n; j++) {
          const z = 10 * (j - (n - 1) * 0.5) + 4.63
          if (bridges.some((t) => Math.abs(z - t) < 2.06) || Math.abs(z) > d - 6.32) continue
          tube(
            b,
            'black',
            [
              [side * 4.93, y - 0.18, z],
              [side * 4.56, y - 0.18, z],
              [side * 4.56, k < levels - 1 ? (k + 1) * h - 0.22 : roof, z],
            ],
            0.051,
          )
          if (k < levels - 1)
            tube(
              b,
              'black',
              [
                [side * 4.56, (k + 1) * h - 0.22, z],
                [side * 4.93, (k + 1) * h - 0.22, z],
              ],
              0.051,
            )
        }
        const cuts = [-d + 5.79, ...bridges.flatMap((z) => [z - 1.58, z + 1.58]), d - 5.79]
        for (let j = 0; j < cuts.length; j += 2)
          railing(b, 'trim', [
            [4.92 * side, y, cuts[j]],
            [4.92 * side, y, cuts[j + 1]],
          ])
      }
      for (let i = 0; i < n; i++) {
        const z = (i - (n - 1) * 0.5) * 10
        const angle = (side === 1 ? Math.PI : 0) + (r.chance(0.22) ? Math.PI : 0)
        const key = r.chance(0.41) ? departments[k % departments.length] : r.pick(departments)
        const p = [x + r.range(-0.54, 0.57), y, z]
        // Endcaps swing across the exposed aisle, making the gaps behind
        // the staged rooms and the cross-bridges useful during a reset.
        const openEnd = z + 4.46
        if (k && (i + k + (side === 1 ? 1 : 0)) % 3 === 0) {
          const pivot = [side * 5.61, y + 3.18, z + 1.72]
          column(b, 'black', pivot, 0.041, h - 3.32, 8, 'detail')
          b.effect('overseer', pivot, { side })
        }
        if (
          k &&
          i > 0 &&
          i < n - 1 &&
          bridges.every((v) => Math.abs(v - openEnd) > 2.2) &&
          displays.chance(0.55)
        ) {
          const pivot = [side * 4.98, y, openEnd]
          const x = side * 6.71
          const reverse = displays.chance(0.5)
          b.motion({ pivot, spin: side * Math.PI * 0.5, reverse }, () => {
            box(b, 'lapis', [x, y, openEnd], 3.47, 3.46, 0.137)
            box(b, 'hazard', [x, y + 0.17, openEnd], 3.49, 0.15, 0.142, 0, 'detail')
            for (const t of [-1, 1]) {
              const normal = t * Math.PI * 0.5
              b.sign(
                [x, y + 2.67, openEnd + 0.087 * t],
                normal,
                2.97,
                key.toUpperCase(),
                'FOLLOW THE DISPLAY',
                'blue',
              )
              b.sign(
                [x, y + 1.47, openEnd + 0.087 * t],
                normal,
                1.7,
                'ROOM  ' + (i + 1),
                'IN STOCK',
                'service',
              )
            }
          })
          column(b, 'trim', pivot, 0.129, 3.83, 10)
          switchbox(b, add(pivot, [0.15 * side, 1.04, -0.21]), -Math.PI * 0.5, 'Turn end display')
          b.effect('winch', lift(pivot, 3.42))
          b.mark('Display turn ' + (i + 1), [x, y, openEnd - 1.04])
        }
        if (k || i % 3 !== 1) set(b, p, angle, key, i + k, r)
        else {
          model(b, 'props/gondola-run', p, Math.PI * 0.5, 5.39, 2.41, 1.28)
          b.prop('showroom/bag_bin', add(p, [-side * 1.07, 0, 2.03]))
        }
        b.mark('Display ' + (k + 1) + '/' + i, add(p, [-side * 3.93, 0, 0]))
        if (i % 2 === k % 2) {
          b.sign(
            [side * 7.93, y + 3.17, z],
            side === 1 ? Math.PI : 0,
            1.17,
            key.toUpperCase(),
            'ROOM ' + (1 + k) + '-' + (1 + i),
            'blue',
          )
          b.prop('props/department-sign', [side * 11.03, y + 3.41, z + 3.4], Math.PI * 0.5, 1.12)
        }
        if (r.chance(0.39)) model(b, 'showroom/flatpack', [side * 14.96, y, z - 0.43], 0, 0.93, 0.76, 1.82)
        if (r.chance(0.42))
          model(b, 'street/cart', [side * 13.96, y, z + 2.57], r.next() * 0.71, 0.87, 1.09, 0.6)
        floodlight(b, [side * 6.24, y + 3.58, z], Math.PI * 0.5, { w: 3.1, power: 21, color: 0xfde9d9 })
      }
    }
    if (k)
      for (const z of bridges) {
        for (const s of [-1, 1]) {
          plate(b, 'steel', [0, y - 0.18, z + s * 1.32], 9.92, 0.35, 0.151)
          plate(b, 'hazard', [0, y - 0.351, z + s * 1.32], 9.92, 0.071, 0.304, 0, false)
        }
        for (let j = -7; j <= 7; j++)
          plate(b, 'trim', [j * 0.662, y - 0.075, z], 0.088, 0.146, 2.81)
        deck(b, 'mesh', [-5.01, y, z], [5.01, y, z], 2.92, 0)
        for (const s of [-1, 1])
          railing(b, 'trim', [
            [-4.91, y, z + s * 1.39],
            [4.91, y, z + s * 1.39],
          ])
      }
  }
  for (let k = 0; k < levels - 1; k++) {
    const z = (k % 2 ? 1 : -1) * (d - 4.07)
    const s = (k % 2 ? 1 : -1) * flip
    stairs(b, [-s * 6.45, k * h, z], [s * 4.88, (k + 1) * h, z], 2.65, 'iron', 'hazard')
    const label = 'LEVEL ' + String(k + 1).padStart(2, '0')
    b.sign([-s * 5.81, k * h + 2.78, z], s === 1 ? 0 : Math.PI, 1.17, label, 'DOWN', 'warning')
    b.mark('Public stair ' + (k + 1), [-s * 6.46, k * h, z])
  }
  for (let j = 0; j < 6; j++) {
    const s = j % 2 ? 1 : -1,
      z = -d + ((j + 1) * d * 2) / 7
    const pivot = [2.63 * s, 0, z]
    b.motion({ pivot, spin: s * Math.PI * 0.5, reverse: !!(j % 2) }, () => {
      box(b, 'wood', [s * 1.18, 0, z], 3.09, 3.26, 0.18)
      box(b, 'paint', [s * 1.18, 0.31, z], 2.93, 2.83, 0.21, 0, 'detail')
      b.sign([s * 1.18, 1.73, z - 0.12], -Math.PI * 0.5, 1.63, 'ASSEMBLY', 'ONE PERSON ONLY', 'blue')
    })
    switchbox(b, add(pivot, [0, 1.11, 0.31]), Math.PI * 0.5, 'Rotate the display')
  }
  const endWall = [0.01, 0, d]
  b.motion({ delta: [0, 3.69, 0] }, () => {
    box(b, 'iron', endWall, 3.64, 3.61, 0.12)
    for (let i = 0; i < 21; i++)
      box(b, 'trim', add(endWall, [0, 0.16 * i, -0.075]), 3.59, 0.034, 0.075, 0, 'detail')
    b.sign(add(endWall, [0, 1.67, -0.133]), -Math.PI / 2, 1.89, 'STOCKROOM', 'NO PUBLIC ACCESS', 'warning')
  })
  switchbox(b, [2.13, 1.22, d - 0.28], -Math.PI / 2, 'Raise delivery shutter')
  for (let z = -d + 2; z < d; z += 6.15) {
    plate(b, 'steel', [0, roof - 0.133, z], 44, 0.23, 0.26)
    for (let i = 0; i < 36; i++) {
      const x = -21.96 + i * 1.22
      beam(b, 'trim', [x, roof - (i % 2 ? 0.13 : 0.57), z], [x + 1.22, roof - (i % 2 ? 0.57 : 0.13), z], 0.139, 0.125, false)
    }
    for (const s of [-1, 1]) pin(b, 'trim', [s * 0.91, roof - 0.54, z], [s * 0.91, roof - 1.48, z], 0.034)
    box(b, 'trim', [0, roof - 0.69, z], 44, 0.32, 0.2)
    floodlight(b, [0, roof - 1.48, z], 0, { power: 89, range: 19, w: 4.83, color: 0xd5edff })
    if (z < d - 7) b.lamp([0, 3.62, z], 0xe9e2ca, 13, 8)
    if (displays.chance(0.41)) {
      for (const s of [-1, 1]) {
        // Clear the highest crossing regardless of the generated slab spacing.
        const point = [3.65 * s, (levels - 1) * h + 2.21, z]
        for (const u of [-0.81, 0.81])
          tube(b, 'black', [add(point, [u, 0, 0]), add(point, [u, roof - 0.51 - point[1], 0])], 0.015, 4)
        box(b, 'blue', point, 2.03, 1.74, 0.063, 0, 'detail')
        b.sign(
          lift(add(point, [0, 0, -0.043]), 1.09),
          -Math.PI / 2,
          1.78,
          displays.pick(['SIT', 'EAT', 'SLEEP']),
          'LIVE HERE',
          'warning',
        )
      }
    }
  }
  picking(b, d, b.random('order'))
  conveyor(b, d, roof)
  b.start([-6.23 * flip, h * (levels - 1), -d + 7.3], [9.26 * flip, h, -d + 22])
  b.data.spawn.pitch = -0.21
}
