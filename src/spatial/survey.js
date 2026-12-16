import { Box3, Vector3 } from 'three'
const eye = new Vector3(),
  centre = new Vector3(),
  a = new Vector3(),
  b = new Vector3(),
  c = new Vector3()
const extent = new Vector3(13, 1.4, 13),
  nearby = new Box3()
const vectors = Array.from({ length: 108 }, (_, i) => {
  const angle = (i * 2 * Math.PI) / 108
  return new Vector3(Math.cos(angle), 0, Math.sin(angle))
})
export const MAX_TRACK = 1200

// Keep actual footfalls rather than previous snapshots of moving floors.
// Discontinuous trips (e.g. the House wardrobes) must not draw a false link.
export function record(track, p) {
  const last = track.at(-1)
  if (last && centre.fromArray(last).distanceToSquared(p) < 0.52) return
  if (track.length >= MAX_TRACK) track.shift()
  track.push(p.toArray())
}

export function minimap(canvas, space, player, track) {
  const g = canvas.getContext('2d'),
    n = canvas.width,
    p = player.pos
  g.clearRect(0, 0, n, n)
  g.fillStyle = 'rgba(11,11,9,.72)'
  g.fillRect(0, 0, n, n)
  g.save()
  g.translate(n / 2, n / 2)
  g.rotate(player.yaw)
  g.scale(n / 28, n / 28)
  g.translate(-p.x, -p.z)
  g.save()
  eye.copy(p).y += Math.min(0.81, player.height * 0.59)
  g.beginPath()
  for (const direction of vectors) {
    const r = space.reach(eye, direction, 13)
    g.lineTo(p.x + direction.x * r, p.z + direction.z * r)
  }
  g.closePath()
  g.clip()
  g.fillStyle = '#988b64'
  // Only visit nearby support, never every triangle in the entire building.
  for (const body of space.floors) {
    centre.copy(p).applyMatrix4(body.to)
    nearby.min.copy(centre).sub(extent)
    nearby.max.copy(centre).add(extent)
    if (!nearby.intersectsBox(body.bounds)) continue
    g.beginPath()
    body.bvh.shapecast({
      intersectsBounds: (box) => nearby.intersectsBox(box),
      intersectsTriangle: (tri) => {
        if (
          Math.min(tri.a.y, tri.b.y, tri.c.y) > nearby.max.y ||
          Math.max(tri.a.y, tri.b.y, tri.c.y) < nearby.min.y
        )
          return false
        a.copy(tri.a).applyMatrix4(body.from)
        b.copy(tri.b).applyMatrix4(body.from)
        c.copy(tri.c).applyMatrix4(body.from)
        // fill() closes every subpath. Explicit closePath() per triangle
        // repeatedly walks a growing canvas path on densely curved floors.
        g.moveTo(a.x, a.z)
        g.lineTo(b.x, b.z)
        g.lineTo(c.x, c.z)
        return false
      },
    })
    g.fill()
  }
  for (const {
    p: [x, y, z],
  } of space.data.mechanisms) {
    if (Math.abs(y - eye.y) > 1.54) continue
    g.fillStyle = '#ffb861'
    g.fillRect(x - 0.32, z - 0.32, 0.64, 0.64)
  }
  const [x, y, z] = space.data.exit.p
  if (Math.abs(y - p.y) < 1.34) {
    g.fillStyle = '#82f7c3'
    g.fillRect(x - 0.48, z - 0.48, 0.96, 0.96)
  }
  g.restore()
  g.fillStyle = '#fbd376'
  for (const [x, y, z] of track) {
    if (Math.abs(y - p.y) < 1.4 && Math.abs(x - p.x) < 20 && Math.abs(z - p.z) < 20)
      g.fillRect(x - 0.126, z - 0.126, 0.252, 0.252)
  }
  g.restore()
  g.fillStyle = '#fff9d9'
  g.beginPath()
  g.moveTo(n / 2, n / 2 - 7)
  g.lineTo(n / 2 + 5, n / 2 + 5)
  g.lineTo(n / 2 - 5, n / 2 + 5)
  g.fill()
}
