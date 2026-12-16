import {
  add,
  angle,
  bezier,
  box,
  column,
  dir,
  dist,
  lerp,
  lift,
  local,
  mix,
  polar,
  railing,
  sample,
  side,
  skin,
  smooth,
  strip,
  TAU,
  tube,
} from '../shape.js'
import { cage, model, threshold } from '../kit.js'
import { beam, collar, pin, plate } from '../stock.js'
import { flange } from './latticeSteel.js'

const circular = (a) => ((a % TAU) + TAU) % TAU

// A drainage district is laid out from spaced survey points. Each storey
// has its own planar tree, then cross-cuts, then wet shortcuts. No trunk,
// preferred compass direction or fixed ordering of the junctions.
const flat = (p, q) => Math.hypot(p[0] - q[0], p[2] - q[2])
const orient = (a, b, p) => (b[0] - a[0]) * (p[2] - a[2]) - (b[2] - a[2]) * (p[0] - a[0])
function cuts(a, c, p, q) {
  return orient(a, c, p) * orient(a, c, q) < 0 && orient(p, q, a) * orient(p, q, c) < 0
}

function network(b) {
  const r = b.random('basin')
  b.data.descents = []
  const usual = 3 + Number(b.data.level >= 3 || r.chance(0.29)) + Number(b.data.level >= 7)
  const levels = b.plan?.levels ?? usual
  const nodes = [],
    edges = [],
    drums = [],
    maps = []
  const well = (p, type = 'join', radius = r.range(1.95, 3.1)) => {
    const v = { p, type, r: radius, links: [], id: nodes.length }
    nodes.push(v)
    return v
  }
  function link(a, c, type = 'brick', width = r.range(0.88, 1.37)) {
    const e = { a, c, type, width, id: edges.length }
    edges.push(e)
    for (const [u, v] of [
      [a, c],
      [c, a],
    ])
      u.links.push({ e, angle: circular(angle(u.p, v.p)) })
    return e
  }
  const bearing = r.range(-Math.PI, Math.PI)
  let entries = [bearing]
  const pitch = r.range(12.4, 13.4)
  const names = [
    'Interceptor',
    ...r.shuffle(['Iron works', 'Storm relief', 'Old culverts', 'Sediment beds']).slice(0, levels - 2),
    'Outfall',
  ]
  while (names.length < levels) names.splice(-1, 0, 'Collector B' + names.length)
  let prior
  const extent = r.range(40.5, 44.5) + 9 * b.sizeStep
  for (let k = 0; k < levels; k++) {
    const y = -k * pitch
    b.storey(names[k], y)
    const first = k === 0,
      last = k === levels - 1
    const phase = (first ? bearing : (entries[0] + entries[1]) / 2) + Math.PI + r.range(-0.49, 0.49)
    const ends = last ? [phase] : [phase - r.range(0.52, 0.85), phase + r.range(0.5, 0.86)]
    const incoming = entries.map((a) => well(polar([0, y, 0], a, extent), first ? 'fork' : 'gate', 3.69))
    const outgoing = ends.map((a) =>
      well(polar([0, y, 0], a, extent), last ? 'outlet' : 'gate', last ? 3.92 : 3.45),
    )
    if (first) {
      const start = well(polar(incoming[0].p, bearing, r.range(11.3, 14.8), 0.82), 'blind')
      link(start, incoming[0], 'inlet', r.range(1.24, 1.61))
    } else {
      for (const [j, a] of entries.entries()) {
        const high = prior[j],
          low = incoming[j]
        if (j === prior.winder) {
          const top = well(polar(high.p, a, 18.9), 'drum', 6.92)
          const bottom = well(polar(low.p, a, 18.9), 'drum', 6.92)
          link(high, top, 'iron', 1.26)
          link(low, bottom, 'high', 1.26)
          drums.push({ top, bottom, k, spin: r.pick([-1, 1]) })
          b.data.descents.push({ type: 'overflow', p: high.p, q: low.p, k })
        } else {
          const at = local(high.p, a)
          const side = r.pick([-1, 1])
          const a1 = well(at(r.range(16, 20), -pitch * 0.315, side * 10.3), 'screen', 2.82)
          const a2 = well(at(r.range(16, 20), -pitch * 0.685, -side * 11.2), 'screen', 2.72)
          link(high, a1, 'high', 1.28)
          link(a1, a2, 'iron', 1.02)
          link(a2, low, 'root', 1.15)
          b.data.descents.push({ type: 'interceptor', p: high.p, q: low.p, k })
        }
      }
    }
    const wells = [...incoming, ...outgoing]
    const count = r.int(18, 22) + (b.data.level > 4 ? 3 : 0) + b.sizeStep * 7
    const bias = r.range(-0.28, 0.28)
    for (let tries = 0; wells.length < count && tries < 1800; tries++) {
      const t = r.range(0, TAU)
      const rad = Math.sqrt(r.next()) * (extent - 3.4)
      const p = polar([0, y, 0], t, rad, r.range(-0.7, 0.7) + bias * rad * Math.sin(t - phase) * 0.11)
      if (wells.every((v) => flat(p, v.p) > 13.16)) wells.push(well(p))
    }
    // The minimum tree cannot cross and its internal angles are >=60°.
    // Additional links need both empty space and a proper pier at each mouth.
    const candidates = []
    for (const [j, a] of wells.entries())
      for (const c of wells.slice(j + 1)) candidates.push({ a, c, d: flat(a.p, c.p) })
    candidates.sort((a, c) => a.d - c.d)
    const cluster = new Map(wells.map((v) => [v, v]))
    const reach = []
    const cut = ({ a, c }) => {
      const material =
        k === 0
          ? ['root', 'brick', 'brick', 'iron']
          : k === levels - 1
            ? ['iron', 'iron', 'high', 'brick']
            : ['root', 'brick', 'high', 'iron']
      const e = link(a, c, r.pick(material), r.chance(0.22) ? r.range(1.32, 1.73) : r.range(0.886, 1.25))
      reach.push(e)
      return e
    }
    for (const pair of candidates) {
      const src = cluster.get(pair.a),
        dst = cluster.get(pair.c)
      if (src === dst) continue
      cut(pair)
      for (const w of wells) if (cluster.get(w) === dst) cluster.set(w, src)
    }
    const safe = (a, c) => a.links.every((l) => Math.cos(l.angle - angle(a.p, c.p)) < 0.63)
    const options = candidates.filter(({ a, c, d }) => d < 32 && safe(a, c) && safe(c, a))
    const extras = []
    for (const pair of r.shuffle(options)) {
      const { a, c } = pair
      if (!safe(a, c) || !safe(c, a)) continue
      if (reach.some((e) => cuts(a.p, c.p, e.a.p, e.c.p))) continue
      // Respect the entire vault, not just its centreline.
      const clear = wells.every(
        (v) =>
          v === a ||
          v === c ||
          Math.abs(orient(a.p, c.p, v.p)) / pair.d > 7.2 ||
          flat(v.p, a.p) ** 2 + pair.d ** 2 < flat(v.p, c.p) ** 2 ||
          flat(v.p, c.p) ** 2 + pair.d ** 2 < flat(v.p, a.p) ** 2,
      )
      if (!clear) continue
      extras.push(cut(pair))
      if (extras.length >= Math.round(wells.length * 0.38)) break
    }
    // Move a siphon onto the long way round some loops. The dry spanning
    // network must stay connected even when every grille is closed.
    const wet = r.shuffle(extras).slice(0, Math.max(1, Math.ceil(extras.length * 0.36)))
    for (const e of wet) {
      e.type = 'siphon'
      e.width = r.range(0.89, 1.05)
    }
    const inner = r.shuffle(wells.filter((v) => v.type === 'join'))
    for (const [i, v] of inner.entries()) {
      if (v.links.length === 1) v.type = 'blind'
      else if (i === 0 || i === 6) {
        v.type = 'pump'
        v.r = 4.83
      } else if (v.links.length >= 3) {
        v.type = r.pick(['shaft', 'cistern', 'filter'])
        v.r = r.range(3.13, 4.29)
      } else if (r.chance(0.4)) v.type = r.pick(['shaft', 'screen'])
    }
    for (const v of [...wells, ...nodes.filter((v) => v.deck == null)]) {
      v.deck = k
      v.name = names[k]
    }
    prior = outgoing
    prior.winder = r.int(0, 1)
    entries = ends
    maps.push({ wells: wells.length, loops: extras.length, wet: wet.length, ends: ends.length })
  }
  b.data.catchment = {
    tiers: maps,
    junctions: nodes.filter((n) => n.links.length >= 3).length,
    branches: edges.length,
  }
  // Each mouth is a chord. Limit both angular half-widths at acute
  // confluences so that the solid masonry between them never overlaps.
  for (const v of nodes) {
    const links = v.links.sort((a, c) => a.angle - c.angle)
    for (let i = 0; i < links.length; i++) {
      const l = links[i]
      const before = circular(l.angle - links[(i + links.length - 1) % links.length].angle) || TAU
      const after = circular(links[(i + 1) % links.length].angle - l.angle) || TAU
      l.limit = Math.min(0.97, Math.min(before, after) * 0.447)
      v.r = Math.max(v.r, 0.85 / Math.sin(l.limit))
    }
    for (const l of links) {
      const { e, angle: a } = l
      l.w = Math.min(e.width, v.r * Math.sin(l.limit))
      l.half = Math.asin(l.w / v.r)
      l.p = polar(v.p, a, Math.sqrt(v.r * v.r - l.w * l.w))
      e[e.a === v ? 'from' : 'to'] = l
    }
  }
  b.data.drop = -pitch * (levels - 1) - 11
  b.data.variant = levels + ' strata · ' + nodes.length + ' chambers'
  return { nodes, edges, drums }
}

