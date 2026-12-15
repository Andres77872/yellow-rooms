import { describe, expect, it } from 'vitest'
import { ChunkData } from '../ChunkData.js'
import { CHUNK, cIdx } from '../constants.js'
import { COLUMN_MONUMENTAL, COLUMN_STANDARD, WALL_WINDOW } from '../mapTypes.js'
import { GRID_FLOORS, GRID_H, GRID_W, texelIndex } from '../lightGrid/gridSpec.js'
import { LightGrid } from '../lightGrid/LightGrid.js'

function read(g, x, z, cy = 0) {
  return Array.from(g.windows.subarray(texelIndex(x, z, cy) * 4, texelIndex(x, z, cy) * 4 + 4))
}

function lamp(d, lx, lz, lit = true) {
  d.lamps.push({ lx, lz, lit })
}

describe('cosmetic window light', () => {
  it.each([COLUMN_STANDARD, COLUMN_MONUMENTAL])('flags precise receiver shadows for column kind %i', column => {
    const d = new ChunkData(0, 0, 0, 0)
    d.setV(4, 4, 1, undefined, WALL_WINDOW)
    d.cols[cIdx(4, 4)] = column
    lamp(d, 3, 4)
    const g = new LightGrid()
    g.addChunk(d)
    g.takeDirty()
    expect(read(g, 4, 4)[2]).toBe(128 | 4)
    expect(read(g, 5, 4)[2]).toBe(128 | 64 | 4)
    expect(read(g, 4, 8)[2]).toBe(0)
  })

  it('encodes both directions and axes without altering the gameplay lamp plane', () => {
    const d = new ChunkData(0, 0, 0, 0)
    d.setH(4, 4, 1, undefined, WALL_WINDOW)
    d.setV(9, 8, 1, undefined, WALL_WINDOW)
    lamp(d, 4, 3)
    lamp(d, 10, 8)
    const g = new LightGrid()
    g.addChunk(d)
    const before = g.lamp.slice()
    const dirty = g.takeDirty()
    expect(g.paneCount).toBe(2)
    expect(g.lampAtlas.byteLength).toBe(GRID_W * GRID_H * 8)
    expect(g.lamp.every((b, i) => before[i] === b)).toBe(true)
    expect(read(g, 4, 4)[1] >> 2).toBe(7)
    expect(read(g, 4, 4)[3]).toBe(4)
    expect(read(g, 6, 5)[3]).toBe(64 | 1)
    expect(read(g, 5, 6)[3]).toBe(0)
    expect(read(g, 4, 3)[3]).toBe(0)
    expect(read(g, 9, 8)[0] >> 2).toBe(6 << 3)
    expect(read(g, 8, 7)[2]).toBe(32 | 8)
    expect(dirty.lamp).toContain(GRID_H)
    expect(g.takeDirty().lamp).toHaveLength(0)
    g.reset()
    expect(g.paneCount).toBe(0)
    expect(g.windows.some(Boolean)).toBe(false)
    expect(g.takeDirty().lamp).toEqual([0, 0, GRID_W, GRID_H * 2])
  })

  it('stops at solid walls on either side and ignores broken lights', () => {
    const d = new ChunkData(0, 0, 0, 0)
    d.setV(4, 3, 1, undefined, WALL_WINDOW)
    d.setV(4, 4, 1, undefined, WALL_WINDOW)
    lamp(d, 3, 3)
    lamp(d, 4, 4, false)
    lamp(d, 5, 4)
    d.setV(5, 4, 1)
    d.setH(4, 5, 1)
    const g = new LightGrid()
    g.addChunk(d)
    g.takeDirty()
    expect(read(g, 4, 4)[0] >> 5).toBe(0)
    expect(read(g, 4, 4)[2]).toBe(4 | 2)
    expect(read(g, 4, 5)[2]).toBe(0)
    expect(read(g, 5, 4)[2]).toBe(0)
  })

  it('is order-independent over negative chunk seams, eviction and floor slot reuse', () => {
    const source = new ChunkData(-1, -1, -1, 0)
    lamp(source, CHUNK - 1, CHUNK - 1)
    const edge = new ChunkData(0, -1, -1, 0)
    edge.setV(0, CHUNK - 1, 1, undefined, WALL_WINDOW)
    const target = new ChunkData(0, -1, 0, 0)
    const g = new LightGrid()
    for (const d of [target, edge, source]) {
      g.addChunk(d)
      g.takeDirty()
    }
    expect(read(g, 0, 0, -1)[2]).toBe(2)
    const snapshot = g.windows.slice()
    g.addChunk(new ChunkData(0, GRID_FLOORS - 1, -1, 0))
    g.setPlayerFloor(GRID_FLOORS - 1)
    g.takeDirty()
    expect(g.paneCount).toBe(0)
    expect(g.windows.some(Boolean)).toBe(false)
    g.setPlayerFloor(-1)
    g.takeDirty()
    expect(g.windows.every((b, i) => b === snapshot[i])).toBe(true)
    g.removeChunk(-1, -1, -1)
    g.takeDirty()
    expect(read(g, 0, 0, -1)[2]).toBe(0)
    g.reset()
    for (const d of [source, edge, target]) g.addChunk(d)
    g.takeDirty()
    expect(g.windows.every((b, i) => b === snapshot[i])).toBe(true)
  })
})
