import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { worlds } from '../catalog.js'
import { generate } from '../generate.js'
import { PLAYER, Space } from '../space.js'
import { Cycle } from '../cycle.js'
import { Navigation } from '../navigation.js'
import { Explorer, beltVelocity } from '../explorer.js'

const point = (p) => new Vector3(...p)
function traveller(data) {
  // No document, mouse or WebGL. Drive the production controller with
  // analogue inputs. Do not edit position or velocity during a traversal.
  return Object.assign(Object.create(Explorer.prototype), {
    pos: point(data.spawn.p),
    vel: new Vector3(),
    eye: 1.66,
    move: { x: 0, z: 0 },
    keys: new Set(),
    state: { stamina: 1 },
    speedMul: 1,
    vy: 0,
    grounded: true,
    low: false,
    yaw: 0,
  })
}

function follow(space, route) {
  const actor = traveller(space.data),
    target = new Vector3()
  for (let i = 0; i < route.length; i++) {
    actor.keys.clear()
    if (route[i].low || route[i + 1]?.low) actor.keys.add('KeyC')
    for (let frames = 0; frames < 160; frames++) {
      target.subVectors(route[i].p, actor.pos)
      target.y = 0
      if (target.length() < 0.023) break
      // A proportional steering force, damped by the current velocity.
      target.multiplyScalar(6.8).addScaledVector(actor.vel, -0.28)
      const belt = space.data.belts && beltVelocity(space, actor.pos)
      if (belt) {
        target.x -= 1.28 * belt[0]
        target.z -= 1.28 * belt[1]
      }
      actor.setMove(target.x / 3.09, -target.z / 3.09, false)
      actor.step(1 / 90, space)
      if (actor.pos.y < space.data.drop) throw Error('Unintended fall at waypoint ' + i)
      if (frames === 159) throw Error('Could not travel to ' + route[i].p.toArray())
    }
  }
  return actor.pos
}

describe('First-person traversal', () => {
  it.each(Object.keys(worlds))(
    'walks %s, seed 0, using stick input at both endpoints',
    (id) => {
      const data = generate(id, '0')
      const space = new Space(data)
      const nav = new Navigation(space)
      for (const amount of [0, 1]) {
        space.set(amount)
        const goal = point(data.exit.p)
        const path = nav.path(point(data.spawn.p), goal)
        expect(path.length).toBeGreaterThan(2)
        expect(follow(space, path).distanceTo(goal)).toBeLessThan(0.86)
      }
      space.dispose()
    },
    30000,
  )
  it.each(['train', 'lattice', 'tower', 'hotel', 'playplace'])(
    'boards, rides and steps off the %s support',
    (id) => {
      const data = generate(id, '0')
      const space = new Space(data)
      const probe = data.probes.find((p) => p.group && data.motions[p.group - 1].carry)
      const passenger = { pos: point(probe.p), height: PLAYER.height, yaw: 0 }
      const nav = new Navigation(space)
      expect(nav.path(point(data.spawn.p), passenger.pos).length).toBeGreaterThan(0)
      const clock = new Cycle(space)
      clock.request()
      for (let n = 0; n < 1000 && space.amount < 1; n++) clock.tick(1 / 90, [passenger])
      expect(space.amount).toBe(1)
      expect(passenger.pos.distanceTo(point(probe.p))).toBeGreaterThan(2)
      expect(space.valid(passenger.pos.toArray())).toBe(true)
      expect(nav.path(passenger.pos, point(data.exit.p)).length).toBeGreaterThan(0)
      if (id === 'train') expect(Math.abs(passenger.yaw)).toBeGreaterThan(0.08)
      space.dispose()
    },
    30000,
  )
  it('leaves the marked siphon impassable for the tall actor even in low water', () => {
    const data = generate('sewer', '0')
    const space = new Space(data)
    const spot = data.probes.find((p) => p.type === 'duck')
    expect(space.valid(spot.p)).toBe(false)
    expect(space.valid(spot.p, PLAYER.low)).toBe(true)
    const dry = space.depth(point(spot.p))
    expect(dry).toBe(0)
    space.set(1)
    // At rest the plane sits 6 mm below the channel bed. Its 610 mm
    // stroke therefore produces 604 mm of water at this particular point.
    expect(space.depth(point(spot.p))).toBeCloseTo(0.604, 4)
    space.dispose()
  })
  it('still lets the player fall beyond the actual rim', () => {
    const data = generate('tower', '0')
    const actor = traveller(data),
      space = new Space(data)
    actor.pos.set(100, 0, 100)
    for (let i = 0; i < 150; i++) actor.step(1 / 90, space)
    expect(actor.pos.y).toBeLessThan(data.drop)
    space.dispose()
  })
})
