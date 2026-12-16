import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { worlds } from '../catalog.js'
import { generate } from '../generate.js'
import { PLAYER, Space } from '../space.js'
import { Cycle } from '../cycle.js'
import { layerAt, locationAt } from '../layers.js'
import { dimensions, validDimensions, middle } from '../dimensions.js'
import { adjacent, installPassages, returnPassage } from '../passages.js'
import { SectorStream } from '../stream.js'
import { certify } from '../qualification.js'
import { checkpoint, restore, validSave } from '../checkpoint.js'

function geometry(data) {
  const hash = createHash('sha256')
  for (const item of [...data.bodies, ...data.batches, ...(data.parts ?? [])]) {
    for (const field of ['position', 'matrices', 'index', 'normal', 'uv', 'color', 'emitter', 'finish'])
      if (item[field]) hash.update(item[field])
  }
  hash.update(JSON.stringify([data.motions, data.props, data.lights, data.effects, data.climate]))
  return hash.digest('hex')
}

function supportedCenter(data) {
  const {
    spawn,
    storeys,
    center,
    dimensions: { levels },
  } = data
  expect(storeys).toHaveLength(levels)
  expect(layerAt(storeys, spawn.p[1])).toBe(storeys[middle(levels)])
  expect(storeys.every((s, i) => s.name && (!i || storeys[i - 1].y < s.y))).toBe(true)
  const space = new Space(data)
  try {
    let clear = true
    for (const phase of [0, 0.5, 1]) {
      space.set(phase)
      expect(space.valid(spawn.p)).toBe(true)
      expect(space.supportGroup).toBe(0)
      clear &&= space.valid(center, PLAYER.height, { ...PLAYER, radius: 0.42 }) && !space.supportGroup
    }
    if (clear) {
      expect(spawn.p[0]).toBeCloseTo(center[0])
      expect(spawn.p[2]).toBeCloseTo(center[2])
    }
  } finally {
    space.dispose()
  }
}

