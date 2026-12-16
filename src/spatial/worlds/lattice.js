import { add, angle, box, dir, dist, lerp, lift, local, polar, railing, sample, sub, TAU, tube, UP } from '../shape.js'
import { cage, threshold } from '../kit.js'
import { installRails, suspension } from './latticeBridge.js'
import { plant } from './latticePlant.js'
import { bypass, knot, Rigging } from './latticeRigging.js'
import { beam, clamp, collar, plate, rod } from './latticeSteel.js'

function hoist(b, p, i, r) {
  // Keep the whole stroke inside the vertical gap, including a second
  // deck directly below and the maximum opposing sag between web layers.
  const q = lift(p, -1.57)
  for (const side of [-1, 1]) {
    plate(b, 'safety', add(q, [side * 0.88, 0.034, 0]), 0.21, 1.36, 2.07)
    plate(b, 'steel', add(q, [side * 0.88, 0.95, 0]), 0.28, 0.61, 2.18)
    for (let j = 0; j < 4; j++)
      plate(b, 'steel', add(q, [0, -0.42 + 0.24 * j, side * 0.71]), 2.23, 0.18, 0.32)
    for (const z of [-0.84, 0.84])
      for (const y of [-0.48, 0.53]) collar(b, 'flange', add(q, [side * 0.99, y, z]), [1, 0, 0], 0.071, 0.077)
    // A fixed guide overlaps the piston even at full extension.
    for (const z of [-0.58, 0.58]) {
      const guide = add(q, [side * 0.44, -0.61, z])
      rod(b, 'steel', guide, lift(guide, 2.035), 0.104)
      plate(b, 'steel', lift(guide, 1.998), 0.34, 0.138, 0.31)
      collar(b, 'flange', guide, UP, 0.133, 0.115)
    }
  }
  const origin = lift(p, 3.61)
  plate(b, 'steel', lift(origin, 0.148), 3.98, 0.49, 0.66)
  b.motion({ joint: 'return loads', delta: [0, -1.04, 0], decor: true }, () => {
    b.prop('props/counterweight-arbor', lift(q, -1.59), 0.16, [0.73, 2.74, 0.33])
    plate(b, 'safety', lift(q, -1.69), 1.57, 0.34, 1.41)
    plate(b, 'steel', lift(q, -1.87), 1.68, 0.09, 1.49)
    for (const x of [-0.44, 0.44])
      for (const z of [-0.58, 0.58]) rod(b, 'flange', add(q, [x, -1.68, z]), add(q, [x, 1.1, z]), 0.066)
  })
  for (const sign of [-1, 1]) {
    const post = add(origin, [sign * 1.53, 0, 0])
    clamp(b, lift(post, 0.13), 0, 0.73)
    beam(b, 'safety', lift(post, 0.46), lift(origin, 1.09), 0.15, 0.18)
    for (let j = 0; j < 4; j++)
      b.prop('props/hanging-strap', add(post, [sign * -0.31 * j, -0.53, 0]), 0, 0.98)
    const lamp = add(origin, [sign * 1.54, -0.245, 0])
    b.lamp(lamp, 0xaddaff, 27, 10, { down: 0.93, size: 0.19 }, () =>
      box(b, 'fluoro', lift(lamp, 0.081), 0.5, 0.068, 0.46, 0, 'detail'),
    )
    b.effect('shaft', lamp, { radius: 0.23, spread: 0.23, height: 6.7 })
  }
  plate(b, 'steel', lift(origin, 0.81), 0.37, 0.87, 0.45)
  b.effect('vapour', lift(origin, -2.74), { radius: 5.92, height: 1.87, density: 0.119 })
  // One drum for the paired return loads. Its outer races and axle
  // remain fixed and the spoke angle follows the actual stroke.
  const middle = lift(origin, 0.754)
  const shaft = [0, 0, 1]
  collar(b, 'flange', middle, shaft, 0.153, 1.071)
  for (const s of [-1, 1]) {
    const c = add(middle, shaft, 0.396 * s)
    const ring = sample(28, t => add(c, [0.416 * Math.cos(TAU * t), 0.416 * Math.sin(TAU * t), 0]))
    tube(b, 'steel', ring, 0.068, 10, 'detail', false)
    collar(b, 'safety', c, shaft, 0.186, 0.139)
    b.effect('sheave', c, { radius: 0.416, travel: 1.04 })
  }
  b.sign(add(origin, [0, 0.16, 0.333]), Math.PI / 2, 1.42, 'LOAD ' + i, 'SWL   400 KG', 'warning')
  if (r.chance(0.61)) b.effect('winch', q)
  b.mark('Weight ' + i, p)
}

