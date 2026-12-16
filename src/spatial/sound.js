import { Vector3 } from 'three'
import { callLevel } from './signals.js'
import { pianoNote } from './piano.js'
import { clamp } from './shape.js'
import { RoomAcoustics } from './acoustics.js'

const patterns = {
  pump: [47.4, 76.2, 0.054],
  clock: [194.1, 238, 0.019],
  rail: [63, 142, 0.042],
  winch: [55, 121, 0.048],
  pa: [387, 528, 0.018],
  transformer: [60, 84, 0.039],
  ring: [776, 785, 0.085],
  carrier: [239, 293, 0.074],
}
const machine = new Vector3(),
  direction = new Vector3()

// Diegetic sources share the existing master, mute, volume and limiter.
// Keep the azimuth when obscured. A wall removes the upper harmonics first,
// allowing a clock or pump to remain a landmark around a blind corner.
// Use the actual contact triangle, including moving decks and overlapping floors.
const steps = {
  iron: 'deck', steel: 'deck', grate: 'deck', wood: 'deck', veneer: 'deck', flange: 'deck',
  tiles: 'tile', chequer: 'tile', marble: 'tile', glass: 'tile', water: 'tile',
  carpet: 'carpet', fabric: 'carpet', grass: 'carpet', rubber: 'carpet', leather: 'carpet',
  stone: 'concrete', asphalt: 'concrete', concrete: 'concrete', brick: 'concrete', wet: 'concrete',
}

export function stepSurface(space, feet, depth = space.depth(feet)) {
  if (depth > 0.033) return 'tile'
  return steps[space.groundMaterial(feet)] ?? steps[space.data.surface] ?? space.data.surface
}