describe('Adjustable New Worlds', () => {
  it('normalizes URL inputs independently of the expedition number', () => {
    expect(dimensions({ size: '__proto__', levels: '0' })).toEqual({ size: 'medium', levels: 3 })
    expect(dimensions({ size: 'extra-large', levels: '828' })).toEqual({ size: 'extra-large', levels: 21 })
    expect(dimensions({ levels: '3.5' }).levels).toBeNull()
    expect(dimensions({ levels: null }).levels).toBeNull()
    expect(validDimensions({ size: 'large', levels: 22 })).toBe(false)
    expect([3, 4, 5, 20, 21].map(middle)).toEqual([1, 2, 2, 10, 10])
  })

  it.each(Object.keys(worlds))(
    '%s keeps the native geometry at its original count and grows in area',
    (family) => {
      const original = generate(family, '0')
      const levels = original.storeys.length
      const medium = generate(family, '0', 1, 0, { size: 'medium', levels })
      expect(geometry(medium)).toBe(geometry(original))
      expect(medium.entrance).toEqual(original.spawn)
      supportedCenter(medium)
      const smaller = generate(family, '0', 1, 0, { size: 'small', levels })
      expect(smaller.area).toBeLessThan(medium.area)
      const bigger = generate(family, '0', 1, 0, { size: 'large', levels })
      expect(bigger.area).toBeGreaterThan(medium.area)
    },
    60000,
  )

  it('keeps all 21 storeys in a single expedition, including after a repair', () => {
    const data = generate('house', 'annex', 8, 1, { size: 'small', levels: 21 })
    expect(data.level).toBe(8)
    expect(data.dimensions).toEqual({ size: 'small', levels: 21 })
    supportedCenter(data)
    expect(data.area).toBeGreaterThan(5 * generate('house', 'annex', 8, 1, { size: 'small', levels: 3 }).area)
  }, 30000)

  it('loads only the visible neighbour, cancels superseded work and waits for Use', async () => {
    const east = { p: [7, 0, 0], direction: 0, floor: 1 }
    const west = { p: [-7, 0, 0], direction: 2, floor: 1 }
    const data = { spawn: { p: [0, 0, 0] }, region: { x: 3, z: 4 }, passages: [east, west] }
    const player = { pos: new Vector3(), camera: { position: new Vector3(0, 1.66, 0) } }
    const space = { data, amount: 0, visible: () => false }
    const engine = { player, space, cycle: { time: 1 } }
    const stream = new SectorStream(engine)
    const work = []
    stream.build = async (region, signal) => {
      work.push({ region, signal })
    }
    stream.update()
    player.pos.x = 5
    stream.update()
    space.visible = () => true
    player.pos.y = 4
    stream.update()
    expect(work).toHaveLength(0)
    player.pos.y = 0
    stream.update()
    stream.update()
    expect(work.map((w) => w.region)).toEqual([{ x: 4, z: 4 }])
    player.pos.x = -6
    stream.update()
    expect(work[0].signal.aborted).toBe(true)
    expect(work[1].region).toEqual({ x: 2, z: 4 })
    await stream.ready
    const arrival = { ...east, floor: 0 }
    stream.prepared = { space: { data: { passages: [arrival] }, set() {}, valid: () => true } }
    stream.update()
    expect(engine.crossing).toBeUndefined()
    stream.use(west)
    expect(engine.crossing).toMatchObject({ departure: west, passage: arrival })
    const previous = { departure: west, arrival }
    expect(returnPassage([west, { ...west, floor: 0 }], arrival, previous)).toBe(west)
  })

  it('retains local landmarks alongside the floor number on irregular terrain', () => {
    const data = {
      storeys: [0, 3, 6, 9].map((y) => ({ y })),
      dimensions: { size: 'medium', levels: 4 },
      family: 'suburb',
      homes: [{ number: 21, p: [15, 0, 0], wide: 4, depth: 4, stories: 4, height: 3 }],
    }
    expect(locationAt(data, new Vector3(15, 9, 0))).toBe('Floor 4/4  ·  21  /  Attic')
    expect(locationAt(data, new Vector3(15, 6, 0))).toContain('Upstairs')
  })

  it('can cross, return, regenerate and continue in a distant sector', () => {
    const layout = { size: 'extra-large', levels: 3 }
    const region = { x: -100000, z: 87654 }
    const options = { ...layout, region }
    const data = generate('house', '0', 1, 0, options)
    let links
    expect(
      certify(data, [0, 1], (result) => {
        links = result
      }),
    ).toHaveLength(2)
    expect(new Set(links.map((g) => g.direction))).toEqual(new Set([0, 1, 2, 3]))
    const signature = geometry(data)
    const other = generate('house', '0', 1, 0, { ...layout, region: adjacent(region, 0) })
    expect(geometry(other)).not.toBe(signature)
    expect(geometry(generate('house', '0', 1, 0, { ...layout, region: adjacent(other.region, 2) }))).toBe(
      signature,
    )
    const gate = returnPassage(links, { floor: 1, direction: 2 })
    expect(gate.direction).toBe(0)
    installPassages(data, links)
    expect(data.mechanisms.some((c) => c.passage === gate)).toBe(true)
    const space = new Space(data)
    try {
      const player = {
        pos: new Vector3(...gate.p),
        grounded: true,
        low: false,
        pitch: 0,
        yaw: 0,
        place(pose) {
          this.pos.fromArray(pose.p)
        },
      }
      const state = {
        mapFamily: 'house',
        level: 1,
        seedText: '0',
        stamina: 1,
        sanity: 0.9,
        battery: 0.86,
        flashlightOn: true,
      }
      const session = { player, state, space, cycle: new Cycle(space) }
      const saved = JSON.parse(JSON.stringify(checkpoint(session)))
      expect(saved.dimensions).toEqual(layout)
      expect(saved.region).toEqual(region)
      expect(validSave({ ...saved, region: { x: 1.5, z: 3 } }, 'house')).toBe(false)
      expect(restore(session, { ...saved, region: other.region })).toBe(false)
      expect(restore(session, { ...saved, dimensions: { ...layout, levels: 4 } })).toBe(false)
      player.pos.set(0, 0, 0)
      expect(restore(session, saved)).toBe(true)
      expect(player.pos.toArray()).toEqual(gate.p)
    } finally {
      space.dispose()
    }
  }, 45000)
})
