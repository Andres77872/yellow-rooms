import { CELL, CHUNK, cIdx, hIdx, vIdx } from './constants.js'
import { CELL_VOID, CELL_STAIR, PASSAGE_DOOR, PASSAGE_WIDE, WALL_RAIL } from './mapTypes.js'
import { fmix32 } from './core/hash.js'

// One reversible material treatment on an existing boundary. Coordinates
// are chunk-local metres. Never add geometry, collision or an exit marker.
// [pattern, linear RGB, preferred feature]
const PALETTES = {
  office: [1, 0.85, 0.69, 0.33, 'passage'],
  hotel: [2, 0.28, 0.065, 0.05, 'passage'],
  sewer: [3, 0.24, 0.34, 0.30, 'passage'],
  tower: [4, 0.70, 0.76, 0.85, 'drop'],
  lattice: [4, 0.89, 0.58, 0.20, 'drop'],
  stairwell: [4, 0.73, 0.70, 0.50, 'stair'],
  showroom: [5, 0.68, 0.39, 0.16, 'wall'],
  babel: [5, 0.60, 0.32, 0.10, 'wall'],
  poolrooms: [6, 0.035, 0.38, 0.49, 'passage'],
  house: [2, 0.24, 0.14, 0.065, 'passage'],
  playplace: [6, 0.015, 0.10, 0.54, 'wall'],
  nightlot: [7, 0.92, 0.61, 0.27, 'lamp'],
  suburb: [2, 0.40, 0.42, 0.39, 'wall'],
  terminal: [5, 0.06, 0.20, 0.46, 'wall'],
  train: [6, 0.04, 0.25, 0.16, 'passage'],
  theater: [7, 0.82, 0.22, 0.07, 'lamp'],
  funhouse: [8, 0.3, 0.18, 0.4, 'pattern'],
}

export function landmark(data) {
  const palette = PALETTES[data?.mapFamily]
  if (!Array.isArray(palette)) return null
  const [pattern, r, g, b, feature] = palette
  const seed = fmix32(data.worldSeed ^ Math.imul(73, data.cx) ^ Math.imul(7381, data.cz) ^ Math.imul(19, data.cy))
  let choice = null
  let best = Infinity
  const offer = (x, z, dx, dz, weight = 0) => {
    const rank = weight + (fmix32(seed ^ (x * 512 + z * 16 + dx + dz * 4)) >>> 0) / 4294967296
    if (rank >= best) return
    best = rank
    choice = { x: x * CELL, z: z * CELL, dx, dz, pattern, tint: [r, g, b] }
  }
  if (feature === 'lamp') {
    for (const l of data.lamps) if (l.lit) offer(l.lx + 0.5, l.lz + 0.5, 1, 0)
    return choice
  }
  if (feature === 'pattern') {
    offer(CHUNK / 2, CHUNK / 2, 1, 0)
    return choice
  }
  for (let z = 1; z < CHUNK - 1; z++) for (let x = 1; x < CHUNK - 1; x++) {
    const i = cIdx(x, z)
    if (data.cols[i] || data.cellKind[i] === CELL_VOID || data.hasFloorHole(x, z)) continue
    for (const [dx, dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const edge = dx ? vIdx(x + Number(dx > 0), z) : hIdx(x, z + Number(dz > 0))
      const wall = dx ? data.wallV[edge] : data.wallH[edge]
      const passage = dx ? data.passageV[edge] : data.passageH[edge]
      const next = cIdx(x + dx, z + dz)
      const hole = data.hasFloorHole(x + dx, z + dz)
      // A hole hidden behind a solid wall or door is not an exposed edge.
      // A stair approach must be walkable from the marked side.
      const rail = (dx ? data.wallFeatureV : data.wallFeatureH)[edge] === WALL_RAIL
      if (feature === 'drop' && (!hole || (wall && !rail) || data.cellKind[next] === CELL_STAIR)) continue
      if (feature === 'stair' && (wall || data.cellKind[next] !== CELL_STAIR || data.cellKind[i] === CELL_STAIR)) continue
      if (feature === 'wall' && !wall) continue
      if (feature === 'passage' && (wall || hole || data.cols[next] || data.cellKind[next] === CELL_VOID)) continue
      const priority = feature === 'passage' && passage !== PASSAGE_DOOR && passage !== PASSAGE_WIDE ? 1 : 0
      offer(x + 0.5 + dx * 0.5, z + 0.5 + dz * 0.5, dx, dz, priority)
    }
  }
  return choice
}
