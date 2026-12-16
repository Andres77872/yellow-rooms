import { stairs } from '../stairs.js'
import { lerp, mix, wall, box, column, lift, local, polar, sample, skin, strip, tube } from '../shape.js'
import { floodlight, model, switchbox, threshold } from '../kit.js'
import { beam as spar, collar, pin, plate } from '../stock.js'

const origin = [0, 0, 0]
const half = 1.66
const bay = 0.82

// The track stays in the tunnel when its carriage departs. Sample the
// true concentric arcs, including the empty berth at each end of travel.
function runningLine(b, base, radius, start, end, transfer = null) {
  const twin = transfer !== null
  const a = start + 0.53,
    c = end - 0.58
  const inner = radius - (twin ? 5.41 : 8.21)
  const outer = radius + (twin ? 16.13 : 10.46)
  const at = (t, r, y) => polar(base, mix(a, c, t), r, y)
  const steps = Math.ceil(((a - c) * radius) / 0.86)
  const profiles = sample(steps, (t) => [at(t, inner, -1.17), at(t, outer, -1.17)])
  strip(b, 'stone', profiles, 'detail')
  strip(
    b,
    'concrete',
    profiles.map((pair) => pair.map((p) => lift(p, 7.81))),
    'detail',
  )
  for (const line of twin ? [radius, radius + 7.71] : [radius]) {
    const sleepers = Math.ceil(((a - c) * line) / 0.76)
    for (let i = 0; i <= sleepers; i++) {
      const t = i / sleepers
      plate(b, 'veneer', at(t, line, -1.046), 2.67, 0.244, 0.283, mix(a, c, t), false)
    }
    for (const s of [-1, 1]) {
      const rail = sample(steps, (t) => at(t, line + 0.78 * s, -0.853))
      for (let i = 1; i < rail.length; i++) spar(b, 'trim', rail[i - 1], rail[i], 0.104, 0.172, false)
    }
  }
  const bays = Math.ceil(((a - c) * radius) / 4.06)
  for (let i = 0; i < bays; i++) {
    const t = i / bays,
      u = (i + 1) / bays
    const arch = (x) => at(t, mix(inner, outer, x), 5.31 + Math.sin(x * Math.PI) * 1.29)
    const span = sample(12, arch)
    tube(b, 'steel', span, 0.171, 8)
    for (const v of [0, 0.25, 0.75, 1]) {
      const foot = arch(v)
      pin(b, 'steel', foot, at(t, mix(inner, outer, v), 6.71), 0.112)
    }
    for (const [side, edge] of [inner, outer].entries()) {
      const heading = mix(a, c, t)
      // Leave both transfer staircases open, including between stacked
      // platforms. Continue the header and utility run over the opening.
      const gap = twin
        ? side && heading > transfer - 0.15 && mix(a, c, u) < transfer + 0.15
        : heading > start - 0.32 || heading < end + 0.32
      const low = gap ? 5.29 : -1.17
      const p = at(t, edge, low),
        q = at(u, edge, low)
      b.quad('concrete', p, q, at(u, edge, 6.64), at(t, edge, 6.64), 'detail')
      plate(b, 'steel', at(t, edge, (6.61 + low) / 2), 0.34, 6.61 - low, 0.252, heading, false)
      const s = side ? -1 : 1
      for (const y of [5.51, 5.87, ...(gap ? [] : [0.52, 0.81, 2.61])]) {
        const base = at(t, edge + s * 0.21, y)
        pin(b, y < 1 ? 'red' : 'trim', base, at(u, edge + s * 0.21, y), 0.074)
        plate(b, 'trim', base, 0.47, 0.203, 0.134, heading, false)
      }
      if (gap || (i + side) % 3) continue
      const mid = (u + t) / 2
      const light = at(mid, edge + s * 0.39, 1.86)
      if (i % 2)
        b.effect('vapour', at(mid, edge + s * 1.04, 0.12), { radius: 4.49, height: 1.61, density: 0.088 })
      const yaw = mix(a, c, mid)
      plate(b, 'black', at(mid, edge + s * 0.121, 1.86), 0.379, 0.384, 1.87, yaw)
      b.lamp(
        at(mid, edge + s * 0.58, 1.86),
        i % 2 ? 0xff9d55 : 0x76b7ed,
        24,
        9,
        { cue: 'tunnel', span: 1.57, heading: yaw + Math.PI / 2, circuit: i % 3 },
        () => box(b, 'fluoro', lift(light, -0.092), 0.142, 0.19, 1.56, yaw, 'detail'),
      )
    }
  }
}

