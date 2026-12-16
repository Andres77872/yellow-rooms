import {
  add,
  angle,
  box,
  dir,
  dist,
  lerp,
  lift,
  polar,
  sample,
  side,
  skin,
  smooth,
  strip,
  sub,
  TAU,
  tube,
  unit,
  UP,
} from '../shape.js'
import { fabric } from '../fabric.js'
import { beam, clamp, collar, plate, rod, stringer } from './latticeSteel.js'

function safetyCage(b, line, rails, widths, s, h, guarded) {
  const vault = line.map((v, j) =>
    sample(7, (t) => add(lift(v, 1.24 + 1.26 * Math.sin(t * Math.PI)), s, Math.cos(t * Math.PI) * widths[j])),
  )
  const roof = vault.slice(3, -3)
  skin(b, 'guard', roof, 'rail')
  // A splice can meet the open side. Return the rib onto the handrail
  // only where that rail exists. Otherwise carry it on the eaves beam.
  for (let j = 0; j < roof.length; j++) {
    if (j % 4 && j !== roof.length - 1) continue
    const foot = rails[j + 3][1]
    const arch = [foot, ...roof[j]]
    if (guarded) arch.push(lift(rails[j + 3][0], 0.94))
    tube(b, 'safety', arch, 0.054, 8)
    clamp(b, foot, h, 0.17)
    collar(b, 'flange', roof[j].at(-1), dir(h), 0.081, 0.133)
  }
  for (const k of [0, 3, 7]) {
    tube(
      b,
      'steel',
      roof.map((row) => row[k]),
      0.045,
      6,
    )
    if (k !== 7) for (const end of [roof[0], roof.at(-1)]) collar(b, 'flange', end[k], dir(h), 0.073, 0.16)
  }
  const j = Math.floor(line.length / 2),
    mid = line[j]
  beam(b, 'flange', vault[j][3], vault[j][4], 0.34, 0.1)
  const lamp = lift(mid, 2.34)
  plate(b, 'steel', lift(lamp, 0.044), 0.91, 0.115, 0.21, h, false)
  b.lamp(lift(lamp, -0.15), 0x9ddfff, 13, 7, { heading: h, span: 0.75, down: 0.73 }, () =>
    box(b, 'fluoro', lift(lamp, -0.067), 0.78, 0.064, 0.15, h, 'detail'),
  )
  b.mark('Safety cage', mid)
}

function serviceFrame(b, line, rails, widths, s, h, winch) {
  const j = Math.floor(line.length / 2),
    mid = line[j]
  const posts = []
  for (const i of [j - 3, j, j + 3]) {
    const [low, high] = rails[i]
    const a = add(low, s, -0.48),
      c = add(high, s, 0.48)
    const left = lift(a, 3.02),
      right = lift(c, 3.02)
    beam(b, 'steel', lift(a, -0.1), lift(c, -0.1), 0.23, 0.21)
    beam(b, 'steel', left, right, 0.21, 0.21)
    for (const x of [a, c]) {
      plate(b, 'steel', lift(x, 1.48), 0.183, 3.27, 0.19, h)
      clamp(b, lift(x, 0.037), h, 0.29)
      clamp(b, lift(x, 3.02), h, 0.27)
      beam(b, 'safety', lift(x, 2.32), lerp(left, right, x === a ? 0.24 : 0.76), 0.09, 0.09)
    }
    posts.push([left, right])
  }
  for (const k of [0, 1]) {
    for (const i of [0, 1]) beam(b, 'flange', posts[i][k], posts[i + 1][k], 0.097, 0.135)
    const top = add(mid, s, (k ? 1 : -1) * 0.55)
    rod(b, 'flange', lift(top, 2.84), lift(top, 3.02), 0.037)
  }
  plate(b, 'steel', lift(mid, 2.66), 0.079, 0.49, 1.66, h)
  for (const sign of [-1, 1])
    b.sign(
      add(lift(mid, 2.66), dir(h), sign * 0.041),
      h,
      1.62,
      winch ? 'UPPER NET' : 'RESTRING',
      'CHECK TENSION',
      'warning',
    )
  b.effect('winch', posts[1][0])
  b.mark(winch ? 'Upper transfer' : 'Splicing jig', mid)
  b.lamp(
    lift(mid, 2.28),
    0xffb065,
    17,
    7,
    { circuit: winch ? 0 : 1, span: 0.96, heading: h + Math.PI / 2 },
    () => box(b, 'bulb', lift(mid, 2.37), 0.114, 0.06, 1.04, h, 'detail'),
  )
  if (winch) return
  // The spindle is fixed to the middle gantry. Both cheeks retain the coil.
  for (const sign of [-1, 1]) {
    const axle = lift(add(mid, s, sign * (widths[j] + 0.31)), 0.51)
    collar(b, 'flange', axle, s, 0.103, 0.42)
    for (const z of [-0.14, 0.14]) {
      const c = add(axle, s, z)
      collar(b, 'steel', c, s, 0.447, 0.043)
      collar(b, 'safety', c, s, 0.15, 0.079)
    }
    for (const z of [-0.08, 0, 0.08]) {
      const loop = sample(14, (t) =>
        add(lift(add(axle, s, z), 0.334 * Math.sin(TAU * t)), dir(h), 0.334 * Math.cos(TAU * t)),
      )
      tube(b, 'rubber', loop, 0.055, 6, 'detail', false)
    }
  }
}

