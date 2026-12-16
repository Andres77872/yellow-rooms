import {
  add,
  angle,
  box,
  column,
  dir,
  dist,
  lerp,
  lift,
  polar,
  railing,
  sample,
  skin,
  side,
  smooth,
  strip,
  sub,
  TAU,
  tube,
} from '../shape.js'
import { fabric } from '../fabric.js'
import { cage, switchbox, threshold } from '../kit.js'

function suspension(b, p, q, w, sag, r) {
  const h = angle(p, q)
  const start = polar(p, h, 1.82),
    end = polar(q, h + Math.PI, 1.82)
  const s = side(dir(h)),
    length = dist(start, end)
  const n = Math.max(14, Math.ceil(length / 0.57))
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
  // Only the two end flanges have a fixed gauge. Under load the centre of
  // a splice narrows. The maintenance cradles flare as far as the stays.
  const width = line.map((_, j) => {
    const t = j / n,
      f = Math.sin(t * Math.PI) ** 2
    const pinch = type === 'splice' ? 1.17 : type === 'basket' ? w + 0.59 : type === 'repair' ? w + 0.96 : w
    return 0.5 * (w + f * (pinch - w))
  })
  const rails = line.map((x, i) => [add(x, s, -width[i]), add(x, s, width[i])])
  strip(b, type === 'winch' ? 'iron' : 'mesh', rails, 'floor')
  for (let j = 0; j < line.length; j++) b.rig.deck(line[j], width[j] + 0.34)
  const mid = line[Math.floor(n / 2)]
  if (type === 'basket') {
    const vault = line.map((v, j) =>
      sample(7, (t) =>
        add(lift(v, 1.24 + 1.26 * Math.sin(t * Math.PI)), s, Math.cos(t * Math.PI) * width[j]),
      ),
    )
    skin(b, 'mesh', vault.slice(3, -3), 'rail')
    // A splice can meet this span on its unguarded side. End each rib at
    // the eaves of the mesh instead of planting a post in that crossing.
    for (let j = 3; j <= n - 3; j += 4) tube(b, 'hazard', [rails[j][1], ...vault[j]], 0.043, 6)
    tube(
      b,
      'rust',
      vault.slice(3, -3).map((row) => row.at(-1)),
      0.041,
      6,
    )
    b.lamp(lift(mid, 2.19), 0x88d1f2, 8, 6)
    b.mark('Safety cage', mid)
  } else if (type === 'repair' || type === 'winch') {
    const j = Math.floor(n / 2)
    for (const i of [j - 3, j, j + 3]) {
      const [low, high] = rails[i]
      const a = add(low, s, -0.48),
        c = add(high, s, 0.48)
      tube(b, 'iron', [a, low], 0.085, 6)
      tube(b, 'iron', [high, c], 0.085, 6)
      const left = lift(a, 3.02),
        right = lift(c, 3.02)
      tube(b, 'rust', [a, left, right, c], 0.093, 6)
      tube(b, 'hazard', [lift(a, 2.37), lerp(left, right, 0.26)], 0.041, 5)
      tube(b, 'hazard', [lift(c, 2.37), lerp(left, right, 0.74)], 0.041, 5)
      if (i === j) {
        b.sign(
          lift(mid, 2.66),
          h,
          1.62,
          type === 'winch' ? 'UPPER NET' : 'RESTRING',
          'CHECK TENSION',
          'warning',
        )
        b.effect('winch', left)
      }
    }
    b.mark(type === 'winch' ? 'Upper transfer' : 'Splicing jig', mid)
    b.lamp(lift(mid, 2.46), 0xffb065, 14, 7, { circuit: type === 'winch' ? 0 : 1 })
    if (type === 'repair')
      for (const i of [-1, 1]) {
        const eye = add(mid, s, i * (width[j] + 0.32))
        for (const dx of [-0.16, 0, 0.16]) {
          const loop = sample(12, (t) =>
            add(lift(eye, 0.46 + 0.51 * Math.sin(TAU * t)), dir(h), 0.51 * Math.cos(TAU * t) + dx),
          )
          tube(b, 'rope', loop, 0.06, 6)
        }
      }
  }
  for (const i of [0, 1]) {
    const pts = rails.map((v) => v[i])
    tube(b, 'rust', pts, 0.058, 6)
    const height = r.range(2.7, 5.8)
    const side = i ? 1 : -1
    // Let the chain hang outside the edge even where there is no handrail.
    const main = pts.map((v, j) =>
      lift(add(v, s, 0.49 * side), 2.31 + height * 0.71 * ((2 * j) / n - 1) ** 2),
    )
    tube(b, 'black', main, 0.051, 7)
    if (type === 'splice' || type === 'repair') {
      // Tail of the frayed sling. The first row remains sewn into
      // the suspension cable, well outside the walkable mesh.
      const root = main[Math.floor(n * (i ? 0.67 : 0.31))]
      for (let j = 0; j < 4; j++) {
        const along = dir(h),
          len = 1.16 + 0.41 * Math.sin(j + root[2])
        b.tint(j === 2 ? 0xbeb59d : 0xd99537, () =>
          fabric(b, 'unbound', 12, 1, (t, v) =>
            add(
              lift(root, -t * len),
              along,
              (j - 1.5) * 0.066 + (v - 0.5) * 0.046 + t * t * (0.11 * j - 0.23),
            ),
          ),
        )
      }
    }
    for (let j = 3; j <= n - 3; j += 2) {
      const end = add(pts[j], s, 0.49 * side)
      b.rig.stays.push({ foot: pts[j], end, top: main[j] })
    }
    if (i || r.chance(0.75)) {
      tube(
        b,
        'hazard',
        pts.map((p) => lift(p, 0.85)),
        0.026,
        6,
      )
      for (let j = 2; j < n; j++)
        b.quad(null, pts[j - 1], pts[j], lift(pts[j], 0.85), lift(pts[j - 1], 0.85), 'rail')
    }
  }
  for (let i = 0; i <= n; i++) {
    const [a, c] = rails[i]
    tube(b, 'iron', [lift(a, -0.055), lift(c, -0.055)], 0.076, 4)
  }
  return rails[Math.floor(n / 2)][1]
}

