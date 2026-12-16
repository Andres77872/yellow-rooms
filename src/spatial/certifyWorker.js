import { certify } from './qualification.js'

self.onmessage = ({ data }) => {
  try {
    self.postMessage({ data: certify(data.world, data.phases) })
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
