import { defineConfig } from 'vitest/config'

export default defineConfig({
  appType: 'mpa',
  server: { host: '0.0.0.0' },
  worker: { format: 'es' },
  build: {
    manifest: true,
    chunkSizeWarningLimit: 650,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'three',
              test: (id: string) => /[\\/]node_modules[\\/]three[\\/]/.test(id),
              priority: 3,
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
