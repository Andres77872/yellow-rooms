import {
  add,
  angle,
  box,
  column,
  dir,
  dist,
  lerp,
  lift,
  local,
  polar,
  sample,
  sub,
  TAU,
  tube,
  unit,
  UP,
} from '../shape.js'
import { cage, switchbox } from '../kit.js'
import { beam, clamp, collar, elbow, flange, loom, plate, rod } from './latticeSteel.js'

// A feeder may cross the gap even if there is no footbridge. Suspend the
// two glands and their amber indicator from the spokes under each landing.
export function bypass(b, p, q) {
  const h = angle(p, q)
  const a = polar(p, h, 1.76, -1.15)
  const c = polar(q, h, -1.76, -1.15)
  for (const [socket, yaw] of [
    [a, h],
    [c, h + Math.PI],
  ]) {
    const at = local(socket, yaw)
    beam(b, 'steel', at(-0.07, 0.21, 0), at(-0.07, 0.97, 0), 0.21, 0.16)
    beam(b, 'steel', at(-0.12, 0.19, 0), at(-0.75, 0.96, 0), 0.115, 0.13)
    plate(b, 'steel', at(-0.36, 0.96, 0), 1.16, 0.16, 0.28, yaw)
    plate(b, 'steel', at(-0.14, 0, 0), 0.51, 0.56, 0.47, yaw)
    plate(b, 'safety', at(0, 0.24, 0), 0.39, 0.079, 0.53, yaw)
    collar(b, 'flange', at(0.16, -0.06, 0), dir(yaw), 0.177, 0.175)
    plate(b, 'steel', at(0.122, 0.159, 0), 0.091, 0.104, 0.297, yaw, false)
    box(b, 'signal', at(0.173, 0.137, 0), 0.07, 0.041, 0.25, yaw, 'detail')
  }
  loom(b, a, c, 1.86, 0.076)
}

