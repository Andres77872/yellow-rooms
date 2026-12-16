import { Vector3 } from 'three'
import { Space, PLAYER, HUNTER } from './space.js'
import { diversion } from './diversion.js'
import { Navigation } from './navigation.js'

self.onmessage = ({ data: { world, phase, agent, here } }) => {
  const space = new Space(world)
  space.set(phase)
  const nav = new Navigation(space, agent === 'hunter' ? HUNTER : PLAYER)
  const local = agent === 'here'
  const start = new Vector3(...(local ? here : world.spawn.p)),
    exit = new Vector3(...world.exit.p)
  const route = local && !space.valid(here, PLAYER.low) ? [] : nav.path(start, exit, agent === 'upright')
  if (local && route.length) {
    if (route.at(-1).p.distanceTo(exit) >= 0.85) route.length = 0
    else if (route[0].p.distanceToSquared(start) > 1e-6)
      route.unshift({ p: start, low: route[0].low || !space.valid(here) })
  }
  const other = agent === 'compare' ? diversion(nav, start, exit, route) : null
  const serialize = (path) => path.map(({ p, low }) => [...p.toArray(), low])
  space.dispose()
  self.postMessage({
    path: serialize(route),
    second: other ? serialize(other.path) : null,
    apart: other?.apart,
  })
}
