import { makeField, fieldInput } from './field.js'

self.onmessage = ({ data: { world, quality, maxTextureSize, maxVolumeSize } }) => {
  try {
    const options = fieldInput(world, quality, maxTextureSize)
    options.maxVolumeSize = maxVolumeSize
    const data = makeField(options)
    self.postMessage({ data }, [
      data.grid.indices.buffer,
      data.atlas.pixels.buffer,
      data.volume.pixels.buffer,
    ])
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
