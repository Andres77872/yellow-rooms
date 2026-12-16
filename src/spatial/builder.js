import { RNG } from '../world/core/rng.js'
import { cross, dot, sub, unit, yawTo } from './shape.js'

export const WORLD_VERSION = 2

// Small batches should stay small. Long sweeps should not keep millions of
// boxed coordinates alive alongside the final transfer buffer in the worker.
class Stream {
  constructor(Type = Float32Array) {
    this.Type = Type
    this.pages = []
    this.page = new Type(1024)
    this.index = 0
    this.length = 0
  }
  push(...items) {
    this.length += items.length
    for (let j = 0; j < items.length; j++) {
      if (this.index === this.page.length) {
        this.pages.push(this.page)
        this.index = 0
        this.page = new this.Type(Math.min(65536, this.page.length * 4))
      }
      this.page[this.index++] = items[j]
    }
  }
  finish() {
    const out = new this.Type(this.length)
    let cursor = 0
    for (const page of this.pages) {
      out.set(page, cursor)
      cursor += page.length
    }
    out.set(this.page.subarray(0, this.index), cursor)
    this.pages.length = 0
    this.page = null
    return out
  }
}

// The drawing and physical streams are produced in one pass. Keep moving
// assemblies in rest coordinates. The renderer, rays and contact solver all
// use the same rigid transform during the stroke of a mechanism.
export class Builder {
  constructor(family, seed, level = 0) {
    this.key = JSON.stringify([WORLD_VERSION, family, String(seed), level])
    this.data = {
      version: WORLD_VERSION,
      family,
      seed: String(seed),
      level,
      climate: {
        sky: 0x242530,
        fog: 0x242530,
        density: 0.034,
        ambient: 0xdef1ff,
        bounce: 0xffce9d,
        intensity: 0.52,
      },
      cycle: { period: 70, travel: 4, warning: 7, initial: 0, names: ['OPEN', 'CLOSED'] },
      lights: [],
      props: [],
      landmarks: [],
      storeys: [],
      motions: [],
      effects: [],
      mechanisms: [],
      batches: [],
      bodies: [],
      finishes: [],
      probes: [],
      surface: 'stone',
      drop: -14,
    }
    this.group = 0
    this.batches = new Map()
    this.joints = new Map()
    this.bodies = new Map()
    this.finishes = new Map()
    this.color = 0xffffff
  }
  random(purpose) {
    return RNG.fromString(this.key + '/' + purpose)
  }
  start(p, lookAt) {
    this.data.spawn = { p, yaw: yawTo(p, lookAt) }
  }
  exit(p, lookAt) {
    this.data.exit = { p, yaw: yawTo(p, lookAt) }
  }
  storey(name, y) {
    this.data.storeys.push({ name, y })
  }
  mark(name, p) {
    this.data.landmarks.push({ name, p })
  }
  lamp(p, color, power, radius = 9, options = {}, diffuser = null) {
    const id = this.data.lights.push({ p, color, power, radius, group: this.group, ...options })
    if (diffuser) this.diffuser(id, diffuser)
    return id
  }
  diffuser(id, draw) {
    // One-based IDs keep unpowered decoration at zero. All luminous
    // panels of the same material can still share a single draw call.
    const previous = this.emitter
    this.emitter = id
    try {
      draw()
    } finally {
      this.emitter = previous
    }
  }
  prop(asset, p, yaw = 0, scale = 1, options = {}) {
    this.data.props.push({ asset, p, yaw, scale, group: this.group, ...options })
  }
  effect(type, p, options = {}) {
    this.data.effects.push({ type, p, group: this.group, ...options })
  }
  sign(p, heading, width, name, sub = '', style = 'service') {
    this.effect('sign', p, { heading, width, name, sub, style })
  }
  control(p, name, radius = 2) {
    this.data.mechanisms.push({ p, name, radius })
  }
  motion(spec, draw) {
    const parent = this.group
    const key = spec.joint && parent + '/' + spec.joint
    this.group = (key && this.joints.get(key)) || this.data.motions.push({ ...spec, parent })
    if (key) this.joints.set(key, this.group)
    draw()
    this.group = parent
  }
  tint(color, draw) {
    const previous = this.color
    this.color = color
    draw()
    this.color = previous
  }
  tri(mat, a, b, c, kind = 'solid', uv = null) {
    const ab = sub(b, a),
      ac = sub(c, a),
      normal = cross(ab, ac)
    if (dot(normal, normal) < 1e-16) return
    // Sloping sewer water is a query surface for wading and footsteps.
    // No contacts or sight barriers are inferred from the liquid itself.
    if (mat === 'water' && this.data.surface === 'wet') kind = 'fluid'
    if (kind !== 'detail') {
      const key = kind + '/' + this.group
      let body = this.bodies.get(key)
      if (!body) {
        body = { kind, group: this.group, position: new Stream(), finish: new Stream(Uint16Array) }
        this.bodies.set(key, body)
      }
      body.position.push(...a, ...b, ...c)
      // Preserve the material on the optical side of each contact face.
      // Pure collision hulls (e.g. a cupboard) get a neutral reflectance.
      const surface = mat + '/' + this.color
      if (!this.finishes.has(surface)) {
        this.finishes.set(surface, this.data.finishes.push({ mat, tint: this.color }) - 1)
      }
      body.finish.push(this.finishes.get(surface))
    }
    if (!mat) return
    const key = mat + '/' + this.group + (this.fixture ? '/fixture' : '') + (this.emitter ? '/lit' : '')
    let batch = this.batches.get(key)
    if (!batch) {
      batch = {
        mat,
        group: this.group,
        fixture: !!this.fixture,
        position: new Stream(),
        uv: new Stream(),
        color: new Stream(Uint8Array),
        emitter: this.emitter ? new Stream(Uint16Array) : null,
      }
      this.batches.set(key, batch)
    }
    batch.position.push(...a, ...b, ...c)
    if (this.emitter) batch.emitter.push(this.emitter, this.emitter, this.emitter)
    if (uv) batch.uv.push(...uv[0], ...uv[1], ...uv[2])
    else {
      // Continuous world-space grain on horizontal fans, local on slants.
      if (Math.abs(normal[1]) > 0.92 * Math.hypot(...normal)) {
        batch.uv.push(a[0], a[2], b[0], b[2], c[0], c[2])
      } else {
        const t = unit(ab),
          v = unit(cross(normal, t))
        batch.uv.push(0, 0, dot(ab, t), 0, dot(ac, t), dot(ac, v))
      }
    }
    const r = (this.color >> 16) & 255,
      g = (this.color >> 8) & 255,
      blue = this.color & 255
    batch.color.push(r, g, blue, r, g, blue, r, g, blue)
  }
  quad(mat, a, b, c, d, kind = 'solid', uv = null) {
    if (mat && !uv) {
      const u = unit(sub(b, a)),
        v = unit(sub(d, a))
      uv = [a, b, c, d].map((p) => [dot(sub(p, a), u), dot(sub(p, a), v)])
    }
    this.tri(mat, a, b, c, kind, uv)
    this.tri(mat, a, c, d, kind, uv && [uv[0], uv[2], uv[3]])
  }
  finish() {
    this.data.storeys.sort((a, b) => a.y - b.y)
    if (!this.data.spawn || !this.data.exit) throw Error('Missing entrance or exit')
    for (const body of this.bodies.values()) {
      this.data.bodies.push({ ...body, position: body.position.finish(), finish: body.finish.finish() })
    }
    for (const b of this.batches.values()) {
      this.data.batches.push({
        ...b,
        position: b.position.finish(),
        uv: b.uv.finish(),
        color: b.color.finish(),
        emitter: b.emitter?.finish(),
      })
    }
    return this.data
  }
}

export function transferBuffers(data) {
  return [
    ...data.bodies.flatMap((v) => [v.position.buffer, v.finish.buffer]),
    ...data.batches.flatMap((b) => [
      b.position.buffer,
      b.uv.buffer,
      b.color.buffer,
      ...(b.emitter ? [b.emitter.buffer] : []),
    ]),
  ]
}
