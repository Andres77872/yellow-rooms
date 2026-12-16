import {
  EXPLORER_WALK,
  PURSUER_SPEED_MULT,
  PURSUER_SPEED_PER_LEVEL,
  PURSUER_SPEED_CAP,
} from '../core/constants.js'

// Pure (THREE-free) decision helpers for the Pursuer, split out so they can be
// unit-tested in isolation from the rendering/scene plumbing.

// Constant chase speed for a level — always below EXPLORER_WALK so a walking player
// can open distance, but it never stops. Level 1 sits at exactly the base mult.
export function pursuerSpeed(level, walk = EXPLORER_WALK) {
  const mult = Math.min(PURSUER_SPEED_CAP, PURSUER_SPEED_MULT + (level - 1) * PURSUER_SPEED_PER_LEVEL)
  return walk * mult
}

// Relocate only when it has fallen strictly past the leash AND the anti-thrash
// cooldown has elapsed.
export function shouldRelocate(dist, leash, relocTimer) {
  return dist > leash && relocTimer <= 0
}
