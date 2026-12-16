import { WORLD_VERSION } from './builder.js'
import { PLAYER } from './space.js'
import { worlds } from './catalog.js'
import { MAX_TRACK } from './survey.js'
import { sameDimensions, validDimensions, validRegion } from './dimensions.js'

const key = (family) => 'yellowrooms.spatial.v' + WORLD_VERSION + '.' + family
const within = (v, min, max) => Number.isFinite(v) && min <= v && v <= max
const vector = (p) => Array.isArray(p) && p.length === 3 && p.every((v) => within(v, -1000, 1000))
const unit = (v) => within(v, 0, 1)
const duration = (v) => within(v, 0, 1e8)

function validActors(actors) {
  if (actors === undefined) return true // previous single-hunter saves
  return actors !== null && typeof actors === 'object' && !Array.isArray(actors) &&
    Object.entries(actors).every(([kind, slot]) => (
      ['husk', 'pursuer', 'stalker'].includes(kind) && slot &&
      (slot.p === null || vector(slot.p)) && vector(slot.target) &&
      Number.isFinite(slot.yaw) && [slot.next, slot.grace, slot.lost].every((t) => within(t, 0, 60))
    ))
}

export function validSave(s, family) {
  return (
    !!s &&
    s.version === WORLD_VERSION &&
    s.family === family &&
    Object.hasOwn(worlds, family) &&
    typeof s.seed === 'string' &&
    s.seed.length > 0 &&
    s.seed.length <= 128 &&
    Number.isInteger(s.level) &&
    within(s.level, 1, 1e6) &&
    (s.dimensions === undefined || validDimensions(s.dimensions)) &&
    (s.dimensions?.size === 'extra-large'
      ? validRegion(s.region)
      : s.region === undefined) &&
    vector(s.p) &&
    Number.isFinite(s.yaw) &&
    within(s.pitch, -Math.PI / 2, Math.PI / 2) &&
    typeof s.low === 'boolean' &&
    typeof s.light === 'boolean' &&
    [s.battery, s.stamina, s.sanity, s.amount].every(unit) &&
    [0, 1].includes(s.target) &&
    (s.origin === undefined || [0, 1].includes(s.origin)) &&
    (s.retryIn === undefined || unit(s.retryIn)) &&
    duration(s.time) &&
    within(s.wait, -1, 1e4) &&
    Array.isArray(s.actions) &&
    s.actions.length <= 32 &&
    s.actions.every(duration) &&
    (s.track === undefined ||
      (Array.isArray(s.track) && s.track.length <= MAX_TRACK && s.track.every(vector))) &&
    validActors(s.actors) && (!s.hunter || vector(s.hunter))
  )
}

export function checkpoint({ player, state, cycle, space, encounter, track }) {
  const s = {
    version: WORLD_VERSION,
    family: state.mapFamily,
    level: state.level,
    dimensions: space.data.dimensions,
    region: space.data.region,
    seed: state.seedText,
    p: player.pos.toArray(),
    yaw: player.yaw,
    pitch: player.pitch,
    low: player.low,
    light: state.flashlightOn,
    battery: state.battery,
    stamina: state.stamina,
    sanity: state.sanity,
    time: cycle.time,
    target: cycle.target,
    origin: cycle.origin,
    retryIn: cycle.retryIn,
    amount: space.amount,
    wait: cycle.wait,
    actions: cycle.actions.slice(),
    track: track?.slice(),
    actors: encounter?.snapshot(),
  }
  if (!player.grounded || !validSave(s, s.family)) return null
  return s
}
// A checkpoint is a candidate until its regenerated floor has been tested.
// Never overwrite a rejected pose just because it passed the JSON checks.
export function readSave(family, previous = false) {
  try {
    const raw = localStorage.getItem(key(family) + (previous ? '.previous' : ''))
    const s = JSON.parse(raw)
    return validSave(s, family) ? s : null
  } catch {
    return null
  }
}

export function save(engine) {
  if (engine.exploring || engine.saveBlocked) return false
  const s = checkpoint(engine)
  if (!s) return false
  try {
    const id = key(s.family)
    const prior = readSave(s.family)
    const encoded = JSON.stringify(s)
    if (prior && !engine.recoveringSave) {
      const last = JSON.stringify(prior)
      if (last === encoded) return true
      // A tight storage quota may allow replacing the main record only.
      try { localStorage.setItem(id + '.previous', last) } catch { /* optional */ }
    }
    localStorage.setItem(id, encoded)
    engine.recoveringSave = false
    return true
  } catch {
    return false
  }
}

export function forget(family) {
  try {
    localStorage.removeItem(key(family) + '.previous')
    localStorage.removeItem(key(family))
  } catch {
    /* storage disabled */
  }
}
export function restore({ player, state, cycle, space }, s) {
  if (!validSave(s, space.data.family) || s.seed !== space.data.seed || s.level !== space.data.level)
    return false
  const { dimensions, region } = space.data
  if (!sameDimensions(s.dimensions, dimensions) || s.region?.x !== region?.x ||
      s.region?.z !== region?.z) return false
  const last = space.amount
  space.set(s.amount)
  if (!space.valid(s.p, s.low ? PLAYER.low : PLAYER.height)) {
    space.set(last)
    return false
  }
  Object.assign(cycle, {
    time: s.time,
    target: s.target,
    origin: s.origin ?? (s.target === s.amount ? s.target : 1 - s.target),
    retryIn: s.retryIn ?? 0,
    held: s.retryIn > 0,
    wait: s.wait,
    actions: s.actions.slice(),
  })
  Object.assign(state, {
    battery: s.battery,
    stamina: s.stamina,
    sanity: s.sanity,
    flashlightOn: s.light && s.battery > 0,
  })
  player.place(s)
  return true
}
