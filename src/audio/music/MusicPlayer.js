// Two synchronous instrumental MIDI layers through the building's PA.
// The common score and the current map share one Web Audio timeline, so
// loading order, frame rate and tape wobble cannot separate the parts.
//
// Signal path (built lazily once a song has loaded, so a context that never
// fetches music never allocates a node):
//   FM instruments -> tape wow/flutter (modulated delay)
//     -> PA speaker (highpass, cone resonance, lowpass, soft clip)
//     -> level (music volume x family x tension duck) -> master
//                                                     -> the bus's reverb
import { readMidi } from './smf.js'
import { INSTRUMENTS, PROGRAMS } from './instruments.js'
import {
  MAP_FAMILY_HOTEL,
  MAP_FAMILY_LATTICE,
  MAP_FAMILY_OFFICE,
  MAP_FAMILY_SEWER,
  MAP_FAMILY_TOWER,
} from '../../world/mapTypes.js'
import { byFamily, familyAudio } from '../../world/families/registry.js'

// Seconds of notes scheduled ahead of the context clock. update() runs every
// frame; a generous window survives a hitch without gaps.
const LOOKAHEAD = 0.6
// Notes older than this when their turn comes (a hidden tab, a long pause)
// are dropped instead of all firing at once.
const LATE = 0.15
// Both layers share the same voice budget, including releases.
const MAX_MUSIC_VOICES = 16
const OUTPUT_LEVEL = 0.42

// How the PA reaches the player in each family. `level` scales the music,
// `lp` is the speaker/wall lowpass, `send` the reverb share. The sewer hears
// it through a slab overhead; the hotel lobby speaker is the clearest.
export const FAMILY_PA = Object.freeze({
  [MAP_FAMILY_OFFICE]: { level: 1, lp: 3400, send: 0.5 },
  [MAP_FAMILY_HOTEL]: { level: 1.1, lp: 4200, send: 0.45 },
  [MAP_FAMILY_TOWER]: { level: 0.75, lp: 2600, send: 0.7 },
  [MAP_FAMILY_SEWER]: { level: 0.5, lp: 900, send: 0.9 },
  [MAP_FAMILY_LATTICE]: { level: 0.6, lp: 2000, send: 0.8 },
})

async function fetchLayer(root, meta) {
  if (!meta?.file) return null
  try {
    const res = await fetch(new URL(meta.file, root))
    if (!res.ok) return null
    const midi = readMidi(await res.arrayBuffer())
    return midi.notes.length && midi.duration > 0 ? midi : null
  } catch {
    return null // The surviving layer can still play.
  }
}

export class MusicPlayer {
  // bus: the AudioBus (its context, node registry, master and reverb input).
  constructor(bus) {
    this.bus = bus
    this.ctx = bus.ctx
    this.volume = 0.5
    this.tension = 0
    this.family = MAP_FAMILY_OFFICE
    this._voices = new Set()
    this._song = null
    this._next = 0
    this._t0 = null
    this._catalog = null
    this._general = null
    this._loading = null
    this._graph = null
    this._disposed = false
  }

  // Wait for the level selection before requesting the pair. Only the
  // catalogue and the common layer need to survive a map change.
  load(base = import.meta.env?.BASE_URL ?? '/') {
    if (this._disposed || this._loading || typeof location === 'undefined' || typeof fetch !== 'function') {
      return this._loading
    }
    const family = this.family
    this._root ??= new URL(`${base}music/`, location.href)
    this._catalog ??= fetch(new URL('index.json', this._root)).then((res) => {
      if (!res.ok) throw new Error('Music catalogue unavailable')
      return res.json()
    })
    const request = this._catalog
      .then(async (catalog) => {
        if (this._loading !== request) return
        this._general ??= fetchLayer(this._root, catalog.general)
        const [general, map] = await Promise.all([
          this._general,
          fetchLayer(this._root, catalog.families?.[family]),
        ])
        // A newer selection or dispose() can win either fetch.
        if (this._loading !== request) return
        if (!general) this._general = null
        if (general && map && general.duration === map.duration) {
          const notes = [...general.notes, ...map.notes].sort((a, b) => a.time - b.time)
          this._song = { notes, duration: general.duration }
        } else {
          this._song = general ?? map
          if (!this._song) this._loading = null
        }
      })
      .catch(() => {
        // A later level entry can retry after an offline start.
        if (this._loading !== request) return
        this._catalog = null
        this._loading = null
      })
    this._loading = request
    return request
  }

