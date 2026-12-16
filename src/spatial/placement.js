import { Vector3 } from 'three'
import { PLAYER, Space } from './space.js'
import { band } from './layers.js'
import { middle } from './dimensions.js'
import { TAU } from './shape.js'

// Work in the local footprint of the middle storey. An atrium, a cable
// net or a spiral may have no ground at its mathematical centre. Never
// fill that void or change the architecture just to place a body there.
function centerOf(data, k) {
  const { bottom, top } = band(data.storeys, k)
  let x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity
  for (const body of data.bodies) {
    if (body.kind !== 'floor' || body.group) continue
    const a = body.position
    for (let i = 0; i < a.length; i += 3) {
      if (a[i + 1] < bottom || a[i + 1] > top) continue
      x0 = Math.min(x0, a[i])
      x1 = Math.max(x1, a[i])
      z0 = Math.min(z0, a[i + 2])
      z1 = Math.max(z1, a[i + 2])
    }
  }
  if (!Number.isFinite(x0)) throw Error('Missing walkable middle floor')
  return [(x0 + x1) / 2, data.storeys[k].y, (z0 + z1) / 2]
}

export function centerSpawn(data, b) {
  const k = middle(data.storeys.length)
  const target = b.center ?? centerOf(data, k)
  const { bottom, top } = band(data.storeys, k)
  const space = new Space(data)
  const q = new Vector3(),
    dir = new Vector3(),
    eye = new Vector3()
  const agent = { ...PLAYER, radius: 0.42 }
  const angle = b.random('central outlook').range(0, TAU)
  function standing(x, z) {
    q.set(x, target[1], z)
    const y = space.support(q, Math.min(5, top - target[1]), Math.min(5, target[1] - bottom))
    if (!Number.isFinite(y) || space.supportGroup || y < bottom || y >= top) return false
    q.y = y
    if (space.blocked(q, PLAYER.height, agent)) return false
    const p = q.toArray()
    for (const phase of [0, 0.5, 1]) {
      space.set(phase)
      if (!space.valid(p, PLAYER.height, agent) || space.supportGroup) return false
    }
    return true
  }
  try {
    let found = standing(target[0], target[2])
    for (let r = 0.4; !found && r < 140; r += 0.4) {
      const steps = Math.ceil((TAU * r) / 0.45)
      for (let j = 0; j < steps && !found; j++) {
        const t = angle + (TAU * j) / steps
        found = standing(target[0] + Math.cos(t) * r, target[2] + Math.sin(t) * r)
      }
    }
    if (!found) throw Error('Could not find support on the middle storey')
    space.set(data.cycle.initial)
    eye.copy(q).y += 1.58
    let yaw = 0,
      best = 0
    for (let i = 0; i < 32; i++) {
      const t = angle + (i * TAU) / 32
      const range = (s) => {
        dir.set(-Math.sin(s), 0, -Math.cos(s))
        return space.reach(eye, dir, b.viewLimit?.(eye, dir) ?? 32)
      }
      const score = range(t) + 0.22 * (range(t - 0.31) + range(t + 0.31))
      if (score > best) {
        yaw = t
        best = score
      }
    }
    data.center = target
    data.entrance = data.spawn
    data.spawn = { p: q.toArray(), yaw, pitch: -0.09 }
  } finally {
    space.dispose()
  }
}
