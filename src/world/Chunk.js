import { CHUNK_WORLD, CELL, layerY } from './constants.js'
import { generateChunk } from './generate.js'
import { latticeStructureSlice } from './structures/latticeStamp.js'
import { resolveMapFamily } from './mapFamily.js'
import { MAP_FAMILY_LATTICE } from './mapTypes.js'
import { buildChunkMeshes, buildFurniturePart, disposeFurniturePart, emptyChunkMeshes } from './mesh.js'
import { buildSurfaceZoneMap, worldSurfaceSet } from './surfaceSet.js'
import {
  RENDER_DETAIL_FULL,
  RENDER_DETAIL_REDUCED,
  RENDER_DETAIL_SHELL,
  normalizeRenderDetailLevel,
  roomDigitsForChunk,
} from './renderDetail.js'
import { buildStairCells } from './structures/stairCells.js'
import { validatedRuntimeStructure } from './structures/contract.js'
import { isSolidMassChunk } from './tiles/solidChunk.js'
import { massFastPathOf } from './tiles/massMask.js'

function worldApertureRegion(region, cx, cz) {
  return {
    minX: cx * CHUNK_WORLD + region.x0 * CELL,
    maxX: cx * CHUNK_WORLD + region.x1 * CELL,
    minZ: cz * CHUNK_WORLD + region.z0 * CELL,
    maxZ: cz * CHUNK_WORLD + region.z1 * CELL,
  }
}

function canonicalLatticeApertureSlice(
  structure,
  slice,
  cx,
  cy,
  cz,
  config
) {
  try {
    const profile = resolveMapFamily(config)
    if (profile.family !== MAP_FAMILY_LATTICE || !Object.isFrozen(slice)) {
      return null
    }
    const expected = latticeStructureSlice(structure, cx, cz, cy, profile)
    if (!expected) return null
    // The slice cache makes recomputation return the stamped object itself;
    // the stringify comparison remains only for descriptors built elsewhere.
    if (
      slice !== expected &&
      JSON.stringify(slice) !== JSON.stringify(expected)
    ) return null
    return expected
  } catch {
    return null
  }
}

// Lattice slabs can expose many non-rectangular void cells. Preserve the
// existing multilevel aperture kind and exact cell footprint, coalescing only
// adjacent cells on the same row into deterministic half-open local regions.
function latticeApertureRegions(slice) {
  const regions = []
  let current = null
  for (const { lx, lz } of slice.voidCells) {
    if (current && current.z0 === lz && current.x1 === lx) {
      current.x1 = lx + 1
      continue
    }
    current = { x0: lx, z0: lz, x1: lx + 1, z1: lz + 1 }
    regions.push(current)
  }
  return regions
}

function structureApertureRegions(
  adapter,
  slice,
  structure,
  cx,
  cy,
  cz,
  config
) {
  const regions = adapter.apertureRegions(slice)
  if (Array.isArray(regions) && regions.length > 0) return regions
  if (adapter.family !== MAP_FAMILY_LATTICE || adapter.kind !== 'latticeDistrict') return regions

  const canonical = canonicalLatticeApertureSlice(
    structure,
    slice,
    cx,
    cy,
    cz,
    config
  )
  return canonical ? latticeApertureRegions(canonical) : []
}

// A single streamed chunk: its deterministic ChunkData (thin-wall model) plus
// the THREE meshes that render it. Generation and meshing are now separate
// modules; this class just owns them and the per-chunk lifetime. v8: a chunk
// is one floor slab of the layered world, keyed (cx, cy, cz).
const modelCount = (models) => models?.geometries?.size ?? 0