// The masonry is cut twice on the same bearing. A full-turn cast-iron
// gallery follows the inside wall all the way down. The lower landing lies
// directly below the upper one. Both look into the same open plunge pool.
function overflow(b, { top, bottom, k, spin }) {
  const p = bottom.p,
    height = top.p[1] - p[1],
    radius = top.r
  const a = top.links[0].angle,
    h = top.links[0].half
  const r = b.random('drop/' + k)
  const at = (t, rad, y) => polar(p, a + spin * TAU * t, rad, y)
  const arc = sample(66, (t) => polar(p, a + h + t * (TAU - 2 * h), radius))
  strip(
    b,
    'moss',
    arc.map((q) => [lift(q, -3.32), lift(q, height + 4.84)]),
  )
  for (const [v, limit] of [
    [top, 4.84],
    [bottom, height],
  ]) {
    const { ring } = v.links[0]
    const left = ring[0],
      right = ring.at(-1)
    const head = lift(lerp(left, right, 0.5), limit)
    const chain = [lift(left, limit), ...ring, lift(right, limit)]
    for (let j = 1; j < chain.length; j++) b.tri('brick', head, chain[j - 1], chain[j])
    tube(b, 'stone', ring, 0.093, 7, 'detail', false)
  }
  const [u, w] = [bottom.links[0].ring[0], bottom.links[0].ring.at(-1)]
  b.quad('stone', lift(u, -3.32), u, w, lift(w, -3.32))
  const y = (t) => height * (1 - Math.max(0, Math.min(1, (t - 0.077) / 0.846)))
  const grate = sample(110, (t) => [at(t, radius - 2.59, y(t)), at(t, radius + 0.012, y(t))])
  strip(b, 'iron', grate, 'floor')
  const inner = grate.map((v) => v[0])
  strip(
    b,
    'rust',
    inner.map((q) => [lift(q, -0.23), q]),
    'detail',
  )
  railing(b, 'hazard', inner, 1.06, 0.047, 1.37)
  // A continuous power run below the inner edge. Match the two short
  // landings and the helical grade of the walking surface exactly.
  for (const dy of [-0.32, -0.55])
    tube(b, dy < -0.4 ? 'red' : 'rubber', inner.map(q => lift(q, dy)), 0.066, 9)
  for (let i = 0; i < inner.length; i += 5) {
    const [u, v] = grate[i]
    const yaw = angle(u, v)
    beam(b, 'steel', lift(u, -0.18), lift(v, -0.18), 0.16, 0.28)
    plate(b, 'flange', lift(u, -0.39), 0.173, 0.654, 0.122, yaw)
    plate(b, 'flange', lift(v, -0.31), 0.176, 0.643, 0.43, yaw)
    for (const s of [-1, 1]) {
      const q = polar(v, yaw + Math.PI / 2, s * 0.13, -0.42)
      pin(b, 'iron', polar(q, yaw, -0.139), q, 0.051)
    }
  }
  // A shallow dome of iron ribs sits against the cover of the shaft.
  const crown = lift(p, height + 4.26)
  for (const r of [1.27, 4.33, radius - 0.16])
    tube(b, 'flange', sample(72, (t) => polar(crown, t * TAU, r, r * 0.052)), 0.127, 9)
  for (let i = 0; i < 20; i++) {
    const phi = TAU * i / 20
    beam(b, 'rust', polar(crown, phi, 1.27, 0.066), polar(crown, phi, radius, 0.36), 0.172, 0.3)
  }
  pin(b, 'steel', crown, lift(crown, 0.59), 1.31)
  b.lamp(lift(crown, -0.31), 0x8ad8ec, 96, 15, { down: 0.83, size: 0.61 },
    () => column(b, 'cold', lift(crown, -0.054), 1.16, 0.067, 36, 'detail'))
  for (const t of [0, 1]) {
    const end = t === 0 ? 1 : -1
    railing(b, 'rust', [at(t, radius - 2.55, y(t)), at(t, radius - 1.45, y(t))], 1.04)
    // A short flat lip over the end of the spiral guards the open drop.
    const row = sample(7, (f) => [
      at(t - end * f * 0.047, radius - 2.58, y(t)),
      at(t - end * f * 0.047, radius + 0.01, y(t)),
    ])
    strip(b, 'iron', row, 'floor')
    railing(b, 'rust', [...row.map((v) => v[0]), row.at(-1)[1]], 0.98)
  }
  for (let i = 0; i < 16; i++) {
    const t = (i + 0.57) / 16
    const place = at(t, radius - 0.18, y(t))
    tube(b, 'rust', [at(t, radius - 0.13, y(t) - 1.17), at(t, radius - 2.52, y(t) - 0.17)], 0.09, 6)
    if (i % 2 === 0) cage(b, lift(place, 1.62), a + spin * TAU * t + Math.PI, 18, i % 4 ? 0 : 2)
  }
  column(b, 'stone', lift(p, height + 4.74), radius + 0.08, 0.3, 52)
  column(b, 'water', lift(p, -2.72), radius, 0.03, 52, 'detail')
  for (let i = 0; i < 6; i++) {
    const z = (i + r.next() * 0.67) / 6
    const q = at(z, r.range(1.22, 2.55), -2.9)
    const scale = i === 0 ? 0.77 : r.range(0.13, 0.38)
    column(b, i % 2 ? 'iron' : 'rust', q, scale, height + 7.6, 16, 'solid')
    for (let j = 0; j < 6; j++) {
      const hub = lift(q, j * 3.15 + 0.51)
      flange(b, hub, [0, 1, 0], scale, i ? 5 : 12)
      if (j && !i) {
        for (const dir of [-1, 1]) {
          const yy = j * 3.15 - 0.54
          const seat = polar(q, a + 0.18 * dir, scale, yy)
          pin(b, 'red', lift(seat, -1.92), lift(seat, 0.93), 0.041)
        }
      }
    }
  }
  for (let j = 0; j < 2; j++) {
    const q = at(0.127 + j * 0.43, 3.38, height + 2)
    tube(b, 'rust', [at(0.127 + j * 0.43, 6.85, height + 2), q, lift(q, -0.87)], 0.43, 14)
    tube(b, 'water', [lift(q, -0.88), lift(q, -height - 4.81)], 0.34, 12)
    b.effect('vapour', lift(q, -height - 3.97), { radius: 4.88, height: 2.13, density: 0.186 })
  }
  b.lamp(lift(p, -1.37), 0x7ccebb, 98, 10)
  b.effect('pump', lift(p, -0.52))
  b.mark('Overflow ' + k, at(0.5, radius - 1.3, y(0.5)))
}

