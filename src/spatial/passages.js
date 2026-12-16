import { Vector3 } from 'three'
import { layerAt } from './layers.js'
import { PLAYER } from './space.js'

// Adjacent addresses are reversible. Changing sector does not change the
// expedition, seed or number of floors. No visit log is needed to go back.
export const bearings = [
  { name: 'East', x: 1, z: 0 },
  { name: 'South', x: 0, z: 1 },
  { name: 'West', x: -1, z: 0 },
  { name: 'North', x: 0, z: -1 },
]

export function adjacent(region, direction) {
  const { x, z } = bearings[direction]
  return { x: region.x + x, z: region.z + z }
}

export function returnPassage(passages, source, previous) {
  // Some floors are too narrow for four safe stops. If a crossing had
  // to change elevation, the same marker should still take us right back.
  if (previous?.arrival === source) return previous.departure
  const { floor, direction } = source
  const reverse = (direction + 2) % 4
  let best
  for (const gate of passages) {
    if (gate.direction !== reverse) continue
    if (!best || Math.abs(gate.floor - floor) < Math.abs(best.floor - floor)) best = gate
  }
  return best
}

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

// Choose spread-out stops on certified walks, including the walk back to
// the old entrance. A bridge can have no floor under its apparent centre;
// an arbitrary bounding box corner is seldom a safe spot to arrive.
export function passages(space, walks) {
  const { storeys, spawn, exit } = space.data
  const initial = space.amount
  const floors = storeys.map(() => [])
  for (const path of walks) {
    let last
    for (const { p: point, low } of path) {
      if (low || (last && last.distanceToSquared(point) < 1)) continue
      last = point
      const p = point.toArray()
      if (distance(p, spawn.p) < 6 || distance(p, exit.p) < 4) continue
      const index = storeys.indexOf(layerAt(storeys, p[1]))
      floors[index].push(p)
    }
  }
  const links = []
  const probe = new Vector3()
  function stable(p) {
    for (const amount of [0, 1, 0.5]) {
      space.set(amount)
      if (!space.valid(p, PLAYER.height) || space.supportGroup) return false
    }
    // A steep step hides the painted transfer mark and makes it hard
    // to turn back. Prefer the next flat strip of the same route.
    for (const { x, z } of bearings) {
      probe.fromArray(p)
      probe.x += x * 0.29
      probe.z += z * 0.29
      if (Math.abs(space.support(probe) - p[1]) > 0.075) return false
    }
    return true
  }
  try {
    for (const [floor, points] of floors.entries()) {
      for (const [direction, { x, z }] of bearings.entries()) {
        const rank = (p) => x * p[0] + z * p[2]
        points.sort((a, c) => rank(c) - rank(a))
        const p = points.find((q) => links.every((v) => distance(v.p, q) > 5) && stable(q))
        if (p) links.push({ p, floor, direction })
      }
    }
  } finally {
    space.set(initial)
  }
  return links
}

// Mark the existing surface without replacing any of the architecture.
// The two chevrons are emissive paint, visible from either approach.
export function installPassages(data, links) {
  const vertices = [],
    uv = []
  for (const passage of links) {
    const { p, direction } = passage
    const { name, x, z } = bearings[direction]
    const [u, y, v] = p
    const at = (a, c) => [u + x * a - z * c, y + 0.034, v + z * a + x * c]
    for (const f of [-0.08, 0.14])
      for (const side of [-1, 1]) {
        const a = at(f, 0),
          b = at(f - 0.14, side * 0.24)
        const c = at(f - 0.06, side * 0.24),
          d = at(f + 0.08, 0)
        vertices.push(...a, ...b, ...c, ...a, ...c, ...d)
        uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1)
      }
    data.mechanisms.push({
      p: [u, y + 0.22, v],
      radius: 2.55,
      name: name + ' passage',
      passage,
    })
  }
  data.passages = links
  data.batches.push({
    group: 0,
    mat: 'exit',
    fixture: true,
    position: new Float32Array(vertices),
    uv: new Float32Array(uv),
    color: new Uint8Array(vertices.length).fill(255),
  })
}
