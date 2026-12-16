import {
  add,
  angle,
  box,
  column,
  dir,
  lerp,
  lift,
  local,
  polar,
  railing,
  sample,
  side,
  smooth,
  strip,
  TAU,
  tube,
  wall,
} from '../shape.js'
import { fabric } from '../fabric.js'
import { stairs } from '../stairs.js'
import { model, switchbox, threshold } from '../kit.js'

const base = [0, 0, 0]

function monolith(b, center, r, stories, random, near) {
  const k = random.int(6, 10),
    start = random.range(0, TAU)
  const top = stories * 3.86,
    drop = 75
  const foot = lift(center, -drop)
  column(b, 'concrete', foot, r, top + drop, k, near ? 'solid' : 'detail', r, start)
  for (let i = 0; i < k; i++) {
    const a = start + (TAU * (i + 0.5)) / k
    const q = polar(foot, a, r * Math.cos(Math.PI / k))
    const w = r * 2 * Math.sin(Math.PI / k)
    b.tint(i % 3 ? 0xabaca9 : 0x8b8f90, () => box(b, 'concrete', q, 0.13, top + drop, w * 0.21, a, 'detail'))
    for (const s of [-1, 1]) {
      const rib = add(q, side(dir(a)), s * w * 0.37)
      box(b, 'concrete', rib, 0.43, top + drop, 0.24, a, 'detail')
    }
    if (near)
      for (let y = -32; y < top; y += 3.86) {
        const lit = random.chance(0.073)
        box(
          b,
          lit ? 'signal' : 'black',
          polar(center, a, r * Math.cos(Math.PI / k) + 0.081, y),
          0.029,
          random.range(0.62, 1.19),
          w * 0.198,
          a,
          'detail',
        )
      }
  }
}

// Some towers contain service floors that can be crossed. Leave two clear
// axes between the four piers. The towers with no through passage retain
// their curved outside ledge, so the silhouette also tells you how to travel.
function arcade(b, entry, stories, heights, kind) {
  const { p, r: radius } = entry
  const bearing = angle(base, p)
  const pier = radius * 0.47
  const under = lift(p, -74)
  column(b, 'concrete', under, pier, 73.94, 12)
  const pitch = heights[1],
    roof = heights.at(-1) + 3.79
  for (const [level, y] of heights.entries()) {
    const at = local(lift(p, y), bearing)
    const ceiling = kind === 1 ? 2.68 : 3.29
    const slab = level === heights.length - 1 ? roof - ceiling - y : pitch - ceiling - 0.31
    column(b, kind === 1 ? 'concrete' : 'trim', at(0, ceiling, 0), pier * 1.12, slab, 12)
    for (const s of [-1, 1])
      for (const t of [-1, 1]) {
        const core = at(s * pier * 0.54, 0, t * pier * 0.54)
        if (kind === 1) {
          box(b, 'concrete', core, 0.58, ceiling, 0.64, bearing)
          box(b, 'hazard', lift(core, 1.31), 0.61, 0.18, 0.65, bearing, 'detail')
          const v = at(s * pier * 0.54, 1.42, t * (pier * 0.54 + 0.35))
          b.prop('props/call-panel', v, bearing + (t === 1 ? 0 : Math.PI), 0.76)
        } else {
          column(b, 'red', core, 0.21, ceiling, 9)
          for (const y of [0.11, ceiling - 0.19]) column(b, 'brass', lift(core, y), 0.267, 0.095, 9, 'detail')
          for (const offset of [-0.42, 0.42]) {
            const u = at(s * pier * 0.54 + offset, ceiling - 0.16, t * pier * 0.52)
            tube(b, 'iron', [u, add(u, side(dir(bearing)), -t * pier * 0.49)], 0.066)
          }
        }
      }
    for (const u of [-0.71, 0.71]) {
      box(b, kind === 1 ? 'fluoro' : 'cold', at(u, ceiling - 0.08, 0), 0.148, 0.06, 2.43, bearing, 'detail')
    }
    for (const s of [-1, 1]) {
      const x = at(s * pier * 0.95, ceiling - 0.34, 0)
      box(b, 'green', x, 0.126, 0.38, 1.61, bearing, 'detail')
      b.sign(
        at(s * (pier * 0.95 + 0.072), ceiling - 0.34, 0),
        s > 0 ? bearing : bearing + Math.PI,
        1.31,
        kind === 1 ? 'LOBBY' : 'RELAY ' + (level + 1),
        'CROSSING',
        'safety',
      )
    }
    b.lamp(at(0, ceiling - 0.24, 0), kind === 1 ? 0xf5cb8b : 0x74dff7, 17, 6)
    b.mark(kind === 1 ? 'Lift lobby' : 'Relay station', at(0, 0, 0))
    if (kind === 2) b.effect('transformer', at(0, ceiling, 0))
  }
  const crown = lift(p, roof),
    h = stories * 3.86 - roof
  column(b, 'concrete', crown, pier, h, kind === 1 ? 6 : 12, 'detail')
  for (let i = 0; i < 9; i++) {
    const t = (TAU * i) / 9
    box(b, i % 2 ? 'iron' : 'green', polar(crown, t, pier + 0.015), 0.099, h, 0.42, t, 'detail')
  }
  for (let i = 0; i < h; i += 2.7) column(b, 'trim', lift(crown, i), pier + 0.25, 0.29, 12, 'detail')
  b.prop('props/radio-mast', lift(crown, h), bearing, 1.16)
}

