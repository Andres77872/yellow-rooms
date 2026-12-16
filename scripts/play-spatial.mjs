// Play a live, unpaused level without a rendering context. The navigator
// suggests directions. Only stick, crouch and time enter the game controller.
// No teleports, forced poses, clock overrides, damage or enemy simulation.
import { parseArgs } from 'node:util'
import { Vector3 } from 'three'
import { generate } from '../src/spatial/generate.js'
import { dimensions } from '../src/spatial/dimensions.js'
import { worlds } from '../src/spatial/catalog.js'
import { Space } from '../src/spatial/space.js'
import { Cycle } from '../src/spatial/cycle.js'
import { diversion } from '../src/spatial/diversion.js'
import { Navigation } from '../src/spatial/navigation.js'
import { Explorer, beltVelocity } from '../src/spatial/explorer.js'
import { locationAt } from '../src/spatial/layers.js'

const { values } = parseArgs({
  options: {
    family: { type: 'string' },
    seed: { type: 'string', default: '0' },
    level: { type: 'string', default: '1' },
    size: { type: 'string' },
    levels: { type: 'string' },
    trace: { type: 'boolean' },
    detour: { type: 'boolean' },
    clearance: { type: 'boolean' },
    delay: { type: 'string', default: '0' },
    seconds: { type: 'string', default: '900' },
  },
})
const level = Number(values.level),
  delay = Number(values.delay),
  seconds = Number(values.seconds)
const layout = values.size || values.levels ? dimensions(values) : null
if (
  !Number.isSafeInteger(level) ||
  level < 1 ||
  level > 1e6 ||
  !Number.isFinite(delay) ||
  delay < 0 ||
  delay > 90
)
  throw Error('Invalid level or start time')
if (!Number.isSafeInteger(seconds) || !Number.isSafeInteger(seconds * 90) || seconds <= delay)
  throw Error('Simulation duration must be a whole number of seconds longer than the start delay')
