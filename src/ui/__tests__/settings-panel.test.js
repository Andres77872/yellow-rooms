import { describe, expect, it, vi } from 'vitest'
import { SETTINGS_HTML, SettingsBlock } from '../settingsPanel.js'
import { starePrompt } from '../hud.js'
import { DEFAULTS } from '../../core/Settings.js'

// Node-env test on SettingsBlock.prototype.refresh with plain element fakes
// (the repo has no jsdom): every data-k control is a bag of properties.
function bareBlock() {
  const b = Object.create(SettingsBlock.prototype)
  b.el = new Proxy({}, { get: (t, k) => (t[k] ??= {}) })
  return b
}

const store = (over) => {
  const data = { ...DEFAULTS, ...over }
  return { get: (k) => data[k] }
}

it('keeps surface and atmosphere controls in sync with the active look and shaft pass', () => {
  const b = bareBlock()
  const saved = { volResolution: 'quarter', reflectionQuality: 'local', windowLight: true }
  b.refresh(store({ ...saved, look: 'classic', volQuality: 'off' }))
  expect(b.el.volRes.disabled).toBe(true)
  expect(b.el.reflections.disabled).toBe(true)
  expect(b.el.windowLight.checked).toBe(false)
  b.refresh(store({ ...saved, look: 'semiRealistic', volQuality: 'high' }))
  expect(b.el.volRes.disabled).toBe(false)
  expect(b.el.volRes.value).toBe('quarter')
  expect(b.el.reflections.value).toBe('local')
  expect(b.el.windowLight.checked).toBe(true)
})

it('explains unavailable controls and restores the stored preferences', () => {
  const { el, refresh } = bareBlock()
  for (const look of ['camcorder', 'classic', 'liminalPhoto', 'neutral', 'semiRealistic']) {
    for (const shadowQuality of ['low', 'medium', 'high', 'off', 'ultra']) {
      const values = { look, shadowQuality, motionBlur: true, cameraFx: true, fxaa: true, outline: true }
      refresh.call({ el }, store(values))
      expect(el.out.checked).toBe(look === 'classic')
      expect(el.fxaa.checked).toBe(look !== 'camcorder')
      expect(el.mblur.checked).toBe(look === 'camcorder' && !['low', 'off'].includes(shadowQuality))
      refresh.call({ el }, store({ ...values, cameraFx: false }))
      expect(el.mblur.disabled).toBe(true)
    }
  }
})

it('guides charging, near failure, failure, recovery and light depletion', () => {
  expect(starePrompt(0, true, 1)).toBe('')
  expect(starePrompt(0.4, true, 1)).toContain('briefly')
  expect(starePrompt(0.9, true, 1)).toContain('Look away')
  expect(starePrompt(1, true, 1)).toContain('failed')
  expect(starePrompt(0.4, false, 1)).toContain('fading')
  expect(starePrompt(0.4, false, 0)).toContain('empty')
})

describe('DYNAMIC RESOLUTION checkbox', () => {
  it('shows what runs: checked and locked under auto, even with the opt-in off', () => {
    const b = bareBlock()
    b.refresh(store({ preset: 'auto', dynamicRes: false }))
    expect(b.el.dynres.checked).toBe(true)
    expect(b.el.dynres.disabled).toBe(true)
    expect(b.el.dynres.title).toMatch(/AUTO/)
  })

  it('unchecked and locked under cinematic, even with the opt-in on', () => {
    const b = bareBlock()
    b.refresh(store({ preset: 'cinematic', dynamicRes: true }))
    expect(b.el.dynres.checked).toBe(false)
    expect(b.el.dynres.disabled).toBe(true)
  })

  it('follows the opt-in and is editable under any other preset', () => {
    const b = bareBlock()
    b.refresh(store({ preset: 'high', dynamicRes: true }))
    expect(b.el.dynres.checked).toBe(true)
    expect(b.el.dynres.disabled).toBe(false)
    b.refresh(store({ preset: 'custom', dynamicRes: false }))
    expect(b.el.dynres.checked).toBe(false)
    expect(b.el.dynres.disabled).toBe(false)
    expect(b.el.dynres.title).toBe('')
  })
})

describe('REDUCE FLICKER checkbox', () => {
  it('sits in the simple view, not behind ADVANCED', () => {
    const adv = SETTINGS_HTML.indexOf('data-k="adv"')
    const box = SETTINGS_HTML.indexOf('data-k="flicker"')
    expect(box).toBeGreaterThan(0)
    expect(box).toBeLessThan(adv)
    expect(SETTINGS_HTML).toMatch(/PHOTOSENSITIVITY/)
  })

  it('shows the stored value, checked by default', () => {
    const b = bareBlock()
    b.refresh(store({}))
    expect(b.el.flicker.checked).toBe(true)
    b.refresh(store({ reduceFlicker: false }))
    expect(b.el.flicker.checked).toBe(false)
  })

  it('reports edits as the reduceFlicker setting', () => {
    const els = {}
    const root = {
      querySelectorAll: () =>
        [...SETTINGS_HTML.matchAll(/data-k="([^"]+)"/g)].map(([, k]) => {
          const el = { dataset: { k }, listeners: {}, classList: { toggle: () => true } }
          el.addEventListener = (evt, fn) => (el.listeners[evt] = fn)
          el.setAttribute = () => {}
          els[k] = el
          return el
        }),
    }
    const onSetting = vi.fn()
    new SettingsBlock(root, { onSetting })
    els.flicker.checked = false
    els.flicker.listeners.change()
    expect(onSetting).toHaveBeenCalledWith('reduceFlicker', false)
  })
})

