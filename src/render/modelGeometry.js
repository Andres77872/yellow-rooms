import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export function bakeGeometry(root) {
  root.updateMatrixWorld(true)
  const parts = []
  root.traverse((node) => {
    if (!node.isMesh || !node.geometry?.attributes?.position) return
    const g = bakeModelPart(node)
    // Preserve triangle winding under mirrors.
    if (node.matrixWorld.determinant() < 0) {
      for (let i = 0; i < g.index.count; i += 3) {
        const first = g.index.array[i]
        g.index.array[i] = g.index.array[i + 2]
        g.index.array[i + 2] = first
      }
    }
    g.applyMatrix4(node.matrixWorld)
    parts.push(g)
  })
  return mergeModelParts(parts)
}

// One glTF primitive -> position, normal, index, baked part `color` and
// `surface` in the node's LOCAL space. `skin` also copies the skinIndex /
// skinWeight pair, so a rig's primitives (which share one skin and one bind
// space) merge into a single SkinnedMesh geometry (render/enemyModels.js).
export function bakeModelPart(node, { skin = false } = {}) {
  const src = node.geometry
  const count = src.attributes.position.count
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', src.attributes.position.clone())
  if (src.attributes.normal) g.setAttribute('normal', src.attributes.normal.clone())
  // Normalize mixed indexed/non-indexed inputs so merging never silently
  // drops an otherwise valid model.
  const indices = src.index
    ? Array.from(src.index.array)
    : Array.from({ length: count }, (_, i) => i)
  g.setIndex(indices)
  const color = node.material?.color
  const colors = new Uint16Array(count * 3)
  const vertexColors = node.material?.vertexColors ? src.attributes.color : null
  const cr = color?.r ?? 1
  const cg = color?.g ?? 1
  const cb = color?.b ?? 1
  for (let i = 0; i < count; i++) {
    colors[i * 3] = Math.round(65535 * THREE.MathUtils.clamp(cr * (vertexColors?.getX(i) ?? 1), 0, 1))
    colors[i * 3 + 1] = Math.round(65535 * THREE.MathUtils.clamp(cg * (vertexColors?.getY(i) ?? 1), 0, 1))
    colors[i * 3 + 2] = Math.round(65535 * THREE.MathUtils.clamp(cb * (vertexColors?.getZ(i) ?? 1), 0, 1))
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3, true))
  const surf = node.material ?? {}
  const surface = new Uint8Array(count * 2)
  const r8 = Math.round(THREE.MathUtils.clamp(surf.roughness ?? 1, 0.045, 1) * 255)
  const m8 = Math.round(THREE.MathUtils.clamp(surf.metalness ?? 0, 0, 1) * 255)
  for (let i = 0; i < count; i++) {
    surface[i * 2] = r8
    surface[i * 2 + 1] = m8
  }
  g.setAttribute('surface', new THREE.BufferAttribute(surface, 2, true))
  if (skin) {
    g.setAttribute('skinIndex', src.attributes.skinIndex.clone())
    g.setAttribute('skinWeight', src.attributes.skinWeight.clone())
  }
  if (!src.attributes.normal) g.computeVertexNormals()
  return g
}

// Merge baked parts into one geometry (consumes the parts) with bounds.
export function mergeModelParts(parts) {
  if (!parts.length) return null
  const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false)
  if (parts.length > 1) for (const g of parts) g.dispose()
  if (!merged) return null
  merged.computeBoundingBox()
  merged.computeBoundingSphere()
  return merged
}

// The baked geometry owns copies. Release the loader's discarded GPU resources
// once, even when primitives share materials or textures. Also used by enemies.
export function disposeModelScene(root) {
  const geometries = new Set()
  const materials = new Set()
  const textures = new Set()
  root?.traverse?.((node) => {
    if (node.geometry) geometries.add(node.geometry)
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      if (!material) continue
      materials.add(material)
      for (const value of Object.values(material)) {
        if (value?.isTexture) textures.add(value)
      }
    }
  })
  for (const geometry of geometries) geometry.dispose?.()
  for (const material of materials) material.dispose?.()
  for (const texture of textures) texture.dispose()
}
