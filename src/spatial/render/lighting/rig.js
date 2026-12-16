import { callLevel } from '../../signals.js'
import { pianoNote } from '../../piano.js'
import { smooth } from '../../shape.js'

export function carouselPower(angle, time, amount) {
  const t = 0.5 + 0.5 * Math.cos(angle * 7 - 3.1 * time + amount * Math.PI * 8)
  return 0.091 + 0.97 * t ** 3
}
export function antennaPower(time) {
  const t = 0.5 + 0.5 * Math.cos(time * 1.83)
  return 0.08 + 0.99 * t * t * (3 - 2 * t)
}

// Effects represent different physical or electrical causes. Their
// addresses are anchored in the building, so rearranging the light list
// or stepping through a doorway does not change their phase.
export function modulation(l, time, amount, reduced, steady = false) {
  if (!l.cue) return 1
  if (reduced) time = 0
  if (l.cue === 'carousel') return carouselPower(l.order, steady ? 0 : time, amount)
  if (steady && ['ballast', 'aviation', 'tv', 'marquee', 'broadcast', 'chase'].includes(l.cue)) return 1
  const [x, y, z] = l.p
  const phase = x * 0.137 + y * 1.73 + z * 0.41
  const wave = (speed, shift = phase) => 0.5 + 0.5 * Math.sin(time * speed + shift)
  switch (l.cue) {
    case 'ballast': {
      // Local long fluorescent runs warm slowly as the files switch.
      const band = Math.floor((x + z) * 0.12) + Math.floor(y / 3.6)
      const sag = wave(0.55, band * 3.1) ** 16
      return 1 - 0.33 * sag * (0.54 + 0.46 * wave(9.1, band))
    }
    case 'spillway':
      return 0.78 + 0.19 * wave(1.46) + 0.26 * amount * wave(3.2, x * 0.61)
    case 'mast':
      return steady ? antennaPower(0) : antennaPower(time)
    case 'aviation':
      return 0.085 + wave(2.28, y * 0.35) ** 8
    case 'winch':
      return 0.74 + 0.26 * wave(0.65) + 0.14 * Math.sin(amount * Math.PI) * wave(5)
    case 'piano': {
      const note = pianoNote(time, l.start ?? 0)
      return note?.age < 0.3 ? 0.93 + 0.22 * (1 - note.age / 0.3) : 0.93
    }
    case 'sodium':
      return 0.75 + 0.23 * wave(0.61, phase) + 0.08 * wave(2.1, z)
    case 'headlights': {
      // A slow wave moves along the empty rows during the circuit change.
      // With camera effects disabled the entire bank fades together.
      const q = l.reverse ? 1 - amount : amount
      return reduced || steady ? q : smooth((q - l.order) / 0.23)
    }
    case 'phone':
      return 0.04 + 0.96 * callLevel(time)
    case 'model':
      return 0.87 + 0.13 * wave(0.44 + amount * 0.33, x * 0.16)
    case 'water':
      return 0.89 + 0.085 * wave(1.68) + 0.11 * wave(2.37, z * 0.73)
    case 'index':
      return 0.88 + 0.12 * wave(0.63, Math.round(y / 3) * 1.41 - z * 0.2)
    case 'broadcast':
      return 0.66 + 0.21 * wave(2.33) + 0.26 * wave(5.79)
    case 'approach':
      return 0.36 + 0.68 * wave(2.61, z * 0.32 + x * 0.28) ** 4
    case 'aisle':
      return 0.67 + 0.32 * wave(0.41, z * 0.31) + 0.21 * amount
    case 'chase':
      return 0.52 + 0.51 * wave(1.66, l.order ?? phase) ** 2
    case 'tunnel':
      return 1 - 0.34 * wave(0.97, x * 0.027 - z * 0.03) ** 9 - 0.27 * Math.sin(Math.PI * amount) ** 2
    case 'tv':
      return 0.59 + 0.34 * wave(2.1) + 0.16 * wave(5.67)
    case 'marquee':
      return 0.42 + 0.66 * wave(2.1, (l.order ?? phase) - amount * 3.14) ** 3
    default:
      return 1
  }
}
