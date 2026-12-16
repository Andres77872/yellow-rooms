import { dynamicResEnabled } from '../core/Settings.js'
import { computeEffectivePixelRatio, MAX_DPR, IS_TOUCH } from '../core/device.js'
import { GRAPHICS_PRESETS } from '../core/graphics.js'
import { DynamicResolution, drsCeiling } from '../render/DynamicResolution.js'
import { FrameGpuTimer } from '../render/PassTimer.js'
import {
  BENCH_VERSION, PRESET_COST_WEIGHT, choosePreset, classifyRenderer, defaultPresetForClass,
  loadGpuProfile, readRendererString, rendererKeyHash, saveGpuProfile, summarizeBenchmark,
  toScore, viewportMegapixels,
} from '../render/gpuProfile.js'

const WARMUP_MS = 2000
const CALIBRATION_FRAMES = 90

export function targetRate(limit, hz) {
  if (limit === 'half') return hz / 2
  return typeof limit === 'number' ? Math.min(hz, limit) : hz
}

// All scales are relative to the post-DPR, pixel-budgeted viewport. Never
// persist temporary resolution changes or rewrite a player's custom preset.
export class FrameBudget {
  constructor(renderer) {
    const gl = renderer.getContext()
    const name = readRendererString(gl)
    this.cls = classifyRenderer(name, { mobile: IS_TOUCH })
    this.key = rendererKeyHash(name)
    this.timer = new FrameGpuTimer(gl)
    this.drs = new DynamicResolution()
    this.hz = 60
    this.refresh = []
    this.samples = []
    try { this.storage = globalThis.localStorage } catch { /* storage disabled */ }
    this.score = loadGpuProfile(this.storage, this.key)?.score
    this.tier = this.cls === 'discrete' ? 'ultra' : defaultPresetForClass(this.cls)
  }

  configure(settings, width, height, dpr) {
    const ratio = scale => computeEffectivePixelRatio(width, height, dpr, MAX_DPR, scale)
    this.native = ratio(1)
    this.viewport = viewportMegapixels(width, height, id => this.native *
      drsCeiling(ratio(GRAPHICS_PRESETS[id].renderScale), this.native))
    this.limit = settings.get('frameLimit')
    this.auto = settings.get('preset') === 'auto'
    if (this.auto) {
      this.tier = this.choose()
      Object.assign(settings.data, GRAPHICS_PRESETS[this.tier])
    }
    this.dynamic = dynamicResEnabled(settings)
    this.fixed = ratio(settings.get('renderScale'))
    const ceiling = drsCeiling(this.fixed, this.native)
    const changed = this.drs.ceiling !== ceiling || width !== this.width || height !== this.height
    this.width = width
    this.height = height
    this.drs.configure({ ceiling, nativeLines: height * this.native,
      targetFps: targetRate(this.limit, this.hz), displayHz: this.hz })
    if (changed) this.reset(true)
    return this.dynamic ? this.native * this.drs.scale : this.fixed
  }

  choose() {
    if (!this.score) return this.tier
    return choosePreset({ score: this.score, cls: this.cls, viewportMP: this.viewport,
      targetFps: targetRate(this.limit, this.hz), deviceMemory: globalThis.navigator?.deviceMemory }).preset
  }

  reset(toCeiling = false) {
    this.last = this.lastCallback = null
    this.refresh.length = 0
    this.warm = performance.now() + WARMUP_MS
    this.drs.reset(performance.now(), { toCeiling })
    this.timer.dispose()
  }

  // Observe callbacks including skipped frames, so a 30 fps cap on a 60 Hz
  // display cannot be mistaken for the actual display refresh rate.
  callback(now) {
    const dt = now - this.lastCallback
    if (this.lastCallback != null && dt > 2 && dt < 40) {
      this.refresh.push(dt)
      if (this.refresh.length === 60) {
        this.refresh.sort((a, b) => a - b)
        const hz = Math.max(30, Math.min(240, Math.round(1000 / this.refresh[6])))
        if (Math.abs(hz - this.hz) > 3) {
          this.hz = hz
          this.drs.configure({ displayHz: hz, targetFps: targetRate(this.limit, hz) })
        }
        this.refresh.length = 0
      }
    }
    this.lastCallback = now
  }

  sample(now, pixels, tension, hitch) {
    const intervalMs = this.last == null ? null : now - this.last
    this.last = now
    const gpu = this.timer.supported
    const ms = gpu ? this.timer.poll() : intervalMs
    this.gpuMs = gpu ? ms : null
    if (!this.dynamic || ms == null || !intervalMs || intervalMs > 250 || hitch) return false
    // Persist only true GPU times. rAF includes idle and host work.
    if (this.auto && gpu && !this.score && now >= this.warm && ms > 0 && ms < 250 && pixels > 0) {
      this.samples.push(toScore(ms / PRESET_COST_WEIGHT[this.tier], pixels / 1e6))
      if (this.samples.length === CALIBRATION_FRAMES) {
        this.score = summarizeBenchmark(this.samples).median
        this.samples.length = 0
        const preset = this.choose()
        saveGpuProfile(this.storage, { key: this.key, cls: this.cls, score: this.score, preset, benchVersion: BENCH_VERSION })
        if (preset !== this.tier) return true
      }
    }
    return this.drs.sample(ms, { now, gpu, intervalMs, tension }) !== null
  }
}
