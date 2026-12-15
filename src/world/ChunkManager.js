import * as THREE from 'three'
import {
  CHUNK,
  CHUNK_WORLD,
  CELL,
  HUB_CELL,
  COL_HALF,
  MONUMENTAL_COL_HALF,
  MAX_COL_HALF,
  LOAD_RADIUS,
  UNLOAD_RADIUS,
  LOAD_RADIUS_Y,
  UNLOAD_RADIUS_Y,
  APERTURE_VIS_CHUNKS,
  LIGHT_SPILL_R,
  MAX_BUILDS_PER_FRAME,
  STREAM_BUILD_BUDGET_MS,
  LAMP_QUERY_R,
  LIGHT_RANGE,
  LAYER_H,
  STALKER_AMBIENT,
  PLAYER_R,
  chunkKey3,
  cIdx,
  layerY,
  worldToChunk,
  worldToCell,
} from './constants.js'
import { DEFAULT_WORLD_CONFIG } from './config.js'
import {
  DEFAULT_RENDER_DETAIL_PROFILE,
  normalizeRenderDetailProfile,
  bevelDetailForChunk,
  renderDetailForChunk,
} from './renderDetail.js'
import { slabContract } from './structures/slab.js'
import { chunkMultilevelRooms } from './structures/multilevel.js'
import { Chunk } from './Chunk.js'
import {
  COLUMN_FURNITURE,
  COLUMN_MONUMENTAL,
  MAP_FAMILY_HOTEL,
  MAP_FAMILY_LATTICE,
  MAP_FAMILY_OFFICE,
  MAP_FAMILY_TOWER,
  wallFeatureSeesThrough,
} from './mapTypes.js'
import { validatedRuntimeStructure } from './structures/contract.js'
import { resolveStepSurface } from './stepSurface.js'
import { cellRole } from './surfaceSet.js'
import { LightGrid } from './lightGrid/LightGrid.js'
import { SightCulling } from './lightGrid/SightCulling.js'
import { furnitureProxyBoxes } from './objects/furniture/proxies.js'
import { resolveMapFamily } from './mapFamily.js'
import { familyPlanner } from './families/planners.js'
import { familyGenerator } from './families/generators.js'
import { MAP_FAMILY_POOLROOMS } from './families/ids.js'
import { PoolTilePrefetch } from './tiles/poolTilePrefetch.js'
import { prebakeTile, wouldBakeChunk } from './tiles/familyChunk.js'
import { chunkPlanPending, stepChunkPlan } from './pipeline.js'

// Wall-aware light-list / GI work per streaming frame (world/lightGrid). A
// chunk's arrival queues its own cells plus the neighbour strips its fixtures
// and walls can affect; this slice amortises that bake behind the builds.
const LIGHT_GRID_BUDGET_MS = 2
// Share of that slice the bake keeps on a frame whose chunk builds already
// overran STREAM_BUILD_BUDGET_MS (ChunkManager.update).
const LIGHT_GRID_BUSY_SHARE = 0.25
// Weight of the newest chunk build in the running build-cost estimate that
// decides whether another build still fits the frame.
const BUILD_COST_SMOOTHING = 0.25
// Streaming work below this has not really used the frame: a build may
// follow it whatever the estimate says.
const STREAM_FREE_MS = 0.5
// The streaming budgets are sized for a 60 Hz frame. A faster display has
// less frame to give (6.9 ms at 144 Hz, where 4 ms of builds plus a 2 ms bake
// slice is the whole frame), so they shrink with the refresh interval, down
// to this share. The work done per SECOND does not drop: there are more
// frames to spread it over.
const STREAM_REFERENCE_HZ = 60
const STREAM_MIN_BUDGET_SCALE = 0.4

const UINT32_MAX = 0xffffffff
const HARD_VOID_PLANE_KEYS = Object.freeze(['deathYmm', 'family', 'id'])
const TITLE_BACKDROP_RADIUS = 2
const noop = () => {}

function exactHardVoidPlane(plane) {
  if (plane === null || typeof plane !== 'object' || Array.isArray(plane)) {
    return false
  }
  const keys = Object.keys(plane).sort()
  return keys.length === HARD_VOID_PLANE_KEYS.length &&
    keys.every((key, index) => key === HARD_VOID_PLANE_KEYS[index]) &&
    Number.isInteger(plane.id) &&
    plane.id >= 0 &&
    plane.id <= UINT32_MAX &&
    (plane.family === MAP_FAMILY_TOWER || plane.family === MAP_FAMILY_LATTICE) &&
    Number.isInteger(plane.deathYmm)
}

function structureSpansFloor(structure, cy) {
  return cy >= structure.baseCy && cy <= structure.topCy
}

function structureHasParticipant(participants, cx, cz) {
  return participants.some(
    (participant) => participant?.cx === cx && participant?.cz === cz
  )
}

function chunkStructure(chunk) {
  return chunk?.structure ?? chunk?.data?.structure ?? null
}

// Cross-floor lamp assignment does not widen residency or chunk visibility.
// Keep its established descriptor-local office filter unchanged in this slice;
// canonical adapter evidence gates the ownership-authorizing surfaces below.
function chunkHasLampContinuity(chunk, cy) {
  const structure = chunkStructure(chunk)
  const participants = structure?.participants ?? structure?.participantChunks
  return !!(
    structure &&
    structure.hasRoom !== false &&
    (Number.isInteger(structure.id) ||
      (typeof structure.id === 'string' && structure.id.length > 0)) &&
    Number.isInteger(structure.baseCy) &&
    Number.isInteger(structure.topCy) &&
    structure.topCy >= structure.baseCy &&
    cy >= structure.baseCy &&
    cy <= structure.topCy &&
    chunk.cy >= structure.baseCy &&
    chunk.cy <= structure.topCy &&
    Array.isArray(participants) &&
    participants.some(
      (participant) =>
        participant?.cx === chunk.cx && participant?.cz === chunk.cz
    )
  )
}

function tagStructureRequest(request, structure) {
  request.structureRequest = true
  request.structure = structure
  return request
}

function clearStructureRequest(request) {
  delete request.structureRequest
  delete request.structure
  return request
}

function apertureRegistryKey(cx, cy, cz, aperture) {
  const lowerCy = Number.isInteger(aperture.lowerCy) ? aperture.lowerCy : cy
  // Tall structures reuse one id on every slab and in both participant chunks;
  // both coordinates and the owning slab therefore belong to the identity.
  return `${aperture.kind}:${aperture.id}:${cx},${lowerCy},${cz}`
}

// Streaming priority is intentionally a tuple rather than relying on loop /
// stable-sort insertion order. Close chunks build first; at equal effective
// distance the player's floor wins, followed by an adjacent floor that is
// actually visible/reachable through this chunk column (stair or multilevel
// opening). Unconnected off-floor chunks retain the historical +2 penalty.
export function prioritizeRequest(request, seed, config, pcx, pcy, pcz) {
  const dx = Math.abs(request.cx - pcx)
  const dz = Math.abs(request.cz - pcz)
  const dy = Math.abs(request.cy - pcy)
  const xzDistance = Math.max(dx, dz)
  const lowerCy = Math.min(request.cy, pcy)
  // A liminal family's planner answers for its own stairs and volumes (§9.7);
  // the legacy 5 have no planner and keep the slab/multilevel contracts.
  const planner = familyPlanner(config?.mapFamily?.selected)
  const verticalOpening = dy === 1 && (planner
    ? planner.verticalOpeningAt(seed, request.cx, request.cz, lowerCy, resolveMapFamily(config), config)
    : (
      slabContract(seed, request.cx, request.cz, lowerCy, config).hasStair ||
      chunkMultilevelRooms(seed, request.cx, request.cz, lowerCy, config).up.hasRoom
    )
  )

  request.d = xzDistance + (dy !== 0 && !verticalOpening ? 2 : 0)
  request.floorPriority = dy === 0 ? 0 : verticalOpening ? 1 : 2
  request.xzTie = dx + dz
  return request
}

// The 8 neighbouring tiles of the idle prebake, in its fixed order.
const IDLE_PREBAKE_RING = Object.freeze([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]])

