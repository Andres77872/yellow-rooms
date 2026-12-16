import { describe, expect, it, vi } from 'vitest'
import { Vector3 } from 'three'
import { Builder } from '../builder.js'
import { Space, HUNTER } from '../space.js'
import { box, deck, strip } from '../shape.js'
import { Hunter, Encounter } from '../hunter.js'
import { Cycle } from '../cycle.js'
import { checkpoint, validSave } from '../checkpoint.js'
import { Navigation } from '../navigation.js'
import { bands, nearbyEncounter } from '../encounter.js'
import { certify } from '../qualification.js'
import { GameState } from '../../core/GameState.js'
import { STALKER_LOST_TIME, HUSK_TOUCH, PURSUER_BAND_MIN, STALKER_VISIBLE_MIN } from '../../core/constants.js'
import { generate } from '../generate.js'

function testRoom() {
  const b = new Builder('test', 'actor')
  b.start([0, 0, 0], [0, 0, -1])
  b.exit([0, 0, -9], [0, 0, -10])
  deck(b, 'wood', [0, 0, 2], [0, 0, -10], 5)
  b.motion({ delta: [0, -3, 0] }, () => box(b, 'wood', [0, 0, -1.6], 5, 2.3, 0.23))
  return b.finish()
}

describe('Actor line of sight and room publication', () => {
  it('never admits a one-way or phase-dependent dead end', () => {
    const data = testRoom()
    expect(certify(data, [1])?.[0].length).toBeGreaterThan(0)
    expect(certify(data, [0])).toBeNull()
    expect(certify(data)).toBeNull()
  })
  it('generates independent, repeatable repair candidates for the same public seed', () => {
    const data = generate('house', 'readable', 4, 1)
    expect(data.seed).toBe('readable')
    expect(data.attempt).toBe(1)
    const signature = data.landmarks
    expect(generate('house', 'readable', 4, 1).landmarks).toEqual(signature)
    expect(generate('house', 'readable', 4, 0).landmarks).not.toEqual(signature)
  })
  it('a blocking door stops the light and pursuit, then the beam pins the figure through the opening', () => {
    const space = new Space(testRoom())
    const player = {
      pos: new Vector3(),
      height: 1.78,
      camera: { getWorldDirection: (out) => out.set(0, 0, -1) },
    }
    const engine = {
      player,
      state: Object.assign(new GameState(), { flashlightOn: true }),
      cycle: { moving: false },
      audio: { entityThump: vi.fn() },
      settings: { get: () => false },
    }
    const hunter = new Hunter(space, player, 'stalker', { postMessage: vi.fn() })
    hunter.pos = new Vector3(0, 0, -3)
    hunter.route = [player.pos]
    hunter.next = 10
    for (let i = 0; i < 75; i++) expect(hunter.tick(1 / 60, engine)).toBe(false)
    expect(hunter.pos.z).toBeLessThan(-1.9)
    expect(engine.state.stareCharge).toEqual(0)
    space.set(1)
    const before = hunter.pos.clone()
    hunter.tick(1 / 60, engine)
    expect(hunter.stateLabel).toBe('frozen')
    expect(engine.state.stareCharge).toBeGreaterThan(0)
    expect(hunter.pos.equals(before)).toBe(true)
    engine.state.flashlightOn = false
    let caught = false
    for (let i = 0; i < 100; i++)
      if (hunter.tick(1 / 60, engine)) {
        caught = true
        break
      }
    expect(caught).toBe(true)
    space.dispose()
  })
})
function fixture(kind, z = -3, data = testRoom()) {
  const space = new Space(data)
  space.set(1)
  const player = {
    pos: new Vector3(),
    height: 1.78,
    camera: { position: new Vector3(0, 1.66, 0), getWorldDirection: (out) => out.set(0, 0, 1) },
  }
  const engine = {
    player, state: new GameState(), cycle: { moving: false },
    audio: { entityThump: vi.fn() }, settings: { get: () => false },
  }
  const worker = { postMessage: vi.fn() }
  const actor = new Hunter(space, player, kind, worker)
  actor.pos = new Vector3(0, 0, z)
  actor.next = 0
  return { actor, space, player, engine, worker }
}

