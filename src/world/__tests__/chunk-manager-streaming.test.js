import { afterEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { Chunk } from '../Chunk.js'
import { ChunkManager } from '../ChunkManager.js'
import { generateChunk } from '../generate.js'
import { officePlanCandidatesBuilt } from '../zones/officePlan.js'
import { digestChunk } from './support/chunkDigest.js'
import {
  CELL,
  CHUNK_WORLD,
  LOAD_RADIUS,
  LOAD_RADIUS_Y,
  MAX_BUILDS_PER_FRAME,
  STREAM_BUILD_BUDGET_MS,
  UNLOAD_RADIUS,
  UNLOAD_RADIUS_Y,
  chunkKey3,
} from '../constants.js'
import { DEFAULT_WORLD_CONFIG } from '../config.js'
import { worldConfigForFamily } from '../mapFamily.js'
import {
  MAP_FAMILY_LATTICE,
  MAP_FAMILY_OFFICE,
  MAP_FAMILY_SEWER,
  MAP_FAMILY_TOWER,
} from '../mapTypes.js'
import { slabContract } from '../structures/slab.js'
import { structureAt } from '../structures/contract.js'
import { RENDER_DETAIL_SHELL } from '../renderDetail.js'
import {
  chunkMultilevelRooms,
  multilevelBandBase,
  multilevelConfig,
  multilevelContract,
} from '../structures/multilevel.js'
import { discoverTowerFixture } from './tower-fixture.js'

const LOAD_COUNT = (LOAD_RADIUS * 2 + 1) ** 2 * (LOAD_RADIUS_Y * 2 + 1)
const TITLE_BACKDROP_RADIUS = 2
const TITLE_BACKDROP_COUNT = (TITLE_BACKDROP_RADIUS * 2 + 1) ** 2

function ordinaryConfig() {
  const config = structuredClone(DEFAULT_WORLD_CONFIG)
  config.multilevel.enabled = false
  return config
}

function tallConfig(levels = 15) {
  const config = structuredClone(DEFAULT_WORLD_CONFIG)
  config.multilevel.minLevels = levels
  config.multilevel.maxLevels = levels
  return config
}

function findStructure(seed, config, levelCy = 0, districtX = 1, districtZ = -1) {
  const K = multilevelConfig(config).districtChunks
  const baseCy = multilevelBandBase(
    seed,
    districtX * K,
    districtZ * K,
    levelCy,
    config
  )
  for (let dz = 0; dz < K; dz++) {
    for (let dx = 0; dx < K; dx++) {
      const structure = multilevelContract(
        seed,
        districtX * K + dx,
        districtZ * K + dz,
        baseCy,
        config
      )
      if (structure.hasRoom) return structure
    }
  }
  throw new Error('expected a deterministic multilevel structure')
}

// The stand-in builds of the managers below generate nothing, so update() has
// no district plan to run ahead of them: left on, it would hold every office
// build back for real planner candidates that no stand-in reads. The planning
// itself is covered in 'ChunkManager district planning ahead of builds'.
function withoutDistrictPlanning(cm) {
  cm._planPending = () => false
  return cm
}

function makeManager(seed = 1, config = ordinaryConfig()) {
  const cm = withoutDistrictPlanning(new ChunkManager(new THREE.Scene(), seed, null, null))
  cm.config = config
  const built = []

  // Exercise the real update/queue lifecycle without building render meshes.
  // Resident stand-ins preserve generation-backed structure discovery,
  // duplicate prevention, visibility and unload hysteresis.
  cm._buildNext = function () {
    const request = this.queue.shift()
    this.queued.delete(request.key)
    if (this.chunks.has(request.key)) return
    built.push({ ...request })
    const rooms = chunkMultilevelRooms(
      this.seed,
      request.cx,
      request.cz,
      request.cy,
      this.config
    )
    const structure = rooms.structure.hasRoom ? rooms.structure : null
    const chunk = {
      cx: request.cx,
      cy: request.cy,
      cz: request.cz,
      structure: structure,
      data: { structure: structure },
      apertures: [],
      lamps: [],
      group: { visible: true },
      renderDetail: null,
      setRenderDetail(detail) {
        this.renderDetail = detail
      },
      dispose() {},
    }
    this.chunks.set(request.key, chunk)
    this._enqueueStructureRequests(structure)
    this._applyVisibility(chunk)
    this._applyRenderDetail(chunk)
  }

  return { cm, built }
}

describe('cooperative prewarm', () => {
  it.each([1, 8, 30])('matches full resident order at a %i ms budget', async budget => {
    const full = makeManager()
    const sliced = makeManager()
    full.cm.prewarm(0, 0)
    let time = 0
    let yields = 0
    expect(await sliced.cm.prewarmSliced(0, 0, 0, {
      active: () => true, yieldTask: async () => { yields++ }, onSlice: () => {},
      budget, now: () => ++time,
    })).toBe(true)
    expect(yields).toBeGreaterThan(0)
    expect(sliced.built.map(r => r.key)).toEqual(full.built.map(r => r.key))
    expect(sliced.cm.queue).toHaveLength(0)
    expect(sliced.cm.queued.size).toBe(0)
  })
  it('defers only distant sealed slabs and completes to the full resident keys', async () => {
    const full = makeManager()
    const { cm } = makeManager()
    full.cm.prewarm(0, 0)
    await cm.prewarmSliced(0, 0, 0, {
      active: () => true, yieldTask: async () => {}, onSlice: () => {}, staged: true,
    })
    for (const r of cm.queue) {
      expect(r.floorPriority).toBe(2)
      expect(r.structureRequest).toBeFalsy()
      expect(Math.max(Math.abs(r.cx), Math.abs(r.cz))).toBeGreaterThan(2)
    }
    expect(cm.queued.size).toBe(cm.queue.length)
    cm.prewarm(0, 0)
    expect(new Set(cm.chunks.keys())).toEqual(new Set(full.cm.chunks.keys()))
  })

  it('never continues an old build after the world is reset', async () => {
    const { cm } = makeManager()
    expect(await cm.prewarmSliced(0, 0, 0, {
      active: () => true, yieldTask: async () => cm.reset(), onSlice: () => {}, budget: 0,
    })).toBe(false)
    expect(cm.chunks.size).toBe(0)
    expect(cm.queue).toHaveLength(0)
  })
})

function scheduledKeys(cm, built, from = 0) {
  return [...built.slice(from), ...cm.queue].map((request) => request.key)
}

function expectQueueMatchesLoadBox(cm, pcx, pcy, pcz) {
  expect(cm.queued).toEqual(new Set(cm.queue.map((request) => request.key)))
  expect(cm.queue).toHaveLength(new Set(cm.queue.map((request) => request.key)).size)
  for (const request of cm.queue) {
    expect(Math.abs(request.cx - pcx)).toBeLessThanOrEqual(LOAD_RADIUS)
    expect(Math.abs(request.cz - pcz)).toBeLessThanOrEqual(LOAD_RADIUS)
    expect(Math.abs(request.cy - pcy)).toBeLessThanOrEqual(LOAD_RADIUS_Y)
  }
}

function nextCanonicalId(id) {
  return id === 0xffffffff ? id - 1 : id + 1
}

function registerStructureAperture(seed, config, structure, slice, participant, cy) {
  const chunk = Object.assign(Object.create(Chunk.prototype), {
    cx: participant.cx,
    cy,
    cz: participant.cz,
    data: {
      structure: structure,
      structureUp: slice,
    },
    apertures: [],
  })
  chunk._registerStructureAperture(seed, config)
  return chunk.apertures
}

describe('Chunk static scene transforms', () => {
  it('caches the attached world transform and disables matrix recomputation for the subtree', () => {
    const scene = new THREE.Scene()
    const parent = new THREE.Group()
    parent.position.set(7, 2, -5)
    scene.add(parent)

    const group = new THREE.Group()
    group.position.set(CHUNK_WORLD, 3.6, -CHUNK_WORLD)
    const child = new THREE.Object3D()
    child.position.set(4, 1, 9)
    group.add(child)
    const chunk = Object.assign(Object.create(Chunk.prototype), { group })

    chunk.mount(parent)

    const groupWorld = new THREE.Vector3().setFromMatrixPosition(group.matrixWorld)
    const childWorld = new THREE.Vector3().setFromMatrixPosition(child.matrixWorld)
    expect(groupWorld.toArray()).toEqual([
      7 + CHUNK_WORLD,
      5.6,
      -5 - CHUNK_WORLD,
    ])
    expect(childWorld.toArray()).toEqual([
      11 + CHUNK_WORLD,
      6.6,
      4 - CHUNK_WORLD,
    ])
    group.traverse((object) => {
      expect(object.matrixAutoUpdate).toBe(false)
      expect(object.matrixWorldAutoUpdate).toBe(false)
    })

    const cachedGroupWorld = group.matrixWorld.clone()
    const cachedChildWorld = child.matrixWorld.clone()
    scene.updateMatrixWorld(true)
    expect(group.matrixWorld.equals(cachedGroupWorld)).toBe(true)
    expect(child.matrixWorld.equals(cachedChildWorld)).toBe(true)
  })
})

function plannedTowerFixture() {
  const discovered = discoverTowerFixture()
  expect(
    discovered.structure,
    'task 4.3 RED: structureAt must expose a canonical forced-profile Tower descriptor'
  ).toBeDefined()
  return discovered
}

function makeTowerManager(seed, config) {
  const cm = withoutDistrictPlanning(new ChunkManager(new THREE.Scene(), seed, null, null))
  cm.config = config
  const built = []

  // Exercise ChunkManager's real queue/retention/visibility logic while
  // keeping this headless proof independent from mesh construction.
  cm._buildNext = function () {
    const request = this.queue.shift()
    this.queued.delete(request.key)
    if (this.chunks.has(request.key)) return
    built.push({ ...request })
    const resolved = structureAt(
      this.seed,
      request.cx,
      request.cz,
      request.cy,
      this.config
    )
    const structure = resolved?.hasRoom === true ? resolved : null
    const chunk = {
      cx: request.cx,
      cy: request.cy,
      cz: request.cz,
      structure: structure,
      data: { structure: structure },
      apertures: [],
      lamps: [],
      group: { visible: true },
      renderDetail: null,
      setRenderDetail(detail) {
        this.renderDetail = detail
      },
      dispose() {},
    }
    this.chunks.set(request.key, chunk)
    this._enqueueStructureRequests(structure)
    this._applyVisibility(chunk)
    this._applyRenderDetail(chunk)
  }

  return { cm, built }
}

const LATTICE_SCAN_SEEDS = Object.freeze([0x1a771ce, 0x51a771ce, 0xc0ffee])
let latticeStreamingDiscovery = null

function plannedLatticeFixture() {
  if (!latticeStreamingDiscovery) {
    const base = structuredClone(DEFAULT_WORLD_CONFIG)
    base.mapFamily.profiles[MAP_FAMILY_LATTICE].enabled = true
    const config = worldConfigForFamily(MAP_FAMILY_LATTICE, base)

    for (const seed of LATTICE_SCAN_SEEDS) {
      for (let cy = -24; cy <= 24; cy++) {
        for (let cz = -4; cz <= 4; cz++) {
          for (let cx = -4; cx <= 4; cx++) {
            const structure = structureAt(seed, cx, cz, cy, config)
            if (
              structure?.hasRoom === true &&
              structure.family === MAP_FAMILY_LATTICE &&
              structure.kind === 'latticeDistrict'
            ) {
              latticeStreamingDiscovery = { config, seed, structure }
              break
            }
          }
          if (latticeStreamingDiscovery) break
        }
        if (latticeStreamingDiscovery) break
      }
      if (latticeStreamingDiscovery) break
    }

    latticeStreamingDiscovery ??= { config, seed: null, structure: null }
  }

  expect(
    latticeStreamingDiscovery.structure,
    'task 5.3 RED: structureAt must expose one canonical forced-profile Lattice district'
  ).not.toBeNull()
  return latticeStreamingDiscovery
}

function makeLatticeManager(seed, config) {
  const cm = withoutDistrictPlanning(new ChunkManager(new THREE.Scene(), seed, null, null))
  cm.config = config
  const built = []

  // This is functional streaming evidence only. The stand-ins exercise the
  // real queue, canonical ownership, visibility, retention, and unload paths;
  // they make no frame-time, memory, rendering, or build-throughput claim.
  cm._buildNext = function () {
    const request = this.queue.shift()
    this.queued.delete(request.key)
    if (this.chunks.has(request.key)) return
    built.push({ ...request })
    const resolved = structureAt(
      this.seed,
      request.cx,
      request.cz,
      request.cy,
      this.config
    )
    const structure = resolved?.hasRoom === true ? resolved : null
    const chunk = {
      cx: request.cx,
      cy: request.cy,
      cz: request.cz,
      structure: structure,
      data: { structure: structure },
      apertures: [],
      lamps: [],
      group: { visible: true },
      renderDetail: null,
      setRenderDetail(detail) {
        this.renderDetail = detail
      },
      dispose() {},
    }
    this.chunks.set(request.key, chunk)
    this._enqueueStructureRequests(structure)
    this._applyVisibility(chunk)
    this._applyRenderDetail(chunk)
  }

  return { cm, built }
}

describe('ChunkManager furniture model upgrade', () => {
  const fakeChunk = (cx, cy, cz) => ({
    cx, cy, cz,
    furnitureModelCount: 0,
    refreshFurniture: vi.fn(function (models) {
      this.furnitureModelCount = models.geometries.size
    }),
  })

  it('re-meshes residents nearest-first under the frame budget, not all at once', () => {
    const cm = new ChunkManager(new THREE.Scene(), 1, null, null)
    cm.config = ordinaryConfig()
    cm._planStreamingRequests = () => {}
    cm._unloadOutsideStreamingBounds = () => {}
    const near = fakeChunk(0, 0, 0)
    const far = fakeChunk(3, 0, 3)
    cm.chunks.set('far', far)
    cm.chunks.set('near', near)
    const lib = { geometries: new Map([[1, {}]]) }

    const rev0 = cm.meshRevision
    cm.upgradeFurnitureModels(lib)
    expect(near.refreshFurniture).not.toHaveBeenCalled() // deferred to update()

    let t = 0
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => t)
    near.refreshFurniture.mockImplementation(function (models) {
      this.furnitureModelCount = models.geometries.size
      t += STREAM_BUILD_BUDGET_MS // one refresh spends the whole slice
    })
    cm.update(0, 0, 0)
    expect(near.refreshFurniture).toHaveBeenCalledOnce()
    expect(far.refreshFurniture).not.toHaveBeenCalled()
    expect(cm._furnitureStale).toBe(true)
    // Every frame that swaps geometry invalidates the flashlight's cached
    // caster map, not just the upgrade call (the swap spans frames).
    const rev1 = cm.meshRevision
    expect(rev1).toBeGreaterThan(rev0)

    cm.update(0, 0, 0)
    expect(far.refreshFurniture).toHaveBeenCalledOnce()
    const rev2 = cm.meshRevision
    expect(rev2).toBeGreaterThan(rev1)
    cm.update(0, 0, 0)
    expect(cm._furnitureStale).toBe(false)
    expect(near.refreshFurniture).toHaveBeenCalledOnce() // already current
    expect(cm.meshRevision).toBe(rev2) // nothing swapped, nothing to re-render
    clock.mockRestore()
  })
})