// A skewed horseshoe. Brick rings are laid along the true distance round
// the vault, including a toe that flares out under the spring line.
function profile(p, across, w, h, tilt, bloat) {
  const at = (x, y) => add(lift(p, y), across, x)
  const wall = h * 0.39
  return [
    at(-w, 0),
    at(-w * 1.04, wall * 0.55),
    ...sample(16, (t) => {
      const s = Math.sin(t * Math.PI)
      return at(-Math.cos(t * Math.PI) * w * (1 + bloat * s) + tilt * s, wall + s * (h - wall))
    }),
    at(w * 1.025, wall * 0.5),
    at(w, 0),
  ]
}

function runoff(b, rows, low) {
  b.motion(
    { joint: low ? 'low water' : 'channel water', delta: [0, low ? 0.61 : 0.255, 0], water: true },
    () => {
      strip(
        b,
        'water',
        rows.map(({ p, s, w, cut }) => {
          const y = low ? -0.106 : -0.071 + 0.082 * (1 - cut)
          return [add(lift(p, y), s, -w), add(lift(p, y), s, w)]
        }),
        'detail',
      )
    },
  )
}

function sluice(b, rows) {
  // Two combs rise from below the water. The cycle will hold both at
  // rest if an occupant is inside this run, even well away from either lip.
  b.data.refuges.push(rows.map(({ p, w }) => [...p, w + 0.36]))
  b.motion({ joint: 'sluices', delta: [0, 1.79, 0], from: 0.03, to: 0.76 }, () => {
    for (const row of [rows[1], rows.at(-2)]) {
      const at = local(row.p, row.a)
      const n = Math.ceil((row.w * 2) / 0.17)
      for (let j = 0; j <= n; j++) {
        const z = (j / n - 0.5) * 2 * row.w
        tube(b, 'rust', [at(0, -1.92, z), at(0, -0.3, z)], 0.027, 6)
      }
      box(b, 'hazard', at(0, -0.42, 0), 0.098, 0.088, 2 * row.w, row.a, 'detail')
      box(b, null, at(0, -1.92, 0), 0.088, 1.62, 2 * row.w, row.a, 'rail')
    }
  })
}

