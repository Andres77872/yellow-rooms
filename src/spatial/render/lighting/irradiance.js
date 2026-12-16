import { Color, Vector3 } from 'three'
import { cellIndex } from './clusters.js'
import { visibleFrom } from './visibility.js'

import { reflectance } from './reflectance.js'

export function probeLayout(grid, quality, limit = 512) {
  const length = grid.size.map((s) => s * grid.step)
  const max =
    { low: 220000, medium: 420000, high: 790000, ultra: 1400000, cinematic: 2100000 }[quality] ?? 790000
  let spacing = { low: 1.6, medium: 1.25, high: 1, ultra: 0.81, cinematic: 0.68 }[quality] ?? 1
  // Keep several samples between the slab and the soffit even in a
  // wide outdoor volume. The total count and the largest axis are bounded.
  for (;;) {
    const step = [spacing, Math.max(length[1] / (limit - 3), Math.min(1.05, spacing * 0.81)), spacing]
    const dims = length.map((x, i) => Math.ceil(x / step[i]) + 2)
    const n = dims[0] * dims[1] * dims[2]
    if (n <= max && Math.max(...dims) <= limit) {
      const origin = grid.origin.map((x, i) => x - step[i] * 0.5)
      return { dims, origin, step, n }
    }
    spacing *= 1.12
  }
}

// Rasterise each triangle onto the three sets of axis-aligned probe links.
// The surface separates its two neighbouring probes even if the partition
// is thinner than the probe spacing. Preserve openings and compound levels.
export function cutLinks({ dims, origin, step, n }, bodies, palette) {
  const stride = [1, dims[0], dims[0] * dims[1]]
  const walls = new Uint16Array(n * 6)
  const tri = new Float64Array(9)
  for (const body of bodies) {
    const p = body.position
    for (let start = 0; start < p.length; start += 9) {
      const mat = (body.finish?.[start / 9] ?? 0) + 1
      if (!palette[mat]) continue
      for (let a = 0; a < 9; a++) tri[a] = (p[start + a] - origin[a % 3]) / step[a % 3]
      for (let axis = 0; axis < 3; axis++) {
        const u = (axis + 1) % 3,
          v = (axis + 2) % 3
        const a = tri[u],
          b = tri[v],
          c = tri[axis]
        const x0 = Math.max(0, Math.ceil(Math.min(a, tri[u + 3], tri[u + 6])))
        const x1 = Math.min(dims[u] - 1, Math.floor(Math.max(a, tri[u + 3], tri[u + 6])))
        if (x0 > x1) continue
        const y0 = Math.max(0, Math.ceil(Math.min(b, tri[v + 3], tri[v + 6])))
        const y1 = Math.min(dims[v] - 1, Math.floor(Math.max(b, tri[v + 3], tri[v + 6])))
        if (y0 > y1) continue
        const abx = tri[u + 3] - a,
          aby = tri[v + 3] - b,
          acx = tri[u + 6] - a,
          acy = tri[v + 6] - b
        const det = abx * acy - acx * aby
        if (Math.abs(det) < 1e-10) continue
        for (let j = y0; j <= y1; j++)
          for (let i = x0; i <= x1; i++) {
            const s = ((i - a) * acy - (j - b) * acx) / det,
              t = ((j - b) * abx - (i - a) * aby) / det
            if (s < -1e-7 || t < -1e-7 || s + t > 1.0000001) continue
            const k = Math.floor(c + (tri[axis + 3] - c) * s + (tri[axis + 6] - c) * t)
            if (k < 0 || k >= dims[axis] - 1) continue
            const idx = i * stride[u] + j * stride[v] + k * stride[axis]
            walls[idx * 6 + axis * 2] = mat
            walls[(idx + stride[axis]) * 6 + axis * 2 + 1] = mat
          }
      }
    }
  }
  return walls
}