const crossXZ = (a, c) => a[0] * c[2] - a[2] * c[0]

// At a narrow fork the two inside rails would cross before reaching
// their own first posts. Cut both sweeps at the actual intersection and
// seat them in a common post. Do this only within the same landing.
function mitre(a, c) {
  const u = a.points,
    v = c.points
  for (let i = 0; i < Math.min(6, u.length / 2); i++) {
    const d = sub(u[i + 1], u[i])
    for (let j = 0; j < Math.min(6, v.length / 2); j++) {
      const e = sub(v[j + 1], v[j]),
        delta = sub(v[j], u[i])
      const det = crossXZ(d, e)
      if (Math.abs(det) < 1e-7) continue
      const s = crossXZ(delta, e) / det,
        t = crossXZ(delta, d) / det
      if (s < 0 || s > 1 || t < 0 || t > 1) continue
      const x = add(u[i], d, s),
        z = add(v[j], e, t)
      if (Math.abs(x[1] - z[1]) > 0.21) continue
      const joint = lerp(x, z, 0.5)
      a.cut = { joint, count: i + 1 + Number(s > 0.92) }
      c.cut = { joint, count: j + 1 + Number(t > 0.92), shared: true }
      return
    }
  }
}

export function installRails(b) {
  const landings = new Map()
  for (const { start, end } of b.rig.guards) {
    for (const edge of [start, end]) {
      if (!landings.has(edge.hub)) landings.set(edge.hub, [])
      landings.get(edge.hub).push(edge)
    }
  }
  for (const edges of landings.values()) {
    for (const a of edges) {
      if (!a.right) continue
      for (const c of edges) if (!c.right && !c.cut && !a.cut) mitre(a, c)
    }
  }
  for (const { start, end, h } of b.rig.guards) {
    const run = start.points.slice(start.cut?.count ?? 0, start.points.length - (end.cut?.count ?? 0))
    if (start.cut) run.unshift(start.cut.joint)
    if (end.cut) run.push(end.cut.joint)
    handrail(b, run, h, start.cut?.shared, end.cut?.shared)
  }
}