// Bolt two return pipes to the crown. Use the sampled vault itself: in a
// tight bend a fixed offset from the centre can cut through the masonry.
function returnMain(b, rows, type, id) {
  const r = b.random('returns/' + id)
  const intake = type === 'inlet'
  const radius = intake ? 0.096 : type === 'iron' ? 0.077 : 0.053
  const slot = id % 2 ? 8 : 12
  const stride = rows.length > 48 ? 10 : 7
  const runs = [slot, 10].map((j, i) => {
    const line = rows.map((row) => lift(row.arch[j], -0.137))
    const dia = i ? 0.032 : radius
    tube(b, i ? 'black' : 'steel', line, dia, i ? 8 : 14)
    for (const k of [0, rows.length - 1]) {
      const axis = dir(rows[k].a)
      const q = line[k]
      flange(b, q, axis, dia, i ? 0 : 6)
      // A capped, bolted gland at the chamber end, with a hanger from
      // the same section of arch rather than a floating end fitting.
      plate(b, 'rust', lift(q, 0.086), 0.13, 0.213, dia * 2.97, rows[k].a)
      collar(b, 'steel', q, axis, dia * 1.06, dia * 0.91)
    }
    return line
  })
  for (let k = 3; k < rows.length - 2; k += stride) {
    const row = rows[k]
    const a = runs[0][k],
      q = runs[1][k]
    const axis = dir(row.a)
    if ((k + id) % 3 === 1) flange(b, a, axis, radius, 6)
    else collar(b, 'flange', a, axis, radius * 1.17, 0.088)
    collar(b, 'trim', q, axis, 0.052, 0.077)
    beam(b, 'rust', lift(a, -0.066), lift(q, -0.066), 0.072, 0.042, false)
    for (const x of [a, q]) pin(b, 'trim', lift(x, -0.094), lift(x, 0.166), 0.024)
    if (r.chance(0.21))
      b.effect('drips', lift(a, -radius), { width: 0.076, height: a[1] - row.p[1] - radius })
  }
  // The open gutter belongs to the dry bank. Its kerb follows the bed
  // even on the far side of a steep spiral, and the water covers it.
  const lip = (row, t) => lift(lerp(row.floor[5], row.floor[6], t), 0.011)
  strip(
    b,
    'black',
    rows.map((v) => [lip(v, 0.09), lip(v, 0.278)]),
    'detail',
  )
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1],
      c = rows[i]
    for (const t of [0.09, 0.278]) beam(b, 'flange', lip(a, t), lip(c, t), 0.026, 0.017, false)
    b.relief(16, () => {
      for (let j = 0; j < 5; j++) {
        const p = (t) => lift(lerp(lip(a, t), lip(c, t), j / 5), 0.006)
        beam(b, 'flange', p(0.09), p(0.278), 0.033, 0.014)
      }
    })
  }
}

function conduit(b, e) {
  const { from, to, type } = e
  const r = b.random('cut/' + e.id)
  const low = type === 'siphon',
    inlet = type === 'inlet',
    iron = type === 'iron'
  const length = dist(from.p, to.p)
  // A cross-fall that works on level masonry can form a lip higher than
  // the toe allowance on a switchback. Flatten the bed on steep reaches.
  const grade = Math.abs(from.p[1] - to.p[1]) / length
  const a = dir(from.angle),
    s = side(a)
  let bend = length * r.range(0.083, 0.183) * r.pick([-1, 1])
  const phase = r.range(0, TAU),
    bulge = r.range(-0.16, 0.42)
  const baseHeight = low ? 1.37 : inlet ? 2.86 : r.range(2.2, 2.96)
  const path = (t) => {
    const p = bezier(from.p, add(from.p, a, length * 0.37), polar(to.p, to.angle, length * 0.37), to.p, t)
    const f = Math.sin(Math.PI * t) ** 2
    return lift(add(p, s, bend * f * (0.8 + 0.38 * Math.sin(t * TAU + phase))), low ? -0.43 * f : 0)
  }
  const n = Math.max(16, Math.ceil(length / 0.48))
  // A free centreline can turn so sharply that a bank doubles back onto
  // its previous row. A support ray then jumps between overlapping skins.
  // Limit bend locally to the surveyed chord and vault clearance. Do not
  // consume any further randomness or straighten the rest of the district.
  const normal = (t, i) =>
    side(dir(i === 0 ? from.angle : i === n ? to.angle + Math.PI : angle(path(t - 0.001), path(t + 0.001))))
  const radius = 1.13 * (Math.max(from.w, to.w) + Math.abs(bulge) + 0.055)
  for (let attempt = 0; attempt < 10; attempt++) {
    let factor = 1
    let previous = path(0),
      last = normal(0, 0)
    for (let i = 1; i <= n; i++) {
      const t = i / n,
        center = path(t),
        axis = normal(t, i)
      const dx = center[0] - previous[0],
        dz = center[2] - previous[2]
      const arc = radius * Math.abs((axis[0] - last[0]) * dx + (axis[2] - last[2]) * dz)
      if (arc > 0) factor = Math.min(factor, (0.84 * (dx * dx + dz * dz)) / arc)
      last = axis
      previous = center
    }
    if (factor >= 1) break
    bend *= factor
  }
  const rows = sample(n, (t, i) => {
    const p = path(t)
    const s = normal(t, i)
    const heading = Math.atan2(-s[0], s[2])
    const cut = smooth(Math.min(t, 1 - t) * 5)
    const belly = Math.sin(t * TAU + phase)
    const w = Math.max(
      low ? 0.695 : 0.824,
      mix(from.w, to.w, t) + cut * (bulge * belly + 0.055 * Math.sin(17 * t)),
    )
    const height = Math.max(
      low ? 1.28 : 2.31,
      baseHeight + cut * (low ? 0.075 : 0.31) * Math.cos(t * 7 + phase),
    )
    const arch = profile(p, s, w, height, 0.155 * cut * belly, iron ? 0 : 0.094 * belly)
    const drop =
      (inlet
        ? mix(0.158, 0.108, smooth(grade / 0.14))
        : low
          ? 0.1
          : mix(0.175, 0.05, smooth((grade - 0.065) / 0.113))) * cut
    const floor = [
      [-1, 0],
      [-0.83, -drop * 0.56],
      [-0.5, -drop],
      [0.06, -drop],
      [0.28, -drop * 0.82],
      [0.36, 0],
      [1, 0],
    ].map(([x, y]) => add(lift(p, y), s, x * w))
    const row = { p, a: heading, s, w, cut, height, arch, floor }
    if (i === 0) from.ring = arch
    if (i === n) to.ring = arch.toReversed()
    return row
  })
  skin(
    b,
    iron ? 'rust' : type === 'root' ? 'moss' : 'brick',
    rows.map((v) => v.arch),
  )
  skin(
    b,
    (_, j) => (j >= 5 ? 'stone' : 'moss'),
    rows.map((v) => v.floor),
    'floor',
  )
  runoff(b, rows, low)
  if (!low && (inlet || iron || (type !== 'root' && e.id % 4))) returnMain(b, rows, type, e.id)
  if (low) {
    sluice(b, rows)
    for (const end of [0, n]) {
      const row = rows[end],
        at = local(row.p, row.a + (end ? 0 : Math.PI))
      const v = at(0.084, 1.78, 0)
      b.sign(v, row.a + (end ? 0 : Math.PI), 0.94, 'LOW SIPHON', 'FLOOD GATE', 'warning')
      box(b, 'rust', at(0.03, 1.637, 0), 0.081, 0.29, 1.02, row.a, 'detail')
    }
  }
  const center = rows[n >> 1]
  if (low) b.data.probes.push({ type: 'duck', p: center.floor[3] })
  if (inlet) {
    const i = Math.floor(n * 0.35)
    const spawn = lerp(rows[i].floor[5], rows[i].floor[6], 0.36)
    b.start(spawn, rows[i + Math.floor((n - i) * 0.58)].p)
    b.mark('Intake', spawn)
  }

  // Iron hoops, inscribed voussoirs and drainage lines follow the same
  // bend as the masonry. Thick pipes are included in the contact stream.
  const spacing = iron ? 6 : inlet ? 9 : r.int(11, 17)
  for (let i = 1; i < n; i += spacing) {
    const row = rows[i]
    const path = row.arch.map((q) => lerp(q, row.p, 0.018))
    tube(b, iron ? 'iron' : 'stone', path, iron ? 0.065 : 0.087, 6, 'detail', false)
    if (iron || inlet)
      for (let j = 2; j < path.length - 1; j += 3)
        tube(b, 'rust', [path[j], lerp(path[j], lift(row.p, 0.5), 0.064)], 0.039, 8)
  }
  const pipeSide = r.chance(0.84) || inlet ? -1 : 1
  if (!low)
    for (let k = 0; k < (inlet || iron ? 2 : 1); k++) {
      const radius = k ? 0.032 : inlet ? 0.096 : 0.073
      const line = rows.map((v) =>
        add(lift(v.p, (k ? 0.69 : 0.92) + 0.055 * Math.cos(v.p[2])), v.s, pipeSide * (v.w - 0.126)),
      )
      tube(b, k ? 'iron' : 'rust', line, radius, 9, 'solid')
      for (const i of [0, n]) flange(b, line[i], dir(rows[i].a), radius, k ? 0 : 6)
      for (let i = 1; i < n; i += 7) {
        const v = rows[i],
          p = line[i],
          f = dir(v.a)
        tube(b, 'rust', [add(p, f, -0.043), add(p, f, 0.043)], radius * 1.44, 10)
        tube(b, 'iron', [p, add(p, v.s, pipeSide * 0.25)], 0.03, 6)
        if (!k) tube(b, 'iron', [p, add(p, v.s, -pipeSide * 0.15)], 0.044, 6)
      }
    }

  const step = inlet ? 12 : 18
  for (let i = inlet ? 5 : Math.min(n - 2, 8); i < n - 1; i += step) {
    const row = rows[i],
      sign = i % 3 === 0 ? 1 : -1
    if (!low)
      cage(
        b,
        add(lift(row.p, Math.min(1.48, row.height * 0.52)), row.s, sign * (row.w - 0.11)),
        row.a - (sign * Math.PI) / 2,
        inlet ? 16 : 10,
        iron ? 1 : 0,
      )
    else b.lamp(lift(row.p, 0.85), 0x6eb4ad, 2.25, 5)
    // Low pilot on the opposite wall when the service circuit trips.
    if (iron && !low) {
      const pilot = add(lift(row.p, 0.45), row.s, -sign * (row.w - 0.095))
      b.lamp(
        add(pilot, row.s, sign * 0.16),
        0x70ccb3,
        1.31,
        4.93,
        { circuit: 2, size: 0.036, pattern: 3 },
        () => box(b, 'signal', pilot, 0.17, 0.036, 0.051, row.a, 'detail'),
      )
    }
  }
  for (let i = 1; i < n; i++) {
    const { w, p, s, a, arch } = rows[i]
    if (r.chance(0.48)) {
      const f = r.range(0.425, 0.96)
      const q = add(lift(p, -0.013), s, w * f)
      box(
        b,
        r.chance(0.66) ? 'brick' : 'stone',
        q,
        r.range(0.055, 0.22),
        r.range(0.024, 0.075),
        r.range(0.06, 0.13),
        a + r.range(-1, 1),
        'detail',
      )
    }
    if (type === 'root' && r.chance(0.41)) {
      const q = arch[r.int(4, 15)]
      for (let k = 0; k < 6; k++) {
        const l = Math.min(r.range(0.09, 0.72), q[1] - p[1] - 2.06),
          d = r.range(-0.15, 0.15),
          thickness = r.range(0.005, 0.016)
        if (l < 0.04) continue
        tube(
          b,
          'root',
          [q, polar(q, a, d, -l * 0.45), polar(q, a + 0.6, d * 2, -l)],
          thickness,
          4,
          'detail',
          false,
        )
      }
    }
  }
}

