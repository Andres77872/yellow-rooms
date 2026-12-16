// Run from the Yellow Rooms project root with Node 24.
// One sample per seed and family, level 1. Visibility is a topology proxy.
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const source = file => import(pathToFileURL(resolve('src', file)))
const { ChunkManager } = await source('world/ChunkManager.js')
const { CHUNK, CELL, worldToCell } = await source('world/constants.js')
const { hashStr } = await source('world/core/hash.js')
const { createExitPlacement } = await source('core/exitPlacement.js')
const { spawnHeading } = await source('core/spawnHeading.js')
const { familySpawn } = await source('world/families/hooks.js')
const { LEGACY_FAMILIES } = await source('world/families/registry.js')
const { LIMINAL_FAMILY_IDS } = await source('world/families/ids.js')
const { forcedFamilyConfig } = await source('world/families/forced.js')
const { generateChunk } = await source('world/generate.js')
const { buildStairCells } = await source('world/structures/stairCells.js')
const { hasLineOfSight, hasWalkableCorridor, cellBlocked } = await source('player/collision.js')

// Reuse the game's wall, aperture, column and stair queries, with only the
// chunks read by the rays. No meshes, timing, lighting or enemy simulation.
function localGeometry(seed, config, spawn, exit) {
  const cm = Object.create(ChunkManager.prototype)
  const chunks = new Map()
  cm._chunkAt = (gx, gz, cy) => {
    const cx = Math.floor(gx / CHUNK)
    const cz = Math.floor(gz / CHUNK)
    const key = [cx, cy, cz].join(',')
    if (!chunks.has(key)) {
      const here = p => p.cx === cx && p.cy === cy && p.cz === cz
      const clear = spawn.clearings.filter(here)
      const end = here(exit) ? { lx: exit.lx, lz: exit.lz } : null
      const data = generateChunk(seed, cx, cy, cz, config, end, clear.length ? clear : null)
      chunks.set(key, { cx, cy, cz, data, stairCells: buildStairCells(data, cx, cy, cz) })
    }
    return chunks.get(key)
  }
  return cm
}

function sample(config, text) {
  const seed = hashStr(text + '#1')
  const spawn = familySpawn(config, seed)
  const exit = createExitPlacement(text, 1, seed, config)
  const cm = localGeometry(seed, config, spawn, exit)
  const { x, z } = spawn
  const yaw = spawn.yaw ?? Math.atan2(x - exit.x, z - exit.z)
  const target = (angle, range) => [x - range * Math.sin(angle), z - range * Math.cos(angle)]
  const visible = (angle, range) => hasLineOfSight(cm, x, z, ...target(angle, range), 0)
  function viable(angle) {
    const [tx, tz] = target(angle, CELL)
    return !cellBlocked(cm, worldToCell(tx), worldToCell(tz), 0)
      && hasWalkableCorridor(cm, x, z, tx, tz, 0)
  }
  const fan = [-30, -15, 0, 15, 30]
  const seen = (angle, meters) => fan.filter(a => visible(angle + a * Math.PI / 180, meters)).length
  const steps = [0, -30, 30, -60, 60, -90, 90, -120, 120, -150, 150, 180]
  const turn = steps.find(deg => {
    const aim = yaw + deg * Math.PI / 180
    return viable(aim) && visible(aim, 6) && seen(aim, 6) >= 3
  })
  const selected = spawnHeading(cm, config.mapFamily.selected, spawn, yaw)
  return { text, yaw, selected, changed: selected !== yaw, clear: visible(selected, 3), open: seen(selected, 3) >= 3, floor: exit.cy, center3: visible(yaw, 3), fan3: seen(yaw, 3),
    forward3: viable(yaw), turn: turn ?? null }
}

const results = {}
for (const family of [...LEGACY_FAMILIES, ...LIMINAL_FAMILY_IDS]) {
  const config = forcedFamilyConfig(family)
  const rows = Array.from({ length: 32 }, (_, i) => sample(config, 'perf' + (i + 1)))
  const near = rows.filter(x => !x.center3)
  results[family] = {
    count: rows.length,
    centerBlocked: near.length,
    majorityBlocked: rows.filter(x => x.fan3 < 3).length,
    alternateAvailable: near.filter(x => x.turn !== null).length,
    alternateWithin90: near.filter(x => x.turn !== null && Math.abs(x.turn) <= 90).length,
    changed: rows.filter(x => x.changed).length,
    centerBlockedAfter: rows.filter(x => !x.clear).length,
    majorityBlockedAfter: rows.filter(x => !x.open).length,
    eligible: near.filter(x => x.fan3 < 3).length,
    choices: rows.filter(x => x.changed).map(x => [x.text, Math.round((x.selected - x.yaw) * 180 / Math.PI)]),
  }
}
console.log(JSON.stringify(results, null, 2))
