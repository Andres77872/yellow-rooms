import { Vector3 } from 'three'
import { RNG } from '../core/rng.js'
import { clamp } from './shape.js'

// Sparse replies from equipment that exists in the room. The cue director
// owns the silence between replies and yields to real pursuit sounds.
// Each score fits in three of the shared SFX voices, including its tail.
const tap = (freq, vol, dur, at = 0, attack = 0.004) => ({
  freq,
  vol,
  dur,
  at,
  attack,
})
const note = (freq, vol, dur, at = 0, glide = 1, attack = 0.006) => ({
  freq,
  vol,
  dur,
  at,
  glide,
  attack,
})

const rooms = {
  // A relay attempts twice to start a fluorescent tube.
  office: [
    'transformer',
    tap(1670, 0.083, 0.071),
    tap(1420, 0.052, 0.056, 0.117),
    note(119, 0.011, 0.81, 0.136, 0.954, 0.09),
  ],
  // Loose metal, then delayed pressure in a different section of pipe.
  sewer: ['pump', tap(316, 0.103, 0.17), note(137, 0.024, 1.53, 0.021, 0.88), tap(518, 0.061, 0.31, 0.48)],
  tower: ['transformer', tap(660, 0.063, 1.97, 0, 0.61), note(447, 0.008, 1.86, 0.23, 0.867, 0.54)],
  lattice: [
    'winch',
    tap(1720, 0.091, 0.107),
    note(318, 0.017, 1.41, 0.016, 0.891),
    note(459, 0.01, 1.12, 0.036, 0.914),
  ],
  hotel: ['Suite', tap(726, 0.071, 0.069), tap(430, 0.065, 0.11, 0.18), tap(192, 0.074, 0.23, 0.37)],
  stairwell: ['relay', tap(1290, 0.083, 0.077), note(619, 0.018, 1.48, 0.06), note(882, 0.007, 0.85, 0.06)],
  nightlot: ['streetlight', note(96, 0.016, 2.37, 0, 0.64, 0.75), tap(743, 0.049, 1.21, 0.37, 0.31)],
  showroom: ['winch', tap(286, 0.096, 0.51), tap(839, 0.066, 0.17, 0.28), tap(286, 0.072, 0.43, 0.58)],
  poolrooms: [
    'pump',
    tap(470, 0.077, 0.46, 0, 0.076),
    note(918, 0.02, 0.13, 0.14, 1.51),
    note(663, 0.012, 0.17, 0.37, 1.36),
  ],
  babel: [
    'clock',
    tap(2320, 0.063, 0.24, 0, 0.075),
    tap(1820, 0.047, 0.17, 0.182),
    tap(290, 0.103, 0.26, 0.59),
  ],
  suburb: ['spray', tap(2130, 0.061, 0.93, 0, 0.18), tap(1350, 0.059, 0.14, 0.72)],
  // Two notes, followed by the sound of an open microphone.
  terminal: [
    'pa',
    note(523.25, 0.019, 0.93),
    note(392, 0.017, 1.3, 0.38),
    tap(1280, 0.047, 1.13, 0.76, 0.17),
  ],
  theater: [
    'winch',
    tap(213, 0.098, 0.34),
    note(173, 0.016, 1.49, 0.041, 0.73, 0.21),
    tap(1410, 0.043, 0.48, 0.64, 0.12),
  ],
  playplace: ['balls', tap(576, 0.084, 0.16), tap(670, 0.059, 0.11, 0.34), tap(816, 0.043, 0.09, 0.55)],
  train: ['grip', tap(1440, 0.069, 0.084), note(719, 0.013, 0.79, 0.026, 1.021), tap(940, 0.061, 0.11, 0.19)],
  house: ['clock', tap(819, 0.069, 0.064), note(241, 0.012, 1.14, 0.14), note(243, 0.011, 1.24, 0.15)],
  funhouse: [
    'winch',
    note(349, 0.012, 1.43, 0, 0.88, 0.31),
    note(523, 0.01, 1.64, 0.07, 0.84, 0.29),
    tap(571, 0.077, 0.14, 0.87),
  ],
}

export class RoomAcoustics {
  constructor(space) {
    this.space = space
    const { family, level, seed, effects, landmarks } = space.data
    const [source, ...score] = rooms[family]
    this.score = score
    this.origins = effects.filter((e) => e.type === source)
    if (!this.origins.length) this.origins = landmarks.filter((e) => e.name.startsWith(source))
    this.seed = JSON.stringify([family, level, seed, 'acoustics'])
  }
  distant(player, cycle) {
    if (cycle.moving || cycle.warning || cycle.held) return []
    const eye = player.camera.position
    const rng = RNG.fromString(this.seed + '/' + Math.floor(cycle.time))
    const point = new Vector3(),
      target = new Vector3()
    let best = Infinity
    for (const origin of this.origins) {
      point.fromArray(origin.p)
      if (origin.group != null) point.applyMatrix4(this.space.transforms[origin.group])
      else point.y += 1.07 // a latch on a marked suite door
      const distance = eye.distanceTo(point)
      if (distance < 3.6 || distance > 43) continue
      const score = distance * rng.range(0.67, 1.46)
      if (score >= best) continue
      best = score
      target.copy(point)
    }
    if (!Number.isFinite(best)) return []
    const visible = this.space.visible(eye, target)
    const offset = target.sub(eye)
    const d = offset.length()
    const pan = clamp((offset.x * Math.cos(player.yaw) - offset.z * Math.sin(player.yaw)) / d, -0.9, 0.9)
    const gain = ((visible ? 1 : 0.48) * (1 - clamp((d - 31) / 12))) / (1 + 0.057 * d)
    const lowpass = { type: 'lowpass', freq: visible ? 4600 : 594, q: 0.56 }
    const scale = rng.range(0.977, 1.02)
    return this.score.map(({ freq, vol, glide, dur, attack, at }) => {
      const spec = { dur, attack, pan, at: at + d / 343 }
      return glide
        ? { ...spec, glide, freqs: [freq * scale], vols: [vol * gain], filter: lowpass }
        : { ...spec, vol: vol * gain, filters: [{ type: 'bandpass', freq: freq * scale, q: 1.31 }, lowpass] }
    })
  }
}
