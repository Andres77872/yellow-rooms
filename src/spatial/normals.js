// Vertex normals for the merged triangle batches. The generator's worker
// runs this once per level, so the main thread never touches a vertex.

// Points closer than half a millimetre are the same point. The seam of a
// closed ring differs only by the rounding of a full turn.
const GRID = 2048

// A sixteen-sided post turns 0.39 rad per facet and should look round. An
// octagon turns 0.79 and should not.
export const SHARPEST = Math.cos(0.6)

// Metres a facet may rise out of its neighbour's plane. A curved wall stays
// well below this at any radius we tessellate. Two long roof pitches or the
// halves of a bent corridor exceed it even when they meet at a slight angle.
export const RISE = 0.3

// Average the faces around each point that approximate one curved surface.
// Finishes alternate along the same vault, so weld across batches. Moving
// assemblies keep their own points.
export function smoothNormals(batches) {
  const groups = new Map()
  for (const batch of batches) {
    if (batch.normal) continue
    if (!groups.has(batch.group)) groups.set(batch.group, [])
    groups.get(batch.group).push(batch)
  }
  for (const list of groups.values()) weld(list)
}

function weld(batches) {
  const count = batches.reduce((n, { position }) => n + position.length / 3, 0)
  const p = new Float32Array(count * 3)
  let cursor = 0
  for (const { position } of batches) {
    p.set(position, cursor)
    cursor += position.length
  }
  const { normal, weight, reach } = facets(p, count)
  const next = rings(p, count)
  const smooth = new Int16Array(count * 3)
  const seen = new Uint8Array(count)
  const store = (corner, x, y, z) => {
    const k = 32767 / (Math.sqrt(x * x + y * y + z * z) || 1),
      v = corner * 3
    smooth[v] = Math.round(x * k)
    smooth[v + 1] = Math.round(y * k)
    smooth[v + 2] = Math.round(z * k)
  }
  // Height of a face above the plane of another through the same point.
  const rise = (face, plane) => {
    const x = normal[plane],
      y = normal[plane + 1],
      z = normal[plane + 2],
      v = face * 3
    const a = p[v] * x + p[v + 1] * y + p[v + 2] * z,
      b = p[v + 3] * x + p[v + 4] * y + p[v + 5] * z,
      c = p[v + 6] * x + p[v + 7] * y + p[v + 8] * z
    return Math.max(a, b, c) - Math.min(a, b, c)
  }
  // Visit each point once. Its faces lie far apart in the batch, so copy
  // them side by side before comparing every pair.
  let room = 64
  let corners = new Int32Array(room),
    around = new Float64Array(room * 5)
  for (let start = 0; start < count; start++) {
    if (seen[start]) continue
    let n = 0
    for (let i = start; !seen[i]; i = next[i]) {
      if (n === room) {
        room *= 2
        const c = new Int32Array(room),
          f = new Float64Array(room * 5)
        c.set(corners)
        f.set(around)
        corners = c
        around = f
      }
      const face = i - (i % 3)
      seen[i] = 1
      corners[n] = i
      around[n * 5] = normal[face]
      around[n * 5 + 1] = normal[face + 1]
      around[n * 5 + 2] = normal[face + 2]
      around[n * 5 + 3] = weight[i]
      around[n * 5 + 4] = reach[face / 3]
      n++
    }
    for (let i = 0; i < n; i++) {
      const a = around[i * 5],
        b = around[i * 5 + 1],
        c = around[i * 5 + 2],
        size = around[i * 5 + 4]
      let x = 0,
        y = 0,
        z = 0
      for (let j = 0; j < n; j++) {
        const u = around[j * 5],
          v = around[j * 5 + 1],
          w = around[j * 5 + 2]
        const cos = a * u + b * v + c * w
        if (cos < SHARPEST) continue
        // A facet cannot rise further than its longest edge allows. That
        // settles nearly every pair without reading its corners again.
        if (Math.min(size, around[j * 5 + 4]) * (1 - cos * cos) > RISE * RISE) {
          const own = corners[i] - (corners[i] % 3),
            other = corners[j] - (corners[j] % 3)
          if (Math.min(rise(own, other), rise(other, own)) > RISE) continue
        }
        const share = around[j * 5 + 3]
        x += u * share
        y += v * share
        z += w * share
      }
      store(corners[i], x, y, z)
    }
  }
  cursor = 0
  for (const batch of batches) {
    batch.normal = smooth.slice(cursor, cursor + batch.position.length)
    cursor += batch.position.length
  }
}

// Unit normal per face, stored at the index of its first corner, the square
// of its longest edge, and the say of each corner in an average. Area keeps a
// broad panel flat beside its own bevel. The angle makes the result
// independent of the quad's diagonal.
function facets(p, count) {
  const normal = new Float32Array(count),
    weight = new Float32Array(count),
    reach = new Float32Array(count / 3)
  for (let i = 0; i < count; i += 3) {
    const v = i * 3
    const ux = p[v + 3] - p[v],
      uy = p[v + 4] - p[v + 1],
      uz = p[v + 5] - p[v + 2]
    const wx = p[v + 6] - p[v],
      wy = p[v + 7] - p[v + 1],
      wz = p[v + 8] - p[v + 2]
    const x = uy * wz - uz * wy,
      y = uz * wx - ux * wz,
      z = ux * wy - uy * wx
    const area = Math.sqrt(x * x + y * y + z * z)
    if (!area) continue
    normal[i] = x / area
    normal[i + 1] = y / area
    normal[i + 2] = z / area
    const uu = ux * ux + uy * uy + uz * uz,
      uw = ux * wx + uy * wy + uz * wz,
      ww = wx * wx + wy * wy + wz * wz
    reach[i / 3] = Math.max(uu, ww, uu + ww - 2 * uw)
    const first = Math.atan2(area, uw),
      second = Math.atan2(area, uu - uw)
    weight[i] = first * area
    weight[i + 1] = second * area
    weight[i + 2] = (Math.PI - first - second) * area
  }
  return { normal, weight, reach }
}

// Link the corners that meet at a point into a closed ring.
function rings(p, count) {
  let size = 1024
  while (size < count * 1.5) size *= 2
  const q = new Int32Array(count * 3)
  for (let i = 0; i < q.length; i++) q[i] = Math.round(p[i] * GRID)
  const slots = new Int32Array(size).fill(-1),
    next = new Int32Array(count)
  for (let i = 0; i < count; i++) {
    const x = q[i * 3],
      y = q[i * 3 + 1],
      z = q[i * 3 + 2]
    let slot = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)
    slot = (slot ^ (slot >>> 15)) & (size - 1)
    next[i] = i
    for (;;) {
      const held = slots[slot]
      if (held < 0) {
        slots[slot] = i
        break
      }
      if (q[held * 3] === x && q[held * 3 + 1] === y && q[held * 3 + 2] === z) {
        next[i] = next[held]
        next[held] = i
        break
      }
      slot = (slot + 1) & (size - 1)
    }
  }
  return next
}
