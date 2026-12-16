import { defineConfig, type Plugin } from 'vitest/config'
import { resolve } from 'node:path'

// Serve the editor at the clean /editor URL. Vite's multi-page build only
// knows /editor.html, so rewrite the pretty path in dev/preview; static hosts
// need the same rewrite (or users can hit /editor.html directly).
function editorRoute(): Plugin {
  const rewrite = (req: { url?: string }) => {
    if (req.url === '/editor' || req.url?.startsWith('/editor?')) {
      req.url = '/editor.html' + req.url.slice('/editor'.length)
    }
  }
  return {
    name: 'editor-route',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => { rewrite(req); next() })
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, _res, next) => { rewrite(req); next() })
    },
  }
}

// https://vite.dev/config/
// Vanilla JS + Three.js app — no framework plugin needed.
export default defineConfig({
  plugins: [editorRoute()],
  server: { host: '0.0.0.0' },
  // The WebGPU stack lives exclusively in the ES module worker.
  worker: { format: 'es' },
  build: {
    // The isolated three.js vendor chunk is ~644 kB minified on its own; the
    // limit sits just above it so the warning still flags app-code growth.
    chunkSizeWarningLimit: 650,
    rolldownOptions: {
      // 0.0.31 feature-detects r188's optional timer. The r187 fallback
      // is intentional. Keep all other missing export warnings visible.
      onLog(level, log, report) {
        if (log.code === 'IMPORT_IS_UNDEFINED' && log.message.includes('GPUTimer') &&
            log.message.includes('three-gpu-pathtracer/src/webgpu/PathTracerBackend.js')) return
        report(level, log)
      },
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        editor: resolve(import.meta.dirname, 'editor.html'),
      },
      output: {
        // Three.js is ~half of the shared payload and changes only on a
        // dependency bump. A dedicated vendor chunk keeps it browser-cached
        // across game/editor deploys instead of re-downloading it with every
        // world-gen change folded into the same file.
        //
        // WebGPU and the tracer live in the separate worker graph.
        // The spatial entry also uses BVH for 3D surface contacts.
        codeSplitting: {
          groups: [
            {
              name: 'three',
              test: (id: string) => /[\\/]node_modules[\\/]three[\\/]/.test(id),
              priority: 3,
            },
            // Keep shared synchronous dependencies together. Optional tables
            // are dynamic edges and must remain outside Office's graph.
            {
              name: 'world',
              test: /[\\/](world[\\/](ChunkManager|families[\\/](hooks|select))|player[\\/]ground)\.js$/,
              priority: 2,
            },
            {
              name: 'renderer',
              test: /[\\/](render[\\/](DeferredRenderer|furnitureModels|pathtrace[\\/]webgpuSupport)|core[\\/]graphics|debug[\\/]capture)\.js$/,
              priority: 1,
            },
          ],
        },
      },
    },
  },
  test: {
    environment: 'node',
    // Bound simultaneous generation corpora on many-core machines.
    maxWorkers: 8,
    include: ['src/**/*.test.js'],
    // Several world-generation suites intentionally audit thousands of seeded
    // chunks. With the multilevel corpus running in parallel, slower CI hosts
    // can exceed Vitest's 5s per-test default without any stalled work.
    testTimeout: 15_000,
  },
})
