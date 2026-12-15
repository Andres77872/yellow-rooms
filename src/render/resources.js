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

// One id per logical allocation. Never keep targets alive for diagnostics.
const ids = new WeakMap()
let nextId = 1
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

export class TargetHistory {
  constructor() {
    this.last = new Map()
    this.changes = []
  }
  observe(estimate, frame) {
    const next = new Map()
    const emit = event => {
      if (this.changes.length === 256) this.changes.shift()
      this.changes.push({ frame, ...event })
    }
    for (const target of estimate.allocations) {
      const previous = this.last.get(target.id)
      next.set(target.id, target)
      if (!previous || previous.width !== target.width || previous.height !== target.height) {
        emit({ change: previous ? 'resize' : 'firstSeen', name: target.name, id: target.id, bytes: target.bytes })
      }
    }
    for (const [id, target] of this.last) {
      if (!next.has(id)) emit({ change: 'retired', name: target.name, id })
    }
    this.last = next
  }
}

export function resourceEstimate(d, art = []) {
  const seen = new Set()
  const targets = {}
  const allocations = []
  const byTarget = new Map()
  const visit = (name, rt) => {
    if (Array.isArray(rt)) {
      rt.forEach((item, i) => visit(name + i, item))
      return
    }
    if (!rt?.isRenderTarget) return
    if (seen.has(rt)) {
      byTarget.get(rt).aliases.push(name)
      return
    }
    seen.add(rt)
    const pixels = rt.width * rt.height
    const color = rt.textures.reduce((sum, t) => sum + textureBytes(t, rt.width, rt.height), 0)
    targets[name] = color + (rt.depthBuffer ? 4 * pixels : 0)
    if (!ids.has(rt)) ids.set(rt, nextId++)
    const record = { name, id: ids.get(rt), aliases: [], width: rt.width, height: rt.height,
      depth: !!rt.depthBuffer, bytes: targets[name], attachments: rt.textures.map(t => ({
        format: t.format, type: t.type, layers: t.image?.depth ?? 1, mipmaps: t.generateMipmaps,
      })) }
    byTarget.set(rt, record)
    allocations.push(record)
  }
  for (const key of Object.keys(d)) if (key.endsWith('RT') || key === 'gBuffer') visit(key, d[key])
  visit('flash', d.flashShadow?.target)
  for (const key of ['meterRT', 'reduceRTs', 'adaptRTs']) visit(key, d.exposure?.[key])
  for (const key of ['snapRTs', 'histRTs', 'filterRTs']) visit(key, d.pathTraceHook?.[key])
  const sum = values => values.reduce((a, b) => a + b, 0)
  const targetBytes = sum(Object.values(targets))
  const gridBytes = sum(Object.values(d.grid?.textures ?? {}).map(t => textureBytes(t)))
  const artBytes = sum([...new Set(art)].map(t => textureBytes(t)))
  return { allocations, targets, targetBytes, gridBytes, artBytes, estimatedBytes: targetBytes + gridBytes + artBytes }
}

// Apply on the next world bind. Preserve sign resolution independently of
// floor/wall resolution. Keep active bindings alive even with multiple owners.
export function artBudget(touch, memoryGB, preset, surfaces = 'auto', signs = 'auto') {
  // Use the lower automatic budget for touch devices or low reported
  // memory. The two explicit overrides remain independent.
  const constrained = memoryGB > 0 ? memoryGB <= 4 : touch
  const lean = constrained || preset === 'low'
  const compact = (setting, fallback) => setting === 'low' || (setting !== 'high' && fallback)
  return {
    size: compact(surfaces, lean || touch) ? 256 : 512,
    decalSize: compact(signs, constrained || touch) ? 1024 : 2048,
    capacity: lean || touch ? 1 : 2,
  }
}