describe('The three roles in New Worlds', () => {
  it('can approach across many floors without shrinking the follower spawn distance', () => {
    const b = new Builder('test', 'spiral')
    const start = new Vector3(0, 0, 5.4)
    b.start(start.toArray(), [1, 0, 5.4])
    b.exit([0, 22.5, 5.4], [1, 22.5, 5.4])
    // Five turns rise 4.5 m each. The first safe point is over 90 m
    // away along the ramp despite its small straight-line separation.
    strip(b, 'wood', Array.from({ length: 161 }, (_, i) => {
      const angle = i * Math.PI / 16
      return [4.5, 6.3].map((r) => [r * Math.sin(angle), 4.5 * i / 32, r * Math.cos(angle)])
    }), 'floor')
    const space = new Space(b.finish())
    const nav = new Navigation(space, { ...HUNTER, low: 0.98 })
    const choice = nearbyEncounter(space, nav, start, 'pursuer', null, [], 0.2)
    expect(choice.from).not.toBeNull()
    expect(choice.from.distanceTo(start)).toBeGreaterThanOrEqual(PURSUER_BAND_MIN)
    expect(choice.path.at(-1).p.distanceTo(start)).toBeLessThan(0.6)
    space.dispose()
  })

  it('uses connected ground, preserves the safe path and keeps a visible ambush at a distance', () => {
    const b = new Builder('test', 'corridor')
    b.start([0, 0, 0], [0, 0, -1])
    b.exit([0, 0, -40], [0, 0, -41])
    deck(b, 'wood', [0, 0, 1], [0, 0, -42], 7)
    const space = new Space(b.finish())
    const nav = new Navigation(space, { ...HUNTER, low: 0.98 })
    const start = new Vector3(), forward = new Vector3(0, 0, -1)
    const walk = Array.from({ length: 81 }, (_, i) => [0, 0, -i * 0.5, 1.32])
    const avoid = []
    for (const kind of ['pursuer', 'husk', 'stalker']) {
      const { from, path } = nearbyEncounter(space, nav, start, kind, forward, kind === 'husk' ? walk : avoid, 0.4)
      expect(from.length()).toBeGreaterThanOrEqual(bands[kind][0])
      expect(from.length()).toBeLessThanOrEqual(bands[kind][1])
      if (kind === 'husk') {
        expect(Math.abs(from.x)).toBeGreaterThan(1.2)
        expect(path).toEqual([])
      } else {
        expect(path.at(-1).p.distanceTo(start)).toBeLessThan(0.5)
        if (kind === 'stalker') expect(from.length()).toBeGreaterThanOrEqual(STALKER_VISIBLE_MIN)
      }
      for (const point of avoid) expect(from.distanceTo(new Vector3(...point))).toBeGreaterThanOrEqual(2.5)
      avoid.push(from.toArray())
    }
    // The wall hides the entire approach until half a metre from the
    // target. Even an open path cannot start a meaningful ambush here.
    vi.spyOn(space, 'visible').mockImplementation((a, b) => a.distanceTo(b) < 0.5)
    expect(nearbyEncounter(space, nav, start, 'stalker', forward, [], 0.4).from).toBeNull()
    space.dispose()
  })

  it('faces the clear first turn instead of pointing through a wall at the player', () => {
    const { actor, player, space } = fixture('stalker')
    player.pos.z = 1.8
    actor.receive({
      id: 0, amount: 1, spawning: true, from: [0, 0, -7],
      dest: player.pos.toArray(), route: [[0, 0, -7], [1, 0, -7], [1, 0, -6]],
    })
    expect(actor.yaw).toBeCloseTo(Math.PI / 2)
    space.dispose()
  })

  it.each(['husk', 'pursuer', 'stalker'])('%s cannot touch across a low rail even when the eyes have sight', (kind) => {
    const b = new Builder('test', 'railing')
    b.start([0, 0, 2], [0, 0, 1])
    b.exit([0, 0, -2], [0, 0, -3])
    deck(b, 'wood', [0, 0, 3], [0, 0, -3], 4)
    box(b, 'iron', [0, 0, 0], 4, 1.07, 0.08, 0, 'rail')
    const { actor, player, space, engine } = fixture(kind, -0.37, b.finish())
    player.pos.z = 0.37
    actor.next = 4
    expect(actor.tick(0.05, engine)).toBe(false)
    expect(actor.damage).toBe(0)
    player.pos.z = -0.86
    expect(actor.tick(0.05, engine)).toBe(true)
    space.dispose()
  })

  it('resumes the three independent actors, retaining grace, sight memory and cooldowns', () => {
    const { engine, player, space } = fixture('husk')
    const kinds = ['husk', 'pursuer', 'stalker']
    const encounters = []
    vi.stubGlobal('Worker', class {
      postMessage = vi.fn()
      terminate = vi.fn()
    })
    try {
      Object.assign(player, { grounded: true, yaw: 0, pitch: 0, low: false })
      engine.state.seedText = 'actor'
      engine.space = space
      engine.cycle = new Cycle(space)
      const create = (saved) => {
        const encounter = new Encounter(space, player, saved, kinds)
        encounters.push(encounter)
        return encounter
      }
      engine.encounter = create(null)
      const { husk, pursuer, stalker } = engine.encounter.actors
      husk.pos = new Vector3(0, 0, -7)
      husk.yaw = 1.8
      pursuer.pos = new Vector3(0, 0, -4)
      pursuer.grace = 0.25
      stalker.pos = new Vector3(0, 0, -2)
      stalker.lastSeen.set(0.5, 0, -1)
      stalker.lost = 0.8
      const saved = JSON.parse(JSON.stringify(checkpoint(engine)))
      expect(validSave(saved, 'office')).toBe(true)
      expect(saved.actors.husk).toMatchObject({ p: [0, 0, -7], yaw: 1.8 })
      const resumed = create(saved)
      expect(resumed.actors.pursuer.pos.toArray()).toEqual([0, 0, -4])
      expect(resumed.actors.pursuer.grace).toBe(0.25)
      expect(resumed.actors.stalker.lost).toBe(0.8)
      expect(resumed.actors.stalker.lastSeen.toArray()).toEqual([0.5, 0, -1])
      expect(resumed.actors.husk.yaw).toBe(1.8)
      const landing = create({ actors: saved.actors, reentering: true })
      expect(landing.actors.pursuer.pos).toBeNull()
      expect(landing.actors.stalker.pos).toBeNull()
      stalker.retire(12)
      const dormant = create(checkpoint(engine))
      expect(dormant.actors.stalker.pos).toBeNull()
      expect(dormant.actors.stalker.next).toBe(12)
      saved.actors.stalker.lost = -10
      expect(validSave(saved, 'office')).toBe(false)
      delete saved.actors
      saved.hunter = [0, 0, -5]
      expect(validSave(saved, 'office')).toBe(true)
      expect(create(saved).actors.pursuer.pos.z).toBe(-5)
    } finally {
      for (const encounter of encounters) encounter.dispose()
      vi.unstubAllGlobals()
      space.dispose()
    }
  })

  it('anchors the hazard, drains nearby players once per tick and kills on touch', () => {
    const { actor, engine, player, space } = fixture('husk', -2)
    const encounter = Object.assign(Object.create(Encounter.prototype), { actors: { husk: actor }, list: [actor] })
    const start = actor.pos.clone()
    expect(encounter.tick(0.5, engine)).toBe(false)
    expect(engine.state.sanity).toBeCloseTo(1 - actor.damage * 0.5)
    expect(engine.state.sanity).toBeLessThan(1)
    space.set(0)
    expect(encounter.tick(0.1, engine)).toBe(false)
    expect(actor.damage).toBe(0)
    space.set(1)
    player.pos.z = -2 + HUSK_TOUCH * 0.8
    expect(encounter.tick(0.01, engine)).toBe(true)
    expect(actor.pos.equals(start)).toBe(true)
    expect(encounter.occupants(player)).toEqual([player])
    space.dispose()
  })

  it('tracks a player looking away, loses sight behind a door and forgets the old plan', () => {
    const { actor, engine, player, space, worker } = fixture('stalker')
    actor.tick(0.1, engine)
    const message = worker.postMessage.mock.calls[0][0]
    expect(actor.lost).toBe(STALKER_LOST_TIME)
    space.set(0)
    player.pos.x = 1
    actor.tick(2.5, engine)
    expect(actor.pos).not.toBeNull()
    expect(actor.lastSeen.x).toBe(0)
    actor.tick(0.51, engine)
    expect(actor.pos).toBeNull()
    expect(actor.next).toBeGreaterThan(0)
    actor.receive({ ...message, amount: 0, from: [0, 0, -3], route: [[0, 0, -2]] })
    expect(actor.pos).toBeNull()
    expect(actor.route).toEqual([])
    space.dispose()
  })

  it('keeps the follower alive behind cover and moves more slowly than the attacker', () => {
    const slow = fixture('pursuer', -2)
    const fast = fixture('stalker', -2)
    slow.engine.state.flashlightOn = true
    for (const { actor, engine } of [slow, fast]) actor.tick(0.1, engine)
    expect(slow.actor.pos.z).toBeGreaterThan(-2)
    expect(slow.actor.pos.z).toBeLessThan(fast.actor.pos.z)
    slow.space.set(0)
    slow.actor.tick(6, slow.engine)
    expect(slow.actor.pos).not.toBeNull()
    slow.space.dispose()
    fast.space.dispose()
  })

  it('rejects a relocation that became too close while pathfinding and keeps the original body', () => {
    const { actor, engine, worker, space } = fixture('pursuer', -65)
    actor.tick(0.1, engine)
    const request = worker.postMessage.mock.calls[0][0]
    expect(request.start).toBeNull()
    const old = actor.pos
    actor.receive({ ...request, from: [0, 0, -3], route: [], spawning: true })
    expect(actor.pos).toBe(old)
    expect(actor.pos.length()).toBeGreaterThan(PURSUER_BAND_MIN)
    space.dispose()
  })

  it('keeps following a valid route when a mid-step replan finds no starting sample', () => {
    const { actor, engine, worker, space } = fixture('pursuer', -4)
    actor.route = [new Vector3(0, 0, -3)]
    actor.plan()
    const request = worker.postMessage.mock.calls[0][0]
    actor.receive({ ...request, from: request.start, route: [], spawning: false })
    expect(actor.busy).toBe(false)
    actor.tick(0.1, engine)
    expect(actor.pos.z).toBeGreaterThan(-4)
    space.dispose()
  })

  it('ends a chase beyond the sight radius and resets the timer on reacquisition', () => {
    const { actor, engine, space } = fixture('stalker', -25)
    actor.tick(2.4, engine)
    expect(actor.lost).toBeCloseTo(0.6)
    actor.pos.z = -6
    actor.tick(0.2, engine)
    expect(actor.lost).toBe(STALKER_LOST_TIME)
    actor.pos.z = -25
    actor.tick(STALKER_LOST_TIME, engine)
    expect(actor.pos).toBeNull()
    space.dispose()
  })
})