function island(b, entry, rand, heights) {
  const { p, r } = entry
  column(b, 'concrete', lift(p, -0.72), r, 0.72, 40, 'floor')
  column(b, 'concrete', lift(p, -2.5), r * 0.5, 1.8, 24, 'solid', r * 0.98)
  const stories = rand.int(12, 23)
  if (entry.arcade) arcade(b, entry, stories, heights, entry.arcade)
  else monolith(b, p, r * 0.5, stories, rand, true)
  for (let i = 0; i < 6; i++) {
    const a = (TAU * i) / 6
    tube(b, 'trim', [polar(p, a, r * 0.61, -0.5), polar(p, a, r * 0.61, -1.4)], 0.052)
  }
}

function windsock(b, foot) {
  // The open end strains downwind. The yoke at the mouth stays on its mast.
  const p = lift(foot, 3.38)
  column(b, 'trim', foot, 0.048, 3.71, 9, 'detail')
  column(b, 'signal', lift(p, 0.33), 0.081, 0.13, 9, 'detail')
  const at = local(p, 0)
  for (const s of [-1, 1]) tube(b, 'black', [p, at(0.33, s * 0.25, 0)], 0.014, 5, 'detail')
  const rim = sample(14, (t) => at(0.33, 0.25 * Math.cos(TAU * t), 0.25 * Math.sin(TAU * t)))
  tube(b, 'trim', rim, 0.017, 5, 'detail')
  fabric(b, 'streamer', 20, 14, (t, f) => {
    const r = 0.25 - 0.163 * t
    return at(0.33 + 2.31 * t, r * Math.cos(TAU * f) - 0.315 * t * t, r * Math.sin(TAU * f))
  })
}