  get voices() {
    return this._voices.size
  }

  get playing() {
    return this._t0 !== null
  }

  setVolume(v) {
    this.volume = v
    this._applyLevel(0.1)
  }

  setTension(t) {
    this.tension = t
    this._applyLevel(1.2)
    // Under threat the tape drags: deeper, slower wow.
    if (this._graph) this._graph.wowDepth.gain.setTargetAtTime(0.0009 * (1 + 3 * t), this.ctx.currentTime, 1)
  }

  setFamily(family) {
    if (this.family === family) return this.load()
    this.family = family
    this._loading = null
    this._song = null
    this._t0 = null
    if (this._graph) {
      const pa = this._pa
      const t = this.ctx.currentTime
      // Fade sustained notes and cancel any strikes already scheduled ahead.
      for (const { env, sources } of this._voices) {
        if (env.gain.cancelAndHoldAtTime) env.gain.cancelAndHoldAtTime(t)
        else env.gain.cancelScheduledValues(t)
        env.gain.setTargetAtTime(0, t, 0.02)
        for (const source of sources) source.stop(t + 0.1)
      }
      this._graph.lp.frequency.setTargetAtTime(pa.lp, t, 1)
      this._graph.send.gain.setTargetAtTime(pa.send, t, 1)
      this._applyLevel(1)
    }
    return this.load()
  }

  get _pa() {
    // A liminal family's own record row first, then its base family's (§5.1).
    return familyAudio(this.family)?.pa ?? byFamily(FAMILY_PA, this.family)
  }

  _applyLevel(timeConstant) {
    if (!this._graph) return
    const level = OUTPUT_LEVEL * this.volume * this._pa.level * Math.max(0, 1 - 0.85 * this.tension)
    this._graph.level.gain.setTargetAtTime(level, this.ctx.currentTime, timeConstant)
  }

