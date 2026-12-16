import { Box3, BufferAttribute, BufferGeometry, Group, Mesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const loader = new GLTFLoader()

export function dropModel(root) {
  root.traverse((child) => {
    if (!child.isMesh) return
    child.geometry.dispose()
    child.skeleton?.dispose()
    for (const m of [].concat(child.material)) {
      for (const t of Object.values(m)) if (t?.isTexture) t.dispose()
      m.dispose()
    }
  })
}

// A local pack only. No URL from storage or a player's seed is resolved.
export function modelURL(asset) {
  if (asset.startsWith('props/')) return '/worlds/' + asset + '.glb'
  return '/models/' + asset + '.glb'
}

function finish(material) {
  const name = material.name
  const fabric = /sofa|fabric|moquette|cushion|upholstery/i.test(name)
  const wood = /wood|walnut|oak|veneer/i.test(name)
  const concrete = /concrete/i.test(name)
  const type = fabric ? 'leather' : wood ? 'veneer' : concrete ? 'stone' : null
  const glow = material.emissive?.getHex() !== 0 && material.emissiveIntensity > 0
  const tint = (glow ? material.emissive : material.color).clone()
  if (fabric) tint.multiplyScalar(4.4)
  if (wood) tint.multiplyScalar(2.5)
  return [
    type,
    tint,
    Math.max(0.16, material.roughness ?? 0.62),
    material.metalness ?? 0,
    0.064,
    glow ? Math.min(material.emissiveIntensity, 4) : 0,
  ]
}

// Collapse static part transforms by material, leaving skinning to the actor
// loader. Keep original UV0 when available. An unwrapped substitute only
// fills in the missing streams of older assets, using dominant-axis metres.
export function batchStatic(scene, surfaces) {
  const group = new Group()
  const bounds = new Box3().setFromObject(scene)
  const size = bounds.getSize(new Vector3())
  const center = bounds.getCenter(new Vector3())
  if (Math.min(size.x, size.y, size.z) <= 0) throw Error('Invalid static model volume')
  center.y = bounds.min.y
  const parts = new Map()
  scene.updateMatrixWorld(true)
  scene.traverse((node) => {
    if (!node.isMesh) return
    const g = node.geometry.clone().applyMatrix4(node.matrixWorld)
    g.translate(-center.x, -center.y, -center.z)
    if (!g.attributes.normal) g.computeVertexNormals()
    const { position, normal, uv } = g.attributes
    const ranges = Array.isArray(node.material)
      ? g.groups
      : [{ start: 0, count: g.index?.count ?? position.count }]
    for (const { start, count, materialIndex } of ranges) {
      const mat = Array.isArray(node.material) ? node.material[materialIndex] : node.material
      if (!parts.has(mat)) parts.set(mat, { position: [], normal: [], uv: [] })
      const out = parts.get(mat)
      for (let j = start; j < start + count; j++) {
        const index = g.index ? g.index.getX(j) : j
        const x = position.getX(index),
          y = position.getY(index),
          z = position.getZ(index)
        const nx = normal.getX(index),
          ny = normal.getY(index),
          nz = normal.getZ(index)
        out.position.push(x, y, z)
        out.normal.push(nx, ny, nz)
        if (uv) out.uv.push(uv.getX(index), uv.getY(index))
        else if (Math.abs(ny) > 0.69) out.uv.push(x, z)
        else out.uv.push(Math.abs(nx) > Math.abs(nz) ? z : x, y)
      }
    }
    g.dispose()
  })
  for (const [mat, arrays] of parts) {
    const geometry = new BufferGeometry()
    for (const [id, value] of Object.entries(arrays))
      geometry.setAttribute(id, new BufferAttribute(new Float32Array(value), id === 'uv' ? 2 : 3))
    const surface = surfaces.material('static/' + mat.uuid, finish(mat))
    const mesh = new Mesh(geometry, surface)
    mesh.name = mat.name
    group.add(mesh)
  }
  group.scale.set(1 / size.x, 1 / size.y, 1 / size.z)
  group.userData.size = size
  return group
}
export async function loadModel(asset, surfaces) {
  const { scene } = await loader.loadAsync(modelURL(asset))
  try {
    return surfaces.disposed ? null : batchStatic(scene, surfaces)
  } finally {
    dropModel(scene)
  }
}