function viaduct(b, left, right, r, covered = false) {
  const { p: a, r: ra } = left,
    { p: c, r: rc } = right
  const heading = angle(a, c)
  const p = polar(a, heading, ra - 0.72),
    q = polar(c, heading + Math.PI, rc - 0.76)
  const span = Math.hypot(p[0] - q[0], p[2] - q[2])
  const w = r.range(1.51, 2.45),
    offset = r.range(-1, 1) * Math.min(3.14, span * span * 0.022)
  const pts = sample(36, (t) => {
    const v = lerp(p, q, t)
    v[1] = a[1] + (c[1] - a[1]) * smooth((t - 0.091) / 0.818)
    return polar(v, heading + Math.PI / 2, offset * Math.sin(Math.PI * t) ** 2)
  })
  const rails = pts.map((v, i) => {
    const s = side(dir(angle(pts[Math.max(0, i - 1)], pts[Math.min(pts.length - 1, i + 1)])))
    const half = 0.5 * w * (1 + 0.28 * Math.sin((i * Math.PI) / 18))
    return [add(v, s, -half), add(v, s, half)]
  })
  strip(b, 'concrete', rails, 'floor')
  strip(
    b,
    'concrete',
    rails.map((pair) => pair.map((p) => lift(p, -0.41))),
    'detail',
  )
  for (let i = 0; i < 2; i++) {
    const edge = rails.map((pair) => pair[i])
    strip(
      b,
      'concrete',
      edge.map((p) => [lift(p, -0.41), p]),
      'detail',
    )
    if (i || r.chance(0.61)) {
      const line = edge.slice(3, -3)
      tube(
        b,
        'red',
        line.map((p) => lift(p, 0.96)),
        0.031,
        7,
      )
      for (let j = 0; j < line.length; j++) {
        const p = line[j]
        if (j % 3 === 0) tube(b, 'red', [p, lift(p, 0.96)], 0.025, 6)
        if (j) b.quad(null, p, line[j - 1], lift(line[j - 1], 0.97), lift(p, 0.97), 'rail')
      }
    }
  }
  if (!covered) windsock(b, rails[12][1])
  if (covered && offset > 0) {
    // Half the sheltered spans get a curved wind screen. The others have
    // exposed red inspection frames in the same wind.
    const left = rails.slice(4, -4).map((pair) => pair[0])
    strip(
      b,
      'pane',
      left.map((p) => [lift(p, 0.31), lift(p, 2.83)]),
      'glass',
    )
    for (const v of [1.16, 2.68])
      tube(
        b,
        'iron',
        left.map((p) => lift(p, v)),
        0.026,
        5,
      )
  }
  if (covered)
    for (let j = 4; j < 34; j += 6) {
      const p = pts[j],
        a = angle(pts[j], pts[j + 1])
      for (const edge of rails[j]) {
        // The unrailed side is fallable, so the portal stands on an
        // outrigger, outside even a foot partly over the deck.
        const q = polar(edge, angle(p, edge), 0.48)
        tube(b, 'red', [lift(edge, -0.074), lift(q, -0.074)], 0.081, 6)
        box(b, 'red', lift(q, -0.15), 0.13, 3.25, 0.14, a, 'detail')
        tube(b, 'iron', [lift(q, 2.98), lift(p, 3.4)], 0.081, 6)
      }
      box(b, 'fluoro', lift(p, 3.24), 0.18, 0.051, 0.52, a, 'detail')
      b.lamp(lift(p, 2.82), 0xe8e8df, 7.7, 6)
    }
  return pts
}

function liftTower(b, east, west, p, q, low, high) {
  // A moving slab between staggered landings makes the central crossing a
  // second route. Permanent ramps around the outside are never interrupted.
  const h = high - low
  const center = [0, low, 0],
    at = local(center, 0)
  for (const s of [-1, 1]) {
    for (const x of [-1.51, 1.51]) {
      const post = at(x, -49, s * 1.71)
      box(b, 'trim', post, 0.28, 92, 0.28)
      tube(b, 'black', [at(x * 0.75, 0, s * 1.49), at(x * 0.75, 40, s * 1.49)], 0.026)
    }
    const u = s === 1 ? p : q
    const deck = [s * 1.67, u.p[1], 0]
    const ends = [deck, [s * 5.82, u.p[1], 0]]
    strip(
      b,
      'concrete',
      ends.map((v) => [add(v, [0, 0, -1.3]), add(v, [0, 0, 1.3])]),
      'floor',
    )
    switchbox(b, at(1.56 * s, u.p[1] - low + 1.21, 1.52), -Math.PI / 2, 'Call the lift')
    b.sign(at(1.56 * s, u.p[1] - low + 1.72, 1.54), -Math.PI / 2, 0.89, 'LIFT', 'FREIGHT ONLY', 'warning')
  }
  const probe = at(0, 0, 0)
  b.motion({ delta: [0, h, 0], carry: true }, () => {
    box(b, 'iron', at(0, -0.19, 0), 3.46, 0.19, 3.18, 0, 'floor')
    for (const s of [-1, 1]) railing(b, 'hazard', [at(-1.62, 0, 1.43 * s), at(1.62, 0, 1.43 * s)])
    b.data.probes.push({ type: 'lift', group: b.group, p: probe })
    b.lamp(at(0, 1.78, 0), 0xffaa69, 6, 4)
  })
  viaduct(b, east, p, b.random('east span'))
  viaduct(b, west, q, b.random('west span'))
  b.mark('Freight lift', center)
}

