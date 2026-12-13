import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../textures.js', () => ({
  floorTexture: (anisotropy) => Object.assign(new THREE.Texture(), { anisotropy }),
  wallTexture: (anisotropy) => Object.assign(new THREE.Texture(), { anisotropy }),
  ceilingTexture: (anisotropy) => Object.assign(new THREE.Texture(), { anisotropy }),
  surfaceDetailTexture: (albedo) => Object.assign(new THREE.Texture(), { anisotropy: albedo.anisotropy }),
}))

import { DeferredRenderer } from '../DeferredRenderer.js'
import {
  ALPHA_CONTINUED,
  ALPHA_FRESH,
  FILTER_ITERATIONS,
  FILTER_SAMPLE_STEPS,
  PathTraceBlend,
  SNAPSHOT_SLOTS,
  filterIterations,
  traceSize,
} from '../pathtrace/pathTraceBlend.js'
import { REBUILD_DISTANCE, needsRebuild, traceProfile, worldKey } from '../pathtrace/realtimePolicy.js'
import { MAX_JOB_SAMPLES, MIN_JOB_SAMPLES, PathTraceRealtime } from '../pathtrace/PathTraceRealtime.js'
import { createGBufferMaterials } from '../gbufferMaterials.js'
import { createGeometries } from '../geometries.js'
import { Chunk } from '../../world/Chunk.js'
import { worldConfigForFamily } from '../../world/mapFamily.js'
import { hashStr } from '../../world/core/hash.js'
import { EYE_H, HUB_CELL, SPAWN_WORLD } from '../../world/constants.js'

// Both modes resolve a worker frame before deferred lighting. The actual
// WebGPU and GLSL programs run in scripts/check-path-tracer.mjs.

function fakeRenderer(width = 320, height = 180) {
  const size = { width, height, pixelRatio: 1 }
  return {
    size,
    setClearColor: vi.fn(),
    setRenderTarget: vi.fn(),
    render: vi.fn(),
    getPixelRatio: () => size.pixelRatio,
    getSize: (out) => out.set(size.width, size.height),
  }
}

function makeDeferred(renderer = fakeRenderer()) {
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 100)
  camera.position.set(1, 2, 3)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld(true)
  return new DeferredRenderer(renderer, new THREE.Scene(), camera)
}

describe('trace resolution and filter schedule', () => {
  it('keeps the aspect, caps the pixel count and aligns half-float rows', () => {
    const s = traceSize(1469, 1235)
    expect(s.width % 32).toBe(0)
    expect(s.width * s.height).toBeLessThanOrEqual(150_000)
    expect(s.width / s.height).toBeCloseTo(1469 / 1235, 1)
    // Small frames trace at half resolution.
    expect(traceSize(320, 180)).toEqual({ width: 160, height: 90 })
  })

  it('keeps every budget within its cap, with a denser viewer and progressively longer paths', () => {
    for (const mode of ['viewer', 'realtime']) {
      let previous = 0
      for (const quality of ['performance', 'balanced', 'quality']) {
        const profile = traceProfile(mode, quality)
        const size = traceSize(3840, 2160, profile)
        expect(size.width * size.height).toBeLessThanOrEqual(profile.maxPixels)
        expect(size.width * size.height).toBeGreaterThan(previous)
        expect(size.width % 32).toBe(0)
        previous = size.width * size.height
      }
    }
    expect(traceProfile('viewer', 'balanced')).toMatchObject({ maxBounces: 6, maxSamples: 2048 })
    expect(traceProfile('realtime', 'balanced')).toMatchObject({ maxBounces: 3, maxSamples: 512 })
  })

  it('filters a few-sample frame fully and sheds the filter as samples accumulate', () => {
    expect(filterIterations(1)).toBe(FILTER_ITERATIONS)
    expect(filterIterations(FILTER_SAMPLE_STEPS[0] - 1)).toBe(FILTER_ITERATIONS)
    expect(filterIterations(FILTER_SAMPLE_STEPS[0])).toBe(FILTER_ITERATIONS - 1)
    expect(filterIterations(512)).toBe(0)
    expect(filterIterations(5000)).toBe(0)
  })
})