function carriageTrim(b, at, h, length, layout, outer) {
  const paint = layout === 'sleeper' ? 'green' : outer ? 'red' : 'lapis'
  for (const s of [-1, 1]) {
    // Perforated return air ducts and a recessed, ribbed light tray.
    plate(b, 'black', at(0, 2.566, s * 0.526), 2 * length, 0.099, 0.244, h, false)
    for (let j = 0; j < 5; j++)
      plate(b, 'paint', at(0, 2.506, s * (0.433 + j * 0.046)), 2 * length, 0.034, 0.019, h, false)
    plate(b, 'trim', at(0, 2.563, s * 0.298), 2 * length, 0.168, 0.076, h)
    for (const x of [-1, 1]) {
      const u = (x * (length + 1)) / 2
      plate(b, paint, at(u, 0.987, s * 1.716), length - 1, 0.112, 0.031, h, false)
      plate(b, paint, at(u, 2.274, s * 1.611), length - 1, 0.063, 0.029, h, false)
      if (layout !== 'sleeper') {
        for (let k = 0; k < 5; k++)
          pin(
            b,
            'trim',
            at(x, 2.013, s * (0.954 + 0.128 * k)),
            at(x * length, 2.013, s * (0.954 + 0.128 * k)),
            0.019,
          )
        for (const z of [1.24, length - 0.34]) {
          spar(b, 'trim', at(x * z, 2.011, s * 0.937), at(x * z, 2.011, s * 1.639), 0.046, 0.041, false)
          pin(b, 'trim', at(x * z, 2.011, s * 0.937), at(x * z, 2.64, s * 0.937), 0.019)
        }
      }
      plate(b, 'steel', at(u, -0.341, 0), 1.79, 0.291, 2.39, h)
      const axle = at(u, -0.514, s * 0.781)
      const axis = [-Math.sin(h), 0, Math.cos(h)]
      collar(b, 'steel', axle, axis, 0.31, 0.171, true)
      collar(b, 'trim', axle, axis, 0.146, 0.216)
    }
    for (let i = -3; i <= 3; i++) {
      const x = (length * i) / 3.18
      spar(b, 'trim', at(x, 2.12, s * 0.734), at(x, 2.622, s * 0.734), 0.042, 0.043, false)
      plate(b, 'paint', at(x, 2.49, s * 0.524), 0.042, 0.038, 0.26, h, false)
    }
    // Leave the centre of the gangway and the sliding door strokes clear.
    for (const u of [-0.026, 0.026])
      plate(b, paint, at(0, 0.004, s * (0.557 + u)), 2 * length, 0.006, 0.018, h, false)
    for (let j = -3; j <= 3; j++)
      plate(b, 'trim', at(j * 0.108, 0.006, s * 1.46), 0.067, 0.009, 0.203, h, false)
  }
}

// Rigid carriages inscribed in a common arc. The accordion is its own
// loft between the two differently oriented end profiles.
function bellows(b, tail, nose) {
  const shapes = sample(8, (t, i) => {
    const f = (y, z) => {
      const a = tail(y, z),
        c = nose(y, z)
      return a.map((v, k) => v + (c[k] - v) * t)
    }
    const w = i % 2 ? 0.79 : 0.91,
      h = i % 2 ? 2.15 : 2.23
    return [f(0, -w), f(h - 0.18, -w), f(h, -w + 0.15), f(h, w - 0.15), f(h - 0.18, w), f(0, w)]
  })
  skin(b, 'black', shapes)
  strip(
    b,
    'iron',
    shapes.map((r) => [r[0], r.at(-1)]),
    'floor',
  )
  for (let i = 0; i < shapes.length; i += 2) tube(b, 'trim', shapes[i], 0.021, 5)
}

function seating(b, at, heading, start, end, side, layout, r) {
  const linen = b.random('lost articles ' + at(start, 0, side * 0.89))
  const n = Math.max(1, Math.floor((end - start) / 1.82)),
    gap = (end - start) / n
  for (let i = 0; i < n; i++) {
    const x = start + (i + 0.5) * gap
    if (layout === 'sleeper') {
      for (const y of [0.41, 1.38]) {
        box(b, 'trim', at(x, y - 0.12, side * 1.15), gap - 0.046, 0.12, 0.86, heading)
        box(b, 'fabric', at(x, y, side * 1.15), gap - 0.087, 0.13, 0.82, heading, 'detail')
        box(b, 'paint', at(x + gap * 0.31, y + 0.13, side * 1.15), 0.41, 0.095, 0.69, heading, 'detail')
        // Linen creases and a half-pulled berth curtain interrupt the
        // otherwise continuous white band along the night train.
        const left = x - gap * 0.435,
          length = linen.range(0.39, 0.61) * gap
        const quilt = sample(13, (t) => {
          const drape = y + 0.145 + 0.014 * Math.sin(t * 21)
          return [
            at(left + t * length, drape, side * 1.49),
            at(left + t * length, drape + 0.024, side * 0.88),
            at(left + t * length, drape - 0.107, side * 0.74),
          ]
        })
        b.tint(linen.pick([0x5e88ae, 0xb68853, 0xc2cdca, 0x68857b]), () => skin(b, 'fabric', quilt, 'detail'))
        if (linen.chance(0.47)) {
          const open = linen.range(0.24, 0.78) * gap
          strip(
            b,
            'curtain',
            sample(18, (t) => {
              const z = side * (0.752 + 0.022 * Math.sin(t * 32))
              return [at(left + open * t, y + 0.26, z), at(left + open * t, y + 0.87, z)]
            }),
            'detail',
          )
        }
        box(b, 'trim', at(x + gap * 0.38, y + 0.69, side * 1.54), 0.21, 0.08, 0.075, heading, 'detail')
        box(b, 'signal', at(x + gap * 0.38, y + 0.69, side * 1.5), 0.143, 0.048, 0.033, heading, 'detail')
      }
      tube(b, 'trim', [at(x - gap * 0.5, 0, side * 0.75), at(x - gap * 0.5, 2.2, side * 0.75)], 0.023, 6)
    } else if (layout === 'commuter' && r.chance(0.74)) {
      model(b, 'train/seat_pair', at(x, 0, side * 1.1), heading - Math.PI / 2, 1.02, 1.17, 0.82)
    } else {
      model(
        b,
        'train/metro_bench',
        at(x, 0, side * 1.23),
        heading + (side > 0 ? Math.PI : 0),
        gap - 0.18,
        0.94,
        0.76,
      )
    }
    // Window rubber and the reveal cast thin lines over the upholstery.
    const z = side * half
    const len = gap * 0.42
    box(b, 'paint', at(x, 0, z), gap, 1.05, 0.09, heading)
    box(b, 'paint', at(x, 1.98, z), gap, 0.42, 0.09, heading)
    for (const j of [-1, 1])
      box(
        b,
        'paint',
        at(x + j * (gap * 0.5 - len * 0.5 - 0.035), 1.05, z),
        0.08,
        0.93,
        0.09,
        heading,
        'detail',
      )
    const frame = [
      [-len, 0.07],
      [-len + 0.08, 0],
      [len - 0.08, 0],
      [len, 0.07],
      [len, 0.82],
      [len - 0.08, 0.9],
      [-len + 0.08, 0.9],
      [-len, 0.82],
      [-len, 0.07],
    ]
    const path = frame.map(([dx, y]) => at(x + dx, y + 1.065, z - 0.041 * side))
    tube(b, 'black', path, 0.044, 7)
    tube(
      b,
      'trim',
      path.map((q) => lift(q, 0.012)),
      0.024,
      6,
    )
    box(b, 'pane', at(x, 1.03, z), gap, 0.96, 0.025, heading, 'glass')
    box(b, 'trim', at(x - gap * 0.5, 0.91, z - 0.09 * side), 0.065, 1.21, 0.087, heading, 'detail')
    box(b, 'trim', at(x, 1.05, z - 0.092 * side), gap, 0.07, 0.094, heading, 'detail')
    if (layout !== 'sleeper') {
      if (linen.chance(0.31)) {
        const bag = at(x, 2.03, side * 1.21)
        box(b, 'trim', lift(bag, -0.037), gap, 0.051, 0.63, heading, 'detail')
        box(b, linen.pick(['leather', 'red', 'black']), bag, 0.66, 0.22, 0.39, heading, 'detail')
        for (const offset of [-0.184, 0.184])
          box(b, 'trim', at(x + offset, 2.03, side * 1.21), 0.033, 0.23, 0.414, heading, 'detail')
      }
      const s = side * 0.73
      tube(b, 'trim', [at(x, 2.28, s), at(x, 1.98, s)], 0.012, 6)
      const handle = [
        [-0.084, 0],
        [0.084, 0],
        [0.123, -0.099],
        [0, -0.18],
        [-0.123, -0.099],
        [-0.084, 0],
      ]
      tube(
        b,
        'plastic',
        handle.map(([dx, dy]) => at(x + dx, 1.98 + dy, s)),
        0.017,
        6,
      )
    }
  }
}

