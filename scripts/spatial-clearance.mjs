// An opt-in second pass over the *visible* level. The game can quite
// correctly walk through a decorative truss with no collider. Check the
// eye against that geometry independently, including the instanced GLBs.
import { readFile } from 'node:fs/promises'
import { BufferAttribute, BufferGeometry, Matrix4, MeshBasicMaterial, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshBVH } from 'three-mesh-bvh'
import { batchStatic, dropModel, modelURL } from '../src/spatial/render/staticModel.js'

// Slightly larger than the 43 mm near clip, leaving room for head bob.
const RADIUS = 0.072
const CELL = 7
function index(position) {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(position, 3))
  g.computeBoundingBox()
  const tree = new MeshBVH(g)
  return { bounds: g.boundingBox, tree }
}

async function load(asset) {
  const body = await readFile(new URL('../public' + modelURL(asset), import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(
    body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
    '',
  )
  const surface = new MeshBasicMaterial()
  const model = batchStatic(scene, { material: () => surface })
  const arrays = model.children.map((m) => m.geometry.attributes.position.array)
  const data = new Float32Array(arrays.reduce((n, a) => n + a.length, 0))
  let cursor = 0
  for (const array of arrays) {
    data.set(array, cursor)
    cursor += array.length
  }
  const size = model.userData.size
  dropModel(scene)
  for (const m of model.children) m.geometry.dispose()
  surface.dispose()
  return { ...index(data), size }
}

function instance(prop, geometry) {
  const { asset, p, group, tilt, yaw, scale } = prop
  const matrix = new Matrix4().makeRotationY(-yaw)
  if (tilt)
    matrix.multiply(new Matrix4().makeRotationZ(tilt[0])).multiply(new Matrix4().makeRotationX(tilt[1]))
  const axes = Array.isArray(scale)
    ? new Vector3(...scale).divide(geometry.size)
    : new Vector3(scale, scale, scale)
  matrix.scale(axes).setPosition(...p)
  return {
    name: asset,
    group,
    bounds: geometry.bounds.clone().applyMatrix4(matrix),
    tree: geometry.tree,
    inverse: matrix.clone().invert(),
    matrix,
    anchor: p,
  }
}
const cell = (x, z) => x * 65536 + z
const rounded = (x) => +x.toFixed(3)

export async function eyeCheck(data) {
  const models = new Map()
  const groups = new Map()
  const persistent = []
  const trees = new Set()
  function include(item) {
    trees.add(item.tree)
    const { min, max } = item.bounds
    const x0 = Math.floor((min.x - RADIUS) / CELL),
      x1 = Math.floor((max.x + RADIUS) / CELL)
    const z0 = Math.floor((min.z - RADIUS) / CELL),
      z1 = Math.floor((max.z + RADIUS) / CELL)
    if (item.group || (x1 - x0 + 1) * (z1 - z0 + 1) > 1024) {
      persistent.push(item)
      return
    }
    for (let x = x0; x <= x1; x++)
      for (let z = z0; z <= z1; z++) {
        const k = cell(x, z)
        if (!groups.has(k)) groups.set(k, [])
        groups.get(k).push(item)
      }
  }
  for (const batch of data.batches) {
    if (batch.mat === 'poolwater' || batch.mat === 'water') continue
    include({ name: batch.mat, group: batch.group, ...index(batch.position) })
  }
  for (const prop of data.props) {
    if (!models.has(prop.asset)) models.set(prop.asset, await load(prop.asset))
    include(instance(prop, models.get(prop.asset)))
  }

  const eye = new Vector3(),
    point = new Vector3(),
    local = new Vector3(),
    closest = { point: new Vector3() }
  const hits = []
  let samples = 0
  const test = (space, item, time) => {
    local.copy(eye)
    if (item.group) local.applyMatrix4(space.inverses[item.group])
    if (item.bounds.distanceToPoint(local) > RADIUS) return
    point.copy(local)
    if (item.inverse) point.applyMatrix4(item.inverse)
    const contact = item.tree.closestPointToPoint(point, closest, 0, item.inverse ? Infinity : RADIUS)
    if (!contact) return
    const distance = item.inverse
      ? contact.point.applyMatrix4(item.matrix).distanceTo(local)
      : contact.distance
    if (distance > RADIUS) return
    const last = item.last
    if (last && time - last.end < 0.5) {
      last.end = rounded(time)
      last.clearance = Math.min(last.clearance, rounded(distance))
      return
    }
    const hit = {
      material: item.name,
      anchor: item.anchor?.map(rounded),
      group: item.group,
      eye: eye.toArray().map(rounded),
      start: rounded(time),
      end: rounded(time),
      clearance: rounded(distance),
    }
    hits.push(hit)
    item.last = hit
  }
  return {
    sample(space, player, time) {
      samples++
      eye.copy(player.pos).y += player.eye
      const key = cell(Math.floor(eye.x / CELL), Math.floor(eye.z / CELL))
      for (const item of groups.get(key) ?? []) test(space, item, time)
      for (const item of persistent) test(space, item, time)
    },
    results() {
      return { samples, hits }
    },
    dispose() {
      for (const tree of trees) tree.geometry.dispose()
    },
  }
}