  _build() {
    const ctx = this.ctx
    const node = (n) => this.bus._node(n)
    const biquad = (type, freq, q, gainDb) => {
      const f = node(ctx.createBiquadFilter())
      f.type = type
      f.frequency.value = freq
      if (q !== undefined) f.Q.value = q
      if (gainDb !== undefined) f.gain.value = gainDb
      return f
    }
    const input = node(ctx.createGain())
    input.gain.value = 1
    // Tape transport: a short delay line whose time wanders slowly (wow) and
    // quickly (flutter) bends the pitch by a few cents, never in tune twice.
    const tape = node(ctx.createDelay(0.05))
    tape.delayTime.value = 0.012
    const wowDepth = node(ctx.createGain())
    wowDepth.gain.value = 0.0009
    const wow = node(ctx.createOscillator())
    wow.frequency.value = 0.55
    wow.connect(wowDepth)
    wowDepth.connect(tape.delayTime)
    const flutterDepth = node(ctx.createGain())
    flutterDepth.gain.value = 0.00012
    const flutter = node(ctx.createOscillator())
    flutter.frequency.value = 6.3
    flutter.connect(flutterDepth)
    flutterDepth.connect(tape.delayTime)
    // Keep the shared D3 pedal audible through the small speaker.
    const hp = biquad('highpass', 145, 0.7)
    const cone = biquad('peaking', 1800, 0.9, 5)
    const lp = biquad('lowpass', this._pa.lp, 0.6)
    // Gentle saturation of an old amp; symmetric, so no DC.
    const clip = node(ctx.createWaveShaper())
    const curve = new Float32Array(1024)
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1
      curve[i] = Math.tanh(2.2 * x) / Math.tanh(2.2)
    }
    clip.curve = curve
    const level = node(ctx.createGain())
    level.gain.value = 0
    const send = node(ctx.createGain())
    send.gain.value = this._pa.send
    input.connect(tape)
    tape.connect(hp)
    hp.connect(cone)
    cone.connect(lp)
    lp.connect(clip)
    clip.connect(level)
    level.connect(this.bus.master)
    level.connect(send)
    send.connect(this.bus.convolver)
    wow.start()
    flutter.start()
    this._graph = { input, lp, level, send, wowDepth }
    this._applyLevel(0.5)
  }

  // Advance by the encoded length, including final rests. Schedule across the
  // seam in the same frame and skip whole missed cycles after a long pause.
  update() {
    if (!this._song || this.volume <= 0) return
    const now = this.ctx.currentTime
    const { notes, duration } = this._song
    if (!this._graph) this._build()
    if (this._t0 === null) {
      this._t0 = now + 0.1
      this._next = 0
    }
    const skipped = Math.floor((now - LATE - this._t0) / duration)
    if (skipped > 0) {
      this._t0 += skipped * duration
      this._next = 0
    }
    while (this._t0 <= now + LOOKAHEAD) {
      const n = notes[this._next]
      const at = this._t0 + n.time
      if (at > now + LOOKAHEAD) break
      this._next++
      if (this._next === notes.length) {
        this._t0 += duration
        this._next = 0
      }
      if (at < now - LATE) continue
      this._voice(n, Math.max(at, now))
    }
  }

  // The modulator ratio sets the overtones. Struck notes lose brightness
  // quickly, while bowed and sustained parts bloom into a steadier tone.
  _voice({ pitch, vel, dur, program }, at) {
    if (this.voices >= MAX_MUSIC_VOICES) return
    const ctx = this.ctx
    const node = (n) => this.bus._node(n)
    const f = 440 * 2 ** ((pitch - 69) / 12)
    const v = vel / 127
    const patch = PROGRAMS.get(program) ?? INSTRUMENTS.keys
    const struck = patch.attack < 0.1
    const amp = 0.16 * v ** 1.5
    const attack = Math.min(patch.attack, dur / 2)
    const end = at + Math.max(0.12, dur)
    const stop = end + 0.6

    const carrier = node(ctx.createOscillator())
    carrier.frequency.value = f
    const mod = node(ctx.createOscillator())
    mod.frequency.value = f * patch.ratio
    const index = node(ctx.createGain())
    const depth = f * patch.depth * (0.5 + v)
    index.gain.setValueAtTime(depth, at)
    index.gain.setTargetAtTime(depth * (struck ? 0.1 : 0.6), at, struck ? 0.18 : 1.4)
    mod.connect(index)
    index.connect(carrier.frequency)

    const env = node(ctx.createGain())
    env.gain.value = 0
    env.gain.setValueAtTime(0, at)
    env.gain.linearRampToValueAtTime(amp, at + attack)
    env.gain.setTargetAtTime(amp * 0.05, at + attack, patch.decay)
    env.gain.setTargetAtTime(0, end, 0.09)
    carrier.connect(env)
    env.connect(this._graph.input)

    const voice = { env, sources: [carrier, mod] }
    for (const o of voice.sources) {
      o.start(at)
      o.stop(stop)
    }
    this._voices.add(voice)
    carrier.onended = () => {
      this._voices.delete(voice)
      for (const n of [carrier, mod, index, env]) {
        n.disconnect()
        this.bus._nodes.delete(n)
      }
    }
  }

  // Stop scheduling (the bus disposes the nodes it registered).
  dispose() {
    this._disposed = true
    this._loading = null
    this._catalog = null
    this._general = null
    this._song = null
    this._t0 = null
    this._graph = null
    this._voices.clear()
  }
}
