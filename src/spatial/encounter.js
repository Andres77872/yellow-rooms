import { Vector3 } from 'three'
import { stalkerSpeed } from '../entities/behavior.js'
import {
  ENEMY_SPAWN_CLEARANCE, HUSK_BAND_MIN, HUSK_BAND_MAX, PURSUER_BAND_MIN, PURSUER_BAND_MAX,
  STALKER_BAND_MIN, STALKER_BAND_MAX, STALKER_VISIBLE_MIN, STALKER_SIGHT,
  EXPLORER_WALK, STALKER_LOST_TIME, STALKER_WARNING,
} from '../core/constants.js'

export const bands = {
  husk: [HUSK_BAND_MIN, HUSK_BAND_MAX],
  pursuer: [PURSUER_BAND_MIN, PURSUER_BAND_MAX],
  stalker: [STALKER_BAND_MIN, STALKER_BAND_MAX],
}

// In stacked rooms, the nearest safe 19 m separation can involve more
// than 90 m of switchbacks. Only the follower takes such a long route.
const FOLLOWER_WALK_LIMIT = 128
// Account for turns and acceleration when checking whether the ambusher
// can round a corner before its very first sight timer expires.
const AMBUSH_APPROACH = (STALKER_LOST_TIME - STALKER_WARNING) * stalkerSpeed(1, EXPLORER_WALK) * 0.8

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
// opening. If no flank has a swept path to the player, let the connected
// search use the main corridor at the same safe distance.
export function firstEncounter(space, nav, entry, approach) {
  const intro = (approach ?? []).map((p) => new Vector3(...p))
  const upper = entry.clone()
  upper.y += 1.4
  const eye = new Vector3()
  const options = new Map()
  const wide = { ...nav.agent, radius: ENEMY_SPAWN_CLEARANCE }
  for (const node of nav.nodes) {
    const p = node.p,
      dy = Math.abs(p.y - entry.y)
    if (dy > 4.8) continue
    const d = p.distanceToSquared(entry)
    if (d < PURSUER_BAND_MIN ** 2 || d > PURSUER_BAND_MAX ** 2) continue
    const key = [Math.floor(p.x / 3), Math.floor(p.y / 3), Math.floor(p.z / 3)].join('/')
    if (options.has(key)) continue
    let lateral = 144
    for (const q of intro) lateral = Math.min(lateral, p.distanceToSquared(q))
    if (lateral < 4.1 ** 2 || !nav.size(node) || space.blocked(p, wide.height, wide)) continue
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
  return { from: null, path: [], delayed: true }
}

// Start at the player and flood connected samples instead of trying A*
// against arbitrary floors on the other side of a well. The final path is
// swept in the direction of attack, including one-way terrain and stairs.
export function nearbyEncounter(space, nav, player, kind, look, avoid = [], seed = Math.random()) {
  const [min, max] = bands[kind]
  const slow = kind === 'pursuer', hazard = kind === 'husk'
  const origin = player.clone()
  origin.y += 1.45
  const eye = new Vector3(), delta = new Vector3()
  const options = new Map()
  const source = nav.near(player, kind === 'stalker' ? 2 : 1)
  if (!source) return { from: null, path: [] }
  const queue = [{ node: source, walked: 0 }]
  const visited = new Set([source])
  const cell = slow ? 2.5 : 1.35
  const limit = slow ? FOLLOWER_WALK_LIMIT : hazard ? 72 : STALKER_SIGHT
  const wide = { ...nav.agent, radius: hazard ? 0.87 : ENEMY_SPAWN_CLEARANCE }
  for (let i = 0; i < queue.length; i++) {
    const { node, walked } = queue[i]
    if (walked > limit) continue
    for (const { to, size, length } of nav.neighbors(node)) {
      if (size < (kind === 'stalker' ? 2 : 1) || visited.has(to)) continue
      visited.add(to)
      queue.push({ node: to, walked: walked + length })
    }
    const p = node.p, d2 = p.distanceToSquared(player)
    if (d2 < min * min || d2 > max * max || (!slow && nav.size(node) < 2)) continue
    if (avoid.some(([x, y, z, r = 2.5]) => (p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2 < r ** 2)) continue
    const key = [Math.floor(p.x / cell), Math.floor(p.y / 2), Math.floor(p.z / cell)].join('/')
    // A foot can fit beside a wall even when the head would intersect it.
    // Prefer open space within each cell. A narrow route is still usable
    // by a moving actor when there is no wider entrance.
    const previous = options.get(key)
    if (previous && !previous.narrow) continue
    const narrow = space.blocked(p, wide.height, wide)
    if (narrow && (hazard || previous)) continue
    eye.copy(p).y += slow ? 0.76 : 1.4
    const clear = space.visible(origin, eye)
    const ahead = look && delta.subVectors(eye, origin).normalize().dot(look) > 0.3
    // In a one-way entrance the only spacious patch may be in front of
    // the player. Prefer cover, and give a visible ambush a longer runway.
    if (clear && ahead && kind === 'stalker' && d2 < STALKER_VISIBLE_MIN ** 2) continue
    if (hazard) {
      // Keep stationary hazards off moving supports, stair treads, narrow
      // choke points and the exit. Leave enough room to skirt the body.
      space.support(p, 0.04, 0.06)
      if (space.supportGroup !== 0) continue
      if (space.data.exit && delta.fromArray(space.data.exit.p).distanceToSquared(p) < 4 ** 2) continue
    }
    const d = Math.sqrt(d2)
    const score = Math.abs(d - (hazard ? 11 : (min + max) / 2)) + 2 * Math.abs(p.y - player.y) +
      (narrow ? 20 : 0) + (clear && ahead ? 32 : 0) + (clear === (slow || hazard) ? 6 : 0) +
      (walked - d) * 0.6 + 3 * Math.sin(i * 0.173 + seed * 6.28)
    options.set(key, { p, score, narrow })
    if (options.size >= 36) break
  }
  const candidates = [...options.values()].sort((a, b) => a.score - b.score)
  const ambush = kind === 'stalker'
  for (const { p } of candidates.slice(0, ambush ? 16 : 10)) {
    const path = nav.path(p, player, ambush)
    if (!path.length) continue
    let metres = 0, canSee = !ambush
    for (let i = 0; i < path.length; i++) {
      if (i) metres += path[i].p.distanceTo(path[i - 1].p)
      if (!canSee && metres <= AMBUSH_APPROACH) {
        eye.copy(path[i].p).y += nav.agent.height * 0.8
        canSee = space.visible(eye, origin)
      }
    }
    if (canSee && metres <= limit) return { from: p, path: hazard ? [] : path }
  }
  return { from: null, path: [] }
}