describe('PathTraceBlend', () => {
  let deferred
  let blend
  beforeEach(() => {
    deferred = makeDeferred()
    blend = new PathTraceBlend()
    blend.setTraceSize(160, 90)
  })
  afterEach(() => {
    blend.dispose()
    deferred.dispose()
  })

  it('snapshots only a reserved frame and hands its camera to the dispatcher', () => {
    blend.render(deferred)
    expect(blend.takeCaptured()).toBeNull()
    const slot = blend.reserve()
    expect(slot).toBeGreaterThanOrEqual(0)
    blend.render(deferred)
    const cap = blend.takeCaptured()
    expect(cap.slot).toBe(slot)
    expect(cap.camPos.toArray()).toEqual([1, 2, 3])
    const vp = new THREE.Matrix4().multiplyMatrices(deferred.camera.projectionMatrix, deferred.camera.matrixWorldInverse)
    expect(cap.viewProj.equals(vp)).toBe(true)
    expect(blend.inFlight).toBe(1)
  })

  it('accepts a matching readback as current and frees the previous one', () => {
    const data = new Uint16Array(160 * 90 * 4)
    blend.reserve()
    blend.render(deferred)
    const a = blend.takeCaptured().slot
    expect(blend.accept(a, data, 160, 90)).toBe(true)
    expect(blend.slots[a].state).toBe('current')
    expect(blend.accumUniforms.uAlpha.value).toBe(ALPHA_FRESH)
    blend.reserve()
    blend.render(deferred)
    const b = blend.takeCaptured().slot
    expect(b).not.toBe(a)
    expect(blend.accept(b, data, 160, 90, { continued: true })).toBe(true)
    expect(blend.slots[a].state).toBe('free')
    expect(blend.accumUniforms.uAlpha.value).toBe(ALPHA_CONTINUED)
    expect(blend.stats.accepted).toBe(2)
  })

  it('snapshots at trace size and filters by the frame\'s sample count', () => {
    blend.reserve()
    blend.render(deferred)
    expect(blend.snapUniforms.uTraceSize.value.toArray()).toEqual([160, 90])
    const data = new Uint16Array(160 * 90 * 4)
    blend.accept(blend.takeCaptured().slot, data, 160, 90, { samples: 600 })
    blend.render(deferred)
    expect(blend.stats.filterIterations).toBe(0)
    blend.reserve()
    blend.render(deferred)
    blend.accept(blend.takeCaptured().slot, data, 160, 90, { samples: 2 })
    blend.render(deferred)
    expect(blend.stats.filterIterations).toBe(FILTER_ITERATIONS)
  })

  it('refuses a readback from another trace size or an unknown slot', () => {
    blend.reserve()
    blend.render(deferred)
    const slot = blend.takeCaptured().slot
    blend.setTraceSize(176, 99)
    expect(blend.accept(slot, new Uint16Array(160 * 90 * 4), 160, 90)).toBe(false)
    expect(blend.accept(7, new Uint16Array(176 * 99 * 4), 176, 99)).toBe(false)
    expect(blend.stats.rejected).toBe(2)
  })

  it('never leaks a slot: an undispatched capture is released by the next frame', () => {
    for (let i = 0; i < SNAPSHOT_SLOTS * 3; i++) {
      blend.reserve()
      blend.render(deferred) // captured, never taken
    }
    expect(blend.inFlight).toBeLessThanOrEqual(1)
    expect(blend.reserve()).toBeGreaterThanOrEqual(0)
  })

  it('presents only a complete HDR frame with its own world-space guides', () => {
    blend.reserve()
    blend.render(deferred)
    const { slot } = blend.takeCaptured()
    expect(blend.hasFrame).toBe(false)
    expect(blend.histRTs).toBeNull()
    expect(blend.snapUniforms.tNormal.value).toBe(deferred.gNormal)
    expect(blend.snapUniforms.uCamToWorld.value.equals(deferred.camera.matrixWorld)).toBe(true)
    expect(blend.accept(slot, new Float32Array(160 * 90 * 4), 160, 90)).toBe(false)
    expect(blend.accept(slot, new Uint16Array(160 * 90 * 4 + 1), 160, 90)).toBe(false)
    expect(blend.accept(slot, new Uint16Array(160 * 90 * 4), 160, 90)).toBe(true)
    blend.render(deferred)
    expect(blend.hasFrame).toBe(true)
    expect(blend.traceTex.type).toBe(THREE.HalfFloatType)
    expect(blend.atrousUniforms.tGuide.value).toBe(blend.snapRTs[slot].textures[1])
    expect(blend.accumUniforms.tTraceGuide.value).toBe(blend.snapRTs[slot].textures[1])
    expect(blend.accumUniforms.tHistGuide.value.type).toBe(THREE.UnsignedByteType)
    expect(blend.accumUniforms.tNormal.value).toBe(deferred.gNormal)
    expect(blend.lighting).toBe(blend.histRTs[1].texture)
    blend.resetHistory()
    expect(blend.hasFrame).toBe(false)
  })

  it('runs no traced passes while disabled (raster A/B)', () => {
    blend.enabled = false
    deferred.renderer.setRenderTarget.mockClear()
    blend.render(deferred)
    expect(deferred.renderer.setRenderTarget).not.toHaveBeenCalledWith(deferred.litRT)
  })

  it('reconstructs the lighting map without overwriting the raster target', () => {
    const data = new Uint16Array(160 * 90 * 4)
    blend.reserve()
    blend.render(deferred)
    blend.accept(blend.takeCaptured().slot, data, 160, 90)
    deferred.renderer.setRenderTarget.mockClear()
    blend.render(deferred)
    expect(blend.lighting).toBeTruthy()
    expect(deferred.renderer.setRenderTarget).not.toHaveBeenCalledWith(deferred.litRT)
  })
})

