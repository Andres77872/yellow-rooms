import { LIMINAL_FAMILY_IDS } from './ids.js'

// Node tools and tests retain the synchronous lookup API. Production
// resolves the optional code before entering a world that needs it.
let GENERATORS = null
export async function loadGenerators() {
  GENERATORS ??= (await import('./generatorTable.js')).default
}
if (!import.meta.env?.PROD) await loadGenerators()

// The family's generator, or null for the legacy 5 and unknown ids.
export function familyGenerator(id) {
  if (!GENERATORS) {
    if (LIMINAL_FAMILY_IDS.includes(id)) throw new Error('Optional maps have not loaded')
    return null
  }
  return typeof id === 'string' && Object.hasOwn(GENERATORS, id) ? GENERATORS[id] : null
}
