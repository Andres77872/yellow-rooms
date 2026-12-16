import {
  Color,
  DoubleSide,
  HalfFloatType,
  Matrix4,
  NearestFilter,
  PerspectiveCamera,
  RedFormat,
  ShaderMaterial,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from 'three'

import { LIGHT_STRIDE, LightTextures } from './lighting/bindings.js'
import { reflectance } from './lighting/reflectance.js'
import { visibleFrom } from './lighting/visibility.js'
import { modulation } from './lighting/rig.js'

const vectors = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
]
const aim = new Vector3()

export function sensorPower(relay, eye, time) {
  const [x, y, z] = relay.p
  if (relay.until > time + 5.3) relay.until = 0 // leaving preview or restoring a game
  if ((eye.x - x) ** 2 + (eye.z - z) ** 2 < 5.6 ** 2 && Math.abs(eye.y - y + 1) < 2.14)
    relay.until = time + 5.3
  return 0.14 + 0.86 * Math.max(0, Math.min(1, ((relay.until ?? 0) - time) * 0.62))
}
export function aimSpot(focus, index, time, amount) {
  const x = 3.71 * Math.sin(0.32 * time) + 0.74 * Math.sin(0.86 * time)
  const z = -2.71 + 1.68 * Math.cos(0.28 * time) + 3.86 * amount
  return focus.set((x - 2.6) / 11.29, (z + 4.84) / 11.29, index, 0.142)
}
const face = new PerspectiveCamera(90, 1, 0.043, 30)
const torch = new PerspectiveCamera(61, 1, 0.06, 32)
const distanceMaterial = (hdr) =>
  new ShaderMaterial({
    defines: hdr ? {} : { PACK_BYTE_DEPTH: 1 },
    side: DoubleSide,
    vertexShader: `
    #include <skinning_pars_vertex>
    varying vec3 vertex;
    void main(){
      vec3 transformed=position;
      #include <skinbase_vertex>
      #include <skinning_vertex>
      #ifdef USE_INSTANCING
        transformed=(instanceMatrix*vec4(transformed,1.)).xyz;
      #endif
      vertex=(modelMatrix*vec4(transformed,1.)).xyz;
      gl_Position=projectionMatrix*viewMatrix*vec4(vertex,1.);
    }`,
    fragmentShader: `
    varying vec3 vertex;
    void main(){
      float r=clamp(length(vertex-cameraPosition)/64.,0.,1.);
      #ifdef PACK_BYTE_DEPTH
        // Use the second channel for fractions of a byte on normalized
        // targets, avoiding 25 cm steps on the compatibility renderer.
        gl_FragColor=vec4(floor(r*255.)/255.,fract(r*255.),0.,1.);
      #else
        gl_FragColor=vec4(r);
      #endif
    }`,
  })

function target(w, h, hdr) {
  // Colour is radial distance/64. Linear comparison takes place in the
  // world shader, not between unrelated faces of the same cube.
  return new WebGLRenderTarget(w, h, {
    minFilter: NearestFilter,
    magFilter: NearestFilter,
    ...(hdr ? { type: HalfFloatType, format: RedFormat } : {}),
  })
}

// Live cube shadows only refine the static visibility for important
// sources. Their count is independent from the spatial lighting lists.
const tiers = {
  off: [0, 64],
  low: [5, 128],
  medium: [10, 192],
  high: [16, 320],
  ultra: [24, 448],
  cinematic: [36, 512],
}
const beamSize = { off: 1, low: 512, medium: 768, high: 1280, ultra: 2048, cinematic: 2560 }
const orientation = new Vector3(),
  viewDirection = new Vector3()
const hand = new Vector3(),
  beamDirection = new Vector3(),
  targetPoint = new Vector3()

