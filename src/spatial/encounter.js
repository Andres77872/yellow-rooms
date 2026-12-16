import { Vector3 } from 'three'

// Only a short unrolled approach is given to the first encounter. Keep the
// remainder of the journey out of the pursuit worker and out of its policy.
export function approachToExit(route) {
  const path = []
  let walked = 0,
    previous = null
  for (const [x, y, z] of route ?? []) {
    const point = new Vector3(x, y, z)
    if (previous && previous.distanceToSquared(point) < 1.21) continue
    if (previous) walked += previous.distanceTo(point)
    path.push([x, y, z])
    if (walked >= 50) break
    previous = point
  }
  return path
}

// Prefer a concealed side route over confronting a runner in the sole
// opening. Require a real, swept path back from the candidate. In a tunnel
// with no viable flank the encounter starts at the entrance once clear.
export function firstEncounter(space, nav, entry, approach) {
  const intro = (approach ?? []).map((p) => new Vector3(...p))
  const upper = entry.clone()
  upper.y += 1.4
  const eye = new Vector3()
  const options = new Map()
  for (const node of nav.nodes) {
    const p = node.p,
      dy = Math.abs(p.y - entry.y)
    if (dy > 4.8) continue
    const d = p.distanceToSquared(entry)
    if (d < 19 ** 2 || d > 36 ** 2) continue
    const key = [Math.floor(p.x / 3), Math.floor(p.y / 3), Math.floor(p.z / 3)].join('/')
    if (options.has(key)) continue
    let lateral = 144
    for (const q of intro) lateral = Math.min(lateral, p.distanceToSquared(q))
    if (lateral < 4.1 ** 2 || !nav.size(node)) continue
    eye.copy(p).y += nav.agent.height * 0.8
    const exposed = space.visible(upper, eye)
    const score = Math.abs(Math.sqrt(d) - 24) + dy * 1.75 - Math.sqrt(lateral) + Number(exposed) * 13
    options.set(key, { p, score })
  }
  const candidates = [...options.values()].sort((a, b) => a.score - b.score)
  let best = null
  for (const { p } of candidates.slice(0, 9)) {
    const path = nav.path(p, entry)
    if (!path.length) continue
    let distance = 0,
      mergesAt = 0
    // A parallel track behind a long wall is not a nearby encounter.
    // Reject head-on approaches sharing the first stretch of the route.
    for (let i = 1; i < path.length; i++) {
      distance += path[i - 1].p.distanceTo(path[i].p)
      if (
        i % 3 === 0 &&
        path[i].p.distanceToSquared(entry) > 6 ** 2 &&
        intro.some((q) => q.distanceToSquared(path[i].p) < 1.65 ** 2)
      )
        mergesAt += 3 * nav.spacing
    }
    if (distance > 76 || mergesAt > 10) continue
    if (distance < 47 && mergesAt < 3) return { from: p, path, delayed: false }
    const cost = mergesAt * 2 + distance
    if (!best || cost < best.cost) best = { from: p, path, delayed: false, cost }
  }
  if (best) return best
  const source = nav.near(entry)
  return { from: source?.p ?? null, path: [], delayed: true }
}
