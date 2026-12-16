import { Line3, Vector3 } from 'three'

// A shifted line through the same doorway is a poor second route. Charge a
// higher cost near the original walk without blocking shared entrances,
// stairs or doors. All distances include the difference between storeys.
export const SEPARATION = 3
export const MIN_STRETCH = 12
const cell = 6
const bucket = (x, z) => x * 65536 + z

function corridor(route) {
  const chunks = new Map(),
    point = new Vector3()
  for (let j = 1; j < route.length; j++) {
    const line = new Line3(route[j - 1].p, route[j].p)
    const x = Math.floor(line.start.x / cell),
      z = Math.floor(line.start.z / cell)
    // Cell size exceeds separation + 1.5 times the longest sampled edge.
    for (let u = x - 1; u <= x + 1; u++)
      for (let v = z - 1; v <= z + 1; v++) {
        const id = bucket(u, v)
        if (!chunks.has(id)) chunks.set(id, [])
        chunks.get(id).push(line)
      }
  }
  return (p, margin = 0) => {
    const segments = chunks.get(bucket(Math.floor(p.x / cell), Math.floor(p.z / cell)))
    if (!segments) return false
    for (const line of segments) {
      line.closestPointToPoint(p, true, point)
      if (point.distanceToSquared(p) < (SEPARATION + margin) ** 2) return true
    }
    return false
  }
}

export function measureSeparation(reference, path) {
  const nearby = corridor(reference),
    mid = new Vector3()
  let metres = 0,
    apart = 0,
    longest = 0,
    stretch = 0
  for (let j = 1; j < path.length; j++) {
    const p = path[j - 1].p,
      q = path[j].p,
      len = p.distanceTo(q)
    metres += len
    // The half-length guard makes this a conservative lower bound even
    // where the two edges cross between different samples.
    if (nearby(mid.lerpVectors(p, q, 0.5), len * 0.5)) stretch = 0
    else {
      apart += len
      stretch += len
      longest = Math.max(longest, stretch)
    }
  }
  return { metres, apart, longest }
}

export function diversion(nav, from, to, base = nav.path(from, to), standing = false) {
  if (!base.length) return null
  const nearby = corridor(base),
    avoid = new Set()
  for (const n of nav.nodes) if (nearby(n.p, 0.58)) avoid.add(n)
  const path = nav.path(from, to, standing, avoid)
  if (!path.length || path.at(-1).p.distanceTo(to) >= 0.85) return null
  const stats = measureSeparation(base, path)
  return stats.longest >= MIN_STRETCH ? { ...stats, path } : null
}