function landingGate(b, hub, flank) {
  const p = add(hub, [flank * 1.42, 0, 0])
  const heading = flank > 0 ? Math.PI : 0
  const at = local(p, heading)
  threshold(b, p, heading, 'safety')
  // A framed lift door on the final landing. Both guides pick up the
  // yoke above the existing exit, with the green strips left exposed.
  for (const side of [-1, 1]) {
    const foot = at(-0.06, 0, side * 0.79),
      cap = lift(foot, 2.53)
    plate(b, 'steel', lift(foot, 1.24), 0.32, 2.58, 0.16, heading)
    for (const y of [0.16, 0.65, 1.78, 2.31]) {
      plate(b, 'flange', lift(foot, y), 0.379, 0.104, 0.175, heading, false)
      collar(b, 'steel', at(0.132, y, side * 0.79), dir(heading), 0.035, 0.043)
    }
    beam(b, 'steel', cap, lift(hub, 3.35), 0.148, 0.15)
    plate(b, 'steel', at(0.04, 1.1, side * 0.253), 0.035, 2.16, 0.496, heading)
    for (let i = 0; i < 5; i++)
      plate(b, 'flange', at(0.063, 0.28 + i * 0.073, side * 0.253), 0.036, 0.027, 0.31, heading)
  }
  plate(b, 'steel', at(-0.067, 2.52, 0), 0.39, 0.24, 1.86, heading)
  plate(b, 'flange', at(0.074, 0.031, 0), 0.31, 0.054, 1.69, heading)
}

