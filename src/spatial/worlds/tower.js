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
import { beam, collar, pin, plate, rod } from '../stock.js'

const base = [0, 0, 0]

// Stack the same sealed service floor high above and far below the player.
// The horizontal joints return around the corners of each polygon. At
// playable height the facade stays inside the projecting concrete ribs.
function facade(b, foot, a, w, top, near, i) {
  const at = local(foot, a)
  const r = b.random('cladding ' + foot)
  const lift = i % 3 === 0
  for (let y = 39.14; y < top + 75; y += 3.86) {
    plate(b, 'trim', at(0.023, y, 0), 0.13, 0.108, w + 0.045, a, false)
    if (y + 2.9 > top + 75 || (!near && !lift)) continue
    for (const s of [-1, 1]) {
      const z = s * w * 0.234
      const h = lift ? 2.61 : 1.56
      plate(b, 'trim', at(0.043, y + 1.87, z), 0.094, h + 0.21, w * 0.209, a, false)
      const live = r.chance(lift ? 0.08 : 0.024)
      plate(b, live ? 'frost' : 'black', at(0.097, y + 1.87, z), 0.035, h, w * 0.187, a, false)
      if (!near) continue
      const sill = y + 1.87 - h * 0.5
      plate(b, 'trim', at(0.123, sill, z), 0.13, 0.094, w * 0.217, a, false)
      if (lift) {
        for (let j = 1; j <= 6; j++)
          plate(b, 'iron', at(0.126, sill + j * 0.36, z), 0.089, 0.13, w * 0.193, a, false)
      } else {
        plate(b, 'trim', at(0.124, y + 1.87, z), 0.047, h, 0.046, a, false)
        plate(b, 'trim', at(0.124, y + 2.19, z), 0.05, 0.057, w * 0.195, a, false)
      }
    }
  }
}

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
    facade(b, q, a, w, top, near, i)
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
    const face = 1.12 * pier * Math.cos(Math.PI / 12)
    for (let j = 0; j < 12; j++) {
      const a = (j + 0.5) * TAU / 12
      const skin = local(polar(p, a, face, y + ceiling), a)
      const w = face * 2 * Math.tan(Math.PI / 12)
      plate(b, 'steel', skin(0.04, 0.07, 0), 0.25, 0.18, w + 0.09, a)
      if (slab < 1.7) continue
      plate(b, 'black', skin(0.02, slab * 0.56, 0), 0.06, slab * 0.63, w * 0.83, a, false)
      for (let n = 0; n < 8; n++)
        plate(b, n === 3 && (level + j) % 5 === 0 ? 'signal' : 'trim',
          skin(0.094, slab * (0.27 + n * 0.08), 0), 0.16, slab * 0.055, w * 0.86, a, false)
      for (const side of [-1, 1])
        plate(b, 'steel', skin(0.076, slab / 2, side * w * 0.461), 0.23, slab, 0.09, a, false)
    }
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
    if (kind === 2) {
      b.effect('transformer', at(0, ceiling, 0))
      b.effect('vapour', at(pier, -2.16, 0), { radius: 9.12, height: 3.39, density: 0.061 })
    }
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
  const stories = Math.max(rand.int(12, 23), Math.ceil((heights.at(-1) + 9) / 3.86))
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

