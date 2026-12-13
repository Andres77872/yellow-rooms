// Two static builds, one local origin, one disposable profile. Serve only
// the previous bundle through its own loopback preview, without copying
// browser storage or using an existing player's document.
import { preview } from 'vite'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { decodeMapFile, serializeMap } from '../src/editor/format/yrmap.js'

export async function rollback({ browser, origin, check }) {
  if (!process.env.YR_ROLLBACK) throw new Error('YR_ROLLBACK must point to a previous production dist')
  const previous = await preview({ build: { outDir: resolve(process.env.YR_ROLLBACK) },
    preview: { host: '127.0.0.1', port: 0 } })
  const prior = new URL(previous.resolvedUrls.local[0]).origin
  const ctx = await browser.newContext({ acceptDownloads: true })
  try {
    let old = false
    await ctx.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue()
      if (url.origin !== origin) return route.abort()
      if (old) return route.continue({ url: prior + url.pathname + url.search })
      return route.continue()
    })
    const tab = await ctx.newPage()
    const rows = []
    for (const step of ['candidate','previous','restored']) {
      old = step === 'previous'
      await tab.goto(origin + '/editor.html')
      await tab.waitForFunction(() => !!window.__editor)
      if (step === 'candidate') await tab.evaluate(async () => {
        const a = window.__editor
        a.bake({ seedText:'perf1', family:'office', radius:1, center:{ cx:0, cz:0 }, floors:[0] })
        a.renameDocument('Rollback fixture')
        await a._autosave()
      })
      const name = step === 'restored' ? 'After rollback' : 'Rollback fixture'
      await tab.waitForFunction(name => window.__editor.map.meta.name === name, name)
      const js = await tab.evaluate(() => document.querySelector('script[type=module]').src.split('/').at(-1))
      if (old) {
        check(js !== rows[0].js, 'previous editor served at the same origin')
        await tab.evaluate(async () => {
          const a = window.__editor
          a.map.meta.name = 'After rollback'
          await a._autosave()
        })
      }
      const pending = tab.waitForEvent('download')
      await tab.evaluate(() => window.__editor.exportMap())
      const file = await pending
      const bytes = await readFile(await file.path())
      const map = await decodeMapFile(bytes)
      check(map.chunks.size > 0 && map.meta.name === (step === 'candidate' ? name : 'After rollback'),
        step + ' restored and exported a named map')
      map.meta.name = ''
      const hash = createHash('sha256').update(serializeMap(map)).digest('hex')
      if (rows.length) check(hash === rows[0].hash, step + ' map bytes match after normalizing name')
      rows.push({ step, js, hash, name: file.suggestedFilename(), chunks: map.chunks.size })
    }
    check(rows[0].js === rows[2].js, 'candidate was restored')
    return rows
  } finally {
    await ctx.close()
    await previous.close()
  }
}
