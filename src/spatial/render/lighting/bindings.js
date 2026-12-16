import {
  Data3DTexture,
  DataTexture,
  FloatType,
  LinearFilter,
  RedIntegerFormat,
  RGFormat,
  RGBAFormat,
  UnsignedIntType,
  Vector3,
  Vector4,
} from 'three'

// Position/radius, flux/tile, emitter shape, modulation, beam and
// the extra two visibility origins for a long light.
export const LIGHT_STRIDE = 6

function rgbVolume(volume, phase) {
  const size = volume.n * 4
  const bytes = volume.pixels.subarray(phase * size, (phase + 1) * size)
  const map = new Data3DTexture(bytes, ...volume.dims)
  map.magFilter = map.minFilter = LinearFilter
  map.needsUpdate = true
  return map
}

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
      probeStart: { value: new Vector3() },
      probeScale: { value: new Vector3() },
      radianceA: { value: null },
      radianceB: { value: null },
    }
  }
  releaseField() {
    for (const k of ['radianceA', 'radianceB', 'bakedShadow', 'cellTable']) {
      this.uniforms[k].value?.dispose()
      this.uniforms[k].value = null
    }
    this.atlas = null
  }
  bind({ grid, atlas, volume }) {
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
    u.probeStart.value.fromArray(volume.origin)
    u.probeScale.value.set(...volume.step.map((v) => 1 / v))
    u.radianceA.value = rgbVolume(volume, 0)
    u.radianceB.value = rgbVolume(volume, 1)
    return {
      sources: this.sources.image.height,
      peakList: grid.peak,
      links: grid.entries,
      probeCount: volume.n,
      bakedSide: atlas.side,
      fieldBytes: volume.pixels.byteLength + grid.indices.byteLength + atlas.pixels.byteLength,
    }
  }
  dispose() {
    this.releaseField()
    this.sources.dispose()
  }
}