describe('ChunkManager streaming queue', () => {
  afterEach(() => vi.restoreAllMocks())

  // Stand-in builds exercise queue order. Host load must not choose the
  // scheduler branch in tests that assert exact per-frame counts.
  function buildClock(cm, cost = 0.05) {
    let time = 100
    vi.spyOn(performance, 'now').mockImplementation(() => time)
    const build = cm._buildNext
    cm._buildNext = function () {
      build.call(this)
      time += cost
    }
  }

  it('validates tall-structure retention only for slabs beyond ordinary Y hysteresis', () => {
    const { cm } = makeManager()
    cm.prewarm(0, 0)
    const ownership = vi.spyOn(cm, '_chunkSharesStructure')

    cm._unloadOutsideStreamingBounds(0, 0, 0)
    expect(ownership).not.toHaveBeenCalled()
    expect(cm.loadedCount).toBe(LOAD_COUNT)

    const farCy = UNLOAD_RADIUS_Y + 1
    const key = chunkKey3(0, farCy, 0)
    const far = {
      cx: 0, cy: farCy, cz: 0,
      apertures: [], dispose: vi.fn(),
    }
    cm.chunks.set(key, far)
    cm._unloadOutsideStreamingBounds(0, 0, 0)

    expect(ownership).toHaveBeenCalledOnce()
    expect(ownership).toHaveBeenCalledWith(far, 0)
    expect(far.dispose).toHaveBeenCalledOnce()
    expect(cm.chunks.has(key)).toBe(false)
  })

  it('does not stack more builds after one chunk exhausts the frame budget', () => {
    const { cm, built } = makeManager()
    const times = [100, 100 + STREAM_BUILD_BUDGET_MS]
    const clock = vi.spyOn(performance, 'now').mockImplementation(
      () => times.shift() ?? 100 + STREAM_BUILD_BUDGET_MS
    )

    cm.update(0, 0, 0)

    expect(built).toHaveLength(1)
    expect(cm.queue).toHaveLength(LOAD_COUNT - 1)
    expect(cm.queued).toEqual(new Set(cm.queue.map(({ key }) => key)))
    clock.mockRestore()
  })

  it('holds a typical build back when it no longer fits behind the first', () => {
    const { cm, built } = makeManager()
    let t = 100
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => t)
    const build = cm._buildNext
    cm._buildNext = function () {
      build.call(this)
      t += 3
    }
    cm._unloadOutsideStreamingBounds = () => {}
    cm._buildCostMs = 3 // the running estimate after a few 3 ms builds

    cm.update(0, 0, 0)

    // 3 ms spent + 3 ms expected > the 4 ms budget: checking only after each
    // build would have paid for both.
    expect(built).toHaveLength(1)
    clock.mockRestore()
  })

  it('moves the unload behind a costly build to the next frame, where it replaces the build', () => {
    const { cm, built } = makeManager()
    let t = 100
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => t)
    const build = cm._buildNext
    cm._buildNext = function () {
      build.call(this)
      t += 3
    }
    const unload = vi.spyOn(cm, '_unloadOutsideStreamingBounds').mockImplementation(() => {
      t += 5
    })
    cm._buildCostMs = 3

    cm.update(0, 0, 0)
    expect(built).toHaveLength(1)
    expect(unload).not.toHaveBeenCalled()

    cm.update(0, 0, 0)
    expect(unload).toHaveBeenCalledOnce()
    expect(built).toHaveLength(1) // the disposal used this frame's budget

    cm.update(0, 0, 0)
    expect(unload).toHaveBeenCalledOnce()
    expect(built).toHaveLength(2)
    clock.mockRestore()
  })

  it('flushes a deferred unload when prewarm drains the queue', () => {
    const { cm } = makeManager()
    const unload = vi.spyOn(cm, '_unloadOutsideStreamingBounds')
    cm._unloadDeferred = true

    cm.prewarm(0, 0, 0)

    expect(cm._unloadDeferred).toBe(false)
    expect(unload).toHaveBeenCalled()
  })

  it('shrinks the per-frame build budget with the refresh interval on fast displays', () => {
    const { cm, built } = makeManager()
    let t = 100
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => t)
    const build = cm._buildNext
    cm._buildNext = function () {
      build.call(this)
      t += 1
    }
    cm._unloadOutsideStreamingBounds = () => {}

    cm.update(0, 0, 0) // 60 Hz: four 1 ms builds fit the 4 ms budget
    expect(built).toHaveLength(MAX_BUILDS_PER_FRAME)

    cm.setDisplayRate(144) // 6.9 ms frames: the budget is 4 * 60 / 144 ms
    cm.update(0, 0, 0)
    expect(built).toHaveLength(MAX_BUILDS_PER_FRAME + 1)

    cm.setDisplayRate(30) // slower displays never get more than the full budget
    cm.update(0, 0, 0)
    expect(built).toHaveLength(MAX_BUILDS_PER_FRAME * 2 + 1)
    clock.mockRestore()
  })

  it('bounds first-paint work to the near current-floor seed, then fills normally', () => {
    const { cm, built } = makeManager()
    buildClock(cm)

    cm.prewarmTitleBackdrop(
      CHUNK_WORLD * 0.25,
      CHUNK_WORLD * 0.75,
      0
    )

    expect(built).toHaveLength(TITLE_BACKDROP_COUNT)
    expect(cm.chunks.size).toBe(TITLE_BACKDROP_COUNT)
    expect(cm.queue).toHaveLength(0)
    expect(cm.queued.size).toBe(0)
    for (const chunk of cm.chunks.values()) {
      expect(chunk.cy).toBe(0)
      expect(Math.abs(chunk.cx)).toBeLessThanOrEqual(TITLE_BACKDROP_RADIUS)
      expect(Math.abs(chunk.cz)).toBeLessThanOrEqual(TITLE_BACKDROP_RADIUS)
      expect(chunk.group.visible).toBe(true)
      expect(chunk.renderDetail).not.toBeNull()
    }

    const plan = vi.spyOn(cm, '_planStreamingRequests')
    cm.update(CHUNK_WORLD * 0.5, CHUNK_WORLD * 0.5, 0)

    // The first normal update is intentionally dirty: it plans the complete
    // load box, but consumes only the ordinary per-frame build budget.
    expect(plan).toHaveBeenCalledOnce()
    expect(built).toHaveLength(TITLE_BACKDROP_COUNT + MAX_BUILDS_PER_FRAME)
    expect(cm.queue).toHaveLength(
      LOAD_COUNT - TITLE_BACKDROP_COUNT - MAX_BUILDS_PER_FRAME
    )
    expect(cm.queued).toEqual(new Set(cm.queue.map(({ key }) => key)))

    while (cm.queue.length) {
      cm.update(CHUNK_WORLD * 0.5, CHUNK_WORLD * 0.5, 0)
    }
    expect(plan).toHaveBeenCalledOnce()
    expect(cm.chunks.size).toBe(LOAD_COUNT)
  })

  it('keeps canonical structure expansion intact during title prewarm', () => {
    const seed = 0x51ea7
    const config = tallConfig(15)
    const structure = findStructure(seed, config)
    const playerChunk = structure.participants[0]
    const px = (playerChunk.cx + 0.5) * CHUNK_WORLD
    const pz = (playerChunk.cz + 0.5) * CHUNK_WORLD
    const { cm } = makeManager(seed, config)

    cm.prewarmTitleBackdrop(px, pz, structure.baseCy)

    for (let cy = structure.baseCy; cy <= structure.topCy; cy++) {
      for (const participant of structure.participants) {
        const chunk = cm.chunks.get(chunkKey3(participant.cx, cy, participant.cz))
        expect(chunk?.structure).toBe(structure)
        expect(chunk?.group.visible).toBe(true)
      }
    }
    expect(cm.queue).toHaveLength(0)
  })

  it('keeps ordinary streaming at exactly the player floor plus cy±1', () => {
    const { cm } = makeManager()
    cm.prewarm(0, 0, 0)

    const residentFloors = new Set(
      [...cm.chunks.values()]
        .filter((chunk) => chunk.cx === 0 && chunk.cz === 0)
        .map((chunk) => chunk.cy)
    )
    expect(residentFloors).toEqual(new Set([-1, 0, 1]))
    expect(cm.chunks.has(chunkKey3(0, 2, 0))).toBe(false)
    expect(cm.chunks.has(chunkKey3(0, -2, 0))).toBe(false)
  })

  it('drops stale requests after a large XZ teleport and rebuilds queued membership', () => {
    const { cm } = makeManager()
    buildClock(cm)
    cm.update(0, 0, 0)

    const staleKey = cm.queue[0].key
    cm.queue.push({ ...cm.queue[0] })
    cm.queued.add('orphaned-membership')

    const pcx = LOAD_RADIUS * 3
    const pcz = -LOAD_RADIUS * 3
    cm.update(pcx * CHUNK_WORLD, pcz * CHUNK_WORLD, 0)

    expectQueueMatchesLoadBox(cm, pcx, 0, pcz)
    expect(cm.queued.has(staleKey)).toBe(false)
    expect(cm.queued.has('orphaned-membership')).toBe(false)
    expect(cm.queue).toHaveLength(LOAD_COUNT - MAX_BUILDS_PER_FRAME)
  })

  it('re-centres pending work after rapid floor changes without duplicates', () => {
    const { cm } = makeManager()
    buildClock(cm)
    cm.update(0, 0, 0)
    cm.update(0, 0, 5)
    cm.update(0, 0, -4)

    expectQueueMatchesLoadBox(cm, 0, -4, 0)
    expect(cm.queue).toHaveLength(LOAD_COUNT - MAX_BUILDS_PER_FRAME)

    cm.update(0, 0, -4)
    expectQueueMatchesLoadBox(cm, 0, -4, 0)
    expect(cm.queue).toHaveLength(LOAD_COUNT - MAX_BUILDS_PER_FRAME * 2)
  })

  it.each([[0.05, 1], [0.20, 0]])('drains an unchanged origin at %f ms per build', (cost, immediate) => {
    const { cm, built } = makeManager()
    buildClock(cm, cost)
    const plan = vi.spyOn(cm, '_planStreamingRequests')
    const unload = vi.spyOn(cm, '_unloadOutsideStreamingBounds')

    cm.update(CHUNK_WORLD * 0.1, CHUNK_WORLD * 0.1, 0)
    expect(plan).toHaveBeenCalledTimes(1)
    expect(unload).toHaveBeenCalledTimes(immediate)
    expect(built).toHaveLength(MAX_BUILDS_PER_FRAME)
    expect(cm.queue).toHaveLength(LOAD_COUNT - MAX_BUILDS_PER_FRAME)

    // Position changed, but the load-box origin did not. Construction must
    // continue without replanning. Any deferred unload now runs once.
    cm.update(CHUNK_WORLD * 0.9, CHUNK_WORLD * 0.75, 0)
    expect(plan).toHaveBeenCalledTimes(1)
    expect(unload).toHaveBeenCalledTimes(1)
    expect(built).toHaveLength(MAX_BUILDS_PER_FRAME * 2)
    expect(cm.queue).toHaveLength(LOAD_COUNT - MAX_BUILDS_PER_FRAME * 2)
    expect(cm.queued).toEqual(new Set(cm.queue.map((request) => request.key)))
  })

  it('replans on chunk, floor, seed and config transitions', () => {
    const { cm } = makeManager()
    buildClock(cm)
    const plan = vi.spyOn(cm, '_planStreamingRequests')
    const unload = vi.spyOn(cm, '_unloadOutsideStreamingBounds')

    cm.update(0, 0, 0)
    cm.update(CHUNK_WORLD, 0, 0)
    cm.update(CHUNK_WORLD, 0, 1)
    cm.setSeed(cm.seed + 1)
    cm.update(CHUNK_WORLD, 0, 1)
    cm.config = structuredClone(cm.config)
    cm.update(CHUNK_WORLD, 0, 1)

    expect(plan).toHaveBeenCalledTimes(5)
    expect(unload).toHaveBeenCalledTimes(5)
    expectQueueMatchesLoadBox(cm, 1, 1, 0)
  })

  it('recomputes priority and produces deterministic tie ordering', () => {
    const seed = 91
    const targetCx = 2
    const first = makeManager(seed)
    first.cm.update(targetCx * CHUNK_WORLD, 0, 0)
    const expected = scheduledKeys(first.cm, first.built)

    const second = makeManager(seed)
    second.cm.update(0, 0, 0)
    const builtBeforeMove = second.built.length
    second.cm.chunks.clear()
    second.cm.queue.reverse()
    for (const request of second.cm.queue) {
      request.d = -100
      request.floorPriority = 99
      request.xzTie = 99
    }
    second.cm.update(targetCx * CHUNK_WORLD, 0, 0)

    expect(scheduledKeys(second.cm, second.built, builtBeforeMove)).toEqual(expected)
  })

  it('builds the current floor, then connected adjacent-floor chunks ahead of penalized work', () => {
    const config = ordinaryConfig()
    let seed = 0
    let up
    let down
    do {
      up = slabContract(seed, 0, 0, 0, config).hasStair
      down = slabContract(seed, 0, 0, -1, config).hasStair
      seed++
    } while (up === down && seed < 10_000)
    seed--
    expect(up).not.toBe(down)

    const { cm, built } = makeManager(seed, config)
    cm.update(0, 0, 0)
    const order = scheduledKeys(cm, built)
    const connectedCy = up ? 1 : -1
    const unconnectedCy = -connectedCy

    expect(order[0]).toBe(chunkKey3(0, 0, 0))
    expect(order.indexOf(chunkKey3(0, connectedCy, 0))).toBeLessThan(
      order.indexOf(chunkKey3(1, 0, 0))
    )
    expect(order.indexOf(chunkKey3(0, unconnectedCy, 0))).toBeGreaterThan(
      order.indexOf(chunkKey3(1, 0, 0))
    )
  })

  it('prioritizes the connected upper slice of a dynamically discovered structure', () => {
    const seed = 1337
    const config = tallConfig()
    const structure = findStructure(seed, config)
    const { cx, cz } = structure.anchor
    const { cm, built } = makeManager(seed, config)
    cm.update((cx + 0.5) * CHUNK_WORLD, (cz + 0.5) * CHUNK_WORLD, structure.baseCy)
    const order = scheduledKeys(cm, built)
    expect(order[0]).toBe(chunkKey3(cx, structure.baseCy, cz))
    expect(order.indexOf(chunkKey3(cx, structure.baseCy + 1, cz))).toBeLessThan(
      order.indexOf(chunkKey3(cx + 1, structure.baseCy, cz))
    )
    expect(order.indexOf(chunkKey3(cx, structure.baseCy - 1, cz))).toBeGreaterThan(
      order.indexOf(chunkKey3(cx + 1, structure.baseCy, cz))
    )
  })

  it('requires canonical ownership before a descriptor widens residency', () => {
    const seed = 0x51ea6
    const config = tallConfig(15)
    const structure = findStructure(seed, config)
    const playerChunk = structure.participants[0]
    const { cm } = makeManager(seed, config)
    cm._streamPcx = playerChunk.cx
    cm._streamPcy = structure.baseCy
    cm._streamPcz = playerChunk.cz

    const malformed = [
      {
        ...structure,
        id: nextCanonicalId(structure.id),
      },
      {
        ...structure,
        participantChunks: [...structure.participants].reverse(),
      },
      {
        ...structure,
        topCy: structure.topCy + 1,
      },
    ]
    for (const descriptor of malformed) {
      expect(cm._enqueueStructureRequests(descriptor)).toBe(0)
      expect(cm.queue).toEqual([])
      expect(cm.queued).toEqual(new Set())
    }

    expect(cm._enqueueStructureRequests(structure)).toBe(30)
    const widened = cm.queue.find(
      (request) => Math.abs(request.cy - structure.baseCy) > LOAD_RADIUS_Y
    )
    expect(widened).toBeTruthy()

    const forged = {
      ...structure,
      id: nextCanonicalId(structure.id),
    }
    cm._visCy = structure.baseCy
    expect(cm._chunkVisible({
      cx: playerChunk.cx,
      cy: structure.baseCy + LOAD_RADIUS_Y + 1,
      cz: playerChunk.cz,
      structure: forged,
      data: { structure: forged },
    })).toBe(false)

    widened.structure = forged
    cm.queue = [widened]
    cm.queued = new Set([widened.key])
    cm._reconcileQueue(playerChunk.cx, structure.baseCy, playerChunk.cz)
    expect(cm.queue).toEqual([])
    expect(cm.queued).toEqual(new Set())
  })

  it('builds office apertures only after canonical slice ownership validates', () => {
    const seed = 0x51ea6
    const config = tallConfig(15)
    const structure = findStructure(seed, config)
    const participant = structure.participants[0]
    const { up } = chunkMultilevelRooms(
      seed,
      participant.cx,
      participant.cz,
      structure.baseCy,
      config
    )
    expect(up.hasRoom).toBe(true)

    const apertures = registerStructureAperture(
      seed,
      config,
      structure,
      up,
      participant,
      structure.baseCy
    )
    expect(apertures).toHaveLength(1)
    const aperture = apertures[0]
    expect(aperture).toMatchObject({
      kind: 'multilevel',
      id: up.id,
      lowerCy: up.lowerCy,
      baseCy: up.baseCy,
      topCy: up.topCy,
      structureKind: up.kind,
    })
    expect(aperture.minX).toBe(
      participant.cx * CHUNK_WORLD + up.bounds.x0 * CELL
    )
    expect(aperture.maxX).toBe(
      participant.cx * CHUNK_WORLD + (up.bounds.x1 + 1) * CELL
    )
    expect(aperture.minZ).toBe(
      participant.cz * CHUNK_WORLD + up.bounds.z0 * CELL
    )
    expect(aperture.maxZ).toBe(
      participant.cz * CHUNK_WORLD + (up.bounds.z1 + 1) * CELL
    )

    const forgedId = nextCanonicalId(structure.id)
    expect(registerStructureAperture(
      seed,
      config,
      { ...structure, id: forgedId },
      { ...up, id: forgedId },
      participant,
      structure.baseCy
    )).toEqual([])
  })

  it('loads, retains, renders and unloads exactly 30 chunks across a 15-storey structure', () => {
    const seed = 0x51ea7
    const config = tallConfig(15)
    const structure = findStructure(seed, config)
    const playerChunk = structure.participants[0]
    const px = (playerChunk.cx + 0.5) * CHUNK_WORLD
    const pz = (playerChunk.cz + 0.5) * CHUNK_WORLD
    const { cm } = makeManager(seed, config)

    cm.prewarm(px, pz, structure.baseCy)
    cm.updateVisibility(structure.baseCy)

    const structureKeys = []
    for (let cy = structure.baseCy; cy <= structure.topCy; cy++) {
      for (const participant of structure.participants) {
        const key = chunkKey3(participant.cx, cy, participant.cz)
        structureKeys.push(key)
        const chunk = cm.chunks.get(key)
        expect(chunk?.structure).toBe(structure)
        expect(chunk?.group.visible).toBe(true)
      }
    }
    expect(structureKeys).toHaveLength(30)

    // Child LOD is independent from the structure visibility contract. Even a
    // shell-classified viewpoint must leave every continuous atrium slice's
    // group rendered; only Chunk's decorative children are reduced.
    cm._syncRenderDetail(
      playerChunk.cx + UNLOAD_RADIUS + 2,
      playerChunk.cz
    )
    for (const key of structureKeys) {
      const chunk = cm.chunks.get(key)
      expect(chunk.group.visible).toBe(true)
      expect(chunk.renderDetail).toBe(RENDER_DETAIL_SHELL)
    }
    cm._syncRenderDetail(playerChunk.cx, playerChunk.cz)

    // A subsequent steady-state update must not apply ordinary Y hysteresis
    // to slices of the same continuous structure.
    cm.update(px, pz, structure.baseCy)
    for (const key of structureKeys) expect(cm.chunks.has(key)).toBe(true)

    // A normal column never inherits the tall structure's vertical lifetime.
    const ordinary = [...cm.chunks.values()].find((chunk) =>
      chunk.cy === structure.baseCy &&
      !chunk.structure &&
      Math.abs(chunk.cx - playerChunk.cx) <= LOAD_RADIUS &&
      Math.abs(chunk.cz - playerChunk.cz) <= LOAD_RADIUS
    )
    expect(ordinary).toBeTruthy()
    expect(cm.chunks.has(chunkKey3(
      ordinary.cx,
      structure.baseCy + 3,
      ordinary.cz
    ))).toBe(false)

    const farPcx = Math.max(
      ...structure.participants.map((participant) => participant.cx)
    ) + UNLOAD_RADIUS + 1
    cm.update((farPcx + 0.5) * CHUNK_WORLD, pz, structure.baseCy)
    for (const key of structureKeys) expect(cm.chunks.has(key)).toBe(false)
  })

  it('unloads and hides unrelated far floors while leaving a visible structure intact', () => {
    const seed = 0x51ea8
    const config = tallConfig(15)
    const structure = findStructure(seed, config)
    const playerChunk = structure.participants[0]
    const px = (playerChunk.cx + 0.5) * CHUNK_WORLD
    const pz = (playerChunk.cz + 0.5) * CHUNK_WORLD
    const { cm } = makeManager(seed, config)
    cm.prewarm(px, pz, structure.baseCy)

    const unrelatedKey = chunkKey3(playerChunk.cx, structure.baseCy + 5, playerChunk.cz + 2)
    const unrelated = {
      cx: playerChunk.cx,
      cy: structure.baseCy + 5,
      cz: playerChunk.cz + 2,
      structure: null,
      data: { structure: null },
      apertures: [],
      lamps: [],
      group: { visible: true },
      dispose() {},
    }
    cm.chunks.set(unrelatedKey, unrelated)
    cm.updateVisibility(structure.baseCy)
    expect(unrelated.group.visible).toBe(false)

    cm.update(px, pz, structure.baseCy)
    expect(cm.chunks.has(unrelatedKey)).toBe(false)
    expect(cm.chunks.has(chunkKey3(
      structure.participants[1].cx,
      structure.topCy,
      structure.participants[1].cz
    ))).toBe(true)
  })
})

