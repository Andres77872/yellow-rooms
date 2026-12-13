import * as THREE from 'three'
import { CELL, CHUNK_WORLD, LIGHT_RANGE } from '../../world/constants.js'
import { applyLampRecordTint, lampTint } from '../../world/lampCharacter.js'
import { FLASH_HAND_OFFSET } from '../flashFrame.js'

// Shared selection and lighting for the worker. Copy the engine's lamp
// power, tint and panel footprint. Offset the light just below its dark
// proxy to avoid coplanar shadow rays. The visible panel and its emission
// stay in the G-buffer, so it can still flicker and bloom.
// Lit-panel footprint (render/geometries.js: PlaneGeometry(1.7, 1.0)).
export const PANEL_W = 1.7
export const PANEL_D = 1.0
export const PANEL_AREA = PANEL_W * PANEL_D
// Chunk lamp points hang at WALL_H - 0.5 (world/mesh.js); the recessed panel
// mesh sits at WALL_H - 0.02. The area light goes 1 cm below the mesh.
const LAMP_POINT_DROP = 0.5
const PANEL_MESH_DROP = 0.02
const PANEL_LIGHT_CLEARANCE = 0.01
export const PANEL_LIGHT_LIFT = LAMP_POINT_DROP - PANEL_MESH_DROP - PANEL_LIGHT_CLEARANCE

export const DEFAULT_LIGHT_RADIUS = LIGHT_RANGE + CELL
export const DEFAULT_MAX_LIGHTS = 64
// Geometry reach: every surface the kept lamps can light, plus a margin so
// corridors do not end in a void within the first bounce.
export const DEFAULT_GEOMETRY_RADIUS = DEFAULT_LIGHT_RADIUS + 2 * CELL
// Flashlight disc radius for the tracer's spot light (m). A hand torch lens.
const FLASH_RADIUS = 0.02

const white = new THREE.Color(1, 1, 1)
const _pos = new THREE.Vector3()
const _dir = new THREE.Vector3()
const _v = new THREE.Vector3()
const _tint = [1, 1, 1]

// Horizontal distance from (x, z) to a chunk's footprint (0 inside it).
function chunkDistance(chunk, x, z) {
  const minX = chunk.cx * CHUNK_WORLD
  const minZ = chunk.cz * CHUNK_WORLD
  const dx = Math.max(minX - x, 0, x - (minX + CHUNK_WORLD))
  const dz = Math.max(minZ - z, 0, z - (minZ + CHUNK_WORLD))
  return Math.hypot(dx, dz)
}

const hasApertures = (c) => (c?.apertures?.length ?? 0) > 0

// Chunks the traced view needs, within `radius` horizontally: the camera's
// floor, plus a neighbouring floor's chunk only where an opening joins it to
// the camera floor (Chunk.apertures are holes in a chunk's CEILING: stairs,
// atria, multilevel voids). Everywhere else the slabs seal a floor, so the
// other floors' geometry could never be hit and only costs build time.
export function selectChunks(chunks, x, z, floor, radius = DEFAULT_GEOMETRY_RADIUS) {
  const list = [...chunks]
  const at = new Map()
  for (const c of list) at.set(`${c.cx},${c.cy ?? 0},${c.cz}`, c)
  const out = []
  for (const c of list) {
    const cy = c.cy ?? 0
    if (Math.abs(cy - floor) > 1) continue
    if (cy === floor + 1 && !hasApertures(at.get(`${c.cx},${floor},${c.cz}`))) continue
    if (cy === floor - 1 && !hasApertures(c)) continue
    if (chunkDistance(c, x, z) > radius) continue
    out.push(c)
  }
  return out
}

// Candidate lamps without the ChunkManager's cross-floor policy: the
// camera's floor only (a lamp on another floor is behind a slab unless an
// aperture says otherwise, and only collectLampsNear knows that).
export function floorLamps(chunks, floor) {
  const out = []
  for (const c of chunks) for (const lamp of c.lamps ?? []) if ((lamp.cy ?? floor) === floor) out.push(lamp)
  return out
}

// Of `candidates`, the lamps within `radius` (3D) of `origin`, nearest
// first, at most `max`. Returns { kept, culled }.
export function selectLamps(candidates, origin, radius = DEFAULT_LIGHT_RADIUS, max = DEFAULT_MAX_LIGHTS) {
  const near = []
  for (const lamp of candidates) {
    const d = lamp.distanceTo(origin)
    if (d <= radius) near.push({ lamp, d })
  }
  near.sort((a, b) => a.d - b.d)
  const kept = near.slice(0, max).map((e) => e.lamp)
  return { kept, culled: candidates.length - kept.length }
}

// The lit panels around `eye` as plain area-light descriptions (see the
// header): { lights: [{ color, intensity, width, height, position }], culled }.
// Every light points straight down (-Z rotated onto -Y) with its width on X
// like the panel. The worker creates the lights.
export function panelLights({
  eye,
  floor = 0,
  lamps = null,
  chunks = [],
  lampColor = white,
  lampPower = 1,
  lightRadius = DEFAULT_LIGHT_RADIUS,
  maxLights = DEFAULT_MAX_LIGHTS,
}) {
  const candidates = lamps ?? floorLamps(chunks, floor)
  const { kept, culled } = selectLamps(candidates, eye, lightRadius, maxLights)
  const lights = kept.map((lamp) => {
    lampTint(lamp.x, lamp.z, lamp.cy ?? floor, _tint, lamp.role ?? 0)
    applyLampRecordTint(_tint, lamp.tint)
    return {
      color: [_tint[0] * lampColor.r, _tint[1] * lampColor.g, _tint[2] * lampColor.b],
      intensity: lampPower / PANEL_AREA,
      width: PANEL_W,
      height: PANEL_D,
      position: [lamp.x, lamp.y + PANEL_LIGHT_LIFT, lamp.z],
    }
  })
  return { lights, culled }
}

// The torch as physical spot parameters: the engine's
// smoothstep(cosOuter, cosInner) cone mapped onto three's angle / penumbra,
// 1/d^2 out to the torch range.
export function flashlightParams({ color, intensity, range, cosInner, cosOuter }) {
  const outer = Math.acos(cosOuter)
  const inner = Math.acos(cosInner)
  return {
    color: [color.r, color.g, color.b],
    intensity,
    distance: range,
    angle: outer,
    penumbra: 1 - inner / outer,
    decay: 2,
    radius: FLASH_RADIUS,
  }
}

// Torch pose for `camera`: the hand-offset origin and a target 10 m along
// the camera's forward axis. Plain arrays, for the realtime worker.
export function flashPose(camera) {
  camera.updateMatrixWorld()
  _pos.set(...FLASH_HAND_OFFSET).applyMatrix4(camera.matrixWorld)
  camera.getWorldDirection(_dir)
  _v.copy(_pos).addScaledVector(_dir, 10)
  return { position: _pos.toArray(), target: _v.toArray() }
}