function compareRequests(a, b) {
  return (
    a.d - b.d ||
    a.floorPriority - b.floorPriority ||
    a.xzTie - b.xzTie ||
    a.cy - b.cy ||
    a.cz - b.cz ||
    a.cx - b.cx
  )
}

export class ChunkManager {
  constructor(scene, seed, materials, geom, models = null) {
    this.root = new THREE.Group()
    // Every chunk composes its world matrices once at mount and freezes them
    // (Chunk.mount, Chunk.refreshFurniture), and the root itself never moves.
    // renderer.render() still walks the whole scene graph to "update" them:
    // ~5.7k objects for a 300-chunk box, once per scene render (G-buffer,
    // flashlight map, glass), which measured ~0.4-1.1 ms of every frame doing
    // nothing. Stop that walk at the root; mounts compose through
    // updateWorldMatrix, which this does not touch.
    this.root.matrixAutoUpdate = false
    this.root.updateMatrixWorld = noop
    scene.add(this.root)
    this.seed = seed
    this.materials = materials
    this.geom = geom
    // Blender-built furniture model library (render/furnitureModels.js), shared
    // by reference: chunks consult it at mesh time and fall back to the
    // procedural box builders while it is still empty.
    this.furnitureModels = models
    this._furnitureStale = false // residents await a budgeted furniture re-mesh
    this.chunks = new Map() // chunkKey3 -> Chunk
    this.queue = [] // pending keys
    this.queued = new Set()
    this.exit = null // {cx, cy, cz, lx, lz}
    this.config = DEFAULT_WORLD_CONFIG
    // Forced-open clearings applied at generation. The spawn cell (chunk 0,0
    // layer 0 hub) is always cleared so the player never spawns boxed in.
    this.clearings = [{ cx: 0, cy: 0, cz: 0, lx: HUB_CELL, lz: HUB_CELL, r: 1 }]
    // Liminal tile-bake probe (§9.7): set lazily by update() from the config
    // and seed identity; null for the legacy 5.
    this._tileProbe = null
    this._poolPrefetch = null
    this._probeConfig = null
    this._probeSeed = null
    this._idlePrebakeAt = null
    // Vertical openings of loaded chunks (stairs and multilevel rooms). Keys
    // include feature identity so one column/slab can never overwrite another.
    // Bounds feed cross-floor light/sight; chunk coords feed visibility gating.
    this.apertures = new Map()
    // Last visibility inputs (re-applied to newly built chunks).
    this._visCy = 0
    this._visStair = null
    // Current streaming origin. _buildNext() uses this while prewarm drains
    // transitively-added tall-structure work.
    this._streamPcx = null
    this._streamPcy = null
    this._streamPcz = null
    // The load box is discrete: while the player stays in the same chunk and
    // floor, its desired requests and unload bounds cannot change. Keep the
    // last planned generation inputs separate from the live origin so update()
    // can keep draining builds without rediscovering the whole box every frame.
    this._streamPlanSeed = null
    this._streamPlanConfig = null
    this._streamPlanChunkCount = null
    // Frame pacing of the streaming work (update): a running estimate of one
    // chunk build's cost, and whether a frame that had already built left
    // the chunks beyond the unload bounds for the next one.
    this._buildCostMs = 0
    this._unloadDeferred = false
    this._budgetScale = 1 // setDisplayRate
    // Child-mesh LOD is horizontal and chunk-ring based. Cache the complete
    // classification tuple. Only Hotel's fine lettering tracks eye cells
    // within a ring, and only when crossing a cell boundary.
    this._renderDetailProfile = DEFAULT_RENDER_DETAIL_PROFILE
    this._detailPcx = null
    this._detailPcz = null
    this._detailFamily = null
    this._detailAppliedProfile = null
    this._digitX = this._digitZ = null
    // Headless wall-aware lighting model shared by the renderer (GPU light
    // lists, cell-graph GI) and gameplay (lightAt). Deterministic per seed.
    // Bumps whenever the resident mesh set changes (streaming, GLB swaps):
    // the flashlight shadow map may reuse its last render while it holds.
    this.meshRevision = 0
    this.lightGrid = new LightGrid()
    // Furniture proxy boxes feed the grid's occupancy texture (exact analytic
    // furniture shadows in the renderer; lightAt ignores them).
    this.lightGrid.proxyBoxes = furnitureProxyBoxes
    // Optional same-floor occlusion culling over the grid's wall edges
    // (enableSightCulling). Off by default so headless consumers keep the
    // plain floor-gating contract; the game Engine turns it on.
    this.sightCulling = null
    this._sightEye = { x: 0, z: 0 }
  }

  // Cull same-floor chunks no straight sight line from the eye can reach
  // (world/lightGrid/SightCulling.js). Toggling re-gates every resident.
  enableSightCulling(on = true) {
    if (on && !this.sightCulling) this.sightCulling = new SightCulling(this.lightGrid)
    if (!on) this.sightCulling = null
    this.sightCulling?.invalidate()
    if (this.sightCulling && Number.isFinite(this._lastPx)) {
      this.sightCulling.update(this._lastPx, this._lastPz, this._visCy)
    }
    this.updateVisibility(this._visCy, this._visStair)
  }

  // The eye the sight flood starts from; defaults to the streaming origin
  // passed to update(). Engine supplies the camera (title backdrop, debug).
  setSightEye(x, z) {
    this._sightEye.x = x
    this._sightEye.z = z
    this._sightEye.set = true
  }

  setSeed(seed) {
    this.seed = seed
  }

  setExit(cx, cy, cz, lx, lz) {
    this.exit = { cx, cy, cz, lx, lz }
  }

  // Spawn of the current world (Engine, families/hooks.js familySpawn): its
  // forced-open clearings replace the list. The legacy spawn carries today's
  // hub clearing (r = 1); a liminal spawn carries none (§8.1).
  setSpawn(spawn) {
    if (!spawn) return
    this.spawn = spawn
    this.clearings = (spawn.clearings ?? []).map((c) => ({ ...c }))
  }

  // Swap the furniture model library (Engine calls this when the Blender GLBs
  // finish loading). Resident chunks re-mesh their furniture batch from
  // update(), nearest first under the streaming build budget — re-meshing the
  // several hundred residents in the promise callback was one long stall.
  // Chunks built afterwards pick the library up through the constructor path.
  upgradeFurnitureModels(models = this.furnitureModels) {
    this.furnitureModels = models
    this._furnitureStale = true
  }

  // Re-mesh stale furniture batches, nearest chunk first, until the frame's
  // build budget is spent (always at least one, so the upgrade converges even
  // while streaming saturates the budget). Clears the flag once none remain.
  // Every call that swaps geometry bumps meshRevision: the swap spreads over
  // several frames, and a still flashlight would otherwise keep casting the
  // box stand-ins of every chunk swapped after the first frame.
  _refreshStaleFurniture(pcx, pcy, pcz, budgetStart, budgetMs = STREAM_BUILD_BUDGET_MS) {
    const want = this.furnitureModels?.geometries?.size ?? 0
    const stale = []
    for (const c of this.chunks.values()) if (c.furnitureModelCount !== want) stale.push(c)
    if (!stale.length) {
      this._furnitureStale = false
      return
    }
    const ring = (c) =>
      Math.max(Math.abs(c.cx - pcx), Math.abs(c.cz - pcz)) + Math.abs(c.cy - pcy)
    stale.sort((a, b) => ring(a) - ring(b))
    this.meshRevision++ // stale[0] is always refreshed below
    for (let i = 0; i < stale.length; i++) {
      if (i > 0 && performance.now() - budgetStart >= budgetMs) return
      stale[i].refreshFurniture(this.furnitureModels)
    }
    this._furnitureStale = false
  }

  setRenderDetailProfile(profile) {
    const next = normalizeRenderDetailProfile(profile)
    if (next === this._renderDetailProfile) return false
    this._renderDetailProfile = next

    const pcx = Number.isInteger(this._detailPcx)
      ? this._detailPcx
      : this._streamPcx
    const pcz = Number.isInteger(this._detailPcz)
      ? this._detailPcz
      : this._streamPcz
    if (Number.isInteger(pcx) && Number.isInteger(pcz)) {
      this._syncRenderDetail(pcx, pcz)
    }
    return true
  }

