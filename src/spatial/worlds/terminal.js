import {
  angle,
  dir,
  dist,
  lerp,
  local,
  smooth,
  add,
  box,
  column,
  lift,
  mix,
  polar,
  railing,
  sample,
  skin,
  strip,
  TAU,
  tube,
} from '../shape.js'
import { floodlight, model, switchbox, threshold } from '../kit.js'

function carousel(b, p, r, i, reverse) {
  const ring = (d, y) => sample(54, (t) => polar(p, t * TAU, r + d, y))
  const inside = ring(-1.13, 0.44),
    outside = ring(0.18, 0.76)
  strip(
    b,
    'black',
    inside.map((v, j) => [v, outside[j]]),
    'solid',
  )
  strip(
    b,
    'iron',
    outside.map((v) => [lift(v, -0.8), v]),
  )
  tube(b, 'trim', outside, 0.074, 7)
  for (let j = 0; j < outside.length - 1; j++) tube(b, 'trim', [inside[j], outside[j]], 0.017, 4)
  column(b, 'marble', p, r - 1.06, 0.55, 36)
  // Keep the moving cases just inside the physical lip of the conveyor.
  b.motion({ spin: Math.PI * 1.52, reverse, pivot: p }, () => {
    for (let j = 0; j < 7; j++) {
      const a = (TAU * j) / 7 + i
      const q = polar(p, a, r - 0.39, 0.71)
      box(b, j === 0 ? 'red' : j % 3 ? 'leather' : 'lapis', q, 0.58, 0.28, 0.81, a, 'detail')
      box(b, 'trim', lift(q, 0.283), 0.12, 0.036, 0.26, a, 'detail')
      if (j === 0) b.data.probes.push({ type: 'suitcase', group: b.group, p: q })
    }
  })
  column(b, 'trim', lift(p, 0.54), 0.083, 4.45)
  box(b, 'lapis', lift(p, 3.53), 0.13, 0.89, 3.21)
  b.sign(add(p, [0.069, 3.98, 0]), 0, 2.93, 'BAGGAGE  0' + (i + 1), 'ARRIVALS   /   NO CLAIMS', 'blue')
  for (let j = 0; j < 3; j++)
    box(b, 'fluoro', add(p, [-0.08, 3.73 + j * 0.157, 0.17]), 0.02, 0.033, 1.9 - 0.22 * j, 0, 'detail')
}

function ramp(b, point, y, end, direction) {
  const run = 14.41
  const rows = sample(34, (t) => {
    const z = end + direction * (run * t)
    const f = Math.min(1, Math.max(0, (t - 0.118) / 0.782))
    return [-7.75, -4.22].map((x) => point(x, y * (1 - f), z))
  })
  // The glass break begins before the moving belt. Extend the level
  // landing back over the concourse lip so a diagonal step never samples
  // open air between the curved deck and the first row of the ramp.
  const apron = sample(4, (t) =>
    [-7.78, -4.22].map((x) => point(x, y + 0.006 * (1 - t), end - direction * 1.26 * (1 - t))),
  )
  strip(b, 'iron', apron, 'floor')
  strip(
    b,
    'trim',
    apron.map((pair) => pair.map((p) => lift(p, -0.244))),
  )
  strip(b, 'iron', rows, 'floor')
  strip(
    b,
    'trim',
    rows.map((pair) => pair.map((p) => lift(p, -0.244))),
  )
  for (let i = 0; i < 2; i++) {
    const edge = rows.map((v) => v[i])
    const start = i === 0 ? 5 : 0
    strip(
      b,
      'pane',
      edge.slice(start, -3).map((p) => [p, lift(p, 0.94)]),
      'glass',
    )
    tube(
      b,
      'black',
      edge.slice(start, -3).map((p) => lift(p, 0.98)),
      0.054,
      9,
    )
    strip(
      b,
      'trim',
      edge.map((p) => [lift(p, -0.24), p]),
      'detail',
    )
  }
  for (let j = 1; j < rows.length; j += 2) tube(b, 'hazard', rows[j], 0.016, 4)
  b.mark('Moving walkway', rows[17][0])
  b.data.belts.push(rows.slice(2, -2).map(([a, c]) => [(a[0] + c[0]) * 0.5, a[1], a[2]]))
}