// Move the beam into the player's hand. A view-centred light cannot
// reveal the shadows behind a rail or a chair. Withdraw the hand before
// it could pass through a nearby door, floor or curved section of pipe.
export function placeTorch(light, eye, space) {
  const offset = hand.set(0.192, -0.164, -0.095).applyQuaternion(eye.quaternion)
  const length = offset.length()
  offset.divideScalar(length)
  const reach = space.reach(eye.position, offset, length + 0.053)
  light.position.copy(eye.position).addScaledVector(offset, Math.max(0, reach - 0.053))
  eye.getWorldDirection(beamDirection)
  targetPoint.copy(eye.position).addScaledVector(beamDirection, 4.95)
  light.up.set(0, 1, 0).applyQuaternion(eye.quaternion)
  light.lookAt(targetPoint)
  light.updateMatrixWorld()
  light.getWorldDirection(beamDirection)
}
export function liveBudget(name, limit = 16384) {
  const [count, request] = tiers[name] ?? tiers.high
  const cols = Math.max(1, Math.ceil(Math.sqrt(count / 6)))
  const pairs = { high: 1, ultra: 2, cinematic: 4 }[name] ?? 0
  const rows = Math.max(1, Math.ceil((count + 2 * pairs) / cols))
  const side = Math.min(request, Math.floor(limit / Math.max(6 * cols, rows)))
  return { count, cols, rows, side, pairs }
}