  // Only run under the loading card. Remove each retired entry before
  // yielding, so a cancellation/reset can synchronously drain the remainder
  // without disposing an instance twice or touching the next world.
  *retireResidents() {
    for (const [key, chunk] of this.chunks) {
      this.chunks.delete(key)
      chunk.dispose()
      yield
    }
  }

  reset() {
    this._poolPrefetch?.dispose()
    this._poolPrefetch = null
    this._probeConfig = null
    this._lastPx = this._lastPz = undefined
    // Distinguish even a same-seed restart from the previous residents.
    this.worldRevision = (this.worldRevision ?? 0) + 1
    for (const c of this.chunks.values()) c.dispose()
    this.chunks.clear()
    this.lightGrid.reset()
    this.sightCulling?.invalidate()
    this.apertures.clear()
    this.queue.length = 0
    this.queued.clear()
    // Visibility inputs must not survive a level reset: every reset() caller
    // respawns on floor 0, and prewarm gates each fresh chunk against these.
    // A stale _visCy from dying on another floor would hide chunks of the
    // spawn floor (void holes with invisible-but-solid walls) until the next
    // floor change.
    this._visCy = 0
    this._visStair = null
    this._streamPcx = null
    this._streamPcy = null
    this._streamPcz = null
    this._streamPlanSeed = null
    this._streamPlanConfig = null
    this._streamPlanChunkCount = null
    this._unloadDeferred = false
    this._detailPcx = null
    this._detailPcz = null
    this._detailFamily = null
    this._detailAppliedProfile = null
    this._digitX = this._digitZ = null
  }

  _applyRenderDetail(chunk) {
    if (!Number.isInteger(this._detailPcx) || !Number.isInteger(this._detailPcz)) {
      return false
    }
    const detail = renderDetailForChunk(
      this._detailPcx,
      this._detailPcz,
      chunk.cx,
      chunk.cz,
      this._renderDetailProfile
    )
    const bevel = chunk.setBevelDetail?.(
      bevelDetailForChunk(this._detailPcx, this._detailPcz, chunk.cx, chunk.cz)
    ) ?? false
    // Either swap changes caster geometry. Invalidate cached torch shadows.
    const digits = this._detailFamily === MAP_FAMILY_HOTEL && chunk.setRoomDigitDetail?.(this._digitX, this._digitZ)
    if (bevel || digits) this.meshRevision++
    return (chunk.setRenderDetail?.(detail) ?? false) || bevel || digits
  }

  _syncRenderDetail(pcx, pcz, px, pz) {
    const family = this.config?.mapFamily?.selected ?? MAP_FAMILY_OFFICE
    let cellChanged = false
    if (family === MAP_FAMILY_HOTEL && Number.isFinite(px) && Number.isFinite(pz)) {
      const x = worldToCell(px)
      const z = worldToCell(pz)
      cellChanged = x !== this._digitX || z !== this._digitZ
      this._digitX = x
      this._digitZ = z
    }
    if (
      pcx === this._detailPcx &&
      pcz === this._detailPcz &&
      family === this._detailFamily &&
      this._renderDetailProfile === this._detailAppliedProfile
    ) {
      if (!cellChanged) return false
      const revision = this.meshRevision
      for (const chunk of this.chunks.values()) {
        if (chunk.setRoomDigitDetail?.(this._digitX, this._digitZ)) this.meshRevision++
      }
      return revision !== this.meshRevision
    }

    this._detailPcx = pcx
    this._detailPcz = pcz
    this._detailFamily = family
    this._detailAppliedProfile = this._renderDetailProfile
    for (const chunk of this.chunks.values()) this._applyRenderDetail(chunk)
    return true
  }

  _normalRequestRelevant(request, pcx, pcy, pcz) {
    return (
      Math.abs(request.cx - pcx) <= LOAD_RADIUS &&
      Math.abs(request.cz - pcz) <= LOAD_RADIUS &&
      Math.abs(request.cy - pcy) <= LOAD_RADIUS_Y
    )
  }

  _validatedStructure(structure, levelCy) {
    return validatedRuntimeStructure(
      this.seed,
      this.config,
      structure,
      levelCy
    )
  }

  _chunkSharesStructure(chunk, levelCy) {
    const structure = chunkStructure(chunk)
    const validated = this._validatedStructure(structure, levelCy)
    return !!(
      validated &&
      structureSpansFloor(structure, levelCy) &&
      chunk.cy >= structure.baseCy &&
      chunk.cy <= structure.topCy &&
      structureHasParticipant(validated.participants, chunk.cx, chunk.cz)
    )
  }

  // A structure tag widens only the vertical load radius, plus the one-chunk
  // XZ hysteresis needed when the second participant lies just outside the
  // normal load box. It is never trusted without matching the immutable
  // descriptor's range and participant list.
  _structureRequestRelevant(request, pcx, pcy, pcz) {
    const structure = request.structure
    const validated = this._validatedStructure(structure, pcy)
    return !!(
      request.structureRequest === true &&
      validated &&
      structureSpansFloor(structure, pcy) &&
      request.cy >= structure.baseCy &&
      request.cy <= structure.topCy &&
      structureHasParticipant(validated.participants, request.cx, request.cz) &&
      Math.abs(request.cx - pcx) <= UNLOAD_RADIUS &&
      Math.abs(request.cz - pcz) <= UNLOAD_RADIUS
    )
  }

  _reconcileQueue(pcx, pcy, pcz) {
    const retained = new Map()
    for (const request of this.queue) {
      if (
        !request ||
        !Number.isInteger(request.cx) ||
        !Number.isInteger(request.cy) ||
        !Number.isInteger(request.cz)
      ) continue
      request.key = chunkKey3(request.cx, request.cy, request.cz)
      if (this.chunks.has(request.key)) continue
      const normal = this._normalRequestRelevant(request, pcx, pcy, pcz)
      const structure = this._structureRequestRelevant(request, pcx, pcy, pcz)
      if (request.structureRequest && !structure) clearStructureRequest(request)
      if (!normal && !structure) continue

      const prior = retained.get(request.key)
      if (prior) {
        // Defensively merge a relevant structure tag before collapsing a
        // duplicate. This preserves the stronger lifetime regardless of the
        // stale queue's insertion order.
        if (structure) tagStructureRequest(prior, request.structure)
        continue
      }
      retained.set(
        request.key,
        prioritizeRequest(request, this.seed, this.config, pcx, pcy, pcz)
      )
    }
    this.queue = [...retained.values()]
    this.queued = new Set(retained.keys())
  }

  _enqueueStructureRequests(structure) {
    const pcx = this._streamPcx
    const pcy = this._streamPcy
    const pcz = this._streamPcz
    if (
      !Number.isInteger(pcx) ||
      !Number.isInteger(pcy) ||
      !Number.isInteger(pcz)
    ) return 0

    const validated = this._validatedStructure(structure, pcy)
    if (!validated || !structureSpansFloor(structure, pcy)) return 0
    // expectedParticipants already supplies the canonical frozen (cz,cx)
    // order. Do not create a second runtime ordering policy here.
    const participants = validated.participants
    let added = 0
    for (let cy = structure.baseCy; cy <= structure.topCy; cy++) {
      for (const participant of participants) {
        const { cx, cz } = participant
        const key = chunkKey3(cx, cy, cz)
        if (this.chunks.has(key)) continue

        const existing = this.queue.find((request) => request.key === key)
        if (existing) {
          tagStructureRequest(existing, structure)
          prioritizeRequest(existing, this.seed, this.config, pcx, pcy, pcz)
          this.queued.add(key)
          continue
        }

        const request = tagStructureRequest({ cx, cy, cz, key }, structure)
        if (!this._structureRequestRelevant(request, pcx, pcy, pcz)) continue
        this.queue.push(prioritizeRequest(
          request,
          this.seed,
          this.config,
          pcx,
          pcy,
          pcz
        ))
        this.queued.add(key)
        added++
      }
    }
    this.queue.sort(compareRequests)
    return added
  }

