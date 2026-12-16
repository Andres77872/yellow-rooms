import { describe, expect, it } from 'vitest'
import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Vector3,
} from 'three'
import { generate } from '../generate.js'
import { Builder } from '../builder.js'
import { box, deck } from '../shape.js'
import { PLAYER, Space, pose } from '../space.js'
import { Cycle } from '../cycle.js'
import { Navigation } from '../navigation.js'
import { addCasters, indexLights, sweep } from '../render/shadows.js'
import { MAX_TRACK, record } from '../survey.js'
import { band, compassText, layerAt, locationAt } from '../layers.js'
import { objective } from '../catalog.js'
import { firstEncounter, approachToExit } from '../encounter.js'
import { HUNTER } from '../space.js'

const vec = (p) => new Vector3(...p)
describe('Scenes inside a journey', () => {
  it('keeps a diagonal walk moving around the inside corner of the dress circle landing', () => {
    const space = new Space(generate('theater', '3'))
    const point = vec([-19.885402938905507, 10.456262588500977, -41.74982373223219])
    const goal = vec([-19.74, 10.456262588500977, -41.58])
    expect(space.support(point.clone().add(vec([0.014, 0, 0.017])))).toBe(-Infinity)
    for (let i = 0; i < 13; i++) {
      const old = point.clone()
      space.move(point, 0.014, 0.017, PLAYER.height)
      expect(space.valid(point.toArray())).toBe(true)
      expect(old.distanceTo(point)).toBeLessThanOrEqual(0.0221)
    }
    expect(point.distanceTo(goal)).toBeLessThan(0.069)
    space.dispose()
  }, 30000)
  it('keeps a touching passenger in the turning car without wedging it against its own wall', () => {
    const world = generate('train', '1', 3),
      space = new Space(world)
    // Captured on a moving departure, between two Timetable stops.
    space.set(0.4569444444444464)
    const pos = vec([11.468774405476442, 0, -63.29929166156324])
    const passenger = { pos, agent: PLAYER, height: PLAYER.height, yaw: 0 }
    space.support(pos)
    const group = space.supportGroup
    expect(group).toBeGreaterThan(0)
    const local = pos.clone().applyMatrix4(space.inverses[group])
    for (let tick = 0; tick < 160; tick++)
      expect(space.advance(space.amount - 1 / 720, [passenger])).toBe(true)
    expect(local.distanceTo(pos.clone().applyMatrix4(space.inverses[group]))).toBeLessThan(1e-6)
    space.dispose()
  }, 30000)
  it.each([
    ['2', [26.18447789081756, 5.412692070007324, 38.47027680535705], [-0.0136, 0.01599]],
    ['18', [3.267930327238689, -4.889999866485596, -3.0320697148109392], [-0.02428, -0.02428]],
  ])(
    'slides around the edge of a rail or case on the Theater walk, seed %s',
    (seed, from, [x, z]) => {
      const space = new Space(generate('theater', seed))
      const start = vec(from),
        p = start.clone()
      for (let i = 0; i < 4; i++) {
        const old = p.clone()
        space.move(p, x, z, PLAYER.height)
        expect(p.distanceTo(old)).toBeLessThanOrEqual(Math.hypot(x, z) + 1e-5)
        expect(space.valid(p.toArray())).toBe(true)
      }
      expect(p.distanceTo(start)).toBeGreaterThan(0.046)
      space.dispose()
    },
    30000,
  )
  it('keeps a single-file entrance clear and picks a connected side approach in an open room', () => {
    for (const width of [1.5, 30]) {
      const b = new Builder('test', 'encounter')
      b.start([0, 0, 0], [0, 0, -1])
      b.exit([0, 0, -54], [0, 0, -55])
      deck(b, 'iron', [0, 0, 1], [0, 0, -56], width)
      const space = new Space(b.finish())
      const nav = new Navigation(space, HUNTER)
      const path = approachToExit(Array.from({ length: 180 }, (_, i) => [0, 0, -0.3 * i]))
      const chosen = firstEncounter(space, nav, new Vector3(), path)
      expect(chosen.delayed).toBe(width < 2)
      if (width > 2) {
        expect(chosen.path.length).toBeGreaterThan(20)
        expect(Math.abs(chosen.from.x)).toBeGreaterThan(4)
        expect(chosen.path.at(-1).p.length()).toBeLessThan(0.45)
      }
      space.dispose()
    }
  })
  it('Terminal changes the available gate and retracts a descending shutter over an occupied bridge', () => {
    const data = generate('terminal', '0'),
      space = new Space(data)
    const [first, last] = data.gatePairs
    expect(data.gatePairs).toHaveLength(2)
    expect(space.valid(first.p)).toBe(true)
    expect(space.valid(last.p)).toBe(false)
    const cycle = new Cycle(space)
    cycle.request()
    const passenger = { pos: vec(first.p), height: PLAYER.height, agent: PLAYER }
    let held = false
    for (let step = 0; step < 900; step++) {
      cycle.tick(1 / 90, [passenger])
      if (cycle.held) {
        held = true
        break
      }
    }
    expect(held).toBe(true)
    expect(space.valid(first.p)).toBe(true)
    expect(cycle.target).toBe(0)
    for (let i = 0; i < 900 && cycle.moving; i++) cycle.tick(1 / 90, [])
    expect(space.amount).toBe(0)
    cycle.request()
    for (let i = 0; i < 900 && space.amount < 1; i++) cycle.tick(1 / 90, [])
    expect(space.valid(first.p)).toBe(false)
    expect(space.valid(last.p)).toBe(true)
    space.dispose()
  }, 30000)

  it('Hotel puts guests on the piano bar floor and provides a genuine stair shortcut through linen', () => {
    const data = generate('hotel', '0')
    const space = new Space(data),
      n = new Navigation(space)
    const lobby = data.landmarks.find(({ name }) => name === 'Lobby lounge')
    const route = n.path(vec(data.spawn.p), vec(lobby.p))
    expect(route.length).toBeGreaterThan(0)
    expect(locationAt(data, route.at(-1).p)).toBe('Piano bar')
    const { bottom, top } = data.serviceStairs
    const transfer = n.path(vec(bottom), vec(top))
    expect(transfer.length).toBeGreaterThan(10)
    const length = transfer.slice(1).reduce((s, v, i) => s + v.p.distanceTo(transfer[i].p), 0)
    expect(length).toBeLessThan(33)
    space.dispose()
  }, 30000)

  it('House alternates every coat closet between different usable rooms away from the next wardrobe', () => {
    const data = generate('house', '0'),
      space = new Space(data)
    const wardrobes = data.mechanisms.filter((m) => m.destinations)
    expect(wardrobes.length).toBeGreaterThan(2)
    for (const phase of [0, 1]) {
      space.set(phase)
      for (const m of wardrobes) {
        const dest = m.destinations[phase].p
        expect(space.valid(dest)).toBe(true)
        expect(space.valid(m.arrival)).toBe(true)
        expect(vec(dest).distanceTo(vec(m.destinations[1 - phase].p))).toBeGreaterThan(1)
        for (const other of wardrobes)
          expect(vec(other.p).distanceTo(vec(dest))).toBeGreaterThan(other.radius)
      }
    }
    space.dispose()
  }, 30000)

  it('keeps elevations distinct on deep play frames and names the intended destination', () => {
    const data = generate('playplace', '0', 7)
    for (const [i, s] of data.storeys.entries()) {
      expect(s.name).toBeTruthy()
      expect(layerAt(data.storeys, s.y)).toEqual(s)
      expect(band(data.storeys, i).top).toBeGreaterThan(s.y)
    }
    expect(compassText(48.8, -12.3)).toBe('49 m direct · 12 m below')
    expect(compassText(4.6, 0.17)).toBe('5 m direct')
    expect(objective({ family: 'suburb', address: 748 })).toContain('748')
    expect(objective({ family: 'office', spawn: { p: [0, 7, 0] }, exit: { p: [0, 0, 0] } })).toContain(
      'down',
    )
  }, 30000)
})

