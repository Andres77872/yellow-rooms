import { LIMINAL_FAMILY_IDS } from './ids.js'

// Node tools and tests retain the synchronous lookup API. Production
// resolves the optional code before entering a world that needs it.
let PLANNERS = null
export async function loadPlanners() {
  PLANNERS ??= (await import('./plannerTable.js')).default
}
if (!import.meta.env?.PROD) await loadPlanners()

// The family's planner ({ structuresInTile, structureAt, verticalOpeningAt }),
// or null for the legacy 5 and unknown ids (including inherited Object keys).
export function familyPlanner(id) {
  if (!PLANNERS) {
    if (LIMINAL_FAMILY_IDS.includes(id)) throw new Error('Optional maps have not loaded')
    return null
  }
  return typeof id === 'string' && Object.hasOwn(PLANNERS, id) ? PLANNERS[id] : null
}