describe('WEBGPU PATH TRACER select (experimental)', () => {
  it('sits in its own EXPERIMENTAL group behind ADVANCED, OFF first', () => {
    const adv = SETTINGS_HTML.indexOf('data-k="adv"')
    const group = SETTINGS_HTML.indexOf('<div class="group">EXPERIMENTAL</div>')
    const box = SETTINGS_HTML.indexOf('data-k="pathTracer"')
    expect(group).toBeGreaterThan(adv)
    expect(box).toBeGreaterThan(group)
    const options = [...SETTINGS_HTML.slice(box).matchAll(/<option value="([^"]+)">/g)].slice(0, 3).map((m) => m[1])
    expect(options).toEqual(['off', 'viewer', 'realtime'])
  })

  it('shows OFF by default and follows the stored mode where WebGPU exists', () => {
    const b = bareBlock()
    b.refresh(store({}), { pathTracer: { ok: true, reason: '' } })
    expect(b.el.pathTracer.value).toBe('off')
    expect(b.el.pathTracer.disabled).toBe(false)
    expect(b.el.pathTracerRow.title).toMatch(/REALTIME/)
    b.refresh(store({ pathTracer: 'realtime' }), { pathTracer: { ok: true, reason: '' } })
    expect(b.el.pathTracer.value).toBe('realtime')
  })

  it('reads OFF, locked, and says why without WebGPU, keeping the stored mode', () => {
    const b = bareBlock()
    b.refresh(store({ pathTracer: 'realtime' }), { pathTracer: { ok: false, reason: 'WebGPU is not available in this browser' } })
    expect(b.el.pathTracer.value).toBe('off')
    expect(b.el.pathTracer.disabled).toBe(true)
    expect(b.el.pathTracerRow.title).toBe('Unavailable: WebGPU is not available in this browser')
  })

  it('explains the active mode, hardware errors and the separate tracing budget', () => {
    const b = bareBlock()
    b.refresh(store({}))
    expect(b.el.traceQualityRow.hidden).toBe(true)
    expect(b.el.traceQuality.disabled).toBe(true)
    b.refresh(store({ pathTracer: 'viewer', pathTraceQuality: 'performance' }))
    expect(b.el.traceQuality.value).toBe('performance')
    expect(b.el.traceQualityRow.hidden).toBe(false)
    expect(b.el.traceHelp.textContent).toMatch(/Press P to freeze/)
    b.refresh(store({ pathTracer: 'realtime' }), { pathTracer: { ok: true, error: 'Device lost' } })
    expect(b.el.traceHelp.textContent).toMatch(/Device lost.*retry/)
    expect(b.el.pathTracer.disabled).toBe(false)
    b.refresh(store({ pathTracer: 'viewer' }), { pathTracer: { ok: false, reason: 'Unavailable' } })
    expect(b.el.traceQualityRow.hidden).toBe(true)
    expect(b.el.traceHelp.hidden).toBe(true)
  })

  it('reports edits as the pathTracer setting', () => {
    const els = {}
    const root = {
      querySelectorAll: () =>
        [...SETTINGS_HTML.matchAll(/data-k="([^"]+)"/g)].map(([, k]) => {
          const el = { dataset: { k }, listeners: {}, classList: { toggle: () => true } }
          el.addEventListener = (evt, fn) => (el.listeners[evt] = fn)
          el.setAttribute = () => {}
          els[k] = el
          return el
        }),
    }
    const onSetting = vi.fn()
    new SettingsBlock(root, { onSetting })
    els.pathTracer.value = 'realtime'
    els.pathTracer.listeners.change()
    expect(onSetting).toHaveBeenCalledWith('pathTracer', 'realtime')
    els.traceQuality.value = 'quality'
    els.traceQuality.listeners.change()
    expect(onSetting).toHaveBeenCalledWith('pathTraceQuality', 'quality')
  })
})