describe('Local survey and lighting', () => {
  it('the survey stops at moved rails that remain transparent to sight', () => {
    const b = new Builder('test', 'survey')
    b.start([0, 0, 0], [1, 0, 0])
    b.exit([6, 0, 0], [7, 0, 0])
    deck(b, 'wood', [-1, 0, 0], [9, 0, 0], 3)
    b.motion({ delta: [3, 0, 0] }, () => box(b, 'mesh', [2, 0, 0], 0.1, 1.4, 3, 0, 'rail'))
    const space = new Space(b.finish()),
      eye = vec([0, 0.71, 0]),
      east = vec([1, 0, 0])
    expect(space.visible(eye, vec([6, 0.71, 0]))).toBe(true)
    expect(space.reach(eye, east, 9)).toBeCloseTo(1.95)
    space.set(0.5)
    expect(space.reach(eye, east, 9)).toBeCloseTo(3.45)
    space.dispose()
    const track = []
    for (let i = 0; i < MAX_TRACK + 4; i++) record(track, east.clone().multiplyScalar(i))
    record(track, east.clone().multiplyScalar(MAX_TRACK + 3.03))
    expect(track).toHaveLength(MAX_TRACK)
    expect(track[0]).toEqual([4, 0, 0])
  })
  it('rotating shadow bounds include the entire stroke, even when both stops miss a lamp', () => {
    const box = new Box3(vec([5, 2, -3]), vec([8, 4, 3]))
    for (const spec of [
      { spin: Math.PI, pivot: [4, 0, 1] },
      { roll: 3, pivot: [0, 1, 0] },
      { delta: [-17, 4, 0] },
    ]) {
      const swept = sweep(box, spec)
      for (let i = 0; i <= 50; i++) {
        const transform = pose(new Matrix4(), spec, i / 50)
        expect(swept.containsBox(box.clone().applyMatrix4(transform))).toBe(true)
      }
    }
  })
  it('groups material parts for depth without dropping a single triangle or reusing far lamps', () => {
    const m = new MeshBasicMaterial(),
      source = new Group()
    for (let i = 0; i < 2; i++) {
      const geometry = new BufferGeometry()
      geometry.setAttribute(
        'position',
        new BufferAttribute(new Float32Array([0, 0, i, 1, 0, i, 0, 1, i]), 3),
      )
      source.add(new Mesh(geometry, m))
    }
    const holder = new Group(),
      draw = new InstancedMesh(source.children[0].geometry, m, 12)
    const placements = Array.from({ length: 12 }, (_, i) => ({ p: [i * 6, 0, 0] }))
    for (const [i, { p }] of placements.entries()) draw.setMatrixAt(i, new Matrix4().makeTranslation(...p))
    addCasters(holder, source, draw, placements, m)
    expect(holder.children).toHaveLength(3)
    expect(
      holder.children.reduce(
        (n, mesh) => n + (mesh.count * mesh.geometry.attributes.position.count) / 3,
        0,
      ),
    ).toBe(24)
    const lamps = [
      { p: [0, 17, 0], radius: 2 },
      { p: [50, 6, 0], radius: 3 },
      { p: [-50, 1, 0], radius: 5, group: 1 },
    ]
    indexLights(lamps, [new Group(), holder], [{ delta: [0, 6, 0] }])
    expect(lamps.map((l) => l.dynamic)).toEqual([false, true, true])
  })
})