export function lattice(b) {
  const r = b.random('splices'),
    cols = r.int(6, 8) + b.sizeStep,
    rows = r.pick([3, 4]) + (b.sizeStep > 0 ? 1 : 0),
    count = b.plan?.levels ?? (b.data.level >= 4 ? 4 : 3),
    separation = 10.82
  b.rig = new Rigging((count - 1) * separation + 42, -41)
  const n = rows * cols
  Object.assign(b.data, {
    surface: 'deck',
    fall: true,
    drop: -17,
    spacing: 0.368,
    variant: count + ' tangled nets · ' + n + ' knots each',
    climate: {
      exposure: 0.625,
      sky: 0x7693a5,
      shaftLimits: [-8, (count - 1) * separation + 9],
      weather: [118, 0.43, 0.54, 0],
      sunDisk: 0.012,
      horizon: 0x3d5861,
      direction: [0.63, 0.81, -0.49],
      fog: 0x2f4047,
      ambient: 0xa3c6da,
      bounce: 0x777167,
      intensity: 0.44,
      sun: 0xb5d7ed,
      sunPower: 1.14,
    },
    cycle: { initial: 0, period: 48, travel: 10, warning: 5, names: ['Near cradle', 'Far cradle'] },
  })
  const weight = b.random('loads')
  const webs = []
  let spawn, finish
  function stitch(p, q) {
    b.rig.links.push([p, q])
    const length = dist(p, q)
    const w = r.range(1.35, 2.27)
    const edge = suspension(b, p, q, w, Math.min(length * 0.049, r.range(0.38, 1.12)), r)
    if (r.chance(0.51)) {
      const a = angle(p, q) + Math.PI / 2
      const mast = polar(edge, a, 0.47)
      beam(b, 'steel', lift(edge, -0.12), lift(mast, -0.12), 0.146, 0.16)
      rod(b, 'steel', lift(mast, -0.12), lift(mast, 1.59), 0.069)
      clamp(b, lift(mast, 1.57), a, 0.16)
      collar(b, 'flange', lift(mast, 0.13), UP, 0.094, 0.22)
      cage(b, polar(edge, a, 0.19, 1.41), a + Math.PI, 18)
      b.prop('props/handrail-terminal', edge, a, 0.79)
    }
  }
  for (let k = 0; k < count; k++) {
    b.storey(['Sling', 'Rigging', 'Counterweights', 'Headframe'][k] ?? 'Span ' + (k + 1), k * separation)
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
        if (j !== leg && r.chance(0.48)) bypass(b, p, web[i - 1][j])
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
  // Keep the entire moving cabin clear of risers, including between stops.
  const samples = Math.ceil(dist(start, end) / 0.5)
  for (let i = 0; i <= samples; i++) b.rig.deck(lerp(start, end, i / samples), 1.93, true)
  const overhang = 3.46 / (end[0] - start[0])
  const trackA = lift(lerp(start, end, -overhang), 5.97)
  const trackB = lift(lerp(start, end, 1 + overhang), 5.97)
  for (const p of [near, far]) {
    const top = p === near ? trackA : trackB
    beam(b, 'steel', lift(p, 3.35), top, 0.388, 0.388)
    beam(b, 'steel', add(top, [0, 0, -1.29]), add(top, [0, 0, 1.29]), 0.31, 0.39)
    for (const sign of [-1, 1]) {
      const saddle = add(top, [0, 0, sign * 1.14])
      beam(b, 'safety', lift(p, 4.73), saddle, 0.14, 0.18)
      clamp(b, saddle, 0, 0.47)
    }
  }
  for (const z of [-1.14, 1.14]) rod(b, 'flange', add(trackA, [0, 0, z]), add(trackB, [0, 0, z]), 0.093)
  b.motion({ delta: sub(end, start), carry: true, weight: true }, () => {
    b.data.probes.push({ type: 'cradle', group: b.group, p: start })
    box(b, 'iron', lift(start, -0.16), 3.46, 0.16, 2.64, 0, 'floor')
    for (const z of [-1.14, 1.14]) {
      const ends = [add(start, [-1.59, 0, z]), add(start, [1.59, 0, z])]
      railing(b, 'safety', ends, 0.94, 0.047)
      const drive = add(start, [0, 5.96, z])
      beam(b, 'safety', lift(ends[0], -0.17), lift(ends[1], -0.17), 0.18, 0.29)
      for (const v of ends) {
        rod(b, 'rubber', v, drive, 0.071)
        clamp(b, v, 0, 0.24)
      }
      box(b, 'safety', add(start, [0, 5.83, z]), 0.46, 0.31, 0.26)
      for (const x of [-0.25, 0.25]) collar(b, 'steel', add(drive, [x, 0.137, 0]), [0, 0, 1], 0.177, 0.27)
    }
    beam(b, 'steel', add(start, [0, 5.85, -1.14]), add(start, [0, 5.85, 1.14]), 0.24, 0.21)
    b.lamp(lift(start, 5.51), 0xffcf8d, 32, 9, { span: 1.14, heading: Math.PI / 2, down: 0.86 }, () =>
      box(b, 'bulb', lift(start, 5.68), 0.19, 0.082, 1.29, 0, 'detail'),
    )
  })
  b.mark('Cable lift', near)
  b.effect('winch', lift(near, 3.08))
  installRails(b)
  b.rig.install(b)
  plant(b)
  b.start(...spawn)
  b.data.spawn.pitch = -0.11
  landingGate(b, finish.p, finish.flank)
}