// Glass boarding arms span real space over the apron. A passenger can see
// another branch through the glazing far before it rejoins their own.
// A flight change redirects traffic to a different pier. The lower spoke
// always stays open. A traveller on the wrong side can walk back to the
// rotunda, wait for the next announcement or operate the boarding panel.
function boardingGate(b, path, a, w, gate) {
  const { number, early } = gate
  const m = Math.max(4, Math.round(path.length * 0.24)),
    p = path[m]
  const at = local(p, a)
  for (const side of [-1, 1]) {
    box(b, 'iron', at(0, -0.14, side * (w * 0.5 - 0.081)), 0.29, 3.71, 0.196, a)
    switchbox(
      b,
      at(0.19 * side, 1.32, side * (w * 0.5 - 0.151)),
      side > 0 ? a : a + Math.PI,
      'Reroute transfers',
    )
  }
  b.motion({ delta: [0, 3.13, 0], reverse: early }, () => {
    box(b, 'trim', at(0, -0.14, 0), 0.24, 3.21, w - 0.19, a)
    for (let k = 0; k < 17; k++)
      box(b, k === 2 ? 'hazard' : 'iron', at(0, k * 0.181, 0), 0.252, 0.153, w - 0.216, a, 'detail')
    b.sign(at(-0.136, 1.73, 0), a + Math.PI, 2.57, 'GATE CLOSED', 'ALTERNATE TRANSFER', 'warning')
  })
  box(b, 'lapis', at(0, 2.89, 0), 0.73, 0.66, w + 0.09, a)
  b.sign(at(-0.38, 3.2, 0), a + Math.PI, 2.06, 'GATE ' + number, early ? 'DEPARTURES' : 'ARRIVALS', 'blue')
  // Two runway bars light the boarding threshold only on its assigned circuit.
  for (const t of [-1, 1])
    b.lamp(
      at(1.73 * t, 2.62, 0),
      0x46ffcb,
      23,
      6,
      { circuit: early ? 1 : 2, down: 0.64, cue: 'approach', span: w * 0.6, heading: a + Math.PI / 2 },
      () => box(b, 'fluoro', at(0.385 * t, 2.96, 0), 0.024, 0.055, w * 0.92, a, 'detail'),
    )
  b.mark('Boarding gate ' + number, path[m - 2])
  b.data.gatePairs.push({ number, p, early })
  b.effect('pa', at(0, 2.84, 0))
}

function waits(b, p, radius, row, gates) {
  const rng = b.random('passengers ' + p)
  const n = row === 1 ? 9 : 17,
    d = radius - 2.35
  for (let i = 0; i < n; i++) {
    const a = (i * TAU) / n
    const gap = gates.some(([from]) => Math.cos(a - angle(p, from)) > (row === 1 ? 0.87 : 0.913))
    if (gap) continue
    const at = local(polar(p, a, d), a + Math.PI)
    if ((i + row) % 4 === 0) {
      model(b, 'props/checkout', at(0.43, 0, 0), a - Math.PI * 0.5, 2.72, 1.4, 0.92)
      b.prop('props/split-flap-board', at(0.26, 2.33, 0), a - Math.PI * 0.5, 1.14)
      b.lamp(at(1.71, 2.86, 0), 0xffc577, 17, 6)
    } else {
      model(b, 'props/5-seat-beam', at(0, 0, 0), a - Math.PI * 0.5, 3.43, 1.02, 0.81)
      if (row !== 1) model(b, 'terminal/beam_seat', at(1.14, 0, 0), a - Math.PI * 0.5, 3.47, 1.01, 0.73)
      const u = row === 1 ? 0.86 : 2.07
      for (let j = 0; j < 3; j++) {
        if (rng.chance(0.45)) continue
        const v = at(u, 0, -1.02 + j * 1.09),
          y = rng.range(0.43, 0.84)
        box(b, rng.pick(['lapis', 'red', 'leather', 'green']), v, 0.38, y, 0.54, a)
        for (const z of [-0.14, 0.14])
          box(b, 'trim', at(u, y, z - 1.02 + j * 1.09), 0.024, 0.24, 0.023, a, 'detail')
        box(b, 'black', lift(v, y + 0.21), 0.044, 0.073, 0.321, a, 'detail')
      }
      if (i % 2 === 1) b.prop('props/led-panel', at(0, 3.31, 0), a - Math.PI * 0.5, 0.94)
    }
  }
  if (row !== 1)
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8
      const q = polar(p, a, 3.84, 3.19)
      tube(b, 'iron', [q, lift(q, 3.33)], 0.026)
      b.sign(
        q,
        a,
        2.38,
        row === 2 ? 'UPPER LOUNGE' : 'CONNECTIONS',
        row === 2 ? 'BOARDING' : 'GATES 11 – 14',
        'blue',
      )
    }
}

