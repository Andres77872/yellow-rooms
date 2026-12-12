import { expect, it } from 'vitest'
import { ChunkData } from '../ChunkData.js'
import { landmark } from '../landmark.js'
import { CELL, vIdx } from '../constants.js'
import { PASSAGE_DOOR } from '../mapTypes.js'

it('places a deterministic patch at an actual doorway without mutating the chunk', () => {
  const data = new ChunkData(2, 0, 3, 0)
  data.passageV[vIdx(4,5)] = PASSAGE_DOOR
  const before = structuredClone(data)
  const a = landmark(data)
  expect(a).toMatchObject({ x: 4*CELL, z: 5.5*CELL, pattern: 1 })
  expect(landmark(data)).toEqual(a)
  expect(structuredClone(data)).toEqual(before)
})

it('never draws an edge without a neighboring hole, or under an unlit lamp', () => {
  const data = new ChunkData(0, 0, 0, 0)
  data.mapFamily = 'tower'
  expect(landmark(data)).toBeNull()
  data.hasFloorHole = (x,z) => x === 3 && z === 4
  data.wallV.fill(1)
  data.wallH.fill(1)
  expect(landmark(data)).toBeNull()
  data.wallV.fill(0)
  data.wallH.fill(0)
  const cue = landmark(data)
  expect(cue.x / CELL + cue.dx * 0.5).toBe(3.5)
  expect(cue.z / CELL + cue.dz * 0.5).toBe(4.5)
  data.mapFamily = 'nightlot'
  data.lamps = [{ lx: 1, lz: 5, lit: false }]
  expect(landmark(data)).toBeNull()
  data.lamps[0].lit = true
  expect(landmark(data)).toMatchObject({ x: CELL * 1.5, z: CELL * 5.5 })
  expect(landmark(null)).toBeNull()
})
