#!/usr/bin/env node

// Streaming generation cost per frame. Headless CPU evidence only: it loads a
// level with the full reference prewarm, then walks the streaming
// origin in a straight line at sprint speed, one ChunkManager.update() per
// simulated frame, with real chunk generation and meshing. performance.now()
// brackets every _buildNext() and every district-plan candidate, so the
// report shows the worst single build, the worst candidate and the worst
// generation total of one frame, and how many builds still ran plan
// candidates themselves. It does NOT measure rendering, GPU time or the
// light-grid bake.
//
//   node scripts/benchmark-streaming-builds.mjs [--family office|all]
//     [--seed text] [--chunks n] [--hz n] [--sync-plans] [--json]
//
// --sync-plans turns the per-frame district planning off, so every plan runs
// inside the build that needs it (the behaviour before plans were stepped).

import { performance } from 'node:perf_hooks'
import * as THREE from 'three'

import { ChunkManager } from '../src/world/ChunkManager.js'
import { createGeometries, disposeGeometries } from '../src/render/geometries.js'
import { hashStr } from '../src/world/core/hash.js'
import { forcedFamilyConfig } from '../src/world/families/forced.js'
import { familySpawn } from '../src/world/families/hooks.js'
import { LIMINAL_FAMILY_IDS } from '../src/world/families/ids.js'
import { LEGACY_FAMILIES } from '../src/world/families/registry.js'
import { bakeStats, recentBakes, tileCache } from '../src/world/tiles/tileCache.js'
import { createExitPlacement } from '../src/core/exitPlacement.js'
import {
  CHUNK_WORLD,
  SPRINT_SPEED,
  STREAM_BUILD_BUDGET_MS,
  WORLD_GEN_VERSION,
} from '../src/world/constants.js'
import { familiesWith } from '../src/world/families/registry.js'
import { officePlanCandidatesBuilt } from '../src/world/zones/officePlan.js'

const BUILDING_FAMILIES = familiesWith('buildingMatrices')
const WORLDS = [...LEGACY_FAMILIES, ...LIMINAL_FAMILY_IDS]
// Walk direction: mostly +x with a drift in z, so new rows AND new columns of
// chunks (and of districts) stream in along the way.
const DIR_X = 0.94
const DIR_Z = 0.34

function parseArgs(argv) {
  const out = { family: 'office', seed: 'perf1', chunks: 18, hz: 60, syncPlans: false, json: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--family') out.family = argv[++i]
    else if (a === '--seed') out.seed = argv[++i]
    else if (a === '--chunks') out.chunks = Math.max(1, Number(argv[++i]) | 0)
    else if (a === '--hz') out.hz = Math.max(1, Number(argv[++i]) || 60)
    else if (a === '--sync-plans') out.syncPlans = true
    else if (a === '--json') out.json = true
    else if (a === '--help' || a === '-h') {
      console.log(
        'usage: benchmark-streaming-builds.mjs [--family office|all|every] [--seed text] ' +
        '[--chunks n] [--hz n] [--sync-plans] [--json]'
      )
      process.exit(0)
    }
  }
  return out
}

function summary(values) {
  if (!values.length) return { count: 0, p50: 0, p95: 0, p99: 0, max: 0 }
  const sorted = [...values].sort((a, b) => a - b)
  const at = (q) => sorted[Math.ceil(q * sorted.length) - 1]
  const round = (v) => +v.toFixed(2)
  return {
    count: sorted.length,
    p50: round(at(0.5)),
    p95: round(at(0.95)),
    p99: round(at(0.99)),
    max: round(sorted.at(-1)),
  }
}