export class Chunk {
  // `neighbour(dx, dz)` returns the loaded same-floor ChunkData at that
  // offset (or null): it fills the zone map's border halo.
  constructor(cx, cy, cz, seed, materials, geom, exitCell, config, clearings, models = null, neighbour = null) {
    this.cx = cx
    this.cy = cy
    this.cz = cz
    this._materials = materials
    this._geom = geom
    this._models = models
    // How many GLB kinds the furniture batch was built with. The library is
    // one mutable object filled in place when the fetch resolves, so identity
    // cannot tell a box-batch chunk from an upgraded one; this count can.
    this.furnitureModelCount = modelCount(models)
    this.data = generateChunk(seed, cx, cy, cz, config, exitCell, clearings)
    // Mass fast path (§9.6a): whole-chunk solid mass of a massFastPath family
    // skips the surface set, zone map and chunk meshes.
    if (massFastPathOf(this.data) && isSolidMassChunk(this.data)) {
      this._initSolidMass()
      return
    }
    // Per-room finishes: the world's surface set (pure in family + seed, the
    // same set the renderer painted) resolved per cell into the zone map.
    this.surfaceSet = worldSurfaceSet(this.data.mapFamily, seed)
    this.zoneBytes = buildSurfaceZoneMap(this.data, this.surfaceSet, neighbour)

    const mesh = buildChunkMeshes(
      this.data,
      geom,
      materials,
      cx * CHUNK_WORLD,
      layerY(cy),
      cz * CHUNK_WORLD,
      models,
      this.zoneBytes
    )
    this.group = mesh.group
    this.lamps = mesh.lamps // world Vector3 of LIT lamps (for the light pool), tagged .cy
    this.exitWorld = mesh.exitWorld
    this._mesh = mesh
    this.renderParts = mesh.parts
    this.renderDetail = RENDER_DETAIL_FULL
    this.bevelDetail = true // built with the bevelled detail cube
    this.stairCells = buildStairCells(this.data, cx, cy, cz)
    this.structure = this.data.structure

    // Vertical openings through this chunk's CEILING (slab cy). Stairs expose
    // a point-like centre; multilevel rooms expose exact void regions around
    // retained bridges. Feeds light, sight and visibility gating.
    this.apertures = []
    const up = this.data.stairUp
    if (up) {
      const centerX = cx * CHUNK_WORLD + ((up.run[0].lx + up.run[1].lx) / 2 + 0.5) * CELL
      const centerZ = cz * CHUNK_WORLD + ((up.run[0].lz + up.run[1].lz) / 2 + 0.5) * CELL
      this.apertures.push({
        kind: 'stair',
        id: `stair:${cx},${cy},${cz}`,
        centerX,
        centerZ,
        minX: centerX,
        maxX: centerX,
        minZ: centerZ,
        maxZ: centerZ,
        regions: [{ minX: centerX, maxX: centerX, minZ: centerZ, maxZ: centerZ }],
        lowerCy: cy,
      })
    }
    this._registerStructureAperture(seed, config)
  }

  // The solid-mass chunk: only the shared floor and ceiling planes (sight may
  // reach it through glass across a thin band of mass), no surface set or
  // zone map, no stair cells and no apertures. Every reader below tolerates it.
  _initSolidMass() {
    const mesh = emptyChunkMeshes(
      this._geom,
      this._materials,
      this.cx * CHUNK_WORLD,
      layerY(this.cy),
      this.cz * CHUNK_WORLD
    )
    this.surfaceSet = null
    this.zoneBytes = null
    this.group = mesh.group
    this.lamps = mesh.lamps
    this.exitWorld = mesh.exitWorld
    this._mesh = mesh
    this.renderParts = mesh.parts
    this.renderDetail = RENDER_DETAIL_FULL
    this.bevelDetail = true
    this.stairCells = new Map()
    this.structure = this.data.structure
    this.apertures = []
  }

  // Rewrite the zone map's halo from neighbours that streamed in after this
  // chunk was built (wall faces on the border read the room across it).
  refreshZoneHalo(neighbour) {
    if (!this.zoneBytes) return
    buildSurfaceZoneMap(this.data, this.surfaceSet, neighbour, this.zoneBytes)
    if (this._mesh?.zoneMap) this._mesh.zoneMap.needsUpdate = true
  }

  // Lower only decorative child batches; the chunk group remains under the
  // cross-floor visibility contract owned by ChunkManager. Shell geometry,
  // emissive cues, live fixtures and the exit anomaly are never hidden.
  setRenderDetail(level) {
    const next = normalizeRenderDetailLevel(level)
    if (next === this.renderDetail) return false

    const reduced = next === RENDER_DETAIL_REDUCED
    const shell = next === RENDER_DETAIL_SHELL
    const lattice = this.data.mapFamily === MAP_FAMILY_LATTICE
    const p = this.renderParts ?? {}

    // Lattice frames include guard-rail caps and posts, so its reduced tier
    // retains that silhouette while other families shed ornamental joinery.
    if (p.frames) p.frames.visible = next === RENDER_DETAIL_FULL || (lattice && reduced)
    if (p.props) p.props.visible = next === RENDER_DETAIL_FULL
    // Printed plates hang on props (clock cases, boards, frames) and their
    // raised numerals are props: they come and go together.
    if (p.decals) p.decals.visible = next === RENDER_DETAIL_FULL
    if (p.deadPanels) p.deadPanels.visible = next === RENDER_DETAIL_FULL
    if (p.leaves) p.leaves.visible = !shell
    if (p.veneer) p.veneer.visible = !shell
    if (p.hardware) p.hardware.visible = next === RENDER_DETAIL_FULL
    if (p.glass) p.glass.visible = !shell
    if (p.furniture) p.furniture.visible = !shell

    // These references are explicit rather than inferred from child order so
    // a future mesh batch cannot accidentally enter an LOD tier.
    if (p.floor) p.floor.visible = true
    if (p.ceiling) p.ceiling.visible = true
    if (p.walls) p.walls.visible = true
    if (p.stairs) p.stairs.visible = true
    if (p.signs) p.signs.visible = true
    if (p.litPanels) p.litPanels.visible = true
    if (p.exit) p.exit.visible = true

    this.renderDetail = next
    return true
  }