function arm(b, p, q, w, r, service = false, gate = null) {
  const a = angle(p, q),
    length = dist(p, q),
    n = Math.ceil(length / 1.41)
  const side = dir(a + Math.PI * 0.5),
    bow = r.range(-1.41, 1.41)
  const path = sample(n, (t) => {
    const v = lerp(p, q, t)
    v[1] = mix(p[1], q[1], smooth((t - 0.083) / 0.834))
    return add(v, side, bow * Math.sin(t * Math.PI) ** 2)
  })
  if (gate) boardingGate(b, path, a, w, gate)
  const outside = (s) => path.map((v) => add(v, side, s * w * 0.5))
  const edges = [outside(-1), outside(1)]
  strip(
    b,
    service ? 'iron' : 'marble',
    path.map((_, i) => [edges[0][i], edges[1][i]]),
    'floor',
  )
  strip(
    b,
    'paint',
    path.map((_, i) => [lift(edges[0][i], 3.66), lift(edges[1][i], 3.66)]),
  )
  for (const [index, list] of edges.entries()) {
    const near = list.map((v) => add(v, side, index ? -0.27 : 0.27))
    strip(
      b,
      'pane',
      list.map((v) => [v, lift(v, 3.66)]),
      'glass',
    )
    strip(
      b,
      service ? 'lapis' : 'trim',
      list.map((v) => [lift(v, -0.29), lift(v, 0.76)]),
    )
    strip(
      b,
      'stripe',
      near.map((v) => [lift(v, 0.012), lift(add(v, side, 0.103), 0.012)]),
      'detail',
    )
    tube(
      b,
      'trim',
      near.map((v) => lift(v, 0.97)),
      0.038,
    )
    for (let j = 0; j <= n; j += 2) box(b, 'paint', list[j], 0.09, 3.69, 0.073, a, 'detail')
  }
  for (let j = 2; j < n - 2; j += 5) {
    const v = path[j]
    floodlight(b, lift(v, 3.51), a + Math.PI / 2, { w: w * 0.63, power: 15, color: 0xf7f0d7 })
    if (j > 3 && j < n - 5) {
      // The high skyway spans across the lower piers. Its trusses hang
      // from the roof gantry, avoiding columns through those piers.
      if (gate || p[1] > 9) {
        for (const edge of edges) tube(b, 'trim', [lift(edge[j], -0.36), lift(edge[j], 4.16)], 0.083, 7)
        tube(b, 'iron', [lift(edges[0][j], 4.07), lift(edges[1][j], 4.07)], 0.133, 7)
      } else column(b, 'concrete', lift(v, -23), 0.57, 22.76, 10, 'detail', 0.89)
      box(b, 'iron', lift(v, -0.84), 0.78, 0.52, w, a, 'detail')
    }
  }
}

