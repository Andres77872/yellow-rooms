import * as THREE from 'three'

// Logical backing bytes, excluding driver row alignment, compression, driver
// pools, swapchain, shader programs and MSAA. Depth24 typically occupies 32 bits.
export function textureBytes(tex, width = tex.image?.width, height = tex.image?.height) {
  if (!width || !height) return 0
  const channels = [THREE.RedFormat, THREE.RedIntegerFormat].includes(tex.format) ? 1
    : [THREE.RGFormat, THREE.RGIntegerFormat].includes(tex.format) ? 2 : 4
  const size = [THREE.FloatType, THREE.UnsignedIntType, THREE.IntType].includes(tex.type) ? 4
    : [THREE.HalfFloatType, THREE.ShortType, THREE.UnsignedShortType].includes(tex.type) ? 2 : 1
  const pixel = tex.isDepthTexture || tex.type === THREE.UnsignedInt101111Type ? 4 : channels * size
  const layers = tex.image?.depth ?? 1
  let pixels = width * height
  if (tex.generateMipmaps) {
    while (width > 1 || height > 1) {
      width = Math.max(1, width >> 1)
      height = Math.max(1, height >> 1)
      pixels += width * height
    }
  }
  return pixels * layers * pixel
}

export function geometryBytes(root) {
  const seen = new Set()
  const result = { attributes: 0, indices: 0, instances: 0 }
  function add(key, attribute) {
    const a = attribute?.data?.array ?? attribute?.array
    if (!a || seen.has(a)) return
    seen.add(a)
    result[key] += a.byteLength
  }
  root?.traverse?.(o => {
    if (!o.geometry) return
    for (const a of Object.values(o.geometry.attributes ?? {})) add('attributes', a)
    add('indices', o.geometry.index)
    add('instances', o.instanceMatrix)
    add('instances', o.instanceColor)
  })
  return { ...result, bytes: result.attributes + result.indices + result.instances }
}


// Called on demand by the inspector. Count shared attachments once, without
// traversing the renderer, DOM, scene graph or large typed arrays.
export function viewBytes(view) {
  if (!view) return null
  const geometry = geometryBytes(view.scene).bytes
  const seen = new Set()
  let textures = 0, targets = 0
  function inspect(item, depth = 0) {
    if (!item || typeof item !== 'object' || seen.has(item) || depth > 6 ||
        ArrayBuffer.isView(item) || item.isObject3D || item.isWebGLRenderer) return
    seen.add(item)
    if (item.isTexture) {
      textures += textureBytes(item)
    } else if (item.isRenderTarget) {
      targets++
      for (const tex of item.textures) inspect(tex)
      if (item.depthTexture) inspect(item.depthTexture)
      else if (item.depthBuffer) textures += item.width * item.height * 4
    } else if (Array.isArray(item) || item instanceof Set || item instanceof Map) {
      if ((item.length ?? item.size) <= 256) for (const v of item.values()) inspect(v, depth + 1)
    } else if (!item.isMaterial && !item.isBufferGeometry) {
      for (const [key, child] of Object.entries(item)) {
        if (!['renderer', 'space', 'data', 'scene', 'lights', 'bodies', 'motions', 'groups'].includes(key))
          inspect(child, depth + 1)
      }
    }
  }
  for (const feature of [view.finish, view.lamps, view.sun, view.water, view.mirrors, view.surfaces.loaded])
    inspect(feature)
  return { geometry, textures, targets, bytes: geometry + textures }
}