function doors(b, at, heading, x, side, open, moving) {
  const z = side * half
  for (const sign of [-1, 1]) {
    box(b, 'trim', at(x + sign * bay, 0, z), 0.09, 2.29, 0.17, heading)
    tube(
      b,
      'trim',
      [at(x + sign * bay, 0, z - side * 0.24), at(x + sign * bay, 2.24, z - side * 0.24)],
      0.03,
      8,
      'solid',
    )
  }
  box(b, 'paint', at(x, 2.16, z), bay * 2, 0.33, 0.12, heading)
  b.sign(
    at(x, 2.365, z - side * 0.068),
    heading - (side * Math.PI) / 2,
    0.72,
    open ? 'TRANSFER' : 'NO EXIT',
    '',
    'blue',
  )
  box(b, open ? 'exit' : 'signal', at(x, 2.184, z - side * 0.074), 0.54, 0.052, 0.031, heading, 'detail')
  const door = () => {
    const y = open ? 2.36 : 0
    for (const sign of [-1, 1]) {
      const q = x + sign * bay * 0.5
      box(b, 'paint', at(q, y, z), bay - 0.035, 2.15, 0.095, heading)
      box(b, 'glass', at(q, y + 1.06, z - side * 0.051), 0.55, 0.84, 0.025, heading, 'detail')
      box(b, 'black', at(q - sign * (bay * 0.5 - 0.013), y, z), 0.042, 2.15, 0.132, heading, 'detail')
    }
  }
  if (open && moving) b.motion({ transient: true, to: 0.16, delta: [0, -2.36, 0] }, door)
  else if (!open) door()
}

// The sleeper is split for sorting out parcels at the central stop. On
// that signal the interchange is *outside* the gangway. Both side doors
// open on the same island, the service booth is between them.
function mailGate(b, at, heading, x) {
  b.data.probes.push({ type: 'sorting gate', p: at(x, 0, 0) })
  const normal = heading + Math.PI / 2
  for (const sign of [-1, 1]) {
    const z = 0.432 * sign
    b.motion(
      {
        delta: [Math.cos(normal) * sign * 0.928, 0, Math.sin(normal) * sign * 0.928],
        reverse: true,
        from: 0.12,
        to: 0.66,
      },
      () => {
        // The clear opening lies completely within the end bulkhead.
        box(b, 'lapis', at(x, 0, z), 0.074, 2.16, 0.864, heading)
        box(b, 'iron', at(x, 0.93, z), 0.086, 0.73, 0.69, heading, 'detail')
        box(b, 'stripe', at(x, 0.81, z), 0.081, 0.093, 0.87, heading, 'detail')
        for (let j = -2; j <= 2; j++)
          box(b, 'black', at(x, 0.96, z + j * 0.142), 0.098, 0.66, 0.029, heading, 'detail')
      },
    )
    const p = at(x + sign * 0.144, 2.286, 0)
    b.effect('sign', p, {
      heading: sign > 0 ? heading : heading + Math.PI,
      width: 1.57,
      messages: [
        { name: 'THROUGH', sub: 'NIGHT LINE', style: 'blue' },
        { name: 'POST OFFICE', sub: 'CHANGE ON PLATFORM', style: 'warning' },
        { name: 'MAIL EXCHANGE', sub: 'STAND CLEAR', style: 'theatre' },
      ],
    })
  }
}

