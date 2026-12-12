import { applyFamilyMaterials } from './gbufferMaterials.js'
import { worldSurfaceSet } from '../world/surfaceSet.js'

// One binding for live play and the deferred editor look. Camera, cutaways
// and fog remain with the caller. An authored palette takes precedence.
export function setLandmarks(materials, enabled) {
  for (const name of ['carpet','wallpaper','stairTread']) {
    const material = materials[name]
    if (!material?.defines || ('LANDMARK_TRIAL' in material.defines) === enabled) continue
    if (enabled) material.defines.LANDMARK_TRIAL = 1
    else delete material.defines.LANDMARK_TRIAL
    material.needsUpdate = true
  }
}

export function bindAppearance(renderer, deferred, materials, family, options) {
  setLandmarks(materials, new URLSearchParams(globalThis.location?.search).get('landmarks') === '1')
  const identity = options.palette ?? family
  const palette = applyFamilyMaterials(materials, renderer, identity, options)
  deferred.setGlassMaterial?.(materials.glass)
  deferred.applyPalette(palette)
  return { palette, identity, set: worldSurfaceSet(identity, options.seed) }
}

export function activeArt(materials) {
  const maps = new Set()
  for (const slot of ['wallpaper', 'carpet', 'ceiling']) {
    const u = materials[slot].uniforms
    for (const name of ['map', 'tDetail', 'tMapArray', 'tDetailArray']) {
      const texture = u[name]?.value
      if (texture?.isTexture) maps.add(texture)
    }
  }
  const decal = materials.decal?.uniforms?.tDecal.value
  if (decal) maps.add(decal)
  return maps
}
