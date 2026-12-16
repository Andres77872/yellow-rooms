import { Box3, BufferAttribute, BufferGeometry, InstancedMesh, Matrix4, Mesh, Scene, Sphere, Vector3 } from 'three'

// Six 90° cameras share a centre, near plane and range. For the +X face
// there is an intersection iff some x in the box can reach both |y| and
// |z| and still lie in [near, far]. The closest absolute y and z suffice.
// This keeps a long but thin shelf from shadowing five unrelated floors
// just because its bounding sphere surrounds the light.
export function shadowFaces({ min, max }, eye, near, far) {
  const x0 = min.x - eye.x,
    x1 = max.x - eye.x
  const y0 = min.y - eye.y,
    y1 = max.y - eye.y
  const z0 = min.z - eye.z,
    z1 = max.z - eye.z
  // Allow a millimetre at edges shared by two faces, accounting for
  // projection roundoff and the float32 vertex transforms.
  const x = Math.max(x0, -x1) - 0.001,
    y = Math.max(y0, -y1) - 0.001,
    z = Math.max(z0, -z1) - 0.001
  if (x > far || y > far || z > far) return 0
  const u = Math.max(near, y, z),
    v = Math.max(near, x, z),
    w = Math.max(near, x, y)
  // Same +X, -X, +Y, -Y, +Z, -Z order as the atlas in lamps.js.
  return (
    (x1 >= u ? 1 : 0) |
    (-x0 >= u ? 2 : 0) |
    (y1 >= v ? 4 : 0) |
    (-y0 >= v ? 8 : 0) |
    (z1 >= w ? 16 : 0) |
    (-z0 >= w ? 32 : 0)
  )
}

export class PointCasters {
  constructor(groups, depth) {
    // Borrow the existing meshes and world matrices for the six draws.
    // No reparenting, duplicate instance buffers or manual disposal.
    this.scene = new Scene()
    this.scene.matrixWorldAutoUpdate = false
    this.scene.overrideMaterial = depth
    this.faces = Array.from({length: 6}, () => [])
    this.items = []
    this.mobile = []
    groups[0].updateWorldMatrix(true, true)
    for (const [i, group] of groups.entries()) {
      for (const mesh of group.children) {
        if (!mesh.isMesh || !mesh.layers.isEnabled(1)) continue
        const source = mesh.isInstancedMesh ? mesh : mesh.geometry
        if (!source.boundingBox) source.computeBoundingBox()
        if (source.boundingBox.isEmpty()) continue
        const local = source.boundingBox
        const item = { group, mesh, local, box: local.clone().applyMatrix4(mesh.matrixWorld) }
        this.items.push(item)
        if (i) this.mobile.push(item)
      }
    }
  }
  update(scene) {
    scene.updateMatrixWorld()
    for (const item of this.mobile) item.box.copy(item.local).applyMatrix4(item.mesh.matrixWorld)
  }
  select(camera) {
    for (const list of this.faces) list.length = 0
    for (const { group, mesh, box } of this.items) {
      if (!group.visible || !mesh.visible) continue
      const mask = shadowFaces(box, camera.position, camera.near - 0.001, camera.far)
      if (!mask) continue
      for (let i = 0; i < 6; i++) if (mask & (1 << i)) this.faces[i].push(mesh)
    }
  }
  face(i) {
    this.scene.children = this.faces[i]
    return this.scene
  }
}

// An instance is indivisible, even if a long member spans many bays.
// Group by primitive, since the depth material ignores paint and tints.
// Leave the complete colour and prepass batches on their original layers.
function localInstances(group, depth) {
  const shapes = new Map()
  for (const mesh of group.children) {
    if (!mesh.isInstancedMesh || !mesh.layers.isEnabled(1)) continue
    const shape = mesh.geometry
    if (mesh.count * (shape.index?.count ?? shape.attributes.position.count) < 48000) continue
    if (!shapes.has(shape)) shapes.set(shape, new Map())
    const cells = shapes.get(shape)
    const src = mesh.instanceMatrix.array
    mesh.layers.disable(1)
    for (let i = 0; i < mesh.count; i++) {
      const j = i * 16
      const key =
        Math.floor(src[j + 12] / 58) * 65536 +
        Math.floor(src[j + 13] / 43) * 256 +
        Math.floor(src[j + 14] / 58)
      if (!cells.has(key)) cells.set(key, [])
      cells.get(key).push(src, j)
    }
  }
  for (const [shape, cells] of shapes) {
    for (const cell of cells.values()) {
      const mesh = new InstancedMesh(shape, depth, cell.length / 2)
      mesh.layers.set(1)
      const dst = mesh.instanceMatrix.array
      // Pairs into the original buffers avoid allocating a Matrix4 per fastening.
      let cursor = 0
      for (let i = 0; i < cell.length; i += 2) {
        const src = cell[i],
          offset = cell[i + 1]
        for (let k = 0; k < 16; k++) dst[cursor++] = src[offset + k]
      }
      // Bounds include both ends of every transformed beam, not just
      // the centre that placed it in a cell.
      mesh.computeBoundingBox()
      mesh.boundingSphere = mesh.boundingBox.getBoundingSphere(new Sphere())
      group.add(mesh)
    }
  }
}

