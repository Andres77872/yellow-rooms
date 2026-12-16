// Low-frequency visibility for every emitter, including those outside
// the live shadow atlas. The worker rasterises actual triangles, not an
// assumption about walls or storeys. R/G record the two stops separately.
// Depth here is axial (the major cube coordinate), not radial as in the
// higher-resolution live cache.
const near = 0.045

export function visibilityAtlas(count, requested, limit) {
  const columns = Math.max(1, Math.ceil(Math.sqrt(count / 6)))
  const rows = Math.max(1, Math.ceil(count / columns))
  const side = Math.min(requested, Math.floor(limit / Math.max(columns * 6, rows)))
  if (side < 4) throw Error('Visibility atlas exceeds texture size')
  const width = columns * 6 * side,
    height = rows * side
  const pixels = new Uint8Array(2 * width * height)
  pixels.fill(255)
  return { pixels, side, columns, width, height }
}

export function cubeOffset(atlas, id, x, y, z) {
  const { side, columns, width } = atlas
  const a = Math.abs(x),
    b = Math.abs(y),
    c = Math.abs(z)
  let face, u, v
  if (a >= b && a >= c) {
    face = x > 0 ? 0 : 1
    u = (x > 0 ? z : -z) / (a || 1)
    v = y / (a || 1)
  } else if (b >= c) {
    face = y > 0 ? 2 : 3
    u = -x / b
    v = (y > 0 ? -z : z) / b
  } else {
    face = z > 0 ? 4 : 5
    u = (z > 0 ? -x : x) / c
    v = y / c
  }
  const i = Math.max(0, Math.min(side - 1, Math.floor((u + 1) * 0.5 * side)))
  const j = Math.max(0, Math.min(side - 1, Math.floor((v + 1) * 0.5 * side)))
  return 2 * ((Math.floor(id / columns) * side + j) * width + ((id % columns) * 6 + face) * side + i)
}

export function visibleFrom(atlas, id, stop, x, y, z, radius) {
  const depth = atlas.pixels[cubeOffset(atlas, id, x, y, z) + stop]
  return Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) <= ((depth + 1.3) * radius) / 255
}

// Clip only the near plane. The face's pixel rectangle clips the remaining
// four sides. Interpolate reciprocal depth in projected coordinates.
export class CubeRaster {
  constructor(atlas) {
    this.atlas = atlas
    this.input = new Float64Array(12)
    this.clipped = new Float64Array(12)
  }
  triangle(id, stop, radius, ax, ay, az, bx, by, bz, cx, cy, cz) {
    const { width, columns, side } = this.atlas
    this.offset = 2 * (Math.floor(id / columns) * width + (id % columns) * 6) * side + stop
    this.depthScale = 255 / radius
    this.both = stop === 2
    if (this.both) this.offset -= 2
    this.face(0, az, ay, ax, bz, by, bx, cz, cy, cx)
    this.face(1, -az, ay, -ax, -bz, by, -bx, -cz, cy, -cx)
    this.face(2, -ax, -az, ay, -bx, -bz, by, -cx, -cz, cy)
    this.face(3, -ax, az, -ay, -bx, bz, -by, -cx, cz, -cy)
    this.face(4, -ax, ay, az, -bx, by, bz, -cx, cy, cz)
    this.face(5, ax, ay, -az, bx, by, -bz, cx, cy, -cz)
  }
  face(f, ax, ay, az, bx, by, bz, cx, cy, cz) {
    if (
      (az < near && bz < near && cz < near) ||
      (ax > az && bx > bz && cx > cz) ||
      (-ax > az && -bx > bz && -cx > cz) ||
      (ay > az && by > bz && cy > cz) ||
      (-ay > az && -by > bz && -cy > cz)
    )
      return
    const addr = this.offset + 2 * f * this.atlas.side
    if (az >= near && bz >= near && cz >= near) {
      this.fill(addr, ax, ay, az, bx, by, bz, cx, cy, cz)
      return
    }
    const p = this.input,
      q = this.clipped
    p[0] = ax
    p[1] = ay
    p[2] = az
    p[3] = bx
    p[4] = by
    p[5] = bz
    p[6] = cx
    p[7] = cy
    p[8] = cz
    let n = 0
    for (let i = 0, j = 6; i < 9; j = i, i += 3) {
      const z = p[i + 2],
        last = p[j + 2]
      if (z >= near !== last >= near) {
        const t = (near - last) / (z - last)
        q[n++] = p[j] + (p[i] - p[j]) * t
        q[n++] = p[j + 1] + (p[i + 1] - p[j + 1]) * t
        q[n++] = near
      }
      if (z >= near) {
        q[n++] = p[i]
        q[n++] = p[i + 1]
        q[n++] = z
      }
    }
    if (n >= 9) this.fill(addr, q[0], q[1], q[2], q[3], q[4], q[5], q[6], q[7], q[8])
    if (n === 12) this.fill(addr, q[0], q[1], q[2], q[6], q[7], q[8], q[9], q[10], q[11])
  }
  fill(addr, ax, ay, az, bx, by, bz, cx, cy, cz) {
    const { side, width, pixels } = this.atlas,
      scale = side * 0.5,
      bias = scale - 0.5
    az = 1 / az
    bz = 1 / bz
    cz = 1 / cz
    ax = ax * az * scale + bias
    ay = ay * az * scale + bias
    bx = bx * bz * scale + bias
    by = by * bz * scale + bias
    cx = cx * cz * scale + bias
    cy = cy * cz * scale + bias
    const left = Math.max(0, Math.ceil(Math.min(ax, bx, cx))),
      right = Math.min(side - 1, Math.floor(Math.max(ax, bx, cx)))
    const low = Math.max(0, Math.ceil(Math.min(ay, by, cy))),
      high = Math.min(side - 1, Math.floor(Math.max(ay, by, cy)))
    if (left > right || low > high) return
    bx -= ax
    by -= ay
    cx -= ax
    cy -= ay
    const det = bx * cy - cx * by
    if (Math.abs(det) < 1e-9) return
    const du = cy / det,
      dv = -by / det,
      uy = -cx / det,
      vy = bx / det
    const epsilon = 1e-7
    bz -= az
    cz -= az
    for (let j = low; j <= high; j++) {
      let u = (left - ax) * du + (j - ay) * uy
      let v = (left - ax) * dv + (j - ay) * vy
      let idx = addr + (j * width + left) * 2
      for (let i = left; i <= right; i++, u += du, v += dv, idx += 2) {
        if (u < -epsilon || v < -epsilon || u + v > 1 + epsilon) continue
        const depth = Math.round(this.depthScale / (az + bz * u + cz * v))
        if (depth >= 255) continue
        if (depth < pixels[idx]) pixels[idx] = depth
        if (this.both && depth < pixels[idx + 1]) pixels[idx + 1] = depth
      }
    }
  }
}