// An off-peak ticket hall can process a full rush in one direction.
// Retractable fences channel pedestrians between opposite sides of the
// concourse at each new bank. The stagger is decided by the timetable.
function ticketBanks(b, at, from, arc, n, middle, h) {
  const schedule = b.random('peak service')
  let side = schedule.pick([-1, 1])
  const stations = []
  for (let i = 1; i < n - 1; i += schedule.pick([2, 3]))
    stations.push(from + (arc * (i + schedule.range(0.434, 0.566))) / n)
  for (const [i, a] of stations.entries()) {
    const span = schedule.range(9.34, 10.71)
    const x = middle + side * (6.79 - span * 0.5)
    const local = (u, y) => at(a, x + u, h + y)
    // Two-part lattice, counterweighted from the blind end. The front
    // edge points to a different public queue on each side of the clock.
    const open = local(-side * (span / 2 + 1.17), 0)
    const gate = local(0, 0)
    b.data.probes.push({ type: 'fare fence', p: gate, open })
    b.motion({ joint: 'peak hour', delta: [0, 2.94, 0], reverse: true, from: 0.26, to: 0.84 }, () => {
      box(b, null, gate, span, 2.22, 0.092, a, 'rail')
      for (const y of [0, 1.13, 2.11])
        box(b, y === 1.13 ? 'stripe' : 'trim', local(0, y), span, 0.11, 0.12, a, 'detail')
      const steps = Math.ceil(span / 0.22)
      for (let j = 0; j <= steps; j++)
        column(
          b,
          j % 6 === 0 ? 'lapis' : 'iron',
          local(span * (j / steps - 0.5), 0),
          j % 6 === 0 ? 0.05 : 0.023,
          2.16,
          6,
          'detail',
        )
    })
    box(b, 'iron', local(0, 5.17), span + 0.36, 0.63, 0.58, a, 'detail')
    const lane = local(-side * (span / 2 + 1.17), 2.87)
    box(b, 'lapis', lane, 1.99, 0.52, 0.14, a, 'detail')
    for (const z of [-1, 1])
      b.sign(
        polar(lane, a + (z * Math.PI) / 2, 0.083, 0.26),
        a + (z * Math.PI) / 2,
        1.79,
        'TRANSFER   ' + (i + 1),
        'NIGHT LINE',
        'blue',
      )
    floodlight(b, lift(lane, -0.13), a, { w: 1.92, power: 16, color: 0x8cddb1, circuit: 2 })
    for (const s of [-0.67, 0.67]) column(b, 'trim', polar(lane, a, s, 0.51), 0.023, 2.48, 6, 'detail')
    side = -side
  }
}

// The backs of the car identifiers face the gangways. The route advances
// across all nine stops, yet both ends announce the same interchange.
function progressBoard(b, p, heading) {
  const at = local(p, heading)
  plate(b, 'black', at(0.009, 0, 0), 0.036, 0.39, 1.58, heading, false)
  b.effect('sign', at(0.036, 0.041, 0), {
    heading,
    width: 0.98,
    messages: [
      { name: 'C E N T R A L', sub: 'NEXT STATION    /    00:01', style: 'theatre' },
      { name: 'C E N T R A L', sub: 'NEXT STATION    /    00:01', style: 'theatre' },
      { name: 'C E N T R A L', sub: 'NOW ARRIVING', style: 'warning' },
    ],
  })
  plate(b, 'cream', at(0.034, -0.139, 0), 0.017, 0.016, 1.36, heading, false)
  const axis = [Math.cos(heading), 0, Math.sin(heading)]
  for (let k = -4; k <= 4; k++) {
    const q = at(0.046, -0.139, k * 0.167)
    collar(b, 'trim', q, axis, 0.045, 0.021)
    collar(b, 'red', at(0.057, -0.139, k * 0.167), axis, 0.032, 0.009)
  }
  b.effect('trainStop', at(0.067, -0.139, 0), { heading })
}

