import { generate } from './generate.js'
import { transferBuffers } from './builder.js'

self.onmessage = ({ data: { family, seed, level, attempt, layout } }) => {
  try {
    const data = generate(family, seed, level, attempt, layout)
    self.postMessage({ data }, transferBuffers(data))
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