describe('ChunkManager district planning ahead of builds', () => {
  const SEED = 0x5eed02
  const request = (cx, cy, cz) => ({ cx, cy, cz, key: chunkKey3(cx, cy, cz) })
  // Spawn-district chunks, and one of the next district east (3x3 chunks).
  const A1 = chunkKey3(0, 0, 0)
  const A2 = chunkKey3(1, 0, 0)
  const B1 = chunkKey3(6, 0, 0)

  afterEach(() => vi.restoreAllMocks())

  // Real generation behind the real queue, without meshes: every build reads
  // real district plans and reports how many plan candidates it had to run
  // itself. A manual clock makes each frame's contents exact: a candidate
  // costs 2 ms, a build 1 ms, against the 4 ms budget.
  function makePlanningManager({ handQueue = true } = {}) {
    const cm = new ChunkManager(new THREE.Scene(), SEED, null, null)
    cm.config = ordinaryConfig()
    if (handQueue) cm._planStreamingRequests = () => {}
    cm._unloadOutsideStreamingBounds = () => {}
    const clock = { t: 100 }
    vi.spyOn(performance, 'now').mockImplementation(() => clock.t)
    const builds = []
    let work = []
    cm._buildNext = function () {
      const { cx, cy, cz, key } = this.queue.shift()
      this.queued.delete(key)
      const before = officePlanCandidatesBuilt()
      const data = generateChunk(this.seed, cx, cy, cz, this.config)
      builds.push({ cx, cy, cz, key, data, candidates: officePlanCandidatesBuilt() - before })
      this.chunks.set(key, {
        cx, cy, cz, data,
        apertures: [], lamps: [], group: { visible: true }, dispose() {},
      })
      work.push(`build ${key}`)
      clock.t += 1
    }
    const stepPlan = cm._stepPlan
    cm._stepPlan = function (head) {
      const before = officePlanCandidatesBuilt()
      stepPlan.call(this, head)
      expect(officePlanCandidatesBuilt() - before).toBe(1)
      work.push(`plan ${head.key}`)
      clock.t += 2
    }
    // One frame; returns the generation work it did, in order.
    const frame = () => {
      work = []
      cm.update(0, 0, 0)
      return work
    }
    return { cm, clock, builds, frame }
  }

  it('holds a chunk of an unplanned district back until its plan is whole, then keeps draining', () => {
    const { cm, builds, frame } = makePlanningManager()
    const candidates = cm.config.office.planCandidates
    expect(candidates).toBeGreaterThan(1)
    cm.queue.push(request(0, 0, 0), request(1, 0, 0), request(6, 0, 0))

    // One candidate per frame and nothing else; the head is not built on a
    // partial plan, and nothing jumps the queue.
    for (let i = 0; i < candidates; i++) {
      expect(frame()).toEqual([`plan ${A1}`])
      expect(builds).toEqual([])
      expect(cm.queue.map(({ key }) => key)).toEqual([A1, A2, B1])
    }
    // The plan is whole: both chunks of the district build in one frame. The
    // next district's first candidate does not stack behind them.
    expect(frame()).toEqual([`build ${A1}`, `build ${A2}`])
    for (let i = 0; i < candidates; i++) expect(frame()).toEqual([`plan ${B1}`])
    expect(frame()).toEqual([`build ${B1}`])
    expect(cm.queue).toHaveLength(0)
    expect(cm.queued.size).toBe(0)
    expect(frame()).toEqual([])

    // No build planned anything itself, and each chunk is the one a cold,
    // synchronous generation produces.
    expect(builds.map((build) => build.candidates)).toEqual([0, 0, 0])
    const cold = structuredClone(cm.config)
    for (const { cx, cy, cz, data } of builds) {
      expect(digestChunk(data)).toBe(digestChunk(generateChunk(SEED, cx, cy, cz, cold)))
    }
  })

  it('does not start a candidate on a frame an unload already used', () => {
    const { cm, clock, frame } = makePlanningManager()
    expect(frame()).toEqual([]) // settles the streaming origin
    cm.queue.push(request(0, 0, 0))
    cm._unloadDeferred = true
    cm._unloadOutsideStreamingBounds = () => {
      clock.t += 3
    }

    expect(frame()).toEqual([])
    expect(cm._unloadDeferred).toBe(false)
    expect(frame()).toEqual([`plan ${A1}`])
  })

  it('keeps prewarm synchronous: it finishes what the frames started and plans the rest', () => {
    const { cm, builds, frame } = makePlanningManager()
    const candidates = cm.config.office.planCandidates
    cm.queue.push(request(0, 0, 0), request(6, 0, 0))
    expect(frame()).toEqual([`plan ${A1}`])

    const before = officePlanCandidatesBuilt()
    cm.prewarm(0, 0, 0)

    expect(cm.queue).toHaveLength(0)
    expect(builds.map(({ key }) => key)).toEqual([A1, B1])
    // District A is finished from its started plan, never restarted; B, which
    // no frame reached, is planned whole inside its build as at level load.
    expect(builds[0].candidates).toBeLessThan(candidates)
    expect(builds[1].candidates).toBe(candidates)
    expect(officePlanCandidatesBuilt() - before).toBe(2 * candidates - 1)
    const cold = structuredClone(cm.config)
    for (const { cx, cy, cz, data } of builds) {
      expect(digestChunk(data)).toBe(digestChunk(generateChunk(SEED, cx, cy, cz, cold)))
    }
  })

  it('streams a whole load box without one build planning, into the world prewarm loads', () => {
    const streamed = makePlanningManager({ handQueue: false })
    let frames = 0
    let planFrames = 0
    do {
      const work = streamed.frame()
      const plans = work.filter((entry) => entry.startsWith('plan ')).length
      // A frame that plans runs one candidate and builds nothing.
      if (plans) expect(work).toHaveLength(1)
      planFrames += plans
      if (++frames > 5000) throw new Error('the queue never drained')
    } while (streamed.cm.queue.length)

    expect(streamed.builds).toHaveLength(LOAD_COUNT)
    expect(planFrames).toBeGreaterThan(0)
    expect(streamed.builds.filter((build) => build.candidates > 0)).toEqual([])

    const loaded = makePlanningManager({ handQueue: false })
    loaded.cm.prewarm(0, 0, 0)
    expect(loaded.builds).toHaveLength(LOAD_COUNT)
    expect(loaded.builds.some((build) => build.candidates > 0)).toBe(true)
    const digests = (builds) => new Map(builds.map(({ key, data }) => [key, digestChunk(data)]))
    expect(digests(streamed.builds)).toEqual(digests(loaded.builds))
  })
})

