import { add, box, column, dir, lerp, lift, local, mix, sample, smooth, strip, tube } from '../shape.js'
import { slab } from '../slab.js'
import { terrain, perimeter, paint } from '../terrain.js'
import { floodlight, model, threshold } from '../kit.js'

const hump = (x) => Math.exp(-x * x)

function lampPost(b, p, yaw, h, mode) {
  const at = local(p, yaw)
  column(b, 'concrete', lift(p, -0.23), 0.31, 0.79, 10)
  column(b, 'trim', lift(p, 0.5), 0.12, h - 0.5, 10, 'solid', 0.067)
  for (const sign of [-1, 1]) {
    tube(b, 'trim', [at(0, h - 0.7, 0), at(0, h - 0.16, 0.6 * sign), at(0, h, 1.7 * sign)], 0.057, 7)
    box(b, 'trim', at(0, h - 0.04, sign * 1.7), 0.45, 0.17, 0.83, yaw, 'detail')
    b.lamp(
      at(0, h - 0.32, sign * 1.68),
      mode === 2 ? 0xbcd7ff : 0xffad56,
      198,
      24,
      {
        circuit: mode,
        down: 0.88,
        span: 0.74,
        heading: yaw + Math.PI / 2,
        size: 0.21,
        cue: mode === 2 ? undefined : 'sodium',
      },
      () =>
        box(
          b,
          mode === 2 ? 'cold' : 'sodium',
          at(0, h - 0.095, sign * 1.7),
          0.36,
          0.066,
          0.71,
          yaw,
          'detail',
        ),
    )
  }
  b.effect('streetlight', at(0, h - 0.24, 1.68), { circuit: mode })
}

function pavilion(b, p) {
  const at = local(p, 0)
  // A thin folded canopy cantilevers from slanted legs.
  for (const sign of [-1, 1]) {
    const h = 5.11
    for (const z of [-2.85, 2.85]) {
      tube(b, 'paint', [at(2.3 * sign, -0.15, z), at(4.52 * sign, h, z)], 0.16, 12, 'solid')
    }
    const roof = [at(0, 4.55, -4.7), at(sign * 8.8, 5.77, -4.7), at(sign * 8.8, 5.77, 4.7), at(0, 4.55, 4.7)]
    b.quad('trim', ...roof)
    for (let i = 0; i < 3; i++) {
      const a = roof[i],
        c = roof[i + 1]
      b.quad('fluoro', a, c, lift(c, 0.1), lift(a, 0.1), 'detail')
    }
    for (const z of [-3.85, 0, 3.85])
      floodlight(b, at(sign * 3.4, 4.94, z), 0, { power: 27, w: 3.32, color: 0xdaf5ff })
    box(b, 'trim', at(1.78 * sign, -0.05, 0), 0.12, 3.12, 3.6)
    for (const x of [1.78, 0.82]) box(b, 'iron', at(x * sign, -0.05, 1.76), 0.085, 3.05, 0.1)
    box(b, 'pane', at(1.35 * sign, 0.96, 1.72), 0.85, 1.77, 0.06, 0, 'glass')
    box(b, 'iron', at(1.35 * sign, -0.05, 1.72), 0.88, 1.02, 0.16)
  }
  box(b, 'paint', at(0, 2.78, 0), 3.87, 0.4, 3.86)
  b.sign(at(0, 2.98, 1.943), Math.PI / 2, 1.37, 'PAY HERE', '', 'blue')
  box(b, 'iron', at(0, -0.1, -1.7), 3.6, 2.94, 0.12)
  floodlight(b, at(0, 2.62, 0), 0, { color: 0xe8ffff })
  threshold(b, at(0, 0, -1.46), Math.PI / 2)
  b.mark('Night booth', p)
  b.effect('transformer', at(0, 2.6, 0))
  b.lamp(at(0, 4.18, 2.4), 0xcfedff, 127, 18, { priority: 95 })
}

