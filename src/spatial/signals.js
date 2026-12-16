import { smooth } from './shape.js'

// Two bursts from the payphone, followed by a long pause. The pilot lamp
// and the ring use the same phase even after a save is resumed.
export function callLevel(time) {
  const t = (time + 13.68) % 15.71
  const age = t < 0.78 ? t : t - 0.78
  return smooth(age / 0.052) * (1 - smooth((age - 0.27) / 0.17))
}
