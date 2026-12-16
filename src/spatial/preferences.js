import { GRAPHICS_KEYS, GRAPHICS_PRESETS, concretePreset } from '../core/graphics.js'
import { classifyRenderer, defaultPresetForClass, readRendererString } from '../render/gpuProfile.js'
import { IS_TOUCH } from '../core/device.js'

// The input, volume and accessibility settings are shared with the classic
// game. Hide controls specific to its grid renderer and optional WebGPU path.
export function configure(ui, settings, renderer) {
  const adapter = readRendererString(renderer.getContext())
  const device = classifyRenderer(adapter, { mobile: IS_TOUCH })
  const tier = device === 'discrete' ? 'ultra' : defaultPresetForClass(device)
  if (settings.get('preset') === 'auto') Object.assign(settings.data, GRAPHICS_PRESETS[tier])
  ui.setAutoPreset(tier)
  const unused = [
    'worldDetail',
    'surfaces',
    'decals',
    'expMaps',
    'pathTracerRow',
    'traceQualityRow',
    'traceHelp',
    'effective',
    'mblur',
    'out',
    'dynres',
  ]
  for (const panel of ui.root.querySelectorAll('.settings')) {
    // V2 uses the same controls in the title and pause menus.
    const explain = (key, title, name) => {
      const label = panel.querySelector('[data-k="' + key + '"]')?.closest('label')
      if (!label) return
      label.title = title
      if (name && label.firstChild?.nodeType === 3) label.firstChild.nodeValue = name + ' '
    }
    explain(
      'fxaa',
      'Cinematic combines multiple frames. Other presets soften visible edges with FXAA.',
      'ANTI-ALIASING',
    )
    explain('ao', 'High and Ultra also gather a short diffuse bounce on HDR displays.')
    explain('shadow', 'Adjusts the live shadow cache, indirect lighting and daylight resolution.')
    explain('windowLight', 'Project slats, grilles and window frames onto nearby surfaces.', 'WINDOW SHADOWS')
    explain(
      'reflections',
      'Local uses the room and nearby lights. High also reflects visible geometry and water. Opposed mirrors keep their own view.',
    )
    const hide = (element) => element?.style.setProperty('display', 'none', 'important')
    for (const id of unused) {
      const node = panel.querySelector('[data-k="' + id + '"]')
      hide(node?.closest('label') ?? node)
    }
    for (const node of panel.querySelectorAll('.reason, .group'))
      if (node.classList.contains('reason') || ['MAPS', 'EXPERIMENTAL'].includes(node.textContent.trim()))
        hide(node)
  }
  return tier
}

export function writeSetting(settings, auto, key, value) {
  if (key === 'preset') {
    const resolved = concretePreset(value, auto)
    settings.setMany({ ...(GRAPHICS_PRESETS[resolved] ?? {}), preset: value })
  } else if (GRAPHICS_KEYS.includes(key)) settings.setMany({ [key]: value, preset: 'custom' })
  else settings.set(key, value)
}
// A custom camera, resolution or audio setting must not silently
// lower the volume from Ultra to High. Derive the field from the shadow
// tier when the player has deliberately left the preset menu.
export function fieldTier(settings, automatic) {
  const { preset, shadowQuality } = settings
  if (preset === 'auto') return automatic
  if (preset === 'custom') return shadowQuality === 'off' ? 'low' : shadowQuality
  return preset
}
export function applyVisuals(view, s) {
  if (!view) return
  view.finish.configure(s)
  const quality = s.look === 'classic' ? 'off' : s.reflectionQuality
  view.common.windowShadows.value = s.look !== 'classic' && s.windowLight !== false
  view.common.opticalQuality.value = { off: 0, local: 1, high: 2 }[quality] ?? 1
  view.mirrorScale = quality === 'high' ? (s.preset === 'cinematic' ? 0.86 : 0.58) : 0
  if (view.mirrors) {
    const canvas = view.renderer.domElement
    view.mirrors.resize(
      canvas.width,
      canvas.height,
      s.preset === 'cinematic' ? 0.72 : [0.25, 0.38, 0.52][view.common.opticalQuality.value],
    )
  }
  view.sun?.quality(s.preset === 'cinematic' ? 'cinematic' : s.shadowQuality)
  view.freezeDecor = !s.cameraFx
  view.lamps.quality(s.shadowQuality, s.flashShadowQuality, s.preset === 'cinematic')
}