export class LampCache {
  constructor(data, hdr, maxTextureSize) {
    this.limit = maxTextureSize
    this.textures = new LightTextures(data.lights.length)
    this.finishes = data.finishes.map(reflectance)
    this.bounce = { position: new Vector3(), normal: new Vector3() }
    this.atlas = target(1, 1, hdr)
    this.beam = target(1, 1, hdr)
    this.depth = distanceMaterial(hdr)
    this.slots = []
    this.pairs = []
    this.lights = data.lights.map((l, index) => ({
      ...l,
      index,
      pos: new Vector3(),
      rgb: new Color(l.color),
      slot: -1,
      axis: new Vector3(),
      beamDir: new Vector3(),
    }))
    this.ranked = this.lights.slice()
    this.refresh = 0
    this.uniforms = {
      ...this.textures.uniforms,
      shadowAtlas: { value: this.atlas.texture },
      torchMap: { value: this.beam.texture },
      liveLayout: { value: new Vector4() },
      shadowQuality: { value: 0 },
      torchClip: { value: new Matrix4() },
      torchPower: { value: 0 },
      torchQuality: { value: 0 },
      torchOrigin: { value: new Vector3() },
      torchTexel: { value: 1 },
      indirectPoint: { value: new Vector4() },
      indirectColor: { value: new Vector3() },
      indirectNormal: { value: new Vector3() },
      actorOccluder: { value: new Float32Array(3 * 4) },
      actorCapsules: { value: new Float32Array(3 * 3 * 8) },
      actorCount: { value: 0 },
      focus: { value: new Vector4(0, 0, -1, 0) },
    }
  }
  bind(field) {
    this.stats = this.textures.bind(field)
    this.ready = true
  }
  quality(lamps, torchQuality, cinematic = false) {
    const name = cinematic && lamps === 'ultra' ? 'cinematic' : lamps
    const { count, cols, rows, side, pairs } = liveBudget(name, this.limit)
    const u = this.uniforms
    if (side !== this.size || count !== this.slots.length) {
      this.size = side
      this.cols = cols
      this.atlas.setSize(side * 6 * cols, side * rows)
      this.slots = new Array(count).fill(null)
      this.pairs = new Array(pairs).fill(null)
      for (const l of this.lights) {
        l.slot = -1
        l.pair = -1
        l.blend = 1
      }
      u.liveLayout.value.set(side, cols, 1 / this.atlas.width, 1 / this.atlas.height)
    }
    u.shadowQuality.value = Object.keys(tiers).indexOf(name)
    const flashlight = cinematic && torchQuality === 'ultra' ? 'cinematic' : torchQuality
    const width = Math.min(this.limit, beamSize[flashlight] ?? 1024)
    u.torchTexel.value = 1 / width
    u.torchQuality.value = Object.keys(tiers).indexOf(flashlight)
    this.beam.setSize(width, width)
  }
  select(camera, space, time, steady, reduced) {
    const u = this.uniforms,
      q = space.amount,
      eye = camera.position
    const atlas = this.textures.atlas
    u.focus.value.set(0, 0, -1, 0)
    camera.getWorldDirection(viewDirection)
    let active = 0
    this.hum = 0
    for (const l of this.lights) {
      const transform = space.transforms[l.group]
      l.pos.fromArray(l.p).applyMatrix4(transform)
      if (l.axis) {
        orientation.set(Math.cos(l.heading || 0), 0, Math.sin(l.heading || 0)).transformDirection(transform)
        l.axis.copy(orientation).multiplyScalar(0.5 * (l.span ?? 0))
      }
      if (l.direction) l.beamDir.fromArray(l.direction).transformDirection(transform)
      const flicker = l.flicker
        ? 1 - l.flicker * (steady ? 0.38 : 1) * (0.5 + 0.5 * Math.sin(time * (steady ? 1.7 : 6.9) + l.index))
        : 1
      const switchLevel = l.circuit === 1 ? 1 - q : l.circuit === 2 ? q : 1
      const sensor = l.sensor ? sensorPower(l, eye, time) : 1
      l.factor = flicker * switchLevel * sensor * modulation(l, time, q, reduced, steady)
      if (l.follow) {
        const f = aimSpot(u.focus.value, l.index, reduced ? 0 : time, q)
        l.beamDir.set(f.x, -1, f.y).normalize()
      }
      l.energy = l.factor * l.power
      if (l.energy <= 0.001) {
        l.score = 0
        continue
      }
      active++
      const dx = eye.x - l.pos.x,
        dy = eye.y - l.pos.y,
        dz = eye.z - l.pos.z
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz)
      const facing =
        -(dx * viewDirection.x + dy * viewDirection.y + dz * viewDirection.z) / Math.max(0.1, distance)
      const seen =
        !atlas || distance > l.radius || visibleFrom(atlas, l.index, q < 0.5 ? 0 : 1, dx, dy, dz, l.radius)
      if (seen && distance < 5.8 && (l.cue === 'ballast' || l.sensor || l.cue === 'tunnel'))
        this.hum = Math.max(this.hum, Math.min(1, l.factor) * (1 - distance / 5.8) ** 2)
      const side = facing < -0.1 && distance > l.radius ? 0.22 : 1
      // Hysteresis prevents cache churn at adjacent doorways. Lamps
      // behind opaque walls keep their baked shadows for the next room.
      l.score =
        (side *
          (seen ? 1 : 0.24) *
          (l.slot >= 0 ? 1.29 : 1) *
          (l.group ? 1.44 : 1) *
          (Math.sqrt(l.energy) * (1 + Math.min(l.priority ?? 0, 8)))) /
        (1 + distance * distance)
    }
    this.activeCount = active
    this.ranked.sort((a, b) => b.score - a.score || a.index - b.index)
    let count = 0
    while (count < this.slots.length && this.ranked[count]?.score > 0) count++
    for (let i = count; i < this.ranked.length; i++) {
      const l = this.ranked[i]
      if (l.slot >= 0) this.slots[l.slot] = null
      l.slot = -1
    }
    this.liveCount = count
    // Keep a few more origins for extended fixtures. These are separate
    // physical positions along a lamp, not blur taps on the same shadow.
    let picked = 0
    for (let i = 0; i < count; i++) {
      const l = this.ranked[i]
      // Moving fixtures already redraw every face during a stroke.
      l.area = picked < this.pairs.length && !l.group && l.span > 0.56
      if (l.area) picked++
    }
    for (let i = 0; i < this.pairs.length; i++) {
      const old = this.pairs[i]
      if (old && (old.slot < 0 || !old.area)) {
        old.pair = -1
        this.pairs[i] = null
      }
    }
    return count
  }
  upload() {
    const data = this.textures.sources.image.data
    for (const l of this.lights) {
      const i = l.index * LIGHT_STRIDE * 4
      l.pos.toArray(data, i)
      data[i + 3] = l.radius
      data[i + 4] = l.rgb.r * l.energy
      data[i + 5] = l.rgb.g * l.energy
      data[i + 6] = l.rgb.b * l.energy
      data[i + 7] = l.slot
      l.axis.toArray(data, i + 8)
      data[i + 11] = l.size ?? 0.09
      data[i + 12] = l.down ?? 0
      data[i + 13] = l.factor
      data[i + 14] = l.blend ?? 0
      data[i + 15] = l.pattern ?? 0
      l.beamDir.toArray(data, i + 16)
      data[i + 19] = l.follow ? 0.99 : (l.cutoff ?? -1)
      data[i + 20] = l.pair >= 0 ? this.slots.length + l.pair * 2 : -1
      data[i + 21] = l.pair >= 0 ? l.areaWeight : 0
    }
    this.textures.sources.needsUpdate = true
  }
  torchBounce(space) {
    const u = this.uniforms,
      h = this.bounce
    u.indirectPoint.value.w = 0
    if (!space.beamHit(torch.position, beamDirection, 19, h)) return
    const albedo = this.finishes[h.finish]
    if (!albedo) return
    const falloff = Math.max(0, -h.normal.dot(beamDirection)) / (h.distance * h.distance + 1.6)
    const radius = Math.min(3.6, 0.48 + h.distance * 0.32)
    // The illuminated patch grows with distance. Bounce a bounded share
    // of its incident flux only into the hemisphere facing the torch.
    u.indirectPoint.value.set(h.position.x, h.position.y, h.position.z, radius)
    u.indirectNormal.value.copy(h.normal)
    u.indirectColor.value.fromArray(albedo).multiplyScalar(falloff * radius * radius * 4.2)
  }
  update(renderer, scene, camera, space, time, power, steady, reduced = false) {
    const u = this.uniforms
    this.amount = space.amount
    const count = this.select(camera, space, time, steady, reduced)
    const prev = renderer.getRenderTarget()
    renderer.setClearColor(0xffffff, 1)
    scene.overrideMaterial = this.depth
    face.layers.set(1)
    torch.layers.set(1)
    torch.layers.enable(2)
    let refreshed = 0
    for (let i = 0; i < count; i++) {
      const l = this.ranked[i]
      const added = l.slot < 0
      if (added) {
        l.slot = this.slots.indexOf(null)
        this.slots[l.slot] = l
      }
      const changed =
        added ||
        l.last == null ||
        (l.dynamic &&
          l.last !== space.amount &&
          (l.group || i === this.refresh || i === (this.refresh + 1) % count))
      if (changed) {
        if (!refreshed) this.casters?.update(scene)
        this.draw(renderer, scene, l)
        l.last = space.amount
        refreshed++
      }
      if (l.area) {
        const fresh = l.pair < 0
        if (fresh) {
          l.pair = this.pairs.indexOf(null)
          this.pairs[l.pair] = l
          l.areaWeight = l.lastFrame == null ? 1 : 0
        }
        if (fresh || changed) {
          if (!refreshed) this.casters?.update(scene)
          const first = this.slots.length + 2 * l.pair
          this.draw(renderer, scene, l, first, -0.61)
          this.draw(renderer, scene, l, first + 1, 0.61)
          refreshed += 2
        }
        l.areaWeight = Math.min(1, l.areaWeight + 0.19)
      }
      l.blend = added && l.lastFrame != null ? 0.21 : Math.min(1, (l.blend ?? 1) + 0.21)
      l.lastFrame = time
    }
    this.refreshed = refreshed
    this.refresh = (this.refresh + 2) % Math.max(1, count)
    this.upload()
    u.torchPower.value = power
    u.torchOrigin.value.copy(camera.position)
    u.indirectPoint.value.w = 0
    if (power) {
      placeTorch(torch, camera, space)
      u.torchOrigin.value.copy(torch.position)
      u.torchClip.value.multiplyMatrices(torch.projectionMatrix, torch.matrixWorldInverse)
      this.torchBounce(space)
      if (u.torchQuality.value > 0) {
        renderer.setRenderTarget(this.beam)
        renderer.render(scene, torch)
      }
    }
    scene.overrideMaterial = null
    renderer.setRenderTarget(prev)
    renderer.setClearColor(0, 0)
  }
  draw(renderer, scene, light, slot = light.slot, offset = 0) {
    const n = this.size,
      map = this.atlas
    map.scissorTest = true
    face.position.copy(light.pos).addScaledVector(light.axis, offset)
    face.far = light.radius + 0.5
    face.updateProjectionMatrix()
    this.casters?.select(face)
    for (let i = 0; i < 6; i++) {
      const [x, y, z] = vectors[i]
      face.up.set(0, y ? 0 : 1, y ? -y : 0)
      face.lookAt(aim.set(x, y, z).add(face.position))
      map.viewport.set(n * (i + 6 * (slot % this.cols)), n * Math.floor(slot / this.cols), n, n)
      map.scissor.copy(map.viewport)
      renderer.setRenderTarget(map)
      renderer.render(this.casters?.face(i) ?? scene, face)
    }
  }
  dispose() {
    this.casters = null
    this.textures.dispose()
    this.atlas.dispose()
    this.beam.dispose()
    this.depth.dispose()
  }
}
