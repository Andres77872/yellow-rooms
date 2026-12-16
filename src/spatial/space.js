import { Box3, BufferAttribute, BufferGeometry, DoubleSide, Line3, Matrix4, Ray, Vector3 } from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { clamp, smooth } from './shape.js'

export const PLAYER = { radius: 0.275, height: 1.78, low: 1.04, step: 0.235 }
export const HUNTER = { radius: 0.3, height: 1.86, low: 1.86, step: 0.235 }

const ray = new Ray(),
  down = new Vector3(0, -1, 0)
const capsule = new Line3(),
  bounds = new Box3()
const onMesh = new Vector3(),
  onBody = new Vector3()
const point = new Vector3(),
  previous = new Vector3(),
  goal = new Vector3()
const contact = new Vector3(),
  movement = new Vector3()
const toe = new Vector3()
const sole = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.707, 0.707],
  [-0.707, 0.707],
  [0.707, -0.707],
  [-0.707, -0.707],
]

// Three rotates +Y from X to -Z. Authored headings are positive towards +Z.
export function pose(matrix, spec, amount) {
  const { pivot = [0, 0, 0], delta = [0, 0, 0], spin = 0, reverse = false, from = 0, to = 1 } = spec
  // A transient stroke closes the carriage doors before a train leaves
  // and opens them again only when it is fully at rest at the next stop.
  const phase = spec.transient ? Math.min(amount, 1 - amount) : amount
  const t = smooth(((reverse ? 1 - phase : phase) - from) / (to - from))
  const [x, y, z] = pivot,
    a = t * spin,
    c = Math.cos(a),
    s = Math.sin(a)
  if (spec.roll) {
    const v = spec.roll * t,
      h = Math.cos(v),
      k = Math.sin(v)
    return matrix.makeRotationZ(v).setPosition(x - x * h + y * k, y - x * k - y * h, 0)
  }
  return matrix
    .makeRotationY(-a)
    .setPosition(x - x * c + z * s + delta[0] * t, delta[1] * t, z - x * s - z * c + delta[2] * t)
}