function car(b, radius, pitch, i, n, outer, r, plan, upper = null) {
  const a = (upper?.offset ?? 0) - pitch * i,
    heading = a - Math.PI / 2
  const center = polar(upper?.base ?? origin, a, radius * Math.cos(pitch / 2))
  const at = local(center, heading)
  const l = radius * Math.sin(pitch * 0.5) - 0.5,
    door = 0
  const layout = i === 0 ? 'metro' : r.pick(plan)
  carriageTrim(b, at, heading, l, layout, outer)
  const number = String(i + 1).padStart(2, '0')
  const legend = upper ? 'NIGHT LINE' : outer ? 'PLATFORM SHUTTLE' : 'CIRCLE LINE'
  for (const sign of [-1, 1]) {
    const u = sign * l * 0.76
    for (const s of [-1, 1])
      plate(b, 'trim', at(u, 2.51, s * 0.638), 0.07, 0.236, 0.066, heading, false)
    box(b, 'lapis', at(u, 2.067, 0), 0.085, 0.39, 1.58, heading, 'detail')
    progressBoard(b, at(u + 0.043 * sign, 2.262, 0), heading + (sign < 0 ? Math.PI : 0))
    b.sign(
      at(u - 0.05 * sign, 2.262, 0),
      heading + (sign > 0 ? Math.PI : 0),
      1.35,
      legend,
      layout.toUpperCase() + '    /    ' + number,
      'blue',
    )
  }
  const roof = (x) => [
    at(x, 2.33, -half),
    at(x, 2.52, -1.44),
    at(x, 2.63, -0.71),
    at(x, 2.63, 0.71),
    at(x, 2.52, 1.44),
    at(x, 2.33, half),
  ]
  skin(b, 'paint', [roof(-l), roof(l)])
  box(b, 'trim', at(0, -0.32, 0), 2 * l, 0.31, 2 * half, heading, 'detail')
  b.quad('marble', at(-l, 0, -half), at(l, 0, -half), at(l, 0, half), at(-l, 0, half), 'floor')
  for (const sign of [-1, 1]) {
    const end = (sign < 0 && i === 0) || (sign > 0 && i === n - 1)
    if (end) {
      box(b, 'paint', at(sign * l, 0, 0), 0.15, 2.62, 2 * half, heading)
      box(b, 'glass', at(sign * (l - 0.09), 1.07, 0), 0.04, 0.93, 1.39, heading, 'detail')
    } else {
      for (const s of [-1, 1]) box(b, 'paint', at(sign * l, 0, s * 1.24), 0.16, 2.45, 0.84, heading)
      box(b, 'trim', at(sign * l, 2.16, 0), 0.18, 0.46, 1.83, heading)
    }
    box(b, 'black', at(0, 0.02, sign * 1.565), l * 1.98, 0.062, 0.075, heading, 'detail')
    tube(b, 'trim', [at(-l, 2.22, sign * 0.73), at(l, 2.22, sign * 0.73)], 0.027)
    if (outer && layout !== 'sleeper') {
      for (let j = -2; j <= 2; j++) b.effect('grip', at(l * 0.32 * j, 2.22, sign * 0.73), { heading })
    }
    const pass = upper
      ? sign < 0
        ? i >= n - 3
        : i <= 2 || i === upper.visiting || i === upper.visiting + 1
      : !outer
        ? sign === 1 && i <= 2
        : sign < 0
          ? i <= 1
          : i >= n - 2
    doors(b, at, heading, door, sign, pass, outer)
    for (const [left, right] of [
      [-l + 0.14, -0.98],
      [0.98, l - 0.14],
    ]) {
      seating(b, at, heading, left, right, sign, layout, r)
    }
    // Keep the diffuser between the two route panels, clear of their faces.
    floodlight(b, at(sign * l * 0.38, 2.427, 0), heading, {
      w: l * 0.61,
      cue: 'tunnel',
      color: i % 3 ? 0xf9ebcf : 0xc0e7ef,
      power: 15,
      down: 0.48,
      circuit: i === 3 ? 1 : 0,
    })
    box(b, 'trim', at(sign * l * 0.45, 2.54, 0.56), l * 0.78, 0.06, 0.178, heading, 'detail')
  }
  if (upper && i === upper.visiting + 1) mailGate(b, at, heading, -l + 0.012)
  if (!upper && !outer && i === 0) {
    b.start(at(-l + 1.12, 0, 0.12), at(l, 0, 0))
    b.mark('First carriage', at(-l + 1.12, 0, 0.12))
    switchbox(b, at(-l + 0.18, 1.12, 0.95), heading, 'Signal departure')
  }
  for (const sign of [-1, 1]) {
    b.prop('props/station-line-map', at(-1.99, 2.031, sign * 1.48), heading + (sign > 0 ? Math.PI : 0), 0.74)
    b.prop('props/poster-frame', at(sign * (l - 0.119), 0.94, 1.22), heading + (sign * Math.PI) / 2, 0.48)
  }
  if (i % 3 === 2) {
    for (const sign of [-1, 1]) {
      const satchel = at(l - 0.79, 0.51, sign * 1.12)
      box(b, sign < 0 ? 'leather' : 'red', satchel, 0.51, 0.36, 0.27, heading, 'detail')
      tube(
        b,
        'trim',
        [
          at(l - 0.9, 0.87, sign * 1.12),
          at(l - 0.9, 0.98, sign * 1.12),
          at(l - 0.68, 0.98, sign * 1.12),
          at(l - 0.68, 0.87, sign * 1.12),
        ],
        0.021,
        6,
      )
    }
  }
  if (outer && i === 0) b.data.probes.push({ type: 'train', group: b.group, p: at(1.4, 0, 0) })
  return { nose: (y, z) => at(-l, y, z), tail: (y, z) => at(l, y, z) }
}

function platform(b, r1, r2, start, end, side, originPoint = origin) {
  const stations = sample(Math.ceil((Math.abs(start - end) * r2) / 0.56), (t) => start + (end - start) * t)
  const arc = (mat, r, q, y, kind) =>
    strip(
      b,
      mat,
      stations.map((a) => [polar(originPoint, a, r, y), polar(originPoint, a, q, y)]),
      kind,
    )
  arc('concrete', r1, r2, -0.013, 'floor')
  arc('stripe', r1 + 0.84, r1 + 1.09, 0.007, 'detail')
  arc('stripe', r2 - 1.09, r2 - 0.84, 0.007, 'detail')
  arc('iron', r1, r2, 4.23, 'solid')
  const mid = (r1 + r2) / 2
  for (let i = 2; i < stations.length - 2; i += 11) {
    const a = stations[i]
    const p = polar(originPoint, a, mid)
    for (const y of [0.104, 0.308, 3.74, 3.91]) collar(b, 'trim', lift(p, y), [0, 1, 0], 0.299, 0.123)
    spar(b, 'steel', polar(originPoint, a, r1, 4.141), polar(originPoint, a, r2, 4.141), 0.241, 0.241)
    for (const k of [-1, 1]) {
      const x = k < 0 ? r1 : r2
      spar(b, 'trim', lift(p, 3.26), polar(originPoint, a, mix(mid, x, 0.71), 4.117), 0.121, 0.142, false)
    }
    column(b, 'tiles', polar(originPoint, a, mid, -0.06), 0.22, 4.29, 10)
    floodlight(b, polar(originPoint, a, mid, 4.02), a - Math.PI / 2, {
      w: 3.84,
      power: 22,
      color: 0xb7d2ff,
    })
    if (side) box(b, 'red', polar(originPoint, a, mid, 1.64), 0.51, 0.19, 0.5, a, 'detail')
  }
}

