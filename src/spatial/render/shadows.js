import { Box3, BufferAttribute, BufferGeometry, InstancedMesh, Matrix4, Vector3 } from 'three'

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
      placements.length < 6
        ? 'single'
        : [Math.floor(x / 24), Math.floor(y / 7), Math.floor(z / 24)].join(',')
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
