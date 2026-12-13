import * as THREE from 'three/webgpu'
import { WebGPUPathTracer } from 'three-gpu-pathtracer/webgpu'
import { MeshBVH, SAH } from 'three-mesh-bvh'
import { mergeChunkRecord } from './chunkMerge.js'
import { createTracerRenderer, disposeRenderer } from './webgpuContext.js'

// Both modes build their scene and run WebGPU here. Scene mutations must
// stay ordered across async setScene(), but readbacks can overlap. Every
// reply carries the original camera snapshot's ownership tuple.
// Messages in (the page posts them in order):
//   init       { settings }                    create the device and tracer
//   geometry   { id, position, normal, uv, color, colorSize, index }
//   dropGeometry { id }
//   texture    { id, data, width, height, wrapS, wrapT, colorSpace }
//   materials  { list: [{ id, kind, ... }] }   (sceneMirror.js)
//   chunk      { key, items }                  merged in the background
//   dropChunk  { key }
//   scene      { id, chunks, lights, flashlight }
//   lights     { lights, flashlight }
//   trace      { slot, serial, camera, samples, flash, width, height }
//   dispose
// Messages out:
//   ready      { info, backend }
//   scene      { id, buildMs, setSceneMs, triangles, meshes, lights }
//   frame      { slot, serial, data, width, height, continued, samples, ms }
//   skipped    { slot }                        no scene yet, or kernels compiling
//   error      { message }                     fatal: the page falls back to raster

// Albedo cap for an emissive G-buffer material traced as a plain diffuser.
const EMISSIVE_ALBEDO_MAX = 0.8
// Background merging and BVH building yields after about this long, so trace
// jobs queued behind it wait little.
const BACKGROUND_SLICE_MS = 6
// The same bottom-level BVH the tracer's setScene would build itself.
const buildBVH = (geometry) => {
  geometry.boundsTree = new MeshBVH(geometry, { strategy: SAH, targetLeafSize: 5 })
}

const near = (a, b) => {
  if (!a || !b || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1e-6) return false
  return true
}

