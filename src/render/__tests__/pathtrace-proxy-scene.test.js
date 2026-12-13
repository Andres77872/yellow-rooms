import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../textures.js', () => ({
  floorTexture: (anisotropy) => Object.assign(new THREE.Texture(), { anisotropy }),
  wallTexture: (anisotropy) => Object.assign(new THREE.Texture(), { anisotropy }),
  ceilingTexture: (anisotropy) => Object.assign(new THREE.Texture(), { anisotropy }),
  surfaceDetailTexture: (albedo) => Object.assign(new THREE.Texture(), { anisotropy: albedo.anisotropy }),
}))

import { createGBufferMaterials } from '../gbufferMaterials.js'
import { createGeometries } from '../geometries.js'
import {
  DEFAULT_LIGHT_RADIUS,
  PANEL_AREA,
  PANEL_D,
  PANEL_W,
  flashPose,
  flashlightParams,
  panelLights,
  floorLamps,
  selectChunks,
  selectLamps,
} from '../pathtrace/proxyScene.js'
import { SceneMirror } from '../pathtrace/sceneMirror.js'
import { FLASH_HAND_OFFSET } from '../flashFrame.js'
import { Chunk } from '../../world/Chunk.js'
import { worldConfigForFamily } from '../../world/mapFamily.js'
import { hashStr } from '../../world/core/hash.js'
import {
  CHUNK_WORLD,
  EYE_H,
  FLASH_COS_INNER,
  FLASH_COS_OUTER,
  HUB_CELL,
  SPAWN_WORLD,
  WALL_H,
} from '../../world/constants.js'

// The experimental WebGPU path tracer's proxy scene (render/pathtrace): the
// game's real generated office chunks around spawn, mirrored for the tracer
// without touching anything the deferred renderer draws.

const materials = createGBufferMaterials({ capabilities: { getMaxAnisotropy: () => 4 } })
const geom = createGeometries()
const { config } = worldConfigForFamily('office')
const seed = hashStr('review#1')
const chunks = []
for (let cz = -1; cz <= 1; cz++) {
  for (let cx = -1; cx <= 1; cx++) {
    const clear = cx === 0 && cz === 0 ? [{ cx: 0, cy: 0, cz: 0, lx: HUB_CELL, lz: HUB_CELL, r: 1 }] : null
    chunks.push(new Chunk(cx, 0, cz, seed, materials, geom, null, config, clear, null))
  }
}

function spawnCamera(yaw = 0.6) {
  const camera = new THREE.PerspectiveCamera(72, 16 / 9, 0.1, 180)
  camera.position.set(SPAWN_WORLD, EYE_H, SPAWN_WORLD)
  camera.rotation.set(0, yaw, 0, 'YXZ')
  camera.updateMatrixWorld()
  return camera
}

describe('chunk and lamp selection', () => {
  it('keeps the camera floor within the radius, and other floors only through an opening', () => {
    const fake = (cx, cy, cz, apertures = []) => ({ cx, cy, cz, apertures })
    const stair = [{ kind: 'stair' }]
    const all = [
      fake(0, 0, 0, stair), // camera floor, hole in its ceiling
      fake(1, 0, 0), // camera floor, sealed
      fake(5, 0, 0), // too far
      fake(0, 1, 0), // above the hole: kept
      fake(1, 1, 0), // above a sealed ceiling: dropped
      fake(0, 2, 0), // two floors up: dropped
      fake(0, -1, 0), // below, sealed: dropped
      fake(1, -1, 0, stair), // below, its ceiling opens into the camera floor: kept
    ]
    const picked = selectChunks(all, 10, 10, 0, CHUNK_WORLD)
    expect(picked).toEqual([all[0], all[1], all[3], all[7]])
  })

  it('keeps the nearest lamps within the radius, capped, and counts the rest', () => {
    const lamps = [8, 2, 30, 5, 1].map((x) => new THREE.Vector3(x, 0, 0))
    const { kept, culled } = selectLamps(lamps, new THREE.Vector3(), 10, 3)
    expect(kept.map((v) => v.x)).toEqual([1, 2, 5])
    expect(culled).toBe(2)
  })

  it('without the ChunkManager policy, only lamps on the camera floor are candidates', () => {
    const lamp = (x, cy) => Object.assign(new THREE.Vector3(x, 0, 0), { cy })
    const a = lamp(1, 0)
    const b = lamp(2, 1)
    const c = lamp(3, 0)
    expect(floorLamps([{ lamps: [a, b] }, { lamps: [c] }], 0)).toEqual([a, c])
    expect(floorLamps([{ lamps: [a, b] }], 1)).toEqual([b])
  })
})