describe('bounded Tower streaming evidence (task 4.3 RED)', () => {
  it('[R15-S01..S03][R16-S01][R17-S01..S02] loads, retains, and unloads only the finite two-participant by three-floor Tower volume', () => {
    expect(DEFAULT_WORLD_CONFIG.mapFamily.selected).toBe(MAP_FAMILY_OFFICE)
    expect(DEFAULT_WORLD_CONFIG.mapFamily.profiles[MAP_FAMILY_SEWER].enabled).toBe(true)
    expect(DEFAULT_WORLD_CONFIG.mapFamily.profiles[MAP_FAMILY_TOWER].enabled).toBe(true)

    const { seed, config, structure } = plannedTowerFixture()
    expect(structure.participants).toHaveLength(2)
    expect(structure.levelCount).toBe(3)
    expect(structure.topCy - structure.baseCy).toBe(2)
    expect(structure.globalBounds).toMatchObject({
      x0: expect.any(Number),
      z0: expect.any(Number),
      x1: expect.any(Number),
      z1: expect.any(Number),
    })
    expect(config.mapFamily.profiles[MAP_FAMILY_TOWER].enabled).toBe(true)
    expect(DEFAULT_WORLD_CONFIG.mapFamily.profiles[MAP_FAMILY_TOWER].enabled).toBe(true)

    const playerChunk = structure.participants[0]
    const px = (playerChunk.cx + 0.5) * CHUNK_WORLD
    const pz = (playerChunk.cz + 0.5) * CHUNK_WORLD
    const { cm } = makeTowerManager(seed, config)
    cm._streamPcx = playerChunk.cx
    cm._streamPcy = structure.baseCy
    cm._streamPcz = playerChunk.cz

    expect(cm._enqueueStructureRequests(structure)).toBe(6)
    while (cm.queue.length) cm._buildNext()

    const structureKeys = []
    for (let cy = structure.baseCy; cy <= structure.topCy; cy++) {
      for (const participant of structure.participants) {
        const key = chunkKey3(participant.cx, cy, participant.cz)
        structureKeys.push(key)
        expect(cm.chunks.get(key)?.structure).toEqual(structure)
      }
    }
    expect(structureKeys).toHaveLength(6)

    cm.updateVisibility(structure.baseCy)
    for (const key of structureKeys) {
      expect(cm.chunks.get(key)?.group.visible).toBe(true)
    }

    // Retention is finite functional availability only. It does not establish
    // a memory, frame-time, rendering-throughput, or unrestricted-A* claim.
    cm.update(px, pz, structure.baseCy)
    for (const key of structureKeys) expect(cm.chunks.has(key)).toBe(true)

    const farPcx = Math.max(...structure.participants.map(({ cx }) => cx)) +
      UNLOAD_RADIUS + 1
    cm.update((farPcx + 0.5) * CHUNK_WORLD, pz, structure.baseCy)
    for (const key of structureKeys) expect(cm.chunks.has(key)).toBe(false)
  })

  it('[R16-S03][R27-S04] refuses cross-canonical Tower residency and visibility', () => {
    const { seed, config, structure } = plannedTowerFixture()
    const participant = structure.participants[0]
    const { cm } = makeTowerManager(seed, config)
    cm._streamPcx = participant.cx
    cm._streamPcy = structure.baseCy
    cm._streamPcz = participant.cz
    cm._visCy = structure.baseCy

    const otherId = nextCanonicalId(structure.id)
    const crossCanonical = { ...structure, id: otherId }
    expect(cm._enqueueStructureRequests(crossCanonical)).toBe(0)
    expect(cm.queue).toEqual([])
    expect(cm._chunkVisible({
      cx: participant.cx,
      cy: structure.topCy,
      cz: participant.cz,
      structure: crossCanonical,
      data: { structure: crossCanonical },
    })).toBe(false)

    // Reused office vocabulary is not Tower registration. Residency and
    // visibility must resolve through the explicit matching adapter.
    const inferredKind = { ...structure, kind: 'bridged' }
    expect(cm._enqueueStructureRequests(inferredKind)).toBe(0)
    expect(cm.queue).toEqual([])
    expect(cm._chunkVisible({
      cx: participant.cx,
      cy: structure.topCy,
      cz: participant.cz,
      structure: inferredKind,
      data: { structure: inferredKind },
    })).toBe(false)
  })
})