  _discoverStructureRequests(pcy) {
    const seen = new Set()
    for (const chunk of this.chunks.values()) {
      const structure = chunkStructure(chunk)
      const validated = this._validatedStructure(structure, pcy)
      if (!validated || !structureSpansFloor(structure, pcy)) continue
      const participantKey = validated.participants
        .map(({ cx, cz }) => `${cx},${cz}`)
        .join(';')
      const key = `${structure.id}:${structure.baseCy}:${structure.topCy}:${participantKey}`
      if (seen.has(key)) continue
      seen.add(key)
      this._enqueueStructureRequests(structure)
    }
  }

  _planStreamingRequests(pcx, pcy, pcz) {
    // A request may wait across many frames. Reconcile the queue with the
    // CURRENT load box before adding work: teleports and floor handoffs must
    // not spend the build budget on the old location. Rebuilding `queued`
    // from the retained array also repairs stale membership and defensively
    // collapses duplicate requests.
    this._reconcileQueue(pcx, pcy, pcz)

    // Resident structure chunks rediscover their complete vertical volume
    // when the origin changes. This re-tags ordinary overlaps and makes floor
    // changes inside a retained structure self-healing without globally
    // widening Y. Builds also discover structures in _buildNext(), so pending
    // work remains self-expanding while an unchanged origin drains the queue.
    this._discoverStructureRequests(pcy)

    this._enqueueMissingChunks(pcx, pcy, pcz, LOAD_RADIUS, LOAD_RADIUS_Y)
    this.queue.sort(compareRequests)
  }

  _enqueueMissingChunks(pcx, pcy, pcz, xzRadius, yRadius) {
    // Queue missing chunks nearest-first. The player's floor wins ties;
    // off-floor chunks only jump the penalty queue when a vertical opening
    // connects them to that floor, because those are the only ones visible
    // through the slab.
    for (let dcy = -yRadius; dcy <= yRadius; dcy++) {
      const cy = pcy + dcy
      for (let dz = -xzRadius; dz <= xzRadius; dz++) {
        for (let dx = -xzRadius; dx <= xzRadius; dx++) {
          const cx = pcx + dx
          const cz = pcz + dz
          const key = chunkKey3(cx, cy, cz)
          if (this.chunks.has(key) || this.queued.has(key)) continue
          this.queue.push(
            prioritizeRequest({ cx, cy, cz, key }, this.seed, this.config, pcx, pcy, pcz)
          )
          this.queued.add(key)
        }
      }
    }
  }

  // The display's refresh rate, once the engine has measured it: scales the
  // per-frame streaming budgets (STREAM_MIN_BUDGET_SCALE). 60 Hz and slower
  // displays keep the full budgets.
  setDisplayRate(hz) {
    const ratio = hz > 0 ? STREAM_REFERENCE_HZ / hz : 1
    this._budgetScale = Math.min(1, Math.max(STREAM_MIN_BUDGET_SCALE, ratio))
  }

  _unloadOutsideStreamingBounds(pcx, pcy, pcz) {
    let aperturesChanged = false
    for (const [key, c] of this.chunks) {
      const outsideXZ =
        Math.abs(c.cx - pcx) > UNLOAD_RADIUS ||
        Math.abs(c.cz - pcz) > UNLOAD_RADIUS
      const outsideY = Math.abs(c.cy - pcy) > UNLOAD_RADIUS_Y
      // Ordinary Y hysteresis already retains nearby slabs. Canonical
      // structure validation is only needed to extend that lifetime.
      const retainedStructure = outsideY && !outsideXZ && this._chunkSharesStructure(c, pcy)
      if (outsideXZ || (outsideY && !retainedStructure)) {
        for (const a of c.apertures) {
          this.apertures.delete(a.key)
          aperturesChanged = true
        }
        c.dispose()
        this.chunks.delete(key)
        this.meshRevision++
        this.lightGrid.removeChunk(c.cx, c.cy, c.cz)
      }
    }
    // The aperture registry feeds the cross-floor gating: a stairwell leaving
    // the registry can strand off-floor chunks visible (or a ring stale), so
    // re-gate. (Additions re-gate in _buildNext.)
    if (aperturesChanged) this.updateVisibility(this._visCy, this._visStair)
  }

  // Per-frame streaming around the player. `pcy` is the player's floor index;
  // layers within LOAD_RADIUS_Y stream alongside the XZ ring.
  update(px, pz, pcy = 0, preparing = false) {
    const updateStart = this.measureStreaming ? performance.now() : 0
    const timing = this.measureStreaming ? { planning: 0, build: 0, mount: 0, halo: 0, unload: 0, grid: 0, idle: 0 } : null
    // Tile-bake probe (§9.7), rebuilt whenever the config or seed identity
    // changes (Engine assigns cm.config directly). Null for the legacy 5.
    if (this._probeConfig !== this.config || this._probeSeed !== this.seed) {
      this._poolPrefetch?.dispose()
      this._poolPrefetch = null
      this._probeConfig = this.config
      this._probeSeed = this.seed
      this._idlePrebakeAt = null
      const gen = familyGenerator(this.config?.mapFamily?.selected)
      if (gen?.family === MAP_FAMILY_POOLROOMS && typeof Worker === 'function') {
        const { seed, config, worldRevision } = this
        this._poolPrefetch = new PoolTilePrefetch(gen, seed, config,
          () => this.seed === seed && this.config === config && this.worldRevision === worldRevision)
      }
      this._tileProbe = gen
        ? (req) => wouldBakeChunk(this.seed, req.cx, req.cy, req.cz, this.config)
        : null
    }
    const pcx = worldToChunk(px)
    const pcz = worldToChunk(pz)
    const planDirty =
      pcx !== this._streamPcx ||
      pcy !== this._streamPcy ||
      pcz !== this._streamPcz ||
      this.seed !== this._streamPlanSeed ||
      this.config !== this._streamPlanConfig ||
      this.chunks.size !== this._streamPlanChunkCount

    this._streamPcx = pcx
    this._streamPcy = pcy
    this._streamPcz = pcz
    this._syncRenderDetail(pcx, pcz, px, pz)
    this.lightGrid.setPlayerFloor(pcy)

    if (planDirty) {
      this._planStreamingRequests(pcx, pcy, pcz)
      this._streamPlanSeed = this.seed
      this._streamPlanConfig = this.config
    }

    // Queue planning is discrete, but construction stays amortized: unchanged
    // frames keep consuming pending requests, including structure requests
    // appended and re-sorted by _buildNext(). A chunk build is indivisible, so
    // the frame's streaming work is kept from STACKING instead: every piece
    // below is timed against one budget, and a piece that would land on top
    // of an already spent budget waits for the next frame.
    const buildBudget = STREAM_BUILD_BUDGET_MS * this._budgetScale
    const gridBudget = LIGHT_GRID_BUDGET_MS * this._budgetScale
    const buildStart = performance.now()
    if (timing) timing.planning = buildStart - updateStart
    let last = buildStart
    let spent = 0
    let built = 0
    // Residents left behind by a frame that built (below) go first, and
    // their disposal counts against this frame's budget.
    if (this._unloadDeferred) {
      this._unloadDeferred = false
      this._unloadOutsideStreamingBounds(pcx, pcy, pcz)
      last = performance.now()
      spent = last - buildStart
      if (timing) timing.unload += spent
    }
    for (let i = 0; i < MAX_BUILDS_PER_FRAME && this.queue.length; i++) {
      // A cold tile bake gets a frame of its own (§9.7).
      if (i > 0 && this._tileProbe?.(this.queue[0])) break
      // The first chunk of an office district used to plan the whole district
      // inside its build: every candidate at once, 8-18 ms in one frame.
      // While the head's district is unplanned the head waits, and the frame
      // runs ONE candidate as its only generation work: never behind a build
      // or an unload that used the frame (a district's first candidate is
      // the slow one, it also warms the structure contracts), and nothing
      // after it. The build that follows the last candidate finds the plan
      // cached.
      if (this._planPending(this.queue[0])) {
        if (i === 0 && spent <= STREAM_FREE_MS) {
          const before = timing && performance.now()
          this._stepPlan(this.queue[0])
          if (timing) timing.planning += performance.now() - before
          spent = performance.now() - buildStart
        }
        break
      }
      // Predict before building: checking only AFTER each build let a cheap
      // first chunk be followed by a typical one, and the frame paid for both
      // (two or three builds, 9-12 ms, in the frames that hitched). A frame
      // that has spent next to nothing always builds, so the queue drains
      // however slow one build is on this device.
      if (spent > STREAM_FREE_MS && spent + this._buildCostMs > buildBudget) break
      this._buildNext(timing)
      built++
      const now = performance.now()
      this._buildCostMs += (now - last - this._buildCostMs) * BUILD_COST_SMOOTHING
      last = now
      spent = now - buildStart
      if (spent >= buildBudget) break
    }
    // Idle prebake only on a frame that built nothing: a build (possibly a
    // cold bake) already spent this frame's budget.
    if (this._tileProbe && !built && !this.queue.length) {
      const before = timing && performance.now()
      if (this._poolPrefetch && !this._poolPrefetch.failed) {
        if (!preparing) this._poolPrefetch.step(pcx, pcy, pcz, px - this._lastPx, pz - this._lastPz)
      } else this._idlePrebake(pcx, pcy, pcz)
      if (timing) timing.idle = performance.now() - before
    }

    // Chunks that left the unload bounds: disposing a row of them (and
    // clearing their light-grid cells) costs milliseconds, and it used to
    // land on the same frame as the first builds of the row that replaced
    // them. Behind a build that really used the frame they wait one frame.
    // Nothing reads them meanwhile (they are beyond UNLOAD_RADIUS), and the
    // light grid already tolerates a leaving chunk that still holds its slot
    // (LightGrid.addChunk).
    if (planDirty) {
      if (spent <= STREAM_FREE_MS) {
        const before = timing && performance.now()
        this._unloadOutsideStreamingBounds(pcx, pcy, pcz)
        if (timing) timing.unload += performance.now() - before
      } else this._unloadDeferred = true
    }
    if (this._furnitureStale) this._refreshStaleFurniture(pcx, pcy, pcz, buildStart, buildBudget)
    this._streamPlanChunkCount = this.chunks.size
    // The light-list bake shares the frame with the builds. Behind a build
    // that overran the budget it only keeps its cursor moving; the chunks it
    // bakes are a load radius away, deep in the fog, and the full slice
    // resumes on the first frame that streams nothing heavy.
    // A cold prewarm completes the resident set before solving any row.
    // Otherwise machine speed decides which partial neighbourhood contributes
    // to the first GI solve, even with the synchronous loading path.
    const gridStart = timing && performance.now()
    if (!preparing) this.lightGrid.update(spent >= buildBudget ? gridBudget * LIGHT_GRID_BUSY_SHARE : gridBudget)
    if (timing) timing.grid = performance.now() - gridStart
    this._updateSight(px, pz, pcy)
    if (timing) this.lastStream = { ...timing, built, ms: performance.now() - updateStart }
  }

