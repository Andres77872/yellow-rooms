import * as THREE from 'three'

// Logical backing bytes, excluding driver row alignment, compression, driver
// pools, swapchain, shader programs and MSAA. Depth24 typically occupies 32 bits.
export function textureBytes(tex, width = tex.image?.width, height = tex.image?.height) {
  if (!width || !height) return 0
  const channels = [THREE.RedFormat, THREE.RedIntegerFormat].includes(tex.format) ? 1
    : [THREE.RGFormat, THREE.RGIntegerFormat].includes(tex.format) ? 2 : 4
  const size = [THREE.FloatType, THREE.UnsignedIntType, THREE.IntType].includes(tex.type) ? 4
    : [THREE.HalfFloatType, THREE.ShortType, THREE.UnsignedShortType].includes(tex.type) ? 2 : 1
  const pixel = tex.isDepthTexture ? 4 : channels * size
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

export function resourceEstimate(d, art = []) {
  const seen = new Set()
  const targets = {}
  const visit = (name, rt) => {
    if (Array.isArray(rt)) {
      rt.forEach((item, i) => visit(name + i, item))
      return
    }
    if (!rt?.isRenderTarget || seen.has(rt)) return
    seen.add(rt)
    const pixels = rt.width * rt.height
    const color = rt.textures.reduce((sum, t) => sum + textureBytes(t, rt.width, rt.height), 0)
    targets[name] = color + (rt.depthBuffer ? 4 * pixels : 0)
  }
  for (const key of Object.keys(d)) if (key.endsWith('RT') || key === 'gBuffer') visit(key, d[key])
  visit('flash', d.flashShadow?.target)
  for (const key of ['meterRT', 'reduceRTs', 'adaptRTs']) visit(key, d.exposure?.[key])
  for (const key of ['snapRTs', 'histRTs', 'filterRTs']) visit(key, d.pathTraceHook?.[key])
  const sum = values => values.reduce((a, b) => a + b, 0)
  const targetBytes = sum(Object.values(targets))
  const gridBytes = sum(Object.values(d.grid?.textures ?? {}).map(t => textureBytes(t)))
  const artBytes = sum([...new Set(art)].map(t => textureBytes(t)))
  return { targets, targetBytes, gridBytes, artBytes, estimatedBytes: targetBytes + gridBytes + artBytes }
}

// Apply on the next world bind. Preserve sign resolution independently of
// floor/wall resolution. Keep active bindings alive even with multiple owners.
export function artBudget(touch, memoryGB, preset) {
  const lean = touch || memoryGB <= 4 || preset === 'low'
  return { size: lean ? 256 : 512, decalSize: touch || memoryGB <= 4 ? 1024 : 2048, capacity: lean ? 1 : 2 }
}
