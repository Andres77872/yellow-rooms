import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MAP_FAMILY_ORDER } from '../../world/mapFamily.js'
import { SOUNDTRACK } from '../music/scores/soundtrack.js'
import { PROGRAMS } from '../music/instruments.js'
import { arrange } from '../music/arrangement.js'
import { readMidi, writeMidi } from '../music/smf.js'

const file = (name) => readFileSync(new URL('../../../public/music/' + name, import.meta.url))
const { general, families } = JSON.parse(file('index.json'))

describe('shipped instrumental soundtrack', () => {
  it('has a distinct score for each playable family plus a shared bed', () => {
    expect(Object.keys(families)).toEqual(MAP_FAMILY_ORDER)
    const signatures = new Set()
    for (const { file: path } of [general, ...Object.values(families)]) {
      const { notes } = readMidi(file(path))
      signatures.add(notes.map(n => [n.time, n.pitch, n.dur].join(':')).join(' '))
    }
    expect(signatures.size).toBe(MAP_FAMILY_ORDER.length + 1)
  })

  it.each(['general', ...MAP_FAMILY_ORDER])('%s is reproducible, sourced and on the loop grid', (id) => {
    const meta = id === 'general' ? general : families[id]
    const bytes = file(meta.file)
    const song = arrange(id, SOUNDTRACK[id])
    expect(bytes.equals(writeMidi(song))).toBe(true)
    expect(meta.title).toBe(song.title)
    expect(meta.license).toBe('CC0-1.0')
    expect(meta.source).toEqual({ ...SOUNDTRACK[id].source, license: 'Public Domain' })
    expect(bytes.includes(meta.source.url)).toBe(true)
    expect(bytes.includes(meta.license)).toBe(true)
    const midi = readMidi(bytes)
    expect(midi.duration).toBe(192)
    expect(song.meter).toEqual([3, 4])
    expect(song.tempo).toBe(60)
    expect(midi.notes.at(-1).time).toBeGreaterThan(168)
    expect([...new Set(midi.notes.map(n => n.channel))].sort()).toEqual(id === 'general' ? [0, 1] : [2, 3])
    expect(midi.notes.every(n => n.dur > 0 && n.time + n.dur <= midi.duration &&
      n.pitch >= 36 && n.pitch <= 88 && PROGRAMS.has(n.program) &&
      !(n.program >= 52 && n.program <= 54) && n.program !== 85 && n.program !== 91)).toBe(true)
  })
})
