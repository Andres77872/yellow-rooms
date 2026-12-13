import { ATT_CUBIC, LOOK_PROFILES, LOOK_SEMI_REALISTIC } from '../lookProfile.js'
import { PathTraceBlend, traceSize } from './pathTraceBlend.js'
import { DEFAULT_LIGHT_RADIUS, flashPose, flashlightParams, panelLights, selectChunks } from './proxyScene.js'
import { GEOMETRY_RADIUS, REBUILD_DISTANCE, needsRebuild, traceProfile, worldKey } from './realtimePolicy.js'
import { SceneMirror } from './sceneMirror.js'

// Page side of the shared real-time renderer. The viewer freezes simulation
// and spends a larger budget here. WebGPU and the scene BVHs stay in the
// worker. Every job owns a G-buffer snapshot until it returns or is retired.
// Samples per trace job, adapted to the frame interval: additive increase
// after a run of frames on budget, decrease on the first frame over it.
export const MIN_JOB_SAMPLES = 1
export const MAX_JOB_SAMPLES = 4
const GROW_AFTER_FRAMES = 8
// Over-budget slack on the frame interval before the job shrinks.
const BUDGET_SLACK = 1.08
// Trace jobs in flight (each holds a G-buffer snapshot slot).
const MAX_IN_FLIGHT = 2
// Lights follow the eye every LIGHT_REFRESH metres (geometry streaming is in
// realtimePolicy.js).
const LIGHT_REFRESH_DISTANCE = 2
// Chunks within this reach are sent to the worker ahead of the rebuild that
// will need them, one per frame, so it can merge and BVH them in advance.
const PREWARM_RADIUS = GEOMETRY_RADIUS + REBUILD_DISTANCE
const FRAME_TIMEOUT_MS = 30_000

const createTracerWorker = () =>
  new Worker(new URL('./tracerWorker.js', import.meta.url), { type: 'module', name: 'path-tracer' })

const _eye = { x: 0, y: 0, z: 0 }

// Classic uses a cubic pool and a painted cone. Convert its live power
// to the game's inverse-square calibration before sending physical lights.
// Ratios preserve any adjustments made to the live lighting uniforms.
function physicalPower(look, key, value) {
  if (look?.attenuation !== ATT_CUBIC) return value
  return value * LOOK_PROFILES[LOOK_SEMI_REALISTIC][key] / look[key]
}

function sameCamera(last, cam) {
  return last && last.fov === cam.fov && last.aspect === cam.aspect && last.near === cam.near &&
    last.far === cam.far && last.m.every((v, i) => v === cam.matrixWorld.elements[i])
}

export class PathTraceRealtime {
  constructor(engine, { createWorker = createTracerWorker, mode = 'realtime', quality = 'balanced' } = {}) {
    this.profile = traceProfile(mode, quality)
    this.viewer = mode === 'viewer'
    this.engine = engine
    this.blend = new PathTraceBlend({ viewer: this.viewer })
    this._jobs = new Map()
    this._jobId = 0
    this._accepted = 0
    this._epoch = 0
    this.blend.onReset = () => {
      this._epoch++
      this._serial++
      this._jobs.clear()
      this._stopDeadline()
      this.stats.samples = 0
      this.stats.converged = false
    }
    this.blend.beforeBlend = () => {
      this._checkContinuity()
      // A readback can finish between renders. Capture immediately when
      // its slot becomes available, especially in the single-job viewer.
      if (this._sceneId && !this.converged && this.blend.inFlight < (this.viewer ? 1 : MAX_IN_FLIGHT)) {
        this.blend.reserve()
      }
    }
    this.blend.onError = (err) => this._lose(err?.message || 'Lighting reconstruction failed')
    this.mirror = new SceneMirror((msg, transfer) => this._post(msg, transfer))
    this.worker = null
    this.adapterInfo = null
    this.backend = ''
    this.onLost = null
    this.samples = MIN_JOB_SAMPLES
    this.stats = {
      stage: 'starting',
      rebuilds: 0,
      buildMs: 0,
      setSceneMs: 0,
      lights: 0,
      triangles: 0,
      meshes: 0,
      traceWidth: 0,
      traceHeight: 0,
      jobs: 0,
      frames: 0,
      skipped: 0,
      latencyMs: 0,
      samples: 0,
      converged: false,
    }
    this._createWorker = createWorker
    this._ready = null
    this._frameTimer = null
    this._center = { x: Infinity, z: Infinity }
    this._lightCenter = { x: Infinity, z: Infinity }
    this._floor = null
    this._key = ''
    this._chunks = []
    this._sceneId = 0
    this._lastBuildAt = -Infinity
    this._lampPower = -1
    this._lampColor = [-1, -1, -1]
    this._lights = []
    this._flashOn = false
    this._lastCamera = null
    // Convergence only applies to the latest camera, scene and lighting.
    this._serial = 0
    this._final = { serial: -1, samples: 0 }
    this._lastFrameAt = 0
    this._onBudget = 0
    this._lost = null
    this._disposed = false
  }

