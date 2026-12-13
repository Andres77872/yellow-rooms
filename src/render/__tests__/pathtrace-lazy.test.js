import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { LazyPathTraceView, PATH_TRACE_KEY } from '../pathtrace/LazyPathTraceView.js'
import { TRACER_DEVICE_LIMITS, requestTracerAdapter, webgpuAvailability } from '../pathtrace/webgpuSupport.js'
import { Phase } from '../../core/GameState.js'

// The experimental WebGPU path tracer's boot-graph shell. It must stay
// inert (no module load, no key capture) until the option is switched on,
// freeze the world from the key press on, and fall back cleanly on failure.

let keyListeners

function press(code = PATH_TRACE_KEY, extra = {}) {
  const event = { code, preventDefault: vi.fn(), ...extra }
  for (const listener of [...keyListeners]) listener(event)
  return event
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0))
const ok = { ok: true, reason: '' }

function setup({ availability = ok, init, load } = {}) {
  const instances = []
  const engine = {
    state: { phase: Phase.PLAYING },
    deferred: { lightUniforms: { uPathMode: { value: 2 } } },
    debugMode: { active: false },
  }
  const loader = load ?? vi.fn(async () => ({
    PathTraceRealtime: class {
      constructor(owner, options) {
        this.engine = owner
        this.options = options
        this.enabled = true
        this.stats = { stage: 'building', samples: 2 }
        this.profile = { maxSamples: 2048 }
        this.blend = { hasFrame: false }
        this.init = init ?? vi.fn(async () => {})
        this.setEnabled = vi.fn(on => { this.enabled = on })
        this.afterRender = vi.fn()
        this.dispose = vi.fn()
        instances.push(this)
      }
    },
  }))
  const pt = new LazyPathTraceView(engine, { load: loader, availability })
  return { engine, pt, instances, loader }
}

