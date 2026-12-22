import {
  DataTexture,
  FloatType,
  RedIntegerFormat,
  RGFormat,
  RGBAFormat,
  RGBAIntegerFormat,
  UnsignedIntType,
  Vector3,
  Vector4,
} from 'three'
import { ROW } from './probes.js'

// Position/radius, flux/tile, emitter shape, modulation, beam and
// the extra two visibility origins for a long light.
export const LIGHT_STRIDE = 6

export class LightTextures {
  constructor(count) {
    const buffer = new Float32Array(LIGHT_STRIDE * 4 * Math.max(count, 1))
    this.sources = new DataTexture(buffer, LIGHT_STRIDE, Math.max(count, 1), RGBAFormat, FloatType)
    this.sources.needsUpdate = true
    this.uniforms = {
      emitters: { value: this.sources },
      cellTable: { value: null },
      cellExtent: { value: new Vector3() },
      cellBase: { value: new Vector4() },
      bakedShadow: { value: null },
      bakedLayout: { value: new Vector4() },
      probeMap: { value: null },
      probeOrigin: { value: new Float32Array(8) },
      probeStep: { value: new Float32Array(6) },
      probeSize: { value: new Int32Array(6) },
      probeTexel: { value: new Int32Array(4) },
      probeLoops: { value: new Int32Array([2, 8]) },
      traced: { value: 0 },
    }
  }
  releaseField() {
    for (const k of ['probeMap', 'bakedShadow', 'cellTable']) {
      this.uniforms[k].value?.dispose()
      this.uniforms[k].value = null
    }
    this.atlas = null
  }
  bind({ grid, atlas, light }) {
    this.releaseField()
    this.atlas = atlas
    const u = this.uniforms
    const table = new DataTexture(
      grid.indices,
      grid.width,
      grid.indices.length / grid.width,
      RedIntegerFormat,
      UnsignedIntType,
    )
    table.needsUpdate = true
    u.cellTable.value = table
    u.cellBase.value.set(...grid.origin, 1 / grid.step)
    u.cellExtent.value.fromArray(grid.size)
    const cache = new DataTexture(atlas.pixels, atlas.width, atlas.height, RGFormat)
    cache.needsUpdate = true
    u.bakedShadow.value = cache
    u.bakedLayout.value.set(atlas.side, atlas.columns, 1 / atlas.width, 1 / atlas.height)
    const probes = new DataTexture(light.pixels, ROW, light.height, RGBAIntegerFormat, UnsignedIntType)
    probes.needsUpdate = true
    u.probeMap.value = probes
    for (const [i, { origin, first, step, size }] of light.levels.entries()) {
      u.probeOrigin.value.set([...origin, first], 4 * i)
      u.probeStep.value.set(step, 3 * i)
      u.probeSize.value.set(size, 3 * i)
    }
    u.probeTexel.value.set(light.texel)
    u.traced.value = Number(light.traced)
    return {
      sources: this.sources.image.height,
      peakList: grid.peak,
      links: grid.entries,
      probeCount: light.count,
      traced: light.traced,
      bakedSide: atlas.side,
      fieldBytes: light.pixels.byteLength + grid.indices.byteLength + atlas.pixels.byteLength,
    }
  }
  dispose() {
    this.releaseField()
    this.sources.dispose()
  }
}
