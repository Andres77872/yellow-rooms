import { Vector3 } from 'three'
import { HUNTER } from './space.js'
import { clamp } from './shape.js'
import { physicalData } from './qualification.js'
import { approachToExit } from './encounter.js'

const eye = new Vector3(),
  target = new Vector3(),
  delta = new Vector3(),
  facing = new Vector3()
const crawler = { radius: 0.28, height: 0.98, low: 0.98, step: 0.235 }

// Search is asynchronous. Traversal and sight remain authoritative on the
// main thread. A stale plan cannot send the actor through a closing door.
export class Hunter {
  constructor(space, player, kind = 'stalker', saved = null) {
    this.space = space
    this.player = player
    this.kind = kind
    this.agent = kind === 'pursuer' ? crawler : HUNTER
    this.height = this.agent.height
    this.pos = saved && space.valid(saved, this.height, this.agent) ? new Vector3(...saved) : null
    this.next = 0
    this.route = []
    this.yaw = 0
    this.busy = false
    this.stateLabel = 'spawning'
    this.tension = 0
    this.foot = 0
    this.grace = this.pos ? 1 : 5
    this.worker = new Worker(new URL('./pathWorker.js', import.meta.url), { type: 'module' })
    this.worker.onmessage = ({ data }) => {
      this.busy = false
      if (data.amount !== space.amount || !data.from) return
      const p = new Vector3(...data.from)
      if (!this.pos) {
        if (!space.valid(data.from, this.height, this.agent)) return
        this.pos = p
        this.delayed = !!data.delayed
      }
      if (this.pos.distanceTo(p) > 1.55) return
      this.route = data.route.map((p) => new Vector3(...p))
      while (
        this.route.length > 1 &&
        this.route[0].distanceToSquared(this.pos) > this.route[1].distanceToSquared(this.pos)
      )
        this.route.shift()
    }
    this.worker.onerror = () => {
      this.busy = false
      this.failed = true
    }
    this.plan(physicalData(space.data))
  }
  plan(level) {
    if (this.busy || this.failed) return
    this.busy = true
    this.worker.postMessage({
      start: this.pos?.toArray(),
      dest: this.player.pos.toArray(),
      amount: this.space.amount,
      level,
      approach:
        level && !this.pos
          ? approachToExit(this.space.data.routes?.[Math.round(this.space.amount)])
          : undefined,
      agent: this.agent,
    })
    this.next = this.pos?.distanceTo(this.player.pos) < 7 ? 0.44 : 1.54
  }
  tick(dt, engine) {
    const { player, space, pos, agent, kind } = this
    const { state, cycle, audio } = engine
    this.next -= dt
    if (this.next <= 0 && !cycle.moving && !this.delayed) this.plan()
    if (!pos) return false
    if (this.delayed) {
      this.stateLabel = 'spawning'
      if (pos.distanceToSquared(player.pos) < 11 ** 2 || cycle.moving) return false
      // Waiting actors have no body aboard a train or in a shutter.
      // Recheck the old floor before making the actor solid again.
      if (!space.valid(pos.toArray(), this.height, agent)) {
        this.pos = null
        this.delayed = false
        this.next = 0
        this.route = []
        return false
      }
      // Avoid popping into view while the player is watching the entrance.
      eye.copy(pos).y += this.height * 0.83
      const forward = player.camera.getWorldDirection(facing)
      if (
        delta.subVectors(eye, player.camera.position).normalize().dot(forward) > 0.38 &&
        space.visible(player.camera.position, eye)
      )
        return false
      this.delayed = false
      this.grace = 0.85
      this.next = 0
    }
    const distance = pos.distanceTo(player.pos)
    this.grace = Math.max(0, this.grace - dt)
    eye.copy(pos)
    eye.y += this.height * 0.83
    target.copy(player.pos)
    target.y += player.height * 0.82
    const visible = distance < 28 && space.visible(eye, target)
    this.tension = clamp(1 - distance / 14) * (visible ? 1 : 0.4)
    const look = player.camera.getWorldDirection(facing)
    const pinned =
      kind === 'stalker' &&
      visible &&
      distance < 12 &&
      state.flashlightOn &&
      delta.subVectors(eye, target).normalize().dot(look) > 0.946
    state.stareCharge = clamp(state.stareCharge + dt * (pinned ? 0.15 : -0.33))
    state.sanity = clamp(
      state.sanity + dt * (state.stareCharge >= 1 ? -0.18 : this.tension > 0.6 ? -0.036 : 0.026),
    )
    if (this.grace > 0 || (pinned && state.stareCharge < 1)) {
      this.stateLabel = this.grace > 0 ? 'spawning' : 'frozen'
      return false
    }
    this.stateLabel = 'stalking'
    if (distance < 0.85 && visible) return true
    while (this.route.length && this.route[0].distanceTo(pos) < 0.055) this.route.shift()
    const q = visible && distance < 2.1 ? player.pos : this.route[0]
    if (!q) return false
    delta.subVectors(q, pos)
    delta.y = 0
    const speed = (kind === 'pursuer' ? 2.05 : visible ? 1.91 : 1.33) + Math.min(0.76, state.level * 0.068)
    this.yaw = Math.atan2(delta.x, delta.z)
    const step = Math.min(delta.length(), dt * speed)
    delta.normalize().multiplyScalar(step)
    const x = pos.x,
      z = pos.z
    space.move(pos, delta.x, delta.z, this.height, agent)
    this.foot += Math.hypot(pos.x - x, pos.z - z)
    if (this.foot > 0.94 && distance < 16) {
      this.foot = 0
      audio.entityThump(0.14 * (1 - distance / 16), !visible)
      if (engine.settings.get('pursuitCaptions')) engine.ui.pursuitCue(pos.y > player.pos.y + 1.6)
    }
    return false
  }
  dispose() {
    this.worker.terminate()
    this.route = []
  }
}
