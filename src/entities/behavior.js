import { HUSK_CLOSE, HUSK_TOUCH, STALKER_LOST_TIME, EXPLORER_WALK } from '../core/constants.js'

// Every family expresses pursuit speed relative to the player’s walking pace.
export function stalkerSpeed(level, walk = EXPLORER_WALK) {
  return walk * Math.min(1.32, 1.17 + (level - 1) * 0.015)
}

// One timer covers both ways to escape. Moving between cover and open
// ground beyond the sight radius doesn't buy the attacker any extra time.
export function sightTimeLeft(remaining, dt, tracks, delay = STALKER_LOST_TIME) {
  return tracks ? delay : Math.max(0, (remaining ?? delay) - dt)
}

// Sanity per second. The field is independent of where the player looks.
// Contact is lethal even before the next damage tick.
export function hazardDamage(distance, exposed) {
  if (!exposed || distance >= HUSK_CLOSE) return 0
  return 0.16 + 0.24 * Math.min(1, (HUSK_CLOSE - distance) / (HUSK_CLOSE - HUSK_TOUCH))
}
