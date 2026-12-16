import { Vector3 } from 'three'
import { Space, HUNTER } from './space.js'
import { Navigation } from './navigation.js'
import { firstEncounter, nearbyEncounter } from './encounter.js'

// A single geometry copy and search graph for the entire trio. Only the
// persistent follower may take low routes. Both movers sweep their actual
// collision bodies again on the main thread.
let space, nav
self.onmessage = ({ data }) => {
  const { level, amount, kind, start, approach, look, id } = data
  if (level) {
    space = new Space(level)
    space.set(amount)
    nav = new Navigation(space, { ...HUNTER, low: 0.98 })
    return
  }
  space.set(amount)
  if (nav.amount !== amount) nav.build()
  const dest = new Vector3(...data.dest)
  let chosen
  if (start) {
    const from = new Vector3(...start)
    chosen = { from, path: nav.path(from, dest, kind === 'stalker') }
  } else {
    if (approach) chosen = firstEncounter(space, nav, dest, approach)
    if (!chosen || chosen.delayed) chosen = nearbyEncounter(space, nav, dest, kind, new Vector3(...look), data.avoid)
  }
  self.postMessage({
    id, amount, kind, spawning: !start, dest: data.dest,
    from: chosen.from?.toArray(), route: chosen.path.map((n) => n.p.toArray()),
  })
}
