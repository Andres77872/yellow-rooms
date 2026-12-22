import {
  angle,
  dir,
  dist,
  lerp,
  side,
  add,
  box,
  column,
  courses,
  lift,
  local,
  mix,
  plan,
  polar,
  sample,
  skin,
  smooth,
  springing,
  strip,
  TAU,
  TILES,
  tube,
} from '../shape.js'
import { terrain } from '../terrain.js'
import { model, switchbox, threshold } from '../kit.js'
import { beam, collar, pin, plate } from '../stock.js'
import { interiorWindow } from './glazing.js'

// A municipal pace clock, legible from the far bank. The two hands
// share a pivot. Every red second hand ticks backwards in perfect sync.
function paceClock(b, centre, heading) {
  const at = local(centre, heading)
  const axis = dir(heading)
  const dial = (angle, radius) => at(0.101, radius * Math.cos(angle), radius * Math.sin(angle))
  collar(b, 'lapis', centre, axis, 0.694, 0.163, true)
  collar(b, 'cream', at(0.081, 0, 0), axis, 0.618, 0.033)
  for (let j = 0; j < 60; j++) {
    const a = (TAU * j) / 60
    pin(b, j % 15 ? 'lapis' : 'red', dial(a, 0.58), dial(a, j % 5 ? 0.534 : 0.447), j % 5 ? 0.009 : 0.022)
  }
  pin(b, 'lapis', at(0.116, 0, 0), at(0.116, -0.257, 0.224), 0.029)
  collar(b, 'red', at(0.135, 0, 0), axis, 0.058, 0.099)
  b.effect('paceClock', at(0.154, 0, 0), { heading })
}

// The elevated baths are watched from a second, inaccessible circulation
// level. Recess each chord behind its own sill. Keep both edges of every
// aqueduct open and leave some rooms entirely blind.
function observation(b, { p, radius, passages, index }, roof) {
  if (index % 3 === 2) return
  const n = Math.ceil((TAU * radius) / 5.2)
  const width = 2 * (radius - 0.54) * Math.tan(Math.PI / n) - 0.16
  let clock = false
  for (let j = 0; j < n; j++) {
    const a = (TAU * j) / n
    if (passages.some((q) => Math.cos(a - q.a) > Math.cos(q.half + Math.PI / n + 0.063))) continue
    const h = a + Math.PI
    const base = polar(p, a, radius - 0.41, roof - 2.94)
    const at = local(base, h)
    if (!clock) {
      clock = true
      paceClock(b, at(-0.19, 1.39, 0), h)
      plate(b, 'trim', at(-0.363, 1.39, 0), 0.261, 0.94, 0.19, h)
    } else {
      if ((index + j) % 6 === 0) continue
      plate(b, 'mosaic', at(-0.357, 1.5, 0), 0.709, 3.07, width + 0.24, h)
      interiorWindow(b, base, h, width, true, j % 3)
      plate(b, 'lapis', at(-0.022, 0.02, 0), 0.74, 0.163, width + 0.2, h)
      for (const s of [-1, 1])
        beam(
          b,
          'porcelain',
          at(-0.36, -0.41, s * width * 0.403),
          at(0.227, 0, s * width * 0.403),
          0.13,
          0.136,
        )
    }
  }
}

// Vaults tie the irregular ring of columns together below the skylight.
// The soffit, the two tiled cheeks and the cobalt inlays share vertices
// along the arch. Leave a clear sight line over the entire bathing floor.
function arcade(b, columns, roof, index) {
  for (let i = 0; i < columns.length; i++) {
    const p = columns[i],
      q = columns[(i + 1) % columns.length]
    const across = side(dir(angle(p, q)))
    const spring = index % 2 ? 2.82 : 3.29
    const crown = roof - (index % 2 ? 1.18 : 0.73)
    const half = 0.248
    const arch = sample(28, (f) => {
      const t = (1 - Math.cos(Math.PI * f)) * 0.5
      const height = mix(spring, crown, Math.sin(f * Math.PI))
      return [lift(lerp(p, q, t), height), lift(lerp(p, q, t), roof + 1.33)]
    })
    for (const s of [-1, 1]) {
      const cheek = arch.map((pair) => pair.map((v) => add(v, across, half * s)))
      strip(b, 'porcelain', cheek, 'detail')
      if ((i + index) % 3 !== 1)
        tube(
          b,
          'lapis',
          cheek.map(([v]) => lift(v, 0.083)),
          0.041,
          7,
        )
    }
    strip(
      b,
      'mosaic',
      arch.map(([v]) => [add(v, across, -half), add(v, across, half)]),
      'detail',
    )
    if ((index + i) % 3 === 1) {
      const lamp = lift(arch[14][0], -0.36)
      pin(b, 'trim', lift(lamp, 0.36), lamp, 0.029)
      collar(b, 'lapis', lamp, [0, 1, 0], 0.26, 0.128)
      b.lamp(lift(lamp, -0.207), 0xa5f1f6, 21, 8, { cue: 'water', down: 0.87, size: 0.21 }, () =>
        column(b, 'cold', lift(lamp, -0.148), 0.206, 0.101, 18, 'detail'),
      )
    }
  }
}