// For each face of the scene resolve the small list of neighbouring
// emitters. A triangle that crosses a cell boundary visits each light once.
export function rasterGeometry(raster, grid, lights, positions, position, stop, stamp) {
  const { indices, size, origin, step } = grid
  const [nx, ny, nz] = size
  for (let t = 0; t < position.length; t += 9) {
    if (stamp.finishes && stamp.transparent?.[stamp.finishes[t / 9]]) continue
    const x = position[t],
      y = position[t + 1],
      z = position[t + 2]
    const u = position[t + 3],
      v = position[t + 4],
      w = position[t + 5]
    const a = position[t + 6],
      b = position[t + 7],
      c = position[t + 8]
    const lx = Math.min(x, u, a),
      ly = Math.min(y, v, b),
      lz = Math.min(z, w, c)
    const hx = Math.max(x, u, a),
      hy = Math.max(y, v, b),
      hz = Math.max(z, w, c)
    const x0 = Math.max(0, Math.floor((lx - origin[0]) / step))
    const y0 = Math.max(0, Math.floor((ly - origin[1]) / step))
    const z0 = Math.max(0, Math.floor((lz - origin[2]) / step))
    const x1 = Math.min(nx - 1, Math.floor((hx - origin[0]) / step))
    const y1 = Math.min(ny - 1, Math.floor((hy - origin[1]) / step))
    const z1 = Math.min(nz - 1, Math.floor((hz - origin[2]) / step))
    const token = ++stamp.token
    for (let k = z0; k <= z1; k++)
      for (let j = y0; j <= y1; j++)
        for (let i = x0; i <= x1; i++) {
          const cell = i + nx * (j + ny * k)
          for (let s = indices[cell]; s < indices[cell + 1]; s++) {
            const id = indices[s]
            if (stamp.last[id] === token) continue
            stamp.last[id] = token
            const l = lights[id],
              r = l.radius
            // Static source, static mesh: update both ends in one scan.
            if (stop === 2 && l.group) continue
            if (stop === 3 && !l.group) continue
            const p = positions[id],
              dx = p[0],
              dy = p[1],
              dz = p[2]
            if (dx + r < lx || dx - r > hx || dy + r < ly || dy - r > hy || dz + r < lz || dz - r > hz)
              continue
            raster.triangle(
              id,
              stop === 3 ? stamp.phase : stop,
              r,
              x - dx,
              y - dy,
              z - dz,
              u - dx,
              v - dy,
              w - dz,
              a - dx,
              b - dy,
              c - dz,
            )
          }
        }
  }
}
