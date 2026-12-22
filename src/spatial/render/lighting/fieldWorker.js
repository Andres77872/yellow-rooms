import { makeField, fieldInput } from './field.js'

self.onmessage = ({ data: { world, quality, maxTextureSize, bake } }) => {
  try {
    const data = makeField(fieldInput(world, quality, maxTextureSize), bake)
    const parts = [data.grid.indices, data.atlas.pixels, data.light?.pixels]
    self.postMessage({ data }, parts.filter(Boolean).map((part) => part.buffer))
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