function terminalHub(b, p, radius, row, gates) {
  const n = 90,
    tall = row === 0 ? 8.57 : 6.47
  column(b, 'marble', lift(p, -0.235), radius, 0.235, n, 'floor')
  const rim = sample(n, (t) => polar(p, t * TAU, radius))
  for (let i = 1; i <= n; i++) {
    const a = ((i - 0.5) * TAU) / n
    const opening = gates.some(([from, to]) => {
      const u = angle(p, from),
        v = angle(p, to)
      const diff = Math.atan2(Math.sin(a - u), Math.cos(a - u))
      return Math.abs(diff) < 0.204 || Math.abs(Math.atan2(Math.sin(a - v), Math.cos(a - v))) < 0.19
    })
    if (!opening) {
      const u = rim[i - 1],
        v = rim[i]
      b.quad('pane', u, v, lift(v, tall), lift(u, tall), 'glass')
      if (i % 2 === 1) column(b, 'paint', v, 0.081, tall, 6)
      tube(b, 'trim', [lift(u, 0.96), lift(v, 0.96)], 0.061)
    }
  }
  for (let j = 0; j < 14; j++) {
    const v = polar(p, (j * TAU) / 14, 0.83, tall + 0.53)
    tube(b, 'trim', [v, polar(p, (j * TAU) / 14, radius, tall - 0.1)], 0.113, 9)
  }
  column(b, 'skyhole', lift(p, tall + 0.48), radius + 0.41, 0.17, 42, 'detail')
  b.prop('props/fids-bank', lift(p, 3.34), 0, 1.23)
  column(b, 'concrete', p, 2.18, tall + 0.56, 24)
  for (let j = 0; j < 6; j++) {
    const a = (TAU * j) / 6
    const q = polar(p, a, 5.39)
    if (j % 2) model(b, 'props/duty-free', q, a - Math.PI / 2, 3.37, 2.27, 1.07)
    else model(b, 'props/5-seat-beam', q, a - Math.PI / 2, 3.14, 0.94, 0.66)
    b.lamp(polar(p, a, 6.57, 4.15), 0xf8f8dd, 21, 10)
  }
  waits(b, p, radius, row, gates)
  b.mark(row === 0 ? 'Rail shuttle' : 'International transfers', polar(p, 0, 3.22))
  b.effect('pa', lift(p, 4.12))
}