function skimmer(b, p, radius) {
  const edge = (t, r, y = 0.011) => polar(p, TAU * t, radius * 0.868 + r, y)
  const channel = sample(184, (t) => [edge(t, -0.112), edge(t, 0.112)])
  strip(b, 'lapis', channel, 'detail')
  for (const s of [-1, 1])
    tube(
      b,
      'porcelain',
      channel.map((pair) => pair[s > 0 ? 1 : 0]),
      0.024,
      6,
      'detail',
      false,
    )
  const n = Math.ceil((radius * TAU * 0.868) / 0.08)
  b.relief(26, () => {
    for (let j = 0; j < n; j++)
      plate(b, 'porcelain', edge(j / n, 0, 0.019), 0.212, 0.018, j % 12 ? 0.052 : 0.072, (TAU * j) / n)
  })
}

function ladder(b, p, a) {
  const bars = []
  for (const sign of [-1, 1]) {
    const end = polar(p, a + (sign * Math.PI) / 2, 0.34)
    const hook = sample(12, (t) => {
      const x = 0.43 * Math.cos(Math.PI * t)
      return polar(end, a, x, 0.6 + 0.46 * Math.sin(Math.PI * t))
    })
    tube(b, 'trim', [lift(polar(end, a, 0.43), -0.19), ...hook, polar(end, a, -0.43, -1.24)], 0.039, 10)
    bars.push(polar(end, a, -0.43))
  }
  for (let i = 0; i < 5; i++)
    tube(
      b,
      'trim',
      bars.map((q) => lift(q, 0.31 - i * 0.31)),
      0.04,
    )
}

// The column and its capital form one flared tile surface. It can divide a
// pool at waist height but become almost a vault at the crown.
function funnel(b, p, r, roof) {
  const rings = sample(15, (t) => {
    const top = t ** 5
    const w = r * (0.91 + 1.62 * top + 0.34 * Math.exp(-t * 13))
    return sample(30, (f) => {
      const q = polar(p, f * TAU, w)
      q[1] = mix(-2.3, roof(q[0], q[2]) + 0.14, Math.sin(Math.PI * 0.5 * t))
      return q
    })
  })
  skin(b, 'porcelain', rings, 'solid', false, courses(rings, TILES.porcelain))
  // Intersect a horizontal course with the actual column. The foot
  // flares and the crown height varies with azimuth under a sloping roof.
  const course = (y) => rings[0].map((_, i) => {
    const j = rings.findIndex(row => row[i][1] >= y)
    const lo = rings[j - 1][i], hi = rings[j][i]
    return lerp(lo, hi, (y - lo[1]) / (hi[1] - lo[1]))
  })
  const belt = course(0.16)
  tube(b, 'lapis', belt, 0.036, 5)
  // Two cobalt courses follow the flared capital, even where the ceiling
  // slopes far enough that a horizontal ring would float off the column.
  for (const j of [6, 10]) {
    const pairs = rings[j].map((v, i) => {
      const w = rings[j + 1][i]
      const q = lerp(v, w, (j === 6 ? 0.037 : 0.122) / dist(v, w))
      return [v, q].map(point => polar(point, TAU * i / 30, 0.007))
    })
    strip(b, 'lapis', pairs, 'detail')
  }
  const a = angle(p, [0, 0, p[2]])
  for (let j = 0; j < 9; j++) {
    const y = 0.36 + j * 0.12
    const f = (j % 4 === 0 ? 0.26 : 0.137) / r
    const row = course(y)
    const path = sample(5, t => {
      const u = (((a + (t - 0.5) * f) / TAU + 1) % 1) * 30
      const i = Math.floor(u)
      return lerp(row[i], row[i + 1], u - i)
    })
    tube(b, 'lapis', path, 0.017, 6)
  }
}

function cascade(b, cx, z, y, range) {
  // An offset, pitched lintel above the submerged route. The surrounding
  // deck stays above both water lines. The mouth opens as the pool drains.
  const f = (x) => 1.79 + 0.68 * Math.exp(-((x - cx) ** 2) / 10) + 0.58 * Math.cos(x * 0.3)
  const path = sample(80, (t) => {
    const x = mix(-range, range, t)
    return [
      [x, Math.max(f(x), 1.32), z + 0.97 * Math.sin(0.28 * x)],
      [x, 11, z + 0.97 * Math.sin(0.28 * x)],
    ]
  })
  strip(b, 'porcelain', path)
  const other = path.map((pair) => pair.map((q) => add(q, [0, 0, 1.2])))
  strip(b, 'porcelain', other)
  strip(
    b,
    'mosaic',
    path.map(([q], i) => [q, other[i][0]]),
  )
  for (const sign of [-1, 1]) column(b, 'porcelain', [cx + sign * 2.66, -2, z + 0.47], 0.82, y + 3, 24)
  b.mark('Submerged passage', [cx, -1.3, z])
  b.data.probes.push({ type: 'sluice', p: [cx, -1.3, z] })
  b.lamp([cx, 0.83, z + 2.19], 0x67d5e3, 9, 6, { circuit: 1 })
}

