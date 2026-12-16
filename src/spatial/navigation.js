import { Vector3 } from 'three'
import { PLAYER } from './space.js'

// Multi-storey samples projected from the walkable triangles. The grid here
// is a search index only. A path must fit the actual 3D body on the surface.
const key = (x, z) => x * 65536 + z
const sample = new Vector3()
const offsets = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
]

function push(queue, entry) {
  let i = queue.length
  while (i > 0) {
    const parent = (i - 1) >> 1
    if (queue[parent].priority <= entry.priority) break
    queue[i] = queue[parent]
    i = parent
  }
  queue[i] = entry
}
function pop(queue) {
  const result = queue[0],
    tail = queue.pop()
  if (queue.length) {
    let i = 0
    for (;;) {
      let child = i * 2 + 1
      if (child >= queue.length) break
      if (child + 1 < queue.length && queue[child + 1].priority < queue[child].priority) child++
      if (queue[child].priority >= tail.priority) break
      queue[i] = queue[child]
      i = child
    }
    queue[i] = tail
  }
  return result
}

export class Navigation {
  constructor(space, agent = PLAYER, spacing = space.data.spacing ?? 0.355) {
    this.space = space
    this.agent = agent
    // Leave steering room at outside turns. Graph clearance is slightly
    // conservative. The final sweep always uses the actual actor dimensions.
    this.margin = { ...agent, radius: agent.radius + 0.032 }
    this.spacing = spacing
    // For the long diagonal links across outdoor ground the midpoint may
    // miss the end of a chain-link fence. Check the route with a small
    // allowance for inertia in addition to the exact controller replay.
    this.steering = spacing > 0.58 ? { ...agent, radius: agent.radius + 0.018 } : null
    // A long expedition can have hundreds of thousands of samples below
    // the entry as well as above it. Favour progress towards the target
    // storey. All returned paths must still pass the full controller sweep.
    this.tall = space.data.dimensions?.levels >= 8
    this.nodes = []
    this.columns = new Map()
    this.build()
  }
  build() {
    this.nodes.length = 0
    this.columns.clear()
    this.amount = this.space.amount
    const a = new Vector3(),
      b = new Vector3(),
      c = new Vector3()
    for (const floor of this.space.floors) {
      const pos = floor.bvh.geometry.attributes.position.array
      for (let i = 0; i < pos.length; i += 9) {
        a.fromArray(pos, i).applyMatrix4(floor.from)
        b.fromArray(pos, i + 3).applyMatrix4(floor.from)
        c.fromArray(pos, i + 6).applyMatrix4(floor.from)
        this.raster(a, b, c)
      }
    }
  }
  raster(a, b, c) {
    const grid = this.spacing
    const ux = b.x - a.x,
      uz = b.z - a.z,
      vx = c.x - a.x,
      vz = c.z - a.z
    const det = ux * vz - uz * vx
    if (Math.abs(det) < 1e-8) return
    const x0 = Math.ceil(Math.min(a.x, b.x, c.x) / grid),
      x1 = Math.floor(Math.max(a.x, b.x, c.x) / grid)
    const z0 = Math.ceil(Math.min(a.z, b.z, c.z) / grid),
      z1 = Math.floor(Math.max(a.z, b.z, c.z) / grid)
    for (let x = x0; x <= x1; x++)
      for (let z = z0; z <= z1; z++) {
        const dx = x * grid - a.x,
          dz = z * grid - a.z
        const u = (dx * vz - dz * vx) / det,
          v = (ux * dz - uz * dx) / det
        if (u < -1e-6 || v < -1e-6 || u + v > 1.000001) continue
        const y = a.y + u * (b.y - a.y) + v * (c.y - a.y)
        const idx = key(x, z)
        let col = this.columns.get(idx)
        if (!col) this.columns.set(idx, (col = []))
        const exposed = col.find((node) => Math.abs(node.p.y - y) < 0.04)
        if (exposed) {
          // The support ray meets the upper skin at lapped boarding plates.
          exposed.p.y = Math.max(exposed.p.y, y)
          continue
        }
        const node = { x, z, p: new Vector3(x * grid, y, z * grid), size: -1, edges: null, cost: Infinity, closed: false }
        this.nodes.push(node)
        col.push(node)
      }
  }
  clearance(p) {
    const a = this.agent,
      s = this.space
    if (!s.blocked(p, a.height, this.margin)) return 2
    return a.low < a.height && !s.blocked(p, a.low, this.margin) ? 1 : 0
  }
  size(node) {
    if (node.size === -1) node.size = this.clearance(node.p)
    return node.size
  }
  near(p, min = 1, max = 1.6, linked = false) {
    const grid = this.spacing,
      r = Math.ceil(max / grid)
    const ix = Math.round(p.x / grid),
      iz = Math.round(p.z / grid)
    let selected,
      best = max ** 2
    for (let x = ix - r; x <= ix + r; x++)
      for (let z = iz - r; z <= iz + r; z++) {
        const column = this.columns.get(key(x, z))
        if (!column) continue
        for (const node of column) {
          const d = node.p.distanceToSquared(p)
          if (d < best && Math.abs(node.p.y - p.y) < 0.65 && this.size(node) >= min) {
            if (linked && !this.neighbors(node).some((e) => e.size >= min)) continue
            selected = node
            best = d
          }
        }
      }
    // A stopped train can align a seat and a door with a single isolated
    // sample. Prefer an adjacent connected node. The approach to that node
    // still has to pass the same physical sweep as every other link.
    if (!linked && selected && !this.neighbors(selected).some((e) => e.size >= min))
      return this.near(p, min, max, true)
    return selected
  }
  edge(a, b) {
    const rise = Math.abs(a.p.y - b.p.y)
    if (rise > this.spacing * 1.35) return 0
    const size = Math.min(this.size(a), this.size(b))
    if (!size) return 0
    sample.lerpVectors(a.p, b.p, 0.5)
    const h = this.agent.step + 0.001
    const y = this.space.support(sample, h, h)
    if (!Number.isFinite(y) || Math.abs(y - a.p.y) > h || Math.abs(y - b.p.y) > h) return 0
    sample.y = y
    return Math.min(size, this.clearance(sample))
  }
  neighbors(n) {
    if (n.edges) return n.edges
    const edges = []
    for (const [x, z] of offsets) {
      const column = this.columns.get(key(n.x + x, n.z + z))
      if (!column) continue
      for (const next of column) {
        if (next.edges) {
          const edge = next.edges.find((e) => e.to === n)
          if (edge) edges.push({ ...edge, to: next })
          continue
        }
        const size = this.edge(n, next)
        if (size) edges.push({ to: next, size, length: n.p.distanceTo(next.p) })
      }
    }
    n.edges = edges
    return edges
  }
  // Low slides propel the traveller along their sampled centreline. A
  // geometric sweep alone would wrongly route a player up a return chute.
  againstSlide(from, to) {
    for (const slide of this.space.data.slides) {
      const dz = slide.at(-1)[2] - slide[0][2]
      if (dz * (to.z - from.z) >= 0) continue
      const index = Math.round(((from.z - slide[0][2]) / dz) * (slide.length - 1))
      if (index < 1 || index >= slide.length - 1) continue
      const [x, y] = slide[index]
      if (Math.abs(x - from.x) < 1.16 && Math.abs(y - from.y) < 0.46) return true
    }
    return false
  }
  search(source, dest, min, avoid) {
    const queue = [],
      visited = [source]
    source.cost = 0
    source.parent = null
    source.clear = this.size(source)
    push(queue, { n: source, cost: 0, priority: 0 })
    let found = false
    while (queue.length) {
      const { n, cost } = pop(queue)
      if (n === dest) {
        found = true
        break
      }
      if (cost > n.cost || n.closed) continue
      n.closed = this.tall
      for (const { to, size, length } of this.neighbors(n)) {
        if (size < min || to.closed) continue
        if (size === 1 && this.space.data.slides && this.againstSlide(n.p, to.p)) continue
        const g = cost + length * (size === 1 ? 1.21 : 1) * (avoid?.has(to) ? 6 : 1)
        if (to.cost <= g) continue
        if (to.cost === Infinity) visited.push(to)
        to.cost = g
        to.parent = n
        to.clear = size
        const direct = to.p.distanceTo(dest.p)
        const estimate = this.tall ? 2.6 * direct + 37 * Math.abs(to.p.y - dest.p.y) : direct
        push(queue, { n: to, cost: g, priority: g + estimate })
      }
    }
    const route = []
    if (found) for (let n = dest; n; n = n.parent) route.push(n)
    for (const n of visited) {
      n.cost = Infinity
      n.closed = false
    }
    return route.reverse()
  }
  // Midpoint sampling prunes the open set cheaply. A narrow rib, step or
  // post can still slip between samples. Certify the chosen route with the
  // same sweeps used by the controller, and repair only the offending link.
  path(a, b, standing = false, avoid = null) {
    if (this.amount !== this.space.amount) this.build()
    const min = standing ? 2 : 1
    const source = this.near(a, min),
      dest = this.near(b, min)
    if (!source || !dest) return []
    for (let attempt = 0; attempt < 48; attempt++) {
      const route = this.search(source, dest, min, avoid)
      const p = a.clone()
      let valid = true
      for (const [i, n] of route.entries()) {
        const q = n.p
        const height = n.clear === 1 ? this.agent.low : this.agent.height
        if (this.steering && i) {
          sample.copy(p)
          this.space.move(sample, q.x - p.x, q.z - p.z, height, this.steering)
        }
        this.space.move(p, q.x - p.x, q.z - p.z, height, this.agent)
        if (
          p.distanceToSquared(q) < 0.000004 &&
          (!this.steering || !i || sample.distanceToSquared(q) < 0.000004)
        )
          continue
        if (!i) return []
        const prev = route[i - 1],
          edge = prev.edges.find((e) => e.to === n)
        edge.size = n.clear === 2 && this.agent.low < this.agent.height ? 1 : 0
        // Test the remaining links from their own endpoints. Removing all
        // bad stair links in this pass avoids rediscovering one bad landing
        // at a time. Only an uninterrupted final sweep may be returned.
        valid = false
        p.copy(q)
      }
      // An analogue controller rounds corners and can start to stand just
      // inside the curved lip. Mark the outgoing link as low as well.
      if (valid) return route.map((n, i) => ({ p: n.p, low: n.clear === 1 || route[i - 1]?.clear === 1 }))
    }
    return []
  }
}