  // District planning ahead of a queued build (pipeline.js): whether the
  // build would still have plan candidates to run, and one candidate of them.
  // Streaming only: prewarm drains through _buildNext, which plans whatever
  // is left in one go.
  _planPending(request) {
    return chunkPlanPending(this.seed, request.cx, request.cy, request.cz, this.config)
  }

  _stepPlan(request) {
    stepChunkPlan(this.seed, request.cx, request.cy, request.cz, this.config)
  }

  // Idle prebake (§9.7): with nothing queued, bake at most ONE uncached tile
  // among the 8 tiles around the player's, on the player's storey, in a fixed
  // order, so walking into it later costs no frame. Remembers the chunk/storey
  // where every neighbour was already warm until something bakes.
  _idlePrebake(pcx, pcy, pcz) {
    const at = `${pcx},${pcy},${pcz}`
    if (this._idlePrebakeAt === at) return
    const tile = familyGenerator(this.config?.mapFamily?.selected)?.tile
    const w = Number.isInteger(tile?.w) && tile.w > 0 ? tile.w : 1
    const d = Number.isInteger(tile?.d) && tile.d > 0 ? tile.d : 1
    for (const [tx, tz] of IDLE_PREBAKE_RING) {
      const cx = pcx + tx * w
      const cz = pcz + tz * d
      if (!wouldBakeChunk(this.seed, cx, pcy, cz, this.config)) continue
      prebakeTile(this.seed, cx, pcy, cz, this.config)
      return
    }
    this._idlePrebakeAt = at
  }

  // Re-flood when the eye moved or residency changed, and re-gate the
  // residents only when the visible set actually changed.
  _updateSight(px, pz, pcy) {
    this._lastPx = px
    this._lastPz = pz
    const sc = this.sightCulling
    if (!sc) return
    if (this._sightChunkCount !== this.chunks.size) {
      this._sightChunkCount = this.chunks.size
      sc.invalidate()
    }
    const eye = this._sightEye
    const ex = Number.isFinite(eye.x) && eye.set ? eye.x : px
    const ez = Number.isFinite(eye.z) && eye.set ? eye.z : pz
    if (sc.update(ex, ez, this._visCy ?? pcy)) this.updateVisibility(this._visCy, this._visStair)
  }