function handrail(b, run, h, sharedStart, sharedEnd) {
  const height = 0.94
  for (const [y, r] of [
    [height, 0.042],
    [0.49, 0.029],
  ]) {
    tube(
      b,
      'safety',
      run.map((p) => lift(p, y)),
      r,
      7,
    )
  }
  for (let j = 0; j < run.length; j++) {
    if ((!j && sharedStart) || (j === run.length - 1 && sharedEnd)) continue
    if (j % 3 && j !== run.length - 1) continue
    const p = run[j]
    rod(b, 'safety', p, lift(p, height), 0.042)
    plate(b, 'steel', lift(p, 0.064), 0.139, 0.142, 0.119, h, false)
    collar(b, 'flange', lift(p, height - 0.029), UP, 0.053, 0.123)
  }
}

function endPlate(b, line, i, h, width) {
  // Cover the overlap between two differently oriented grids with a bolted
  // seat. The sides also close the open channels below the landing.
  const next = i ? i - 1 : 1
  const seat = lerp(line[i], line[next], 0.5)
  const length = dist(line[i], line[next]) + 0.09
  plate(b, 'steel', seat, length, 0.06, width + 0.16, h)
  plate(b, 'steel', lift(line[i], -0.137), 0.102, 0.308, width + 0.21, h)
  for (const sign of [-1, 1]) {
    const end = add(seat, side(dir(h)), sign * (width / 2 - 0.141))
    collar(b, 'flange', lift(end, 0.037), UP, 0.032, 0.028)
    plate(
      b,
      'flange',
      add(lift(seat, 0.031), dir(h), sign * length * 0.28),
      0.031,
      0.011,
      width - 0.39,
      h,
      false,
    )
  }
}

function sling(b, root, h) {
  // Short fabric tags are sewn into the suspension cable.
  for (let j = 0; j < 4; j++) {
    const len = 1.16 + 0.41 * Math.sin(j + root[2])
    b.tint(j === 2 ? 0xbeb59d : 0xd99537, () =>
      fabric(b, 'unbound', 12, 1, (t, v) =>
        add(lift(root, -t * len), dir(h), (j - 1.5) * 0.066 + (v - 0.5) * 0.046 + t * t * (0.11 * j - 0.23)),
      ),
    )
  }
}

function suspensionCable(b, p, q, pts, h, outward, height, tag) {
  const n = pts.length - 1
  const outside = pts.map((v) => add(v, outward, 0.49))
  const main = outside.map((v, j) => {
    // Gravity acts along world Y, independent of the easing of the deck.
    const t = j / n
    const y = p[1] * (1 - t) + q[1] * t + 2.48 + height * 0.58 * (2 * t - 1) ** 2
    return [v[0], Math.max(v[1] + 2.38, y), v[2]]
  })
  const feed = main.map((v, j) => lift(v, -0.143 - 0.14 * Math.sin((Math.PI * j) / n)))
  // Fan the pair into the head of the same knot as its walking surface.
  // A compression strut under each saddle holds it off the deck.
  for (const [hub, j] of [
    [p, 0],
    [q, n],
  ]) {
    const head = lift(hub, 3.35)
    const tip = main[j]
    const u = unit(sub(tip, head))
    beam(b, 'steel', head, tip, 0.14, 0.19)
    rod(b, 'rubber', lift(head, -0.11), feed[j], 0.043)
    collar(b, 'flange', lerp(head, tip, 0.82), u, 0.14, 0.33)
    plate(b, 'steel', lift(tip, -0.069), 0.32, 0.39, 0.25, h)
    collar(b, 'flange', tip, dir(h), 0.104, 0.43)
  }
  tube(b, 'rubber', main, 0.079, 8, 'detail', false)
  tube(b, 'rubber', feed, 0.043, 6, 'detail', false)
  if (tag) sling(b, main[Math.floor(n * tag)], h)
  for (let j = 3; j <= n - 3; j += 3) {
    b.rig.stays.push({ foot: pts[j], end: outside[j], top: main[j], h })
    plate(b, 'flange', lerp(main[j], feed[j], 0.5), 0.074, main[j][1] - feed[j][1] + 0.085, 0.065, h, false)
  }
}

