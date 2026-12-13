import { DEFAULT_GEOMETRY_RADIUS } from './proxyScene.js'

// Recenter immediately on a floor change or when the player crosses the
// margin. Coalesce streamed detail changes to avoid repeated scene builds.
export const REBUILD_DISTANCE = 12
export const GEOMETRY_RADIUS = DEFAULT_GEOMETRY_RADIUS + REBUILD_DISTANCE
export const MIN_REBUILD_INTERVAL_MS = 1000

export function worldKey(state, cm) {
  return JSON.stringify([cm?.seed ?? state?.seed, state?.seedText, state?.level, state?.mapFamily, cm?.worldRevision])
}

export function needsRebuild({ hasScene, key, sceneKey, floor, sceneFloor, eye, center, sameChunks, now, lastBuildAt }) {
  if (!hasScene || key !== sceneKey || floor !== sceneFloor) return true
  if (Math.hypot(eye.x - center.x, eye.z - center.z) > REBUILD_DISTANCE) return true
  return !sameChunks && now - lastBuildAt >= MIN_REBUILD_INTERVAL_MS
}

// Traced lighting only. The G-buffer, HUD and post passes keep their own
// resolution. The viewer spends its extra time on longer paths and detail.
const PROFILES = {
  realtime: {
    performance: { scale: 0.375, maxPixels: 70_000, maxBounces: 2 },
    balanced: { scale: 0.5, maxPixels: 140_000, maxBounces: 3 },
    quality: { scale: 0.75, maxPixels: 280_000, maxBounces: 4 },
  },
  viewer: {
    performance: { scale: 0.75, maxPixels: 250_000, maxBounces: 4 },
    balanced: { scale: 1, maxPixels: 540_000, maxBounces: 6 },
    quality: { scale: 1, maxPixels: 1_036_800, maxBounces: 8 },
  },
}

export function traceProfile(mode, quality) {
  const viewer = mode === 'viewer'
  const profiles = viewer ? PROFILES.viewer : PROFILES.realtime
  return {
    ...(profiles[quality] ?? profiles.balanced),
    maxSamples: viewer ? 2048 : 512,
    clampIndirect: viewer ? 10 : 3,
  }
}
