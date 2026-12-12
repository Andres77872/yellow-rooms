import { loadGenerators } from './generators.js'
import { loadHooks } from './hooks.js'
import { loadPlanners } from './planners.js'

// One generation domain. A failed request must not masquerade as a
// disabled family or leave a permanent rejected promise in the registry.
let loading
let loaded = !import.meta.env?.PROD

export function optionalMapsReady() {
  return loaded
}

export function loadOptionalMaps() {
  if (loaded) return Promise.resolve()
  return loading ??= Promise.all([loadGenerators(), loadHooks(), loadPlanners()]).then(() => {
    loaded = true
  }).finally(() => { loading = null })
}
