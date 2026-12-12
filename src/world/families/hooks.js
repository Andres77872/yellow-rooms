import { CELL, CHUNK_WORLD, HUB_CELL, SPAWN_WORLD } from '../constants.js'
import { generateChunk } from '../generate.js'
import { resolveMapFamily } from '../mapFamily.js'
import { LIMINAL_FAMILY_IDS } from './ids.js'

// Node tools and tests retain the synchronous lookup API. Production
// resolves the optional code before entering a world that needs it.
let HOOKS = null
export async function loadHooks() {
  HOOKS ??= (await import('./hookTable.js')).default
}
if (!import.meta.env?.PROD) await loadHooks()

// The family's hooks module ({ spawn, exit, exitBounds, proofBox, exitAnchor }),
// or null for the legacy 5 and unknown ids.
export function hookOf(id) {
  if (!HOOKS) {
    if (LIMINAL_FAMILY_IDS.includes(id)) throw new Error('Optional maps have not loaded')
    return null
  }
  return typeof id === 'string' && Object.hasOwn(HOOKS, id) ? HOOKS[id] : null
}

// Today's spawn for the legacy 5: the hub cell of chunk (0,0) on storey 0,
// with the hub clearing ChunkManager has always carved (r = 1).
export const LEGACY_SPAWN = Object.freeze({
  cx: 0,
  cz: 0,
  lx: HUB_CELL,
  lz: HUB_CELL,
  yaw: null,
  x: SPAWN_WORLD,
  z: SPAWN_WORLD,
  clearings: Object.freeze([Object.freeze({ cx: 0, cy: 0, cz: 0, lx: HUB_CELL, lz: HUB_CELL, r: 1 })]),
})

const NO_CLEARINGS = Object.freeze([])

const selectedFamily = (config) => config?.mapFamily?.selected ?? 'office'

// Spawn of the world `config` selects (§8.1). Legacy (and unknown)
// families → LEGACY_SPAWN. A liminal hook returns a cell and chunk on
// storey 0 only (I7); the result adds world x/z and no clearings.
export function familySpawn(config, worldSeed) {
  const hook = hookOf(selectedFamily(config))?.spawn
  if (!hook) return LEGACY_SPAWN
  const seed = worldSeed >>> 0
  const s = hook({
    worldSeed: seed,
    config,
    profile: resolveMapFamily(config),
    generate: (cx, cy, cz) => generateChunk(seed, cx, cy, cz, config),
  })
  return Object.freeze({
    ...s,
    x: s.cx * CHUNK_WORLD + (s.lx + 0.5) * CELL,
    z: s.cz * CHUNK_WORLD + (s.lz + 0.5) * CELL,
    clearings: NO_CLEARINGS,
  })
}

// The exit hook of the world `config` selects (§8.2), or null for the legacy
// 5 (createExitPlacement then runs its legacy body unchanged). Called as
// hook({ worldSeed, level, config, profile, generate }) → {cx, cy, cz, lx, lz}.
export function familyExitHook(config) {
  return hookOf(selectedFamily(config))?.exit ?? null
}