// Tile surfaces from the lower inlet continue over raised aqueducts. Each
// bath has a water datum of its own, including when two baths overlap in XZ.
function aqueduct(b, start, end, r, service = false) {
  const a = angle(start, end),
    s = side(dir(a)),
    l = dist(start, end)
  const bend = r.pick([-1, 1]) * Math.min(l < 31 ? 1.51 : 9.81, l * r.range(0.113, 0.192))
  const width = service ? 1.36 : r.range(1.81, 2.46)
  const phase = r.range(0, TAU),
    tall = l > 33,
    publicHall = l > 27
  const form = service ? 0 : r.int(1, 3)
  const opening = publicHall ? (service ? r.range(3.2, 5.2) : r.range(5.34, 8.59)) : 0.45
  const rows = sample(Math.max(25, Math.ceil(l / 0.68)), (t) => {
    const u = Math.sin(t * Math.PI) ** 2
    const p = add(lerp(start, end, t), s, bend * u * (0.82 + 0.31 * Math.sin(t * TAU + phase)))
    p[1] = mix(start[1], end[1], smooth((t - 0.099) / 0.801))
    const w =
      width + u * (opening * (1.04 + 0.29 * Math.cos(11 * t + phase)) + 0.31 * Math.sin(12 * t + phase))
    const h = (service ? 3.13 : 3.39) + u * (tall ? 3.63 + 1.93 * Math.sin(t * 10.1 + phase) : 0.41)
    const curve = sample(24, (f) => {
      const x = -Math.cos(Math.PI * f)
      const vertical =
        form === 2
          ? 0.82 + 0.18 * Math.cos(3 * x + phase) * Math.sin(f * Math.PI)
          : 0.48 + 0.52 * Math.sin(Math.PI * f)
      return add(lift(p, h * (vertical + u * 0.11 * Math.sin(x * 6 + phase))), s, x * w)
    })
    return { p, w, h, curve }
  })
  for (const j of [-1, 1]) {
    const band = rows.map(({ p, w }) => add(p, s, w * j))
    // A narrow overflow channel under each handrail. Cut the drain into
    // short sections so every slot follows the cross section of the bend.
    const track = (p, t, y) => add(lift(p, y), s, -j * t)
    strip(b, 'lapis', band.map((v) => [track(v, 0.054, 0.01), track(v, 0.231, 0.01)]), 'detail')
    for (let i = 1; i < band.length; i++) {
      const foot = band[i]
      if (i % 3 === 0 || i === 1 || i === band.length - 1) {
        pin(b, 'trim', track(foot, -0.011, 0.641), track(foot, 0.081, 0.83), 0.029)
        pin(b, 'trim', track(foot, -0.019, 0.641), track(foot, 0.029, 0.641), 0.086)
      }
      if (i % 7 === 0) {
        plate(b, 'trim', track(foot, 0.016, 0.392), 0.39, 0.189, 0.047, a, false)
        for (let n = 0; n < 4; n++)
          plate(b, 'lapis', track(foot, 0.043, 0.334 + 0.039 * n), 0.34, 0.019, 0.013, a, false)
      }
      b.relief(20, () => {
        const prev = band[i - 1]
        const steps = Math.max(1, Math.ceil(dist(foot, prev) / 0.092))
        for (let n = 0; n < steps; n++) {
          const v = lerp(prev, foot, n / steps)
          plate(b, 'porcelain', track(v, 0.142, 0.017), 0.061, 0.017, 0.184, a)
        }
      })
    }
    strip(
      b,
      'porcelain',
      band.map((p, i) => [p, rows[i].curve.at(j === 1 ? -1 : 0)]),
    )
    strip(
      b,
      'lapis',
      band.map((p) => {
        const q = add(p, s, -j * 0.014)
        return [lift(q, 0.19), lift(q, 0.3)]
      }),
      'detail',
    )
    tube(
      b,
      'trim',
      band.map((p) => lift(add(p, s, -j * 0.081), 0.83)),
      0.038,
      7,
    )
  }
  strip(
    b,
    'mosaic',
    rows.map(({ p, w }) => [add(p, s, -w), add(p, s, w)]),
    'floor',
  )
  const vault = rows.map((row) => row.curve)
  skin(
    b,
    (i, j) =>
      i % 14 < 5 && j >= (form === 1 ? 4 : 10) && j <= (form === 1 ? 8 : 14) ? 'skyhole' : 'porcelain',
    vault,
    'solid',
    false,
    springing(vault),
  )
  for (let i = 2; i < rows.length - 2; i += 14) {
    const { p, h, w, curve } = rows[i]
    b.lamp(lift(p, h * 0.68), service ? 0x68c5dd : 0xf2fcff, w > 4 ? 47 : 18, 11)
    if (w < 3.42) tube(b, 'lapis', curve, 0.058, 8)
    else b.effect('shaft', lift(p, h * 0.88), { height: h * 0.88, radius: 1.49 })
  }
  for (let i = 1; i < rows.length; i += 7) {
    const { curve, p, h } = rows[i]
    // Ribbed light wells, open at the centre. Keep mouldings out of
    // the playable cross section where the roof descends at the walls.
    const rib = curve.map(q => lift(lerp(q, lift(p, h * 0.45), 0.014), -0.041))
    tube(b, 'mosaic', rib, 0.084, 10)
    if (i % 14 === 1)
      tube(b, 'lapis', rib.map(q => lift(q, -0.072)), 0.026, 7)
    for (const j of [0, 24]) {
      const v = rib[j]
      const base = [v[0], p[1], v[2]]
      pin(b, 'porcelain', base, v, 0.084)
      collar(b, 'lapis', lift(base, 0.27), [0, 1, 0], 0.097, 0.119)
    }
  }
  for (let i = 7; i < rows.length - 7; i += 8) {
    const { p, w, h } = rows[i],
      j = i % 16 === 7 ? -1 : 1
    if (w < 3.84) continue
    const q = add(p, s, j * w * 0.52)
    const base = lift(q, -0.73)
    const size = r.range(0.53, Math.min(1.62, w * 0.29))
    const rings = sample(11, (t) =>
      sample(24, (f) =>
        polar(base, f * TAU, size * (1 + 0.46 * (1 - t) ** 9 + 0.96 * t ** 5), t * (h + 1.72)),
      ),
    )
    skin(b, 'porcelain', rings, 'solid', false, courses(rings, TILES.porcelain))
    tube(
      b,
      'lapis',
      sample(24, (t) => polar(q, t * TAU, size * 1.06, 1.32)),
      0.061,
      5,
    )
    const spot = add(p, s, -j * (w - 1.36))
    if (form === 1 || form === 3) {
      model(b, i % 3 === 0 ? 'pool/lounger' : 'pool/bandai', spot, a - Math.PI / 2, 0.78, 0.79, 1.86)
    } else if (form === 2) {
      // Clamp the riser to the flared column, keeping the spray in the
      // crossing without placing a freestanding pipe in the walking line.
      const n = add(q, s, -j * size)
      tube(b, 'trim', [n, lift(n, 2.27), lift(add(n, s, j * 0.72), 2.27)], 0.066, 9)
      column(b, 'trim', lift(add(n, s, j * 0.72), 2.19), 0.225, 0.12, 11, 'detail')
      b.effect('drips', lift(add(n, s, j * 0.72), 2.17), { width: 0.34, height: 2.17 })
      b.prop('props/water-tap', lift(n, 1.04), a, 0.86)
    } else {
      box(b, 'porcelain', lift(spot, -0.36), 3.69, 0.94, 1.12, a)
      b.prop('pool/kickboard', lift(spot, 0.59), a + 0.18, 0.92)
    }
    b.lamp(lift(spot, 2.43), 0x7dc8ee, 21, 8)
  }
  return [rows[0], rows.at(-1)]
}