// The concrete facades continue through three or four sky districts.
// An outboard switchback gives an actual landing inside a maintenance
// bay. The two flights start on different sides of the same column.
function exchange(b, v, a, H, id, r) {
  const at = local(v.p, a),
    edge = v.r + 0.59,
    turn = edge + 10.55
  const bottom = at(edge, 0, -1.17),
    top = at(edge, H, 1.17)
  // Leave the last two treads outside the round rim. Otherwise the chord
  // of the slab invades the penultimate tread by more than a step height.
  for (const side of [-1, 1]) {
    const y = side === 1 ? H : 0
    strip(
      b,
      'iron',
      [v.r - 1.13, edge + 0.006].map((x) => [at(x, y, side * 0.125), at(x, y, side * 2.215)]),
      'floor',
    )
  }
  stairs(b, bottom, at(turn, H / 2, -1.17), 2.09, 'iron', 'red')
  stairs(b, at(turn, H / 2, 1.17), top, 2.09, 'iron', 'red')
  const middle = at(turn + 2.91, H * 0.5, 0)
  box(b, 'iron', lift(middle, -0.18), 5.88, 0.18, 7.86, a, 'floor')
  box(b, 'concrete', at(turn + 2.91, H * 0.5 + 3.18, 0), 5.91, 0.14, 7.93, a)
  for (const j of [-1, 1]) {
    const p = at(turn + 0.04, H * 0.5, j * 3.94),
      q = at(turn + 5.83, H * 0.5, j * 3.94)
    wall(b, 'glass', p, q, 3.32, 0.09, 'glass')
    wall(b, 'iron', p, q, 0.81, 0.18)
    railing(b, 'red', [at(turn, H * 0.5, 2.22 * j), p])
    box(b, 'red', at(turn + 0.17, H * 0.5, 3.75 * j), 0.21, 3.36, 0.23, a)
    tube(b, 'iron', [at(turn + 5.46, H * 0.5 - 0.24, 3.58 * j), at(v.r - 0.23, -1.85, 1.07 * j)], 0.138, 10)
  }
  box(b, 'plaster', at(turn + 5.78, H * 0.5, 0), 0.29, 3.23, 7.84, a)
  b.prop('props/lift-landing', at(turn + 5.49, H * 0.5, -1.73), a + Math.PI * 0.5)
  b.sign(at(turn + 5.54, H * 0.5 + 2.7, -1.73), a + Math.PI, 1.04, 'TOWER ' + id, 'FIRE LIFT', 'safety')
  model(b, 'furniture/cabinet', at(turn + 4.86, H * 0.5, 2.28), a + Math.PI * 0.5, 1.68, 2.03, 0.61)
  model(b, 'furniture/chair', at(turn + 3.96, H * 0.5, 0.72), a + r.next(), 0.58, 0.87, 0.62)
  b.prop('props/emergency-light', at(turn + 5.41, H * 0.5 + 2.31, 2.2), a + Math.PI * 0.5, 0.91)
  b.lamp(lift(middle, 2.86), 0xcae2f9, 27, 8)
  b.mark('Plant room ' + id, middle)
  const turnSign = (x, y, z, heading, label) => {
    box(b, 'green', at(x, y + 2.55, z), 0.09, 0.56, 2.01, a, 'detail')
    for (const s of [-1, 1]) tube(b, 'iron', [at(x, y, z + s * 0.98), at(x, y + 2.81, z + s * 0.98)], 0.034)
    b.sign(
      at(x + 0.052 * (heading === a ? 1 : -1), y + 2.54, z),
      heading,
      1.84,
      label,
      'TOWER ' + id,
      'safety',
    )
    b.lamp(at(x, y + 2.13, z), 0x78f5b6, 4.9, 4.1)
  }
  turnSign(edge + 0.182, 0, -1.15, a + Math.PI, 'UP')
  turnSign(edge + 0.182, H, 1.15, a, 'DOWN')
  b.effect('transformer', at(turn + 4.93, H * 0.5 + 0.77, 2.24))
}