// Reserve a headroom envelope for every platform and *all* incident
// spans before hanging the posts. A suspension cable may end under a
// deck above but may not pass through a person using the deck below.
class Rigging {
  constructor() {
    this.columns = new Map()
    this.hubs = []
    this.stays = []
  }
  key(x, z) {
    return Math.floor(x / 4) * 1024 + Math.floor(z / 4)
  }
  deck([x, y, z], radius) {
    const cell = { x, y, z, r2: radius * radius }
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const key = this.key(x + i * 4, z + j * 4)
        if (!this.columns.has(key)) this.columns.set(key, [])
        this.columns.get(key).push(cell)
      }
  }
  span([x, y, z]) {
    let lo = -28,
      hi = 34
    for (const cell of this.columns.get(this.key(x, z)) ?? []) {
      if ((cell.x - x) ** 2 + (cell.z - z) ** 2 >= cell.r2) continue
      const dh = cell.y - y
      if (dh > 2.67) hi = Math.min(hi, dh - 0.12)
      else if (dh < -2.86) lo = Math.max(lo, dh + 2.42)
      else return null
    }
    return { lo, hi }
  }
  install(b) {
    for (const { foot, end, top } of this.stays) {
      const free = this.span(end)
      if (free && free.hi > top[1] - end[1]) tube(b, 'trim', [foot, end, top], 0.022, 5)
    }
    for (const hub of this.hubs) {
      const { p, phase, i } = hub
      const chosen = []
      // Pick three separated sectors between the outgoing spokes. A
      // splice with too many exits uses a two-leg or single-leg bridle.
      for (let arm = 0; arm < 3; arm++) {
        let best
        for (let j = 0; j < 60; j++) {
          const a = phase + (j * TAU) / 60,
            v = polar(p, a, 3.04)
          const free = this.span(v)
          if (!free) continue
          const gap = chosen.reduce((d, k) => Math.min(d, dist(v, k.v)), 6)
          if (gap < 2.48) continue
          const score =
            gap + Math.min(free.hi - free.lo, 21) * 0.06 + 0.14 * Math.cos(a - phase - (arm * TAU) / 3)
          if (!best || score > best.score) best = { v, a, score, ...free }
        }
        if (!best) break
        chosen.push(best)
      }
      const crown = lift(p, 3.35)
      for (const [index, { v, a, lo, hi }] of chosen.entries()) {
        const cap = lift(v, Math.min(3.74, hi - 0.044))
        const rim = polar(p, a, 2.17, -0.08)
        tube(b, 'iron', [lift(v, lo), lift(v, hi)], 0.097, 8)
        tube(b, 'iron', [rim, lift(v, -0.07)], 0.101, 7)
        tube(b, 'rust', [lift(v, -0.1), lift(p, -2.34)], 0.085, 6)
        tube(b, 'black', [cap, crown], 0.061, 6)
        for (const sign of [-1, 1]) {
          const x = polar(v, a + Math.PI * 0.5, sign * 0.11)
          tube(b, 'black', [lift(x, hi), lift(x, 1.12), lift(v, 0.6)], 0.021, 5)
        }
        if (!index) {
          cage(b, polar(v, a + Math.PI, 0.24, 2.32), a + Math.PI, 12, i % 4 === 0 ? 1 : 0)
          if (i % 3 === 0) switchbox(b, polar(v, a + Math.PI, 0.23, 1.07), a + Math.PI, 'Reverse the winch')
        }
      }
      if (chosen.length) column(b, 'hazard', lift(crown, -0.11), 0.191, 0.22, 10, 'detail')
    }
  }
}