function shaft(b, v, roof, ring, radius) {
  const r = b.random('well/' + v.id)
  const h = r.range(2.8, 4.93)
  const top = lift(roof, h)
  strip(
    b,
    'moss',
    ring.map((q) => [q, lift(q, h)]),
  )
  for (let i = 0; i < ring.length - 1; i++)
    b.tri('skyhole', top, lift(ring[i], h), lift(ring[i + 1], h), 'detail')
  for (let i = -5; i <= 5; i++) {
    const x = (radius * i) / 6,
      z = Math.sqrt(radius * radius - x * x)
    tube(b, 'iron', [add(top, [x, -0.14, -z]), add(top, [x, -0.14, z])], 0.038, 6)
  }
  for (let i = 0; i < 2; i++)
    tube(
      b,
      'iron',
      [add(top, [-radius, -0.18, radius * (i - 0.5)]), add(top, [radius, -0.18, radius * (i - 0.5)])],
      0.064,
      6,
    )
  b.lamp(lift(roof, -0.35), 0x94ccfd, 66, 12, { cue: 'spillway', pattern: 1, down: 0.91, size: 0.48 })
  b.effect('shaft', lift(top, -0.16), { radius, height: top[1] - v.p[1] })
  b.effect('drips', lift(roof, -0.32), { width: radius, height: roof[1] - v.p[1] })
}

