import { RNG } from '../core/rng.js'
import { cross, dist, dot, sub, unit, yawTo } from './shape.js'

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
    this.sizeStep = 0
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
    this.parts = new Map()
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
  // Surface relief only. Keep the supporting surface in the main batch;
  // the room, its silhouette and all shadow casters survive at a distance.
  relief(metres, draw) {
    const previous = this.detailRange
    this.detailRange = metres
    try {
      draw()
    } finally {
      this.detailRange = previous
    }
  }
  // Repeated fittings share one primitive and finish. Send only the
  // local-to-assembly transforms, never a copy of every triangle per bolt.
  part(mat, form, matrix, cast = true) {
    const range = this.group ? 0 : this.detailRange ?? 0
    if (this.detailRange) cast = false
    let key = [this.group, mat, form, cast].join('/')
    // Partition on the worker. A camera turn never repacks or reuploads
    // the spines of every book in a twenty-storey library.
    if (range)
      key += '/' + [range, Math.floor(matrix[12] / 14), Math.floor(matrix[13] / 6), Math.floor(matrix[14] / 14)].join('/')
    if (!this.parts.has(key))
      this.parts.set(key, { mat, form, group: this.group, cast, range, matrices: new Stream() })
    const batch = this.parts.get(key)
    // Only allocate instance tints for mixed finishes. A palette of book
    // spines or painted tiles can then share a single draw and depth pass.
    if (this.color !== 0xffffff && !batch.color) {
      batch.color = new Stream(Uint8Array)
      for (let j = 0; j < batch.matrices.length; j += 16) batch.color.push(255, 255, 255)
    }
    batch.color?.push((this.color >> 16) & 255, (this.color >> 8) & 255, this.color & 255)
    batch.matrices.push(...matrix)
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
  batch(mat, smooth = false) {
    const key =
      mat +
      '/' +
      this.group +
      (this.fixture ? '/fixture' : '') +
      (this.emitter ? '/lit' : '') +
      (smooth ? '/smooth' : '')
    let batch = this.batches.get(key)
    if (!batch) {
      batch = {
        mat,
        group: this.group,
        fixture: !!this.fixture,
        position: new Stream(),
        uv: new Stream(),
        color: new Stream(Uint8Array),
        index: smooth ? new Stream(Uint32Array) : null,
        normal: smooth ? new Stream(Int8Array) : null,
        emitter: this.emitter ? new Stream(Uint16Array) : null,
      }
      this.batches.set(key, batch)
    }
    return batch
  }
  // Decorative tubes share one vertex per ring sample, including the UV
  // seam. The winding and metre-space UVs are the same as an expanded skin.
  sweep(mat, rings, path) {
    const batch = this.batch(mat, true)
    const stride = rings[0].length
    const r = (this.color >> 16) & 255,
      g = (this.color >> 8) & 255,
      blue = this.color & 255
    let u = 0
    for (let i = 0; i < rings.length; i++) {
      const row = rings[i]
      if (i) {
        const prev = rings[i - 1]
        u += (dist(prev[0], row[0]) + dist(prev.at(-1), row.at(-1))) * 0.5
      }
      let v = 0
      for (let j = 0; j < stride; j++) {
        const p = row[j]
        if (j) v += dist(row[j - 1], p)
        const n = unit(sub(p, path[i]))
        const k = batch.position.length / 3
        batch.position.push(...p)
        batch.normal.push(Math.round(n[0] * 127), Math.round(n[1] * 127), Math.round(n[2] * 127))
        batch.uv.push(u, v)
        batch.color.push(r, g, blue)
        if (this.emitter) batch.emitter.push(this.emitter)
        if (i && j) batch.index.push(k - stride - 1, k - 1, k, k - stride - 1, k, k - stride)
      }
    }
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
    const batch = this.batch(mat)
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
    if (this.parts.size)
      this.data.parts = Array.from(this.parts.values(), (p) => ({
        ...p, matrices: p.matrices.finish(), color: p.color?.finish(),
      }))
    for (const body of this.bodies.values()) {
      this.data.bodies.push({ ...body, position: body.position.finish(), finish: body.finish.finish() })
    }
    for (const b of this.batches.values()) {
      this.data.batches.push({
        ...b,
        position: b.position.finish(),
        uv: b.uv.finish(),
        color: b.color.finish(),
        index: b.index?.finish(),
        normal: b.normal?.finish(),
        emitter: b.emitter?.finish(),
      })
    }
    return this.data
  }
}

export function transferBuffers(data) {
  return [
    ...(data.parts ?? []).flatMap((p) => p.color ? [p.matrices.buffer, p.color.buffer] : [p.matrices.buffer]),
    ...data.bodies.flatMap((v) => [v.position.buffer, v.finish.buffer]),
    ...data.batches.flatMap((b) => [
      b.position.buffer,
      b.uv.buffer,
      b.color.buffer,
      ...(b.index ? [b.index.buffer] : []),
      ...(b.normal ? [b.normal.buffer] : []),
      ...(b.emitter ? [b.emitter.buffer] : []),
    ]),
  ]
}
