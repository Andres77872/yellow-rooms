import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  SphereGeometry,
  Vector3,
} from 'three'
import { primeDepth } from './lighting/depth.js'
import { STOCK_BOX } from './surface.js'

// A clump has a common rooted origin. The bend is in the mesh so it
// survives reduced motion, and u=0 keeps the roots pinned to the ground.
function tuft() {
  const positions = [],
    uv = [],
    indices = [],
    colors = []
  for (let i = 0; i < 13; i++) {
    const a = i * 2.399963
    const x = Math.cos(a),
      z = Math.sin(a)
    const height = 0.95 - 0.024 * i + 0.109 * Math.sin(i * 3.8)
    const r = 0.29 * Math.sqrt(i / 13)
    const v = positions.length / 3
    for (const [t, s] of [
      [0, -1],
      [0, 1],
      [0.58, -1],
      [0.58, 1],
      [1, 0],
    ]) {
      const d = r + (r + 0.12) * t * t,
        w = s * 0.036 * (1 - t * 0.72)
      positions.push(d * x - z * w, t * height - 0.12, d * z + x * w)
      uv.push(t, (1 + s) / 2)
      const c = Math.round(99 + 156 * t)
      colors.push(c, c, c)
    }
    indices.push(v, v + 1, v + 2, v + 2, v + 1, v + 3, v + 2, v + 3, v + 4)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  g.setAttribute('color', new BufferAttribute(new Uint8Array(colors), 3, true))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

// Share the full-resolution, indexed shapes with the offline clearance probe.
export function partGeometry(form) {
  switch (form) {
    case 'box':
      return new BoxGeometry(1, 1, 1)
    case 'tuft':
      return tuft()
    case 'pin':
      return new CylinderGeometry(1, 1, 1, 10)
    case 'globe':
      return new SphereGeometry(0.5, 14, 10)
    case 'nut':
      return new CylinderGeometry(1, 1, 1, 6)
    case 'band':
      return new CylinderGeometry(1, 1, 1, 16)
    case 'distantBand':
      return new CylinderGeometry(1, 1, 1, 7)
    // The two open profiles terminate inside sockets or other members.
    case 'pipe':
      return new CylinderGeometry(1, 1, 1, 20, 1, true)
    case 'rod':
      return new CylinderGeometry(1, 1, 1, 8, 1, true)
    default:
      throw Error('Unknown stock profile ' + form)
  }
}

// Repartition only static, shadowless fittings after a translation. No per-
// bolt scene nodes, no re-sort on camera turns and no change in the extent
// of a pipe, bridge, attachment point or shadow between detail levels.
function fittings(matrices, near, far) {
  const size = new Float32Array(matrices.length / 16)
  for (let i = 0; i < size.length; i++) {
    const j = 16 * i
    size[i] = matrices[j] ** 2 + matrices[j + 1] ** 2 + matrices[j + 2] ** 2
  }
  const meshes = far ? [near, far] : [near]
  for (const mesh of meshes) {
    mesh.frustumCulled = false
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  }
  return ({ x, y, z }, pixels) => {
    for (const m of meshes) m.count = 0
    for (let i = 0; i < size.length; i++) {
      const j = 16 * i
      const d2 = (matrices[j + 12] - x) ** 2 + (matrices[j + 13] - y) ** 2 + (matrices[j + 14] - z) ** 2
      const r2 = pixels * pixels * size[i]
      // Only omit hex heads under a pixel in radius. The collars remain
      // present at every distance, with a cheaper profile under 11 px.
      if (!far && r2 < d2) continue
      const m = far && r2 < 121 * d2 ? far : near
      const dst = m.count++ * 16
      for (let k = 0; k < 16; k++) m.instanceMatrix.array[dst + k] = matrices[j + k]
    }
    for (const m of meshes) {
      m.visible = m.count > 0
      if (m.visible) {
        m.instanceMatrix.clearUpdateRanges()
        m.instanceMatrix.addUpdateRange(0, m.count * 16)
        m.instanceMatrix.needsUpdate = true
      }
    }
  }
}

export function installParts(parts, groups, surfaces, coverage) {
  const shapes = new Map(),
    updates = []
  function meshFor(form, { mat, group, cast, matrices, color }) {
    if (!shapes.has(form)) {
      const g = partGeometry(form)
      if (!g.attributes.color) {
        const colors = new Uint8Array(g.attributes.position.count * 3).fill(255)
        g.setAttribute('color', new BufferAttribute(colors, 3, true))
      }
      if (form === 'box')
        g.setAttribute('emitterIndex', new BufferAttribute(new Uint16Array(g.attributes.position.count).fill(STOCK_BOX), 1))
      shapes.set(form, g)
    }
    const mesh = new InstancedMesh(shapes.get(form), surfaces.material(mat), matrices.length / 16)
    if (color) mesh.instanceColor = new InstancedBufferAttribute(color, 3, true)
    mesh.name = mat
    if (cast) mesh.layers.enable(1)
    groups[group].add(mesh)
    return mesh
  }
  for (const part of parts) {
    const { form, matrices, group, cast } = part
    const mesh = meshFor(form, part)
    if (part.range) {
      mesh.instanceMatrix.array.set(matrices)
      mesh.computeBoundingBox()
      updates.push((eye) => { mesh.visible = mesh.boundingBox.distanceToPoint(eye) <= part.range })
    } else if (!group && !cast && !part.color && (form === 'band' || form === 'nut')) {
      const far = form === 'band' ? meshFor('distantBand', part) : null
      updates.push(fittings(matrices, mesh, far))
    } else {
      mesh.instanceMatrix.array.set(matrices)
      if (form === 'box' || form === 'pipe') primeDepth(groups[group], mesh, coverage)
    }
  }
  const last = new Vector3()
  let scale
  return (camera, height) => {
    const pixels = 0.5 * height * camera.projectionMatrix.elements[5]
    if (pixels === scale && camera.position.distanceToSquared(last) < 1) return
    last.copy(camera.position)
    scale = pixels
    for (const update of updates) update(last, pixels)
  }
}