function plant(b, v, k, i, r, roof) {
  const { p, r: radius } = v
  if (k) {
    column(b, 'concrete', lift(p, -0.41), radius, 0.41, 36, 'floor')
    for (let j = 0; j < 9; j++) {
      const a = (TAU * j) / 9
      tube(b, 'iron', [polar(p, a, radius * 0.53, -1.37), polar(p, a, radius * 0.92, -0.41)], 0.071, 5)
    }
  }
  const a = angle(base, p),
    at = local(p, a)
  for (const side of [-1, 1]) {
    const angle = a + side * 0.86,
      pad = polar(p, angle, radius * 0.55)
    const localPad = local(pad, angle)
    const w = r.range(0.74, 1.07)
    box(b, 'iron', pad, 0.36, 1.36, w, angle)
    for (let j = 0; j < 7; j++)
      box(b, 'trim', localPad(0.19, 0.22 + j * 0.133, 0), 0.04, 0.065, w - 0.11, angle, 'detail')
    tube(
      b,
      'black',
      [localPad(0.02, 1.37, 0), localPad(0.03, 1.86, 0), localPad(-0.87, 1.86, 0.52)],
      0.046,
      6,
    )
    if (side === 1)
      b.sign(
        localPad(0.01, 2.61, 0),
        angle,
        1.37,
        'B' + String(i + 1).padStart(2, '0') + '   ' + (1 + k * 3) + 'F',
        'ACCESS DECK',
        'service',
      )
    if (roof && i % 3 === 1 && side === 1)
      b.prop('props/radio-mast', lift(pad, 1.36), angle, [0.34, 9.46, 0.51])
    if ((k + i) % 3 === 0) b.prop('props/handrail-terminal', localPad(0.32, 0, -0.51), a)
  }
  b.lamp(at(radius * 0.64, 2.88, 0.11), 0xffda97, 12, 7)
}

