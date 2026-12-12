// Shared by the active render passes and both settings panels.
export function blurBlock(look, cameraFx, shadowTier) {
  if (!(look?.motion.blur > 0)) return 'Motion blur needs Camcorder.'
  if (cameraFx === false) return 'Motion blur needs Camera FX.'
  if (shadowTier === 'low' || shadowTier === 'off') return 'Motion blur needs Medium or higher lamp shadows.'
  return ''
}

export const usesSignal = look => !!look?.signal.enabled
export const allowsInk = look => look?.outline !== false