  async init() {
    const worker = this._createWorker()
    this.worker = worker
    worker.onmessage = (event) => this._onMessage(event.data)
    worker.onerror = (event) => {
      event?.preventDefault?.()
      this._lose(event?.message || 'Path tracer worker failed')
    }
    worker.onmessageerror = () => this._lose('Path tracer worker message failed')
    const ready = new Promise((resolve, reject) => {
      this._ready = { resolve, reject }
    })
    try {
      this._post({ type: 'init', settings: this.profile })
      const msg = await ready
      this.adapterInfo = msg.info ?? null
      this.backend = msg.backend ?? ''
    } finally {
      this._ready = null
    }
    if (this._disposed) return
    this.stats.stage = 'building'
    this.engine.deferred.setPathTraceHook(this.blend)
  }

  get enabled() {
    return this.blend.enabled
  }

  // Raster <-> path-traced lighting (the P key's A/B). Off also stops
  // tracing; back on starts from a clean history.
  setEnabled(on) {
    if (this.blend.enabled === !!on) return
    // Keep the lighting variant warm for instant P comparisons.
    this.blend.enabled = !!on
    this.blend.resetHistory()
  }

  _stopDeadline() {
    clearTimeout(this._frameTimer)
    this._frameTimer = null
  }

  // Check before both presentation and reply handling. A camera move can
  // reproject a snapshot within an epoch, a different world or size cannot.
  _continuityKey() {
    const { state, cm, controller, deferred } = this.engine
    const { width, height } = deferred.gBuffer
    const flash = this.viewer && !!state.flashlightOn
    return `${worldKey(state, cm)}|${controller?.floor ?? 0}|${width}x${height}|${flash}|${deferred.look?.id}`
  }

  _checkContinuity() {
    const key = this._continuityKey()
    if (key === this._continuity) return
    this._continuity = key
    const { width, height } = this.engine.deferred.gBuffer
    const size = traceSize(width, height, this.profile)
    if (!this.blend.setTraceSize(size.width, size.height)) this.blend.resetHistory()
  }

  get converged() {
    return this._final.serial === this._serial && this._final.samples >= this.profile.maxSamples
  }

  // While the viewer is frozen the displayed canvas is already correct
  // between worker replies. A new sample must be presented, even the final
  // one. Checking convergence alone would skip that last frame.
  get holdFrame() {
    return this.viewer && this.blend.hasFrame && !this.blend.pendingFrame &&
      (this.converged || this._jobs.size > 0) && this._continuityKey() === this._continuity &&
      sameCamera(this._lastCamera, this.engine.camera)
  }

  afterRender(now = performance.now()) {
    if (this._disposed || !this.worker || !this.enabled || this._lost) return
    const e = this.engine
    this._checkContinuity()
    this.stats.traceWidth = this.blend.traceWidth
    this.stats.traceHeight = this.blend.traceHeight

    const captured = this.blend.takeCaptured()
    e.camera.updateMatrixWorld()
    const m = e.camera.matrixWorld.elements
    _eye.x = m[12]
    _eye.y = m[13]
    _eye.z = m[14]
    const rebuilt = this._stream(now)
    this._syncFlashlight()
    if (this._cameraMoved()) {
      this._serial++
      this.stats.samples = 0
    }

    const samples = this._samplesFor(now)
    if (captured) {
      if (this.converged) this.blend.cancel(captured.slot)
      else this._dispatch(captured.slot, samples)
    }
    this.stats.converged = this.converged
    if (!rebuilt && !this.viewer) this._prewarm()
  }

  _dispatch(slot, samples) {
    // Includes scene setup and compilation. Skipped or malformed replies
    // must not keep the player frozen indefinitely.
    this._frameTimer ??= setTimeout(() => this._lose('WebGPU frame timed out'), FRAME_TIMEOUT_MS)
    const cam = this.engine.camera
    const owner = { jobId: ++this._jobId, epoch: this._epoch, serial: this._serial }
    this._jobs.set(slot, { ...owner, scene: this._sceneId })
    this._post({
      type: 'trace',
      slot,
      ...owner,
      camera: { m: Array.from(cam.matrixWorld.elements), fov: cam.fov, aspect: cam.aspect, near: cam.near, far: cam.far },
      samples,
      flash: this._flashOn ? flashPose(cam) : null,
      width: this.blend.traceWidth,
      height: this.blend.traceHeight,
    })
    this.stats.jobs++
  }