function shelter(b, p) {
  const at = local(p, 0)
  for (const x of [-2.78, 2.78]) {
    for (const z of [-1.17, 1.17]) box(b, 'trim', at(x, -0.16, z), 0.085, 3.12, 0.085)
    box(b, 'trim', at(x, 1.04, 0), 0.082, 0.066, 2.35)
    box(b, 'pane', at(x, 0.08, 0), 0.046, 2.7, 2.32, 0, 'glass')
  }
  box(b, 'pane', at(0, 0.04, 1.16), 5.55, 2.7, 0.06, 0, 'glass')
  box(b, 'trim', at(0, 2.78, 0), 6.22, 0.18, 2.89)
  floodlight(b, at(0.47, 2.635, 0.17), 0, { color: 0xc8dcff, power: 12 })
  model(b, 'street/bench', at(0.82, 0, 0.7), Math.PI, 2.17, 0.86, 0.59)
  column(b, 'iron', at(-2.36, -0.05, 0), 0.126, 1.1)
  model(b, 'props/payphone', at(-2.32, 0.85, 0), -Math.PI / 2, 0.48, 0.96, 0.52)
  b.control(at(-2, 1.31, 0), 'Call the booth')
  b.mark('Phone', at(-2.12, 1.34, 0))
  b.effect('ring', at(-2.31, 1.91, 0))
  b.lamp(at(-2.12, 1.93, 0), 0xffb239, 2.45, 3.1, { cue: 'phone', size: 0.057 })
}

function rampDeck(b, p, q, width, a) {
  const across = dir(a + Math.PI / 2)
  const path = sample(31, (t) => {
    const v = lerp(p, q, t)
    v[1] = mix(p[1], q[1], smooth((t - 0.049) / 0.902))
    return v
  })
  const edges = [-1, 1].map((s) => path.map((v) => add(v, across, s * width * 0.5)))
  strip(
    b,
    'asphalt',
    path.map((p, i) => [edges[0][i], edges[1][i]]),
    'floor',
  )
  for (const row of edges) {
    strip(
      b,
      'concrete',
      row.map((p) => [lift(p, -0.24), lift(p, 0.83)]),
    )
    tube(
      b,
      'hazard',
      row.map((p) => lift(p, 0.84)),
      0.047,
      7,
    )
  }
  for (let j = 0; j < 3; j++) {
    const v = path[6 + j * 9]
    const q = add(v, across, width * 0.5)
    b.lamp(lift(q, 1.39), 0xffa35c, 11, 7, { circuit: j % 2 })
    box(b, 'signal', lift(q, 0.84), 0.38, 0.14, 0.12, a, 'detail')
  }
}

