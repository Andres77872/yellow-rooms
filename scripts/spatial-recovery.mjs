// Run against the production bundle in an isolated profile with local assets.
// Fail the model request at the decoder so that real console errors stay visible.
export async function checkRecovery({ newPage, origin, check }) {
  const page = await newPage(800, 460, true)
  page.setDefaultTimeout(90000)
  const wait = (predicate) => page.waitForFunction(predicate)
  const test = async (label, fn) => check(await page.evaluate(fn), label)
  await page.route('**/enemies/pursuer.glb', route => route.fulfill({ body: 'invalid glTF' }))
  await page.goto(origin + '/?seed=0&size=small&levels=3&touch=1')
  await wait(() => window.__game?.ready && !document.querySelector('#boot'))
  await test('Single Office entry', () => window.__game.state.mapFamily === 'office' &&
    !document.querySelector('#world-mode, #btn-editor') && document.querySelector('#family-select').length === 17)
  await page.locator('#btn-start').click()
  await wait(() => window.__game.state.phase === 'PLAYING' && window.__game.encounter.actors.pursuer?.pos)
  await test('Missing model leaves a visible pursuer and three roles', () => {
    const e = window.__game
    const f = e.view.figures.get('pursuer')
    e.pause()
    return f.fallback && f.object.visible && Object.keys(e.encounter.actors).length === 3
  })
  await page.unroute('**/enemies/pursuer.glb')
  await page.evaluate(() => {
    document.querySelector('.pause-settings').open = true
    document.querySelector('.pause-settings select').focus()
  })
  await page.keyboard.press('Escape')
  await test('Escape inside settings stays paused', () => window.__game.state.phase === 'PAUSED')
  await page.evaluate(() => window.__game.resume(false))
  await page.setViewportSize({ width: 410, height: 810 })
  await wait(() => window.__game.state.phase === 'PAUSED')
  await test('Portrait pauses and blocks play', () => {
    window.__game.resume(false)
    return window.__game.state.phase === 'PAUSED' && document.querySelector('#p-rotate').getClientRects().length > 0
  })
  await page.setViewportSize({ width: 800, height: 460 })
  await wait(() => !window.__game.portrait.matches)
  await page.evaluate(async () => {
    const id = 'yellowrooms.spatial.v2.office'
    const valid = localStorage.getItem(id)
    localStorage.setItem(id + '.previous', valid)
    window.rejected = JSON.stringify({ ...JSON.parse(valid), p: [999, 999, 999], battery: 0.42 })
    localStorage.setItem(id, window.rejected)
    await window.__game.ui.onQuit()
    window.__game.continueButton.click()
  })
  await wait(() => document.querySelector('#save-recovery')?.open && window.__game.ready)
  await test('Rejected Continue preserves progress', () => {
    window.__game.pause()
    dispatchEvent(new Event('pagehide'))
    return window.__game.state.phase === 'TITLE' &&
      localStorage.getItem('yellowrooms.spatial.v2.office') === window.rejected
  })
  await page.getByRole('button', { name: 'Restore previous save' }).click()
  await wait(() => window.__game.state.phase === 'PLAYING')
  await test('Recovered session can save again', () => {
    window.__game.pause()
    const id = 'yellowrooms.spatial.v2.office'
    return [id, id + '.previous'].every(k => JSON.parse(localStorage.getItem(k)).p[0] !== 999)
  })
  const available = await page.evaluate(() => {
    window.glLoss = window.__game.renderer.getContext().getExtension('WEBGL_lose_context')
    return !!window.glLoss
  })
  if (available) {
    let release
    const gate = new Promise(resolve => { release = resolve })
    await page.route('**/enemies/husk.glb', async route => {
      await gate
      await route.fallback()
    })
    const request = page.waitForRequest('**/enemies/husk.glb')
    await page.evaluate(() => { window.entry = window.__game.startRun('office', 'reload', 2, true) })
    await request
    await page.evaluate(() => window.glLoss.loseContext())
    await wait(() => window.__game.lost)
    release()
    await page.evaluate(() => window.glLoss.restoreContext())
    await wait(() => !window.__game.lost && window.__game.ready)
    await page.evaluate(() => window.entry)
    await test('Loss during load returns to a recoverable pause', () => {
      const e = window.__game
      return e.state.phase === 'PAUSED' && e.view.figures.size === 3 &&
        !e.ui.el.trans.getClientRects().length && !document.querySelector('#graphics-recovery')
    })
    await page.evaluate(() => {
      const e = window.__game
      e.resume(false)
      window.glLoss.loseContext()
    })
    await wait(() => window.__game.lost)
    await page.evaluate(() => window.glLoss.restoreContext())
    await wait(() => !window.__game.lost)
    await test('A second loss during play also pauses', () => window.__game.state.phase === 'PAUSED')
  }
  await test('Compatible stills restore the live camera and reject a different world', () => {
    const e = window.__game
    const frame = JSON.parse(JSON.stringify(e.capture()))
    const prior = e.camera.position.toArray()
    frame.camera[0] += 0.05
    const rendered = e.replay(frame, () => e.camera.position.x === frame.camera[0])
    if (!rendered || !e.camera.position.toArray().every((v, i) => v === prior[i])) return false
    frame.identity.seed = 'incompatible'
    try { e.replay(frame) } catch { return true }
    return false
  })
  await page.keyboard.press('F2')
  await wait(() => window.__game.inspector && !document.querySelector('#inspector-stats').hidden)
  await test('Inspector reports lighting, memory, roles and entry timings', () => {
    const d = window.__game.diagnostics()
    return d.memory.bytes > 0 && d.lights.total > 0 && d.actors.pursuer &&
      d.entryMs.generate >= 0 && d.entryMs.spawnReady > 0
  })
  await page.keyboard.press('Escape')
  await wait(() => !window.__game.inspector)
  await page.context().close()
}