export class SpatialSound {
  constructor(bus, space) {
    this.bus = bus
    this.space = space
    this.sources = space.data.effects.filter((e) => Object.hasOwn(patterns, e.type))
    this.source = this.sources[0]
    this.piano = space.data.effects.find((e) => e.type === 'piano')
    this.voices = new Set()
    this.nodes = []
    this.next = 0
    this.lastTick = -1
    this.room = bus.ctx
    this.acoustics = new RoomAcoustics(space)
    this.context = { distant: () => this.acoustics.distant(this.player, this.cycle) }
    if (this.source) this.install()
  }
  install() {
    const ctx = this.room
    const [frequency] = patterns[this.source.type]
    this.filter = ctx.createBiquadFilter()
    this.filter.type = 'lowpass'
    this.filter.frequency.value = 370
    this.level = ctx.createGain()
    this.level.gain.value = 0
    this.pan = ctx.createStereoPanner()
    this.filter.connect(this.level).connect(this.pan).connect(this.bus.master)
    this.nodes.push(this.filter, this.level, this.pan)
    this.motor = ctx.createOscillator()
    this.motor.type = this.source.type === 'clock' ? 'triangle' : 'sawtooth'
    this.motor.frequency.value = frequency
    this.motor.connect(this.filter)
    this.motor.start()
  }
  pulse(freq, seconds, volume, noise = false) {
    if (!this.bus.started || this.voices.size >= 6) return
    const ctx = this.room,
      start = ctx.currentTime
    let src
    if (noise) {
      if (!this.bus.whiteBuf) return
      src = ctx.createBufferSource()
      src.buffer = this.bus.whiteBuf
    } else {
      src = ctx.createOscillator()
      src.frequency.value = freq
      src.frequency.exponentialRampToValueAtTime(freq * 0.68, start + seconds)
    }
    const filter = ctx.createBiquadFilter(),
      gain = ctx.createGain()
    filter.type = 'bandpass'
    filter.frequency.value = freq
    filter.Q.value = noise ? 1.5 : 0.71
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(volume, start + 0.009)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds)
    src.connect(filter).connect(gain).connect(this.bus.master)
    const voice = { src, filter, gain }
    this.voices.add(voice)
    src.onended = () => this.disconnect(voice)
    src.start(start)
    src.stop(start + seconds + 0.012)
  }
  disconnect(voice) {
    voice.src.disconnect()
    voice.filter.disconnect()
    voice.pan?.disconnect()
    voice.gain.disconnect()
    this.voices.delete(voice)
  }
  step(speed, feet) {
    const depth = this.space.depth(feet)
    this.bus.footstep(speed, stepSurface(this.space, feet, depth))
    if (depth > 0.033) this.pulse(1350 - depth * 1100, 0.16 + depth * 0.28, 0.045 + depth * 0.043, true)
  }
  playKey(player, time) {
    const note = pianoNote(time, this.piano.phase)
    if (!note || note.start === this.lastKey) return
    this.lastKey = note.start
    if (note.age > 0.16) return
    machine.fromArray(this.piano.p)
    const eye = player.camera.position
    const d = direction.subVectors(machine, eye)
    const distance = d.length()
    if (distance > 43) return
    const open = this.space.visible(eye, machine)
    const volume = (0.079 * (open ? 1 : 0.35)) / (1 + 0.019 * distance * distance)
    const balance = clamp(
      (d.x * Math.cos(player.yaw) - d.z * Math.sin(player.yaw)) / Math.max(1, distance),
      -1,
      1,
    )
    // A damped pair of detuned strings and a short octave transient.
    const ctx = this.room,
      start = ctx.currentTime
    for (const [ratio, level, duration] of [
      [1, 1, 2.41],
      [1.004, 0.54, 1.81],
      [2.01, 0.33, 0.96],
    ]) {
      if (this.voices.size >= 16) break
      const src = ctx.createOscillator(),
        gain = ctx.createGain(),
        filter = ctx.createBiquadFilter(),
        pan = ctx.createStereoPanner()
      src.type = 'triangle'
      src.frequency.value = note.frequency * ratio
      filter.type = 'lowpass'
      filter.frequency.value = open ? 1880 : 477
      pan.pan.value = balance
      gain.gain.setValueAtTime(0, start)
      gain.gain.linearRampToValueAtTime(level * volume, start + 0.006)
      gain.gain.exponentialRampToValueAtTime(0.00003, start + duration)
      src.connect(filter).connect(gain).connect(pan).connect(this.bus.sfxGain)
      const voice = { src, gain, filter, pan }
      this.voices.add(voice)
      src.onended = () => this.disconnect(voice)
      src.start(start)
      src.stop(start + duration + 0.01)
    }
  }
  update(player, cycle, lamps, actors) {
    if (!this.bus.started) return
    this.player = player
    this.cycle = cycle
    this.context.seen = !!actors?.stalker?.pos
    this.context.realVerticalCue = actors?.pursuer?.pos?.distanceToSquared(player.pos) < 16 * 16
    const { time, warning, moving } = cycle
    if (this.piano) this.playKey(player, time)
    if (Math.floor(time) !== this.lastTick) {
      this.lastTick = Math.floor(time)
      if (warning) this.pulse(this.space.data.surface === 'wet' ? 64 : 294, 0.22, 0.039)
      if (moving && !this.moving) this.pulse(113, 0.48, 0.05, true)
    }
    this.moving = moving
    if (time < this.next) return
    this.next = time + 0.05
    // Reuse the live lighting evaluation, including dead circuits and
    // motion sensors. An unpowered bank of tubes is completely quiet.
    this.bus.setHumProximity(lamps.hum ?? 0)
    if (!this.source) return
    // The closest audible clock or pump changes as the listener travels.
    // Use a little hysteresis at the boundary to prevent rapid switching.
    let best = Infinity,
      listener = player.camera.position
    for (const source of this.sources) {
      machine.fromArray(source.p).applyMatrix4(this.space.transforms[source.group])
      const d = machine.distanceToSquared(listener)
      if (d > 1600) continue
      const muted =
        (source.type === 'pa' && !warning && !moving) || (source.type === 'ring' && !callLevel(time))
      if (muted) continue
      const weight = ((d + 12) * (source === this.source ? 0.84 : 1)) / patterns[source.type][2]
      if (weight < best) {
        best = weight
        this.nearest = source
      }
    }
    if (!Number.isFinite(best)) {
      this.level.gain.setTargetAtTime(0, this.room.currentTime, 0.12)
      return
    }
    if (this.source !== this.nearest) {
      this.source = this.nearest
      this.motor.type = ['clock', 'ring', 'carrier'].includes(this.source.type) ? 'triangle' : 'sawtooth'
    }
    const { type, p, group } = this.source
    const [lo, hi, volume] = patterns[type]
    machine.fromArray(p).applyMatrix4(this.space.transforms[group])
    const offset = direction.subVectors(machine, player.camera.position)
    const range = offset.length()
    const visible = range < 32 && this.space.visible(player.camera.position, machine)
    const right = (offset.x * Math.cos(player.yaw) - offset.z * Math.sin(player.yaw)) / Math.max(0.1, range)
    const now = this.room.currentTime
    this.visible = visible
    const power =
      type === 'ring'
        ? callLevel(time) * (0.65 + 0.35 * Math.sin(time * 42))
        : type === 'carrier'
          ? 0.66 + 0.31 * Math.sin(time * 1.83)
          : type === 'clock'
            ? Math.exp(-24 * (time % 1))
            : type === 'pa'
              ? Number(warning || moving)
              : moving
                ? 1.4
                : 0.75
    const gain =
      (volume * power * (visible ? 1 : 0.51)) / (1 + (type === 'carrier' ? 0.006 : 0.047) * range * range)
    this.level.gain.setTargetAtTime(gain, now, 0.027)
    this.pan.pan.setTargetAtTime(clamp(right, -1, 1), now, 0.09)
    this.filter.frequency.setTargetAtTime(visible ? 1700 : 242, now, 0.13)
    this.motor.frequency.setTargetAtTime(
      (moving || warning ? hi : lo) + Math.sin(time * 4) * 0.78,
      now,
      0.25,
    )
  }
  dispose() {
    this.motor?.stop()
    this.motor?.disconnect()
    for (const node of this.nodes) node.disconnect()
    for (const voice of this.voices) {
      voice.src.stop()
      this.disconnect(voice)
    }
  }
}