export function tower(b) {
  const r = b.random('cores')
  const count = r.pick([8, 12]),
    radius = count * r.range(3.73, 4.28) + 5
  const top = r.range(10.21, 13.13),
    h = r.range(7.41, 8.61)
  const rises = b.data.level > 2 || r.chance(0.39) ? 4 : 3
  const shift = r.range(-0.07, 0.07)
  Object.assign(b.data, {
    variant: count + ' towers · ' + rises + ' deck systems',
    surface: 'concrete',
    fall: true,
    drop: -16,
    climate: {
      sky: 0x526889,
      mist: [-4.18, 0.058, 0.349],
      weather: [174, 0.61, 1.45, 1],
      sunDisk: 0.015,
      horizon: 0xe2edf7,
      fog: 0x9eb1c0,
      density: 0.023,
      ambient: 0xbcd6ff,
      bounce: 0xc8bdba,
      intensity: 0.61,
      sun: 0xffedd3,
      sunPower: 5.74,
      direction: [-0.66, 0.62, -0.46],
    },
    cycle: { initial: 0, period: 36, travel: 5, warning: 4, names: ['East landing', 'West landing'] },
  })
  const open = b.random('tower arcades')
  const role = open.shuffle(Array.from({ length: count }, (_, i) => (i % 4 === 0 ? 1 : i % 4 === 1 ? 2 : 0)))
  const heights = Array.from({ length: rises }, (_, k) => k * h)
  const cores = Array.from({ length: count }, (_, i) => {
    const a = Math.PI / 2 - (i * TAU) / count + Math.sin((i * TAU) / count) * shift
    const p = polar(base, a, radius + r.range(-2.48, 3.14), 0.5 * top * (1 - Math.sin(a)))
    const entry = { p, r: r.range(4.67, 5.94), arcade: role[i] }
    island(b, entry, r, heights)
    return entry
  })
  const wrap = (i) => (i + count) % count
  const low = top * 0.38,
    high = top * 0.65
  liftTower(
    b,
    cores[count / 4],
    cores[(3 * count) / 4],
    { p: [5.23, low, 0], r: 1.11 },
    { p: [-5.23, high, 0], r: 1.11 },
    low,
    high,
  )
  let goal = 0
  for (let k = 0; k < rises; k++) {
    b.storey(['Lower concourse', 'Facade access', 'Roof plant', 'Aerials'][k], k * h)
    const floor = cores.map((v) => ({ ...v, p: lift(v.p, k * h) }))
    const skip = k === 0 ? -1 : r.int(0, count - 1)
    for (const [i, v] of floor.entries()) {
      plant(b, v, k, i, r, k === rises - 1)
      if (i === skip) continue
      const path = viaduct(b, v, floor[wrap(i + 1)], r, (i + k * 2) % 3 === 0)
      if (!k && i === 0) {
        b.start(path[4], path[24])
        b.data.spawn.pitch = -0.087
      }
    }
    goal = wrap(goal + count / 2 + r.pick([-1, 0, 0, 1]))
    if (k === rises - 1) {
      const end = floor[goal]
      const a = angle(end.p, base)
      threshold(b, polar(end.p, a, end.r * 0.57), a, 'red')
    } else
      for (const i of [goal, wrap(goal + r.pick([-1, 1]))]) {
        const v = floor[i]
        exchange(b, v, angle(base, v.p), h, String(i + 1) + '.' + (k + 1), r)
      }
    // A diagonal bypass on one face leads to a remote satellite platform.
    const j = wrap(goal + r.pick([2, -2]))
    if (!k) continue // Leave the lift approaches free of the repeater platform.
    const L = floor[wrap(j - 1)],
      R = floor[wrap(j + 1)]
    const q = polar(base, angle(base, cores[j].p), radius * 0.51, (L.p[1] + R.p[1]) * 0.5)
    column(b, 'iron', lift(q, -0.32), 3.29, 0.32, 24, 'floor')
    column(b, 'trim', lift(q, -3.41), 0.62, 3.11, 16, 'detail', 2.61)
    const v = { p: q, r: 3.29 }
    viaduct(b, L, v, r)
    viaduct(b, v, R, r)
    b.mark('Repeater ' + (k + 1), q)
    model(b, 'props/radio-mast', q, 0, 0.79, 5.71, 0.91)
    const beacon = lift(q, 2.7)
    b.lamp(beacon, 0xff3821, 18, 7, { cue: 'aviation', size: 0.079 }, () =>
      column(b, 'bulb', lift(beacon, -0.08), 0.105, 0.19, 12, 'detail'),
    )
  }
  for (let i = 0; i < 74; i++) {
    const p = polar(base, r.range(0, TAU), r.range(radius + 31, radius + 122), r.range(-29, -5))
    monolith(b, p, r.range(3.66, 10.84), r.int(5, 33), r, false)
    if (i % 11 === 3) b.prop('props/radio-mast', lift(p, 10.71), 0, 1.81)
  }
}
