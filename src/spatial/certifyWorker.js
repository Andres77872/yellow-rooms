import { certify } from './qualification.js'

self.onmessage = ({ data }) => {
  try {
    let links
    const paths = certify(data.world, data.phases, (result) => { links = result })
    self.postMessage({ data: paths && { paths, links } })
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