describe('bounded Lattice streaming evidence (task 5.3 RED)', () => {
  it('[R15-S01..S03][R16-S01][R17-S01..S02][R29-S01] covers exactly sixteen participants and all five floors from the middle floor with LOAD_RADIUS_Y=1', () => {
    expect(LOAD_RADIUS_Y).toBe(1)
    expect(DEFAULT_WORLD_CONFIG.mapFamily.selected).toBe(MAP_FAMILY_OFFICE)
    expect(DEFAULT_WORLD_CONFIG.mapFamily.profiles[MAP_FAMILY_SEWER].enabled).toBe(true)
    expect(DEFAULT_WORLD_CONFIG.mapFamily.profiles[MAP_FAMILY_TOWER].enabled).toBe(true)
    expect(DEFAULT_WORLD_CONFIG.mapFamily.profiles[MAP_FAMILY_LATTICE].enabled).toBe(true)

    const { seed, config, structure } = plannedLatticeFixture()
    expect(config.mapFamily.profiles[MAP_FAMILY_LATTICE].enabled).toBe(true)
    expect(config.version).toBe(DEFAULT_WORLD_CONFIG.version)
    expect(structure).toMatchObject({
      family: MAP_FAMILY_LATTICE,
      kind: 'latticeDistrict',
      levelCount: 5,
      district: { size: 4 },
    })
    expect(structure.participants).toHaveLength(16)
    expect(structure.topCy - structure.baseCy).toBe(4)
    expect(structure).not.toHaveProperty('latticeSpan')

    const middleCy = structure.baseCy + 2
    const playerChunk = structure.anchor
    const px = (playerChunk.cx + 0.5) * CHUNK_WORLD
    const pz = (playerChunk.cz + 0.5) * CHUNK_WORLD
    const { cm } = makeLatticeManager(seed, config)
    cm._streamPcx = playerChunk.cx
    cm._streamPcy = middleCy
    cm._streamPcz = playerChunk.cz

    expect(cm._enqueueStructureRequests(structure)).toBe(80)
    while (cm.queue.length) cm._buildNext()

    const structureKeys = []
    const coveredFloors = new Set()
    for (let cy = structure.baseCy; cy <= structure.topCy; cy++) {
      for (const participant of structure.participants) {
        const key = chunkKey3(participant.cx, cy, participant.cz)
        structureKeys.push(key)
        coveredFloors.add(cy)
        expect(cm.chunks.get(key)?.structure).toEqual(structure)
      }
    }
    expect(structureKeys).toHaveLength(80)
    expect(coveredFloors).toEqual(new Set([
      structure.baseCy,
      structure.baseCy + 1,
      middleCy,
      structure.baseCy + 3,
      structure.topCy,
    ]))

    cm.updateVisibility(middleCy)
    for (const key of structureKeys) {
      expect(cm.chunks.get(key)?.group.visible).toBe(true)
    }

    cm.update(px, pz, middleCy)
    for (const key of structureKeys) expect(cm.chunks.has(key)).toBe(true)

    const farPcx = Math.max(...structure.participants.map(({ cx }) => cx)) +
      UNLOAD_RADIUS + 1
    cm.update((farPcx + 0.5) * CHUNK_WORLD, pz, middleCy)
    for (const key of structureKeys) expect(cm.chunks.has(key)).toBe(false)
  })

  it('[R09-S02..S06][R16-S03][R31-S03] refuses missing-polygon, conflicting-owner, missing-floor, and inferred-kind Lattice authority', () => {
    const { seed, config, structure } = plannedLatticeFixture()
    const participant = structure.anchor
    const middleCy = structure.baseCy + 2
    const { cm } = makeLatticeManager(seed, config)
    cm._streamPcx = participant.cx
    cm._streamPcy = middleCy
    cm._streamPcz = participant.cz
    cm._visCy = middleCy

    const malformed = [
      {
        ...structure,
        participants: structure.participants.slice(0, -1),
      },
      {
        ...structure,
        id: nextCanonicalId(structure.id),
      },
      {
        ...structure,
        topCy: structure.topCy - 1,
        levelCount: 4,
      },
      {
        ...structure,
        kind: 'bridged',
      },
    ]

    for (const descriptor of malformed) {
      expect(cm._enqueueStructureRequests(descriptor)).toBe(0)
      expect(cm.queue).toEqual([])
      expect(cm.queued).toEqual(new Set())
      expect(cm._chunkVisible({
        cx: participant.cx,
        cy: structure.topCy,
        cz: participant.cz,
        structure: descriptor,
        data: { structure: descriptor },
      })).toBe(false)
    }
  })
})
