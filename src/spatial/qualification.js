import { Vector3 } from 'three'
import { Space } from './space.js'
import { Navigation } from './navigation.js'
import { passages } from './passages.js'

// A production candidate must support a return without relying on a lift,
// a clock phase, a portal, or an actor vacating an invisible gap. This
// preflight runs off the main thread while models and materials arrive.
export function certify(world, phases = [0, 1], onPassages) {
  const entry = new Vector3(...world.spawn.p),
    exit = new Vector3(...world.exit.p)
  const space = new Space(world)
  const paths = []
  try {
    space.set(phases[0])
    const nav = new Navigation(space)
    for (const phase of phases) {
      space.set(phase)
      if (!space.valid(world.spawn.p) || !space.valid(world.exit.p)) return null
      const outward = nav.path(entry, exit)
      if (!outward.length || outward.at(-1).p.distanceTo(exit) >= 0.85) return null
      const back = nav.path(exit, entry)
      if (!back.length || back.at(-1).p.distanceTo(entry) >= 0.85) return null
      if (world.region && !phase && onPassages) {
        const inlet = nav.path(entry, new Vector3(...world.entrance.p))
        const links = passages(space, [outward, back, inlet])
        if (new Set(links.map(link => link.direction)).size !== 4) return null
        onPassages(links)
      }
      paths.push(outward.map(({ p, low }) => [p.x, p.y, p.z, low]))
    }
    return paths
  } finally {
    space.dispose()
  }
}

// Only send contact and state data to query workers. In particular, never
// structured-clone the render buffers, images, graph of models or GPU state.
export function physicalData({ bodies, motions, cycle, spawn, exit, tide, spacing, fall, slides, dimensions }) {
  const contacts = bodies.map(({ kind, group, position }) => ({ kind, group, position }))
  return { bodies: contacts, motions, cycle, spawn, exit, tide, spacing, fall, slides, dimensions }
}