// The only world-space queries. Broad phase is per assembly, followed by
// BVH traversal in its local coordinates. No snapping of X/Z to nav cells.
export class Space {
  constructor(data) {
    this.data = data
    this.transforms = [null, ...data.motions].map(() => new Matrix4())
    this.inverses = this.transforms.map(() => new Matrix4())
    this.bodies = data.bodies.map(({ kind, group, position, finish }) => {
      const geom = new BufferGeometry()
      geom.setAttribute('position', new BufferAttribute(position, 3))
      geom.computeBoundingBox()
      return {
        kind,
        group,
        bvh: new MeshBVH(geom),
        bounds: geom.boundingBox,
        worldBox: group ? new Box3() : geom.boundingBox,
        finish,
        to: this.inverses[group],
        from: this.transforms[group],
      }
    })
    this.fluids = this.bodies.filter((b) => b.kind === 'fluid')
    this.bodies = this.bodies.filter((b) => b.kind !== 'fluid')
    this.movingBodies = this.bodies.filter(b => b.group)
    this.floors = this.bodies.filter((b) => b.kind === 'floor')
    this.set(data.cycle.initial)
  }
  set(amount) {
    this.amount = amount
    for (let i = 1; i < this.transforms.length; i++) {
      const spec = this.data.motions[i - 1]
      pose(this.transforms[i], spec, amount)
      if (spec.parent) this.transforms[i].premultiply(this.transforms[spec.parent])
      this.inverses[i].copy(this.transforms[i]).invert()
    }
    for (const body of this.movingBodies) body.worldBox.copy(body.bounds).applyMatrix4(body.from)
  }
  support(p, step = PLAYER.step, depth = 1) {
    let y = -Infinity
    this.supportGroup = -1
    this.supportFinish = undefined
    for (const body of this.floors) {
      ray.origin.copy(p).applyMatrix4(body.to)
      const { x, z } = ray.origin,
        { min, max } = body.bounds
      if (x < min.x || x > max.x || z < min.z || z > max.z ||
          ray.origin.y + step < min.y || ray.origin.y - depth > max.y) continue
      ray.origin.y += step
      ray.direction.copy(down)
      const hit = body.bvh.raycastFirst(ray, DoubleSide, 0, step + depth)
      if (hit && p.y + step - hit.distance > y) {
        y = p.y + step - hit.distance
        this.supportGroup = body.group
        this.supportFinish = body.finish?.[Math.floor(hit.face.a / 3)]
      }
    }
    return y
  }
  // A curved deck meeting a polygonal landing may leave a sliver narrower
  // than the sole. Retain the nearest support until the actual foot leaves
  // the edge. Never bridge a real gap or snap to a different storey.
  footing(p, agent = PLAYER, depth = 0.34) {
    const y = this.support(p, agent.step, depth)
    if (Number.isFinite(y) || !this.data.fall) return y
    let best = -Infinity,
      group = -1,
      finish,
      delta = Infinity
    for (const [x, z] of sole) {
      toe.set(p.x + x * agent.radius * 0.55, p.y, p.z + z * agent.radius * 0.55)
      const candidate = this.support(toe, agent.step, depth)
      const d = Math.abs(candidate - p.y)
      if (d < delta) {
        delta = d
        best = candidate
        group = this.supportGroup
        finish = this.supportFinish
      }
    }
    this.supportGroup = group
    this.supportFinish = finish
    return best
  }
  groundMaterial(feet) {
    this.footing(feet)
    return this.data.finishes?.[this.supportFinish]?.mat
  }
  // Distance to a physical obstruction, including glass and railings. The
  // survey stops there even if the player can see through to the far side.
  reach(origin, direction, range) {
    for (const body of this.bodies) {
      ray.origin.copy(origin).applyMatrix4(body.to)
      ray.direction.copy(direction).transformDirection(body.to)
      if (!ray.intersectsBox(body.bounds)) continue
      const hit = body.bvh.raycastFirst(ray, DoubleSide, 0.006, range)
      if (hit) range = hit.distance
    }
    return range
  }
  // Probe the same geometry as the player. The BVH permutes triangle
  // indices, so face.a identifies the original unindexed vertex stream.
  beamHit(origin, direction, range, hit) {
    let found = false
    for (const body of this.bodies) {
      if (body.kind === 'glass' || body.kind === 'rail' || body.kind === 'water') continue
      ray.origin.copy(origin).applyMatrix4(body.to)
      ray.direction.copy(direction).transformDirection(body.to)
      if (!ray.intersectsBox(body.bounds)) continue
      const sample = body.bvh.raycastFirst(ray, DoubleSide, 0.04, range)
      if (!sample) continue
      found = true
      range = sample.distance
      hit.normal.copy(sample.face.normal).transformDirection(body.from)
      if (hit.normal.dot(direction) > 0) hit.normal.negate()
      hit.position.copy(sample.point).applyMatrix4(body.from)
      hit.finish = body.finish?.[Math.floor(sample.face.a / 3)]
      hit.distance = range
    }
    return found
  }
  visible(a, b, contact = false) {
    for (const body of this.bodies) {
      if (body.kind === 'water' || (!contact && (body.kind === 'rail' || body.kind === 'glass'))) continue
      ray.origin.copy(a).applyMatrix4(body.to)
      ray.direction.copy(b).applyMatrix4(body.to).sub(ray.origin)
      const distance = ray.direction.length()
      ray.direction.normalize()
      if (ray.intersectsBox(body.bounds) && body.bvh.raycastFirst(ray, DoubleSide, 0.016, distance - 0.016))
        return false
    }
    return true
  }
  depth(p) {
    const tide = this.data.tide
    if (tide) {
      const rise = smooth(this.amount) * tide.rise
      if (tide.ponds)
        for (const basin of tide.ponds) {
          // Pick by physical height as well as footprint. An aqueduct and a
          // different bath can occupy the same horizontal position.
          const level = basin.low + rise - p.y
          if (level > 0 && level < 2.33 && (p.x - basin.x) ** 2 + (p.z - basin.z) ** 2 < basin.radius ** 2)
            return level
        }
      return Math.max(0, tide.low + rise - p.y)
    }
    for (const fluid of this.fluids) {
      ray.origin.copy(p).applyMatrix4(fluid.to)
      const { x, z } = ray.origin,
        { min, max } = fluid.bounds
      if (x < min.x || x > max.x || z < min.z || z > max.z) continue
      ray.origin.y += 1.1
      ray.direction.copy(down)
      const hit = fluid.bvh.raycastFirst(ray, DoubleSide, 0, 1.1)
      if (hit) return 1.1 - hit.distance
    }
    return 0
  }
  // A capsule tests shoulder and crown clearance as well as the centre.
  // A low step can meet the toes only when there is support to step onto.
  blocked(p, height, agent = PLAYER, out = null, onlyMoving = false, carriedBy = -1) {
    if (this.data.tide && this.depth(p) > this.data.tide.wade) {
      out?.set(0, 1, 0)
      return true
    }
    const r = agent.radius
    let deepest = 0
    for (const body of onlyMoving ? this.movingBodies : this.bodies) {
      // On tall maps dozens of independent shutters can be many storeys
      // from the capsule. Reject those before transforming contact points.
      const { min, max } = body.worldBox
      if (p.y > max.y || p.y + height < min.y ||
          p.x + r < min.x || p.x - r > max.x || p.z + r < min.z || p.z - r > max.z) continue
      // A carriage and the occupant on its floor undergo the same rigid
      // translation/yaw. Re-testing their unchanged local contact after an
      // inverse round trip can wedge the carriage at a tangency. Doors on
      // child transforms and objects on the platform still get tested.
      if (body.group === carriedBy) continue
      capsule.start.copy(p).applyMatrix4(body.to)
      const feet = capsule.start.y
      capsule.end.copy(capsule.start)
      capsule.start.y += r
      capsule.end.y += height - r
      bounds.min.copy(capsule.start).addScalar(-r)
      bounds.max.copy(capsule.end).addScalar(r)
      if (!bounds.intersectsBox(body.bounds)) continue
      const floor = body.kind === 'floor'
      const hit = body.bvh.shapecast({
        intersectsBounds: (box) => box.intersectsBox(bounds) && (!floor || box.max.y > feet + agent.step),
        intersectsTriangle: (triangle) => {
          if (floor && Math.max(triangle.a.y, triangle.b.y, triangle.c.y) <= feet + agent.step) return false
          const d = triangle.closestPointToSegment(capsule, onMesh, onBody)
          if (d >= r - 0.00005 || onMesh.y <= feet + 0.002) return false
          // Stair risers are only passable if their top lies within one step.
          if (floor && onMesh.y <= feet + agent.step + 0.002) return false
          if (
            body.kind === 'riser' &&
            Math.max(triangle.a.y, triangle.b.y, triangle.c.y) <= feet + agent.step + 0.002
          )
            return false
          if (!out) return true
          if (r - d > deepest) {
            deepest = r - d
            out.subVectors(onBody, onMesh)
            if (d < 1e-6) triangle.getNormal(out)
            out.transformDirection(body.from)
          }
          return false
        },
      })
      if (hit) return true
    }
    if (out && deepest > 0) out.multiplyScalar(deepest)
    return deepest > 0
  }
  // Move a grounded body in short sweeps. Contact projects the remaining
  // displacement onto the wall tangent. Do not slide by changing posture.
  move(p, dx, dz, height, agent = PLAYER, allowDrop = false) {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (agent.radius * 0.32)))
    for (let i = 0; i < n; i++) {
      previous.copy(p)
      movement.set(dx / n, 0, dz / n)
      for (let pass = 0; pass < 3; pass++) {
        goal.copy(previous).add(movement)
        const y = this.footing(goal, agent)
        if (!Number.isFinite(y) && !allowDrop) {
          // On an inside corner of two landings the diagonal can miss
          // both by millimetres. Slide along an actually supported axis.
          // Never create support across the gap or exceed this substep.
          const major = Math.abs(movement.x) > Math.abs(movement.z)
          for (let j = 0; j < 2; j++) {
            const xOnly = j === 0 ? major : !major
            const length = xOnly ? movement.x : movement.z
            if (!length) continue
            goal.copy(previous)
            if (xOnly) goal.x += length
            else goal.z += length
            const level = this.footing(goal, agent)
            if (!Number.isFinite(level)) continue
            goal.y = level
            if (this.blocked(goal, height, agent)) continue
            p.copy(goal)
            break
          }
          break
        }
        if (Number.isFinite(y)) goal.y = y
        if (!this.blocked(goal, height, agent, contact)) {
          p.copy(goal)
          break
        }
        const depth = contact.length()
        contact.y = 0
        const horizontal = contact.length()
        if (horizontal < depth * 0.001 || horizontal === 0) break
        contact.divideScalar(horizontal)
        const delta = movement.dot(contact)
        // A round rail end has a different normal at the new position.
        // Projecting onto its tangent alone can leave the body just inside
        // the end cap. Remove residual penetration and sweep again, never
        // exceeding the requested step or moving a stationary player.
        const limit = movement.length()
        const separation = (depth * depth) / horizontal
        if (limit < 1e-8 || (delta > 0 && separation >= limit)) break
        movement.addScaledVector(contact, Math.max(-delta, separation + 0.000015))
        if (movement.lengthSq() > limit * limit) movement.setLength(limit)
      }
    }
    return p
  }
  // Change support and contact simultaneously. A carried occupant travels
  // with its support. A closing door or flood must yield to a trapped body.
  advance(amount, occupants) {
    if (this.amount === amount) return true
    const last = this.amount
    const updates = occupants.map(({ pos }) => {
      this.support(pos, 0.05, 0.08)
      const group = this.supportGroup
      const m = this.transforms[Math.max(0, group)].elements
      return {
        group,
        rotation: Math.atan2(m[2], m[0]),
        local: group > 0 ? pos.clone().applyMatrix4(this.inverses[group]) : pos,
      }
    })
    this.set(clamp(amount))
    for (let i = 0; i < updates.length; i++) {
      const { group, local } = updates[i],
        { height, agent } = occupants[i]
      const target = group > 0 ? local.applyMatrix4(this.transforms[group]) : local
      const unchanged = group > 0 && !this.data.motions[group - 1].roll ? group : -1
      if (this.blocked(target, height, agent, null, group <= 0, unchanged)) {
        this.set(last)
        return false
      }
    }
    for (let i = 0; i < updates.length; i++) {
      const { group, rotation, local } = updates[i]
      occupants[i].pos.copy(local)
      if (group > 0 && Number.isFinite(occupants[i].yaw) && this.data.motions[group - 1].carry) {
        const m = this.transforms[group].elements
        occupants[i].yaw += rotation - Math.atan2(m[2], m[0])
      }
    }
    return true
  }
  valid(array, height = PLAYER.height, agent = PLAYER) {
    point.fromArray(array)
    return Math.abs(this.footing(point, agent) - point.y) < 0.05 && !this.blocked(point, height, agent)
  }
  dispose() {
    for (const body of [...this.bodies, ...this.fluids]) body.bvh.geometry.dispose()
    this.bodies.length = this.fluids.length = this.floors.length = 0
    this.movingBodies.length = 0
  }
}