  _cameraMoved() {
    const cam = this.engine.camera
    const m = cam.matrixWorld.elements
    if (sameCamera(this._lastCamera, cam)) return false
    this._lastCamera = { m: Array.from(m), fov: cam.fov, aspect: cam.aspect, near: cam.near, far: cam.far }
    return true
  }

  // Samples for the next job. A job's GPU cost lands on the frame interval,
  // which must stay inside the engine's own frame budget (the frame limit,
  // at most 60 fps): one sample less on the first frame over it, one more
  // after a run of frames inside it.
  _samplesFor(now) {
    const interval = now - this._lastFrameAt
    this._lastFrameAt = now
    if (interval > 0) {
      const fps = Math.min(60, this.engine._drsTargetFps?.() ?? 60)
      if (interval > (1000 / fps) * BUDGET_SLACK || this.stats.latencyMs > 2000 / fps) {
        this.samples = Math.max(MIN_JOB_SAMPLES, this.samples - 1)
        this._onBudget = 0
      } else if (++this._onBudget >= GROW_AFTER_FRAMES) {
        this.samples = Math.min(MAX_JOB_SAMPLES, this.samples + 1)
        this._onBudget = 0
      }
    }
    this.stats.samplesPerJob = this.samples
    return this.samples
  }

  _stream(now) {
    const e = this.engine
    const floor = e.controller?.floor ?? 0
    const key = worldKey(e.state, e.cm)
    const chunks = [...e.cm.chunks.values()]
    const hasScene = this._sceneId > 0
    const selected = hasScene ? selectChunks(chunks, this._center.x, this._center.z, this._floor, GEOMETRY_RADIUS) : null
    const sameChunks =
      !!selected && selected.length === this._chunks.length && selected.every((c, i) =>
        c === this._chunks[i] && this.mirror.holds(c))
    if (
      needsRebuild({
        hasScene,
        key,
        sceneKey: this._key,
        floor,
        sceneFloor: this._floor,
        eye: _eye,
        center: this._center,
        sameChunks,
        now,
        lastBuildAt: this._lastBuildAt,
      })
    ) {
      this._rebuild(chunks, floor, key, now)
      return true
    }
    const lu = e.deferred.lightUniforms
    const c = lu.uLampColor.value
    const lampChanged =
      lu.uLampIntensity.value !== this._lampPower ||
      c.r !== this._lampColor[0] ||
      c.g !== this._lampColor[1] ||
      c.b !== this._lampColor[2]
    if (lampChanged || Math.hypot(_eye.x - this._lightCenter.x, _eye.z - this._lightCenter.z) > LIGHT_REFRESH_DISTANCE) {
      this._lights = this._panelLights(floor, this._chunks)
      this._post({ type: 'lights', lights: this._lights, flashlight: this._flashlight() })
      this._lightCenter.x = _eye.x
      this._lightCenter.z = _eye.z
      this._serial++
    }
    return false
  }

  _panelLights(floor, chunks) {
    const e = this.engine
    const lu = e.deferred.lightUniforms
    this._lampPower = lu.uLampIntensity.value
    const c = lu.uLampColor.value
    this._lampColor = [c.r, c.g, c.b]
    const { lights } = panelLights({
      eye: _eye,
      floor,
      chunks,
      // The engine's own cross-floor spill policy picks the candidates.
      lamps: e.cm.collectLampsNear?.(_eye.x, _eye.z, [], floor, DEFAULT_LIGHT_RADIUS) ?? null,
      lampColor: c,
      lampPower: physicalPower(e.deferred.look, 'lampPower', lu.uLampIntensity.value),
    })
    this.stats.lights = lights.length
    return lights
  }

  _flashlight() {
    // During play the lighting shader owns the torch, including its
    // current-frame shadow and bounce. The still viewer traces it instead.
    if (!this.viewer) return null
    const e = this.engine
    const lu = e.deferred.lightUniforms
    this._flashOn = !!e.state.flashlightOn
    return {
      ...flashlightParams({
        color: lu.uFlashColor.value,
        intensity: physicalPower(e.deferred.look, 'flashPower', lu.uFlashIntensity.value),
        range: lu.uFlashRange.value,
        cosInner: lu.uFlashCosInner.value,
        cosOuter: lu.uFlashCosOuter.value,
      }),
      on: this._flashOn,
    }
  }