describe('shared worker scene on real office chunks', () => {
  const selected = selectChunks(chunks, SPAWN_WORLD, SPAWN_WORLD, 0)
  const eye = spawnCamera().position
  const panels = (options = {}) => panelLights({ eye, chunks: selected, lampPower: 1.15, ...options })

  it('selects the same three chunks without touching the game geometries', () => {
    expect(selected.map((c) => [c.cx, c.cz])).toEqual([[0, 0], [1, 0], [0, 1]])
    const records = []
    const mirror = new SceneMirror(msg => records.push(msg))
    mirror.sceneChunks(selected)
    const count = records.filter(m => m.type === 'geometry').length
    mirror.sceneChunks(selected)
    expect(count).toBeGreaterThan(0)
    expect(records.filter(m => m.type === 'geometry')).toHaveLength(count)
    for (const c of selected) c.group.traverse(o => {
      if (o.isMesh) expect(o.geometry.boundsTree).toBeUndefined()
    })
  })

  it('ignores sight culling but respects hidden detail parts', () => {
    const { group } = chunks[4]
    const count = () => {
      let n
      new SceneMirror(msg => { if (msg.type === 'chunk') n = msg.items.length }).sceneChunks([chunks[4]])
      return n
    }
    const original = group.visible
    const part = group.children.find(o => o.isMesh && o.visible && !o.userData.forwardOnly && o.count !== 0)
    try {
      const base = count()
      group.visible = false
      expect(count()).toBe(base)
      part.visible = false
      expect(count()).toBe(base - 1)
    } finally {
      group.visible = original
      part.visible = true
    }
  })

  it('places one area emitter below each panel and keeps its on-axis intensity', () => {
    const { lights } = panels()
    expect(lights.length).toBeGreaterThan(3)
    for (const l of lights) {
      expect(l.position[1]).toBeCloseTo(WALL_H - 0.03, 6)
      expect(l.width).toBe(PANEL_W)
      expect(l.height).toBe(PANEL_D)
      expect(l.intensity).toBeCloseTo(1.15 / PANEL_AREA, 6)
      expect(new THREE.Vector3(...l.position).distanceTo(eye)).toBeLessThanOrEqual(DEFAULT_LIGHT_RADIUS + 0.6)
    }
    expect(panels({ maxLights: 3 })).toEqual({ culled: floorLamps(selected, 0).length - 3, lights: lights.slice(0, 3) })
    const only = [...chunks[4].lamps].sort((a, b) => a.distanceTo(eye) - b.distanceTo(eye)).slice(0, 2)
    expect(panels({ lamps: only }).lights.map(l => [l.position[0], l.position[2]])).toEqual(only.map(l => [l.x, l.z]))
  })

  it('matches the hand offset, cone and camera direction in viewer mode', () => {
    const spot = flashlightParams({
      color: new THREE.Color(1, 0.95, 0.8), intensity: 1.5, range: 26,
      cosInner: FLASH_COS_INNER, cosOuter: FLASH_COS_OUTER,
    })
    expect(Math.cos(spot.angle)).toBeCloseTo(FLASH_COS_OUTER, 6)
    expect(Math.cos(spot.angle * (1 - spot.penumbra))).toBeCloseTo(FLASH_COS_INNER, 6)
    expect(spot.distance).toBe(26)
    expect(spot.decay).toBe(2)
    for (const yaw of [0, Math.PI / 2]) {
      const cam = spawnCamera(yaw)
      const pose = flashPose(cam)
      const hand = new THREE.Vector3(...FLASH_HAND_OFFSET).applyMatrix4(cam.matrixWorld)
      expect(hand.distanceTo(new THREE.Vector3(...pose.position))).toBeLessThan(1e-6)
      const aim = new THREE.Vector3(...pose.target).sub(hand).normalize()
      expect(aim.dot(cam.getWorldDirection(new THREE.Vector3()))).toBeCloseTo(1, 6)
    }
  })
})