beforeEach(() => {
  keyListeners = new Set()
  vi.stubGlobal('addEventListener', (type, listener) => {
    if (type === 'keydown') keyListeners.add(listener)
  })
  vi.stubGlobal('removeEventListener', (type, listener) => {
    if (type === 'keydown') keyListeners.delete(listener)
  })
  vi.stubGlobal('document', undefined)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('LazyPathTraceView', () => {
  it('has no listener, load or job while off or unsupported', () => {
    for (const availability of [ok, { ok: false, reason: 'No WebGPU' }]) {
      const { pt, loader } = setup({ availability })
      if (!availability.ok) pt.setMode('realtime')
      pt.afterRender(1, Phase.PLAYING)
      expect(keyListeners.size).toBe(0)
      expect(press().preventDefault).not.toHaveBeenCalled()
      expect(pt.enabled).toBe(false)
      expect(pt.active).toBe(false)
      expect(loader).not.toHaveBeenCalled()
    }
  })

  it('freezes on P but waits for a presented frame before claiming a live viewer', async () => {
    const { pt, engine, instances, loader } = setup()
    pt.setMode('viewer')
    pt.afterRender(0, Phase.PLAYING)
    expect(loader).not.toHaveBeenCalled()
    expect(press().preventDefault).toHaveBeenCalledOnce()
    expect(pt.active).toBe(true)
    expect(pt.live).toBe(false)
    await flush()
    const [view] = instances
    expect(view.init).toHaveBeenCalledOnce()
    expect(view.engine).toBe(engine)
    expect(view.options).toEqual({ mode: 'viewer', quality: 'balanced' })
    pt.afterRender(12, Phase.PLAYING)
    expect(view.afterRender).toHaveBeenCalledWith(12)
    expect(pt.live).toBe(false)
    view.blend.hasFrame = true
    expect(pt.live).toBe(true)
    press()
    expect(pt.active).toBe(false)
    expect(pt.live).toBe(false)
    expect(view.dispose).toHaveBeenCalledOnce()
    expect(pt.session).toBeNull()
    pt.dispose()
    expect(keyListeners.size).toBe(0)
  })

  it('respects menu, capture and debug ownership and browser shortcuts', () => {
    const { pt, engine, loader } = setup()
    pt.setMode('viewer')
    engine.state.phase = Phase.PAUSED
    expect(press().preventDefault).not.toHaveBeenCalled()
    engine.state.phase = Phase.PLAYING
    for (const flags of [{ repeat: true }, { ctrlKey: true }, { metaKey: true }, { defaultPrevented: true }]) {
      expect(press(PATH_TRACE_KEY, flags).preventDefault).not.toHaveBeenCalled()
    }
    engine.debugMode.active = true
    expect(pt.open()).toBe(false)
    engine.debugMode.active = false
    engine.captureFrozen = true
    expect(pt.open()).toBe(false)
    engine.captureFrozen = false
    vi.stubGlobal('document', { activeElement: { tagName: 'SELECT' } })
    expect(press().preventDefault).not.toHaveBeenCalled()
    expect(loader).not.toHaveBeenCalled()
  })

  it('ignores an import that arrives after cancellation and re-entry', async () => {
    const pending = Promise.withResolvers()
    const load = vi.fn().mockReturnValueOnce(pending.promise).mockReturnValueOnce(new Promise(() => {}))
    const { pt } = setup({ load })
    pt.setMode('viewer')
    pt.open()
    pt.close()
    pt.open()
    const stale = vi.fn()
    pending.resolve({ PathTraceRealtime: stale })
    await flush()
    expect(stale).not.toHaveBeenCalled()
    expect(pt.active).toBe(true)
    pt.dispose()
  })

  it.each(['off', 'pause', 'quality', 'dispose'])('cancels pending initialization immediately on %s', async (action) => {
    const pending = Promise.withResolvers()
    const { pt, instances } = setup({ init: () => pending.promise })
    pt.setMode('viewer')
    pt.open()
    await flush()
    if (action === 'off') pt.setMode('off')
    if (action === 'pause') pt.update(Phase.PAUSED)
    if (action === 'quality') pt.setQuality('performance')
    if (action === 'dispose') pt.dispose()
    expect(instances[0].dispose).toHaveBeenCalledOnce()
    pending.resolve()
    await flush()
    instances[0].onLost('late device loss')
    expect(pt.error).toBe('')
    if (action === 'quality') {
      expect(pt.session).toBe(instances[1])
      expect(pt.session.options.quality).toBe('performance')
    } else {
      expect(pt.session).toBeNull()
      expect(pt.active).toBe(false)
    }
    pt.dispose()
  })

  it('unfreezes on startup timeout even when the import never settles', () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { pt } = setup({ load: () => new Promise(() => {}) })
    pt.setMode('viewer')
    pt.open()
    vi.advanceTimersByTime(20_001)
    expect(pt.active).toBe(false)
    expect(pt.error).toMatch(/timed out/)
    pt.dispose()
  })

  it('drives realtime only during play, suspends on pause or P, and releases on return to title', async () => {
    const { pt, instances, loader } = setup()
    pt.setMode('realtime')
    pt.afterRender(0, Phase.TITLE)
    expect(loader).not.toHaveBeenCalled()
    pt.afterRender(1, Phase.PLAYING)
    pt.afterRender(2, Phase.PLAYING)
    await flush()
    expect(loader).toHaveBeenCalledOnce()
    const [rt] = instances
    expect(pt.realtime).toBe(rt)
    expect(pt.active).toBe(false)
    pt.afterRender(3, Phase.PLAYING)
    expect(rt.afterRender).toHaveBeenCalledWith(3)
    pt.update(Phase.PAUSED)
    expect(rt.enabled).toBe(false)
    pt.update(Phase.PLAYING)
    expect(rt.enabled).toBe(true)
    press()
    pt.update(Phase.PLAYING)
    pt.afterRender(4, Phase.PLAYING)
    expect(rt.enabled).toBe(false)
    expect(rt.afterRender).toHaveBeenCalledOnce()
    press()
    expect(rt.enabled).toBe(true)
    pt.update(Phase.TITLE)
    expect(rt.dispose).toHaveBeenCalledOnce()
    expect(pt.realtime).toBeNull()
  })

  it.each(['viewer', 'realtime'])('fails back to raster on startup, loss and synchronous failure in %s', async mode => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const init = vi.fn().mockRejectedValueOnce(new Error('No WebGPU adapter')).mockResolvedValue(undefined)
    const { pt, instances } = setup({ init })
    pt.setMode(mode)
    if (mode === 'viewer') pt.open()
    else pt.afterRender(0, Phase.PLAYING)
    await flush()
    expect(pt.error).toBe('No WebGPU adapter')
    expect(pt.active).toBe(false)
    expect(instances[0].dispose).toHaveBeenCalledOnce()
    for (let i = 0; i < 20; i++) pt.afterRender(i, Phase.PLAYING)
    expect(instances).toHaveLength(1)
    press()
    await flush()
    instances[1].onLost('Device lost')
    expect(pt.error).toBe('Device lost')
    expect(pt.active).toBe(false)
    expect(instances[1].dispose).toHaveBeenCalledOnce()
    press()
    await flush()
    instances[2].afterRender.mockImplementation(() => { throw new Error('Export failed') })
    pt.afterRender(70, Phase.PLAYING)
    expect(pt.session).toBeNull()
    expect(pt.active).toBe(false)
    expect(pt.error).toBe('Export failed')
    expect(log).toHaveBeenCalledTimes(3)
  })
})

describe('webgpuSupport', () => {
  it('needs navigator.gpu, a secure page and a desktop', () => {
    expect(webgpuAvailability({ nav: { gpu: {} }, secure: true, workers: true }).ok).toBe(true)
    expect(webgpuAvailability({ nav: { gpu: {} }, secure: true, workers: false }).ok).toBe(false)
    expect(webgpuAvailability({ nav: {}, secure: true })).toEqual({
      ok: false,
      reason: 'WebGPU is not available in this browser',
    })
    expect(webgpuAvailability({ nav: { gpu: {} }, secure: false }).ok).toBe(false)
    expect(webgpuAvailability({ nav: { gpu: {} }, secure: true, touch: true }).ok).toBe(false)
  })

  it('requests the adapter maxima for the tracer buffer limits', async () => {
    const adapter = {
      limits: { maxBufferSize: 4e9, maxStorageBufferBindingSize: 2e9, maxBindGroups: 4 },
      info: { vendor: 'v', architecture: 'a' },
    }
    const nav = { gpu: { requestAdapter: vi.fn(async () => adapter) } }
    const out = await requestTracerAdapter(nav)
    expect(nav.gpu.requestAdapter).toHaveBeenCalledWith({ powerPreference: 'high-performance' })
    expect(Object.keys(out.requiredLimits)).toEqual(TRACER_DEVICE_LIMITS)
    expect(out.requiredLimits).toEqual({ maxBufferSize: 4e9, maxStorageBufferBindingSize: 2e9 })
    expect(out.info).toEqual({ vendor: 'v', architecture: 'a', fallback: false })
  })

  it('fails loudly without an adapter', async () => {
    await expect(requestTracerAdapter({ gpu: { requestAdapter: async () => null } })).rejects.toThrow(
      'No WebGPU adapter'
    )
  })
})
