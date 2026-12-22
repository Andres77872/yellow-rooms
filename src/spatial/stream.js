import { Vector3 } from 'three'
import { adjacent, returnPassage } from './passages.js'
import { buildWorld, illuminate, MAX_ATTEMPTS, validate } from './jobs.js'
import { Space } from './space.js'
import { Cycle } from './cycle.js'
import { View } from './render/view.js'
import { Encounter } from './hunter.js'
import { SpatialSound } from './sound.js'
import { applyVisuals, fieldTier } from './preferences.js'
import { save } from './checkpoint.js'

const nearby = (pos, { p }) => Math.hypot(pos.x - p[0], pos.y - p[1], pos.z - p[2])
const mark = new Vector3()

// Wait for discovery. No worker runs behind the menu, at the spawn
// point, or for a marker on the other side of a wall.
function discoverPassage(space, player, direction) {
  const { pos } = player
  if (nearby(pos, space.data.spawn) < 1) return
  let next,
    best = 9
  for (const gate of space.data.passages) {
    const d = nearby(pos, gate)
    if (d > 9 || Math.abs(pos.y - gate.p[1]) >= 1.72) continue
    // A small margin keeps a work in progress when two marks are
    // almost equidistant, as on a short gallery or a switchback.
    const score = d - (gate.direction === direction ? 1 : 0)
    if (score >= best) continue
    mark.fromArray(gate.p).y += 0.22
    if (!space.visible(player.camera.position, mark)) continue
    best = score
    next = gate
  }
  return next
}

// Each address is a native, seeded extension of the current family.
// A transfer connects two real walkable points without imposing shared
// boundary walls on wells, towers, curved tracks or suspended spans.
// At most one neighbour is being built OR held for the return journey.
export class SectorStream {
  constructor(engine) {
    this.engine = engine
    this.retryAt = 0
  }
  use(passage) {
    this.requested = passage
    this.retryAt = 0
    this.update()
  }
  update() {
    const e = this.engine
    if (e.crossing || e.lost) return
    const { pos } = e.player
    if (this.requested && nearby(pos, this.requested) > 3) this.requested = null
    const next = this.requested ?? discoverPassage(e.space, e.player, this.direction)
    if (!next) return
    const { direction } = next
    if (direction !== this.direction) {
      this.cancelPending()
      this.direction = direction
      this.retryAt = 0
    }
    if (e.cycle.time < this.retryAt) return
    if (this.prepared) {
      if (!this.requested || e.cycle.moving) return
      const { space } = this.prepared
      const landing = returnPassage(space.data.passages, next, this.prepared.previous)
      space.set(e.space.amount)
      if (landing && space.valid(landing.p)) {
        e.crossing = { elapsed: 0, passage: landing, departure: next }
        this.requested = null
      }
      return
    }
    if (this.pending) return
    const region = adjacent(e.space.data.region, direction)
    const job = (this.pending = new AbortController())
    this.ready = this.build(region, job.signal)
      .catch((error) => {
        if (job.signal.aborted) return
        this.retryAt = e.cycle.time + 5
        this.requested = null
        console.warn('Passage unavailable', error)
      })
      .finally(() => {
        if (job === this.pending) this.pending = null
      })
  }
  async build(region, signal) {
    const e = this.engine
    const { family, seed, level, dimensions } = e.space.data
    for (let attempt = 0; attempt < MAX_ATTEMPTS && !signal.aborted; attempt++) {
      const payload = { family, seed, level, attempt, layout: { ...dimensions, region } }
      const data = await buildWorld(payload, signal)
      if (!data || signal.aborted) return
      const routes = await validate(data, signal, e.tier)
      if (!routes || signal.aborted) continue
      data.routes = routes
      const tier = fieldTier(e.settings.data, e.tier)
      const field = await illuminate(data, signal, tier, e.renderer, true)
      if (signal.aborted) return
      const space = new Space(data)
      space.lighting = Promise.resolve(field)
      space.fieldTier = tier
      let view
      const cancel = () => this.discard({ view, space })
      try {
        view = new View(e.renderer, e.camera, space, tier)
        signal.addEventListener('abort', cancel, { once: true })
        await view.ready
        if (!signal.aborted) this.prepared = { space, view, track: [] }
      } finally {
        signal.removeEventListener('abort', cancel)
        if (!signal.aborted && (!view || view !== this.prepared?.view)) cancel()
      }
      return
    }
    if (!signal.aborted) throw Error('No verified passage for sector ' + region.x + ', ' + region.z)
  }
  // Called at the dark frame of a crossing, never asynchronously from
  // a worker callback, or while the inspector is using the old space.
  arrive(landing, departure) {
    const e = this.engine
    const { space, view, track, actors } = this.prepared
    this.prepared = {
      space: e.space,
      view: e.view,
      track: e.track,
      actors: e.encounter?.snapshot(),
      previous: { arrival: landing, departure },
    }
    this.direction = landing.direction
    e.relighting?.request.abort()
    e.relighting = null
    e.encounter?.dispose()
    e.sound?.dispose()
    e.space = space
    e.view = view
    e.track = track
    const cycle = new Cycle(space)
    const { target, origin, wait, time, actions } = e.cycle
    Object.assign(cycle, { target, origin, wait, time, actions })
    space.set(target)
    e.cycle = cycle
    e.player.place({ p: landing.p, yaw: e.player.yaw, pitch: e.player.pitch })
    view.resize()
    applyVisuals(view, e.settings.data)
    view.resetHistory()
    e.encounter = e.exploring
      ? null
      : new Encounter(space, e.player, actors ? { actors, reentering: true } : null)
    e.sound = new SpatialSound(e.audio, space)
    e.nextHud = 0
    e.updateField()
    save(e)
  }
  discard({ space, view }) {
    const { camera } = this.engine
    const mask = camera.layers.mask
    view?.dispose()
    camera.layers.mask = mask
    space.dispose()
  }
  cancelPending() {
    this.pending?.abort()
    this.pending = null
    if (this.prepared) this.discard(this.prepared)
    this.prepared = null
  }
  dispose() {
    this.cancelPending()
    this.requested = null
  }
}