// Bond the actual cross-section to the two vertices of the opening.
// Only closing the wall up to a polar angle leaves a gap on the far side.
function reveal(b, row, left, right, height) {
  const { p, curve } = row
  const foot = (q) => [q[0], p[1], q[2]]
  const up = (q) => [q[0], height, q[2]]
  if (dist(curve[0], right) < dist(curve[0], left)) [left, right] = [right, left]
  const span = [left, foot(curve[0]), ...curve, foot(curve.at(-1)), right]
  strip(
    b,
    'porcelain',
    span.map((q) => [q, up(q)]),
  )
  tube(b, 'lapis', span.slice(1, -1), 0.037, 7)
}

function basin(b, v, r) {
  const { p, radius: R, passages, index } = v
  const phase = r.range(0, TAU)
  const n = 92
  const point = (a, f, y = 0) => polar(p, a, R * f, y)
  const song = r.int(2, 5)
  const depth = r.range(1.38, 1.78)
  const roof = r.range(5.38, 7.61)
  observation(b, v, roof)
  const shore = (a, t) => t + (1 - t) * t * 0.34 * Math.cos(song * a + phase)
  const bed = sample(22, (t) =>
    sample(n, (f) => {
      const a = f * TAU
      const dip = smooth((0.754 - t) * 3.17)
      const shift = (index % 2 === 0 ? 0.21 : 1.04) * Math.exp(-Math.pow(Math.sin(a - phase) * t * 8, 2))
      return point(a, shore(a, t), -(depth - shift) * dip)
    }),
  )
  skin(b, (i) => (i === 16 ? 'lapis' : 'mosaic'), bed, 'floor', false, plan)
  // The outer rim is perfectly level to meet the aqueduct. The upper
  // wall bows inwards into a lantern and is interrupted at every portal.
  const rim = bed.at(-1)
  skimmer(b, p, R)
  const ceiling = sample(14, (t) =>
    sample(n, (f) => point(f * TAU, 1 - t * 0.81, roof + t * 1.23 + 0.54 * Math.sin(f * TAU * song) * t)),
  )
  skin(b, 'porcelain', ceiling, 'solid', false, plan)
  const lantern = ceiling.at(-1)
  tube(b, 'lapis', lantern, 0.092, 8)
  const apex = lift(p, roof + 1.55)
  for (let j = 0; j < n; j += 4) {
    beam(b, 'trim', apex, lantern[j], 0.063, 0.107, false)
    if (j % 8 === 0)
      tube(b, 'mosaic', ceiling.map(row => lift(row[j], -0.04)), 0.119, 8)
  }
  const windowLight = b.lamp(lift(p, roof - 0.06), 0xbff6ff, 172, 21, {
    cue: 'water',
    down: 0.76,
    size: 0.72,
    pattern: 3,
  })
  // Whole tiles around the drum. Counting afresh on every facet would leave
  // a column of cut tiles each metre.
  const around = Math.round(TAU * R * TILES.porcelain) / TILES.porcelain / n
  for (let j = 0; j < n; j++) {
    const a = (TAU * (j + 0.5)) / n
    const h = roof
    const tiled = (low) => [[j, low], [j + 1, low], [j + 1, h], [j, h]].map(([u, v]) => [u * around, v])
    b.diffuser(windowLight, () =>
      b.tri('skyhole', lift(p, roof + 1.62), ceiling.at(-1)[j], ceiling.at(-1)[j + 1], 'detail'),
    )
    const x = rim[j],
      z = rim[j + 1]
    const gap = passages.some(({ a: axis, half }) => Math.cos(a - axis) > Math.cos(half))
    if (!gap) {
      b.quad('porcelain', x, z, lift(z, h), lift(x, h), 'solid', tiled(0))
      const rimwear = [x, z].map((q) => lerp(q, p, 0.003))
      strip(
        b,
        'lapis',
        rimwear.map((q) => [lift(q, 1.07), lift(q, 1.29)]),
        'detail',
      )
    } else b.quad('porcelain', lift(x, h - 0.21), lift(z, h - 0.21), lift(z, h), lift(x, h), 'solid', tiled(h - 0.21))
  }
  for (const { row, a: axis, half } of passages) {
    const rimOf = (a) => rim[(Math.round((n * a) / TAU) + n * 3) % n]
    reveal(b, row, rimOf(axis - half), rimOf(axis + half), p[1] + roof + 0.57)
  }
  const w = 7 + (index % 5)
  const columns = []
  for (let j = 0; j < w; j++) {
    const a = (TAU * j) / w + phase
    const q = point(a, r.range(0.34, 0.58))
    columns.push(q)
    const foot = lift(q, -depth - 0.05)
    const rings = sample(9, (t) =>
      sample(20, (u) => polar(foot, u * TAU, 0.55 + Math.pow(t, 6) * 2.09, t * (roof + depth + 1.39))),
    )
    skin(b, 'porcelain', rings, 'solid', false, courses(rings, TILES.porcelain))
    tube(
      b,
      'lapis',
      sample(20, (u) => polar(q, u * TAU, 0.571, 0.21)),
      0.031,
      6,
    )
    if (j % 2 === 0) {
      const base = polar(q, a + Math.PI, 0.558, 1.954)
      const axis = dir(a + Math.PI)
      collar(b, 'trim', base, axis, 0.217, 0.102)
      b.lamp(polar(q, a + Math.PI, 0.85, 1.962), 0x75ccf5, 15, 8,
        { cue: 'water', size: 0.149, pattern: 3, direction: axis, cutoff: 0.134 }, () =>
          box(b, 'cold', lift(add(base, axis, 0.067), -0.086), 0.037, 0.176, 0.234, a, 'detail'))
    }
    if (
      !passages.some(({ a: c }) => Math.cos(a - c) > 0.85) &&
      (v.exitAngle === undefined || Math.cos(a - v.exitAngle) < 0.91) &&
      (v.name !== 'Diving hall' || Math.sin(a) < 0.91)
    ) {
      const seat = point(a, 0.899)
      if (j % 3 === 2) model(b, 'pool/lounger', seat, a + 0.16, 0.73, 0.82, 1.94)
      else if (j % 3 === 1) model(b, 'pool/starting_block', seat, a + Math.PI / 2, 0.77, 0.79, 0.74)
      else model(b, 'props/wash-station', seat, a + Math.PI / 2, 1.48, 1.69, 0.89)
    }
  }
  if (index % 4 !== 1) arcade(b, columns, roof, index)
  for (const a of [phase, phase + Math.PI]) {
    b.prop('props/pool-ladder', point(a, 0.747, -1.31), a + Math.PI / 2, 1.14)
    const clip = point(a, 0.77, 0.68)
    pin(b, 'trim', point(a, 0.77, -0.31), clip, 0.053)
    collar(b, 'trim', point(a, 0.77, 0.019), [0, 1, 0], 0.157, 0.056)
    b.prop('props/water-tap', clip, a + Math.PI / 2, 0.82)
  }
  // Clocks, discharge heads and the waterline are tied to the local pool,
  // even where the diving hall is directly above the entrance.
  const pipe = phase + Math.PI * 0.5
  const nozzle = point(pipe, 0.52, 0.21)
  b.effect('pump', nozzle)
  if (index % 3 === 1) {
    const run = point(pipe, 0.39, roof - 0.31)
    tube(b, 'trim', [lift(run, 1.25), run, point(pipe, 0.23, roof - 0.29)], 0.104, 8)
    const head = point(pipe, 0.23, roof - 0.37)
    column(b, 'trim', head, 0.35, 0.13, 18, 'detail')
    b.effect('drips', head, { width: 0.46, height: roof + 0.12 })
  } else if (index % 3 === 0) {
    const guide = sample(35, (t) => point(pipe, (t - 0.5) * 1.87, 3.37 - 3.94 * t * (1 - t)))
    for (const anchor of [guide[0], guide.at(-1)])
      pin(b, 'trim', anchor, lift(anchor, roof - 2.9), 0.034)
    tube(b, 'trim', guide, 0.019, 5)
    for (let j = 1; j < guide.length - 1; j += 2) {
      b.tri(
        j % 4 === 1 ? 'lapis' : 'paint',
        guide[j - 1],
        guide[j],
        lift(lerp(guide[j - 1], guide[j], 0.5), -0.31),
        'detail',
      )
    }
  }
  const sign = passages[0]?.a
  if (Number.isFinite(sign)) {
    const u = point(sign, 0.91, 3.07)
    b.sign(u, sign + Math.PI, 2.42, v.name.toUpperCase(), 1 + index + '   /   THERMAL BATHS', 'blue')
    for (const t of [-1, 1]) {
      const end = polar(u, sign + Math.PI / 2, 1.07 * t, 0.26)
      tube(b, 'trim', [end, lift(end, roof - 3.1)], 0.026, 5)
    }
  }
  const wl = p[1] - 1.7
  b.effect('vapour', lift(p, -1.28), { radius: R * 0.85, height: 0.98, rise: b.data.tide.rise, density: 0.113 })
  b.data.tide.ponds.push({ x: p[0], z: p[2], radius: R, low: wl })
  b.motion({ joint: 'baths', delta: [0, b.data.tide.rise, 0], water: true }, () => {
    if (index % 3 === 1) b.effect('foam', point(pipe, 0.23, -1.7))
    const water = sample(n, (t) => point(t * TAU, 0.98, -1.7))
    for (let i = 0; i < n; i++) b.tri('poolwater', lift(p, -1.7), water[i], water[i + 1], 'detail')
    for (let j = -6; j <= 6; j++) {
      const t = j * 0.082
      b.prop('props/lane-float', point(phase, t, -1.73), phase, 0.88)
    }
  })
  b.effect('shaft', lift(p, roof + 1.27), { height: roof + 1.42, radius: R * 0.18 })
  b.mark(v.name, point(phase + Math.PI * 0.5, 0.86))
}

