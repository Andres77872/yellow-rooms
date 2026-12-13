import * as THREE from 'three/webgpu'
import { requestTracerAdapter } from './webgpuSupport.js'

// Use the same adapter for capability checks and the device. A second
// request can select a different GPU with smaller buffer limits.
export async function createTracerRenderer({ onLost, canvas }) {
  const { adapter, requiredLimits, info } = await requestTracerAdapter()
  const requiredFeatures = ['float32-filterable', 'float32-blendable'].filter((f) => adapter.features.has(f))
  const device = await adapter.requestDevice({ requiredLimits, requiredFeatures })
  const renderer = new THREE.WebGPURenderer({ antialias: false, device, canvas })
  renderer.onDeviceLost = (lost) => onLost(lost?.message || 'WebGPU device lost')
  renderer.onError = (error) => onLost(error?.message || 'WebGPU error')
  try {
    await renderer.init()
    if (!renderer.backend?.isWebGPUBackend) throw new Error('WebGPU backend unavailable')
    renderer.setPixelRatio(1)
    renderer.setClearColor(0x000000, 1)
    return { renderer, info }
  } catch (err) {
    device.destroy()
    throw err
  }
}

export function disposeRenderer(renderer) {
  if (!renderer) return
  renderer.onDeviceLost = renderer.onError = () => {}
  renderer.dispose()
}