  _buildNext(timing = null) {
    let mark = timing && performance.now()
    const { cx, cy, cz, key } = this.queue.shift()
    this.queued.delete(key)
    if (this.chunks.has(key)) return
    const exitCell =
      this.exit && this.exit.cx === cx && this.exit.cy === cy && this.exit.cz === cz
        ? { lx: this.exit.lx, lz: this.exit.lz }
        : null
    const clearings = this.clearings.filter(
      (c) => c.cx === cx && (c.cy ?? 0) === cy && c.cz === cz
    )
    const neighbourOf = (x, z) => (dx, dz) => this.chunks.get(chunkKey3(x + dx, cy, z + dz))?.data ?? null
    const chunk = new Chunk(
      cx,
      cy,
      cz,
      this.seed,
      this.materials,
      this.geom,
      exitCell,
      this.config,
      clearings.length ? clearings : null,
      this.furnitureModels,
      neighbourOf(cx, cz)
    )
    if (timing) {
      timing.build += performance.now() - mark
      mark = performance.now()
    }
    chunk.mount(this.root)
    this.chunks.set(key, chunk)
    if (timing) {
      timing.mount += performance.now() - mark
      mark = performance.now()
    }
    // Loaded neighbours built before this chunk had no data for their halo
    // on this side: refresh it now (a 16x16 byte rewrite each).
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue
        this.chunks.get(chunkKey3(cx + dx, cy, cz + dz))?.refreshZoneHalo?.(neighbourOf(cx + dx, cz + dz))
      }
    }
    if (timing) timing.halo += performance.now() - mark
    this.meshRevision++
    this.lightGrid.addChunk(chunk.data)
    this._applyRenderDetail(chunk)
    // Discovery is intentionally build-driven: ordinary streaming stays at
    // LOAD_RADIUS_Y, but encountering a structure that contains the current
    // player floor schedules its whole participant volume. Sorting inside the
    // helper keeps both steady-state builds and synchronous prewarm stable.
    this._enqueueStructureRequests(chunkStructure(chunk))
    for (const a of chunk.apertures) {
      const apertureKey = apertureRegistryKey(cx, cy, cz, a)
      a.key = apertureKey
      this.apertures.set(apertureKey, { cx, cz, ...a })
    }
    this._applyVisibility(chunk)
    // A NEW aperture can make already-loaded off-floor neighbours visible
    // (they were gated before this stairwell streamed in) — re-gate them.
    if (chunk.apertures.length) this.updateVisibility(this._visCy, this._visStair)
  }

  // The title world is disposable and fog-heavy, so first paint only needs a
  // near, current-floor seed. Canonical structures discovered by those builds
  // still expand through _enqueueStructureRequests and are drained in full.
  // The normal load-box plan remains deliberately invalid: the first title RAF
  // calls update(), schedules the full 9x9x3 box, and resumes amortised builds.
  prewarmTitleBackdrop(px, pz, pcy = 0) {
    const pcx = worldToChunk(px)
    const pcz = worldToChunk(pz)
    this._streamPcx = pcx
    this._streamPcy = pcy
    this._streamPcz = pcz
    this._syncRenderDetail(pcx, pcz, px, pz)

    // This entry point is for a fresh disposable backdrop. Drop any pending
    // plan so it cannot accidentally turn the bounded seed into a full prewarm;
    // update() reconstructs all missing normal work on the next RAF.
    this.queue.length = 0
    this.queued.clear()
    this._enqueueMissingChunks(
      pcx,
      pcy,
      pcz,
      TITLE_BACKDROP_RADIUS,
      0
    )
    this.queue.sort(compareRequests)
    while (this.queue.length) this._buildNext()
    this.lightGrid.setPlayerFloor(pcy)
    this.lightGrid.flush()

    this._streamPlanSeed = null
    this._streamPlanConfig = null
    this._streamPlanChunkCount = null
  }

  // Build EVERYTHING the streaming radius wants, synchronously. Called behind
  // level-transition overlays so the world never visibly assembles in front of
  // the player (MAX_BUILDS_PER_FRAME only amortises steady-state walking; a
  // fresh level otherwise streams ~240 chunks over ~1s of gameplay).
  prewarm(px, pz, pcy = 0) {
    this.update(px, pz, pcy, true)
    while (this.queue.length) this._buildNext()
    // Nothing is amortised here: an unload update() left for a later frame
    // (a prewarm over a live world, capture replay) happens now.
    if (this._unloadDeferred) {
      this._unloadDeferred = false
      this._unloadOutsideStreamingBounds(this._streamPcx, this._streamPcy, this._streamPcz)
    }
    // Light lists and bounce are part of the level: bake them behind the
    // same overlay instead of letting pools resolve during the first steps.
    this.lightGrid.flush()
    // prewarm drains outside update()'s per-frame budget; seal the resulting
    // resident set so the first gameplay frame remains a steady-state update.
    this._streamPlanChunkCount = this.chunks.size
  }

  // The same queue and row-resumable lighting jobs as prewarm. Yield only
  // between complete units. Never let a superseded job touch new residents.
  async prewarmSliced(px, pz, pcy, {
    active, yieldTask, onSlice, staged = false, budget = 5, now = () => performance.now(),
  }) {
    const revision = this.worldRevision
    const valid = () => active() && revision === this.worldRevision
    if (!valid()) return false
    let start = now()
    this.update(px, pz, pcy, true)
    // Trial only. Keep the entire playable floor, two rings above and
    // below, every vertical opening, its halo, and all discovered structure
    // participants. A missing or unknown priority never qualifies for deferral.
    const openings = new Set()
    const required = r => r.structureRequest || r.floorPriority !== 2 ||
      Math.max(Math.abs(r.cx - this._streamPcx), Math.abs(r.cz - this._streamPcz)) <= 2 || openings.has(r.key)
    if (staged) {
      for (const r of this.queue) {
        if (r.floorPriority !== 1) continue
        for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) {
          openings.add(chunkKey3(r.cx + x, r.cy, r.cz + z))
        }
      }
    }
    while (this.queue.length) {
      if (staged && !required(this.queue[0])) {
        const next = this.queue.findIndex(required)
        if (next < 0) break
        this.queue.unshift(this.queue.splice(next, 1)[0])
      }
      const head = this.queue[0]
      if (this._planPending(head)) this._stepPlan(head)
      else this._buildNext()
      if (now() - start >= budget) {
        onSlice('chunks', now() - start, this.queue.length)
        await yieldTask()
        if (!valid()) return false
        start = now()
      }
    }
    if (this._unloadDeferred) {
      this._unloadDeferred = false
      this._unloadOutsideStreamingBounds(this._streamPcx, this._streamPcy, this._streamPcz)
    }
    this._streamPlanChunkCount = this.queue.length ? null : this.chunks.size
    onSlice('chunks', now() - start, 0)
    while (this.lightGrid.pending) {
      await yieldTask()
      if (!valid()) return false
      start = now()
      this.lightGrid.update(budget, now)
      onSlice('lighting', now() - start, this.lightGrid.pending)
    }
    return valid()
  }

  // --- Cross-floor visibility (v8) ---
  // Floors are mutually invisible except through registered vertical openings, so chunks on
  // other floors render only when they could actually be seen: within a small
  // ring of an aperture column connecting to the player's floor — plus the
  // whole adjacent floor while the player is inside a stair footprint (the
  // handoff flips mid-ramp; by the time the eye crosses the slab plane the far
  // floor is already drawn). Everything else keeps rendering cost flat.
  updateVisibility(pcy, transitStair = null) {
    this._visCy = pcy
    this._visStair = transitStair
    for (const c of this.chunks.values()) this._applyVisibility(c)
  }

  _applyVisibility(c) {
    c.group.visible = this._chunkVisible(c)
  }

  _chunkVisible(c) {
    const pcy = this._visCy
    // The sight flood only speaks for the floor it was computed on; a stale
    // set (floor handoff, prewarm) keeps everything visible until re-flood.
    const sc = this.sightCulling?.floor === pcy ? this.sightCulling : null
    if (c.cy === pcy) return !sc || sc.chunkVisible(c.cx, c.cz)
    const st = this._visStair
    if (st && (c.cy === st.baseCy || c.cy === st.baseCy + 1)) return true
    // Every streamed slice of the same continuous atrium/shaft must render:
    // looking up or down the void can expose walls and bridges many storeys
    // away. Descriptor validation keeps unrelated far floors gated. With sight
    // culling the void itself must be visible from the eye first.
    if (this._chunkSharesStructure(c, pcy)) return !sc || this._structureSeen(c, sc)
    if (Math.abs(c.cy - pcy) !== 1) return false
    const lowerCy = Math.min(c.cy, pcy)
    for (const a of this.apertures.values()) {
      if (a.lowerCy !== lowerCy) continue
      // An opening hidden behind walls on this floor exposes nothing.
      if (sc && !sc.chunkVisible(a.cx, a.cz)) continue
      if (
        Math.abs(a.cx - c.cx) <= APERTURE_VIS_CHUNKS &&
        Math.abs(a.cz - c.cz) <= APERTURE_VIS_CHUNKS
      ) {
        return true
      }
    }
    return false
  }

  // Is any column of this chunk's tall structure visible on the eye's floor?
  _structureSeen(c, sc) {
    const structure = chunkStructure(c)
    const participants = structure?.participants ?? structure?.participantChunks
    if (!Array.isArray(participants) || !participants.length) return true
    return participants.some((p) => sc.chunkVisible(p.cx, p.cz))
  }

  // --- Queries (thin-wall model) ---
  // Walls live on cell edges; a chunk owns its West/North lines and all interior
  // lines (the East/South borders belong to the neighbours). Global line/cell
  // coords resolve to the owning chunk by floor-division. Unloaded -> open.

  _chunkAt(gx, gz, cy) {
    return this.chunks.get(
      chunkKey3(Math.floor(gx / CHUNK), cy, Math.floor(gz / CHUNK))
    )
  }

  wallVAt(gx, gz, cy = 0) {
    const c = this._chunkAt(gx, gz, cy)
    if (!c) return false
    return c.data.vAt(gx - c.cx * CHUNK, gz - c.cz * CHUNK) === 1
  }

  wallHAt(gx, gz, cy = 0) {
    const c = this._chunkAt(gx, gz, cy)
    if (!c) return false
    return c.data.hAt(gx - c.cx * CHUNK, gz - c.cz * CHUNK) === 1
  }

  // Sight opacity is intentionally separate from collision. Observation
  // windows and bridge guards keep wall=1 (movement/pathfinding cannot cross)
  // while their edge feature lets the LOS DDA see into the multilevel room.
  opaqueVAt(gx, gz, cy = 0) {
    const c = this._chunkAt(gx, gz, cy)
    if (!c) return false
    const lx = gx - c.cx * CHUNK
    const lz = gz - c.cz * CHUNK
    return c.data.vAt(lx, lz) === 1 && !wallFeatureSeesThrough(c.data.wallFeatureVAt(lx, lz))
  }

  opaqueHAt(gx, gz, cy = 0) {
    const c = this._chunkAt(gx, gz, cy)
    if (!c) return false
    const lx = gx - c.cx * CHUNK
    const lz = gz - c.cz * CHUNK
    return c.data.hAt(lx, lz) === 1 && !wallFeatureSeesThrough(c.data.wallFeatureHAt(lx, lz))
  }

  columnAt(gx, gz, cy = 0) {
    const c = this._chunkAt(gx, gz, cy)
    if (!c) return false
    return c.data.colAt(gx - c.cx * CHUNK, gz - c.cz * CHUNK) > 0
  }

  columnHalfAt(gx, gz, cy = 0) {
    const c = this._chunkAt(gx, gz, cy)
    if (!c) return 0
    const kind = c.data.colAt(gx - c.cx * CHUNK, gz - c.cz * CHUNK)
    if (!kind) return 0
    // Furniture carries no square column half: swept collision resolves the
    // precise piece AABB (furnitureAt below), and eye-height sight lines pass
    // over the low pieces.
    if (kind === COLUMN_FURNITURE) return 0
    return kind === COLUMN_MONUMENTAL ? MONUMENTAL_COL_HALF : COL_HALF
  }

  // Furniture records anchored at a cell, with chunk-local centres promoted to
  // world coordinates for the swept collision pass. Returns null when empty so
  // the hot loops skip allocation. At most a couple of records share a cell by
  // construction (one piece per cell), but the array keeps the query total.
  furnitureAt(gx, gz, cy = 0) {
    const c = this._chunkAt(gx, gz, cy)
    if (!c) return null
    const lx = gx - c.cx * CHUNK
    const lz = gz - c.cz * CHUNK
    const list = c.data.furniture
    if (!list.length) return null
    let out = null
    for (const f of list) {
      if (f.lx !== lx || f.lz !== lz) continue
      ;(out ??= []).push({ wx: c.cx * CHUNK_WORLD + f.x, wz: c.cz * CHUNK_WORLD + f.z, w: f.w, d: f.d })
    }
    return out
  }

  // Canonical stair descriptor for a cell, or null (see Chunk.buildStairCells).
  stairAt(gx, gz, cy = 0) {
    const c = this._chunkAt(gx, gz, cy)
    if (!c) return null
    return c.stairCells.get(cIdx(gx - c.cx * CHUNK, gz - c.cz * CHUNK)) || null
  }

  // Audible floor material at a cell (see stepSurface.js): the family's floor
  // style refined by the cell's semantics (stair treads, bridges, wet rooms,
  // server rooms). An unloaded chunk resolves to the configured family's base
  // so a footstep can never pop to a different material mid-stream.
  surfaceAt(gx, gz, cy = 0) {
    const c = this._chunkAt(gx, gz, cy)
    const family = c?.data.mapFamily ?? this.config?.mapFamily?.selected
    if (!c) return resolveStepSurface({ family })
    const lx = gx - c.cx * CHUNK
    const lz = gz - c.cz * CHUNK
    // The room's role, as its floor finish reads it (a stamp-cleared strip
    // of a room steps like the rest of the room).
    return resolveStepSurface({
      family,
      cellKind: c.data.cellKind[cIdx(lx, lz)],
      spaceRole: cellRole(c.data, lx, lz),
    })
  }

  // Is this floor slab holed at the cell? A stair hole exposes the ramp from
  // cy-1; a multilevel void exposes the lower atrium hall and is not walkable.
  floorHoleAt(gx, gz, cy = 0) {
    const c = this._chunkAt(gx, gz, cy)
    if (!c) return false
    return c.data.hasFloorHole(gx - c.cx * CHUNK, gz - c.cz * CHUNK)
  }

  // Explicit authored lethal-plane lookup. A loaded raster is not sufficient:
  // the descriptor must still resolve to the canonical structure ownership for
  // every declared participant before its family adapter may authorize death.
  hardVoidAt(gx, gz, cy = 0) {
    if (!Number.isInteger(gx) || !Number.isInteger(gz) || !Number.isInteger(cy)) {
      return null
    }
    const cx = Math.floor(gx / CHUNK)
    const cz = Math.floor(gz / CHUNK)
    const chunk = this._chunkAt(gx, gz, cy)
    const data = chunk?.data
    if (
      !data ||
      chunk.cx !== cx ||
      chunk.cy !== cy ||
      chunk.cz !== cz ||
      data.cx !== cx ||
      data.cy !== cy ||
      data.cz !== cz
    ) return null

    const structure = data.structure
    const validated = this._validatedStructure(structure, cy)
    const adapter = validated?.adapter
    if (
      !validated ||
      (adapter.family !== MAP_FAMILY_TOWER && adapter.family !== MAP_FAMILY_LATTICE) ||
      !structureHasParticipant(validated.participants, cx, cz)
    ) return null

    let plane
    try {
      plane = adapter.hardVoidAt(data, gx - cx * CHUNK, gz - cz * CHUNK)
    } catch {
      return null
    }
    if (
      !exactHardVoidPlane(plane) ||
      plane.id !== structure.id ||
      plane.family !== adapter.family
    ) return null
    return {
      id: plane.id,
      family: plane.family,
      deathYmm: plane.deathYmm,
    }
  }

  // May anything spawn/stand at this world point on layer cy? Unlike the wall
  // queries (unloaded -> open, collision no-ops), placement must FAIL CLOSED:
  // an unloaded chunk is blocked, as are floor holes, stair ramps (an entity
  // placed on a run cell at flat floor height would hover inside the flight)
  // and column interiors — the same walkability rule the pathfinder uses.
  isBlocked(wx, wz, cy = 0) {
    const gx = worldToCell(wx)
    const gz = worldToCell(wz)
    const c = this._chunkAt(gx, gz, cy)
    if (!c) return true
    const lx = gx - c.cx * CHUNK
    const lz = gz - c.cz * CHUNK
    if (c.data.hasFloorHole(lx, lz)) return true
    const s = c.stairCells.get(cIdx(lx, lz))
    if (s && s.part === 'run') return true
    // Placement checks body clearance, not only whether the point lies inside
    // the rendered solid. Monumental clearance is 1.6u from the pier centre,
    // just beyond a 3u cell's edge, so inspect neighbouring cells as well as
    // the point's owner.
    const scanReach = PLAYER_R + MAX_COL_HALF
    for (let colZ = worldToCell(wz - scanReach); colZ <= worldToCell(wz + scanReach); colZ++) {
      for (let colX = worldToCell(wx - scanReach); colX <= worldToCell(wx + scanReach); colX++) {
        const owner = this._chunkAt(colX, colZ, cy)
        if (!owner) continue
        const kind = owner.data.colAt(
          colX - owner.cx * CHUNK,
          colZ - owner.cz * CHUNK
        )
        if (!kind) continue
        const half = (kind === COLUMN_MONUMENTAL ? MONUMENTAL_COL_HALF : COL_HALF) + PLAYER_R
        const ccx = (colX + 0.5) * CELL
        const ccz = (colZ + 0.5) * CELL
        if (Math.abs(wx - ccx) < half && Math.abs(wz - ccz) < half) return true
      }
    }
    return false
  }

  // Cell centre at the FLOOR height of layer cy.
  cellCenter(gx, gz, cy, target) {
    return target.set((gx + 0.5) * CELL, layerY(cy), (gz + 0.5) * CELL)
  }

  _appendChunkLampsNear(c, px, pz, pcy, r2, out) {
    const lamps = c.lamps
    if (!lamps || !lamps.length) return
    const floorDelta = pcy === null ? 0 : Math.abs(c.cy - pcy)
    const structureCandidate = pcy !== null && floorDelta !== 0 &&
      chunkHasLampContinuity(c, pcy) &&
      Math.abs(layerY(c.cy) - layerY(pcy)) <= LIGHT_RANGE
    if (pcy !== null && floorDelta > 1 && !structureCandidate) return

    // Retain the exact AABB rejection after the keyed query. The coordinate
    // bounds below are a conservative square around the circle, while this
    // check removes its corner chunks before their lamp arrays are touched.
    const minX = c.cx * CHUNK_WORLD
    const minZ = c.cz * CHUNK_WORLD
    const ndx = px < minX ? minX - px : px > minX + CHUNK_WORLD ? px - (minX + CHUNK_WORLD) : 0
    const ndz = pz < minZ ? minZ - pz : pz > minZ + CHUNK_WORLD ? pz - (minZ + CHUNK_WORLD) : 0
    if (ndx * ndx + ndz * ndz > r2) return

    const offFloor = pcy !== null && c.cy !== pcy
    for (let i = 0; i < lamps.length; i++) {
      const v = lamps[i]
      const dx = v.x - px
      const dz = v.z - pz
      if (dx * dx + dz * dz > r2) continue
      const adjacentSpill = floorDelta === 1 &&
        this._lampSpills(v, Math.min(v.cy, pcy))
      const structureSpill = structureCandidate &&
        this._lampSpillsThroughStructure(v, c, pcy)
      if (offFloor && !structureSpill && !adjacentSpill) continue
      out.push(v)
    }
  }

  // Lit-lamp world positions within `radius` of (px,pz). Reuses `out`
  // (cleared in place) to avoid per-refresh allocation.
  //
  // `pcy` (null = legacy unfiltered) applies the cross-floor policy: lamps on
  // the player's floor always qualify; adjacent lamps retain the aperture
  // proximity rule; farther lamps qualify only in a continuous tall structure
  // containing pcy, and only while their layer separation is within the real
  // light range. The shader/lightAt still apply authoritative true-3D falloff.
  //
  // `radius` defaults to the light-field's LAMP_QUERY_R. Callers that only need
  // a lamp's actual reach (lightAt) pass LIGHT_RANGE instead, which shrinks both
  // the chunk-key sweep and the per-lamp scan by more than an order of magnitude
  // without changing a single result — lamps past LIGHT_RANGE contribute 0.
  collectLampsNear(px, pz, out, pcy = null, radius = LAMP_QUERY_R) {
    out.length = 0
    const r2 = radius * radius

    // Compatibility calls without a concrete floor retain the historical
    // unfiltered scan. Every runtime caller supplies an integer floor, which
    // lets the hot path address only chunks that can possibly contribute.
    if (!Number.isInteger(pcy)) {
      for (const c of this.chunks.values()) {
        this._appendChunkLampsNear(c, px, pz, pcy, r2, out)
      }
      return out
    }

    // Include every chunk AABB that intersects the query circle. Using
    // ceil(...)-1 for the lower edge preserves the exact boundary case where
    // the circle touches the preceding chunk's maximum edge.
    const minCx = Math.ceil((px - radius) / CHUNK_WORLD) - 1
    const maxCx = Math.floor((px + radius) / CHUNK_WORLD)
    const minCz = Math.ceil((pz - radius) / CHUNK_WORLD) - 1
    const maxCz = Math.floor((pz + radius) / CHUNK_WORLD)

    // Same-floor and adjacent-floor spill require at least one neighbour on
    // either side. A farther floor can contribute only while its actual layer
    // separation is within LIGHT_RANGE, so no other floor can pass the
    // unchanged structure-continuity predicate in _appendChunkLampsNear().
    const floorReach = Math.max(1, Math.floor(LIGHT_RANGE / LAYER_H))
    for (let cy = pcy - floorReach; cy <= pcy + floorReach; cy++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        for (let cx = minCx; cx <= maxCx; cx++) {
          const c = this.chunks.get(chunkKey3(cx, cy, cz))
          if (c) this._appendChunkLampsNear(c, px, pz, pcy, r2, out)
        }
      }
    }
    return out
  }

  // Does an off-floor lamp sit close enough to a stair aperture between the
  // two floors to spill through it? (A lamp beyond LIGHT_RANGE of the hole
  // couldn't reach through it anyway, so LIGHT_SPILL_R = LIGHT_RANGE is exact.)
  _lampSpills(v, lowerCy) {
    const r2 = LIGHT_SPILL_R * LIGHT_SPILL_R
    for (const a of this.apertures.values()) {
      if (a.lowerCy !== lowerCy) continue
      const regions = a.regions || [a]
      for (const region of regions) {
        const nearestX = Math.max(region.minX ?? a.centerX, Math.min(region.maxX ?? a.centerX, v.x))
        const nearestZ = Math.max(region.minZ ?? a.centerZ, Math.min(region.maxZ ?? a.centerZ, v.z))
        const dx = v.x - nearestX
        const dz = v.z - nearestZ
        if (dx * dx + dz * dz <= r2) return true
      }
    }
    return false
  }

  // Tall-structure membership proves vertical continuity, but not that a lamp
  // is actually near the void: a participant chunk is much wider than the
  // footprint. Gate each lamp against the canonical global cell bounds, just
  // as adjacent stair spill gates against its aperture region.
  _lampSpillsThroughStructure(v, chunk, pcy) {
    if (!chunkHasLampContinuity(chunk, pcy)) return false
    const lampCy = Number.isInteger(v.cy) ? v.cy : chunk.cy
    if (Math.abs(layerY(lampCy) - layerY(pcy)) > LIGHT_RANGE) return false
    const structure = chunkStructure(chunk)
    const bounds = structure.globalBounds ?? structure.bounds
    if (
      !bounds ||
      !Number.isFinite(bounds.x0) ||
      !Number.isFinite(bounds.z0) ||
      !Number.isFinite(bounds.x1) ||
      !Number.isFinite(bounds.z1) ||
      bounds.x1 < bounds.x0 ||
      bounds.z1 < bounds.z0
    ) return false

    const minX = bounds.x0 * CELL
    const maxX = (bounds.x1 + 1) * CELL
    const minZ = bounds.z0 * CELL
    const maxZ = (bounds.z1 + 1) * CELL
    const nearestX = Math.max(minX, Math.min(maxX, v.x))
    const nearestZ = Math.max(minZ, Math.min(maxZ, v.z))
    const dx = v.x - nearestX
    const dz = v.z - nearestZ
    return dx * dx + dz * dz <= LIGHT_SPILL_R * LIGHT_SPILL_R
  }

  // Scalar light level (0..1) at a world XZ point on layer `cy`, summed from
  // nearby LIT lamps with the same windowed falloff the lighting shader uses
  // (the cubic lampAtt window in render/shaders/common.js). Used by the entity
  // AI to move faster in the dark and crawl under lamps — kept curve-identical
  // for same-floor lamps so the AI's light sense tracks the pools the player
  // actually sees; spill lamps from other floors use true 3D distance (the
  // pool at the bottom of a stairwell or tall void is dimmer, as rendered).
  // Uses a private scratch so it never clobbers the LightField's candidate buffer.
  //
  // Queries only LIGHT_RANGE, not the light-field's much larger LAMP_QUERY_R:
  // every lamp past LIGHT_RANGE is discarded by the falloff below anyway, and
  // the off-floor branch measures 3D distance, which is >= the horizontal
  // distance the query circle tests — so the smaller circle is a strict superset
  // of what can contribute. This runs every tick (Engine hum + Stalker light
  // sense), where the wide query was sweeping ~175 chunk keys and ~90 lamps to
  // find the handful within reach.
  lightAt(wx, wz, cy = null) {
    // Wall-aware path: the same per-cell light lists the renderer shades
    // with, so a dark room behind a wall reads dark to the AI too. Falls back
    // to the radius sum while a cell's list is still queued.
    if (Number.isInteger(cy)) {
      const grid = this.lightGrid.lightAt(wx, wz, cy)
      if (grid !== null) return grid
    }
    const lamps = this.collectLampsNear(wx, wz, (this._litScratch ||= []), cy, LIGHT_RANGE)
    let acc = STALKER_AMBIENT
    const wy = cy === null ? null : layerY(cy)
    for (let i = 0; i < lamps.length; i++) {
      const v = lamps[i]
      let d
      if (wy !== null && v.cy !== cy) {
        d = Math.hypot(v.x - wx, v.y - wy, v.z - wz)
      } else {
        d = Math.hypot(v.x - wx, v.z - wz)
      }
      if (d >= LIGHT_RANGE) continue
      const f = 1 - d / LIGHT_RANGE
      acc += f * f * f
    }
    return acc < 1 ? acc : 1
  }

  // The exit's world position, if its chunk is currently loaded.
  exitWorld() {
    if (!this.exit) return null
    const c = this.chunks.get(chunkKey3(this.exit.cx, this.exit.cy, this.exit.cz))
    return c?.exitWorld || null
  }

  get loadedCount() {
    return this.chunks.size
  }
}
