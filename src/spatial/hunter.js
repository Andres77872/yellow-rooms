import { Vector3 } from 'three'
import {
  EXPLORER_WALK, FLASH_COS_OUTER, HUSK_AWAY_TIME, HUSK_BAND_MAX, HUSK_CLOSE, HUSK_RESPAWN_FADE, HUSK_SPAWN_CD, HUSK_TOUCH, HUSK_VANISH,
  PURSUER_CATCH, PURSUER_LEASH, PURSUER_RELOCATE_CD, PURSUER_SPAWN_GRACE, PURSUER_STUCK_RELOCATE,
  STALKER_SIGHT, STALKER_LOST_TIME, STALKER_RESPAWN_CD, STALKER_SPAWN_GRACE, STALKER_WARNING,
  STALKER_VISIBLE_MIN, STALKER_CATCH,
} from '../core/constants.js'
import { stareLimit, updateSanity, updateStare } from '../core/survival.js'
import { hazardDamage, sightTimeLeft, stalkerSpeed } from '../entities/behavior.js'
import { pursuerSpeed, shouldRelocate } from '../entities/pursuerLogic.js'
import { HUNTER } from './space.js'
import { clamp } from './shape.js'
import { physicalData } from './qualification.js'
import { layerAt } from './layers.js'
import { approachToExit, bands } from './encounter.js'

const eye = new Vector3(), target = new Vector3(), delta = new Vector3(), facing = new Vector3()
const body = new Vector3(), playerBody = new Vector3()
const crawler = { ...HUNTER, height: 0.98, low: 0.98 }
const firstSpawn = { husk: HUSK_SPAWN_CD, pursuer: 0, stalker: STALKER_SPAWN_GRACE }

function watched(space, player, p, height) {
  eye.copy(p).y += height * 0.75
  const forward = player.camera.getWorldDirection(facing)
  return delta.subVectors(eye, player.camera.position).normalize().dot(forward) > 0.3 &&
    space.visible(player.camera.position, eye)
}

// The eyes can see across a low railing or through glass. Check the
// physical span below the eyes before applying damage or taking a shortcut.
function reachable(space, from, to) {
  body.copy(from).y += 0.55
  playerBody.copy(to).y += 0.55
  return space.visible(body, playerBody, true) && space.visible(eye, target, true)
}

// A step on the same ramp or moving platform has no vertical direction.
export function footstepDirection(space, from, to) {
  const dy = from.y - to.y
  const floors = space.data.storeys
  if (Math.abs(dy) < 1.7 || !floors?.length || layerAt(floors, from.y) === layerAt(floors, to.y))
    return 'nearby'
  space.support(from)
  const group = space.supportGroup
  space.support(to)
  if (group > 0 && group === space.supportGroup) return 'nearby'
  return dy > 0 ? 'above' : 'below'
}

export class Hunter {
  constructor(space, player, kind, worker, saved) {
    this.space = space
    this.player = player
    this.kind = kind
    this.worker = worker
    this.agent = kind === 'pursuer' ? crawler : HUNTER
    this.height = this.agent.height
    this.pos = saved?.p && space.valid(saved.p, this.height, this.agent) ? new Vector3(...saved.p) : null
    this.next = this.pos ? 0 : saved?.next ?? firstSpawn[kind]
    this.route = []
    this.yaw = saved?.yaw ?? 0
    this.busy = false
    this.id = 0
    this.stateLabel = 'spawning'
    this.tension = 0
    this.damage = 0
    this.foot = 0
    this.grace = saved?.grace ?? 0
    this.lost = saved?.lost ?? STALKER_LOST_TIME
    this.lastSeen = saved?.target ? new Vector3(...saved.target) : player.pos.clone()
    this.away = 0
    this.stalled = 0
    this.relocateIn = 0
  }

  snapshot() {
    return {
      p: this.pos?.toArray() ?? null, yaw: this.yaw,
      next: Math.max(0, this.next), grace: this.grace, lost: this.lost,
      target: this.lastSeen.toArray(),
    }
  }