function knot(b, p, r, i, approach = null) {
  // A mesh deck on a triangular hanger. The wires through the void are
  // visible through the walking surface and the support remains solid.
  column(b, 'mesh', lift(p, -0.19), 2.37, 0.19, 9, 'floor')
  const phase = approach ? angle(p, approach) + Math.PI / 3 : r.range(0, 0.84)
  const points = sample(9, (t) => polar(p, t * TAU, 2.37))
  tube(b, 'rust', points, 0.075, 7)
  b.rig.deck(p, 2.59)
  b.rig.hubs.push({ p, phase, i })
  // Counterweight marker, visible through the open walking surface.
  const marker = lift(p, -1.96)
  tube(b, 'iron', [lift(p, -0.16), lift(marker, 0.2)], 0.017, 5)
  b.lamp(marker, 0xffa54c, 5.3, 5, { cue: 'winch', size: 0.064 }, () =>
    column(b, 'bulb', lift(marker, -0.09), 0.065, 0.3, 8, 'detail'),
  )
}

// Cable nets hang from successive beams. A strand may snap between bays.
// Cross-splices reconnect its two halves at different heights. Only one net
// uses a travelling basket, the others have loose mesh transfer slings.
function hoist(b, p, i, r) {
  // Keep the whole stroke inside the vertical gap, including a second
  // deck directly below and the maximum opposing sag between web layers.
  const q = lift(p, -1.57)
  for (const side of [-1, 1]) {
    box(b, 'hazard', add(q, [side * 0.88, -0.44, 0]), 0.21, 1.36, 2.07, 0.06, 'detail')
    for (let j = 0; j < 4; j++)
      box(b, 'iron', add(q, [0, -0.51 + 0.24 * j, side * 0.71]), 2.23, 0.18, 0.32, 0, 'detail')
  }
  const origin = lift(p, 3.61)
  box(b, 'iron', origin, 3.98, 0.41, 0.64, 0, 'detail')
  b.motion({ joint: 'return loads', delta: [0, -1.04, 0], decor: true }, () => {
    b.prop('props/counterweight-arbor', lift(q, -1.59), 0.16, [0.73, 2.74, 0.33])
    box(b, 'hazard', lift(q, -1.86), 1.57, 0.34, 1.41, 0, 'detail')
    for (const u of [-1, 1]) {
      tube(b, 'iron', [add(q, [0.44 * u, -1.74, 0.58]), add(q, [0.44 * u, 1.43, 0.58])], 0.035, 6)
    }
  })
  for (const sign of [-1, 1]) {
    const post = add(origin, [sign * 1.53, 0, 0])
    tube(b, 'rust', [post, lift(post, 5.37)], 0.095)
    for (let j = 0; j < 4; j++)
      b.prop('props/hanging-strap', add(post, [sign * -0.31 * j, -0.69, 0]), 0, 0.93)
  }
  b.lamp(lift(origin, -0.26), 0x9eccfc, 15, 7)
  b.sign(add(origin, [0, 0.16, 0.36]), Math.PI / 2, 1.42, 'LOAD ' + i, 'SWL   400 KG', 'warning')
  if (r.chance(0.61)) b.effect('winch', q)
  b.mark('Weight ' + i, p)
}
export function lattice(b) {
  b.rig = new Rigging()
  const r = b.random('splices'),
    cols = r.int(6, 8),
    rows = r.pick([3, 4]),
    count = b.data.level >= 4 ? 4 : 3,
    separation = 10.82
  const n = rows * cols
  Object.assign(b.data, {
    surface: 'deck',
    fall: true,
    drop: -17,
    spacing: 0.368,
    variant: count + ' tangled nets · ' + n + ' knots each',
    climate: {
      sky: 0x081422,
      mist: [-3.7, 0.071, 0.241],
      weather: [118, 0.39, 1.32, 0.96],
      sunDisk: 0.012,
      horizon: 0x415766,
      direction: [0.75, 0.31, -0.46],
      fog: 0x263844,
      density: 0.033,
      ambient: 0xabcade,
      bounce: 0xbb916a,
      intensity: 0.58,
      sun: 0x778fa1,
      sunPower: 1.52,
    },
    cycle: { initial: 0, period: 48, travel: 10, warning: 5, names: ['Near cradle', 'Far cradle'] },
  })
  const weight = b.random('loads')
  const webs = []
  let spawn, finish
  function stitch(p, q) {
    const length = dist(p, q)
    const w = r.range(1.35, 2.27)
    const edge = suspension(b, p, q, w, Math.min(length * 0.049, r.range(0.38, 1.12)), r)
    if (r.chance(0.51)) {
      const a = angle(p, q) + Math.PI / 2
      const mast = polar(edge, a, 0.47)
      tube(b, 'iron', [edge, mast, lift(mast, 1.61)], 0.048, 6)
      cage(b, polar(edge, a, 0.19, 1.41), a + Math.PI, 12)
      b.prop('props/handrail-terminal', edge, a, 0.79)
    }
  }
  for (let k = 0; k < count; k++) {
    b.storey(['Sling', 'Rigging', 'Counterweights', 'Headframe'][k], k * separation)
    const f = r.range(0, TAU),
      flank = k % 2 ? -1 : 1,
      warp = r.range(-4, 4)
    const web = Array.from({ length: cols }, (_, i) =>
      Array.from({ length: rows }, (_, j) => {
        const dx = 17.6 * i + 2.41 * Math.sin(j * 1.37 + f) + r.range(-1.82, 1.82)
        const dz = (j - (rows - 1) * 0.5) * 17.41 + warp * Math.sin(i * 1.43) + r.range(-1.44, 1.44)
        const y = k * separation + 1.31 * Math.sin(i * 0.93 + j * 0.88 + f) + r.range(-0.71, 0.71)
        return [dx, y, dz]
      }),
    )
    webs.push(web)
    const mesh = []
    const anchor = r.int(0, rows - 1)
    for (let i = 0; i < cols; i++) {
      const leg = r.int(0, rows - 1)
      for (let j = 0; j < rows; j++) {
        const p = web[i][j]
        knot(b, p, r, j + i * rows, web[i === cols - 1 ? i - 1 : i + 1][j])
        if (i > 0 && i < cols - 1 && j === leg) hoist(b, p, 1 + i + k * cols, weight)
        if (j) mesh.push([p, web[i][j - 1]])
        if (!i) continue
        if (j === leg || r.chance(0.36)) mesh.push([web[i - 1][j], p])
        if (j === leg) {
          const other = j === rows - 1 ? j - 1 : j === 0 ? 1 : j + r.pick([-1, 1])
          mesh.push([web[i - 1][other], p])
        }
        if (j !== leg && r.chance(0.48)) {
          const ghost = lerp(p, web[i - 1][j], 0.43)
          for (const z of [-0.51, 0.51])
            tube(
              b,
              'rust',
              [add(p, [0, 0, z]), add(ghost, [0, -3.31, z]), add(ghost, [0, -6.81, z])],
              0.064,
              6,
            )
          b.prop('props/emergency-light', add(p, [-1.97, 0.19, 0.36]), Math.PI / 2, 0.81)
        }
      }
    }
    for (const [a, c] of mesh) stitch(a, c)
    if (!k) spawn = [web[0][anchor], web[0][anchor === 0 ? 1 : anchor - 1]]
    const end = flank > 0 ? cols - 1 : 0
    if (k === count - 1) {
      finish = { p: web[end][anchor], flank }
      continue
    }
  }
  for (let k = 0; k < count - 1; k++) {
    const s = k % 2 ? -1 : 1,
      c = s > 0 ? cols - 1 : 0
    for (const [j, index] of [0, rows - 1].entries()) {
      const slot = index
      const p = webs[k][c][index],
        q = webs[k + 1][c][slot]
      const z = (j ? 1 : -1) * ((17.41 * (rows - 1)) / 2 - r.range(3.56, 5.16))
      const mid = [p[0] + s * r.range(25.42, 32.47), (p[1] + q[1]) * 0.5, z]
      // Keep the outgoing span on the outside of this sling. If the return
      // cuts across the lower cable the tall figure can strike its head.
      const top = add(mid, [-s * 1.91, 0, (j ? 1 : -1) * 16])
      for (const x of [mid, top]) knot(b, x, r, c + j)
      suspension(b, p, mid, 1.78, 0.44, r)
      suspension(b, mid, top, 1.63, 0.87, r)
      suspension(b, top, q, 1.91, 0.45, r)
      hoist(b, top, 'TR ' + k + '-' + j, weight)
    }
  }
  const left = webs[0][1][rows - 1],
    right = webs[0][cols - 2][rows - 1]
  const near = [left[0], left[1], left[2] + 22.72],
    far = [right[0], right[1], near[2]]
  for (const [p, q] of [
    [left, near],
    [right, far],
  ]) {
    knot(b, q, r, 3)
    stitch(p, q)
  }
  const start = add(near, [3.46, 0, 0]),
    end = add(far, [-3.46, 0, 0])
  for (const z of [-1.11, 1.11])
    tube(b, 'iron', [add(start, [-3, 5.97, z]), add(end, [3, 5.97, z])], 0.077, 7)
  b.motion({ delta: sub(end, start), carry: true, weight: true }, () => {
    b.data.probes.push({ type: 'cradle', group: b.group, p: start })
    box(b, 'iron', lift(start, -0.16), 3.46, 0.16, 2.64, 0, 'floor')
    for (const z of [-1.14, 1.14]) {
      const ends = [add(start, [-1.59, 0, z]), add(start, [1.59, 0, z])]
      railing(b, 'hazard', ends, 0.94)
      for (const v of ends) tube(b, 'black', [v, add(start, [0, 5.96, z])], 0.046)
      box(b, 'hazard', add(start, [0, 5.83, z]), 0.46, 0.31, 0.26)
    }
  })
  b.mark('Cable lift', near)
  b.effect('winch', lift(near, 3.08))
  b.rig.install(b)
  const random = b.random('void')
  for (let j = 0; j < 330; j++) {
    const p = [
      random.range(-18, cols * 17.6 + 18),
      random.range(-42, -16),
      random.pick([-1, 1]) * random.range(61, 93),
    ]
    const q = add(p, [random.range(-3, 3), random.range(64, 105), random.range(-4, 4)])
    tube(b, 'black', [p, q], random.range(0.029, 0.094), 5, 'detail', false)
    if (j % 6 === 0) {
      const at = lerp(p, q, random.range(0.13, 0.76))
      box(b, 'iron', at, 2.6, 2.36, 2.98, 0.31, 'detail')
      box(b, 'hazard', lift(at, 1.34), 2.67, 0.17, 3.01, 0.31, 'detail')
      box(b, 'bulb', lift(at, 2.37), 0.47, 0.14, 0.47, 0, 'detail')
    }
  }
  b.start(...spawn)
  b.data.spawn.pitch = -0.11
  const p = add(finish.p, [finish.flank * 1.42, 0, 0])
  threshold(b, p, finish.flank > 0 ? Math.PI : 0, 'hazard')
}
