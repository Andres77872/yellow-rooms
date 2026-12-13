import { TracerHost } from './tracerHost.js'

// Worker entry of the experimental path tracer
// (PathTraceRealtime.js creates it lazily; tracerHost.js does the work).
const host = new TracerHost((message, transfer = []) => self.postMessage(message, transfer))
self.onunhandledrejection = (event) => {
  event.preventDefault()
  self.postMessage({ type: 'error', message: event.reason?.message || 'WebGPU operation failed' })
}
self.onmessage = (event) => host.handle(event.data)