function terraces(b, at, length, r) {
  const levels = b.plan?.levels ?? 5
  const spread = 1 + 0.14 * b.sizeStep
  const basins = []
  const pad = (name, x, y, z, radius) => {
    const v = { p: [x * spread, y, (z + 42) * spread - 42 - length], name, index: basins.length, radius, passages: [] }
    basins.push(v)
    return v
  }
  const inlet = pad('Foot baths', r.range(-3, 3), 0.31, -42, r.range(15, 19))
  const end = pad('Sun bath', r.range(-10, 10), 9.87, -144, 20.18)
  let high = levels >= 5 ? pad('Diving hall', r.range(-4, 4), 19.62, -42, 15.41) : end
  const connect = (a, c, small = false) => {
    const f = angle(a.p, c.p),
      g = f + Math.PI
    const [start, end] = aqueduct(b, polar(a.p, f, a.radius - 0.83), polar(c.p, g, c.radius - 0.83), r, small)
    a.passages.push({ row: start, a: f, half: (start.w + 0.81) / a.radius })
    c.passages.push({ row: end, a: g, half: (end.w + 0.81) / c.radius })
  }
  b.data.tide.ponds = []
  b.storey('Bathhouse', 0.32)
  b.storey('Training pools', 4.87)
  b.storey('Sun bath', 9.87)
  if (levels >= 4) b.storey('Upper pools', 14.88)
  if (levels >= 5) b.storey('Diving hall', 19.62)
  const diversion = r.pick([-1, 1])
  const skipSide = r.chance(0.48)
  for (const s of [-1, 1]) {
    const a = pad(
      s > 0 ? 'Training' : 'Steam room',
      s * r.range(43, 55),
      r.range(3.47, 5.78),
      r.range(-77, -64),
      r.range(12.84, 18.67),
    )
    const c = levels >= 4 ? pad(
      s > 0 ? 'Quiet pool' : 'Hydrotherapy',
      s * r.range(61, 78),
      r.range(13.14, 15.84),
      r.range(-139, -124),
      r.range(13.65, 16.11),
    ) : null
    const from = at(s * 7.25, -length + 0.36)
    const theta = Math.PI / 2 - s * 0.45
    const [head, last] = aqueduct(b, from, polar(inlet.p, theta, inlet.radius - 0.92), r, true)
    inlet.passages.push({ row: last, a: theta, half: 2.41 / inlet.radius })
    reveal(b, head, at(s * 5.41, -length), at(s * 9.16, -length), 10)
    connect(inlet, a)
    if (levels < 5) {
      connect(a, end, s < 0)
      if (c) {
        connect(end, c)
        if (s === diversion) high = c
      }
      continue
    }
    const jet = pad(
      s === diversion ? 'Scalding baths' : 'Plunge',
      s * r.range(92, 108),
      s === diversion ? 7.32 : 16.27,
      r.range(-102, -81),
      r.range(10.9, 13.31),
    )
    if (s === diversion) {
      connect(a, jet, true)
      const saddle = pad('Mineral spring', s * r.range(46, 59), 8.77, -169, r.range(12, 16))
      connect(jet, saddle)
      connect(saddle, end)
      if (!skipSide) connect(a, end, s < 0)
      connect(c, high)
    } else {
      connect(a, end, s < 0)
      connect(c, jet)
      if (skipSide) connect(c, high)
      else connect(jet, high, true)
    }
    connect(end, c, s > 0)
  }
  // Fold the upper aqueduct into a helix. Five landings per turn
  // leave clearance for a vaulted roof and the pool bottom above it.
  for (let k = 5; k < levels; k++) {
    // Leave through the old south exit. The north half of the diving
    // hall already has portals to the two original aqueducts.
    const a = -Math.PI * 0.5 + diversion * (k - 4) * TAU / 5
    const radius = r.range(49.3, 53.1)
    const y = 19.62 + (k - 4) * 5.18
    const name = k === levels - 1 ? 'High dive' : 'Thermal baths ' + (k + 1)
    const next = pad(name, radius * Math.cos(a), y, 9 + radius * Math.sin(a), r.range(13.6, 16.2))
    b.storey(name, y)
    connect(high, next, k % 3 === 0)
    high = next
  }
  const facing = levels === 5 ? Math.PI / 2 :
    high.passages.length === 1 ? high.passages[0].a + Math.PI : -Math.PI / 2
  high.exitAngle = facing
  for (const v of basins) basin(b, v, r)
  const q = polar(high.p, facing, high.radius - 1.37)
  b.prop('props/noren', lift(q, 2.51), Math.PI, 1.36)
  threshold(b, q, facing - Math.PI, 'lapis')
}