  // The fixed prefix includes the plate, handle, hinges and spy-hole.
  // Changing count preserves the full bounds and the original GPU buffers.
  setRoomDigitDetail(cellX, cellZ) {
    const metal = this.renderParts?.hardware
    const fixed = metal?.userData?.fixedHardware
    if (fixed == null) return false
    const near = cellX == null || roomDigitsForChunk(cellX, cellZ, this.cx, this.cz)
    const count = near ? metal.instanceMatrix.count : fixed
    if (metal.count === count) return false
    metal.count = count
    return true
  }

  // Swap the detail batches between the bevelled and the sharp unit cube
  // (renderDetail.js BEVEL_DETAIL_RING). Both are the same unit box to every
  // bound and instance transform, so only the triangle count changes.
  setBevelDetail(on) {
    const next = on !== false
    if (next === this.bevelDetail) return false
    this.bevelDetail = next
    this._swapDetailGeometry(Object.values(this.renderParts ?? {}))
    return true
  }

  _swapDetailGeometry(parts) {
    const { detailUnit, detailUnitSharp } = this._geom
    if (!detailUnit || !detailUnitSharp) return
    const [from, to] = this.bevelDetail ? [detailUnitSharp, detailUnit] : [detailUnit, detailUnitSharp]
    for (const part of parts) {
      part?.traverse((object) => {
        if (object.geometry === from && !object.userData.keepGeometry) object.geometry = to
      })
    }
  }

  // Rebuild only the furniture batch in place — called by ChunkManager when
  // the Blender model library finishes loading, swapping box-builder batches
  // for instanced GLBs without touching generation or the other batches.
  refreshFurniture(models = this._models) {
    this._models = models
    this.furnitureModelCount = modelCount(models)
    const oldPart = this.renderParts?.furniture
    const nextPart = buildFurniturePart(this.data, this._geom, this._materials, this._models)
    disposeFurniturePart(oldPart) // also detaches from this.group
    if (nextPart) {
      nextPart.visible = this.renderDetail !== RENDER_DETAIL_SHELL
      this._swapDetailGeometry([nextPart]) // fallback boxes follow the chunk's bevel tier
      this.group.add(nextPart)
      // mount() froze this subtree's auto matrix composition; a late swap-in
      // composes its world matrix once, then freezes the same way.
      nextPart.updateWorldMatrix(true, true)
      nextPart.traverse((object) => {
        object.matrixAutoUpdate = false
        object.matrixWorldAutoUpdate = false
      })
    }
    this.renderParts = Object.freeze({ ...this.renderParts, furniture: nextPart })
  }

  // Chunk geometry is immutable after construction. Attach first so the
  // cached world matrices include the complete parent chain, then disable
  // Three's local composition and world-matrix multiplication for this static
  // subtree. Visibility changes remain valid because they do not touch
  // transforms.
  mount(parent) {
    parent.add(this.group)
    this.group.updateWorldMatrix(true, true)
    this.group.traverse((object) => {
      object.matrixAutoUpdate = false
      object.matrixWorldAutoUpdate = false
    })
  }

  _registerStructureAperture(seed, config) {
    const structure = this.data.structure
    const slice = this.data.structureUp
    if (!structure || !slice) return

    const validated = validatedRuntimeStructure(
      seed,
      config,
      structure,
      this.cy
    )
    if (!validated) return
    const { adapter, ownership } = validated
    if (!adapter.validateSlice(slice, structure, { ownership }).ok) return

    const localRegions = structureApertureRegions(
      adapter,
      slice,
      structure,
      this.cx,
      this.cy,
      this.cz,
      config
    )
    if (!Array.isArray(localRegions) || localRegions.length === 0) return
    const regions = localRegions.map((region) =>
      worldApertureRegion(region, this.cx, this.cz)
    )
    const minX = Math.min(...regions.map((region) => region.minX))
    const maxX = Math.max(...regions.map((region) => region.maxX))
    const minZ = Math.min(...regions.map((region) => region.minZ))
    const maxZ = Math.max(...regions.map((region) => region.maxZ))

    this.apertures.push({
      kind: 'multilevel',
      id: slice.id,
      centerX: (minX + maxX) / 2,
      centerZ: (minZ + maxZ) / 2,
      minX,
      maxX,
      minZ,
      maxZ,
      regions,
      lowerCy: slice.lowerCy,
      baseCy: slice.baseCy,
      topCy: slice.topCy,
      structureKind: slice.kind,
    })
  }

  dispose() {
    // _mesh.dispose() only knows the build-time furniture part; after a model
    // upgrade the live batch is a different node whose instance buffers would
    // otherwise never be released.
    disposeFurniturePart(this.renderParts?.furniture)
    this._mesh?.dispose()
  }
}