describe('FRAME RATE LIMIT select', () => {
  it('sits in the simple GRAPHICS group, OFF first', () => {
    const adv = SETTINGS_HTML.indexOf('data-k="adv"')
    const box = SETTINGS_HTML.indexOf('data-k="fps"')
    expect(box).toBeGreaterThan(SETTINGS_HTML.indexOf('data-k="preset"'))
    expect(box).toBeLessThan(adv)
    const options = [...SETTINGS_HTML.slice(box).matchAll(/<option value="([^"]+)">([^<]+)</g)].slice(0, 4)
    expect(options.map((m) => m[1])).toEqual(['off', 'half', '30', '60'])
    expect(options.map((m) => m[2])).toEqual(['OFF', '½ REFRESH', '30 FPS', '60 FPS'])
  })

  it('shows the stored limit', () => {
    const b = bareBlock()
    b.refresh(store({}))
    expect(b.el.fps.value).toBe('60')
    b.refresh(store({ frameLimit: 'off' }))
    expect(b.el.fps.value).toBe('off')
  })

  it('reports numbers as numbers and the modes as strings', () => {
    const els = {}
    const root = {
      querySelectorAll: () =>
        [...SETTINGS_HTML.matchAll(/data-k="([^"]+)"/g)].map(([, k]) => {
          const el = { dataset: { k }, listeners: {}, classList: { toggle: () => true } }
          el.addEventListener = (evt, fn) => (el.listeners[evt] = fn)
          el.setAttribute = () => {}
          els[k] = el
          return el
        }),
    }
    const onSetting = vi.fn()
    new SettingsBlock(root, { onSetting })
    els.fps.value = '60'
    els.fps.listeners.change()
    expect(onSetting).toHaveBeenLastCalledWith('frameLimit', 60)
    els.fps.value = 'half'
    els.fps.listeners.change()
    expect(onSetting).toHaveBeenLastCalledWith('frameLimit', 'half')
  })
})

describe('FPS MONITOR select', () => {
  it('sits in the simple GRAPHICS group under the frame rate limit, OFF first', () => {
    const adv = SETTINGS_HTML.indexOf('data-k="adv"')
    const box = SETTINGS_HTML.indexOf('data-k="fpsMon"')
    expect(box).toBeGreaterThan(SETTINGS_HTML.indexOf('data-k="fps"'))
    expect(box).toBeLessThan(adv)
    const options = [...SETTINGS_HTML.slice(box).matchAll(/<option value="([^"]+)">([^<]+)</g)].slice(0, 3)
    expect(options.map((m) => m[1])).toEqual(['off', 'fps', 'stats'])
    expect(options.map((m) => m[2])).toEqual(['OFF', 'FPS', 'FPS + STATS'])
  })

  it('shows the stored mode', () => {
    const b = bareBlock()
    b.refresh(store({}))
    expect(b.el.fpsMon.value).toBe('off')
    b.refresh(store({ fpsMonitor: 'stats' }))
    expect(b.el.fpsMon.value).toBe('stats')
  })

  it('reports edits as the fpsMonitor setting', () => {
    const els = {}
    const root = {
      querySelectorAll: () =>
        [...SETTINGS_HTML.matchAll(/data-k="([^"]+)"/g)].map(([, k]) => {
          const el = { dataset: { k }, listeners: {}, classList: { toggle: () => true } }
          el.addEventListener = (evt, fn) => (el.listeners[evt] = fn)
          el.setAttribute = () => {}
          els[k] = el
          return el
        }),
    }
    const onSetting = vi.fn()
    new SettingsBlock(root, { onSetting })
    els.fpsMon.value = 'fps'
    els.fpsMon.listeners.change()
    expect(onSetting).toHaveBeenLastCalledWith('fpsMonitor', 'fps')
  })
})

describe('EXPERIMENTAL MAPS checkbox', () => {
  it('sits in the simple view, in its own MAPS group, never behind ADVANCED', () => {
    const adv = SETTINGS_HTML.indexOf('data-k="adv"')
    const box = SETTINGS_HTML.indexOf('data-k="expMaps"')
    expect(box).toBeGreaterThan(SETTINGS_HTML.indexOf('<div class="group">MAPS</div>'))
    expect(box).toBeLessThan(adv)
    expect(SETTINGS_HTML.slice(0, box)).toMatch(/EXPERIMENTAL MAPS <input type="checkbox" $/)
  })

  it('shows the stored opt-in', () => {
    const b = bareBlock()
    b.refresh(store({}))
    expect(b.el.expMaps.checked).toBe(false)
    b.refresh(store({ experimentalMaps: true }))
    expect(b.el.expMaps.checked).toBe(true)
  })

  it('reports edits as the experimentalMaps setting', () => {
    const els = {}
    const root = {
      querySelectorAll: () =>
        [...SETTINGS_HTML.matchAll(/data-k="([^"]+)"/g)].map(([, k]) => {
          const el = { dataset: { k }, listeners: {}, classList: { toggle: () => true } }
          el.addEventListener = (evt, fn) => (el.listeners[evt] = fn)
          el.setAttribute = () => {}
          els[k] = el
          return el
        }),
    }
    const onSetting = vi.fn()
    new SettingsBlock(root, { onSetting })
    els.expMaps.checked = true
    els.expMaps.listeners.change()
    expect(onSetting).toHaveBeenLastCalledWith('experimentalMaps', true)
  })
})
