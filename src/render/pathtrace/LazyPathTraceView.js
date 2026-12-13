import { Phase } from '../../core/GameState.js'
import { isEditableFocused } from '../../core/input.js'
import { PATH_TRACER_MODES, PATH_TRACE_QUALITY } from '../../core/Settings.js'
import { webgpuAvailability } from './webgpuSupport.js'

const loadSession = () => import('./PathTraceRealtime.js')
export const PATH_TRACE_KEY = 'KeyP'
const START_TIMEOUT_MS = 20_000
const NOTICE_MS = 4000
const STAGES = {
  starting: 'Starting WebGPU…',
  building: 'Preparing rooms…',
  compiling: 'Compiling shaders…',
  rendering: 'Tracing light…',
}

// The only tracer code in the game loop. Both modes share one lazy driver,
// one presentation path and one failure boundary. No adapter probe at boot.
export class LazyPathTraceView {
  constructor(engine, { load = loadSession, availability } = {}) {
    this.engine = engine
    this._load = load
    this.availability = availability ?? webgpuAvailability({ touch: !!engine.touch })
    this.mode = 'off'
    this.quality = 'balanced'
    this.error = ''
    this.active = false
    this.session = null
    this._raster = false
    this._starting = false
    this._generation = 0
    this._disposed = false
    this._onKeyDown = this._onKeyDown.bind(this)
  }

  get enabled() {
    return !this._disposed && this.mode !== 'off' && this.availability.ok
  }

  get live() {
    return this.active && !!this.session?.blend.hasFrame && this.engine.deferred.lightUniforms.uPathMode.value === 2
  }

  get holdFrame() {
    return this.live && this.session.holdFrame
  }

  get realtime() {
    return this.mode === 'realtime' && !this._starting ? this.session : null
  }

  setMode(mode) {
    const next = PATH_TRACER_MODES.includes(mode) ? mode : 'off'
    if (this._disposed || next === this.mode) return
    this._stop()
    this.mode = next
    this._raster = false
    this._clearError()
    globalThis.removeEventListener?.('keydown', this._onKeyDown)
    if (this.enabled) globalThis.addEventListener?.('keydown', this._onKeyDown)
  }

  setQuality(value) {
    const next = PATH_TRACE_QUALITY.includes(value) ? value : 'balanced'
    if (this.quality === next) return
    this.quality = next
    this._clearError()
    if (!this.session && !this._starting) return
    const reopen = this.active
    this._stop()
    if (reopen) this.open()
  }

  _canRun(phase) {
    const e = this.engine
    return phase === Phase.PLAYING && !e.debugMode?.active && !e.captureFrozen &&
      !e._recording && !e._loading && !e._graphicsState
  }

  _onKeyDown(event) {
    if (event.code !== PATH_TRACE_KEY || event.repeat || event.defaultPrevented ||
        event.ctrlKey || event.metaKey || event.altKey || isEditableFocused()) return
    if (this.toggle()) event.preventDefault?.()
  }

  toggle() {
    if (!this.enabled || !this._canRun(this.engine.state.phase)) return false
    if (this.mode === 'viewer') {
      if (!this.active) return this.open()
      this.close()
    } else if (this.error) {
      this._clearError()
      this._raster = false
      this._start()
    } else {
      this._raster = !this._raster
      if (this._starting) this._stop()
      this.session?.setEnabled(!this._raster)
      this._announced = false
      if (this._raster) this._notice('Raster lighting', 'P to trace again', NOTICE_MS)
      else this._notice('Realtime', 'Tracing light…')
    }
    return true
  }

  open() {
    if (!this.enabled || this.active || this.mode !== 'viewer' || !this._canRun(this.engine.state.phase)) return false
    this.active = true
    this._clearError()
    this._start()
    return true
  }

  close() {
    if (this.active) this._stop()
  }

  // Run before simulation, even on frames the display cap skips.
  update(phase) {
    if (!this.enabled) return
    if (this._canRun(phase)) {
      if (this.realtime && !this._raster && !this.realtime.enabled) this.realtime.setEnabled(true)
      return
    }
    const leaving = phase !== Phase.PAUSED && phase !== Phase.PLAYING
    if (leaving) this._raster = false
    if (this.active || this._starting || (this.session && leaving)) {
      this._stop()
    } else if (this.session?.enabled) {
      this.session.setEnabled(false)
    }
    if (this._label) this._clearNotice()
  }