// Reserve the walkable volume of *all* incident spans before choosing the
// supports. If a riser encounters another deck, seat it on its underside.
export class Rigging {
  constructor(roof, sump) {
    this.roof = roof
    this.sump = sump
    this.columns = new Map()
    this.hubs = []
    this.guards = []
    this.stays = []
    this.anchors = []
    this.links = []
    this.legsByHub = new Map()
  }
  key(x, z) {
    return Math.floor(x / 4) * 1024 + Math.floor(z / 4)
  }
  deck([x, y, z], radius, moving = false) {
    const cell = { x, y, z, r2: radius * radius, moving }
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const key = this.key(x + i * 4, z + j * 4)
        if (!this.columns.has(key)) this.columns.set(key, [])
        this.columns.get(key).push(cell)
      }
  }
  span([x, y, z]) {
    let lo = -Infinity,
      hi = Infinity,
      above
    for (const cell of this.columns.get(this.key(x, z)) ?? []) {
      if ((cell.x - x) ** 2 + (cell.z - z) ** 2 >= cell.r2) continue
      if (cell.moving) return null
      const dh = cell.y - y
      if (dh > 2.67) {
        if (dh - 0.12 < hi) {
          hi = dh - 0.12
          above = [cell.x, cell.y - 0.12, cell.z]
        }
      } else if (dh < -2.86) lo = Math.max(lo, dh + 2.42)
      else return null
    }
    return { lo, hi, above }
  }
  legs(p, phase) {
    const chosen = []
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
    return chosen
  }
  // Reject a complete run if either outgoing bend, or any part of the
  // horizontal trunk, would pierce another landing or its headroom.
  clearRun(a, c) {
    const n = Math.ceil(dist(a, c) / 0.32)
    for (let j = 0; j <= n; j++) {
      const [x, y, z] = lerp(a, c, j / n)
      for (const cell of this.columns.get(this.key(x, z)) ?? []) {
        if (cell.y > y + 0.53 || cell.y < y - (cell.moving ? 6.56 : 2.49)) continue
        if ((cell.x - x) ** 2 + (cell.z - z) ** 2 < cell.r2) return false
      }
    }
    return true
  }
  pipework(b) {
    const service = b.random('pressure returns')
    const connections = new Set()
    const ports = (hub) =>
      this.legsByHub
        .get(hub)
        .slice(1)
        .filter((leg) => !connections.has(leg))
    for (const [p, q] of this.links) {
      const y = Math.min(p[1], q[1]) - service.range(1.12, 2.14)
      const r = service.range(0.145, 0.213)
      let best
      for (const left of ports(p)) {
        for (const right of ports(q)) {
          const h = angle(left.v, right.v)
          const a = polar(left.v, h, 0.54),
            c = polar(right.v, h, -0.54)
          const start = [a[0], y, a[2]],
            end = [c[0], y, c[2]]
          const length = dist(start, end)
          if (length < 5 || (best && length > best.length)) continue
          if (!this.clearRun(lift(a, 3.14), start) || !this.clearRun(lift(c, 3.14), end)) continue
          if (this.clearRun(start, end)) best = { left, right, a, c, start, end, length, h }
        }
      }
      if (!best) continue
      const { left, right, a, c, start, end, h } = best
      const mid = lerp(start, end, 0.5)
      for (const [leg, tap, corner] of [
        [left, a, start],
        [right, c, end],
      ]) {
        connections.add(leg)
        const top = lift(tap, 3.14)
        beam(b, 'steel', lift(leg.v, 3.14), top, 0.49, 0.37)
        elbow(b, top, corner, mid, r, 0.48)
        for (const k of [0.19, 1.86, 2.93]) {
          const seat = lift(tap, k)
          beam(b, 'flange', lift(leg.v, k), seat, 0.16, 0.089, false)
          collar(b, 'steel', seat, UP, r * 1.22, 0.095)
        }
        flange(b, lift(tap, 0.64), UP, r, 8)
        flange(b, add(corner, dir(h), (leg === left ? 1 : -1) * 0.84), dir(h), r, 6)
      }
      flange(b, mid, dir(h), r)
      // A deep loop over an empty bay is safe. If another span passes
      // below, carry the feed along the underside of the pressure line.
      const sag = service.range(1.25, 2.09)
      const feed = sample(12, (t) => lift(lerp(a, c, t), 2.91 - 4 * t * (1 - t) * sag))
      if (feed.slice(1).every((x, j) => this.clearRun(feed[j], x))) loom(b, feed[0], feed.at(-1), sag, 0.058)
      else loom(b, lift(start, 0.6), lift(end, 0.6), 0.99, 0.053)
    }
  }
  install(b) {
    for (const { foot, end, top, h } of this.stays) {
      const free = this.span(end)
      if (!free || free.hi <= top[1] - end[1]) continue
      const shoe = lift(end, -0.13)
      beam(b, 'steel', lift(foot, -0.13), shoe, 0.15, 0.17)
      rod(b, 'flange', shoe, top, 0.037)
      clamp(b, shoe, h, 0.19)
      collar(b, 'steel', lift(end, 0.15), UP, 0.067, 0.34)
      collar(b, 'flange', top, dir(h), 0.111, 0.128)
    }
    for (const { p, phase, i } of this.hubs) {
      const legs = this.legs(p, phase)
      this.legsByHub.set(p, legs)
      const crown = lift(p, 3.35)
      collar(b, 'steel', crown, UP, 0.42, 0.42, true)
      collar(b, 'safety', lift(crown, -0.16), UP, 0.44, 0.083)
      if (i % 3 === 0) {
        const lamp = lift(crown, -0.381)
        collar(b, 'flange', lift(crown, -0.245), UP, 0.286, 0.094)
        b.lamp(lamp, 0xc3e4ff, 26, 8.5, { down: 0.91, size: 0.182 }, () =>
          column(b, 'fluoro', lift(lamp, 0.047), 0.213, 0.063, 12, 'detail'),
        )
        b.effect('shaft', lamp, { radius: 0.18, spread: 0.205, height: 3.68 })
      }
      for (const [j, leg] of legs.entries()) this.mast(b, p, crown, leg, j, i)
    }
    this.pipework(b)
  }
  mast(b, p, crown, { v, a, lo, hi, above }, index, i) {
    const at = local(v, a)
    const head = at(0, Math.min(3.74, hi - 0.065), 0)
    const top = at(0, Math.min(this.roof - v[1], hi), 0)
    const foot = at(0, Number.isFinite(lo) ? -0.42 : this.sump - v[1], 0)
    const radius = [0.223, 0.177, 0.141][index]
    if (above) {
      if (dist(top, above) > 0.01) beam(b, 'steel', top, above, 0.31, 0.19)
    } else this.anchors.push(top)
    if (!Number.isFinite(lo)) this.anchors.push(foot)
    rod(b, 'steel', foot, top, radius)
    for (const x of [top, head, foot]) collar(b, 'flange', x, UP, radius * 1.23, 0.116)
    for (let y = foot[1] + 4.3; y < top[1] - 1; y += 6.4) {
      const joint = [v[0], y, v[2]]
      if (Math.abs(y - v[1]) < 3.9) continue
      collar(b, 'steel', joint, UP, radius * 1.29, 0.22)
      collar(b, 'flange', lift(joint, 0.07), UP, radius * 1.31, 0.04)
    }
    flange(b, at(0, 0.31, 0), UP, radius, 6)
    flange(b, at(0, 2.07, 0), UP, radius, 6)
    beam(b, 'steel', at(-0.98, -0.156, 0), at(0, -0.156, 0), 0.39, 0.32)
    const brace = lift(p, -1.51)
    rod(b, 'steel', at(0, -0.31, 0), brace, 0.114)
    const axis = unit(sub(brace, v))
    collar(b, 'flange', lerp(at(0, -0.31, 0), brace, 0.24), axis, 0.149, 0.103)
    beam(b, 'steel', head, crown, 0.15, 0.21)
    rod(b, 'rubber', lift(head, -0.12), lift(crown, -0.12), 0.055, false)
    if (index !== 0) return

    // Return from the distribution head into the riser. The short leg of
    // the elbow ends in a flange on the mast, never in the walkable gap.
    elbow(b, at(0.46, 3.62, 0), at(0.46, 0.74, 0), at(0, 0.74, 0), 0.137, 0.24)
    beam(b, 'steel', at(0, 3.62, 0), at(0.46, 3.62, 0), 0.31, 0.31)
    flange(b, at(0.46, 1.21, 0), UP, 0.137, 6)
    for (const y of [1.79, 2.97]) {
      collar(b, 'flange', at(0.46, y, 0), UP, 0.161, 0.087)
      plate(b, 'steel', at(0.29, y, 0), 0.38, 0.071, 0.12, a)
    }
    // Terminal enclosure, conduit glands and a drip loop under the lid.
    plate(b, 'steel', at(-0.204, 1.13, 0), 0.19, 0.66, 0.5, a)
    plate(b, 'flange', at(-0.302, 1.13, 0), 0.04, 0.59, 0.45, a)
    for (const z of [-0.18, 0.18]) {
      for (const y of [0.9, 1.36]) collar(b, 'steel', at(-0.33, y, z), dir(a), 0.027, 0.034)
      rod(b, 'rubber', at(-0.188, 1.38, z), at(-0.188, 3.64, z), 0.033, false)
      plate(b, 'steel', at(-0.14, 3.64, z), 0.184, 0.15, 0.164, a, false)
      for (const h of [1.67, 2.86]) {
        plate(b, 'steel', at(-0.138, h, z), 0.159, 0.105, 0.113, a, false)
        collar(b, 'flange', at(-0.188, h, z), UP, 0.055, 0.068)
      }
      const loop = sample(10, (t) =>
        at(
          -0.241 - 0.127 * Math.sin(t * Math.PI) + 0.162 * t * t,
          0.816 - 0.36 * Math.sin(t * Math.PI) - t * 0.12,
          z,
        ),
      )
      tube(b, 'rubber', loop, 0.027, 6, 'detail', false)
      collar(b, 'flange', loop[0], UP, 0.045, 0.128)
    }
    const front = a + Math.PI
    cage(b, at(-0.43, 2.32, 0), front, 19, i % 4 === 0 ? 1 : 0)
    if (i % 3 === 0) switchbox(b, at(-0.357, 1.07, 0), front, 'Reverse the winch')
  }
}

