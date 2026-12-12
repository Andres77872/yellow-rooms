import { CELL, worldToCell } from '../world/constants.js'
import { hasLineOfSight, hasWalkableCorridor, cellBlocked } from '../player/collision.js'

const TRIALS = new Set(['stairwell', 'showroom', 'babel', 'poolrooms'])
const RAD = Math.PI / 180

// Read only already-resident collision data. The short ray fan rejects a
// corner that happens to have a clear centre ray. Never reroute a spawn.
export function spawnHeading(cm, family, spawn, yaw) {
  if (spawn.yaw != null || !TRIALS.has(family)) return yaw
  const { x, z } = spawn
  const ray = (a, distance) => hasLineOfSight(cm, x, z, x - Math.sin(a) * distance, z - Math.cos(a) * distance, 0)
  const clear = (a, distance) => [-30, -15, 0, 15, 30].filter(d => ray(a + d * RAD, distance)).length
  if (ray(yaw, 3) || clear(yaw, 3) >= 3) return yaw
  let best = yaw
  let score = -Infinity
  for (const turn of [-30, 30, -60, 60, -90, 90]) {
    const a = yaw + turn * RAD
    const tx = x - CELL * Math.sin(a)
    const tz = z - CELL * Math.cos(a)
    if (cellBlocked(cm, worldToCell(tx), worldToCell(tz), 0) ||
        !hasWalkableCorridor(cm, x, z, tx, tz, 0) || !ray(a, 6)) continue
    const fan = clear(a, 6)
    if (fan < 3) continue
    const rank = fan + Number(ray(a, 10)) - Math.abs(turn) / 60
    if (rank > score) { score = rank; best = a }
  }
  return best
}