// Follow the sun through the same cut links used for diffusion. This
// is a low-frequency visibility query for indirect energy, independent
// of the viewer's cascade maps. It reaches under awnings from the side.
export function skyRay({ dims, step }, walls, axis) {
  const [nx, ny, nz] = dims
  const increments = axis.map((v, i) => (Math.abs(v) < 1e-9 ? Infinity : step[i] / Math.abs(v)))
  const dirs = axis.map((v, i) => 2 * i + Number(v < 0))
  const stride = [1, nx, nx * ny]
  if (increments.every((x) => !Number.isFinite(x))) return () => false
  const [dx, dy, dz] = increments,
    [a, b, c] = dirs
  const [sx, sy, sz] = axis.map(Math.sign)
  const endX = sx > 0 ? nx : -1,
    endY = sy > 0 ? ny : -1,
    endZ = sz > 0 ? nz : -1
  const ix = stride[0] * sx,
    iy = stride[1] * sy,
    iz = stride[2] * sz
  return (i, j, k, index) => {
    let u = 0.5 * dx,
      v = 0.5 * dy,
      w = 0.5 * dz
    while (i !== endX && j !== endY && k !== endZ) {
      if (u < v && u < w) {
        if (walls[6 * index + a]) return false
        u += dx
        i += sx
        index += ix
      } else if (v < w) {
        if (walls[6 * index + b]) return false
        v += dy
        j += sy
        index += iy
      } else {
        if (walls[6 * index + c]) return false
        w += dz
        k += sz
        index += iz
      }
    }
    return true
  }
}

// Irradiance incident on an air-facing boundary. Cosine-weight the flux
// against the actual occupied sides of this probe, then return their RGB
// reflectance. A ceiling fluorescent cannot light the room above it.
function inject(lattice, walls, palette, grid, atlas, emitters, stop, climate) {
  const { origin, step, dims, n } = lattice,
    [nx, ny, nz] = dims
  const energy = new Float32Array(4 * n),
    indices = grid.indices
  const daylight = !!climate.sun
  const skylight = new Color(climate.ambient).multiplyScalar(0.38 * (climate.intensity ?? 1))
  const sun = new Color(climate.sun ?? 0).multiplyScalar(0.24 * (climate.sunPower ?? 1))
  const axis = new Vector3(...(climate.direction ?? [1, 2, -1])).normalize().toArray()
  const solar = daylight ? skyRay(lattice, walls, axis) : null
  const [sx, sy, sz] = axis
  for (let k = 0; k < nz; k++)
    for (let i = 0; i < nx; i++) {
      const x = origin[0] + i * step[0],
        z = origin[2] + k * step[2]
      let sky = daylight ? 1 : 0
      for (let j = ny - 1; j >= 0; j--) {
        const idx = i + nx * (j + ny * k),
          w = idx * 6,
          out = idx * 4
        if (walls[w + 2]) sky = 0
        energy[out + 3] = sky
        const px = walls[w],
          mx = walls[w + 1],
          py = walls[w + 2],
          my = walls[w + 3],
          pz = walls[w + 4],
          mz = walls[w + 5]
        if (!(px || mx || py || my || pz || mz)) continue
        const y = origin[1] + j * step[1]
        const cell = cellIndex(grid, x, y, z)
        if (cell < 0) continue
        let r = 0,
          g = 0,
          b = 0
        for (let a = indices[cell]; a < indices[cell + 1]; a++) {
          const id = indices[a]
          const l = emitters[id]
          if (!l.enabled) continue
          const dx = x - l.x,
            dy = y - l.y,
            dz = z - l.z,
            dd = dx * dx + dy * dy + dz * dz
          if (dd >= l.r2) continue
          const ax = dx > 0 ? px : mx,
            ay = dy > 0 ? py : my,
            az = dz > 0 ? pz : mz
          if (!(ax || ay || az) || !visibleFrom(atlas, id, stop, dx, dy, dz, l.radius)) continue
          const inv = 1 / Math.sqrt(dd + 0.08)
          const weight = 1 - dd / l.r2
          let angular = 1 - l.down * (1 - Math.max(0, -dy * inv))
          if (l.direction) {
            const [lx, ly, lz] = l.direction
            const cosine = (lx * dx + ly * dy + lz * dz) * inv
            const factor = Math.max(0, Math.min(1, (cosine - l.cutoff) / (0.51 * (1 - l.cutoff))))
            angular *= factor * factor * (3 - 2 * factor)
          }
          const irradiance = (angular * l.power * weight * weight) / (Math.max(0.24, dd) + 0.55)
          const power = inv * Math.min(5, irradiance / Math.PI)
          const f = palette[ax],
            h = palette[ay],
            t = palette[az]
          const axw = power * Math.abs(dx),
            ayw = power * Math.abs(dy),
            azw = power * Math.abs(dz)
          r += l.r * (f[0] * axw + h[0] * ayw + t[0] * azw)
          g += l.g * (f[1] * axw + h[1] * ayw + t[1] * azw)
          b += l.b * (f[2] * axw + h[2] * ayw + t[2] * azw)
        }
        if (sky && my) {
          const albedo = palette[my]
          r += albedo[0] * skylight.r
          g += albedo[1] * skylight.g
          b += albedo[2] * skylight.b
        }
        if (solar) {
          const ax = sx > 0 ? mx : px,
            ay = sy > 0 ? my : py,
            az = sz > 0 ? mz : pz
          if ((ax || ay || az) && solar(i, j, k, idx)) {
            const f = palette[ax],
              h = palette[ay],
              t = palette[az]
            r += sun.r * (Math.abs(sx) * f[0] + Math.abs(sy) * h[0] + Math.abs(sz) * t[0])
            g += sun.g * (Math.abs(sx) * f[1] + Math.abs(sy) * h[1] + Math.abs(sz) * t[1])
            b += sun.b * (Math.abs(sx) * f[2] + Math.abs(sy) * h[2] + Math.abs(sz) * t[2])
          }
        }
        energy[out] = Math.min(2.5, r)
        energy[out + 1] = Math.min(2.5, g)
        energy[out + 2] = Math.min(2.5, b)
      }
    }
  return energy
}

