import { GRAPHICS_KEYS, GRAPHICS_PRESETS, concretePreset } from '../core/graphics.js'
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