  plan(spawning = !this.pos, approach) {
    if (this.busy || this.failed) return
    this.busy = true
    const dest = !spawning && this.kind === 'stalker' ? this.lastSeen : this.player.pos
    const avoid = spawning ? this.neighbors?.filter((a) => a.pos).map((a) => a.pos.toArray()) ?? [] : undefined
    if (spawning && this.kind === 'husk') {
      for (const gate of this.space.data.passages ?? []) avoid.push([...gate.p, HUSK_CLOSE + 0.5])
      // Preserve the certified walk in both room configurations. Only
      // nearby exclusion points are sent, never the remainder of the route.
      for (const route of this.space.data.routes ?? []) {
        let last
        for (const [x, y, z] of route) {
          if (delta.set(x, y, z).distanceToSquared(dest) > (HUSK_BAND_MAX + 2) ** 2 || (last && delta.distanceToSquared(last) < 0.36)) continue
          avoid.push([x, y, z, 1.32])
          last = delta.clone()
        }
      }
    }
    this.worker.postMessage({
      id: ++this.id, kind: this.kind, amount: this.space.amount, approach,
      start: spawning ? null : this.pos.toArray(), dest: dest.toArray(),
      avoid,
      look: spawning ? this.player.camera.getWorldDirection(facing).toArray() : undefined,
    })
    this.next = this.kind === 'stalker' && !spawning ? 0.36 : 0.85
    if (spawning) this.relocateIn = PURSUER_RELOCATE_CD
  }

  receive(data) {
    if (data.id !== this.id) return
    this.busy = false
    const { space, player, kind } = this
    if (data.amount !== space.amount || !data.from) return
    const p = new Vector3(...data.from)
    if (data.spawning) {
      // The player can move or change floors during the worker's A* search.
      // Revalidate the live distance even when recovering a stalled follower.
      const distance = p.distanceTo(player.pos)
      const [min, max] = bands[kind]
      if (distance < min || distance > max || !space.valid(data.from, this.height, this.agent)) return
      if (this.neighbors?.some((a) => a.pos && a.pos.distanceToSquared(p) < 2.5 ** 2)) return
      if (kind === 'stalker' && distance < STALKER_VISIBLE_MIN && watched(space, player, p, this.height)) return
      const first = !this.pos
      this.pos = p
      const firstStep = data.route.find(([x, , z]) => (x - p.x) ** 2 + (z - p.z) ** 2 > 0.01)
      this.yaw = firstStep ? Math.atan2(firstStep[0] - p.x, firstStep[2] - p.z) :
        Math.atan2(player.pos.x - p.x, player.pos.z - p.z)
      this.stalled = this.away = this.foot = 0
      this.grace = kind === 'stalker' ? STALKER_WARNING : first && kind === 'pursuer' ? PURSUER_SPAWN_GRACE : 0
      this.lastSeen.fromArray(data.dest)
      this.lost = STALKER_LOST_TIME
    } else if (!this.pos || this.pos.distanceTo(p) > 1.55 || !data.route.length) {
      // A fresh sweep can miss the nearest sample between two steps on
      // a staircase. Keep walking the previous waypoints until replanning
      // succeeds. Each movement still collides with the live room.
      return
    }
    this.route = data.route.map((q) => new Vector3(...q))
    while (this.route.length > 1 && this.route[0].distanceToSquared(this.pos) > this.route[1].distanceToSquared(this.pos))
      this.route.shift()
  }

  retire(cooldown) {
    this.id++ // a late reply must not revive the old encounter
    this.busy = false
    this.pos = null
    this.route.length = 0
    this.tension = this.damage = 0
    this.next = cooldown
    this.stateLabel = 'dormant'
    return false
  }