export class TracerHost {
  constructor(post, { createRenderer = createTracerRenderer, Tracer = WebGPUPathTracer, now = () => performance.now() } = {}) {
    this._post = post
    this._createRenderer = createRenderer
    this._Tracer = Tracer
    this._now = now
    this.renderer = null
    this.tracer = null
    this.backend = ''
    this.maxSamples = 0
    this.geometries = new Map()
    this.textures = new Map()
    this.materials = new Map()
    // key -> { record, meshes, triangles }
    this.chunks = new Map()
    this.scene = null
    this.camera = new THREE.PerspectiveCamera()
    this.spot = null
    this._rects = []
    this._pending = new Set()
    this._bvhQueue = []
    this._bgTimer = null
    this._queue = []
    this._building = false
    this._stage = 'building'
    this._output = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false })
    this._cam = null
    this._flash = null
    this._size = [0, 0]
    // Every tracer reset bumps _resets; a job is a continuation when none
    // happened since the previous job.
    this._resets = 0
    this._jobResets = -1
    this._samples = 0
    this._failed = false
    this._disposed = false
  }

  handle(msg) {
    if (this._disposed || this._failed) return
    try {
      if (msg.type === 'init') return this._init(msg)
      if (msg.type === 'dispose') return this.dispose()
      if (!this.tracer || this._building) {
        this._queue.push(msg)
        return
      }
      if (msg.type === 'scene') {
        this._building = true
        return this._buildScene(msg).then(() => {
          this._building = false
          this._drain()
        }).catch((err) => this._fail(err))
      }
      this._dispatch(msg)
    } catch (err) {
      this._fail(err)
    }
  }

  _drain() {
    const queued = this._queue
    this._queue = []
    for (const msg of queued) this.handle(msg)
  }

  async _init({ settings = {} }) {
    try {
      const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1) : undefined
      const { renderer, info } = await this._createRenderer({ onLost: (message) => this._fail(message), canvas })
      if (this._disposed || this._failed) {
        disposeRenderer(renderer)
        return
      }
      this.renderer = renderer
      const tracer = new this._Tracer(renderer)
      this.tracer = tracer
      // 0.0.31 marks this switch private. Full-image dispatches are the
      // basis for our sample count. Do not estimate wavefront coverage.
      if (typeof tracer.useMegakernel !== 'function') throw new Error('Full-frame tracing is unavailable')
      tracer.useMegakernel(true)
      this.backend = 'megakernel'
      tracer.addEventListener('progress', ({ stage }) => {
        if (this._stage === stage) return
        this._stage = stage
        this._post({ type: 'progress', stage })
      })
      tracer.maxBounces = settings.maxBounces ?? 3
      tracer.maxSamples = this.maxSamples = settings.maxSamples ?? 512
      tracer.renderToCanvas = false
      tracer.adaptiveFrameBudget = false
      tracer.adaptiveDynamicRes = false
      tracer.synchronizeRenderSize = false
      tracer.renderScale = 1
      // No low-res preview, delay or fade: every frame is read as it is.
      tracer.dynamicLowRes = false
      tracer.renderDelay = 0
      tracer.minSamples = 0
      tracer.fadeDuration = 0
      // Fresh noise after every reset, so the page's temporal history
      // averages independent samples instead of one frozen pattern.
      tracer.stableNoise = false
      // A few samples per pixel cannot average out fireflies; clamp indirect
      // radiance harder than the default (10), trading a little energy.
      tracer.clampIndirect = settings.clampIndirect ?? 3
      this._post({ type: 'ready', info, backend: this.backend })
      this._drain()
    } catch (err) {
      this._fail(err)
    }
  }

  _dispatch(msg) {
    switch (msg.type) {
      case 'geometry':
        this.geometries.set(msg.id, msg)
        break
      case 'dropGeometry':
        this.geometries.delete(msg.id)
        break
      case 'texture':
        this._setTexture(msg)
        break
      case 'materials':
        for (const desc of msg.list) this._setMaterial(desc)
        break
      case 'chunk':
        this._dropChunk(msg.key)
        this.chunks.set(msg.key, { record: msg, meshes: null, triangles: 0 })
        this._pending.add(msg.key)
        this._kick()
        break
      case 'dropChunk':
        this._dropChunk(msg.key)
        break
      case 'dropTexture':
        this.textures.get(msg.id)?.dispose()
        this.textures.delete(msg.id)
        break
      case 'dropMaterial':
        this.materials.get(msg.id)?.dispose()
        this.materials.delete(msg.id)
        break
      case 'lights':
        if (this.scene) {
          this._setLights(this.scene, msg.lights, msg.flashlight)
          this.tracer.updateLights()
          this._reset()
        }
        break
      case 'trace':
        this._trace(msg)
        break
    }
  }

  _setTexture(msg) {
    this.textures.get(msg.id)?.dispose()
    const t = new THREE.DataTexture(msg.data, msg.width, msg.height, THREE.RGBAFormat, THREE.UnsignedByteType)
    t.wrapS = msg.wrapS
    t.wrapT = msg.wrapT
    t.colorSpace = msg.colorSpace
    t.flipY = false
    t.magFilter = THREE.LinearFilter
    t.minFilter = THREE.LinearFilter
    t.generateMipmaps = false
    t.needsUpdate = true
    this.textures.set(msg.id, t)
  }

  // Merged proxies always take vertex colour (instance and part colour are
  // folded into it, chunkMerge.js). A chunk can arrive before its
  // materials' first sync: it gets a placeholder that the sync fills in.
  _material(id) {
    let m = this.materials.get(id)
    if (!m) {
      m = new THREE.MeshStandardMaterial({ vertexColors: true })
      this.materials.set(id, m)
    }
    return m
  }

  _setMaterial(desc) {
    const m = this._material(desc.id)
    m.side = desc.side ?? THREE.FrontSide
    m.map = null
    m.emissiveIntensity = 1
    m.emissive.setRGB(0, 0, 0)
    m.metalness = 0
    if (desc.kind === 'panel') {
      // Lit panels: the area light under each one is the emitter. A dark
      // diffuser keeps the recess visible without emitting.
      m.color.setHex(0x202020)
      m.roughness = 0.4
    } else if (desc.kind === 'emissive') {
      // Signs and the exit are beacons, not lamps: the raster frame keeps
      // them out of the light field (and keeps their own pixels), so they
      // only reflect here. Small emitters found by bounce rays alone would
      // also sparkle at a few samples per pixel.
      m.color.setRGB(...desc.emissive.map((c) => Math.min(c, EMISSIVE_ALBEDO_MAX)))
      m.roughness = 0.6
    } else {
      m.color.setRGB(...desc.color)
      m.roughness = desc.roughness
      m.metalness = desc.metalness
      m.map = desc.map != null ? (this.textures.get(desc.map) ?? null) : null
    }
    m.needsUpdate = true
  }

  _mergeChunk(key) {
    const c = this.chunks.get(key)
    if (!c || c.meshes) return
    this._pending.delete(key)
    let triangles = 0
    c.meshes = mergeChunkRecord(c.record, this.geometries).map((p) => {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(p.position, 3))
      g.setAttribute('normal', new THREE.BufferAttribute(p.normal, 3))
      g.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2))
      g.setAttribute('color', new THREE.BufferAttribute(p.color, 3))
      // Proxies carry no normal maps: a zero tangent stops setScene from
      // running computeTangents() over every merged chunk.
      g.setAttribute('tangent', new THREE.BufferAttribute(new Float32Array((p.position.length / 3) * 4), 4))
      g.setIndex(new THREE.BufferAttribute(p.index, 1))
      const mesh = new THREE.Mesh(g, this._material(p.material))
      mesh.matrixAutoUpdate = false
      mesh.frustumCulled = false
      triangles += p.triangles
      this._bvhQueue.push(g)
      return mesh
    })
    c.triangles = triangles
    c.record = null
  }

  _dropChunk(key) {
    const c = this.chunks.get(key)
    if (!c) return
    this.chunks.delete(key)
    this._pending.delete(key)
    for (const mesh of c.meshes ?? []) {
      mesh.removeFromParent()
      mesh.geometry.boundsTree = null
      mesh.geometry.dispose()
    }
  }

  _kick() {
    if (this._bgTimer !== null || this._disposed || this._failed) return
    if (!this._pending.size && !this._bvhQueue.length) return
    this._bgTimer = setTimeout(() => {
      this._bgTimer = null
      try {
        this._background()
      } catch (err) {
        this._fail(err)
      }
    }, 0)
  }

  // Merge pending chunks and build their BVHs a slice at a time, so a scene
  // build later only has the top-level BVH and packing left.
  _background() {
    const t0 = this._now()
    while (this._now() - t0 < BACKGROUND_SLICE_MS) {
      const g = this._bvhQueue.shift()
      if (g) {
        if (!g.boundsTree && g.index) buildBVH(g)
        continue
      }
      const key = this._pending.values().next().value
      if (key === undefined) break
      this._mergeChunk(key)
    }
    this._kick()
  }

  _setLights(scene, lights, flashlight) {
    for (const l of this._rects) {
      l.removeFromParent()
      l.dispose()
    }
    this._rects = (lights ?? []).map((d) => {
      const light = new THREE.RectAreaLight(new THREE.Color(...d.color), d.intensity, d.width, d.height)
      light.position.fromArray(d.position)
      // -Z (the emitting side) straight down; width stays on X like the panel.
      light.rotation.set(-Math.PI / 2, 0, 0)
      light.updateMatrixWorld()
      scene.add(light)
      return light
    })
    if (flashlight) {
      const p = flashlight
      if (!this.spot) this.spot = new THREE.SpotLight()
      const s = this.spot
      s.color.setRGB(...p.color)
      s.intensity = p.intensity
      s.distance = p.distance
      s.angle = p.angle
      s.penumbra = p.penumbra
      s.decay = p.decay
      s.radius = p.radius
      // The torch stays in the scene; visibility switches it (the tracer
      // only collects visible lights, so an off torch costs nothing).
      s.visible = !!p.on
      if (s.parent !== scene) scene.add(s, s.target)
      if (this._flash) this._aim(this._flash)
    } else if (this.spot) {
      this.spot.visible = false
    }
  }

  _aim({ position, target }) {
    const s = this.spot
    s.position.fromArray(position)
    s.target.position.fromArray(target)
    s.updateMatrixWorld()
    s.target.updateMatrixWorld()
  }

  async _buildScene({ id, chunks, lights, flashlight }) {
    const t0 = this._now()
    const scene = new THREE.Scene()
    let triangles = 0
    let meshes = 0
    for (const key of chunks) {
      this._mergeChunk(key)
      const c = this.chunks.get(key)
      for (const mesh of c?.meshes ?? []) {
        // Reuse the per-chunk BVHs built between jobs.
        if (!mesh.geometry.boundsTree) buildBVH(mesh.geometry)
        scene.add(mesh)
        meshes++
      }
      triangles += c?.triangles ?? 0
    }
    const t1 = this._now()
    if (meshes === 0) {
      // A run that has not streamed any chunk yet: nothing to trace (and an
      // empty scene would hand the tracer a vertex layout without uvs).
      this.scene = null
    } else {
      if (this.spot) this.spot.removeFromParent()
      this._setLights(scene, lights, flashlight)
      scene.updateMatrixWorld(true)
      await this.tracer.setScene(scene, this.camera)
      if (this._disposed || this._failed) return
      this.scene = scene
    }
    this._reset()
    // BVHs this build needed are no longer background work.
    this._bvhQueue = this._bvhQueue.filter((g) => !g.boundsTree)
    this._post({
      type: 'scene',
      id,
      buildMs: t1 - t0,
      setSceneMs: this._now() - t1,
      triangles,
      meshes,
      lights: this._rects.length,
    })
  }

  _reset() {
    this._resets++
    this._samples = 0
  }

  // One traced frame: apply the job's size, camera and torch pose (each
  // change restarts accumulation), add `samples` samples, read back.
  _trace({ slot, serial, jobId, epoch, camera, samples, flash, width, height }) {
    const owner = { slot, serial, jobId, epoch }
    const tracer = this.tracer
    if (!this.scene) {
      this._post({ type: 'skipped', ...owner })
      return
    }
    const t0 = this._now()
    if (width !== this._size[0] || height !== this._size[1]) {
      this._size = [width, height]
      // Exactly one whole image per renderSample(). A larger budget
      // silently computes multiple samples in the current megakernel.
      tracer.frameBudget = width * height
      tracer.setSize(width, height)
      this._reset()
    }
    const cam = camera
    if (!this._cam || !near(this._cam.m, cam.m) || this._cam.fov !== cam.fov || this._cam.aspect !== cam.aspect ||
        this._cam.near !== cam.near || this._cam.far !== cam.far) {
      this._cam = cam
      const c = this.camera
      c.fov = cam.fov
      c.aspect = cam.aspect
      c.near = cam.near
      c.far = cam.far
      c.matrixWorld.fromArray(cam.m)
      c.matrixWorld.decompose(c.position, c.quaternion, c.scale)
      c.updateProjectionMatrix()
      c.updateMatrixWorld(true)
      tracer.updateCamera()
      this._reset()
    }
    if (flash && this.spot?.visible && !(this._flash && near(this._flash.position, flash.position) && near(this._flash.target, flash.target))) {
      this._flash = flash
      this._aim(flash)
      tracer.updateLights()
      this._reset()
    }
    const count = Math.min(samples, this.maxSamples - this._samples)
    for (let i = 0; i < count; i++) {
      tracer.renderSample()
      // The first calls only start/poll async GPU compilation. Never
      // present the cleared texture or credit these calls as samples.
      if (this._stage !== 'rendering') {
        this._post({ type: 'skipped', ...owner, reason: this._stage })
        return
      }
    }
    const continued = this._jobResets === this._resets
    this._jobResets = this._resets
    this._samples += count
    const total = this._samples
    // Read resolved linear HDR through public APIs. RGBA16F matches the
    // lighting pipeline and halves both transfers versus RGBA32F.
    tracer.renderTo(this._output, { output: 'accumulated' })
    this.renderer.readRenderTargetPixelsAsync(this._output, 0, 0, width, height)
      .then((data) => {
        if (this._disposed || this._failed) return
        if (!(data instanceof Uint16Array) || data.length !== width * height * 4) {
          throw new Error('Invalid WebGPU readback')
        }
        this._post(
          { type: 'frame', ...owner, data, width, height, continued, samples: total, ms: this._now() - t0 },
          [data.buffer]
        )
      })
      .catch((err) => this._fail(err))
  }

  _fail(err) {
    if (this._failed || this._disposed) return
    this._failed = true
    clearTimeout(this._bgTimer)
    this._queue.length = 0
    const message = typeof err === 'string' ? err : (err?.message ?? String(err))
    this._post({ type: 'error', message })
  }

  dispose() {
    if (this._disposed) return
    this._disposed = true
    clearTimeout(this._bgTimer)
    this._queue.length = 0
    this._output.dispose()
    this.tracer?.dispose()
    for (const key of this.chunks.keys()) this._dropChunk(key)
    for (const m of this.materials.values()) m.dispose()
    for (const t of this.textures.values()) t.dispose()
    this.tracer = null
    disposeRenderer(this.renderer)
    this.renderer = null
  }
}
