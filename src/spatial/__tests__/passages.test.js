import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { generate } from '../generate.js'
import { HUNTER, PLAYER, Space } from '../space.js'
import { Navigation } from '../navigation.js'
import { displayed } from '../render/signs.js'

const point = (p) => new Vector3(...p)
const length = (path) => path.slice(1).reduce((n, node, i) => n + node.p.distanceTo(path[i].p), 0)

describe('A second way through', () => {
  it('retracts the after-hours walls only where they bypass several offices', () => {
    const d = generate('office', '0')
    const space = new Space(d)
    const cuts = d.probes.filter((m) => m.type === 'records wall')
    expect(cuts.length).toBeGreaterThanOrEqual(d.storeys.length)
    const doors = new Navigation(space)
    const walk = () => doors.path(point(d.spawn.p), point(d.exit.p))
    const original = length(walk())
    for (const cut of cuts) {
      expect(cut.rooms).toBeGreaterThanOrEqual(5)
      expect(space.valid(cut.p)).toBe(false)
    }
    space.set(1)
    for (const cut of cuts) expect(space.valid(cut.p)).toBe(true)
    const late = walk()
    expect(length(late)).toBeGreaterThan(180)
    expect(length(late)).toBeLessThan(original - 10)
    expect(late.some((n) => cuts.some((m) => n.p.distanceTo(point(m.p)) < 1.25))).toBe(true)
    space.dispose()
  }, 30000)
  it('connects the two sides of the mail gate by a walk on the platform', () => {
    const data = generate('train', '0')
    const space = new Space(data)
    const fences = data.probes.filter((p) => p.type === 'fare fence')
    const mail = data.probes.find((p) => p.type === 'sorting gate')
    const sign = data.effects.find((e) => e.messages?.[1].name === 'POST OFFICE')
    expect(fences.length).toBeGreaterThan(1)
    const nav = new Navigation(space)
    const walk = () => nav.path(point(data.spawn.p), point(data.exit.p))
    const near = point(mail.p)
    const direct = walk()
    expect(direct.some((n) => n.p.distanceTo(near) < 0.75)).toBe(true)
    expect(space.valid(mail.p)).toBe(true)
    expect(displayed(sign, 0).name).toBe('THROUGH')
    expect(displayed(sign, 0.45).sub).toBe('STAND CLEAR')
    for (const { p, open } of fences) expect(space.valid(p) && space.valid(open)).toBe(true)
    space.set(1)
    for (const { p, open } of fences) {
      expect(space.valid(open)).toBe(true)
      expect(space.valid(p, PLAYER.low)).toBe(false)
    }
    expect(space.valid(mail.p, PLAYER.low)).toBe(false)
    expect(displayed(sign, 1).sub).toBe('CHANGE ON PLATFORM')
    const via = walk()
    expect(length(via)).toBeGreaterThan(length(direct) + 8)
    expect(via.some((n) => n.p.distanceTo(near) < 1.81)).toBe(false)
    const stop = point(data.landmarks.find((m) => m.name === 'Night mail').p)
    expect(via.some((n) => n.p.distanceTo(stop) < 1.85)).toBe(true)
    space.dispose()
  }, 30000)
  it('the padded bank changes sides and only the short row allows a crawl', () => {
    const data = generate('playplace', '0')
    const space = new Space(data)
    const rows = data.probes.filter((p) => p.type === 'punch row')
    expect(rows.some((p) => p.crawl)).toBe(true)
    expect(rows.some((p) => !p.crawl)).toBe(true)
    for (const state of [0, 1]) {
      space.set(state)
      for (const { p, open, crawl } of rows) {
        const busy = state ? open : p
        expect(space.valid(busy)).toBe(false)
        expect(space.valid(busy, PLAYER.low)).toBe(crawl)
        expect(space.valid(state ? p : open)).toBe(true)
      }
    }
    space.dispose()
  }, 30000)
  it('protects someone crossing the lower linen gate during a lift call', () => {
    const data = generate('hotel', '0')
    const space = new Space(data)
    const { p } = data.probes.find((r) => r.type === 'linen screen')
    expect(space.valid(p)).toBe(true)
    const traveller = { pos: point(p), height: PLAYER.height }
    let blocked = false
    for (let n = 1; n <= 90 && !blocked; n++) blocked = !space.advance(n / 90, [traveller])
    expect(blocked).toBe(true)
    expect(space.valid(p)).toBe(true)
    expect(space.advance(1, [])).toBe(true)
    expect(space.valid(p, PLAYER.low)).toBe(false)
    space.dispose()
  }, 30000)
  it('keeps the lobby dado below the treads on the way to the piano', () => {
    const d = generate('hotel', '86')
    const space = new Space(d)
    const p = point([7.757166195921897, -0.11527697741985321, 8.452256316384403])
    for (let i = 0; i < 12; i++) {
      const previous = p.clone()
      space.move(p, -0.0103, -0.0104, PLAYER.height)
      expect(previous.distanceTo(p)).toBeGreaterThan(0.01)
      expect(space.valid(p.toArray())).toBe(true)
    }
    expect(p.y).toBeLessThan(-0.27)
    space.dispose()
  }, 30000)
  it.each(['76', '86', '99', '42196'])(
    'supports slow ascent and descent on both piano-bar flights, seed %s',
    (seed) => {
      const d = generate('hotel', seed)
      const space = new Space(d)
      const flights = d.probes.filter((v) => v.type === 'bar flight')
      expect(flights).toHaveLength(2)
      for (const { p, top } of flights) {
        const foot = point(p),
          exit = point(top)
        const heading = exit.clone().sub(foot)
        heading.y = 0
        const metres = heading.length() + 0.207
        heading.normalize()
        const steps = Math.ceil(metres / 0.0143)
        const advance = heading.clone().multiplyScalar(metres / steps)
        for (const agent of [PLAYER, HUNTER]) {
          const position = foot.clone().addScaledVector(heading, -0.166)
          const start = position.clone()
          for (const direction of [1, -1]) {
            for (let i = 0; i < steps; i++)
              space.move(position, direction * advance.x, direction * advance.z, agent.height, agent)
            expect(position.distanceTo(direction > 0 ? exit : start)).toBeLessThan(0.05)
          }
        }
      }
      space.dispose()
    },
    30000,
  )
  it.each(['0', '1', '66'])(
    'has continuous footing across the Hotel lift sill, seed %s',
    (seed) => {
      const d = generate('hotel', seed)
      const space = new Space(d)
      const lift = d.probes.find((p) => p.type === 'lift')
      for (const phase of [0, 1]) {
        space.set(phase)
        const centre = point(lift.p).applyMatrix4(space.transforms[lift.group])
        for (const z of [-0.88, -0.33, 0, 0.694, 0.88]) {
          const p = centre.clone().add(point([1.85, 0, z]))
          expect(space.valid(p.toArray())).toBe(true)
          for (let i = 0; i < 200; i++) space.move(p, -0.006, 0, PLAYER.height)
          expect(p.x - centre.x).toBeCloseTo(0.65, 3)
          space.support(p)
          expect(space.supportGroup).toBe(lift.group)
          for (let i = 0; i < 200; i++) space.move(p, 0.006, 0, PLAYER.height)
          expect(p.x - centre.x).toBeCloseTo(1.85, 3)
          space.support(p)
          expect(space.supportGroup).toBe(0)
        }
      }
      space.dispose()
    },
    30000,
  )
  it.each([
    ['9', 9.576, -1.43],
    ['11', -9.535, -1.47],
  ])(
    'keeps both diagonal disembarkations clear of suspension ropes · Playplace %s',
    (seed, x, z) => {
      const d = generate('playplace', seed)
      const s = new Space(d)
      const basket = d.probes.find((p) => p.type === 'sling')
      s.set(1)
      const centre = point(basket.p).applyMatrix4(s.transforms[basket.group])
      const crossing = point([x, centre.y, z])
      expect(s.valid(centre.toArray())).toBe(true)
      expect(s.support(crossing)).toBeCloseTo(centre.y, 4)
      // These were camera positions through the cables after a ride.
      expect(s.valid(crossing.toArray())).toBe(false)
      const actor = centre.clone()
      const step = crossing.clone().sub(centre).normalize().multiplyScalar(0.018)
      for (let i = 0; i < 130; i++) {
        s.move(actor, step.x, step.z, PLAYER.height)
        expect(actor.distanceTo(crossing)).toBeGreaterThan(0.19)
      }
      s.dispose()
    },
    30000,
  )
})