  tick(dt, engine) {
    const { player, space, pos, agent, kind } = this
    const { state, cycle, audio } = engine
    this.next -= dt
    this.relocateIn -= dt
    if (!pos) {
      if (this.next <= 0 && !cycle.moving) this.plan()
      return false
    }
    const distance = pos.distanceTo(player.pos)
    eye.copy(pos).y += this.height * 0.8
    target.copy(player.pos).y += player.height * 0.8
    if (kind === 'husk') {
      // Never hold a door or ride a lift. A changed room may take back the
      // floor under a stationary hazard.
      if (cycle.moving && !space.valid(pos.toArray(), this.height, agent)) return this.retire(HUSK_RESPAWN_FADE)
      this.away = distance > HUSK_VANISH ? this.away + dt : 0
      if (this.away >= HUSK_AWAY_TIME && !watched(space, player, pos, this.height)) return this.retire(HUSK_RESPAWN_FADE)
      const exposed = distance < HUSK_CLOSE && reachable(space, pos, player.pos)
      this.damage = hazardDamage(distance, exposed)
      this.tension = exposed ? 1 - 0.4 * distance / HUSK_CLOSE : 0
      this.stateLabel = exposed ? 'cornered' : 'watching'
      return exposed && distance <= HUSK_TOUCH
    }

    this.grace = Math.max(0, this.grace - dt)
    const fast = kind === 'stalker'
    const visible = distance < STALKER_SIGHT && space.visible(eye, target)
    this.tension = clamp(1 - distance / 14) * (visible ? 1 : 0.4)
    let pinned = false
    if (fast) {
      this.lost = sightTimeLeft(this.lost, dt, visible)
      if (visible) this.lastSeen.copy(player.pos)
      const inBeam = visible && state.flashlightOn &&
        delta.subVectors(eye, target).normalize().dot(player.camera.getWorldDirection(facing)) > FLASH_COS_OUTER
      const limit = stareLimit(state.level)
      pinned = inBeam && state.exposure < limit
      updateStare(state, dt, inBeam, limit)
      if (!this.lost) return this.retire(STALKER_RESPAWN_CD)
    }

    const relocate = !fast && (shouldRelocate(distance, PURSUER_LEASH, this.relocateIn) ||
      (this.stalled >= PURSUER_STUCK_RELOCATE && this.relocateIn <= 0))
    if (!cycle.moving && (this.next <= 0 || relocate)) this.plan(relocate)
    if (this.grace > 0 || pinned) {
      this.stateLabel = this.grace > 0 ? 'spawning' : 'frozen'
      return false
    }
    this.stateLabel = fast && !visible ? 'pursuing' : 'chasing'
    const radius = fast ? STALKER_CATCH : PURSUER_CATCH
    const direct = visible && distance < 2.1 && reachable(space, pos, player.pos)
    if (distance <= radius && direct) return true
    while (this.route.length && this.route[0].distanceTo(pos) < 0.055) this.route.shift()
    const q = direct ? player.pos : this.route[0]
    const x = pos.x, z = pos.z
    if (q) {
      delta.subVectors(q, pos)
      delta.y = 0
      const speed = fast ? stalkerSpeed(state.level, EXPLORER_WALK) : pursuerSpeed(state.level, EXPLORER_WALK)
      this.yaw = Math.atan2(delta.x, delta.z)
      const step = Math.min(delta.length(), dt * speed)
      delta.normalize().multiplyScalar(step)
      space.move(pos, delta.x, delta.z, this.height, agent)
    }
    const moved = Math.hypot(pos.x - x, pos.z - z)
    this.stalled = moved < dt * 0.08 ? this.stalled + dt : 0
    this.foot += moved
    if (this.foot > 0.94 && distance < 16) {
      this.foot = 0
      audio.entityThump(0.14 * (1 - distance / 16), !visible)
      if (engine.settings.get('pursuitCaptions')) engine.ui.pursuitCue(footstepDirection(space, pos, player.pos))
    }
    return false
  }
}

export class Encounter {
  constructor(space, player, saved, available = ['stalker', 'pursuer', 'husk']) {
    this.worker = new Worker(new URL('./pathWorker.js', import.meta.url), { type: 'module' })
    this.actors = {}
    for (const kind of available) {
      let slot = saved?.actors?.[kind] ?? (kind === 'pursuer' && saved?.hunter ? { p: saved.hunter } : null)
      // A return passage can put the player at a different gate. Preserve
      // close pursuit on a normal save, but never spawn on a new landing.
      if (saved?.reentering && slot?.p && delta.fromArray(slot.p).distanceTo(player.pos) < bands[kind][0]) slot = null
      this.actors[kind] = new Hunter(space, player, kind, this.worker, slot)
    }
    this.list = Object.values(this.actors)
    for (const actor of this.list) actor.neighbors = this.list.filter((a) => a !== actor)
    this.tension = 0
    this.worker.onmessage = ({ data }) => this.actors[data.kind]?.receive(data)
    this.worker.onerror = () => {
      for (const actor of this.list) {
        actor.busy = false
        actor.failed = true
      }
    }
    this.worker.postMessage({ level: physicalData(space.data), amount: space.amount })
    const slow = this.actors.pursuer
    if (slow) slow.plan(!slow.pos, !slow.pos ? approachToExit(space.data.routes?.[Math.round(space.amount)]) : undefined)
    const hazard = this.actors.husk
    if (hazard && !hazard.pos && !saved) hazard.plan()
  }

  snapshot() {
    return Object.fromEntries(this.list.map((actor) => [actor.kind, actor.snapshot()]))
  }

  occupants(player) {
    const occupants = [player]
    for (const actor of this.list) if (actor.pos && actor.kind !== 'husk') occupants.push(actor)
    return occupants
  }

  tick(dt, engine) {
    const { state } = engine
    this.tension = 0
    if (!this.actors.stalker?.pos) updateStare(state, dt, false, stareLimit(state.level))
    for (const actor of this.list) {
      if (actor.tick(dt, engine)) return true
      this.tension = Math.max(this.tension, actor.tension)
    }
    const damage = this.actors.husk?.damage
    updateSanity(state, dt, this.tension, damage)
    return false
  }

  dispose() {
    this.worker.terminate()
  }
}