export function suspension(b, p, q, w, sag, r) {
  const h = angle(p, q),
    fwd = dir(h)
  const start = polar(p, h, 1.82),
    end = polar(q, h + Math.PI, 1.82)
  const s = side(fwd),
    n = Math.max(14, Math.ceil(dist(start, end) / 0.57))
  const line = sample(n, (t) => {
    const x = lerp(start, end, t)
    const f = smooth((t - 0.08) / 0.84)
    x[1] = p[1] + (q[1] - p[1]) * f - 4 * f * (1 - f) * sag
    return x
  })
  const repair = b.random('span ' + p + '/' + q)
  const type =
    Math.abs(p[1] - q[1]) > 3.7
      ? 'winch'
      : repair.pick(['open', 'splice', 'basket', 'open', 'repair', 'open'])
  const gauge = type === 'splice' ? 1.17 : type === 'basket' ? w + 0.59 : type === 'repair' ? w + 0.96 : w
  const widths = line.map((_, j) => 0.5 * (w + Math.sin((j / n) * Math.PI) ** 2 * (gauge - w)))
  const rails = line.map((x, i) => [add(x, s, -widths[i]), add(x, s, widths[i])])
  strip(b, type === 'winch' ? 'iron' : 'grate', rails, 'floor')
  for (const i of [0, n]) endPlate(b, line, i, h, w)
  for (let j = 0; j < line.length; j++) b.rig.deck(line[j], widths[j] + 0.34)
  // Keep the original draw order from the route RNG, including the
  // one-sided barrier. The cage collision strip precedes the rail strips.
  const left = r.range(2.7, 5.8),
    guarded = r.chance(0.75),
    right = r.range(2.7, 5.8)
  if (type === 'basket') safetyCage(b, line, rails, widths, s, h, guarded)
  if (type === 'repair' || type === 'winch') serviceFrame(b, line, rails, widths, s, h, type === 'winch')
  for (const i of [0, 1]) {
    const pts = rails.map((v) => v[i])
    const outward = i ? s : side(dir(h + Math.PI))
    stringer(b, pts, outward, type === 'winch' ? 0.41 : 0.31)
    const tag = type === 'splice' || type === 'repair' ? (i ? 0.67 : 0.31) : 0
    suspensionCable(b, p, q, pts, h, outward, i ? right : left, tag)
    if (i || guarded) {
      b.rig.guards.push({
        h,
        start: { hub: p, points: pts.slice(1, -1), right: !!i },
        end: { hub: q, points: pts.slice(1, -1).reverse(), right: !i },
      })
      for (let j = 2; j < n; j++)
        b.quad(null, pts[j - 1], pts[j], lift(pts[j], 0.85), lift(pts[j - 1], 0.85), 'rail')
    }
  }
  for (const [i, [a, c]] of rails.entries()) {
    beam(b, 'steel', lift(a, -0.103), lift(c, -0.103), i % 3 ? 0.085 : 0.15, 0.19)
    if (type === 'winch' && i > 1 && i < n - 1) {
      // Welded traction strips catch the work light on the steep metal
      // ramps. A pair of painted tips delineates the unguarded edge.
      const tread = lift(line[i], 0.012)
      plate(b, 'flange', tread, 0.068, 0.028, widths[i] * 2 - 0.23, h)
      for (const sign of [-1, 1]) {
        const tip = add(tread, s, sign * (widths[i] - 0.179))
        plate(b, 'safety', lift(tip, 0.014), 0.073, 0.012, 0.159, h, false)
        collar(b, 'steel', lift(tip, 0.019), UP, 0.023, 0.017)
      }
    }
    if (i % 3) continue
    for (const x of [a, c]) {
      const u = unit(sub(x, line[i]))
      const plateAt = add(lift(x, -0.145), u, 0.052)
      plate(b, 'flange', plateAt, 0.183, 0.23, 0.093, h, false)
      collar(b, 'steel', add(plateAt, u, 0.057), u, 0.047, 0.05)
    }
  }
  return rails[Math.floor(n / 2)][1]
}