function airside(b, r, point, cuts, y) {
  const base = [r.range(79.4, 92.11), -6.73, (cuts[0] + cuts[1]) / 2]
  const high = lift(base, 18.31)
  const lower = [],
    upper = [],
    entries = []
  for (const [i, z] of cuts.entries()) {
    const p = point(16.95, 0, z),
      q = add(base, [-13.89, 0, i === 0 ? -8.83 : 8.83])
    arm(b, p, q, 4.41, r, true)
    lower.push([q, q])
    entries.push(point(17.52, 2.84, z))
  }
  const express = r.int(0, 1)
  const bearings = [-1.37, -0.44, 0.39, 1.33]
  b.data.gatePairs = []
  const gates = [express + 11, express + 13]
  function boardAt(p, heading, width, number = null) {
    const standby = { name: number ? 'GATE ' + number : 'TRANSFER', sub: 'REASSIGNING', style: 'warning' }
    const messages = gates.map((active, i) => {
      const open = !number || active === number
      return {
        name: 'GATE  ' + (number ?? active),
        style: open ? 'safety' : 'blue',
        sub: open ? (i ? 'ARRIVALS' : 'DEPARTURES') + '   /   OPEN' : 'TRANSFER   /   USE GATE ' + active,
      }
    })
    b.effect('sign', p, { heading, width, messages: [...messages, standby] })
  }
  for (const p of entries) boardAt(p, Math.PI, 2.84)
  b.data.cycle.names = ['Gate ' + (express + 11) + ' · Departures', 'Gate ' + (express + 13) + ' · Arrivals']
  const pads = []
  for (const [i, axis] of bearings.entries()) {
    const a = axis + r.range(-0.12, 0.12)
    const length = r.range(68, 84)
    const terminal = polar(base, a, length, r.range(8.11, 10.86))
    const approach = local(terminal, a)
    const q = approach(-9.76, 0, -3.67)
    const first = polar(base, a - 0.24, 16.54)
    lower.push([first, first])
    arm(b, first, q, 4.1, r)
    const through = i % 2 === express
    const gateName = 'GATE ' + (i + 11)
    const board = local(first, a)
    box(b, 'lapis', board(0.44, 2.64, 0), 0.16, 0.84, 3.38, a, 'detail')
    if (through) boardAt(board(0.33, 3.06, 0), a + Math.PI, 2.81, i + 11)
    else b.sign(board(0.33, 3.06, 0), a + Math.PI, 2.81, gateName, 'DELAYED', 'blue')
    if (through) b.lamp(board(-0.81, 2.43, 0), 0x57f7af, 23, 7, { circuit: i < 2 ? 1 : 2 })
    if (through) {
      const end = polar(high, a + 0.19, 16.72)
      arm(b, approach(-9.76, 0, 3.67), end, 3.93, r, false, { number: i + 11, early: i < 2 })
      upper.push([end, end])
    }
    terminalHub(b, terminal, 11.51, 1, [
      [q, q],
      ...(through ? [[approach(-9.76, 0, 3.67), approach(-9.76, 0, 3.67)]] : []),
    ])
    model(b, 'props/full-gate-podium', approach(8.48, 0, -0.37), a + Math.PI * 0.5, 2.71, 2.56, 0.93)
    b.sign(
      approach(8.11, 3.15, 0),
      a + Math.PI,
      2.74,
      'GATE  ' + (i + 11),
      through ? 'TRANSFER    /    SKYWALK' : 'DELAYED',
      'blue',
    )
    b.prop('props/regional-jet', approach(24.96, base[1] - terminal[1] - 5.91, -7.23), a - 0.63, 1.33)
    b.mark('Concourse ' + (i + 11), terminal)
    pads.push(terminal[1])
  }
  terminalHub(b, base, 18.83, 0, lower)
  const bearing = r.pick([-1, 1])
  const last = Math.PI + bearing * r.range(0.67, 0.92)
  const elbow = polar(high, last, 37.16)
  const flight = last + bearing * r.range(0.77, 0.98)
  const arrival = polar(elbow, flight, 34.82)
  const boarding = polar(high, last, 16.93)
  upper.push([boarding, boarding])
  terminalHub(b, high, 18.84, 2, upper)
  arm(b, boarding, elbow, 3.72, r, true)
  arm(b, elbow, arrival, 3.27, r, true)
  column(b, 'iron', lift(elbow, -0.145), 3.22, 0.145, 14, 'floor')
  b.sign(lift(boarding, 2.62), last + Math.PI, 1.52, 'FINAL CALL', 'DEPART NOW', 'blue')
  box(b, 'paint', arrival, 0.21, 3.72, 3.53, flight)
  const podium = polar(arrival, flight, 18.12)
  column(b, 'concrete', lift(podium, -26), 16.82, 19.94, 40, 'detail')
  b.prop('props/regional-jet', lift(podium, -6.021), flight + Math.PI * 0.5, 1.38)
  threshold(b, polar(arrival, flight + Math.PI, 0.34), flight + Math.PI, 'lapis')
  b.storey('Transfer tunnel', base[1])
  b.storey('Reclaim', 0)
  b.storey('Gate lounges', pads.reduce((x, y) => x + y, 0) / pads.length)
  b.storey('Departures', y)
  b.storey('Skywalk', high[1])
  box(b, 'asphalt', lift(base, -6.06), 370, 0.15, 375, 0, 'detail')
  for (let i = -3; i <= 3; i++)
    for (let j = -7; j <= 7; j++)
      box(b, i % 2 ? 'stripe' : 'hazard', add(base, [15 * i, -5.899, 13 * j]), 0.27, 0.01, 8.31, 0, 'detail')
}

