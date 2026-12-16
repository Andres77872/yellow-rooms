// npm run build:music [-- --mixes <directory>]
// Publish the layers separately. Optionally export one playable four-part
// MIDI per map for listening outside the game.
import { deepStrictEqual, strictEqual } from 'node:assert'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { MAP_FAMILY_ORDER } from '../src/world/mapFamily.js'
import { SCORES } from '../src/audio/music/scores/index.js'
import { SOUNDTRACK } from '../src/audio/music/scores/soundtrack.js'
import { arrange } from '../src/audio/music/arrangement.js'
import { songFromScore } from '../src/audio/music/song.js'
import { readMidi, writeMidi } from '../src/audio/music/smf.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'public', 'music')
const { values: { mixes } } = parseArgs({ options: { mixes: { type: 'string' } } })
if (mixes && resolve(mixes) === out) throw new Error('Keep mixes separate from the playback layers')
deepStrictEqual(Object.keys(SOUNDTRACK).sort(), ['general', ...MAP_FAMILY_ORDER].sort())
mkdirSync(out, { recursive: true })
if (mixes) mkdirSync(mixes, { recursive: true })

function render(directory, file, song) {
  const bytes = writeMidi(song)
  const check = readMidi(bytes)
  strictEqual(check.notes.length, song.tracks.reduce((sum, track) => sum + track.notes.length, 0))
  if (song.loopBeats) strictEqual(check.duration, song.loopBeats * 60 / song.tempo)
  writeFileSync(join(directory, file), bytes)
  console.log(`${file}: ${check.notes.length} notes, ${song.tracks.length} tracks, ${check.duration.toFixed(1)} s`)
}

const base = arrange('general', SOUNDTRACK.general)
function layer(id) {
  const { title, source } = SOUNDTRACK[id]
  const song = id === 'general' ? base : arrange(id, SOUNDTRACK[id])
  const file = `${id}.mid`
  render(out, file, song)
  if (mixes && id !== 'general') {
    render(mixes, file, {
      ...song,
      text: [...base.text, ...song.text],
      tracks: [...base.tracks, ...song.tracks],
    })
  }
  return { file, title, license: 'CC0-1.0', source: { ...source, license: 'Public Domain' } }
}

const general = layer('general')
const families = Object.fromEntries(MAP_FAMILY_ORDER.map((id) => [id, layer(id)]))

// Keep the original full-length transcriptions available as reference files.
const songs = []
for (const score of SCORES) {
  const file = `${score.id}.mid`
  render(out, file, songFromScore(score))
  songs.push({
    id: score.id,
    file,
    title: score.title,
    composer: score.composer,
    year: score.year,
    license: score.license,
    source: score.source,
  })
}
writeFileSync(join(out, 'index.json'), JSON.stringify({ general, families, songs }, null, 2) + '\n')