  _rebuild(chunks, floor, key, now) {
    const t0 = performance.now()
    const selected = selectChunks(chunks, _eye.x, _eye.z, floor, GEOMETRY_RADIUS)
    const keys = this.mirror.sceneChunks(selected)
    // After the chunks: they register the materials the sync describes.
    this.mirror.syncMaterials(this.engine.materials.panel)
    this._lights = this._panelLights(floor, selected)
    this._post({ type: 'scene', id: ++this._sceneId, chunks: keys, lights: this._lights, flashlight: this._flashlight() })
    this._key = key
    this._floor = floor
    this._center.x = this._lightCenter.x = _eye.x
    this._center.z = this._lightCenter.z = _eye.z
    this._chunks = selected
    this._lastBuildAt = now
    this._serial++
    this.stats.rebuilds++
    this.stats.exportMs = performance.now() - t0
  }

  _syncFlashlight() {
    if (!this.viewer) return
    const on = !!this.engine.state.flashlightOn
    if (this._sceneId === 0 || on === this._flashOn) return
    this._post({ type: 'lights', lights: this._lights, flashlight: this._flashlight() })
    this._serial++
  }

  // Send one chunk the next rebuild will select, if the worker lacks it.
  _prewarm() {
    const chunks = selectChunks(this.engine.cm.chunks.values(), _eye.x, _eye.z, this._floor ?? 0, PREWARM_RADIUS)
    for (const chunk of chunks) {
      if (this._chunks.includes(chunk) || this.mirror.holds(chunk)) continue
      this.mirror.ensureChunk(chunk)
      return
    }
  }

  _onMessage(msg) {
    if (this._disposed || this._lost || !msg) return
    if (msg.type === 'frame' || msg.type === 'skipped') {
      if (!this.enabled || !this._jobs.size) return
      this._checkContinuity()
      const owner = this._jobs.get(msg.slot)
      if (!owner || owner.jobId !== msg.jobId || owner.epoch !== msg.epoch || owner.serial !== msg.serial) return
      this._jobs.delete(msg.slot)
      if (owner.scene !== this._sceneId) {
        this.blend.cancel(msg.slot)
        return
      }
    }
    switch (msg.type) {
      case 'ready':
        this._ready?.resolve(msg)
        break
      case 'frame': {
        if (msg.jobId <= this._accepted || !Number.isInteger(msg.samples) || msg.samples < 1 ||
            msg.samples > this.profile.maxSamples || !Number.isFinite(msg.ms) ||
            !this.blend.accept(msg.slot, msg.data, msg.width, msg.height, msg)) {
          this.blend.cancel(msg.slot)
          break
        }
        this._stopDeadline()
        this._accepted = msg.jobId
        this.stats.stage = 'rendering'
        this.stats.frames++
        this.stats.latencyMs = msg.ms
        if (msg.serial === this._serial) this.stats.samples = msg.samples
        if (msg.serial >= this._final.serial) this._final = { serial: msg.serial, samples: msg.samples }
        break
      }
      case 'skipped':
        this.stats.skipped++
        this.blend.cancel(msg.slot)
        break
      case 'progress':
        this.stats.stage = msg.stage
        break
      case 'scene': {
        if (msg.id !== this._sceneId) break
        const s = this.stats
        s.buildMs = msg.buildMs
        s.setSceneMs = msg.setSceneMs
        s.triangles = msg.triangles
        s.meshes = msg.meshes
        break
      }
      case 'error':
        if (this._ready) this._ready.reject(new Error(msg.message))
        else this._lose(msg.message)
        break
    }
  }

  _post(msg, transfer = []) {
    if (this._disposed || !this.worker) return
    this.worker.postMessage(msg, transfer)
  }

  _lose(message) {
    if (this._disposed || this._lost) return
    this._lost = message
    if (this._ready) this._ready.reject(new Error(message))
    else this.onLost?.(message)
  }

  dispose() {
    if (this._disposed) return
    this._disposed = true
    this._ready?.reject(new Error('Path tracing cancelled'))
    this._stopDeadline()
    this._jobs.clear()
    const d = this.engine.deferred
    if (d?.pathTraceHook === this.blend) d.setPathTraceHook(null)
    this.blend.dispose()
    // Terminating the worker releases its WebGPU device with it.
    this.worker?.terminate()
    this.worker = null
  }
}
