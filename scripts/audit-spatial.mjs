// Run from the checkout. One JSON line per family and seed for reproducible
// replay. Navigation tests the same slopes, clearance and sweeps as gameplay.
import { createHash } from 'node:crypto'
import { parseArgs } from 'node:util'
import { Vector3 } from 'three'
import { generate } from '../src/spatial/generate.js'
import { dimensions } from '../src/spatial/dimensions.js'
import { worlds } from '../src/spatial/catalog.js'
import { Space, HUNTER } from '../src/spatial/space.js'
import { diversion } from '../src/spatial/diversion.js'
import { Navigation } from '../src/spatial/navigation.js'
import { partGeometry } from '../src/spatial/render/parts.js'

const { values } = parseArgs({
  options: {
    family: { type: 'string' },
    start: { type: 'string', default: '0' },
    seeds: { type: 'string', default: '1' },
    level: { type: 'string', default: '1' },
    size: { type: 'string' },
    levels: { type: 'string' },
    hunter: { type: 'boolean' },
    standing: { type: 'boolean' },
    alternatives: { type: 'boolean' },
  },
})
const families = values.family?.split(',') ?? Object.keys(worlds)
const layout = values.size || values.levels ? dimensions(values) : null
const first = Number(values.start),
  count = Number(values.seeds),
  level = Number(values.level)
if (
  !Number.isSafeInteger(first) ||
  !Number.isSafeInteger(count) ||
  count < 1 ||
  !Number.isSafeInteger(level) ||
  level < 1
)
  throw Error('Expected integer range and positive level.')
const vec = (p) => new Vector3(...p)
const length = (route) =>
  Math.round(route.reduce((s, { p }, i) => s + (i ? p.distanceTo(route[i - 1].p) : 0), 0) * 100) / 100
// Measure actual choices made by the solver, independently of geometry
// hashes. Sample every five walked metres, not every nav node, so grid
// zigzags do not become hundreds of fictitious turns.
function describe(route) {
  if (!route.length) return {}
  const directions = [],
    samples = [route[0].p]
  let length = 0,
    ascent = 0,
    descent = 0,
    last = 0
  for (let i = 1; i < route.length; i++) {
    const p = route[i].p,
      prev = route[i - 1].p
    const d = p.distanceTo(prev)
    ascent += Math.max(0, p.y - prev.y)
    descent += Math.max(0, prev.y - p.y)
    length += d
    if (length - last < 5) continue
    const direction = p.clone().sub(samples.at(-1))
    direction.y = 0
    if (direction.length() > 1) directions.push(direction.normalize())
    samples.push(p)
    last = length
  }
  let turns = 0,
    reversals = 0
  for (let i = 1; i < directions.length; i++) {
    const projection = directions[i].dot(directions[i - 1])
    if (projection < Math.SQRT1_2) turns++
    if (projection < 0) reversals++
  }
  const rise = route.map((n) => n.p.y)
  return {
    turns,
    reversals,
    ascent: +ascent.toFixed(2),
    descent: +descent.toFixed(2),
    relief: +(Math.max(...rise) - Math.min(...rise)).toFixed(2),
    detour: +(length / Math.max(1, route[0].p.distanceTo(route.at(-1).p))).toFixed(2),
  }
}
function audit(family, seed) {
  const t = performance.now()
  const data = generate(family, seed, level, 0, layout)
  const shape = createHash('sha256')
  const a = vec(data.spawn.p),
    b = vec(data.exit.p)
  const space = new Space(data)
  const generated = performance.now() - t
  const result = { family, seed, level, variant: data.variant, errors: [], routes: [] }
  if (layout) {
    result.dimensions = data.dimensions
    result.squareMetres = Math.round(data.area)
    result.spawn = data.spawn.p
    result.center = data.center
  }
  let min = Infinity,
    max = -Infinity
  for (const { kind, position } of data.bodies) {
    shape.update(position)
    if (kind === 'floor')
      for (let i = 1; i < position.length; i += 3) {
        min = Math.min(min, position[i])
        max = Math.max(max, position[i])
      }
  }
  result.signature = shape.digest('hex').slice(0, 16)
  result.relief = Number((max - min).toFixed(2))
  result.triangles = data.batches.reduce((n, x) => n + (x.index ? x.index.length / 3 : x.position.length / 9), 0)
  for (const { form, matrices } of data.parts ?? []) {
    const geometry = partGeometry(form)
    result.triangles += (geometry.index.count / 3) * (matrices.length / 16)
    geometry.dispose()
  }
  result.lamps = data.lights.length
  result.props = data.props.length
  result.assets = new Set(data.props.map((p) => p.asset)).size
  result.storeys = data.storeys?.map((s) => s.name)
  result.mechanisms = data.mechanisms.length
  if (data.catchment) result.catchment = data.catchment
  result.exitDelta = +Math.abs(a.y - b.y).toFixed(2)
  result.directMetres = +a.distanceTo(b).toFixed(2)
  result.generateAndIndexMs = Math.round(generated)
  const nav = new Navigation(space)
  for (const amount of [0, 1]) {
    space.set(amount)
    if (!space.valid(data.spawn.p)) result.errors.push('spawn-' + amount)
    if (!space.valid(data.exit.p)) result.errors.push('exit-' + amount)
    const route = nav.path(a, b, values.standing)
    const back = nav.path(b, a, values.standing)
    const info = {
      amount,
      ...describe(route),
      m: length(route),
      returnM: length(back),
      low: route.filter((n) => n.low).length,
    }
    if (!route.length || route.at(-1).p.distanceTo(b) >= 0.85) result.errors.push('outward-' + amount)
    if (!back.length || back.at(-1).p.distanceTo(a) >= 0.85) result.errors.push('return-' + amount)
    if (values.hunter) {
      info.hunterM = length(new Navigation(space, HUNTER).path(a, b))
      if (!info.hunterM) result.errors.push('hunter-' + amount)
    }
    if (values.alternatives) {
      const other = diversion(nav, a, b, route, values.standing)
      info.alternative = other
        ? { m: length(other.path), apart: +other.apart.toFixed(2), longest: +other.longest.toFixed(2) }
        : null
    }
    result.routes.push(info)
  }
  result.ms = Math.round(performance.now() - t)
  space.dispose()
  return result
}
for (let i = first; i < first + count; i++)
  for (const family of families) {
    const result = audit(family, String(i))
    if (result.errors.length) process.exitCode = 1
    console.log(JSON.stringify(result))
  }
