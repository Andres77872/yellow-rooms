import { describe, expect, it } from 'vitest'
import { surfaceDetailData } from '../textures.js'

function sample(spec, size = 256) {
  const canvas = {
    width: size,
    getContext: () => ({ getImageData: () => { throw new Error('unexpected pigment read') } }),
  }
  const bytes = surfaceDetailData(canvas, spec)
  return (x, y) => Array.from(bytes.subarray((y * size + x) * 4, (y * size + x) * 4 + 4))
}

describe('glazed detail maps', () => {
  it.each([256, 512])('keeps mosaic faces level and grout matte at %i', size => {
    const scale = size / 256
    const read = sample({ style: 'mosaic', shape: 'square' }, size)
    const face = read(8 * scale, 8 * scale)
    expect(face.slice(0, 2)).toEqual([128, 128])
    expect(read(24 * scale, 8 * scale)).toEqual(face)
    const seam = read(16 * scale, 8 * scale)
    expect(seam[2]).toBeGreaterThan(face[2] + 75)
    expect(seam[3]).toBeLessThan(face[3])
    expect(read(16 * scale + 1, 8 * scale)[0]).toBeLessThan(127)
    expect(read(16 * scale - 2, 8 * scale)[0]).toBeGreaterThan(128)
  })

  it('tracks running bond from the bottom and ignores the coloured stripe', () => {
    const read = sample({ style: 'subway' })
    expect(read(0, 4)[2]).toBeGreaterThan(read(8, 4)[2])
    expect(read(8, 12)[2]).toBeGreaterThan(read(0, 12)[2])
    expect(read(8, 116)).toEqual(read(8, 4))
  })

  it('uses the actual face spacing for checker and terrazzo', () => {
    const check = sample({ style: 'checker', tiles: 8 })
    expect(check(32, 12)[2]).toBeGreaterThan(check(16, 12)[2])
    const stone = sample({ style: 'terrazzo', bays: 2 })
    expect(stone(128, 80)[2]).toBeGreaterThan(stone(64, 80)[2])
    expect(stone(64, 80)).toEqual(stone(70, 85))
  })
})