// The low floodplain still has an open horizon. A stack of car decks grows
// out of its far bank. Ramps run along the short dimension, on opposing
// sides of a rain court. The payment canopy is visible from below.
function parking(b, r, edge, width, side) {
  const z = -edge + 26.41,
    w = width * 0.5 - 4.37,
    h = 4.21
  const base = 0.85
  const levels = b.data.level > 2 || r.chance(0.35) ? 3 : 2
  const endX = (levels % 2 ? -side : side) * (w - 14.37)
  const booth = [endX, base + levels * h, z - r.range(1.82, 8.64)]
  const court = r.range(-7.1, 7.1)
  const pit = [court - 13.45, court + 13.45, z - 6.83, z + 7.46]
  const design = Array.from({ length: levels }, (_, k) => {
    const s = k % 2 ? -side : side
    return { s, slots: [s * (w - 5.83), s * (w - 18.71)], dir: r.pick([-1, 1]) }
  })
  b.data.garage = { minZ: z - 21.22, maxZ: z + 21.22, halfWidth: w, roof: booth[1], court: pit }
  for (let k = 0; k <= levels; k++) {
    const y = base + k * h
    b.storey(k ? 'Parking P' + k : 'Street', y)
    const down = design[k - 1],
      up = design[k]
    if (down) {
      const holes = [pit, ...down.slots.map((x) => [x - 2.78, x + 2.78, z - 8.87, z + 8.87])]
      for (const [height, kind, mat] of [
        [y, 'floor', k === levels ? 'asphalt' : 'concrete'],
        [y - 0.24, 'solid', 'concrete'],
      ])
        slab(b, mat, height, -w, w, z - 21.22, z + 21.22, holes, kind)
      for (const x of down.slots) {
        const turn = x === down.slots[0] ? down.dir : -down.dir
        const bottom = [x, y - h, z - turn * 9.1],
          top = [x, y, z + turn * 9.1]
        rampDeck(b, bottom, top, 5.48, (turn * Math.PI) / 2)
        for (const j of [-1, 1]) box(b, 'concrete', [x + j * 2.79, y - 0.27, z], 0.26, 1.04, 18.12)
        box(b, 'concrete', [x, y - 0.27, z - turn * 8.88], 5.56, 1.04, 0.26)
        b.sign([x, y + 0.46, z - turn * 8.69], (turn * Math.PI) / 2, 1.43, 'P' + k, 'PAY AT BOOTH', 'blue')
        b.mark('Ramp P' + k, top)
      }
      for (const sign of [-1, 1]) {
        for (const x of [w * sign, court + 13.41 * sign])
          box(b, 'concrete', [x, y - 0.34, z], 0.28, 1.27, x === w * sign ? 42.34 : 14.38)
        for (const [length, x, d] of [
          [2 * w, 0, 21.16],
          [26.91, court, sign > 0 ? 7.46 : 6.83],
        ])
          box(b, 'concrete', [x, y - 0.34, z + sign * d], length, 1.27, 0.27)
      }
    }
    for (let m = -5; m <= 5; m++) {
      const x = (m * (w - 1.53)) / 5
      for (const sign of [-1, 1]) {
        const zz = z + sign * 10.93
        if (up) {
          box(b, 'concrete', [x, y, zz], 0.77, 4.1, 0.85)
          box(b, 'hazard', [x, y + 1.24, zz], 0.79, 0.39, 0.87, 0, 'detail')
          box(b, 'concrete', [x, y + 3.32, zz], 2.87, 0.66, 1.04)
          if (m % 3 === 0) {
            const z0 = zz + sign * 2.06
            const dx = up.s
            const v = [x, y + 3.04, z0]
            box(b, 'green', v, 0.12, 0.71, 3.02, 0, 'detail')
            b.sign(
              [x - dx * 0.073, y + 3.36, z0],
              dx < 0 ? 0 : Math.PI,
              2.52,
              'P' + (k + 1) + '    /    RAMP',
              'PAY ON ROOF',
              'safety',
            )
            for (const side of [-1, 1])
              tube(
                b,
                'iron',
                [
                  [x, y + 3.36, z0 + side],
                  [x, y + 4.11, z0 + side],
                ],
                0.021,
                5,
              )
            // Luminous paint inset under the wet concrete, toward the
            // next pair of vehicle ramps instead of a straight line up.
            const t = [x + dx * 1.94, y + 0.026, z0]
            for (const side of [-1, 1]) tube(b, 'stripe', [t, add(t, [-1.21 * dx, 0, 0.81 * side])], 0.068, 4)
            box(b, 'stripe', [x, y + 0.023, z0], 3.26, 0.012, 0.14, 0, 'detail')
          }
          if (sign > 0)
            b.sign([x, y + 1.92, zz + 0.45], Math.PI / 2, 0.71, 'P' + k + ' ' + (m + 6), 'SECTION', 'warning')
          floodlight(b, [x + 1.61, y + 3.76, zz + sign * 4.44], 0, {
            power: 25,
            w: 2.16,
            color: 0x95d7cc,
            circuit: (m + 6) % 3,
          })
          // Independent marker at the foot of alternating support rows.
          // It remains readable at the unpowered end of a parking level.
          if ((m + k + sign + 14) % 2 === 0) {
            const face = [x, y + 0.62, zz - sign * 0.442]
            box(b, 'black', face, 0.34, 0.12, 0.089, 0, 'detail')
            b.lamp(
              [x, y + 0.69, face[2] - sign * 0.21],
              0xff8435,
              3.3,
              6.8,
              { span: 0.24, down: 0.74, size: 0.062, cue: 'sodium' },
              () => box(b, 'signal', [x, y + 0.64, face[2] - sign * 0.059], 0.264, 0.063, 0.027, 0, 'detail'),
            )
          }
          if (r.chance(0.33)) b.effect('drips', [x - 0.72, y + 3.81, zz], { height: 3.81, width: 0.55 })
        } else if (m % 3 === 0) lampPost(b, [x, y, zz + sign * 6.86], 0.41, 6.82, sign > 0 ? 2 : 1)
      }
      if (!up) continue
      if (Math.abs(x) < w - 24) {
        for (const sign of [-1, 1])
          tube(
            b,
            'red',
            [
              [x, y + 3.52, z + sign * 20.76],
              [x, y + 3.52, z + sign * 8.35],
            ],
            0.121,
            8,
          )
      }
    }
    for (let x = -w + 1.8; x < w - 1.3; x += 2.91) {
      for (const s of [-1, 1]) {
        const zz = z + 17.96 * s
        box(b, 'stripe', [x, y + 0.015, zz], 0.094, 0.012, 5.61, 0, 'detail')
        if (x > w - 4.7 || r.chance(0.64)) continue
        model(b, 'props/sedan', [x + 1.46, y + 0.014, zz], s < 0 ? 0 : Math.PI, 2.14, 1.45, 4.79)
        if (r.chance(0.27))
          b.lamp([x + 1.46, y + 0.54, zz - s * 2.79], 0xf14428, 8, 6, { circuit: (k % 2) + 1 })
      }
    }
    if (k === levels) continue
    b.effect('transformer', [w - 1.31, y + 2.06, z])
  }
  pavilion(b, booth)
  const west = Math.sign(booth[0])
  const pole = [west * (w + 1.21), booth[1], booth[2] - 1.76]
  box(b, 'concrete', lift(pole, -0.84), 3.26, 0.84, 6.72, 0, 'detail')
  b.prop('props/store-pylon', pole, 0, 1.63)
  b.lamp(add(pole, [-west * 1.11, 6.71, 1.29]), 0xff6152, 31, 17)
  b.sign(add(pole, [0, 7.23, 0.52]), Math.PI / 2, 3.65, 'ALL NIGHT', 'PARKING', 'warning')
  // The hall beyond the retaining wall is shuttered and sunk below grade.
  // Its top and the rows of muted fixtures disappear into the rain.
  for (let j = -4; j <= 4; j++) {
    const x = j * width * 0.107,
      y = -4.87
    const q = [x, y, -edge - 14.67]
    box(b, 'concrete', q, width * 0.106, 11.24, 17.82, 0, 'detail')
    box(b, 'iron', [x, 1.66, -edge - 5.72], width * 0.102, 3.53, 0.23, 0, 'detail')
    box(b, 'hazard', [x, 5.71, -edge - 5.69], width * 0.108, 0.22, 0.31, 0, 'detail')
    for (let n = 0; n < 12; n++)
      box(b, 'trim', [x, 1.72 + n * 0.281, -edge - 5.59], width * 0.101, 0.056, 0.046, 0, 'detail')
    b.sign([x, 5.39, -edge - 5.48], Math.PI / 2, 1.63, 'DOCK ' + (j + 5), 'CLOSED', 'service')
    b.lamp([x, 5.61, -edge - 5.16], 0xff9957, 26, 11, { circuit: j % 2 ? 1 : 2 })
  }
  return booth
}
export function nightlot(b) {
  const r = b.random('topography')
  const width = r.pick([128, 142, 158]),
    depth = r.pick([174, 198, 212]),
    edge = depth / 2
  const x0 = r.range(-15, 14),
    x1 = r.range(-14, 14),
    variant = r.int(0, 2)
  const ridge = r.range(-7, 14),
    bend = r.range(-0.22, 0.22),
    f = r.range(0, 6),
    skew = r.pick([-1, 1])
  const ditch = (z) => skew * (13.2 + Math.sin(z * 0.082 + f) * 7)
  const service = -skew * (width / 2 - 17.27),
    stationZ = edge - 38.36
  const sculpt = (x, z) => {
    const banks =
      1.47 * smooth((Math.abs(x) - width / 2 + 8) / 8) + 1.61 * smooth((Math.abs(z) - edge + 7) / 7)
    let y = banks - 0.009 * z + 0.42 * Math.sin(x * 0.15 + z * 0.057 + f)
    y += hump((z - ridge + bend * x) / 8.72) * (variant === 1 ? 4.89 : 3.56)
    y -= 2.36 * hump((z - 28) / 13) * hump((x + 3) / 27)
    y -= 1.78 * hump((x - ditch(z)) / 3.26)
    if (variant === 2) y += 2.77 * hump((x + 18) / 9.7) * hump((z + 23) / 14)
    const phone = smooth((Math.hypot(x - x0, z - edge + 10) - 5) / 8)
    const gas = smooth((Math.hypot(x - service, z - stationZ) - 11) / 8)
    y = mix(-0.47, y, phone)
    y = mix(-0.11, y, gas)
    return mix(0.85, y, smooth((z + edge - 49) / 9.7))
  }
  Object.assign(b.data, {
    climate: {
      sky: 0x071024,
      mist: [-1.16, 0.006, 0.59],
      weather: [137, 0.46, 2.13, 0],
      sunDisk: 0.021,
      fog: 0x292f3a,
      horizon: 0x484042,
      density: 0.011,
      intensity: 0.49,
      ambient: 0xb3bed9,
      bounce: 0x6e6558,
      rain: 0.42,
      sun: 0x849dd8,
      sunPower: 0.85,
    },
    spacing: 0.731,
    surface: 'concrete',
    variant: ['Flood basin', 'Raised causeway', 'Twin crests'][variant],
    tide: { low: -1.91, rise: 0.83, wade: 0.68 },
    cycle: { initial: 0, period: 64, travel: 6, warning: 7, names: ['West circuit', 'East circuit'] },
  })
  const at = terrain(b, width, depth, 1.18, sculpt, 'asphalt')
  perimeter(b, at, width - 2, depth - 2, 'concrete', 0.83)
  const booth = parking(b, b.random('deck'), edge, width, skew)
  const start = at(x0, edge - 10)
  shelter(b, start)
  b.prop('props/filling-station', at(service, stationZ), 0, 1.68)
  model(b, 'props/fuel-island', at(service, stationZ), 0, 6.3, 2.1, 1.71)
  for (const s of [-1, 1]) {
    b.lamp(at(service + 4.27 * s, stationZ, 4.61), 0xc5f7f6, 97, 16)
    const signal = at(service + 7.43 * s, stationZ - 6.22)
    b.prop('props/traffic-lights', signal)
    column(b, null, lift(signal, -0.08), 0.115, 3.47, 12)
    b.prop('props/power-pylon', [s * (width / 2 + 7.62), -0.75, -edge + 56], 0, 1.13)
    // The entrance cart rolls out between the posts, so the round
    // bases must stand clear of its whole sweep, not just its stops.
    const post = at(x0 + s * 4.48, edge - 14.11)
    b.prop('props/road-sign', post, 0.27)
    column(b, null, lift(post, -0.07), 0.081, 2.44, 10)
    box(b, null, lift(post, 1.82), 0.81, 0.82, 0.115, 0.27)
  }
  b.mark('Filling station', at(service, stationZ))
  b.effect('transformer', at(service, stationZ, 3.17))
  b.start(at(x0 - 1.48, edge - 9.55), at(service * 0.21, edge - 35))
  b.data.probes.push({ type: 'crest', p: at(x1, 3), target: lift(booth, 1.6) })
  for (let j = -edge + 60; j < edge - 15; j += r.range(12.71, 16.51)) {
    const offset = r.range(-2.2, 2.2)
    for (let x = -width / 2 + 6; x < width / 2 - 6; x += 2.83) {
      const z = j + x * bend * 0.56 + offset
      if (Math.abs(x - ditch(z)) < 2.45 || Math.abs(x) < 4 || Math.hypot(x - service, z - stationZ) < 12)
        continue
      if (r.chance(0.89)) paint(b, at, [x, z - 2.66], [x + 0.5, z + 2.66], 0.091)
      if (r.chance(0.21)) box(b, 'concrete', at(x + 1.25, z + 1.9, -0.11), 1.22, 0.219, 0.2, -0.11, 'riser')
      if (r.chance(0.14) && Math.abs(at(x + 1.27, z - 2.14)[1] - at(x + 1.27, z + 2.14)[1]) < 0.38) {
        const yaw = r.chance(0.5) ? 0.13 : 3.22
        const p = at(x + 1.37, z, -0.072)
        model(b, 'props/sedan', p, yaw, 2.11, 1.44, 4.67)
        // Fit the visual chassis to the same triangulated road under the
        // axles. Keep the collision footprint in plan and the lamps upright.
        const wheel = (u, v) =>
          at(p[0] + u * Math.cos(yaw) - v * Math.sin(yaw), p[2] + u * Math.sin(yaw) + v * Math.cos(yaw))[1]
        const l = wheel(-0.83, 0),
          h = wheel(0.83, 0),
          a = wheel(0, 1.54),
          c = wheel(0, -1.54)
        b.data.props.at(-1).tilt = [Math.atan((h - l) / 1.66), Math.atan((c - a) / 3.08)]
        if (r.chance(0.44)) b.lamp(at(x + 1.87, z + 2.72, 0.51), 0xff4016, 12, 6, { circuit: 2 })
      }
    }
    const x = r.pick([-1, 1]) * width * 0.213
    model(b, 'props/cart-corral', at(x, j, -0.21), -0.06, 2.13, 1.39, 8.22)
    for (let k = 0; k < 5; k++) b.prop('street/cart', at(x, j + k * 0.55), r.range(-0.1, 0.11), 0.86)
  }
  for (let i = 0; i < 6; i++) {
    const z = mix(-edge + 54, edge - 16, i / 5)
    for (const s of [-1, 1]) {
      const x = s * (width * 0.31 + r.range(-4.3, 4.6))
      if (Math.hypot(x - service, z - stationZ) > 10)
        lampPost(b, at(x, z), r.range(-0.23, 0.23), r.range(6.1, 9.7), 1 + ((Number(s > 0) + i) % 2))
    }
    lampPost(b, at(ditch(z) + 3.61, z), Math.PI * 0.5, r.range(6.3, 7.1), 0)
  }
  for (const sign of [-1, 1]) {
    const s = skew * sign
    model(b, 'props/bus-shelter', at(s * (width * 0.42), edge - 20.46), (s * Math.PI) / 2, 4.85, 2.41, 2.06)
    for (let i = 0; i < 4; i++)
      model(
        b,
        'street/dumpster',
        at(s * (width * 0.44), -edge + 53 + i * 2.69),
        s * Math.PI * 0.5,
        1.62,
        1.38,
        0.99,
      )
  }
  // A rising sheet intersects the actual terrain. Its footprint spreads
  // nonlinearly along the runnel, leaving the ridge dry.
  b.motion({ delta: [0, b.data.tide.rise, 0], water: true }, () => {
    const y = b.data.tide.low
    b.quad(
      'water',
      [-width * 0.47, y, -edge * 0.87],
      [width * 0.47, y, -edge * 0.87],
      [width * 0.47, y, edge * 0.87],
      [-width * 0.47, y, edge * 0.87],
      'detail',
    )
  })
  const cart = at(x0 + 3.5, edge - 13.5)
  const end = at(x0 + 1.2, edge - 17)
  b.motion({ delta: add(end, cart, -1), spin: -0.54, pivot: cart }, () => {
    model(b, 'street/cart', cart, -0.32, 1.11, 0.97, 0.62)
  })
  for (let i = 0; i < 62; i++) {
    const z = r.pick([-1, 1]) * r.range(edge + 19, edge + 64)
    const x = r.range(-160, 160)
    const h = r.range(2, 8)
    box(b, 'black', [x, -2, z], r.range(7, 23), h, 9, 0, 'detail')
    if (r.chance(0.21)) column(b, 'signal', [x, h - 2, z], 0.12, 0.26, 5, 'detail')
  }

  // The parking deck looks over the east and west parapets. Thread
  // warm warehouse windows and red obstacle lights through the rain.
  // The apron remains empty. These silhouettes sit beyond its boundary.
  const district = b.random('industrial-horizon')
  for (const s of [-1, 1]) {
    for (let i = 0; i < 13; i++) {
      const z = (i - 6) * 19 + district.range(-4, 4)
      const x = s * (width * 0.5 + district.range(35, 84))
      const front = x - s * 5.02
      const roof = district.range(3.9, 12.7)
      const span = district.range(10.6, 25)
      box(b, 'black', [x, -9, z], 10, roof + 9, span, 0, 'detail')
      for (let row = 0; row < 2; row++) {
        const tone = district.pick([0xa45d26, 0x6d7877, 0x6b5231, 0x285173])
        for (let j = -0.42 * span; j < 0.42 * span; j += 1.67) {
          if (district.chance(row ? 0.35 : 0.69)) continue
          b.tint(tone, () =>
            box(b, 'bulb', [front, roof - 1.69 - 2.88 * row, z + j], 0.055, 0.63, 1.14, 0, 'detail'),
          )
        }
      }
      if (district.chance(0.34)) {
        const h = district.range(4, 10)
        column(b, 'black', [x, roof, z], 0.76, h, 11, 'detail', 0.46)
        column(b, 'signal', [x, roof + h, z], 0.138, 0.31, 6, 'detail')
      }
    }
  }
}
