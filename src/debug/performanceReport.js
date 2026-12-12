import { percentile } from '../render/PassTimer.js'
import { resourceEstimate } from '../render/resources.js'
import { cachedArt } from '../render/gbufferMaterials.js'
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
    const timing = game.deferred.timingEnabled
    if (gpu && !timing) game.deferred.setTiming(true)
    this.resetGpu = gpu && !timing
    game.deferred.timer?.resetSamples()
    this.snapshot(game)
  }

  snapshot(game) {
    this.memory = resourceEstimate(game.deferred, cachedArt(game.renderer))
    this.peak = Math.max(this.peak, this.memory.estimatedBytes)
  }

  frame(game, now, interval, submitted) {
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
    const row = { interval, gap, cpu: performance.now() - now, stream: stream?.ms,
      builds: stream?.built ?? 0, queue: cm.queue.length, age, pending: cm.lightGrid.pending,
      calls: submitted ? info.calls : null, triangles: submitted ? info.triangles : null }
    cm.lastStream = null
    this.start ??= now
    if (now - this.start < 5000 && this.first.length < WINDOW) this.first.push(row)
    this.rows[this.count++ % WINDOW] = row
    if (this.count % 60 === 1) this.snapshot(game)
  }

  finish(game) {
    this.snapshot(game)
    const gpu = game.deferred.timer?.export() ?? null
    if (this.resetGpu) game.deferred.setTiming(false)
    game.cm.lastStream = null
    return {
      totalCallbacks: this.count, window: WINDOW, all: summarize(this.rows),
      building: summarize(this.rows.filter(r => r.builds)), firstFiveSeconds: summarize(this.first),
      coldBakeMs: distribution(recentBakes(this.sinceBake)), coldBakeCount: bakeStats.count - this.sinceBake,
      gpu, memory: this.memory, sampledPeakBytes: this.peak, rendererCounts: { ...game.renderer.info.memory },
      flashlight: { ...game.deferred.flashShadow?.stats }, tiles: tileCache.stats(), entry: game.lastEntry,
    }
  }
}