// A single visible batch can run the length of the shaft. Give the depth
// cameras local indices into a shared position buffer so a lamp with an
// 8 m radius does not submit every span six times. No triangle is cut.
export function partitionCasters(group, depth) {
  localInstances(group, depth)
  const bins = new Map()
  const sources = []
  let total = 0
  for (const node of group.children) {
    if (!node.isMesh || !node.layers.isEnabled(1) || node.isInstancedMesh) continue
    const src = node.geometry.attributes.position.array
    const indices = node.geometry.index?.array
    const count = indices?.length ?? src.length / 3
    if (count < 3000) continue
    node.layers.disable(1)
    const keys = new Int32Array(count / 3)
    for (let i = 0; i < count; i += 3) {
      const j = 3 * (indices ? indices[i] : i)
      // Coarser than the light grid to bound the number of draw calls
      // for the long-range sun cascades, around 1½ bays by two storeys.
      const k =
        Math.floor(src[j] / 26) * 65536 + Math.floor(src[j + 1] / 21) * 256 + Math.floor(src[j + 2] / 26)
      keys[i / 3] = k
      if (!bins.has(k)) bins.set(k, { size: 0, cursor: 0, box: new Box3() })
      bins.get(k).size += 3
    }
    sources.push({ src, indices, keys, offset: total / 3 })
    total += src.length
  }
  const positions = new BufferAttribute(new Float32Array(total), 3)
  const point = new Vector3()
  for (const bin of bins.values()) bin.index = new Uint32Array(bin.size)
  for (const { src, indices, keys, offset } of sources) {
    positions.array.set(src, offset * 3)
    for (let i = 0; i < keys.length; i++) {
      const bin = bins.get(keys[i])
      for (let j = 3 * i; j < 3 * i + 3; j++) {
        const v = indices ? indices[j] : j
        bin.index[bin.cursor++] = v + offset
        bin.box.expandByPoint(point.fromArray(src, v * 3))
      }
    }
  }
  for (const { index, box } of bins.values()) {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', positions)
    geometry.setIndex(new BufferAttribute(index, 1))
    // computeBoundingSphere() would include the entire shared buffer.
    geometry.boundingBox = box
    geometry.boundingSphere = box.getBoundingSphere(new Sphere())
    const mesh = new Mesh(geometry, depth)
    mesh.layers.set(1)
    group.add(mesh)
  }
}

// All the material parts returned by batchStatic share the same metre-space
// transform and non-indexed vertex order. A shadow face needs only position.
// Keep full silhouettes, but cull distant batches before submitting their
// triangles once per light face. Visible draws remain instanced by material.
function silhouette(source) {
  if (source.userData.depthMesh) return source.userData.depthMesh
  const parts = source.children.map((child) => child.geometry.attributes.position.array)
  const data = new Float32Array(parts.reduce((n, a) => n + a.length, 0))
  let offset = 0
  for (const part of parts) {
    data.set(part, offset)
    offset += part.length
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(data, 3))
  geometry.computeBoundingSphere()
  source.userData.depthMesh = geometry
  return geometry
}

export function addCasters(parent, source, copies, placements, depth) {
  const groups = new Map()
  for (const [
    i,
    {
      p: [x, y, z],
    },
  ] of placements.entries()) {
    const key =
      placements.length < 6 ? 'single' : [Math.floor(x / 24), Math.floor(y / 7), Math.floor(z / 24)].join(',')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(i)
  }
  const geometry = silhouette(source)
  const matrix = new Matrix4()
  for (const indices of groups.values()) {
    const shadow = new InstancedMesh(geometry, depth, indices.length)
    shadow.layers.set(1)
    for (const [i, index] of indices.entries()) {
      copies.getMatrixAt(index, matrix)
      shadow.setMatrixAt(i, matrix)
    }
    parent.add(shadow)
  }
}

// Conservative swept volume of a rigid assembly. Translating doors and
// rising water use the full stroke. A rotating part sweeps a circle, not
// just a union of the two endpoint boxes. A compound motion keeps the
// periodic refresh as a safe fallback.
export function sweep(box, spec) {
  if (spec.parent)
    return new Box3(new Vector3(-Infinity, -Infinity, -Infinity), new Vector3(Infinity, Infinity, Infinity))
  const bounds = box.clone()
  if (spec.spin || spec.roll) {
    const [x, y, z] = spec.pivot ?? [0, 0, 0]
    const dx = Math.max(Math.abs(box.min.x - x), Math.abs(box.max.x - x))
    const other = spec.roll ? 'y' : 'z',
      offset = spec.roll ? y : z
    const dv = Math.max(Math.abs(box.min[other] - offset), Math.abs(box.max[other] - offset))
    const r = Math.hypot(dx, dv)
    bounds.min.x = x - r
    bounds.max.x = x + r
    bounds.min[other] = offset - r
    bounds.max[other] = offset + r
  }
  if (spec.delta) bounds.union(bounds.clone().translate(new Vector3(...spec.delta)))
  return bounds
}

export function indexLights(lights, groups, motions) {
  const volumes = []
  for (const [i, spec] of motions.entries()) {
    for (const node of groups[i + 1].children) {
      if (!node.isMesh || !node.layers.isEnabled(1)) continue
      const data = node.isInstancedMesh ? node : node.geometry
      if (!data.boundingBox) data.computeBoundingBox()
      if (!data.boundingBox.isEmpty()) volumes.push(sweep(data.boundingBox, spec))
    }
  }
  const p = new Vector3()
  for (const lamp of lights) {
    p.fromArray(lamp.p)
    lamp.dynamic = !!lamp.group || volumes.some((box) => box.distanceToPoint(p) <= lamp.radius + 0.5)
  }
}
