import { Vector3 } from 'three'
import { Space } from './space.js'
import { Navigation } from './navigation.js'
import { firstEncounter } from './encounter.js'

let space, nav, approach
self.onmessage = ({ data }) => {
  if (data.level) {
    space = new Space(data.level)
    space.set(data.amount)
    nav = new Navigation(space, data.agent)
    approach = data.approach
  }
  space.set(data.amount)
  const dest = new Vector3(...data.dest)
  let chosen
  if (data.start) {
    const from = new Vector3(...data.start)
    chosen = { from, path: nav.path(from, dest) }
  } else {
    if (nav.amount !== space.amount) nav.build()
    chosen = firstEncounter(space, nav, dest, approach)
  }
  self.postMessage({
    from: chosen.from?.toArray(),
    route: chosen.path.map((n) => n.p.toArray()),
    amount: data.amount,
    delayed: chosen.delayed,
  })
}
