import { describe, expect, it } from 'vitest'
import { BufferGeometry, Group, Mesh } from 'three'
import { solidWorlds, worldIds } from '../catalog.js'
import { generate } from '../generate.js'
import { waterPatches } from '../render/lighting/transmission.js'
import { MAX_ROOFS } from '../render/lighting/rain.js'
import { Surfaces, worldPrograms } from '../render/surface.js'

// What three.js compares to decide whether two materials share a program.
const program = (m) => JSON.stringify([m.type, m.vertexShader, m.fragmentShader, Object.entries(m.defines)])
const shared = Object.fromEntries(
  Object.entries(worldPrograms()).map(([name, [, material]]) => [program(material), name]),
)
const nameOf = (material) => shared[program(material)]

// The OpenGL driver takes about a second for each program of this size, so one
// more variant of the shader is felt every time that somebody opens the game.
describe('Programs of the architecture', () => {
  it('draws the finishes of all the worlds with two programs, and one of them where nothing has holes', () => {
    const surfaces = new Surfaces({}, 1)
    for (const id of worldIds) {
      const data = generate(id, '0')
      const used = new Set()
      for (const { mat } of [...data.batches, ...data.parts]) used.add(nameOf(surfaces.material(mat)))
      if (data.reflectors || waterPatches(data.batches).length) used.add('cutout')
      expect([...used].sort(), id).toEqual(solidWorlds.has(id) ? ['main'] : ['cutout', 'main'])
      expect(data.effects.filter((e) => e.type === 'canopy').length, id).toBeLessThanOrEqual(MAX_ROOFS)
    }
    surfaces.dispose()
  }, 30000)

  it('has no other program for a reflected view, whatever it shows', () => {
    const surfaces = new Surfaces({}, 1)
    const geometry = new BufferGeometry()
    const meshes = [
      surfaces.material('concrete'),
      surfaces.material('mesh'),
      surfaces.material('model', [null, 0xffffff, 0.5]),
      surfaces.creature(true),
    ].map((material) => new Mesh(geometry, material))
    expect(meshes.map((m) => nameOf(m.material))).toEqual(['main', 'cutout', 'main', 'creature'])
    const select = surfaces.reflectionPass(new Group().add(...meshes))
    select(true)
    expect(meshes.map((m) => nameOf(m.material))).toEqual(['cutout', 'cutout', 'cutout', 'creature'])
    select(false)
    expect(meshes.map((m) => nameOf(m.material))).toEqual(['main', 'cutout', 'main', 'creature'])
    surfaces.dispose()
  })

  it('reads a constant for every stream that a geometry may lack', () => {
    const [, main] = worldPrograms().main
    const streams = [...main.vertexShader.matchAll(/^layout\(location=(\d+)\) in (\w+) (\w+);/gm)]
    // Three programs share these places. Two streams in one would mix them up.
    const places = streams.flatMap(([, at, type]) =>
      Array.from({ length: type === 'mat4' ? 4 : 1 }, (_, i) => Number(at) + i))
    expect(new Set(places).size).toBe(places.length)
    expect(Math.max(...places)).toBeLessThan(16)
    const optional = streams.map(([, , , name]) => name).filter((name) => !/^(position|normal|uv|skin\w+|surface)$/.test(name))
    expect(Object.keys(main.defaultAttributeValues)).toEqual(expect.arrayContaining(optional))
    // The first column of a real placement ends in zero.
    expect(main.defaultAttributeValues.instanceMatrix[3]).toBe(1)
  })
})
