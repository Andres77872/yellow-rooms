import { Box3, Vector3 } from 'three'
import { layerAt } from './layers.js'
import { displayed } from './render/signs.js'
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

// Keep visible ground and junctions local to a Space. XL holds at most
// the active sector and its neighbour. Moving assemblies are never stamped.
const surveys = new WeakMap()
const MAX_CELLS = 3200
export class Survey {
  constructor(data) {
    this.signs = data.effects.filter(e => e.type === 'sign' && !e.group && e.width >= 0.8)
      .concat(data.landmarks ?? [])
    this.cells = new Map()
    this.landmarks = new Map()
    this.last = new Vector3(Infinity, Infinity, Infinity)
  }
  remember(x, z, layer) {
    x = Math.round(x)
    z = Math.round(z)
    const key = layer * 1e8 + x * 10000 + z
    if (this.cells.has(key)) return
    if (this.cells.size >= MAX_CELLS) this.cells.delete(this.cells.keys().next().value)
    this.cells.set(key, { x, z, layer })
  }
  discover(space, position, layer) {
    for (const sign of this.signs) {
      if (this.landmarks.has(sign)) continue
      const target = centre.fromArray(sign.p)
      if (Math.abs(target.y - position.y) > 2.8 || target.distanceToSquared(position) > 64) continue
      if (!sign.type) target.y += 0.75
      if (space.visible(position, target)) {
        if (this.landmarks.size >= 64) this.landmarks.delete(this.landmarks.keys().next().value)
        this.landmarks.set(sign, layer)
      }
    }
  }
}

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
  let survey = surveys.get(space)
  if (!survey) {
    survey = new Survey(space.data)
    surveys.set(space, survey)
  }
  const floors = space.data.storeys
  const layer = floors.indexOf(layerAt(floors, p.y))
  const moved = player.grounded && survey.last.distanceToSquared(p) > 0.8
  g.fillStyle = '#554e37'
  for (const cell of survey.cells.values()) {
    if (layer === cell.layer && (cell.x - p.x) ** 2 + (cell.z - p.z) ** 2 < 12.5 ** 2)
      g.fillRect(cell.x - 0.5, cell.z - 0.5, 1, 1)
  }
  g.save()
  eye.copy(p).y += Math.min(0.81, player.height * 0.59)
  g.beginPath()
  if (moved) {
    survey.last.copy(p)
    survey.discover(space, eye, layer)
  }
  let sample = 0
  for (const direction of vectors) {
    const r = space.reach(eye, direction, 13)
    g.lineTo(p.x + direction.x * r, p.z + direction.z * r)
    if (moved && sample++ % 6 === 0) {
      for (let d = 1; d < Math.min(9, r); d += 1) {
        centre.copy(p).addScaledVector(direction, d)
        if (Math.abs(space.support(centre, 0.4, 0.4) - p.y) > 0.4 || space.supportGroup !== 0) break
        survey.remember(centre.x, centre.z, layer)
      }
    }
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
    passage,
  } of space.data.mechanisms) {
    if (Math.abs(y - eye.y) > 1.54) continue
    g.fillStyle = passage ? '#78f7c4' : '#ffb861'
    g.fillRect(x - 0.32, z - 0.32, 0.64, 0.64)
  }
  const [x, y, z] = space.data.exit.p
  if (Math.abs(y - p.y) < 1.34) {
    g.fillStyle = '#82f7c3'
    g.fillRect(x - 0.48, z - 0.48, 0.96, 0.96)
  }
  g.restore()
  // A small diamond marks a discovered sign. Keep its name upright.
  g.fillStyle = '#bcdaed'
  let nearest, distance = 10
  for (const [sign, floor] of survey.landmarks) {
    if (floor !== layer) continue
    const [x, , z] = sign.p
    const d = Math.hypot(x - p.x, z - p.z)
    if (d > 12.5) continue
    g.save()
    g.translate(x, z)
    g.rotate(Math.PI / 4)
    g.fillRect(-0.33, -0.33, 0.66, 0.66)
    g.restore()
    if (d < distance) {
      nearest = sign
      distance = d
    }
  }
  g.fillStyle = '#fbd376'
  for (const [x, y, z] of track) {
    if (Math.abs(y - p.y) < 1.4 && Math.abs(x - p.x) < 20 && Math.abs(z - p.z) < 20)
      g.fillRect(x - 0.126, z - 0.126, 0.252, 0.252)
  }
  g.restore()
  if (nearest) {
    g.save()
    g.textAlign = 'center'
    g.font = 'bold 10px monospace'
    g.fillStyle = '#13140f'
    g.fillRect(15, n - 19, n - 30, 14)
    g.fillStyle = '#bcdaed'
    g.fillText(displayed(nearest, space.amount).name, n / 2, n - 9, n - 34)
    g.restore()
  }
  g.fillStyle = '#fff9d9'
  g.beginPath()
  g.moveTo(n / 2, n / 2 - 7)
  g.lineTo(n / 2 + 5, n / 2 + 5)
  g.lineTo(n / 2 - 5, n / 2 + 5)
  g.fill()
}