export function diffuse(lattice, walls, energy, passes) {
  const {
    n,
    dims: [nx, ny],
  } = lattice
  const offsets = [4, -4, nx * 4, -nx * 4, nx * ny * 4, -nx * ny * 4]
  let read = energy.slice(),
    write = new Float32Array(n * 4)
  const last = n - nx * ny
  for (let pass = 0; pass < passes; pass++) {
    for (let index = nx * ny; index < last; index++) {
      const zPlane = index % (nx * ny)
      if (index % nx === 0 || index % nx === nx - 1 || zPlane < nx || zPlane >= nx * (ny - 1)) continue
      const w = index * 6,
        i = index * 4
      let r = 0,
        g = 0,
        b = 0,
        s = 0
      for (let d = 0; d < 6; d++) {
        if (walls[w + d]) continue
        const j = i + offsets[d]
        r += read[j]
        g += read[j + 1]
        b += read[j + 2]
        s += read[j + 3]
      }
      write[i] = energy[i] * 0.5 + r * 0.149
      write[i + 1] = energy[i + 1] * 0.5 + g * 0.149
      write[i + 2] = energy[i + 2] * 0.5 + b * 0.149
      write[i + 3] = Math.min(1, energy[i + 3] * 0.22 + s * 0.141)
    }
    const swap = read
    read = write
    write = swap
  }
  return read
}

export function bakeVolume(world, grid, atlas, states) {
  const { quality, lights, finishes, climate } = world
  const lattice = probeLayout(grid, quality, world.maxVolumeSize)
  const pixels = new Uint8Array(lattice.n * 8)
  const palette = [[0, 0, 0], ...(finishes?.length ? finishes : [{ mat: null }]).map(reflectance)]
  const count = quality === 'low' ? 3 : quality === 'medium' ? 5 : quality === 'cinematic' ? 10 : 7
  for (const [phase, { bodies, positions, directions }] of states.entries()) {
    const links = cutLinks(lattice, bodies, palette)
    const lamps = lights.map((l, i) => {
      const [x, y, z] = positions[i],
        color = new Color(l.color)
      const energy = l.sensor ? 0.25 : l.follow ? 0.18 : 1
      return {
        x,
        y,
        z,
        r: color.r,
        g: color.g,
        b: color.b,
        power: energy * l.power,
        radius: l.radius,
        r2: l.radius * l.radius,
        down: l.down ?? 0,
        direction: directions[i],
        cutoff: l.cutoff ?? 0,
        enabled: !l.circuit || l.circuit === phase + 1,
      }
    })
    const source = inject(lattice, links, palette, grid, atlas, lamps, phase, climate)
    const solution = diffuse(lattice, links, source, count)
    const out = phase * lattice.n * 4
    // Square-root encoding retains chroma and small changes in the shadows.
    for (let j = 0; j < solution.length; j += 4) {
      for (let k = 0; k < 3; k++)
        pixels[out + j + k] = Math.min(255, Math.round(180 * Math.sqrt(solution[j + k])))
      pixels[out + j + 3] = Math.round(solution[j + 3] * 255)
    }
  }
  return { ...lattice, pixels }
}