// High-water marks, service work and abandoned machinery distinguish
// branches that would otherwise all read as the same brick junction.
function headworks(b, v, facing, aperture, height) {
  const { p, r, type, deck } = v
  const rand = b.random('work/' + v.id)
  const a = facing + Math.PI
  const at = local(polar(p, facing, r - 0.125), a)
  const width = 2 * r * Math.sin(Math.min(1.4, aperture * 0.45))
  if (type === 'gate' || type === 'fork' || type === 'pump' || v.links.length > 2) {
    const plaque = at(0.21, 2.14, 0)
    b.sign(
      plaque,
      a,
      Math.min(1.45, width * 0.89),
      v.name.toUpperCase(),
      'B' + (deck + 1) + '   /   MH ' + String(v.id).padStart(3, '0'),
      type === 'gate' ? 'warning' : 'service',
    )
    b.prop('props/emergency-light', at(0.18, 2.44, 0), a + Math.PI / 2, 0.85)
    b.lamp(at(0.42, 2.56, 0), type === 'gate' ? 0x81d2ac : 0xffac66, 3.6, 4.9)
    b.mark(v.name + ' ' + v.id, p)
  }
  if (type === 'filter' || type === 'cistern') {
    // Circular grit traps and the walk-around drum of a pressure filter.
    const q = polar(p, facing, 0.24)
    const cistern = type === 'cistern'
    const size = r * 0.31
    column(b, 'concrete', q, size + 0.17, 0.27, 24)
    column(b, 'rust', lift(q, 0.27), size, cistern ? 0.68 : height - 0.51, 24)
    for (let i = 0; i < (cistern ? 2 : 5); i++)
      column(b, 'iron', lift(q, 0.32 + i * 0.62), size + 0.048, 0.074, 24, 'detail')
    if (cistern) {
      column(b, 'water', lift(q, 0.951), size - 0.06, 0.012, 28, 'detail')
      b.lamp(lift(q, 1.43), 0x62bda3, 6.8, 7, { cue: 'water', pattern: 3, size: 0.24 })
      tube(b, 'rust', [lift(q, 2.48), lift(q, height), at(0.15, height - 0.12, 0)], 0.32, 16)
      for (let i = 0; i < 7; i++) {
        const start = polar(q, (i * TAU) / 7, rand.range(0.05, 0.26), 2.46)
        tube(b, 'water', [start, lift(start, -1.5)], rand.range(0.01, 0.055), 5)
      }
    } else {
      for (const side of [-1, 1]) {
        const line = polar(q, facing + (side * Math.PI) / 2, size + 0.14)
        tube(b, 'red', [lift(line, 0.27), lift(line, height)], 0.119, 9)
        for (let i = 0; i < 4; i++) column(b, 'iron', lift(line, 1.21 + i * 0.41), 0.178, 0.08, 9, 'detail')
      }
    }
    b.effect('pump', lift(q, 1.2))
    b.mark(cistern ? 'Grit trap' : 'Pressure filters', q)
  } else if (type === 'screen' || type === 'blind') {
    // A blocked gallery with debris held against the trash rack.
    const w = Math.min(1.64, width * 0.65)
    box(b, 'black', at(0.16, 0, 0), 0.07, 1.84, w, a)
    for (let j = -5; j <= 5; j++)
      tube(b, 'iron', [at(0.38, 0.045, j * w * 0.094), at(0.24, 1.93, j * w * 0.094)], 0.031, 6)
    for (const y of [0.21, 1.72]) box(b, 'rust', at(0.285, y, 0), 0.14, 0.081, w, a, 'detail')
    for (let i = 0; i < 12; i++) {
      const q = at(0.41 + rand.next() * 0.53, rand.next() * 0.16, rand.range(-0.77, 0.77))
      box(
        b,
        rand.pick(['brick', 'root', 'wood']),
        q,
        rand.range(0.19, 0.53),
        0.087,
        0.14,
        a + rand.range(-0.57, 0.37),
        'detail',
      )
    }
    if (v.id % 2 === 0) b.prop('props/water-tap', at(0.27, 1.22, w * 0.55), a + Math.PI / 2, 0.96)
  }
  if (type === 'pump' || type === 'gate' || type === 'shaft') {
    // Recess the distribution box into the curved wall, with its own
    // tangent. A fitting on the centre tangent protrudes into a low exit.
    const mount = facing - Math.asin(Math.min(0.82, width * 0.26) / r)
    const panel = local(polar(p, mount, r), mount + Math.PI)
    box(b, 'green', panel(0.069, 0.76, 0), 0.151, 1.02, 0.48, mount, 'detail')
    for (let i = 0; i < 5; i++)
      box(b, 'trim', panel(0.156, 0.83 + i * 0.038, 0), 0.025, 0.018, 0.29, mount, 'detail')
    for (const j of [-1, 1]) {
      tube(b, 'iron', [panel(0.083, 1.52, j * 0.15), panel(0.075, height - 0.47, j * 0.15)], 0.028)
      column(b, j > 0 ? 'signal' : 'black', panel(0.149, 1.29, j * 0.104), 0.032, 0.073, 7, 'detail')
    }
  }
}

// Flood marks high above the present channel. A service ring bolted
// into the drum clears the tallest vault, even at a skew junction.
function floodGallery(b, { p, r, links, id }, height) {
  const crown = Math.max(...links.flatMap(({ ring }) => ring.map((q) => q[1] - p[1])))
  const y = Math.max(2.82, crown + 0.29)
  if (height - y < 1.18 || r < 2.48) return
  const width = Math.min(0.98, r * 0.238)
  const at = (a, d, h = 0) => polar(p, a, r - d, y + h)
  const n = Math.ceil((r * TAU) / 1.74)
  const ring = (d, h) => sample(n * 3, (t) => at(t * TAU, d, h))
  const lip = ring(width, 0)
  strip(
    b,
    'mesh',
    lip.map((q, i) => [q, at((i * TAU) / (n * 3), -0.06)]),
    'detail',
  )
  strip(
    b,
    'rust',
    lip.map((q) => [q, lift(q, -0.156)]),
    'detail',
  )
  tube(b, 'safety', ring(width, 0.9), 0.043, 9, 'detail', false)
  tube(b, 'iron', ring(width, 0.454), 0.027, 7, 'detail', false)
  for (let j = 0; j < n; j++) {
    const a = (j * TAU) / n
    const post = at(a, width, -0.105)
    pin(b, 'rust', post, at(a, width, 0.9), 0.049)
    beam(b, 'iron', post, at(a, -0.12, -0.09), 0.156, 0.136)
    collar(b, 'steel', post, [0, 1, 0], 0.093, 0.177)
    if (j % 4 !== id % 4) continue
    const fixture = at(a, width * 0.69, -0.213)
    pin(b, 'iron', lift(fixture, 0.03), lift(fixture, 0.18), 0.157)
    for (const s of [-1, 1]) {
      const bottom = at(a + (s * 0.131) / r, width * 0.69, -0.431)
      pin(b, 'rust', bottom, lift(bottom, 0.27), 0.018)
    }
    b.lamp(
      lift(fixture, -0.226),
      j % 3 === 1 ? 0x86cdb6 : 0xff913e,
      10.7,
      6.9,
      { down: 0.58, size: 0.179, cue: 'spillway', circuit: j % 3 },
      () => column(b, j % 3 === 1 ? 'cold' : 'bulb', lift(fixture, -0.208), 0.103, 0.254, 12, 'detail'),
    )
    collar(b, 'steel', lift(fixture, -0.229), [0, 1, 0], 0.15, 0.047)
  }
}

