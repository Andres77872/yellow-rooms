import { IS_TOUCH } from './device.js'
export const PRESET_ORDER = ['low', 'medium', 'high', 'ultra', 'cinematic']
// 'auto' resolves per device (render/gpuProfile.js); 'custom' pins nothing.
export const PRESET_CHOICES = ['auto', ...PRESET_ORDER, 'custom']
export const TIER_ORDER = ['off', 'low', 'medium', 'high', 'ultra']
export const SHAFT_RESOLUTIONS = ['auto', 'half', 'quarter']
export const REFLECTION_QUALITY = ['off', 'local', 'high']
// Screen-space contact and horizon ray budgets used by spatial lighting.
export const SHADOW_TIERS = Object.freeze(Object.fromEntries(
  TIER_ORDER.map((id, i) => [id, { enabled: i > 0, contactSteps: [0, 8, 12, 16, 24][i] }]),
))
export const AO_TIERS = Object.freeze({
  off: { enabled: false, slices: 1, steps: 4, radius: 0.8 },
  low: { enabled: true, slices: 1, steps: 4, radius: 0.6 },
  medium: { enabled: true, slices: 2, steps: 4, radius: 0.8 },
  high: { enabled: true, slices: 2, steps: 6, radius: 0.8 },
  ultra: { enabled: true, slices: 3, steps: 6, radius: 1.0 },
})

// Preset -> the individual advanced settings it pins. Selecting a preset
// copies these into the Settings store (so the advanced controls show the
// truth); editing any advanced control afterwards flips the preset to
// 'custom' without touching the others.
export const GRAPHICS_PRESETS = Object.freeze({
  low: Object.freeze({
    renderScale: 0.75, aoQuality: 'off', shadowQuality: 'low',
    volResolution: 'auto', reflectionQuality: 'off', windowLight: true,
    flashShadowQuality: 'low', volQuality: 'off', bloom: true, fxaa: true,
  }),
  medium: Object.freeze({
    renderScale: 1, aoQuality: 'low', shadowQuality: 'medium',
    volResolution: 'auto', reflectionQuality: 'local', windowLight: true,
    flashShadowQuality: 'medium', volQuality: 'low', bloom: true, fxaa: true,
  }),
  high: Object.freeze({
    renderScale: 1, aoQuality: 'high', shadowQuality: 'high',
    volResolution: 'auto', reflectionQuality: 'high', windowLight: true,
    flashShadowQuality: 'high', volQuality: 'high', bloom: true, fxaa: true,
  }),
  ultra: Object.freeze({
    renderScale: 1, aoQuality: 'ultra', shadowQuality: 'ultra',
    volResolution: 'auto', reflectionQuality: 'high', windowLight: true,
    flashShadowQuality: 'ultra', volQuality: 'ultra', bloom: true, fxaa: true,
  }),
  cinematic: Object.freeze({
    renderScale: 1, aoQuality: 'ultra', shadowQuality: 'ultra',
    volResolution: 'half', reflectionQuality: 'high', windowLight: true,
    flashShadowQuality: 'ultra', volQuality: 'ultra', bloom: true, fxaa: true,
  }),
})

// The keys a preset owns (everything above). Engine uses this both to apply a
// preset and to know which setting edits should flip the preset to 'custom'.
export const GRAPHICS_KEYS = Object.freeze(Object.keys(GRAPHICS_PRESETS.high))

// The preset 'auto' stands for until the device is classified: phones ran
// the 'medium' tuning, desktops the 'high' one (DPR is clamped separately by
// device.js MAX_DPR).
export const AUTO_FALLBACK_PRESET = IS_TOUCH ? 'medium' : 'high'
// Fresh installs pick their preset per device (gpuProfile.js).
export const DEFAULT_PRESET = 'auto'

// Concrete preset name for a stored preset value ('auto' -> the device's
// resolved preset, falling back until the device has been classified).
export function concretePreset(preset, autoPreset = null) {
  if (preset === 'auto') return GRAPHICS_PRESETS[autoPreset] ? autoPreset : AUTO_FALLBACK_PRESET
  return GRAPHICS_PRESETS[preset] ? preset : null
}