describe('DeferredRenderer hook', () => {
  it('resolves the path-trace texture before lighting and clears it on detach', () => {
    const deferred = makeDeferred()
    // As DeferredRenderer.test.js does for full frames: target clears are
    // not under test here.
    vi.spyOn(deferred, '_clearRT').mockImplementation(() => {})
    const order = []
    const lighting = deferred._renderLighting.bind(deferred)
    deferred._renderLighting = () => {
      order.push('lighting')
      lighting()
    }
    deferred._renderExposure = () => order.push('exposure')
    deferred.gradeUniforms.autoExposure.value = 1
    const texture = new THREE.Texture()
    deferred.setPathTraceHook({ enabled: true, lighting: texture, render: (d) => order.push(d === deferred ? 'pathTrace' : 'wrong') })
    deferred.render(0)
    expect(order).toEqual(['pathTrace', 'lighting', 'exposure'])
    expect(deferred.lightUniforms.tPathLighting.value).toBe(texture)
    expect(deferred.lightUniforms.uPathMode.value).toBe(1)
    order.length = 0
    deferred.setPathTraceHook(null)
    expect(deferred.lightUniforms.tPathLighting.value).toBeNull()
    expect(deferred.lightUniforms.uPathMode.value).toBe(0)
    deferred.render(1)
    expect(order).toEqual(['lighting', 'exposure'])
    deferred.dispose()
  })
})

describe('streaming policy', () => {
  const base = {
    hasScene: true,
    key: 'k',
    sceneKey: 'k',
    floor: 0,
    sceneFloor: 0,
    eye: { x: 0, z: 0 },
    center: { x: 0, z: 0 },
    sameChunks: true,
    now: 10_000,
    lastBuildAt: 0,
  }
  it('rebuilds on a new level, floor, or leaving the gathered area', () => {
    expect(needsRebuild(base)).toBe(false)
    expect(needsRebuild({ ...base, hasScene: false })).toBe(true)
    expect(needsRebuild({ ...base, key: 'other' })).toBe(true)
    expect(needsRebuild({ ...base, floor: 1 })).toBe(true)
    expect(needsRebuild({ ...base, eye: { x: REBUILD_DISTANCE + 0.1, z: 0 } })).toBe(true)
    expect(needsRebuild({ ...base, eye: { x: REBUILD_DISTANCE - 0.1, z: 0 } })).toBe(false)
  })

  it('rate-limits rebuilds for streamed-in chunks', () => {
    expect(needsRebuild({ ...base, sameChunks: false, lastBuildAt: base.now - 200 })).toBe(false)
    expect(needsRebuild({ ...base, sameChunks: false, lastBuildAt: base.now - 2000 })).toBe(true)
  })

  it('keys the world by seed, level and family', () => {
    const state = { seed: 0, level: 2, mapFamily: 'hotel' }
    expect(worldKey(state, { seed: 3 })).not.toBe(worldKey(state, { seed: 4 }))
    expect(worldKey(state, { seed: 3 })).not.toBe(worldKey(state, { seed: 3, worldRevision: 2 }))
  })
})