export function poolrooms(b) {
  const r = b.random('baths'),
    width = r.range(15.43, 19.4),
    length = r.pick([28, 35, 42]) + 5 * b.sizeStep
  const phase = r.range(0, TAU),
    count = r.int(5, 8)
  const wave = (z) => 2.71 * Math.sin(0.181 * z + phase) + 0.81 * Math.cos(0.55 * z)
  const boundary = (z) => width + wave(z) * 0.78
  const pools = []
  for (let i = 0; i < count; i++) {
    const z = mix(-length + 9, length - 8, i / (count - 1))
    pools.push({
      x: r.range(-7.4, 6.52),
      z,
      w: r.range(3.99, 7.74),
      l: r.range(4.1, 9.26),
      y: r.range(1.07, 1.95),
    })
  }
  const sculpt = (x, z) => {
    let depth = 0
    for (const v of pools) {
      const d = Math.hypot((x - v.x) / v.w, (z - v.z) / v.l)
      depth = Math.max(depth, v.y * smooth((1.26 - d) * 1.45))
    }
    depth = Math.max(
      depth,
      1.6 * smooth((6.8 - Math.abs(x - wave(z))) / 4.7) * smooth((length - 6 - Math.abs(z)) * 0.31),
    )
    const margin = smooth((Math.abs(x) - boundary(z) + 2) * 0.59)
    return (
      0.32 +
      0.064 * Math.sin(z * 0.37 + x * 0.71) -
      depth * smooth((length - 6 - Math.abs(z)) * 0.226) +
      0.42 * margin
    )
  }
  const roof = (x, z) =>
    Math.max(
      2.26 + 0.93 * smooth((Math.abs(x) - 8.21) / 4.37),
      3.56 +
        1.76 * Math.sin(z * 0.246 + phase) +
        1.62 * (1 + Math.cos(x * 0.37 + z * 0.1)) +
        0.32 * Math.sin(0.69 * x - 0.16 * z),
    )
  Object.assign(b.data, {
    variant: count + ' spill pools',
    surface: 'tile',
    spacing: 0.46,
    tide: { low: -1.38, rise: 1.47, wade: 0.73 },
    cycle: { initial: 1, period: 79, travel: 9, warning: 8, names: ['Drained', 'Full basin'] },
    climate: {
      sky: 0xd9ffff,
      fog: 0x6e98a6,
      density: 0.03,
      intensity: 0.41,
      ambient: 0xe7faff,
      bounce: 0x8ecbd3,
      sun: 0xb8e8ff,
      sunPower: 2.76,
      sunDisk: 0.031,
      direction: [0.12, 0.94, -0.23],
      exposure: 0.76,
    },
  })
  const extent = width + 4
  const at = terrain(b, extent * 2, length * 2, 0.68, sculpt, 'mosaic')
  const ceiling = sample(Math.ceil((length * 2) / 0.86), (u) => {
    const z = mix(-length, length, u)
    return sample(54, (v) => {
      const x = mix(-extent, extent, v)
      return [x, roof(x, z), z]
    })
  })
  // Actual apertures in the curved ceiling. Build reveals up to a flat
  // diffuser rather than letting a luminous disc cut through a low vault.
  const openings = new Set()
  for (const [k, pool] of pools.entries()) {
    const j = k % 2 ? 27 : 23
    const i = Math.round(((pool.z + length) / (2 * length)) * (ceiling.length - 1))
    const rim = []
    for (let u = j - 2; u < j + 2; u++) rim.push(ceiling[i - 1][u])
    for (let v = i - 1; v < i + 1; v++) rim.push(ceiling[v][j + 2])
    for (let u = j + 2; u > j - 2; u--) rim.push(ceiling[i + 1][u])
    for (let v = i + 1; v > i - 1; v--) rim.push(ceiling[v][j - 2])
    rim.push(rim[0])
    for (let v = i - 1; v < i + 1; v++) for (let u = j - 2; u < j + 2; u++) openings.add(v * 55 + u)
    const top = Math.max(...rim.map((q) => q[1])) + 1.49
    const [x, y, z] = ceiling[i][j]
    const up = (q) => [q[0], top, q[2]]
    strip(
      b,
      'porcelain',
      rim.map((q) => [q, up(q)]),
    )
    b.lamp([x, y - 0.13, z], 0xf3fcff, 43, 14, { cue: 'water', down: 0.85, span: 1.96, size: 0.36 }, () => {
      for (let m = 1; m < rim.length; m++) b.tri('skyhole', [x, top, z], up(rim[m - 1]), up(rim[m]), 'detail')
    })
    for (let u = j - 1; u <= j + 1; u++)
      tube(
        b,
        'trim',
        [up(ceiling[i - 1][u]), up(ceiling[i + 1][u])].map((q) => lift(q, -0.05)),
        0.033,
        6,
      )
    b.effect('shaft', [x, top, z], { height: top + 1.34, radius: 1.05 })
    b.effect('vapour', [x, -1.05, z], { radius: 6.7, height: 1.18, rise: b.data.tide.rise, density: 0.079 })
  }
  skin(b, (i, j) => (openings.has(i * 55 + j) ? false : 'porcelain'), ceiling, 'solid', false, plan)
  for (const s of [-1, 1]) {
    const curve = sample(92, (t) => {
      const z = mix(-length, length, t),
        x = boundary(z) * s
      return sample(14, (f) => [x - s * f ** 4 * 1.24, mix(-2.3, roof(x, z) + 1.45, f), z])
    })
    skin(b, 'porcelain', curve)
    if (s === 1) box(b, 'porcelain', [0, -2.3, length], 2 * extent, 14, 0.22)
    else {
      box(b, 'porcelain', [0, -2.3, -length], 10.82, 14, 0.22)
      for (const side of [-1, 1])
        box(b, 'porcelain', [side * (extent + 9.16) * 0.5, -2.3, -length], extent - 9.16, 14, 0.22)
    }
  }
  for (let i = 0; i < count; i++) {
    const { x, z, w } = pools[i]
    for (const s of [-1, 1]) {
      const cx = s * mix(6.11, 10.8, r.next())
      if (Math.abs(z) > length - 11 && s > 0) continue
      funnel(b, [cx, 0, z], r.range(0.64, 1.51), roof)
    }
    ladder(b, at(x - w * 1.05, z), Math.PI)
    if (i % 2) {
      const p = at(11.65, z, 0)
      model(b, 'pool/lounger', p, -0.18, 0.73, 0.74, 1.98)
    }
  }
  cascade(b, wave(0), 0, 6, width * 0.6)
  const deep = at(wave(0), 0)
  b.data.probes[0].p = deep
  const ix = 7.53,
    iz = length - 5.21
  const switchAt = at(ix + 1.8, iz)
  column(b, 'porcelain', lift(switchAt, -0.32), 0.32, 1.75, 16)
  switchbox(b, add(switchAt, [-0.39, 1.11, 0]), Math.PI, 'Operate pool drain')
  b.sign(add(switchAt, [-0.338, 1.37, 0]), Math.PI, 0.56, 'DRAIN', '', 'blue')
  model(b, 'pool/lifeguard_chair', at(ix - 3, iz - 1.07), Math.PI, 0.91, 2.07, 1.28)
  const z = iz - 6.8
  // The vault undulates with the seed. Hang in the highest part of the
  // cross-section and drive each hanger into its own ceiling sample.
  const x = [-4, -2, 0, 2, 4].reduce((a, c) => roof(a, z) > roof(c, z) ? a : c)
  const y = Math.min(3.97, roof(x, z) - 1.05)
  if (y > 3.19) {
    const q = [x, y, z]
    for (const s of [-1, 1]) {
      const u = x + s * 0.35
      pin(b, 'trim', [u, y + 0.53, z], [u, roof(u, z) + 0.11, z], 0.039)
    }
    paceClock(b, q, Math.PI / 2)
  }
  model(b, 'pool/lost_bin', at(-10.81, -length + 4.6), 0.22, 1.28, 0.96, 0.78)
  model(b, 'props/wash-station', at(-9.17, length - 2.16), Math.PI, 1.25, 1.48, 1.16)
  b.motion({ delta: [0, b.data.tide.rise, 0], water: true }, () => {
    const y = b.data.tide.low
    b.quad(
      'poolwater',
      [-extent, y, -length],
      [extent, y, -length],
      [extent, y, length],
      [-extent, y, length],
      'detail',
    )
    for (const v of pools.slice(1))
      model(b, 'pool/kickboard', [v.x, y - 0.019, v.z], v.x, 0.35, 0.06, 0.57, 'detail')
    for (let i = 0; i < 15; i++)
      b.prop('props/lane-float', [
        pools[0].x - 2.31 + i * 0.33,
        y - 0.072,
        pools[0].z + 0.11 * Math.cos(i * 0.43),
      ])
  })
  b.start(at(ix, iz), [0, 0, length - 15])
  terraces(b, at, length, b.random('terraces'))
}
