import { percentile } from '../render/PassTimer.js'
import { WORLD_GEN_VERSION } from '../world/constants.js'
import { REVISION } from 'three'
import { resourceEstimate, geometryBytes, TargetHistory } from '../render/resources.js'
import { artStats, cachedArt } from '../render/gbufferMaterials.js'
import { bakeStats, recentBakes, tileCache } from '../world/tiles/tileCache.js'

export function distribution(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b)
  return { count: sorted.length, p50: percentile(sorted, 0.5), p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99), max: sorted.at(-1) ?? null }
}

const WINDOW = 1200
function summarize(rows) {
  const sample = key => distribution(rows.map(r => r[key]))
  return { callbackMs: sample('interval'), submissionIntervalMs: sample('gap'), cpuMs: sample('cpu'),
    simulationMs: sample('simulation'), submitMs: sample('submit'), gridSyncMs: sample('sync'),
    planningMs: sample('planning'), buildMs: sample('build'), mountMs: sample('mount'),
    haloMs: sample('halo'), unloadMs: sample('unload'), gridMs: sample('grid'), idleBakeMs: sample('idle'),
    streamMs: sample('stream'), oldestMs: sample('age'), queue: sample('queue'),
    calls: sample('calls'), triangles: sample('triangles'), lightingJobs: sample('pending') }
}

// Only attached by startMeasurements. No pixel or GPU buffer readbacks.
export class PerformanceReport {
  constructor(game, gpu) {
    this.rows = []
    this.first = []
    this.count = 0
    this.requests = new WeakMap()
    this.sinceBake = bakeStats.count
    this.peak = 0
    this.history = new TargetHistory()
    this.startSettings = { ...game.settings?.data }
    this.bakeCount = bakeStats.count
    game.deferred.measureCpu = true
    const timing = game.deferred.timingEnabled
    if (gpu && !timing) game.deferred.setTiming(true)
    this.resetGpu = gpu && !timing
    game.deferred.timer?.resetSamples()
    this.snapshot(game)
  }

  snapshot(game) {
    this.memory = resourceEstimate(game.deferred, cachedArt(game.renderer))
    this.history.observe(this.memory, this.count)
    this.peak = Math.max(this.peak, this.memory.estimatedBytes)
  }

  frame(game, now, interval, submitted, simulation, submit, source = 'raster') {
    const cm = game.cm
    const info = game.renderer.info.render
    const stream = cm.lastStream
    let age = 0
    for (const req of cm.queue) {
      if (!this.requests.has(req)) this.requests.set(req, now)
      age = Math.max(age, now - this.requests.get(req))
    }
    const gap = submitted && this.lastDraw != null ? now - this.lastDraw : null
    if (submitted) this.lastDraw = now
    const raster = submitted && source === 'raster'
    const row = { ...stream, interval, gap, simulation, submit, source, submitted, sync: raster ? game.deferred.syncMs : null,
      cpu: performance.now() - now, stream: stream?.ms, cold: bakeStats.count > this.bakeCount,
      builds: stream?.built ?? 0, queue: cm.queue.length, age, pending: cm.lightGrid.pending,
      calls: raster ? info.calls : null, triangles: raster ? info.triangles : null }
    this.bakeCount = bakeStats.count
    cm.lastStream = null
    this.start ??= now
    if (now - this.start < 5000 && this.first.length < WINDOW) this.first.push(row)
    this.rows[this.count++ % WINDOW] = row
    if (this.count % 60 === 1) this.snapshot(game)
  }

  finish(game) {
    this.snapshot(game)
    game.deferred.measureCpu = false
    const gpu = game.deferred.timer?.export() ?? null
    if (this.resetGpu) game.deferred.setTiming(false)
    game.cm.lastStream = null
    return {
      version: 2, generator: WORLD_GEN_VERSION, three: REVISION,
      world: { family: game.state?.mapFamily, seed: game.state?.seedText, level: game.state?.level },
      renderer: { class: game.gpu?.cls, tier: game.gpu?.autoPreset, ratio: game.renderer.getPixelRatio?.(),
        width: game.deferred.gBuffer?.width, height: game.deferred.gBuffer?.height,
        settingsStart: this.startSettings, settingsEnd: { ...game.settings?.data } },
      targetChanges: this.history.changes, buffers: geometryBytes(game.scene), art: artStats(game.renderer),
      coldFrames: summarize(this.rows.filter(r => r.cold)),
      submitted: this.rows.filter(r => r.submitted).length,
      viewerCallbacks: this.rows.filter(r => r.source === 'viewer').length,
      totalCallbacks: this.count, window: WINDOW, all: summarize(this.rows),
      building: summarize(this.rows.filter(r => r.builds)), firstFiveSeconds: summarize(this.first),
      coldBakeMs: distribution(recentBakes(this.sinceBake)), coldBakeCount: bakeStats.count - this.sinceBake,
      gpu, memory: this.memory, sampledPeakBytes: this.peak, rendererCounts: { ...game.renderer.info.memory },
      flashlight: { ...game.deferred.flashShadow?.stats }, tiles: tileCache.stats(), entry: game.lastEntry,
    }
  }
}
