import { lilyNotes } from './lily.js'
import { INSTRUMENTS } from './instruments.js'

const BARS = 8
const METER = [3, 4]
const PHRASE = BARS * METER[0]
const SWELL = [-3, 0, 3, -4, 1, 5, 0, -6]

// Each letter cues eight bars. Resolve the octaves afresh for each phrase
// so a change in the order of the reprises never shifts the next entrance.
function arrangePart({ instrument, velocity, form, phrases }, index, channel) {
  const { name, program } = INSTRUMENTS[instrument]
  const reference = index === 0 ? "c''" : "c'"
  const parts = phrases.map((phrase) => {
    const { length, notes } = lilyNotes(`\\relative ${reference} { ${phrase} }`)
    if (length !== PHRASE) throw new Error(`Expected ${PHRASE} beats, got ${length} in ${phrase}`)
    return notes
  })
  if (form.length !== SWELL.length) throw new Error(`Incorrect phrase count in ${form}`)
  const notes = []
  for (let i = 0; i < form.length; i++) {
    if (form[i] === '-') continue
    const part = parts[form.charCodeAt(i) - 65]
    if (!part) throw new Error(`Missing phrase ${form[i]} in ${form}`)
    for (const { start, dur, pitch } of part) {
      const accent = start % METER[0] === 0 ? 3 : 0
      const arc = Math.round(5 * Math.sin(Math.PI * start / PHRASE))
      const vel = velocity + SWELL[i] + accent + arc
      notes.push({ start: i * PHRASE + start, dur, pitch, vel })
    }
  }
  return { name, channel, program, notes }
}

export function arrange(id, { title, source, parts }) {
  const { composer, work, url } = source
  // Separate MIDI channels let the two files be stacked in an editor too.
  const firstChannel = id === 'general' ? 0 : 2
  return {
    title,
    text: [
      `Yellow Rooms / ${id}`,
      `Motif: ${composer}, ${work} (Mutopia, Public Domain)`,
      url,
      'MIDI arrangement: CC0-1.0 https://creativecommons.org/publicdomain/zero/1.0/',
    ],
    tempo: 60,
    meter: METER,
    loopBeats: PHRASE * SWELL.length,
    tracks: parts.map((part, i) => arrangePart(part, i, firstChannel + i)),
  }
}
