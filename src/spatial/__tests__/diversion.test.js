import { describe, it, expect } from 'vitest'
import { Vector3 } from 'three'
import { Builder } from '../builder.js'
import { box, deck } from '../shape.js'
import { Navigation } from '../navigation.js'
import { Space } from '../space.js'
import { diversion, measureSeparation } from '../diversion.js'
import { generate } from '../generate.js'

const vec = (p) => new Vector3(...p)
const row = (z, y = 0) => Array.from({ length: 61 }, (_, i) => ({ p: new Vector3(i * 0.5, y, z) }))

describe('Alternative walks', () => {
  it('ignores tiny lateral moves, counts independent floors and breaks a run at a crossing', () => {
    const main = row(0)
    expect(measureSeparation(main, row(2.8)).apart).toBe(0)
    expect(measureSeparation(main, row(0, 4)).longest).toBe(30)
    const over = row(4)
    for (let i = 0; i < 21; i++) over[20 + i].p.z = 0.4 * Math.abs(10 - i)
    const result = measureSeparation(main, over)
    expect(result.apart).toBeGreaterThan(18)
    expect(result.longest).toBeLessThan(12)
  })
  it.each([2, 14])('does not invent a route across a narrow wall · %i metres', (width) => {
    const b = new Builder('test', 'fork')
    b.start([0, 0, 0], [1, 0, 0])
    b.exit([30, 0, 0], [31, 0, 0])
    deck(b, 'wood', [-1, 0, 0], [31, 0, 0], width)
    if (width > 2) box(b, 'wood', [15, 0, 0], 18, 3, 6)
    const data = b.finish(),
      space = new Space(data),
      nav = new Navigation(space)
    const a = vec(data.spawn.p),
      z = vec(data.exit.p)
    const base = nav.path(a, z)
    expect(base.length).toBeGreaterThan(0)
    const other = diversion(nav, a, z, base)
    if (width === 2) expect(other).toBeNull()
    else {
      const middle = (route) => route.find((n) => n.p.x >= 15).p.z
      expect(middle(base) * middle(other.path)).toBeLessThan(0)
      expect(other.longest).toBeGreaterThan(16)
      expect(middle(nav.path(a, z))).toEqual(middle(base))
    }
    space.dispose()
  })
  it.each(['sewer', 'train', 'stairwell', 'house'])(
    'finds an excursion that rejoins the same destination in %s',
    (id) => {
      const data = generate(id, '0'),
        space = new Space(data),
        nav = new Navigation(space)
      const a = vec(data.spawn.p),
        z = vec(data.exit.p)
      const alt = diversion(nav, a, z)
      expect(alt.longest).toBeGreaterThan(35)
      expect(alt.path.at(-1).p.distanceTo(z)).toBeLessThan(0.85)
      expect(alt.metres).toBeGreaterThanOrEqual(alt.apart)
      expect(alt.apart).toBeGreaterThanOrEqual(alt.longest)
      space.dispose()
    },
    30000,
  )
})
