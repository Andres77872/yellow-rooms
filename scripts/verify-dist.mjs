// Audit the production graph as well as copied public files. A stale build
// directory must not silently publish an extra entry or an unused worker.
import { strict as assert } from 'node:assert'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { worldIds } from '../src/spatial/catalog.js'
import bestiary from '../src/entities/bestiary.json' with { type: 'json' }

const dist = process.env.YR_DIST || 'dist'
const read = file => readFileSync(join(dist, file))
const manifest = JSON.parse(read('.vite/manifest.json'))
const entries = Object.values(manifest)
assert.deepEqual(entries.filter(e => e.isEntry).map(e => e.src), ['index.html'])
assert.deepEqual(manifest['index.html'].dynamicImports, ['src/spatial/engine.js'])
assert.equal(existsSync(join(dist, 'editor.html')), false)
assert.deepEqual(entries.filter(e => e.isWorkerEntry).map(e => e.src).sort(), [
  'src/spatial/certifyWorker.js', 'src/spatial/inspectWorker.js',
  'src/spatial/pathWorker.js', 'src/spatial/render/lighting/fieldWorker.js',
  'src/spatial/render/lighting/traceWorker.js', 'src/spatial/worker.js',
])
const scripts = readdirSync(join(dist, 'assets')).filter(name => name.endsWith('.js'))
const files = new Set(entries.map(e => e.file))
for (const script of scripts) assert(files.has('assets/' + script), 'Unlisted script ' + script)
const page = new Set(['index.html', 'src/spatial/engine.js'])
let pageBytes = 0
for (const key of page) {
  const item = manifest[key]
  for (const edge of item.imports ?? []) page.add(edge)
  const source = read(item.file)
  assert.doesNotMatch(source.toString(), /btn-editor|world-mode|tracerWorker|poolTileWorker|\.yrmap/)
  pageBytes += gzipSync(source).length
}
let startupBytes = pageBytes
for (const entry of entries) {
  if (entry.isWorkerEntry && ['fieldWorker', 'traceWorker', 'certifyWorker', 'worker'].includes(entry.name))
    startupBytes += gzipSync(read(entry.file)).length
}
assert.equal(worldIds.length, 17)
for (const id of worldIds) {
  const folder = id === 'office' ? '' : id + '/'
  for (const role of ['husk', 'pursuer', 'stalker']) {
    assert(bestiary[id][role])
    const model = read('models/enemies/' + folder + role + '.glb')
    assert.equal(model.toString('ascii', 0, 4), 'glTF')
  }
  assert.equal(read('music/' + id + '.mid').toString('ascii', 0, 4), 'MThd')
}
console.log({ worlds: worldIds.length, pageScripts: page.size, pageGzip: pageBytes, startupGzip: startupBytes })
