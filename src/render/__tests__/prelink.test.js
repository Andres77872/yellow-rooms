import { it, vi, expect } from 'vitest'
import { prelink, submit, uploadSurfaces } from '../prelink.js'

function fixture() {
  const gl = { isContextLost: vi.fn(() => false), getExtension: () => ({ COMPLETION_STATUS_KHR: 3 }),
    getProgramParameter: vi.fn(() => false) }
  const renderer = { getContext: () => gl, info: { programs: [{ program: {} }] }, compile: vi.fn(),
    getRenderTarget: () => null, setRenderTarget: vi.fn() }
  return { renderer, gl }
}

it('stops polling after teardown or material release without querying retired programs', async () => {
  for (const mode of ['teardown', 'loss', 'material', 'replacement']) {
    const { renderer, gl } = fixture()
    let enabled = true
    const linked = prelink(renderer, () => enabled)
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
  expect(await prelink(renderer, () => true, 0)).toBe(false)
  gl.getProgramParameter.mockReturnValue(true)
  expect(await prelink(renderer, () => true)).toBe(true)
  gl.getExtension = () => null
  expect(await prelink(renderer, () => true)).toBe(false)
  expect(gl.getProgramParameter).toHaveBeenCalledTimes(2)
})

it('submits each mesh in the material of its pass and the buffer that receives it, and gives both back', () => {
  const { renderer, gl } = fixture()
  const camera = {}, buffer = {}
  const own = {}, depth = {}
  const wall = { material: own }, net = { material: own }
  let bound = null
  const built = []
  renderer.getRenderTarget = () => bound
  renderer.setRenderTarget = target => { bound = target }
  renderer.compile = (mesh, seen) => built.push([mesh, mesh.material, bound, seen])
  submit(renderer, camera, buffer, [[wall, own], [wall, depth], [net, own]])
  expect(built).toEqual([[wall, own, buffer, camera], [wall, depth, buffer, camera], [net, own, buffer, camera]])
  expect(built[1][1]).toBe(depth)
  expect(wall.material).toBe(own)
  expect(bound).toBe(null)
  // It never asks about a program: the answer would wait for the driver.
  expect(gl.getProgramParameter).not.toHaveBeenCalled()
})

it('leaves the scene as it was when the driver refuses a program or the context is lost', () => {
  const { renderer, gl } = fixture()
  const own = {}, wall = { material: own }
  let bound = null
  renderer.getRenderTarget = () => bound
  renderer.setRenderTarget = target => { bound = target }
  renderer.compile = vi.fn(() => { throw Error('Lost') })
  submit(renderer, {}, {}, [[wall, {}]])
  expect(wall.material).toBe(own)
  expect(bound).toBe(null)
  gl.isContextLost.mockReturnValue(true)
  submit(renderer, {}, {}, [[wall, {}]])
  expect(renderer.compile).toHaveBeenCalledOnce()
})

it('stops the texture upload batch if a newer scene replaces it', async () => {
  const view = { surfaces: { loaded: new Set([{ image: {} }, { image: {} }]) } }
  const renderer = { initTexture: vi.fn(() => { view.disposed = true }) }
  await uploadSurfaces(renderer, view, () => true, 0)
  expect(renderer.initTexture).toHaveBeenCalledOnce()
})