// The two curved lines have different gauges, arc lengths and boarding
// points. Between them the player crosses the ticket mezzanine on either
// side of the clock. The old line continues to move below the new one.
function interchange(b, r, transfer, inside) {
  const h = 5.71,
    arc = r.range(0.93, 1.39),
    from = transfer,
    to = transfer + arc
  const at = (a, offset, y = h) => polar(origin, a, inside + offset, y)
  const beam = r.range(12.8, 16.83)
  const band = (x, u, y, mat, kind, a = from - 0.22, c = to + 0.22) => {
    strip(
      b,
      mat,
      sample(Math.ceil((c - a) * inside * 0.44), (t) => {
        const n = mix(a, c, t)
        return [at(n, x, y), at(n, u, y)]
      }),
      kind,
    )
  }
  const middle = beam + 6.81
  // Two inlaid routes run through the hall even when the fare gates
  // lift. In the opposite direction they lead right back to the clock.
  for (const side of [-1, 1]) {
    const offset = middle + side * 3.65
    for (const dx of [-0.176, 0.176])
      band(offset + dx, offset + dx + 0.038, h + 0.009, 'trim', 'detail')
    band(offset - 0.137, offset + 0.174, h + 0.011, side < 0 ? 'hazard' : 'lapis', 'detail')
    const n = Math.ceil(arc * (inside + offset) / 2.611)
    for (let i = 0; i < n; i++) {
      const a = from + arc * (i + 0.5) / n
      const mark = local(at(a, offset, h + 0.018), a)
      for (const s of [-1, 1]) spar(b, 'stripe', mark(0, 0, side * 0.103), mark(s * 0.127, 0, -side * 0.06), 0.063, 0.006, false)
    }
  }
  for (const s of [-1, 1]) {
    for (const x of [2.71, 4.63, 6.34]) {
      const run = sample(64, t => at(mix(from - 0.22, to + 0.22, t), middle + x * s, h + 5.44))
      tube(b, x === 6.34 ? 'red' : 'trim', run, 0.102, 8)
    }
  }
  band(beam, beam + 13.62, h, 'marble', 'floor')
  band(beam - 0.2, beam + 13.83, h + 5.85, 'green', 'solid')
  for (const a of [from - 0.22, to + 0.22]) {
    wall(b, 'tiles', at(a, beam), at(a, beam + 13.62), 5.92, 0.23)
    b.prop(
      'props/station-line-map',
      at(a + (a < to ? 0.002 : -0.002), middle, h + 1.66),
      a < to ? a : a + Math.PI,
      1.53,
    )
  }
  for (const side of [-1, 1]) {
    const edge = side < 0 ? beam : beam + 13.62,
      gap = side < 0 ? from : to
    const radius = inside + edge
    const portals = [gap - 0.094, gap + 0.083]
    const intervals = [
      from - 0.22,
      ...portals.flatMap((a) => [a - 1.79 / radius, a + 1.79 / radius]),
      to + 0.22,
    ]
    for (let i = 0; i < intervals.length - 1; i += 2) {
      const a = intervals[i],
        c = intervals[i + 1]
      const rim = sample(Math.ceil((c - a) * inside * 0.39), (t) => at(mix(a, c, t), edge))
      strip(
        b,
        'glass',
        rim.map((p) => [p, lift(p, 5.93)]),
        'glass',
      )
      strip(
        b,
        'lapis',
        rim.map((p) => [p, lift(p, 0.82)]),
      )
      tube(
        b,
        'trim',
        rim.map((p) => lift(p, 1.04)),
        0.053,
        7,
      )
    }
    for (const a of portals) {
      const p = at(a, edge - 0.089 * side),
        q = at(a, edge + side * beam, h + side * (h + 0.013))
      if (side < 0) stairs(b, q, p, 2.95, 'stone', 'trim')
      else stairs(b, p, q, 2.95, 'stone', 'trim')
      for (const inc of [-1, 1]) {
        const line = [polar(p, a + Math.PI / 2, inc * 1.57), polar(q, a + Math.PI / 2, inc * 1.57)]
        strip(
          b,
          'tiles',
          line.map((p) => [p, lift(p, 4)]),
        )
        tube(
          b,
          'trim',
          line.map((p) => lift(p, 3)),
          0.18,
          7,
        )
      }
      b.sign(
        at(a, edge - 0.34 * side, h + 2.83),
        a + (side > 0 ? Math.PI : 0),
        2.34,
        side < 0 ? 'CIRCLE LINE' : 'SLEEPER SERVICE',
        side < 0 ? '1   DOWN' : '4   UPPER TRACK',
        'blue',
      )
      const mid = lerp(p, q, 0.5)
      floodlight(b, lift(mid, 2.76), a + Math.PI / 2, { w: 2.42, color: 0xd8f1ff, power: 19 })
    }
  }
  const n = Math.round((arc * (inside + middle)) / 8.81)
  const split = r.range(0.39, 0.62)
  ticketBanks(b, at, from, arc, n, middle, h)
  for (let j = 0; j <= n; j++) {
    const a = from + (arc * j) / n
    const p = at(a, middle)
    spar(b, 'paint', at(a, beam, h + 5.13), at(a, beam + 13.62, h + 5.13), 0.267, 0.352)
    for (let m = -5; m <= 5; m++) {
      const x = middle + m * 1.23
      spar(b, 'trim', at(a, x - 0.6, h + 5.19), at(a, x + 0.61, h + 5.86), 0.104, 0.116, false)
    }
    if (j === Math.round(n * split)) {
      model(b, 'props/station-booth', p, a, 4.16, 2.81, 3.28)
      b.prop('props/wall-clock', at(a, middle, h + 3.56), a - 0.03, 2.86)
      const support = local(p, a)
      for (const s of [-1, 1]) {
        pin(b, 'trim', support(0.48 * s, 2.68, 0), support(0.48 * s, 5.31, 0), 0.069)
        plate(b, 'green', support(0.48 * s, 2.91, 0), 0.31, 0.19, 0.46, a)
      }
      b.effect('clock', lift(p, 3.81))
      b.mark('Station clock', p)
      switchbox(b, at(a, middle - 2.16, h + 1.21), a + Math.PI, 'Change the departure board')
    } else if (j % 4 === 3) {
      model(b, 'props/fare-gate-paddles', p, a, 1.39, 1.02, 1.46)
      for (const s of [-1, 1]) model(b, 'train/ticket_gate', at(a, middle + s * 2.21), a, 1.46, 1.14, 1.59)
      const frame = local(p, a)
      plate(b, 'trim', frame(0, 3.03, 0), 0.127, 0.917, 2.831, a)
      for (const s of [-1, 1]) {
        pin(b, 'trim', frame(0, 3.31, s * 1.117), frame(0, 5.85, s * 1.117), 0.043)
        b.sign(frame(s * 0.073, 3.03, 0), s > 0 ? a : a + Math.PI, 2.67, 'TICKETS', 'LAST CONNECTION', 'warning')
      }
    } else {
      for (const s of [-1, 1]) {
        const base = at(a, middle + s * 1.37)
        column(b, 'tiles', base, 0.37, 5.99, 11)
        for (const y of [0.17, 1.57, 1.73, 4.34, 4.57, 5.03])
          collar(b, y === 1.57 || y === 4.34 ? 'lapis' : 'trim', lift(base, y), [0, 1, 0], 0.388,
            y === 0.17 ? 0.29 : y === 1.57 ? 0.164 : 0.083)
        const anchor = local(base, a)
        for (let k = -2; k <= 2; k++)
          spar(b, 'trim', anchor(s * 0.217, 4.61 - Math.abs(k) * 0.11, 0.077 * k),
            anchor(s * (1.78 - 0.307 * Math.abs(k)), 5.08, 0.077 * k), 0.069, 0.081, false)
        for (const sign of [-1, 1])
          pin(b, 'trim', anchor(0, 4.526, sign * 0.317), anchor(0, 5.83, sign * 0.89), 0.093)
      }
      if (j % 3 === 2) b.prop('props/split-flap-board', lift(p, 2.82), a, 1.48)
      if (j > 1 && j < n - 1) {
        const u = middle + (j % 2 ? -5.71 : 5.71)
        model(b, 'props/7-seat-metro-run', at(a, u), a + (j % 2 ? -1 : 1) * Math.PI * 0.5, 4.24, 0.89, 0.76)
        // The frame and the support rods sit entirely over the bench.
        const facing = a + (j % 2 ? -1 : 1) * Math.PI * 0.5
        b.prop('props/poster-frame', at(a, u, h + 1.21), facing, 1.23)
        for (const i of [-1, 1]) {
          const foot = polar(at(a, u, h + 0.79), facing, i * 0.61)
          tube(b, 'trim', [foot, lift(foot, 0.53)], 0.022, 6)
        }
      }
    }
    for (const s of [-1, 1])
      floodlight(b, at(a, middle + s * 3.67, h + 4.82), a, {
        w: 4.13,
        power: 33,
        color: j % 2 ? 0xffd095 : 0xa4d6ee,
      })
  }

  const radius = inside + 2 * beam + 13.62 + 5.66
  const pitch = r.range(10.78, 14.32) / radius
  const count = r.int(9, 13) + 2 * b.sizeStep
  const origin2 = [0, h * 2 + 0.026, 0],
    start = to + pitch * (count - 1.48)
  const end = start - pitch * (count - 1)
  runningLine(b, origin2, radius, start, end)
  const visiting = r.int(3, count - 4)
  const plan = r.pick([
    ['sleeper', 'sleeper', 'commuter'],
    ['metro', 'commuter', 'sleeper'],
  ])
  let last
  for (let i = 0; i < count; i++) {
    const carriage = car(b, radius, pitch, i, count, false, r, plan, {
      base: origin2,
      offset: start,
      visiting,
    })
    if (last) bellows(b, last.tail, carriage.nose)
    last = carriage
    const a = start - pitch * i
    b.prop('props/straight-track', polar(origin2, a, radius, -0.84), a, [1.49, 0.21, radius * pitch])
    if (i % 2 === 0) {
      // The end platforms and the central transfer each occupy several
      // cars. Open the arches over the full platform at these stops.
      const station = i < 4 || i >= count - 4 || Math.abs(i - visiting) <= 2
      if (!station) b.prop('props/tunnel-ribs', polar(origin2, a, radius, -1.1), a, [6.2, 6.11, 5.64])
      else {
        // An inside strut would intersect the final steps from the ticket
        // hall. Cantilever the pair from beyond the outer platform.
        const at = local(polar(origin2, a, radius), a)
        for (const z of [-0.27, 0.27]) {
          const arc = sample(27, (t) =>
            at(9.03 * Math.cos(t * Math.PI), 3.62 + 4.33 * Math.sin(t * Math.PI), z),
          )
          tube(b, 'trim', [at(9.03, -6.61, z), ...arc], 0.121, 9)
          for (let i = 0; i < arc.length; i += 3) {
            const cross = arc[i]
            tube(b, 'iron', [cross, polar(cross, a + Math.PI * 0.5, -z)], 0.069, 7)
          }
        }
        floodlight(b, at(0.12, 7.65, 0), a, { w: 3.69, color: 0x84badb, power: 49, range: 11 })
      }
    }
  }
  platform(b, radius - 5.83, radius - 1.09, end + pitch * 2.39, end - 0.249, false, origin2)
  platform(b, radius + 0.9, radius + 7.62, start + 0.193, start - pitch * 2.34, true, origin2)
  const flank = start - pitch * visiting
  platform(b, radius + 1.06, radius + 6.96, flank + 0.052, flank - pitch - 0.071, true, origin2)
  model(b, 'props/station-booth', polar(origin2, flank, radius + 5.12, -0.013), flank, 2.21, 2.51, 2.46)
  b.prop('props/station-line-map', polar(origin2, flank, radius + 3.86, 1.16), flank + Math.PI * 0.5)
  b.mark('Night mail', polar(origin2, flank, radius + 2.39))
  switchbox(b, polar(origin2, flank, radius + 3.92, 0.98), flank + Math.PI, 'Signal the night service')
  const out = upperServices(b, r, origin2, radius, pitch, count, start, end, plan)
  threshold(b, out.p, out.a, 'paint')
  b.mark('Lost luggage office', out.p)
  b.storey('Circle line', 0)
  b.storey('Ticket hall', h)
  b.storey('Night service', origin2[1])
}

