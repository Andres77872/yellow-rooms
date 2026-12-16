// Uniform cells in world space work for the main camera, planar mirrors,
// volumetric samples and the CPU simulator. Each cell owns a half-open
// range into a compact list. No camera-dependent limit on the source set.
const maxCells = 524288
const clampIndex = (i, n) => Math.min(n - 1, Math.max(0, Math.floor(i)))
const distance = (x, low, high) => Math.max(0, low - x, x - high)

// An arc of length a cannot move its end farther than a or the full
// diameter. Bound each parent in turn, including transient door motion.
function envelope(light, motions) {
  const lo = light.p.slice(),
    hi = lo.slice()
  for (let g = light.group; g; ) {
    const { parent, roll, spin, delta, pivot = [0, 0, 0] } = motions[g - 1]
    if (roll || spin) {
      const k = roll ? 1 : 2
      const r = (i) => Math.max(Math.abs(lo[i] - pivot[i]), Math.abs(hi[i] - pivot[i]))
      const travel = Math.min(2, Math.abs(roll || spin)) * Math.hypot(r(0), r(k))
      for (const axis of [0, k]) {
        lo[axis] -= travel
        hi[axis] += travel
      }
    }
    if (delta)
      for (let a = 0; a < 3; a++) {
        lo[a] += Math.min(0, delta[a])
        hi[a] += Math.max(0, delta[a])
      }
    g = parent
  }
  return { lo, hi, radius: light.radius }
}

export function clusterGrid(lights, motions) {
  const volumes = lights.map((l) => envelope(l, motions))
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity]
  for (const { lo, hi, radius } of volumes)
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a], lo[a] - radius)
      max[a] = Math.max(max[a], hi[a] + radius)
    }
  if (!lights.length) {
    min.fill(-1)
    max.fill(1)
  }
  const origin = min.map((v) => Math.floor(v - 0.01))
  let size,
    count,
    step = 2.6
  for (;;) {
    size = max.map((v, i) => Math.ceil((v + 0.01 - origin[i]) / step))
    count = size[0] * size[1] * size[2]
    if (count <= maxCells) break
    step *= 1.2
  }
  const lists = new Array(count)
  const [nx, ny] = size
  let entries = 0,
    peak = 0
  for (const [id, { lo, hi, radius }] of volumes.entries()) {
    const a = lo.map((x, i) => clampIndex((x - radius - origin[i]) / step, size[i]))
    const b = hi.map((x, i) => clampIndex((x + radius - origin[i]) / step, size[i]))
    const gap = (i, j) => distance(origin[i] + step * (j + 0.5), lo[i] - step * 0.5, hi[i] + step * 0.5)
    for (let z = a[2]; z <= b[2]; z++) {
      const dz = gap(2, z)
      for (let y = a[1]; y <= b[1]; y++) {
        const remain = radius * radius - dz * dz - gap(1, y) ** 2
        if (remain < 0) continue
        for (let x = a[0]; x <= b[0]; x++) {
          if (gap(0, x) ** 2 > remain) continue
          const i = x + nx * (y + ny * z)
          const list = (lists[i] ??= [])
          peak = Math.max(peak, list.push(id))
          entries++
        }
      }
    }
  }
  let next = count + 1
  const width = 1024
  const indices = new Uint32Array(Math.ceil((next + entries) / width) * width)
  for (let i = 0; i < count; i++) {
    indices[i] = next
    if (lists[i]) {
      indices.set(lists[i], next)
      next += lists[i].length
    }
  }
  indices[count] = next
  return { indices, size, step, origin, width, peak, entries }
}

export function cellIndex({ size, step, origin }, x, y, z) {
  const i = Math.floor((x - origin[0]) / step),
    j = Math.floor((y - origin[1]) / step),
    k = Math.floor((z - origin[2]) / step)
  if (i < 0 || i >= size[0] || j < 0 || j >= size[1] || k < 0 || k >= size[2]) return -1
  return i + size[0] * (j + size[1] * k)
}