function collector(b, v, height) {
  const { p, links, r, id } = v
  const level = height - 0.47
  floodGallery(b, v, height)
  const pipe = (a, y = 0, offset = 0) => polar(p, a, r - 0.43 + offset, level + y)
  for (const y of [0, 0.313])
    tube(
      b,
      y ? 'rust' : 'steel',
      sample(42, (t) => pipe(t * TAU, y)),
      y ? 0.064 : 0.117,
      12,
      'detail',
      false,
    )
  for (let j = 0; j < 12; j++) {
    const a = (TAU * j) / 12
    const axis = dir(a + Math.PI / 2)
    const q = pipe(a)
    if (j % 3 === 0) flange(b, q, axis, 0.119, 6)
    else collar(b, 'flange', q, axis, 0.138, 0.11)
    plate(b, 'steel', pipe(a, 0.069, 0.194), 0.121, 0.57, 0.102, a)
    beam(b, 'steel', pipe(a, -0.133, -0.071), pipe(a, -0.133, 0.529), 0.116, 0.103, false)
    plate(b, 'rust', pipe(a, -0.097, 0.432), 0.112, 0.372, 0.223, a, false)
  }
  for (const { angle: a, ring } of links) {
    const apex = ring[10]
    if (apex[1] > p[1] + level - 0.38) continue
    const q = lerp(apex, p, 0.022)
    const cap = [q[0], p[1] + level, q[2]]
    const socket = pipe(a)
    pin(b, 'iron', q, cap, 0.089)
    if (dist(cap, socket) > 0.03) pin(b, 'iron', cap, socket, 0.086)
    collar(b, 'flange', lift(q, 0.071), [0, 1, 0], 0.133, 0.117)
    collar(b, 'brass', lift(q, 0.169), [0, 1, 0], 0.109, 0.075)
    plate(b, 'rust', cap, 0.208, 0.223, 0.22, a, false)
  }
  if (id % 3 === 0) {
    const a = links[0].angle + Math.PI
    const stem = pipe(a)
    const q = polar(stem, a, -0.46)
    pin(b, 'steel', stem, q, 0.055)
    collar(b, 'steel', q, [0, 1, 0], 0.225, 0.139)
    b.lamp(lift(q, -0.194), 0x7eddd0, 17, 8, { cue: 'spillway', circuit: 2, down: 0.91 }, () =>
      column(b, 'cold', lift(q, -0.143), 0.143, 0.078, 12, 'detail'),
    )
  }
}

function pressureGauge(b, p, a) {
  const at = local(p, a)
  pin(b, 'steel', at(-0.134, 0, 0), at(0.038, 0, 0), 0.157)
  pin(b, 'cream', at(0.037, 0, 0), at(0.044, 0, 0), 0.132)
  const dial = (t, r) => at(0.046, r * Math.cos(t), r * Math.sin(t))
  for (let i = -8; i <= 8; i++) {
    const t = i * 0.29
    pin(b, i < -4 ? 'red' : 'black', dial(t, i % 4 === 0 ? 0.087 : 0.103), dial(t, 0.123), 0.004)
  }
  b.effect('manometer', at(0.051, 0, 0), { heading: a })
  pin(b, 'brass', at(0.044, 0, 0), at(0.061, 0, 0), 0.017)
}

