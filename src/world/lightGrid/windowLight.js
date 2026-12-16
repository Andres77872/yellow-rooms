import { CHUNK } from '../constants.js'
import { GLASS_FROSTED } from '../glassKinds.js'
import { GLAZING_BAR, GLAZING_BLIND, windowGlazing } from '../glazing.js'
import { EDGE_OPEN, EDGE_WINDOW, FLAG_COLUMN, FLAG_LAMP, FLAG_PIER, GRID_H, texelIndex, texelX, texelY } from './gridSpec.js'

// The second lamp plane describes real openings. R/G hold two 4-bit lamp
// references per west/north pane (low nibble seen from the positive side).
// B is joinery + frost, three bits per axis. A is the optional orientation
// of a real downlight facing a gallery. References only light dust on glass.
// Surface and air visibility follow each actual light ray through the grid.
export function recordPane(rec, axis, lx, lz) {
  const west = axis === 0
  const { kind, tone } = windowGlazing(rec.data, west ? 'v' : 'h', west ? lx : lz, west ? lz : lx)
  const x = rec.cx * CHUNK + lx
  const z = rec.cz * CHUNK + lz
  rec.panes.push({
    axis,
    line: west ? x : z,
    along: west ? z : x,
    type: (tone === GLAZING_BLIND ? 2 : tone === GLAZING_BAR ? 1 : 0) | (kind === GLASS_FROSTED ? 4 : 0),
    address: texelIndex(x, z, rec.cy) * 4 + axis,
  })
}

// Only a loaded, unobstructed rectangle can supply the glass glint.
// An extra partition or a pillar anywhere in the box rejects it.
function clear(grid, cy, x0, z0, x1, z1) {
  const left = Math.min(x0, x1)
  const top = Math.min(z0, z1)
  const right = Math.max(x0, x1)
  const bottom = Math.max(z0, z1)
  for (let z = top; z <= bottom; z++) {
    for (let x = left; x <= right; x++) {
      const t = grid._texel(x, z, cy)
      if (t === -1) return false
      const e = t * 4
      if (grid.edge[e + 2] & (FLAG_COLUMN | FLAG_PIER)) return false
      if (x > left && grid.edge[e] !== EDGE_OPEN) return false
      if (z > top && grid.edge[e + 1] !== EDGE_OPEN) return false
    }
  }
  return true
}

function source(grid, cy, { axis, line, along }, step) {
  const first = line - (step < 0 ? 1 : 0)
  let best = Infinity
  let ref = 0
  for (let row = 0; row <= 2; row++) {
    const across = first + row * step
    for (let offset = -2; offset <= 2; offset++) {
      const d2 = (row + 0.5) ** 2 + offset ** 2
      if (d2 >= best) continue
      const x = axis ? along + offset : across
      const z = axis ? across : along + offset
      const t = grid._texel(x, z, cy)
      if (t < 0 || !(grid.edge[t * 4 + 2] & FLAG_LAMP)) continue
      if (!clear(grid, cy, axis ? along : first, axis ? first : along, x, z)) continue
      ref = 1 + 5 * row + offset + 2
      best = d2
    }
  }
  return ref
}

// Aim the extra side lobe of a gallery fixture at an actual window 1.5
// cells away. Reject the near row (a tube almost above the pane only
// reaches its lintel), intervening walls, columns and nonresident cells.
// Fixed tie order is independent of the order chunks arrived.
const DIRECTIONS = [[1, 0], [-1, 0], [0, 1], [0, -1]]

function aim(grid, { lx: x, lz: z, ly: cy }) {
  for (let i = 0; i < DIRECTIONS.length; i++) {
    const [dx, dz] = DIRECTIONS[i]
    const across = grid._texel(x + 2 * dx, z + 2 * dz, cy)
    if (across < 0) continue
    const t = dx + dz > 0 ? across : grid._texel(x + dx, z + dz, cy)
    if (t < 0 || grid.edge[t * 4 + (dx ? 0 : 1)] !== EDGE_WINDOW) continue
    if (clear(grid, cy, x, z, x + dx, z + dz)) return i + 1
  }
  return 0
}

function dirtyPlane(grid, rec) {
  grid._pushDirty('lamp', texelX(rec.cx * CHUNK), texelY(rec.cz * CHUNK, rec.cy) + GRID_H, CHUNK, CHUNK)
}

export function clearWindowPlane(grid, rec) {
  if (!rec.panes.length && !rec.aimed) return
  for (const p of rec.panes) {
    grid.windows[p.address] = 0
    grid.windows[p.address + 2 - p.axis] = 0
  }
  for (const f of rec.fixtures) grid.windows[f.e + 3] = 0
  rec.aimed = false
  dirtyPlane(grid, rec)
}

// A resident change can only affect panes in the one-chunk halo.
export function invalidateWindows(grid, rec) {
  for (let z = rec.cz - 1; z <= rec.cz + 1; z++) {
    for (let x = rec.cx - 1; x <= rec.cx + 1; x++) {
      const near = grid._recordAt(x * CHUNK, z * CHUNK, rec.cy)
      if (near && (near.panes.length || near.aimed || (rec.panes.length && near.fixtures.length))) {
        grid._windowDirty.add(near)
        if (near.panes.length && rec.fixtures.length && grid._slots.get(rec.oi) === rec) grid._windowDirty.add(rec)
      }
    }
  }
}

export function flushWindows(grid) {
  for (const rec of grid._windowDirty) {
    let changed = false
    for (const p of rec.panes) {
      const refs = source(grid, rec.cy, p, -1) | (source(grid, rec.cy, p, 1) << 4)
      const index = p.address + 2 - p.axis
      const shift = 3 * p.axis
      const style = (grid.windows[index] & ~(7 << shift)) | (p.type << shift)
      if (grid.windows[p.address] !== refs || grid.windows[index] !== style) {
        grid.windows[p.address] = refs
        grid.windows[index] = style
        changed = true
      }
    }
    rec.aimed = false
    for (const f of rec.fixtures) {
      const direction = aim(grid, f)
      if (direction) rec.aimed = true
      if (grid.windows[f.e + 3] === direction) continue
      grid.windows[f.e + 3] = direction
      changed = true
    }
    if (changed) dirtyPlane(grid, rec)
  }
  grid._windowDirty.clear()
}
