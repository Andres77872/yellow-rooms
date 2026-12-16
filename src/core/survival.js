import {
  STARE_LIMIT_BASE,
  STARE_RECOVER,
  STARE_SANITY_DRAIN,
} from './constants.js'

// Keep the spatial encounter balance independent of visual quality.
export const SANITY_TENSE_DRAIN = 0.036
export const SANITY_TENSE_THRESHOLD = 0.6
export const SANITY_RECOVER = 0.026

// Seconds the player may hold the flashlight on the Stalker before the freeze
// fails; shrinks with the level (floor 1s) so higher levels punish staring.
export function stareLimit(level) {
  return Math.max(1.0, STARE_LIMIT_BASE - level * 0.12)
}

// A stationary hazard replaces ambient stress for the current tick.
export function updateSanity(state, dt, tension, damage = 0) {
  const rate = damage > 0 ? -damage : tension > SANITY_TENSE_THRESHOLD ? -SANITY_TENSE_DRAIN : SANITY_RECOVER
  state.sanity = Math.min(1, Math.max(0, state.sanity + dt * rate))
}

// Flashlight "stare" backlash: beaming the Stalker charges exposure; past the
// limit the freeze has already failed (the Stalker's ctx.canFreeze) and the
// player's sanity crashes. stareCharge is the 0..1 HUD readout.
export function updateStare(state, dt, inBeam, limit) {
  if (inBeam) state.exposure += dt
  else state.exposure = Math.max(0, state.exposure - STARE_RECOVER * dt)
  if (state.exposure > limit) state.sanity = Math.max(0, state.sanity - STARE_SANITY_DRAIN * dt)
  state.stareCharge = Math.min(1, state.exposure / limit)
}

// Water can slow movement by at most 55 percent.
export const waterSpeed = depth => 1 - Math.min(0.55, Math.max(0, depth) * 0.83)

// Camera texture is separate from danger feedback. Never add grain when
// Noise is off. Limit the peak for players choosing a quieter sensor.
export function dangerGrain(tension, noise, sensor) {
  if (noise === 'off') return 0
  if (noise === 'always') return 0.026
  return Math.min(sensor === 'style' ? 0.061 : 0.055, 0.061 * Math.max(0, tension))
}
