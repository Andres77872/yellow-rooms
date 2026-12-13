import { appendFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

export async function entryTrial(page, output) {
  const results = []
  const count = Number(process.env.YR_SEEDS ?? 30)
  const families = ['office', 'hotel', 'sewer', 'tower', 'lattice']
  await page.evaluate(() => { window.__game.controller.lock = () => {} })
  for (let i = 1; i <= count; i++) {
    for (const family of families) {
      let control
      for (const mode of i % 2 ? ['near', 'sliced'] : ['sliced', 'near']) {
        const result = await page.evaluate(async ({ i, family, mode }) => {
          const g = window.__game
          const cm = g.cm
          const seed = 'perf' + i
          // Unsafe for player activation until the entire grid matches.
          // Inject the policy only in this isolated trial.
          const prepare = Object.getPrototypeOf(cm).prewarmSliced
          cm.prewarmSliced = (x, z, cy, options) =>
            prepare.call(cm, x, z, cy, { ...options, staged: mode === 'near' })
          const raf = () => new Promise(resolve => requestAnimationFrame(resolve))
          g.ui.onStart(seed, family)
          while (g._loading) await raf()
          delete cm.prewarmSliced
          if (g.state.phase !== 'PLAYING') throw Error('Entry failed ' + JSON.stringify(g.lastEntry))
          // Freeze actors for a pure residency comparison, then finish the
          // untouched queue with the synchronous oracle at exactly the spawn.
          g.pause()
          const { x, z } = g._spawn
          const start = performance.now()
          cm.prewarm(x, z, 0)
          const tail = performance.now() - start
          const checksum = view => {
            let hash = 0x811c9dc5
            const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
            for (const b of bytes) hash = Math.imul(hash ^ b, 16777619)
            return hash >>> 0
          }
          const grid = ['edge','lamp','list','occ','gi'].map(k => checksum(cm.lightGrid[k]))
          const chunks = [...cm.chunks].map(([key, chunk]) => [key, ...['wallH','wallV','cols','cellKind'].map(
            k => checksum(chunk.data[k])), checksum(chunk.zoneBytes)]).sort()
          return { i, family, mode, ms: g.lastEntry.elapsedMs, ready: g.lastEntry.readyChunks,
            pending: g.lastEntry.pending, tail, longest: g.lastEntry.longestSliceMs, grid, chunks }
        }, { i, family, mode })
        if (control) {
          assert.deepEqual(result.chunks, control.chunks, 'resident walls, cells and finishes')
          result.gridMatches = result.grid.map((v, j) => v === control.grid[j])
        } else control = result
        const { chunks, ...row } = result
        row.residents = chunks.length
        await appendFile(resolve(output, 'entries.jsonl'), JSON.stringify(row) + '\n')
        results.push(row)
        console.log(i, family, mode, result.ms.toFixed(1), result.pending, result.gridMatches ?? '')
      }
    }
  }
  return results
}
