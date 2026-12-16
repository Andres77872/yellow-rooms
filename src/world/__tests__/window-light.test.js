import { describe, expect, it } from 'vitest'
import { ChunkData } from '../ChunkData.js'
import { CHUNK, cIdx } from '../constants.js'
import { COLUMN_MONUMENTAL, COLUMN_STANDARD, WALL_WINDOW } from '../mapTypes.js'
import { GLASS_FROSTED } from '../glassKinds.js'
import { GLAZING_BAR, GLAZING_BLIND, windowGlazing } from '../glazing.js'
import { GRID_FLOORS, GRID_H, GRID_W, texelIndex } from '../lightGrid/gridSpec.js'
import { LightGrid } from '../lightGrid/LightGrid.js'

function read(g, x, z, cy = 0) {
  return Array.from(g.windows.subarray(texelIndex(x, z, cy) * 4, texelIndex(x, z, cy) * 4 + 4))
}

function lamp(d, lx, lz, lit = true) {
  d.lamps.push({ lx, lz, lit })
}

function resolve(...chunks) {
  const g = new LightGrid()
  for (const d of chunks) g.addChunk(d)
  g.takeDirty()
  return g
}

describe('source-linked window lighting', () => {
  it.each([COLUMN_STANDARD, COLUMN_MONUMENTAL])('rejects a light behind column kind %i', column => {
    const d = new ChunkData(0, 0, 0, 0)
    d.setV(5, 4, 1, undefined, WALL_WINDOW)
    d.cols[cIdx(4, 4)] = column
    lamp(d, 3, 4)
    const g = resolve(d)
    expect(read(g, 5, 4)[0]).toBe(0)
    expect(read(g, 3, 4)[3]).toBe(0)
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
    expect(read(g, 4, 4)[1]).toBe(3)
    expect(read(g, 9, 8)[0]).toBe(8 << 4)
    expect(read(g, 10, 8)[3]).toBe(2)
    expect(read(g, 4, 3)[3]).toBe(0)
    expect(dirty.lamp).toContain(GRID_H)
    expect(g.takeDirty().lamp).toHaveLength(0)
    g.reset()
    expect(g.paneCount).toBe(0)
    expect(g.windows.some(Boolean)).toBe(false)
    expect(g.takeDirty().lamp).toEqual([0, 0, GRID_W, GRID_H * 2])
  })

  it.each([
    [1, 2, 4, 4, 4, 'v'],
    [2, 5, 4, 4, 4, 'v'],
    [3, 4, 2, 4, 4, 'h'],
    [4, 4, 5, 4, 4, 'h'],
  ])('orients fixture %i only at a real aperture', (direction, x, z, wx, wz, axis) => {
    const d = new ChunkData(0, 0, 0, 0)
    if (axis === 'v') d.setV(wx, wz, 1, undefined, WALL_WINDOW)
    else d.setH(wx, wz, 1, undefined, WALL_WINDOW)
    lamp(d, x, z)
    const g = resolve(d)
    expect(read(g, x, z)[3]).toBe(direction)
    expect(read(g, x, z + 1)[3]).toBe(0)
    expect(read(g, wx, wz)[axis === 'v' ? 0 : 1]).toBe(direction % 2 ? 8 : 8 << 4)
  })

  it('stores the mesh joinery of both edges even at an unlit corner', () => {
    const d = new ChunkData(0, 0, 0, 0)
    for (let x = 2; x <= 10; x++) {
      d.setV(x, 4, 1, undefined, WALL_WINDOW)
      d.setH(x, 4, 1, undefined, WALL_WINDOW)
    }
    const g = resolve(d)
    const format = ({ kind, tone }) => (kind === GLASS_FROSTED ? 4 : 0) |
      (tone === GLAZING_BLIND ? 2 : tone === GLAZING_BAR ? 1 : 0)
    for (let x = 2; x <= 10; x++) {
      expect(read(g, x, 4)).toEqual([0, 0, format(windowGlazing(d, 'v', x, 4)) |
        (format(windowGlazing(d, 'h', 4, x)) << 3), 0])
    }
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
    const g = resolve(d)
    expect(read(g, 4, 4)[0]).toBe(2)
    expect(read(g, 4, 3)[0] & 15).toBe(3)
    expect(read(g, 4, 4)[3]).toBe(0)
    expect(read(g, 5, 4)[3]).toBe(0)
  })

  it('is order-independent over negative chunk seams, eviction and floor slot reuse', () => {
    const source = new ChunkData(-1, -1, -1, 0)
    lamp(source, CHUNK - 2, CHUNK - 1)
    const edge = new ChunkData(0, -1, -1, 0)
    edge.setV(0, CHUNK - 1, 1, undefined, WALL_WINDOW)
    const g = resolve(edge)
    expect(read(g, 0, -1, -1)[0]).toBe(0)
    g.addChunk(source)
    g.takeDirty()
    expect(read(g, 0, -1, -1)[0]).toBe(8)
    expect(read(g, -2, -1, -1)[3]).toBe(1)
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
    expect(read(g, 0, -1, -1)[0]).toBe(0)
    g.reset()
    for (const d of [source, edge]) g.addChunk(d)
    g.takeDirty()
    expect(g.windows.every((b, i) => b === snapshot[i])).toBe(true)
    g.removeChunk(0, -1, -1)
    g.takeDirty()
    expect(read(g, -2, -1, -1)[3]).toBe(0)
  })
})