function measure(family, options) {
  if (!WORLDS.includes(family)) throw new Error('Unknown family ' + family)
  const material = new THREE.MeshBasicMaterial()
  const materials = new Proxy({}, { get: () => material })
  const geom = createGeometries()
  const cm = new ChunkManager(new THREE.Scene(), hashStr(`${options.seed}#1`), materials, geom)
  cm.config = forcedFamilyConfig(family)
  const spawn = familySpawn(cm.config, cm.seed)
  const exit = createExitPlacement(options.seed, 1, cm.seed, cm.config)
  cm.setSpawn(spawn)
  cm.setExit(exit.cx, exit.cy, exit.cz, exit.lx, exit.lz)
  cm.reset()
  cm.updateVisibility(0, null)
  cm.setDisplayRate(options.hz)
  if (options.syncPlans) cm._planPending = () => false

  // Synchronous reference used by direct starts and captures.
  const t0 = performance.now()
  cm.prewarm(spawn.x, spawn.z, 0)
  const prewarmMs = performance.now() - t0
  const prewarmChunks = cm.chunks.size

  const builds = []
  const planSteps = []
  const planningBuilds = [] // builds that still ran plan candidates themselves
  let frameMs = 0
  const timed = (name, into) => {
    const original = cm[name]
    cm[name] = function (...args) {
      const candidates = officePlanCandidatesBuilt()
      const t = performance.now()
      const result = original.apply(this, args)
      const ms = performance.now() - t
      into.push(ms)
      frameMs += ms
      if (into === builds && officePlanCandidatesBuilt() > candidates) planningBuilds.push(ms)
      return result
    }
  }
  timed('_buildNext', builds)
  timed('_stepPlan', planSteps)

  const step = SPRINT_SPEED / options.hz
  const frames = Math.ceil((options.chunks * CHUNK_WORLD) / step)
  const frameTotals = []
  const completeUpdates = []
  const buildingUpdates = []
  cm.measureStreaming = true
  let px = spawn.x
  let pz = spawn.z
  const startBake = bakeStats.count
  let lastBake = startBake
  const queued = new WeakMap()
  const waitFrames = []
  const coldUpdates = []
  let peakQueue = 0
  for (let frame = 0; frame < frames; frame++) {
    px += DIR_X * step
    pz += DIR_Z * step
    frameMs = 0
    cm.update(px, pz, 0)
    completeUpdates.push(cm.lastStream.ms)
    peakQueue = Math.max(peakQueue, cm.queue.length)
    let age = 0
    for (const req of cm.queue) {
      if (!queued.has(req)) queued.set(req, frame)
      age = Math.max(age, frame - queued.get(req))
    }
    if (cm.queue.length) waitFrames.push(age)
    if (bakeStats.count !== lastBake) {
      lastBake = bakeStats.count
      coldUpdates.push(cm.lastStream.ms)
    }
    if (cm.lastStream.built > 0) buildingUpdates.push(cm.lastStream.ms)
    if (frameMs > 0) frameTotals.push(frameMs)
  }
  // Whatever the walk left queued when it stopped still has to be paid.
  let tail = 0
  while (cm.queue.length && tail++ < 10000) {
    frameMs = 0
    cm.update(px, pz, 0)
    if (frameMs > 0) frameTotals.push(frameMs)
  }

  const budgetMs = +(STREAM_BUILD_BUDGET_MS * cm._budgetScale).toFixed(2)
  const report = {
    family,
    seed: options.seed,
    versions: { generator: WORLD_GEN_VERSION, three: THREE.REVISION },
    hz: options.hz,
    budgetMs,
    planning: options.syncPlans ? 'inside the build' : 'one candidate per frame',
    prewarm: { ms: +prewarmMs.toFixed(1), chunks: prewarmChunks },
    walk: { frames, chunksCrossed: options.chunks, framesGenerating: frameTotals.length },
    buildMs: summary(builds),
    buildsThatPlanned: summary(planningBuilds),
    planStepMs: summary(planSteps),
    frameGenerationMs: summary(frameTotals),
    walkUpdateMs: summary(completeUpdates),
    walkBuildingUpdateMs: summary(buildingUpdates),
    coldUpdates: summary(coldUpdates), coldBakeMs: summary(recentBakes(startBake)),
    bakes: bakeStats.count - startBake, cache: tileCache.stats(),
    peakQueue, oldestQueuedFrames: summary(waitFrames), tailFrames: tail,
    framesOver: {
      budget: frameTotals.filter((ms) => ms > budgetMs).length,
      '6ms': frameTotals.filter((ms) => ms > 6).length,
      '8ms': frameTotals.filter((ms) => ms > 8).length,
    },
  }
  cm.reset()
  material.dispose()
  disposeGeometries(geom)
  return report
}

function line(label, s) {
  return `  ${label.padEnd(22)} n=${String(s.count).padStart(5)}  p50 ${s.p50.toFixed(2)}  ` +
    `p95 ${s.p95.toFixed(2)}  p99 ${s.p99.toFixed(2)}  max ${s.max.toFixed(2)} ms`
}

const options = parseArgs(process.argv.slice(2))
const families = options.family === 'every' ? WORLDS : options.family === 'all' ? BUILDING_FAMILIES : [options.family]
const reports = families.map((family) => measure(family, options))
if (options.json) {
  console.log(JSON.stringify(reports, null, 2))
} else {
  for (const r of reports) {
    console.log(
      `${r.family} (seed ${r.seed}, ${r.hz} Hz, budget ${r.budgetMs} ms, plans ${r.planning})`
    )
    console.log(
      `  prewarm ${r.prewarm.ms} ms / ${r.prewarm.chunks} chunks; walk ${r.walk.frames} frames, ` +
      `${r.walk.chunksCrossed} chunks, ${r.walk.framesGenerating} frames generating`
    )
    console.log(line('_buildNext', r.buildMs))
    console.log(line('  of those, planning', r.buildsThatPlanned))
    console.log(line('district plan step', r.planStepMs))
    console.log(line('generation per frame', r.frameGenerationMs))
    console.log(line('all walk updates', r.walkUpdateMs))
    console.log(line('walk updates building', r.walkBuildingUpdateMs))
    console.log(
      `  frames over budget ${r.framesOver.budget}, over 6 ms ${r.framesOver['6ms']}, ` +
      `over 8 ms ${r.framesOver['8ms']}`
    )
  }
}
