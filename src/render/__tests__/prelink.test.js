import { it, vi, expect } from 'vitest'
import { prelink, uploadSurfaces } from '../prelink.js'

function fixture() {
  const gl = { isContextLost: vi.fn(() => false), getExtension: () => ({ COMPLETION_STATUS_KHR: 3 }),
    getProgramParameter: vi.fn(() => false) }
  const renderer = { getContext: () => gl, info: { programs: [{ program: {} }] }, compile: vi.fn() }
  return { renderer, gl }
}

it('stops polling after teardown or material release without querying retired programs', async () => {
  for (const mode of ['teardown', 'loss', 'material', 'replacement']) {
    const { renderer, gl } = fixture()
    let enabled = true
    const linked = prelink(renderer, {}, {}, () => enabled)
    if (mode === 'teardown') enabled = false
    if (mode === 'loss') gl.isContextLost.mockReturnValue(true)
    if (mode === 'material') renderer.info.programs[0].program = undefined
    if (mode === 'replacement') renderer.info.programs = []
    expect(await linked).toBe(false)
    expect(gl.getProgramParameter).toHaveBeenCalledTimes(1)
  }
})

it('uses non-blocking completion, with a deadline and a no-extension fallback', async () => {
  const { renderer, gl } = fixture()
  expect(await prelink(renderer, {}, {}, () => true, 0)).toBe(false)
  gl.getProgramParameter.mockReturnValue(true)
  expect(await prelink(renderer, {}, {}, () => true)).toBe(true)
  gl.getExtension = () => null
  expect(await prelink(renderer, {}, {}, () => true)).toBe(false)
  expect(gl.getProgramParameter).toHaveBeenCalledTimes(2)
})

it('stops the texture upload batch if a newer scene replaces it', async () => {
  const view = { surfaces: { loaded: new Set([{ image: {} }, { image: {} }]) } }
  const renderer = { initTexture: vi.fn(() => { view.disposed = true }) }
  await uploadSurfaces(renderer, view, () => true, 0)
  expect(renderer.initTexture).toHaveBeenCalledOnce()
})