// A stand-in for the tracer worker: records what the page posts.
class FakeWorker {
  constructor({ fail = null } = {}) {
    this.sent = []
    this.terminated = false
    this.fail = fail
  }
  postMessage(msg) {
    this.sent.push(msg)
    if (msg.type === 'init') {
      queueMicrotask(() =>
        this.reply(this.fail ? { type: 'error', message: this.fail } : { type: 'ready', info: { vendor: 'test' }, backend: 'megakernel' })
      )
    }
  }
  reply(msg) {
    this.onmessage?.({ data: msg })
  }
  of(type) {
    return this.sent.filter((m) => m.type === type)
  }
  terminate() {
    this.terminated = true
  }
}

describe('PathTraceRealtime (page side of the worker)', () => {
  const materials = createGBufferMaterials({ capabilities: { getMaxAnisotropy: () => 4 } })
  const geom = createGeometries()
  const { config } = worldConfigForFamily('office')
  const clear = [{ cx: 0, cy: 0, cz: 0, lx: HUB_CELL, lz: HUB_CELL, r: 1 }]
  const chunk = new Chunk(0, 0, 0, hashStr('review#1'), materials, geom, null, config, clear, null)

  function setup({ fail = null, ...options } = {}) {
    const deferred = makeDeferred()
    const camera = deferred.camera
    camera.position.set(SPAWN_WORLD, EYE_H, SPAWN_WORLD)
    camera.updateMatrixWorld(true)
    const engine = {
      deferred,
      camera,
      cm: { chunks: new Map([['0,0,0', chunk]]) },
      state: { seed: 1, level: 1, mapFamily: 'office', flashlightOn: false },
      controller: { floor: 0 },
      materials,
      _drsTargetFps: () => 60,
    }
    const worker = new FakeWorker({ fail })
    const rt = new PathTraceRealtime(engine, { createWorker: () => worker, ...options })
    return { rt, worker, engine, deferred, camera }
  }

  // One engine frame: the deferred render (its hook snapshots a reserved
  // slot), then the driver.
  const frame = (t, now) => {
    t.rt.blend.render(t.deferred)
    t.rt.afterRender(now)
  }

  it('starts the worker on the megakernel and hooks the blend in', async () => {
    const t = setup()
    await t.rt.init()
    expect(t.worker.of('init')[0].settings).toMatchObject({ maxBounces: 3, maxSamples: 512, clampIndirect: 3 })
    expect(t.rt.backend).toBe('megakernel')
    expect(t.deferred.pathTraceHook).toBe(t.rt.blend)
  })

  it('a failed start rejects init and never hooks the blend', async () => {
    const t = setup({ fail: 'No WebGPU adapter' })
    await expect(t.rt.init()).rejects.toThrow('No WebGPU adapter')
    expect(t.deferred.pathTraceHook).toBeNull()
  })

  it('mirrors the neighbourhood, then dispatches each snapshotted frame', async () => {
    const t = setup()
    await t.rt.init()
    frame(t, 0)
    // First frame: geometry, chunk, materials, then the scene, in that order.
    const order = t.worker.sent.map((m) => m.type).filter((x) => x !== 'geometry' && x !== 'texture')
    expect(order.slice(1, 4)).toEqual(['chunk', 'materials', 'scene'])
    const [scene] = t.worker.of('scene')
    expect(scene.chunks).toHaveLength(1)
    expect(scene.lights.length).toBeGreaterThan(0)
    expect(scene.flashlight).toBeNull()
    expect(t.worker.of('trace')).toHaveLength(0)
    frame(t, 16)
    const [job] = t.worker.of('trace')
    expect(job.width).toBe(160)
    expect(job.height).toBe(90)
    expect(job.camera.m).toEqual(Array.from(t.camera.matrixWorld.elements))
    expect(job.samples).toBeGreaterThanOrEqual(MIN_JOB_SAMPLES)
    expect(job.samples).toBeLessThanOrEqual(MAX_JOB_SAMPLES)
    t.worker.reply({ ...job, type: 'frame', data: new Uint16Array(160 * 90 * 4), continued: false, samples: 1, ms: 5 })
    expect(t.rt.blend.stats.accepted).toBe(1)
    expect(t.rt.blend.slots[job.slot].state).toBe('current')
  })

  it('stops tracing once a still view converges and resumes when the camera moves', async () => {
    const t = setup()
    await t.rt.init()
    frame(t, 0)
    frame(t, 16)
    const [job] = t.worker.of('trace')
    t.worker.reply({ ...job, type: 'frame', data: new Uint16Array(160 * 90 * 4), continued: true, samples: 512, ms: 5 })
    expect(t.rt.converged).toBe(true)
    const before = t.worker.of('trace').length
    for (let i = 2; i < 6; i++) frame(t, i * 16)
    // At most the job already reserved before the frame came back.
    expect(t.worker.of('trace').length - before).toBeLessThanOrEqual(1)
    expect(t.rt.blend.inFlight).toBe(0)
    t.camera.position.x += 0.5
    t.camera.updateMatrixWorld(true)
    frame(t, 100)
    expect(t.rt.converged).toBe(false)
    frame(t, 116)
    expect(t.worker.of('trace').at(-1).camera.m).toEqual(Array.from(t.camera.matrixWorld.elements))
  })

  it.each(['seed', 'restart', 'resize', 'toggle', 'reset'])('rejects a late frame or skip after %s', async (change) => {
    const t = setup()
    await t.rt.init()
    frame(t, 0)
    frame(t, 16)
    const old = t.worker.of('trace')[0]
    if (change === 'seed') t.engine.cm.seed = 31
    if (change === 'restart') t.engine.cm.worldRevision = 2
    if (change === 'resize') {
      t.deferred.gBuffer.width *= 2
      frame(t, 24)
      t.deferred.gBuffer.width /= 2
    }
    if (change === 'toggle') { t.rt.setEnabled(false); t.rt.setEnabled(true) }
    if (change === 'reset') t.rt.blend.resetHistory()
    // The new epoch can capture on its very first frame.
    frame(t, 32)
    const job = t.worker.of('trace').at(-1)
    expect(job.slot).toBe(old.slot)
    expect(job.epoch).not.toBe(old.epoch)
    const data = new Uint16Array(job.width * job.height * 4)
    t.worker.reply({ ...old, type: 'skipped' })
    t.worker.reply({ ...old, type: 'frame', data, samples: 512, ms: 5 })
    expect(t.rt.blend.inFlight).toBe(1)
    expect(t.rt.stats.frames).toBe(0)
    t.worker.reply({ ...job, type: 'frame', data, width: 1, samples: 512, ms: 5 })
    expect(t.rt.converged).toBe(false)
    expect(t.rt.blend.inFlight).toBe(0)
  })

  it('keeps the latest of two reversed replies', async () => {
    const t = setup()
    await t.rt.init()
    for (const now of [0, 16, 32]) frame(t, now)
    for (const job of t.worker.of('trace').reverse()) {
      t.worker.reply({ ...job, type: 'frame', data: new Uint16Array(job.width * job.height * 4), samples: 2, ms: 1 })
    }
    expect(t.rt.stats.frames).toBe(1)
    expect(t.rt.blend.inFlight).toBe(0)
  })

  it('never holds more than two jobs in flight', async () => {
    const t = setup()
    await t.rt.init()
    for (let i = 0; i < 10; i++) frame(t, i * 16)
    expect(t.worker.of('trace')).toHaveLength(2)
    expect(t.rt.blend.inFlight).toBe(2)
    const [a] = t.worker.of('trace')
    t.worker.reply({ ...a, type: 'skipped' })
    expect(t.rt.blend.inFlight).toBe(1)
  })

  it('sheds samples when frames run over budget and grows them back slowly', async () => {
    const t = setup()
    await t.rt.init()
    let now = 0
    for (let i = 0; i < 60; i++) frame(t, (now += 10))
    expect(t.rt.samples).toBe(MAX_JOB_SAMPLES)
    frame(t, (now += 40))
    expect(t.rt.samples).toBe(MAX_JOB_SAMPLES - 1)
    frame(t, (now += 10))
    expect(t.rt.samples).toBe(MAX_JOB_SAMPLES - 1)
  })

  it('keeps the realtime torch in deferred shading without resetting the worker', async () => {
    const t = setup()
    await t.rt.init()
    frame(t, 0)
    t.engine.state.flashlightOn = true
    frame(t, 16)
    expect(t.worker.of('lights')).toHaveLength(0)
    expect(t.worker.of('trace')[0].flash).toBeNull()
    t.rt.dispose()
  })

  it('matches the physical light calibration for Classic fixtures and the viewer beam', async () => {
    const run = async look => {
      const t = setup({ mode: 'viewer' })
      t.engine.state.flashlightOn = true
      t.deferred.setLook(look)
      await t.rt.init()
      frame(t, 0)
      const [scene] = t.worker.of('scene')
      t.rt.dispose()
      return [scene.lights[0].intensity, scene.flashlight.intensity]
    }
    expect(await run('classic')).toEqual(await run('semiRealistic'))
  })

  it('viewer traces the torch and rejects old lighting when it toggles', async () => {
    const t = setup({ mode: 'viewer' })
    await t.rt.init()
    frame(t, 0)
    frame(t, 8)
    const [old] = t.worker.of('trace')
    t.engine.state.flashlightOn = true
    t.worker.reply({ ...old, type: 'frame', data: new Uint16Array(old.width * old.height * 4), samples: 1, ms: 1 })
    expect(t.rt.stats.frames).toBe(0)
    frame(t, 16)
    const [lights] = t.worker.of('lights')
    expect(lights.flashlight.on).toBe(true)
    frame(t, 32)
    expect(t.worker.of('trace').at(-1).flash.position).toHaveLength(3)
  })

  it('uses one outstanding job at the higher viewer resolution and depth', async () => {
    const t = setup({ mode: 'viewer' })
    await t.rt.init()
    for (const now of [0, 16, 32, 48]) frame(t, now)
    expect(t.worker.of('init')[0].settings).toMatchObject({ maxBounces: 6, maxSamples: 2048 })
    expect(t.worker.of('trace')).toHaveLength(1)
    expect(t.worker.of('trace')[0]).toMatchObject({ width: 320, height: 180 })
    t.rt.dispose()
  })

  it('holds only a stationary viewer between replies and after presenting the last sample', async () => {
    const t = setup({ mode: 'viewer' })
    await t.rt.init()
    frame(t, 0)
    frame(t, 16)
    const reply = samples => {
      const job = t.worker.of('trace').at(-1)
      t.worker.reply({ ...job, type: 'frame', data: new Uint16Array(job.width * job.height * 4), samples, ms: 1 })
    }
    expect(t.rt.holdFrame).toBe(false)
    reply(1)
    frame(t, 32)
    expect(t.rt.holdFrame).toBe(true)
    reply(2048)
    expect(t.rt.holdFrame).toBe(false)
    frame(t, 48)
    expect(t.rt.holdFrame).toBe(true)
    t.engine.state.flashlightOn = true
    expect(t.rt.holdFrame).toBe(false)
    t.engine.state.flashlightOn = false
    t.camera.rotation.y += 0.25
    t.camera.updateMatrixWorld(true)
    expect(t.rt.holdFrame).toBe(false)
    frame(t, 64)
    expect(t.rt.blend.lighting).toBeNull()
    t.rt.dispose()
  })

  it('rebuilds a resident chunk whose detail changes in place', async () => {
    const t = setup()
    await t.rt.init()
    frame(t, 0)
    const old = chunk.renderDetail
    try {
      chunk.renderDetail = 'new'
      frame(t, 50)
      expect(t.worker.of('scene')).toHaveLength(1)
      frame(t, 1100)
      const scenes = t.worker.of('scene')
      expect(scenes).toHaveLength(2)
      expect(scenes[1].chunks).not.toEqual(scenes[0].chunks)
      const [prior] = t.worker.of('trace')
      const data = new Uint16Array(prior.width * prior.height * 4)
      t.worker.reply({ ...prior, type: 'frame', data, samples: 10, ms: 2 })
      expect(t.rt.blend.stats.accepted).toBe(0)
      expect(t.rt.blend.inFlight).toBe(1)
    } finally {
      chunk.renderDetail = old
      t.rt.dispose()
    }
  })

  it('reports stalled frames and clears the timeout when the player disables tracing', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const t = setup()
      await t.rt.init()
      t.rt.onLost = vi.fn()
      frame(t, 0)
      frame(t, 16)
      t.rt.setEnabled(false)
      vi.advanceTimersByTime(31_000)
      expect(t.rt.onLost).not.toHaveBeenCalled()
      t.rt.setEnabled(true)
      frame(t, 32)
      frame(t, 48)
      vi.advanceTimersByTime(31_000)
      expect(t.rt.onLost).toHaveBeenCalledWith('WebGPU frame timed out')
      t.rt.dispose()
    } finally {
      vi.useRealTimers()
    }
  })

  it('a worker error drops back to raster through onLost; dispose ends the worker', async () => {
    const t = setup()
    await t.rt.init()
    const lost = vi.fn()
    t.rt.onLost = lost
    t.worker.reply({ type: 'error', message: 'Device lost' })
    expect(lost).toHaveBeenCalledWith('Device lost')
    t.rt.dispose()
    expect(t.worker.terminated).toBe(true)
    expect(t.deferred.pathTraceHook).toBeNull()
  })
})
