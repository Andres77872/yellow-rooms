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
      const values = { look, shadowQuality, cameraFx: true, fxaa: true }
      refresh.call({ el }, store(values))
      expect(el.fxaa.checked).toBe(look !== 'camcorder')
      expect(el.fxaa.disabled).toBe(look === 'camcorder')
    }
  }
})

it('says when anti-aliasing builds up over time', () => {
  const b = bareBlock()
  const note = (over, hdr = true) => {
    b.refresh(store({ look: 'liminalPhoto', fxaa: true, ...over }), { hdr })
    return /temporal while/.test(b.el.effective.textContent)
  }
  for (const preset of ['auto', 'high', 'custom']) expect(note({ preset, aoQuality: 'high' })).toBe(true)
  expect(note({ preset: 'cinematic', aoQuality: 'ultra' })).toBe(true)
  expect(note({ preset: 'medium', aoQuality: 'low' })).toBe(false)
  expect(note({ aoQuality: 'high', fxaa: false }) || note({ aoQuality: 'high', look: 'camcorder' })).toBe(false)
  expect(note({ aoQuality: 'high' }, false)).toBe(false)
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