// The mail platform opens onto a return stair. At the next station the
// connecting stair is at the other end of the consist, across the train.
function upperServices(b, r, base, radius, pitch, count, start, end, plan) {
  let outer = true
  for (let k = 3; k < (b.plan?.levels ?? 3); k++) {
    const side = outer ? 1 : -1
    const a = outer ? start - pitch * 0.64 : end + pitch * 0.64
    const edge = polar(base, a, radius + (outer ? 7.51 : -5.73), -0.013)
    const at = local(edge, a + (outer ? 0 : Math.PI))
    const h = 7.66
    stairs(b, at(0, 0, -1.55), at(8.72, h / 2, -1.55), 2.58, 'stone', 'trim')
    box(b, 'tiles', at(10.31, h / 2 - 0.21, 0), 3.21, 0.21, 6.2, a, 'floor')
    stairs(b, at(8.72, h / 2, 1.55), at(0, h, 1.55), 2.58, 'stone', 'trim')
    box(b, 'green', at(11.91, 0, 0), 0.21, h + 2.98, 6.27, a)
    b.sign(at(11.77, h / 2 + 1.76, 0), a + (outer ? Math.PI : 0), 2.51, 'LINE ' + (k + 1), 'TRANSFER', 'blue')
    floodlight(b, at(9, h / 2 + 3.11, 0), a + Math.PI / 2, { power: 27 })
    base = lift(base, h)
    runningLine(b, base, radius, start, end)
    b.storey('Night line ' + (k - 1), base[1])
    let previous
    for (let i = 0; i < count; i++) {
      const coach = car(b, radius, pitch, i, count, false, r, plan, { base, offset: start, visiting: -2 })
      if (previous) bellows(b, previous.tail, coach.nose)
      previous = coach
      const heading = start - pitch * i
      b.prop('props/straight-track', polar(base, heading, radius, -0.84), heading, [1.49, 0.21, radius * pitch])
      if (i >= 3 && i < count - 3 && i % 2 === 1)
        b.prop('props/tunnel-ribs', polar(base, heading, radius, -1.1), heading, [6.2, 6.11, 5.64])
    }
    platform(b, radius - 5.83, radius - 1.09, end + pitch * 2.39, end - 0.249, false, base)
    platform(b, radius + 0.9, radius + 7.62, start + 0.193, start - pitch * 2.34, true, base)
    b.mark('Platform ' + (k + 1), polar(base, a, radius + 3.54 * side))
    outer = !outer
  }
  const angle = outer ? start + pitch * 0.36 : end - pitch * 0.36
  const p = polar(base, angle, radius + (outer ? 6.51 : -4.97), -0.013)
  return { p, a: angle + (outer ? Math.PI : 0) }
}