export function knot(b, p, r, i, approach = null) {
  column(b, 'grate', lift(p, -0.19), 2.37, 0.19, 9, 'floor')
  const phase = approach ? angle(p, approach) + Math.PI / 3 : r.range(0, 0.84)
  const points = sample(9, (t) => polar(p, t * TAU, 2.37))
  // Ring girder, spoke seats and an inspection cover above the winch.
  for (let k = 0; k < 9; k++) {
    const a = points[k],
      c = points[k + 1]
    const mid = lerp(a, c, 0.5)
    const yaw = angle(a, c)
    beam(b, 'steel', lift(a, -0.197), lift(c, -0.197), 0.212, 0.422)
    plate(b, 'flange', lift(mid, 0.025), dist(a, c), 0.046, 0.27, yaw)
    beam(b, 'steel', lift(p, -0.155), lift(a, -0.155), 0.135, 0.29)
    plate(b, 'steel', lift(a, -0.18), 0.27, 0.45, 0.255, yaw, false)
    for (const t of [0.13, 0.87]) collar(b, 'steel', lift(lerp(a, c, t), 0.054), UP, 0.045, 0.033)
    collar(b, 'flange', polar(p, (k * TAU) / 9, 0.609, 0.051), UP, 0.042, 0.03)
  }
  collar(b, 'steel', lift(p, -0.116), UP, 0.709, 0.3)
  collar(b, 'flange', lift(p, 0.03), UP, 0.505, 0.028)
  b.rig.deck(p, 2.59)
  b.rig.hubs.push({ p, phase, i })
  const marker = lift(p, -1.96)
  rod(b, 'steel', lift(p, -0.16), lift(marker, 0.14), 0.245)
  flange(b, lift(p, -1.58), UP, 0.245)
  collar(b, 'safety', lift(marker, 0.165), UP, 0.283, 0.124)
  b.lamp(marker, 0xffa54c, 7.1, 5, { cue: 'winch', size: 0.089 }, () =>
    column(b, 'bulb', lift(marker, -0.09), 0.094, 0.209, 8, 'detail'),
  )
}
