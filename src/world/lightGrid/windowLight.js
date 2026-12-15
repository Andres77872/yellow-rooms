import { CHUNK } from '../constants.js'
import { GLASS_FROSTED } from '../glassKinds.js'
import { GLAZING_BAR, GLAZING_BLIND, windowGlazing } from '../glazing.js'
import { EDGE_OPEN, FLAG_COLUMN, FLAG_LAMP, FLAG_PIER, GRID_H, GRID_W, texelIndex, texelX, texelY } from './gridSpec.js'

// Cosmetic transmission for the renderer. The second RGBA8 plane of the
// lamp atlas gives both the pane at a hit and the panes reachable from a
// receiver. Nothing here feeds the list bake, GI or the Stalker's lightAt.
//
// R/G: west/north pane, low 2 bits = joinery, then 3 bits per side of
// incident light. B/A: one visible plane on each axis. The low five bits
// select its reachable panes along [-2,+2], bit 5 means the negative side
// and bit 6 the second row. Bit 7 requests a precise column shadow.
export function recordPane(rec, axis, lx, lz) {
  const west = axis === 0
  const { kind, tone } = windowGlazing(rec.data, west ? 'v' : 'h', west ? lx : lz, west ? lz : lx)
  const x = rec.cx * CHUNK + lx
  const z = rec.cz * CHUNK + lz
  rec.panes.push({
    axis,
    line: west ? x : z,
    along: west ? z : x,
    type: kind === GLASS_FROSTED ? 3 : tone === GLAZING_BLIND ? 2 : tone === GLAZING_BAR ? 1 : 0,
    address: texelIndex(x, z, rec.cy) * 4 + axis,
  })
}

// Conservative visibility. Both cells and all intervening edges must be
// present and open. A doorway or second glazed wall stops this accent;
// ordinary light can still reach it through the regular grid solver.
function pathFlags(grid, cy, x0, z0, x1, z1) {
  const left = Math.min(x0, x1)
  const top = Math.min(z0, z1)
  const right = Math.max(x0, x1)
  const bottom = Math.max(z0, z1)
  let path = 1
  for (let z = top; z <= bottom; z++) {
    for (let x = left; x <= right; x++) {
      const t = grid._texel(x, z, cy)
      if (t === -1) return 0
      const e = t * 4
      if (grid.edge[e + 2] & (FLAG_COLUMN | FLAG_PIER)) path |= 128
      if (x > left && grid.edge[e] !== EDGE_OPEN) return 0
      if (z > top && grid.edge[e + 1] !== EDGE_OPEN) return 0
    }
  }
  return path
}

// A small baked proxy for the brightness of the room behind the pane.
// Only lit fixtures count. Use the strongest path, so a run of adjacent
// tubes can't multiply the exposure or flicker the entire gallery.
function incident(grid, cy, { axis, line, along }, step) {
  const first = line - (step < 0 ? 1 : 0)
  let power = 0
  for (let row = 0; row <= 2; row++) {
    const across = first + row * step
    for (let offset = -3; offset <= 3; offset++) {
      const weight = 7 - Math.max(row, Math.abs(offset))
      if (weight <= power) continue
      const x = axis ? along + offset : across
      const z = axis ? across : along + offset
      const t = grid._texel(x, z, cy)
      if (t < 0 || !(grid.edge[t * 4 + 2] & FLAG_LAMP)) continue
      if (pathFlags(grid, cy, axis ? along : first, axis ? first : along, x, z) === 1) power = weight
    }
  }
  return power
}

function scatter(grid, rec, pane, negative) {
  const { axis, line, along } = pane
  const x0 = rec.cx * CHUNK
  const z0 = rec.cz * CHUNK
  const first = negative ? line - 1 : line
  for (let row = 0; row <= 1; row++) {
    const across = first + (negative ? -row : row)
    for (let offset = -2; offset <= 2; offset++) {
      const x = axis ? along - offset : across
      const z = axis ? across : along - offset
      if (x < x0 || x >= x0 + CHUNK || z < z0 || z >= z0 + CHUNK) continue
      const path = pathFlags(grid, rec.cy, axis ? along : first, axis ? first : along, x, z)
      if (!path) continue
      const i = texelIndex(x, z, rec.cy) * 4 + 2 + axis
      const code = (row << 6) | (negative ? 32 : 0)
      const old = grid.windows[i]
      // Nearest plane wins. Break ties by side, never by load order.
      if (old && (old & 96) < code) continue
      grid.windows[i] = code | ((old & 96) === code ? old : 0) | (path & 128) | (1 << (offset + 2))
      rec.hasWindowData = true
    }
  }
}

function dirtyPlane(grid, rec) {
  grid._pushDirty('lamp', texelX(rec.cx * CHUNK), texelY(rec.cz * CHUNK, rec.cy) + GRID_H, CHUNK, CHUNK)
}

export function clearWindowPlane(grid, rec) {
  if (!rec.hasWindowData) return
  const start = texelIndex(rec.cx * CHUNK, rec.cz * CHUNK, rec.cy) * 4
  for (let z = 0; z < CHUNK; z++) {
    const i = start + z * GRID_W * 4
    grid.windows.fill(0, i, i + CHUNK * 4)
  }
  rec.hasWindowData = false
  dirtyPlane(grid, rec)
}

function neighbors(grid, rec, visit) {
  for (let z = rec.cz - 1; z <= rec.cz + 1; z++) {
    for (let x = rec.cx - 1; x <= rec.cx + 1; x++) {
      const near = grid._recordAt(x * CHUNK, z * CHUNK, rec.cy)
      if (near) visit(near)
    }
  }
}

// Even the longest path (fixture -> pane -> receiver) fits in a one-chunk
// halo. Coalesce the spawn ring and streaming changes until the next upload.
export function invalidateWindows(grid, rec) {
  neighbors(grid, rec, (near) => grid._windowDirty.add(near))
}

export function flushWindows(grid) {
  const pending = grid._windowDirty
  if (!pending.size) return
  for (const rec of pending) {
    rec.windowWasDirty = rec.hasWindowData
    clearWindowPlane(grid, rec)
    for (const p of rec.panes) {
      grid.windows[p.address] = p.type | (incident(grid, rec.cy, p, -1) << 2) | (incident(grid, rec.cy, p, 1) << 5)
      rec.hasWindowData = true
    }
  }
  // Finish all source descriptors first, including those across a seam.
  for (const rec of pending) {
    neighbors(grid, rec, (near) => {
      for (const p of near.panes) {
        const light = grid.windows[p.address]
        if (light & 28) scatter(grid, rec, p, false)
        if (light & 224) scatter(grid, rec, p, true)
      }
    })
    if (!rec.windowWasDirty && rec.hasWindowData) dirtyPlane(grid, rec)
  }
  pending.clear()
}