export function train(b) {
  const r = b.random('consist')
  const radius = r.range(44, 58),
    pitch = r.range(10.35, 13.8) / radius
  const count = r.int(6, 9) + b.sizeStep,
    next = radius + 7.71,
    shift = r.range(0.65, 1.04)
  const plan = r.pick([
    ['metro', 'commuter'],
    ['metro', 'sleeper'],
    ['sleeper', 'commuter'],
  ])
  Object.assign(b.data, {
    climate: {
      sky: 0x030407,
      fog: 0x171a1e,
      density: 0.048,
      ambient: 0xccd5d7,
      bounce: 0xb2aba2,
      intensity: 0.32,
    },
    surface: 'tile',
    variant: plan.join(' + '),
    cycle: { period: 52, travel: 8, warning: 7, initial: 0, names: ['Platform 1', 'Platform 2'] },
  })
  const convoy = (rad, outer) => {
    let last
    for (let i = 0; i < count; i++) {
      const carriage = car(b, rad, pitch, i, count, outer, r, plan)
      if (last) bellows(b, last.tail, carriage.nose)
      last = carriage
    }
  }
  const transfer = -pitch * (count - 0.89)
  runningLine(b, origin, radius, 0, -pitch * (count + 0.87), transfer)
  convoy(radius, false)
  b.motion({ spin: -pitch * shift, from: 0.19, to: 0.81, carry: true }, () => convoy(next, true))
  platform(b, radius + 0.83, next - 1.14, pitch * 0.43, -pitch * 2.59, false)
  platform(b, next + 0.83, next + 6.71, -pitch * (count - 2.45), -pitch * (count + 0.85), true)
  model(
    b,
    'props/station-booth',
    polar(origin, -pitch * (count + 0.43), next + 4.76),
    -pitch * (count + 0.43),
    2.86,
    2.21,
    2.21,
  )
  interchange(b, b.random('night train'), transfer, next + 6.59)
  b.mark('Change trains', polar(origin, -pitch, radius + 3.54, 0))
  b.effect('rail', polar(origin, -pitch, radius + 4.85, 1.4))
}
