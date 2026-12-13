import { gzipSync } from 'node:zlib'

// Routing via Playwright disables the browser cache. Use CDP network
// conditions and unmodified local Vite assets in a separate fresh profile.
export async function startup({ browser, origin, check }) {
  const result = []
  for (const family of ['office', 'babel']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
    try {
      const page = await ctx.newPage()
      const client = await ctx.newCDPSession(page)
      await client.send('Network.enable')
      await client.send('Network.emulateNetworkConditions', {
        offline: false, latency: 40, downloadThroughput: 2_000_000, uploadThroughput: 500_000,
      })
      await ctx.addInitScript(() => localStorage.setItem('yellowrooms.settings', JSON.stringify({
        experimentalMaps: location.search.includes('family=babel'), preset: 'high', noise: 'off',
      })))
      const scripts = new Map()
      page.on('response', r => {
        if (r.request().resourceType() === 'script' && r.url().startsWith(origin + '/')) {
          scripts.set(r.url(), r.body().then(b => gzipSync(b).length, () => null))
        }
      })
      for (const pass of ['cold','repeat']) {
        await page.goto(origin + '/?touch=0&seed=perf1&family=' + family)
        await page.waitForFunction(() => window.__game && !document.querySelector('#boot'))
        const data = await page.evaluate(() => ({
          family: window.__game.state.mapFamily, elapsed: performance.now(),
          scripts: performance.getEntriesByType('resource').filter(e => e.name.endsWith('.js')).map(e => ({
            name: e.name.split('/').at(-1), start: e.startTime, end: e.responseEnd, transfer: e.transferSize, source: e.decodedBodySize,
          })),
        }))
        const sizes = await Promise.all(scripts.values())
        if (!sizes.length || sizes.includes(null)) throw Error('Missing script body')
        const gzip = sizes.reduce((a,b) => a+b, 0)
        const transferred = data.scripts.reduce((n,r) => n+r.transfer, 0)
        result.push({ pass, ...data, gzip, transferred })
        console.log(family,pass,gzip,data.scripts.length,transferred,data.elapsed)
        check(data.family === family, pass+' loaded '+family)
        if (family === 'office') check(gzip <= 520000 && data.scripts.length <= 12, 'Office JS budget '+pass)
      }
    } finally { await ctx.close() }
  }
  return result
}