// Follow the *actual* two edges, including the pinch and the vertical
// easing. A straight truss would detach from the camber halfway across.
function cantilever(b, pts, rails, covered) {
  const transverse = (i, s, extra, dy) => polar(rails[i][s], angle(pts[i], rails[i][s]), extra, dy)
  for (let i = 0; i < pts.length; i += 3) {
    const h = angle(rails[i][0], rails[i][1])
    beam(b, 'steel', transverse(i, 0, 0.13, -0.42), transverse(i, 1, 0.13, -0.42), 0.151, 0.19)
    for (const s of [0, 1]) {
      const base = transverse(i, s, 0, -0.38)
      const lower = transverse(i, s, -0.16, -1.04)
      plate(b, 'red', base, 0.21, 0.29, 0.32, h, false)
      pin(b, 'trim', transverse(i, s, 0.09, -0.35), transverse(i, s, 0.14, -0.35), 0.057)
      if (i === 0) continue
      const prev = transverse(i - 3, s, -0.16, -1.04)
      const up = transverse(i - 3, s, 0, -0.38)
      beam(b, 'steel', up, base, 0.184, 0.27)
      beam(b, 'red', prev, lower, 0.157, 0.138)
      beam(b, 'steel', lower, base, 0.122, 0.113, false)
      beam(b, 'steel', i % 2 ? lower : prev, i % 2 ? up : base, 0.112, 0.093, false)
    }
    if (i === 0 || i === 36) continue
    if (i % 12 === 0)
      beam(b, 'trim', transverse(i, 0, -0.025, 0.003), transverse(i, 1, -0.025, 0.003), 0.082, 0.008, false)
  }
  for (const s of [0, 1]) {
    // Painted edge, cable duct and repeated clamps below the falling side.
    strip(
      b,
      'hazard',
      rails.map((_, i) => [transverse(i, s, -0.044, 0.004), transverse(i, s, -0.115, 0.004)]),
      'detail',
    )
    for (let i = 3; i <= 33; i += 3) {
      const u = transverse(i, s, 0.108, -0.154)
      if (i > 3) rod(b, 'black', transverse(i - 3, s, 0.108, -0.154), u, 0.063, false)
      plate(b, 'trim', u, 0.097, 0.16, 0.305, angle(pts[i], pts[i + 1]), false)
    }
  }
  if (!covered) return
  for (let i = 4; i <= 28; i += 6) {
    const tie = (j, s) => transverse(j, s, 0.48, 2.98)
    const ridge = (j) => lift(pts[j], 3.4)
    for (const s of [0, 1]) {
      const a = tie(i, s),
        c = tie(i + 6, s)
      beam(b, 'red', a, c, 0.14, 0.17)
      beam(b, 'iron', lift(a, -0.49), lerp(a, c, 0.36), 0.082, 0.088)
      beam(b, 'iron', lift(c, -0.49), lerp(a, c, 0.64), 0.082, 0.088)
      for (let j = 1; j < 6; j++) {
        if ((j + i + s) % 7 === 0) continue
        const f = j / 6
        beam(b, 'trim', lerp(a, c, f), lerp(ridge(i), ridge(i + 6), f), 0.23, 0.07)
      }
      if (s === 1 && i % 12 === 4) {
        const anchor = lift(c, -0.68)
        plate(b, 'red', anchor, 0.26, 0.49, 0.26, 0, false)
        collar(b, 'signal', anchor, [0, 1, 0], 0.19, 0.071)
      }
    }
    beam(b, 'steel', ridge(i), ridge(i + 6), 0.37, 0.21)
  }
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
  cantilever(b, pts, rails, covered)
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
    for (let j = 4; j <= 34; j += 6) {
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
      plate(b, 'black', lift(p, 3.301), 0.26, 0.121, 0.67, a, false)
      b.lamp(lift(p, 2.89), 0xd2f5ff, 12, 6, { span: 0.52, heading: a + Math.PI / 2, down: 0.6 }, () =>
        box(b, 'fluoro', lift(p, 3.21), 0.18, 0.051, 0.52, a, 'detail'))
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
    const brace = (x, y) => at(x, y, s * 1.801)
    for (let y = -48, i = 0; y <= 40; y += 4, i++) {
      beam(b, 'red', brace(-1.55, y), brace(1.55, y), 0.18, 0.24)
      const x = i % 2 ? 1.51 : -1.51
      beam(b, 'trim', brace(x, y), brace(-x, y + 4), 0.135, 0.14)
      for (const sign of [-1, 1]) {
        plate(b, 'steel', brace(sign * 1.51, y), 0.48, 0.49, 0.23)
        for (const off of [-0.12, 0.12])
          pin(b, 'brass', brace(sign * 1.51, y + off), at(sign * 1.51, y + off, s * 1.94), 0.041)
      }
    }
    for (const x of [-1.51, 1.51]) {
      const post = at(x, -49, s * 1.71)
      box(b, 'trim', post, 0.28, 92, 0.28)
      tube(b, 'black', [at(x * 0.75, 0, s * 1.49), at(x * 0.75, 40, s * 1.49)], 0.026)
    }
    const u = s === 1 ? p : q
    const deck = [s * 1.67, u.p[1], 0]
    const ends = [deck, [s * 5.82, u.p[1], 0]]
    plate(b, 'steel', lift(lerp(...ends, 0.5), -0.177), 4.15, 0.35, 2.6)
    for (const j of [-1, 1])
      beam(b, 'red', at(1.55 * s, u.p[1] - low - 3.5, j * 1.71), add(ends[1], [0, -0.22, j * 1.16]), 0.24, 0.285)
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
    for (const s of [-1, 1]) {
      for (const x of [-1.37, 1.37]) {
        plate(b, 'hazard', at(x, 1.23, s * 1.42), 0.12, 2.63, 0.12)
        plate(b, 'steel', at(x, 0.21, s * 1.42), 0.21, 0.44, 0.19)
      }
      beam(b, 'steel', at(1.37, 2.51, s * 1.42), at(-1.37, 2.51, s * 1.42), 0.21, 0.19)
      for (let i = 0; i < 4; i++)
        beam(b, 'hazard', at(s * (0.27 + i * 0.37), 2.49, -1.42), at(s * (0.27 + i * 0.37), 2.49, 1.42), 0.099, 0.11)
    }
    plate(b, 'steel', at(0, 2.48, 0), 0.34, 0.19, 3.02)
    b.lamp(at(0, 2.24, 0), 0xffaa69, 15, 6, { span: 1.61, heading: Math.PI / 2, cue: 'winch' }, () =>
      box(b, 'bulb', at(0, 2.34, 0), 0.16, 0.058, 1.61, 0, 'detail'))
    b.effect('winch', at(0, 2.51, 0))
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
    if (side === 1) {
      for (const z of [-0.28, 0.28])
        pin(b, 'trim', localPad(-0.027, 1.33, z), localPad(-0.027, 2.76, z), 0.032)
      plate(b, 'trim', localPad(-0.023, 2.61, 0), 0.055, 0.44, 1.42, angle, false)
      b.sign(
        localPad(0.01, 2.61, 0),
        angle,
        1.37,
        'B' + String(i + 1).padStart(2, '0') + '   ' + (1 + k * 3) + 'F',
        'ACCESS DECK',
        'service',
      )
    }
    if (roof && i % 3 === 1 && side === 1)
      b.prop('props/radio-mast', lift(pad, 1.36), angle, [0.34, 9.46, 0.51])
    if ((k + i) % 3 === 0) b.prop('props/handrail-terminal', localPad(0.32, 0, -0.51), a)
  }
  const head = at(radius * 0.64, 3.19, 0.11)
  const anchor = local(polar(p, a + 0.86, radius * 0.55), a + 0.86)
  const elbow = anchor(-0.082, 3.19, 0)
  pin(b, 'steel', anchor(-0.082, 1.21, 0), elbow, 0.075, true)
  beam(b, 'steel', elbow, head, 0.145, 0.16)
  beam(b, 'trim', lift(elbow, -0.69), lerp(elbow, head, 0.37), 0.079, 0.085)
  collar(b, 'steel', head, [0, 1, 0], 0.25, 0.27)
  b.lamp(lift(head, -0.31), 0xffda97, 17, 7, { down: 0.74, size: 0.18 }, () =>
    column(b, 'bulb', lift(head, -0.22), 0.179, 0.102, 12, 'detail'))
}

export function tower(b) {
  const r = b.random('cores')
  const count = Math.max(8, r.pick([8, 12]) + 4 * b.sizeStep),
    radius = count * r.range(3.73, 4.28) + 5 + 4 * b.sizeStep
  const top = r.range(10.21, 13.13),
    h = r.range(7.41, 8.61)
  const usual = b.data.level > 2 || r.chance(0.39) ? 4 : 3
  const rises = b.plan?.levels ?? usual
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
      horizon: 0xaac3d3,
      fog: 0x748da1,
      density: 0.023,
      ambient: 0xbcd6ff,
      bounce: 0xc8bdba,
      intensity: 0.61,
      sun: 0xffedd3,
      sunPower: 4.72,
      direction: [-0.66, 0.39, -0.46],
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
    b.storey(['Lower concourse', 'Facade access', 'Roof plant', 'Aerials'][k] ?? 'Sky deck ' + (k + 1), k * h)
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
