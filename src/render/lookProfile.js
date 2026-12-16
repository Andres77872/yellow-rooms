import { GRADE_HIGHLIGHT_TINT, GRADE_LEVELS, GRADE_SHADOW_TINT } from '../core/constants.js'

// Camera, grading, bloom and tape signal for the spatial renderer.
// Style IDs are persisted independently of the world generator version.
export const LOOK_SCHEMA_VERSION = 2

export const LOOK_CLASSIC = 'classic'
export const LOOK_SEMI_REALISTIC = 'semiRealistic'
export const LOOK_NEUTRAL = 'neutral'
export const LOOK_LIMINAL = 'liminalPhoto'
export const LOOK_CAMCORDER = 'camcorder'
export const LOOK_ORDER = Object.freeze([
  LOOK_SEMI_REALISTIC,
  LOOK_LIMINAL,
  LOOK_CAMCORDER,
  LOOK_CLASSIC,
  LOOK_NEUTRAL,
])
export const DEFAULT_LOOK = LOOK_SEMI_REALISTIC

export const SHADING_TOON = 'toon'
export const SHADING_PBR = 'pbr'
export const TONE_FILMIC = 'filmic' // the custom hue-preserving Narkowicz fit
export const TONE_AGX = 'agx'
export const TONE_NEUTRAL = 'neutral'
export const TONE_VIDEO = 'video' // camcorder knee + hard clip
export const TONE_MAPPERS = Object.freeze([TONE_FILMIC, TONE_AGX, TONE_NEUTRAL, TONE_VIDEO])
const IDENTITY3 = [1, 1, 1]
const BLUE_LIFT = [0.6, 0.7, 1.0] // the dusk-blue shadow lift (grade.js legacy constant)

function freezeDeep(o) {
  for (const v of Object.values(o)) if (v && typeof v === 'object') freezeDeep(v)
  return Object.freeze(o)
}

// Shared "off" blocks for looks that do not use a stretch feature.
const SIGNAL_OFF = {
  enabled: false,
  lumaLines: 330,
  chromaLines: 45,
  chromaDelay: 2,
  sharpen: 0,
  tapeNoise: 0,
  headSwitch: 0,
  dropouts: 0,
  ccdSmear: 0,
  native: 540,
}

