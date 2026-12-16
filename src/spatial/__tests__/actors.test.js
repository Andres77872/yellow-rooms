import { describe, expect, it, vi } from 'vitest'
import { Vector3 } from 'three'
import { Builder } from '../builder.js'
import { Space, HUNTER } from '../space.js'
import { box, deck } from '../shape.js'
import { Hunter } from '../hunter.js'
import { certify } from '../qualification.js'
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
      state: { level: 1, flashlightOn: true, sanity: 1, stareCharge: 0 },
      cycle: { moving: false },
      audio: { entityThump: vi.fn() },
      settings: { get: () => false },
    }
    const hunter = Object.assign(Object.create(Hunter.prototype), {
      space,
      player,
      agent: HUNTER,
      height: HUNTER.height,
      kind: 'stalker',
      pos: new Vector3(0, 0, -3),
      route: [player.pos],
      grace: 0,
      foot: 0,
      next: 10,
    })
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