export function terminal(b) {
  const r = b.random('airside')
  const d = r.pick([45, 52, 59]),
    y = r.range(4.02, 4.85),
    f = r.range(0, TAU),
    bays = r.int(3, 5)
  const center = (z) => 8.3 * Math.sin(z * 0.052 + f)
  const point = (x, h, z) => [x + center(z), h, z]
  const roof = (x, z) => 11.68 - 4.71 * (x / 18) ** 2 + 0.72 * Math.sin(z * 0.31 + f)
  const stations = sample(2 * d, (t) => mix(-d, d, t))
  Object.assign(b.data, {
    variant: bays + ' reclaim belts',
    surface: 'tile',
    spacing: 0.51,
    belts: [],
    cycle: { period: 45, travel: 9.2, warning: 6, initial: 0, names: ['Departures', 'Arrivals'] },
    climate: {
      sky: 0x889fb9,
      weather: [180, 0.27, 0.46, 0],
      sunDisk: 0.007,
      horizon: 0xffd796,
      fog: 0xa38b86,
      density: 0.015,
      ambient: 0xd5e5fa,
      bounce: 0xcab8a5,
      intensity: 0.57,
      sun: 0xffc68e,
      sunPower: 6.95,
      direction: [0.82, 0.33, -0.42],
    },
  })
  const girder = (z) =>
    sample(24, (t) => {
      const x = mix(-19, 19, t)
      return point(x, roof(x, z), z)
    })
  const rows = stations.map(girder)
  skin(b, (_, j) => (j === 11 || j === 12 ? 'skyhole' : 'plaster'), rows)
  strip(
    b,
    'marble',
    stations.map((z) => [point(-18.2, 0, z), point(18.2, 0, z)]),
    'floor',
  )
  strip(
    b,
    'tiles',
    stations.map((z) => [point(-18.2, y, z), point(-7.55, y, z)]),
    'floor',
  )
  strip(
    b,
    'trim',
    stations.map((z) => [point(-18.2, y - 0.39, z), point(-7.55, y - 0.39, z)]),
  )
  strip(
    b,
    'trim',
    stations.map((z) => [point(-7.55, y - 0.39, z), point(-7.55, y, z)]),
    'detail',
  )
  const cuts = [-d + 12, -d + 35]
  for (const s of [-1, 1]) {
    const x = 18 * s
    const wind = stations.map((z) => [point(x, 0, z), point(x + s * 0.93, roof(x, z), z)])
    for (let j = 1; j < wind.length; j++) {
      if (s === 1 && cuts.some((z) => Math.abs(stations[j] - 0.5 - z) < 3.52)) continue
      const pane = wind.slice(j - 1, j + 1)
      strip(b, 'pane', pane, 'glass')
      strip(
        b,
        'trim',
        pane.map(([a]) => [a, lift(a, 0.33)]),
      )
    }
    box(b, 'concrete', point(0, 0, d * s), 38, 13, 0.21)
    for (let z = -d; z <= d; z += 2.81) {
      // Follow the breaks in the curtain wall through both transfer gates.
      const base = s === 1 && cuts.some((t) => Math.abs(z - t) < 4.27) ? 3.83 : 0
      tube(b, 'trim', [point(x, base, z), point(x + s * 0.95, roof(x, z), z)], 0.061, 7)
    }
  }
  for (let z = -d + 2; z < d; z += 7.35) {
    const arch = girder(z)
    tube(
      b,
      'paint',
      arch.map(([x, h, s]) => [x, Math.max(y + 2.45, h - 0.27), s]),
      0.246,
      8,
    )
    for (const x of [-17, 16]) {
      const foot = point(x, 0, z)
      column(b, 'concrete', foot, 0.245, 5.33, 14)
      const base = x < 0 ? y + 2.29 : 4.35
      if (x < 0) column(b, 'concrete', lift(foot, 5.33), 0.245, base - 5.33, 14, 'detail')
      for (const sign of [-1, 1])
        tube(
          b,
          'paint',
          [lift(foot, base), point(x * 0.9, Math.max(roof(x, z), base + 0.32), z + sign * 2.7)],
          0.155,
          9,
        )
    }
    floodlight(b, point(-11.55, y + 2.6, z), Math.PI / 2, { w: 3.35, power: 13 })
    b.lamp(point(0.4, 8.13, z), 0xffebcf, 89, 17, { down: 0.8, span: 3.19, size: 0.36 })
  }
  for (const s of [-1, 1]) ramp(b, point, y, s * (d - 12), -s)
  for (const [z0, z1] of [
    [-d, -d + 10.8],
    [-d + 13.55, d - 13.55],
    [d - 10.8, d],
  ]) {
    const path = sample(Math.ceil(z1 - z0), (t) => point(-7.62, y, mix(z0, z1, t)))
    strip(
      b,
      'pane',
      path.map((p) => [p, lift(p, 1.06)]),
      'glass',
    )
    tube(
      b,
      'trim',
      path.map((p) => lift(p, 1.06)),
      0.047,
    )
  }
  for (let i = 0; i < bays; i++) {
    const z = mix(-d + 14, d - 14, i / (bays - 1))
    const radius = r.range(4.01, 5.6)
    carousel(b, point(4.81, 0, z), radius, i, i % 2 === 0)
    model(b, 'terminal/fids', point(-15.92, y, z), -Math.PI / 2, 2.39, 2.11, 0.32)
    for (const dz of [-3.65, 0, 3.65])
      model(b, 'terminal/beam_seat', point(-13.7, y, z + dz), 0.11, 3.28, 0.94, 0.68)
    const gate = point(14.21, 0, z)
    model(b, 'terminal/gate_podium', gate, -Math.PI / 2, 1.61, 1.23, 0.78)
    b.prop('props/gate-sign', lift(gate, 3.18), Math.PI / 2, 1.61)
    if (i === bays - 1) switchbox(b, add(gate, [-0.56, 0.98, 0]), Math.PI, 'Reverse the belts')
    b.mark('Gate ' + (i + 1), gate)
  }
  // Stanchions route queues in front of the departure corridor. At the
  // announcement a divider slides between the two openings.
  const z = -d + 5.6
  for (const side of [-1, 1]) {
    const line = sample(7, (t) => point(7.1 + side * 2.39, 0, z + 6 * t))
    railing(b, 'lapis', line, 0.86, 0.025)
  }
  const divider = point(6.02, 0, z + 3.12)
  b.motion({ delta: [2.34, 0, 0] }, () => box(b, 'glass', divider, 2.29, 1.7, 0.09))
  airside(b, b.random('concourses'), point, cuts, y)
  for (let i = 0; i < 6; i++) {
    const z = d - 7.6 - i * 6.8
    model(b, 'props/belt-and-scanner', point(-3.01, 0, z), Math.PI / 2, 1.5, 2.13, 3.87)
    b.prop('props/walk-through-arch', point(-8, 0, z), Math.PI / 2)
    b.prop('props/queue-stanchion', point(-11, 0, z), 0)
    if (i % 2 === 0) b.prop('props/led-panel', point(-3.99, 3.49, z), Math.PI / 2)
  }
  b.start(point(-9.41, y, d - 6.9), point(2, 0, d - 26.2))
  b.data.spawn.pitch = -0.115
  b.effect('pa', point(-8.41, y + 1.1, 0))
  b.sign(point(-8.64, y + 2.79, d - 11.46), Math.PI / 2, 2.61, 'ARRIVALS', 'BAGGAGE CLAIM     ↘', 'blue')
  b.prop('props/regional-jet', point(-44, -4.8, 12), -1.17)
  b.prop('props/control-tower', point(57, -1.61, -22), 0.36)
  b.prop('props/fids-bank', point(-10.25, y + 2.6, d - 16.8), 0, 0.74)
}