export const LOOK_PROFILES = freezeDeep({
  [LOOK_CLASSIC]: {
    id: LOOK_CLASSIC,
    label: 'Classic',
    version: 2,
    shading: SHADING_TOON,
    toneMapper: TONE_FILMIC,
    posterize: GRADE_LEVELS, // 0 = explicit bypass (never a division)
    splitTone: 1,
    lift: 1,
    exposure: {
      auto: false,
      key: 0.16,
      minEv: -1,
      maxEv: 1,
      speedUp: 2.2,
      speedDown: 0.9,
      bias: 0,
      meterEmissive: 0, // weight of emissive pixels in the meter (0 = skipped)
      damping: 1, // spring damping ratio (with omega > 0)
      omega: 0, // 0 = the legacy first-order adaptation
      awbStrength: 0, // auto white balance (camera looks)
      awbSpeed: 0,
    },
    bloom: 1,
    bloomWide: 1,
    grain: 1, // x survival-driven grain
    sensorNoise: 0, // exposure-scaled noise (found-footage camera)
    camera: {
      tintStage: 'post', // family tint after the tone map (legacy)
      whiteBalance: IDENTITY3, // scene-linear, before the tone map
      satAbs: 1,
      highlightDesat: 0,
      knee: 0.8,
      whiteClip: 1,
      toe: 0,
      blackLevel: 0, // display pedestal (milky blacks)
      liftColor: BLUE_LIFT,
      splitShadow: GRADE_SHADOW_TINT,
      splitHigh: GRADE_HIGHLIGHT_TINT,
      lensK1: 0,
      lensK2: 0,
      caK: 0,
      vignetteBase: 0, // optical falloff (the survival vignette is separate)
      bloomTail: 0,
      // Emissive bloom input clamp in HDR units (0 = off). The panel's flat
      // face sits near PANEL_GLOW x panelGlow and its tube bands ~1.3x that,
      // so a clamp just above the flat level flattens the bands and the
      // glare keeps the panel's rectangle; above ~1.36x it never engages.
      bloomClamp: 0,
      halation: [1, 1, 1, 0], // rgb tint + strength on the wide/tail levels
    },
    signal: SIGNAL_OFF,
  },
  [LOOK_SEMI_REALISTIC]: {
    id: LOOK_SEMI_REALISTIC,
    label: 'Semi-realistic',
    version: 2,
    shading: SHADING_PBR,
    toneMapper: TONE_AGX,
    posterize: 0,
    splitTone: 0.4,
    lift: 0.25,
    exposure: {
      auto: true,
      key: 0.18,
      minEv: -0.8,
      maxEv: 1.7,
      speedUp: 2.4,
      speedDown: 0.85,
      bias: 0,
      meterEmissive: 0.1,
      damping: 1,
      omega: 0,
      awbStrength: 0,
      awbSpeed: 0,
    },
    bloom: 0.41,
    bloomWide: 0.22,
    grain: 0.6,
    sensorNoise: 0.18, // keep detail in dark passages; danger grain is independent
    camera: {
      tintStage: 'scene', // tubes clip toward white instead of tinted
      whiteBalance: IDENTITY3,
      satAbs: 1,
      highlightDesat: 0.5,
      knee: 0.8,
      whiteClip: 1,
      toe: 0,
      blackLevel: 0,
      liftColor: BLUE_LIFT,
      splitShadow: GRADE_SHADOW_TINT, // the cool split that matches the dusk ambient
      splitHigh: GRADE_HIGHLIGHT_TINT,
      lensK1: 0.01,
      lensK2: 0,
      caK: 0.02,
      vignetteBase: 0.1,
      bloomTail: 0.15,
      bloomClamp: 5.0, // 1.18 x the 2.5 panelGlow flat level
      halation: [1, 1, 1, 0],
    },
    signal: SIGNAL_OFF,
  },
  [LOOK_LIMINAL]: {
    id: LOOK_LIMINAL,
    label: 'Liminal photo',
    version: 2,
    shading: SHADING_PBR,
    toneMapper: TONE_AGX,
    posterize: 0,
    splitTone: 0,
    lift: 0.2,
    exposure: {
      auto: true,
      key: 0.2,
      minEv: -0.5,
      maxEv: 1.0,
      speedUp: 0.4,
      speedDown: 0.6,
      bias: 0,
      meterEmissive: 0.3,
      damping: 1,
      omega: 0,
      awbStrength: 0,
      awbSpeed: 0,
    },
    bloom: 0.5,
    bloomWide: 0.6,
    grain: 0.35,
    sensorNoise: 0.3,
    camera: {
      tintStage: 'scene',
      whiteBalance: [1.0, 1.05, 0.82],
      satAbs: 0.85,
      highlightDesat: 0.6,
      knee: 0.85,
      whiteClip: 0.98,
      toe: 0,
      blackLevel: 0.02,
      liftColor: [1.0, 0.98, 0.92],
      splitShadow: IDENTITY3,
      splitHigh: IDENTITY3,
      lensK1: 0.02,
      lensK2: 0,
      caK: 0.02,
      vignetteBase: 0.1,
      bloomTail: 0.3,
      bloomClamp: 5.6, // 1.1 x the 3.0 panelGlow flat level
      halation: [1.1, 0.95, 0.85, 0.12],
    },
    signal: SIGNAL_OFF,
  },
  [LOOK_CAMCORDER]: {
    id: LOOK_CAMCORDER,
    label: "Camcorder '96",
    version: 2,
    shading: SHADING_PBR,
    toneMapper: TONE_VIDEO,
    posterize: 0,
    splitTone: 0,
    lift: 0,
    exposure: {
      auto: true,
      key: 0.15,
      minEv: -2.0,
      maxEv: 2.5,
      speedUp: 1.4,
      speedDown: 3.2,
      bias: 0,
      meterEmissive: 0.8,
      damping: 0.55,
      omega: 4, // ~0.64 Hz hunting, far under the 3 Hz flash limit
      // Full strength in every normally lit room. The look was first tuned
      // while a normalisation bug scaled 0.5 down to about 0.25 at EV 0.
      awbStrength: 0.3,
      awbSpeed: 0.4,
    },
    bloom: 0.6,
    bloomWide: 0.9,
    grain: 0.2,
    sensorNoise: 1.4,
    camera: {
      tintStage: 'scene',
      whiteBalance: [1.08, 1.0, 0.8],
      satAbs: 0.78,
      highlightDesat: 0.9,
      knee: 0.78,
      whiteClip: 0.97,
      toe: 0.08,
      blackLevel: 0.05,
      liftColor: [1.0, 0.98, 0.9],
      splitShadow: IDENTITY3,
      splitHigh: IDENTITY3,
      lensK1: 0.04,
      lensK2: 0,
      caK: 0.06,
      vignetteBase: 0.28,
      bloomTail: 0.35,
      bloomClamp: 6.0, // ~1.0 x the 3.5 panelGlow flat level: a flat slab
      halation: [1, 1, 1, 0],
    },
    signal: {
      enabled: true,
      lumaLines: 330,
      chromaLines: 45,
      chromaDelay: 2,
      sharpen: 0.45,
      tapeNoise: 0.35,
      headSwitch: 0.6,
      dropouts: 0.1,
      ccdSmear: 0.05,
      native: 540,
    },
  },
  [LOOK_NEUTRAL]: {
    id: LOOK_NEUTRAL,
    label: 'Neutral reference',
    version: 2,
    shading: SHADING_PBR,
    toneMapper: TONE_NEUTRAL,
    posterize: 0,
    splitTone: 0,
    lift: 0,
    exposure: {
      auto: false,
      key: 0.2,
      minEv: 0,
      maxEv: 0,
      speedUp: 2,
      speedDown: 1,
      bias: 0.6,
      meterEmissive: 0,
      damping: 1,
      omega: 0,
      awbStrength: 0,
      awbSpeed: 0,
    },
    bloom: 0.5,
    bloomWide: 0,
    grain: 0,
    sensorNoise: 0,
    camera: {
      tintStage: 'scene',
      whiteBalance: IDENTITY3,
      satAbs: 1,
      highlightDesat: 0,
      knee: 0.8,
      whiteClip: 1,
      toe: 0,
      blackLevel: 0,
      liftColor: BLUE_LIFT,
      splitShadow: IDENTITY3,
      splitHigh: IDENTITY3,
      lensK1: 0,
      lensK2: 0,
      caK: 0,
      vignetteBase: 0,
      bloomTail: 0,
      bloomClamp: 0,
      halation: [1, 1, 1, 0],
    },
    signal: SIGNAL_OFF,
  },
})

export function resolveLook(id) {
  return LOOK_PROFILES[id] ?? LOOK_PROFILES[DEFAULT_LOOK]
}

export const isLookId = (id) => Object.hasOwn(LOOK_PROFILES, id)
