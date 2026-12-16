// Horizontal finish with optional rectangular penetrations. The cut is
// present in the visible surface, support mesh and occlusion queries.
export function slab(b, mat, y, x0, x1, z0, z1, holes = [], kind = 'floor') {
  if (x1 <= x0 || z1 <= z0) return
  const fill = (x, w, z, d) => {
    if (w - x < 1e-5 || d - z < 1e-5) return
    b.quad(mat, [x, y, z], [w, y, z], [w, y, d], [x, y, d], kind, [
      [x, z],
      [w, z],
      [w, d],
      [x, d],
    ])
  }
  const cuts = holes.filter(([a, c, d, e]) => a < x1 && c > x0 && d < z1 && e > z0)
  if (!cuts.length) return fill(x0, x1, z0, z1)
  const xs = [x0, ...cuts.flatMap(([a, c]) => [a, c]).filter((x) => x > x0 && x < x1), x1].sort(
    (a, c) => a - c,
  )
  const ordered = cuts.sort((a, c) => a[2] - c[2])
  for (let i = 1; i < xs.length; i++) {
    const a = xs[i - 1],
      c = xs[i]
    let z = z0
    for (const [left, right, front, back] of ordered) {
      if (left >= c || right <= a) continue
      fill(a, c, z, front)
      z = Math.max(z, back)
    }
    fill(a, c, z, z1)
  }
}