const tick = 1 / 90
const vec = (p) => new Vector3(...p)
const fix = (x) => Number(x.toFixed(2))
function travel(data, s, views) {
  const actor = Object.assign(Object.create(Explorer.prototype), {
    pos: vec(data.spawn.p),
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
    height: 1.78,
  })
  const clock = new Cycle(s),
    nav = new Navigation(s),
    exit = vec(data.exit.p),
    delta = new Vector3()
  const rooms = new Set(),
    report = {
      family: data.family,
      dimensions: data.dimensions,
      seed: data.seed,
      level,
      delay,
      success: false,
      changes: 0,
      waits: 0,
      plans: 0,
      metres: 0,
      crouched: 0,
    }
  let retreat = null,
    precision = 0,
    path = [],
    index = 0,
    planAt = 0,
    stalled = 0,
    travelled = 0,
    low = 0,
    stops = 0
  const trace = (msg) => {
    if (values.trace)
      console.error(
        fix(clock.time),
        msg,
        actor.pos.toArray().map(fix),
        index,
        path[index]?.p.toArray().map(fix),
      )
  }
  // The longest 21-storey walks can exceed three kilometres. Only
  // extend the simulation budget, never the stride or physics step.
  for (let frame = 0; frame < seconds * 90; frame++) {
    const p = actor.pos
    const last = p.clone()
    const moving = clock.moving,
      held = clock.held
    clock.tick(tick, [actor])
    if (moving && !clock.moving) report.changes++
    if (!held && clock.held) {
      report.waits++
      if (clock.moving && index > 1 && !retreat) {
        // Back out of the sweep of a hinged door. Use a previously visited
        // spot and the same stick input as for forward motion.
        let old = index - 1
        while (old && path[old].p.distanceTo(p) < 1.14) old--
        retreat = path[old]
      }
    }
    // A pivot can hit us a second time on its return stroke. The first
    // step back may still be inside the wider sweep of the other end.
    // Keep walking backwards along the same route until the hinge clears.
    if (retreat && clock.held && p.distanceTo(retreat.p) < 0.14) {
      const old = path.indexOf(retreat)
      if (old > 0) {
        retreat = path[old - 1]
        trace('step clear')
      }
    }
    if (retreat && !clock.moving) {
      retreat = null
      path = []
      planAt = 0
    }
    actor.speedMul = 1 - Math.min(0.55, s.depth(p) * 0.83)
    if (frame % 30 === 0) rooms.add(locationAt(data, p))
    if (
      clock.time >= delay &&
      clock.time >= planAt &&
      !clock.moving &&
      (stalled > 90 || index >= path.length)
    ) {
      if (++report.plans > 26) break
      path = nav.path(p, exit)
      if (values.detour && report.plans === 1) {
        const other = diversion(nav, p, exit, path)
        if (!other) {
          report.error = 'no alternative'
          break
        }
        report.initialAlternative = {
          metres: fix(other.metres),
          apart: fix(other.apart),
          longest: fix(other.longest),
        }
        path = other.path
      }
      index = 0
      planAt = clock.time + 1
      stalled = 0
      trace('plan ' + path.length)
      if (!path.length) {
        // A rising platform can be valid underfoot but lack a route
        // until it reaches its other stop. Stay aboard for one cycle.
        planAt = clock.time + Math.max(1, clock.wait)
      }
    }
    actor.keys.clear()
    actor.setMove(0, 0, false)
    if (retreat) {
      delta.subVectors(retreat.p, p)
      if (retreat.low) actor.keys.add('KeyC')
      if (delta.length() > 0.11) actor.setMove(delta.x * 3.1, -delta.z * 3.1, false)
    } else if (actor.sliding) {
      // Release the stick on the moving slide. Trying to steer back to a
      // lateral waypoint would engage the same brake as pressing Back.
      actor.keys.add('KeyC')
      while (index + 1 < path.length && path[index + 1].p.distanceTo(p) < path[index].p.distanceTo(p))
        index++
      stalled = 0
    } else if (index < path.length) {
      const node = path[index],
        next = path[index + 1]
      const crouch = node.low || next?.low || path[index + 2]?.low
      if (crouch) actor.keys.add('KeyC')
      delta.subVectors(node.p, p)
      delta.y = 0
      const distance = delta.length()
      if (distance < (precision ? 0.018 : 0.093)) {
        index++
        precision = Math.max(0, precision - 1)
        stalled = 0
        planAt = Math.min(planAt, clock.time + 1)
      } else if (++stalled === 90) {
        trace('blocked at')
        precision = 16
        // Do not race a closing gate across the entire building. Wait for
        // its next stroke, with a bounded replan if it still doesn't open.
        if (nav.amount !== s.amount || clock.moving)
          planAt = clock.time + clock.spec.period * 0.5 + 2 * clock.spec.travel
        stops++
      }
      if (distance < 2.24) {
        // Braking compensates for inertial steering. The next corner gets
        // more weight on a straight stretch than at a hairpin.
        if (next && !precision && distance < 0.39 && stalled < 20)
          delta.addScaledVector(next.p.clone().sub(node.p).normalize(), Math.min(0.075, distance * 0.46))
        delta.multiplyScalar(10.4).addScaledVector(actor.vel, -0.25)
        const belt = data.belts && beltVelocity(s, p)
        if (belt) {
          delta.x -= belt[0] * 1.15
          delta.z -= belt[1] * 1.15
        }
        const speed = (crouch ? 1.72 : 3.09) * actor.speedMul
        actor.setMove(delta.x / speed, -delta.z / speed, false)
      }
    }
    actor.step(tick, s)
    if (views && frame % 3 === 2) views.sample(s, actor, clock.time)
    const distance = last.distanceTo(actor.pos)
    travelled += distance
    if (actor.low) low += distance
    if (actor.pos.y < data.drop) {
      report.error = 'fall'
      break
    }
    if (actor.pos.distanceTo(exit) < 0.86) {
      report.success = true
      break
    }
  }
  if (!report.success) report.error ??= 'no arrival'
  return {
    ...report,
    metres: fix(travelled),
    crouched: fix(low),
    zones: [...rooms],
    toExit: fix(actor.pos.distanceTo(exit)),
    seconds: fix(clock.time),
    stops,
    position: actor.pos.toArray().map(fix),
  }
}
for (const id of values.family?.split(',') ?? Object.keys(worlds)) {
  const w = generate(id, values.seed, level, 0, layout),
    s = new Space(w)
  try {
    const views = values.clearance ? await (await import('./spatial-clearance.mjs')).eyeCheck(w) : null
    const outcome = travel(w, s, views)
    if (views) {
      outcome.visual = views.results()
      views.dispose()
    }
    console.log(JSON.stringify(outcome))
    if (!outcome.success || outcome.visual?.hits.length) process.exitCode = 1
  } finally {
    s.dispose()
  }
}
