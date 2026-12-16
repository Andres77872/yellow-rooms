import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { Builder } from '../builder.js'
import { box, deck } from '../shape.js'
import { HUNTER, PLAYER, Space } from '../space.js'
import { Navigation } from '../navigation.js'
import { Cycle } from '../cycle.js'

const p = (x, y = 0, z = 0) => new Vector3(x, y, z)
function fixture(draw) {
  const b = new Builder('test', 'contact')
  b.start([0, 0, 0], [1, 0, 0])
  b.exit([4, 0, 0], [3, 0, 0])
  draw(b)
  return new Space(b.finish())
}

describe('Free geometry', () => {
  it('retains two different floors above the same x,z and follows the slope', () => {
    const s = fixture((b) => {
      deck(b, 'wood', [-1, 0, 0], [5, 1.5, 0], 2)
      deck(b, 'wood', [-1, 3, 0], [5, 3, 0], 2)
    })
    expect(s.support(p(0, 0.25))).toBeCloseTo(0.25)
    expect(s.support(p(0, 3))).toBeCloseTo(3)
    const q = p(0, 0.25)
    s.move(q, 3, 0, PLAYER.height)
    expect(q.y).toBeCloseTo(1)
  })
  it('rejects a shoulder collision even when the vertical centre ray fits', () => {
    const s = fixture((b) => {
      deck(b, 'wood', [-1, 0, 0], [5, 0, 0], 2)
      box(b, 'iron', [2, 1.42, 0.265], 0.04, 0.45, 0.11)
    })
    expect(s.visible(p(2, 0), p(2, 2))).toBe(true)
    expect(s.blocked(p(2), PLAYER.height)).toBe(true)
    expect(s.blocked(p(2), PLAYER.low)).toBe(false)
    expect(s.blocked(p(2), HUNTER.height, HUNTER)).toBe(true)
  })
  it('sweeps long displacements and separates sight through a railing from support', () => {
    const s = fixture((b) => {
      deck(b, 'wood', [-1, 0, 0], [5, 0, 0], 3)
      box(b, 'iron', [2, 0, 0], 0.02, 2, 3, 0, 'rail')
    })
    expect(s.visible(p(0, 1), p(4, 1))).toBe(true)
    expect(s.move(p(0), 4, 0, PLAYER.height).x).toBeLessThan(1.74)
    expect(new Navigation(s).path(p(0), p(4))).toEqual([])
  })
  it('carries bodies on a moving platform and defers a door on contact', () => {
    const s = fixture((b) => {
      b.motion({ delta: [3, 1, 0] }, () => deck(b, 'iron', [-1, 0, 0], [1, 0, 0], 2))
      box(b, 'wood', [3, 0, 0], 0.08, 3, 2)
    })
    const occupant = { pos: p(0), height: PLAYER.height }
    expect(s.advance(0.5, [occupant])).toBe(true)
    expect(occupant.pos.toArray()).toEqual([1.5, 0.5, 0])
    expect(s.advance(1, [occupant])).toBe(false)
    expect(s.amount).toBe(0.5)
    expect(occupant.pos.toArray()).toEqual([1.5, 0.5, 0])
    expect(s.support(occupant.pos)).toBeCloseTo(0.5)
  })
  it('returns to the original stop after a second obstruction on the way back', () => {
    const s = fixture((b) => {
      deck(b, 'wood', [-1, 0, 0], [5, 0, 0], 3)
      b.motion({ delta: [4, 0, 0] }, () => box(b, 'iron', [0, 0, 0], 0.08, 2, 3))
    })
    const cycle = new Cycle(s)
    cycle.request()
    for (let i = 0; i < 90; i++) cycle.tick(1 / 90, [])
    expect(s.amount).toBeCloseTo(0.25)
    const actors = [1.4, 0.6].map((x) => ({ pos: p(x), height: PLAYER.height }))
    for (let i = 0; i < 60 && !cycle.held; i++) cycle.tick(1 / 90, actors)
    expect(cycle.held).toBe(true)
    // Even with the first side now clear, retreat must not turn into
    // another attempt to close the passage (Funhouse seed 12).
    for (let i = 0; i < 270; i++) {
      cycle.tick(1 / 90, [actors[1]])
      expect(cycle.target).toBe(0)
    }
    expect(cycle.held).toBe(true)
    expect(s.amount).toBeGreaterThan(0)
    for (let i = 0; i < 200; i++) cycle.tick(1 / 90, [])
    expect(s.amount).toBe(0)
    expect(cycle.held).toBe(false)
    s.dispose()
  })
  it('prevents an automatic flood between paired gates until everybody has left', () => {
    const s = fixture((b) => {
      deck(b, 'wood', [-1, 0, 0], [5, 0, 0], 3)
      b.data.refuges = [[[1, 0, 0, 1]]]
    })
    const cycle = new Cycle(s)
    cycle.request()
    cycle.tick(1 / 60, [{ pos: p(1), height: PLAYER.height }])
    expect(cycle.held).toBe(true)
    expect(s.amount).toBe(0)
    for (let i = 0; i < 400; i++) cycle.tick(1 / 60, [])
    expect(s.amount).toBe(1)
    expect(cycle.held).toBe(false)
  })
})