function chamber(b, v) {
  const { p, r, links, type } = v
  const rand = b.random('chamber/' + v.id)
  const lightwell = type === 'shaft' || type === 'fork' || type === 'pump'
  const height = type === 'blind' ? 3.27 : type === 'pump' ? 5.5 : rand.range(3.55, 4.65)
  const roof = add(p, [rand.range(-0.32, 0.32), height + 1.45, rand.range(-0.32, 0.32)])
  const hole = lightwell ? Math.min(r * 0.39, 1.12) : 0.04
  const ring = []
  let widest = 0,
    facing = 0
  const event = []
  function span(a, c) {
    b.tri('stone', p, a, c, 'floor')
    const outerA = lift(a, height),
      outerC = lift(c, height)
    const q = polar(roof, angle(p, a), hole),
      t = polar(roof, angle(p, c), hole)
    ring.push(q)
    const middle = (a, c) => lift(lerp(a, c, 0.37), 0.36)
    const u = middle(outerA, q),
      w = middle(outerC, t)
    b.quad('brick', outerA, outerC, w, u)
    b.quad('brick', u, w, t, q)
    event.push([a, c])
  }
  for (let i = 0; i < links.length; i++) {
    const l = links[i],
      next = links[(i + 1) % links.length]
    const start = l.angle + l.half
    const arc = circular(next.angle - next.half - start)
    const a = l.ring[0],
      c = l.ring.at(-1)
    span(a, c)
    // Keep the spring courses level across the entire spandrel. The arch
    // may be asymmetric, so use projected distance rather than ring index.
    const axis = side(dir(l.angle))
    const uv = (q) => [(q[0] - a[0]) * axis[0] + (q[2] - a[2]) * axis[2], q[1] - p[1]]
    const center = lift(lerp(a, c, 0.5), height)
    const boundary = [lift(a, height), ...l.ring, lift(c, height)]
    for (let j = 1; j < boundary.length; j++) {
      const points = [center, boundary[j - 1], boundary[j]]
      b.tri('brick', ...points, 'solid', points.map(uv))
    }
    tube(b, 'stone', l.ring, 0.099, 8, 'solid', false)
    const seg = sample(Math.max(3, Math.ceil((arc * r) / 0.48)), (t) => polar(p, start + arc * t, r))
    strip(
      b,
      type === 'blind' ? 'moss' : 'brick',
      seg.map((q) => [q, lift(q, height)]),
    )
    for (let j = 1; j < seg.length; j++) span(seg[j - 1], seg[j])
    if (arc > widest) {
      widest = arc
      facing = start + arc / 2
    }
    if (arc * r > 1.5) {
      tube(
        b,
        'moss',
        seg.map((q) => lift(q, 0.3)),
        0.116,
        7,
        'solid',
        false,
      )
      if (rand.chance(0.5) || i === 0)
        cage(b, polar(p, start + 0.38 * arc, r - 0.27, 2.17), start + 0.38 * arc + Math.PI, 16)
    }
  }
  ring.push(ring[0])
  if (lightwell || type === 'gate' || type === 'filter') collector(b, v, height)
  if (lightwell) shaft(b, v, roof, ring, hole)
  else for (let i = 1; i < ring.length; i++) b.tri('brick', roof, ring[i - 1], ring[i])
  b.motion({ joint: 'channel water', water: true, delta: [0, 0.255, 0] }, () => {
    for (const [a, c] of event) b.tri('water', lift(p, 0.009), lift(a, 0.009), lift(c, 0.009), 'detail')
  })
  const front = facing + Math.PI
  const transfer = b.data.descents.find((d) => d.p === p || d.q === p)
  if (transfer) {
    const link = links.find(({ e }) => {
      const end = e.a === v ? e.c : e.a
      return end.type === 'drum' || Math.abs(p[1] - end.p[1]) > 2.4
    })
    if (link) {
      const src = local(link.p, link.angle + Math.PI)
      const leaving = transfer.p === p
      const sign = leaving ? 'DROP   B' + (transfer.k + 1) : 'RISE   B' + transfer.k
      const label = transfer.type === 'overflow' ? 'SPIRAL SHAFT' : 'SERVICE DRIFT'
      const h = Math.max(...link.ring.map((q) => q[1] - link.p[1])) + 0.182
      box(b, 'rust', src(0.069, h - 0.167, 0), 0.093, 0.357, 1.31, link.angle, 'detail')
      b.sign(src(0.128, h, 0), link.angle + Math.PI, 1.22, sign, label, leaving ? 'safety' : 'service')
      b.lamp(src(0.39, h - 0.19, 0), leaving ? 0x8bffc0 : 0xe2ba79, 6.46, 5.89)
    }
  }
  if (type === 'outlet') {
    threshold(b, polar(p, facing, r - 0.34), front, 'rust')
    return
  }
  headworks(b, v, facing, widest, height)
  if (type === 'pump' || type === 'fork') {
    const off = type === 'pump' ? 1.47 : 0.62
    const q = polar(p, facing, off),
      end = lift(q, height + 0.43)
    const radius = type === 'pump' ? 0.76 : 0.53
    column(b, 'moss', q, radius + 0.34, 0.5, 18, 'solid', radius + 0.14)
    column(b, 'brick', lift(q, 0.49), radius + 0.14, height, 18, 'solid', radius - 0.08)
    for (const y of [0.6, 1.35, height - 0.26])
      column(b, 'iron', lift(q, y), radius + 0.16, 0.075, 18, 'detail')
    const at = local(q, front)
    const valve = at(radius + 0.36, 1.12, 0)
    for (const y of [0.49, 1.45, height - 0.79])
      flange(b, at(radius + 0.16, y, 0), [0, 1, 0], 0.13, 8)
    // Expose the entire dial in front of the 26 cm supply pipe.
    const dial = at(radius + 0.354, 2.064, 0)
    pressureGauge(b, dial, front)
    plate(b, 'steel', at(radius + 0.294, 1.72, 0), 0.064, 0.18, 0.56, front)
    tube(b, 'rust', [at(radius + 0.16, 0.14, 0), at(radius + 0.16, height, 0)], 0.13, 12, 'solid')
    tube(b, 'iron', [valve, at(radius + 0.13, 1.12, 0)], 0.06, 8)
    tube(
      b,
      'red',
      sample(18, (t) => at(radius + 0.39, 1.12 + Math.sin(t * TAU) * 0.235, Math.cos(t * TAU) * 0.235)),
      0.025,
    )
    for (let i = 0; i < 5; i++)
      tube(
        b,
        'red',
        [valve, at(radius + 0.39, 1.12 + Math.sin((i * TAU) / 5) * 0.23, Math.cos((i * TAU) / 5) * 0.23)],
        0.016,
        5,
      )
    b.control(valve, 'Turn the sluice wheel', 1.95)
    // A pressure relief jet visibly decays as the head falls.
    const spout = at(radius + 0.54, 0.73, 0.34)
    tube(b, 'rust', [at(radius, 0.73, 0.34), spout], 0.081, 8)
    b.effect('leak', spout, { angle: front })
    b.effect('vapour', polar(spout, front, 1.29, -0.46), { radius: 2.73, height: 0.84, density: 0.162 })
    b.sign(at(radius + 0.33, 1.72, 0), front, 0.53, 'SLUICE  ' + (v.id + 1), 'AUTOMATIC START', 'warning')
    b.lamp(lift(valve, 0.44), 0xffc077, 5.5, 4)
    b.mark(type === 'pump' ? 'Pump island' : 'Sluice', valve)
    if (type === 'pump') {
      const base = at(-1.45, 0, 0)
      box(b, 'stone', base, 2.74, 0.34, 1.56, front + Math.PI / 2)
      model(b, 'props/plant-room-pump', lift(base, 0.34), front + Math.PI / 2, 2.14, 2, 1.01)
      tube(
        b,
        'rust',
        [at(-1.4, 1.32, 0), at(-1.4, 1.32, 1.55), at(-1.4, 1.84, 2.1), at(-1.4, height + 1.4, 2.1)],
        0.208,
        12,
        'solid',
      )
      b.effect('pump', lift(base, 1.2))
    }
    tube(b, 'rust', [end, polar(end, facing, r - off)], 0.123)
  } else {
    if (['screen', 'cistern', 'filter', 'gate'].includes(type)) return
    const at = local(polar(p, facing, r - 0.26), front)
    for (const z of [-0.29, 0.29]) tube(b, 'iron', [at(0, 0.12, z), at(0, height, z)], 0.044, 8)
    for (let y = 0.31; y < height; y += 0.32) tube(b, 'rust', [at(0, y, -0.29), at(0, y, 0.29)], 0.026, 6)
    if (type === 'blind') {
      b.lamp(at(0.48, 1.12, 0), 0x649075, 4, 5)
      for (let j = 0; j < 14; j++) {
        const a = rand.range(0, TAU)
        box(
          b,
          'brick',
          polar(p, a, rand.range(0.22, r * 0.75)),
          0.23,
          rand.range(0.045, 0.13),
          0.115,
          a,
          'detail',
        )
      }
    }
  }
}

export function sewer(b) {
  const { nodes, edges, drums } = network(b)
  Object.assign(b.data, {
    climate: {
      sky: 0x071118,
      fog: 0x162626,
      density: 0.071,
      ambient: 0x9cc1d4,
      bounce: 0xc59c73,
      intensity: 0.34,
    },
    cycle: { period: 86, travel: 6, warning: 10, initial: 0, names: ['Low water', 'High water'] },
    surface: 'wet',
    refuges: [],
  })
  for (const e of edges) conduit(b, e)
  for (const v of nodes) if (v.type !== 'drum') chamber(b, v)
  for (const drum of drums) overflow(b, drum)
}
