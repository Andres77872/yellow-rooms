import { createHash } from 'node:crypto'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { generate } from '../generate.js'
import { transferBuffers } from '../builder.js'
import { Space, PLAYER, HUNTER } from '../space.js'
import { Navigation } from '../navigation.js'
import { Cycle } from '../cycle.js'
import { checkpoint, restore, validSave } from '../checkpoint.js'

function digest(level) {
  const hash = createHash('sha256')
  for (const buffer of transferBuffers(level)) hash.update(new Uint8Array(buffer))
  return hash.digest('hex')
}

describe('The catchment', () => {
  it('replays metres and material coordinates by version, seed and depth', () => {
    const first = generate('sewer', 'test', 1)
    const id = digest(first)
    expect(digest(generate('sewer', 'test', 1))).toEqual(id)
    expect(digest(generate('sewer', 'test', 2))).not.toEqual(id)
    expect(digest(generate('sewer', 'other', 1))).not.toEqual(id)
    expect(new Set(transferBuffers(first)).size).toBe(transferBuffers(first).length)
  }, 30000)
  it.each(['0', '39', '47', '65', '116', 'iron', 'pump'])(
    'lets a player return above the flooded siphon · %s',
    (seed) => {
      const w = generate('sewer', seed)
      const s = new Space(w)
      expect(s.valid(w.spawn.p)).toBe(true)
      expect(s.valid(w.exit.p)).toBe(true)
      expect(w.catchment.tiers.length).toBeGreaterThanOrEqual(3)
      expect(w.catchment.junctions).toBeGreaterThan(12)
      for (const tier of w.catchment.tiers) {
        expect(tier.loops).toBeGreaterThan(0)
        expect(tier.wet).toBeGreaterThan(0)
      }
      const p = w.probes[0].p
      expect(s.valid(p)).toBe(false)
      expect(s.valid(p, PLAYER.low)).toBe(true)
      expect(s.valid(p, HUNTER.height, HUNTER)).toBe(false)
      const nav = new Navigation(s)
      const a = new Vector3(...w.spawn.p),
        b = new Vector3(...w.exit.p)
      const dry = nav.path(a, b)
      expect(dry.length).toBeGreaterThan(80)
      expect(w.descents).toHaveLength(2 * (w.storeys.length - 1))
      for (const { p, q } of w.descents) {
        const path = nav.path(new Vector3(...p), new Vector3(...q))
        const d = path.slice(1).reduce((v, n, i) => v + path[i].p.distanceTo(n.p), 0)
        expect(d).toBeGreaterThan(32)
        // Reaching the other landing via the opposite side of the district
        // would exceed this bound and would not prove this descent works.
        expect(d).toBeLessThan(110)
      }
      const gate = w.refuges[0][1]
      const cross = new Vector3(...gate.slice(0, 3))
      cross.y = s.support(cross)
      expect(s.blocked(cross, PLAYER.low)).toBe(false)
      s.set(1)
      expect(s.blocked(cross, PLAYER.low)).toBe(true)
      expect(nav.path(a, b, true).length).toBeGreaterThan(80)
      expect(nav.path(b, a, true).length).toBeGreaterThan(80)
      s.dispose()
    },
    30000,
  )
  it('loads a partial hydraulic stroke and rejects malformed or unsupported poses', () => {
    const space = new Space(generate('sewer', 'restore'))
    const cycle = new Cycle(space)
    const state = {
      mapFamily: 'sewer',
      seedText: 'restore',
      level: 1,
      stamina: 0.74,
      sanity: 1,
      battery: 0.86,
      flashlightOn: true,
    }
    const player = {
      pos: new Vector3(...space.data.spawn.p),
      grounded: true,
      yaw: 0.8,
      pitch: 0,
      low: false,
      place(s) {
        this.pos.fromArray(s.p)
      },
    }
    const session = { player, state, space, cycle }
    cycle.request()
    cycle.tick(0.75, [player])
    const data = checkpoint(session)
    expect(data.amount).toBeCloseTo(0.125)
    space.set(0)
    expect(validSave({ ...data, time: NaN }, 'sewer')).toBe(false)
    expect(restore(session, { ...data, p: [0, 900, 0] })).toBe(false)
    expect(space.amount).toBe(0)
    expect(restore(session, JSON.parse(JSON.stringify(data)))).toBe(true)
    expect(space.amount).toBeCloseTo(0.125)
    expect(cycle.actions).toEqual([0])
    const returning = { ...data, target: 0, origin: 0, retryIn: 0.25 }
    expect(validSave({ ...data, origin: 4 }, 'sewer')).toBe(false)
    expect(validSave({ ...data, retryIn: Infinity }, 'sewer')).toBe(false)
    expect(restore(session, returning)).toBe(true)
    cycle.tick(0.1, [player])
    expect(cycle.held).toBe(true)
    expect(space.amount).toBeCloseTo(0.125)
    for (let i = 0; i < 120; i++) cycle.tick(1 / 90, [player])
    expect(space.amount).toBe(0)
    expect(cycle.held).toBe(false)
    space.dispose()
  })
})