  afterRender(now, phase) {
    if (!this.enabled || this.error || this._raster || !this._canRun(phase) || this._starting) return
    if (this.mode === 'viewer' && !this.active) return
    if (!this.session) {
      this._start()
      return
    }
    try {
      this.session.afterRender(now)
      this._progress()
    } catch (err) {
      this._fail(err)
    }
  }

  async _start() {
    const generation = ++this._generation
    this._starting = true
    this._announced = false
    this._notice(this.active ? 'Viewer' : 'Realtime', STAGES.starting)
    this._startTimer = setTimeout(() => this._fail(new Error('WebGPU start timed out')), START_TIMEOUT_MS)
    try {
      const { PathTraceRealtime } = await this._load()
      if (generation !== this._generation) return
      const driver = new PathTraceRealtime(this.engine, { mode: this.mode, quality: this.quality })
      // Own the worker before awaiting ready, so OFF can immediately
      // terminate a slow adapter request or a hung startup.
      this.session = driver
      driver.onLost = (message) => {
        if (generation === this._generation) this._fail(new Error(message))
      }
      await driver.init()
      if (generation !== this._generation) return
      clearTimeout(this._startTimer)
      this._starting = false
      this._progress()
    } catch (err) {
      if (generation === this._generation) this._fail(err)
    }
  }

  _progress() {
    const { stats, profile, blend } = this.session
    if (!this.active && this._announced) return
    const title = this.active ? 'Viewer' : 'Realtime'
    if (!blend.hasFrame || !this.engine.deferred.lightUniforms.uPathMode.value) {
      this._notice(title, STAGES[stats.stage] ?? STAGES.rendering)
    } else if (this.active) {
      const samples = stats.converged ? 'Complete' : stats.samples ? `${stats.samples} / ${profile.maxSamples} spp` : 'Refining…'
      this._notice(title, `${stats.traceWidth} × ${stats.traceHeight} · ${samples}`, 0, stats.samples / profile.maxSamples)
    } else {
      this._announced = true
      this._notice('Realtime', 'P to compare', NOTICE_MS)
    }
  }

  _clearError() {
    if (!this.error) return
    this.error = ''
    this._clearNotice()
    this.engine.ui?.setPathTracerSupport?.(this.availability)
  }

  _fail(err) {
    this._stop()
    this.error = err?.message || 'WebGPU operation failed'
    console.error('Experimental WebGPU path tracer failed', err)
    const reason = this.error.split('\n')[0].slice(0, 100)
    this.engine.ui?.setPathTracerSupport?.({ ...this.availability, error: reason })
    this._notice('Using raster lighting', `${reason} · P to retry`, 6500)
  }

  _stop() {
    this._generation++
    clearTimeout(this._startTimer)
    this._starting = false
    // A held viewer frame can span many display intervals. Do not
    // penalize the first dynamic-resolution sample after closing it.
    if (this.active) this.engine._hitch = true
    this.active = false
    this.session?.dispose()
    this.session = null
    this._clearNotice()
  }

  _notice(title, detail, duration = 0, progress = null) {
    const doc = globalThis.document
    if (!doc?.createElement) return
    if (!this._label) {
      const el = doc.createElement('div')
      el.dataset.pathTracerLabel = ''
      el.innerHTML = '<strong role="status"></strong><span></span><kbd>P · Return</kbd><progress max="1" aria-label="Path tracing progress"></progress>'
      const root = this.engine.ui?.root ?? doc.body
      root.appendChild(el)
      this._label = el
    }
    const [heading, text, key, bar] = this._label.children
    if (heading.textContent !== title) heading.textContent = title
    if (text.textContent !== detail) text.textContent = detail
    if (key.hidden === this.active) key.hidden = !this.active
    if (bar.hidden === this.active) bar.hidden = !this.active
    if (progress == null) bar.removeAttribute('value')
    else if (!bar.hasAttribute('value') || bar.value !== progress) bar.value = progress
    clearTimeout(this._noticeTimer)
    if (duration) this._noticeTimer = setTimeout(() => this._clearNotice(), duration)
  }

  _clearNotice() {
    clearTimeout(this._noticeTimer)
    this._label?.remove()
    this._label = null
  }

  dispose() {
    if (this._disposed) return
    this._disposed = true
    globalThis.removeEventListener?.('keydown', this._onKeyDown)
    this._stop()
  }
}
