import { REVISION } from 'three'
import { percentile } from '../render/PassTimer.js'
import { viewBytes } from '../render/resources.js'
import { LOOK_SCHEMA_VERSION } from '../render/lookProfile.js'
import { GRAPHICS_KEYS } from '../core/graphics.js'

const HISTORY = 300
const visualKeys = [...GRAPHICS_KEYS, 'preset', 'look', 'noise', 'sensor', 'cameraFx', 'reduceFlicker']
const ms = n => Math.round(n * 10) / 10
function distribution(samples) {
  const sorted = samples.filter(Number.isFinite).sort((a, b) => a - b)
  return { count: sorted.length, p50: percentile(sorted, 0.5), p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99) }
}

export class PerformanceLog {
  constructor() {
    this.reset()
  }
  reset() {
    this.interval = []
    this.cpu = []
    this.gpu = []
    this.cursor = 0
    this.last = null
  }
  record(now, cpu, gpu) {
    if (this.last !== null) {
      const i = this.cursor++ % HISTORY
      this.interval[i] = ms(now - this.last)
      this.cpu[i] = ms(cpu)
      this.gpu[i] = Number.isFinite(gpu) ? ms(gpu) : null
    }
    this.last = now
  }
  report() {
    return { intervalMs: distribution(this.interval), cpuMs: distribution(this.cpu), gpuMs: distribution(this.gpu) }
  }
}

// Each worker is timed separately. Durations overlap and must not be summed.
export class EntryTimings {
  constructor() {
    this.start = performance.now()
    this.phases = {}
  }
  mark(name, from = this.start) {
    this.phases[name] = ms(performance.now() - from)
  }
  async time(name, task) {
    const from = performance.now()
    try { return await task } finally { this.mark(name, from) }
  }
}

function identity(e) {
  const { data } = e.space
  const { width, height } = e.renderer.domElement
  return {
    schema: 1, three: REVISION, lookSchema: LOOK_SCHEMA_VERSION,
    version: data.version, family: data.family, seed: data.seed, level: data.level,
    attempt: data.attempt, dimensions: data.dimensions ?? null, region: data.region ?? null,
    width, height, hdr: e.view.finish.hdr, tier: e.space.fieldTier,
    settings: Object.fromEntries(visualKeys.map(k => [k, e.settings.get(k)])),
    models: [...e.view.figures].map(([name, f]) => [name, !!f.fallback]),
  }
}

export function diagnostics(e) {
  const { view, encounter, budget } = e
  const active = viewBytes(view)
  const neighbour = viewBytes(e.stream?.prepared?.view)
  return {
    entryMs: { ...e.entry?.phases },
    ...e.metrics.report(),
    memory: { active, neighbour, bytes: active.bytes + (neighbour?.bytes ?? 0) },
    scale: budget.dynamic ? budget.drs.scale : e.settings.get('renderScale'),
    targetMs: ms(budget.drs.budgetMs),
    lights: { active: view.lamps.activeCount ?? 0, total: view.lamps.lights.length },
    actors: Object.fromEntries((encounter?.list ?? []).map(a => [a.kind,
      { state: a.stateLabel, path: a.route.length, waiting: a.busy, failed: !!a.failed }])),
  }
}

function transform(node) {
  return [...node.position.toArray(), ...node.quaternion.toArray(), ...node.scale.toArray()]
}
function place(node, t) {
  node.position.fromArray(t)
  node.quaternion.fromArray(t, 3)
  node.scale.fromArray(t, 7)
}
function rigNodes(root) {
  const nodes = [root]
  root.traverse(n => { if (n.isBone) nodes.push(n) })
  return nodes
}

export function captureFrame(e) {
  if (!e.ready || e.lost || e.relighting || e.crossing || e.view.surfaces.missing.length)
    throw Error('Wait for a complete, stable scene before capturing.')
  const { view, camera, state, cycle } = e
  const { actorCount, actorOccluder, actorCapsules } = view.common
  return {
    identity: identity(e), camera: transform(camera), fov: camera.fov,
    time: view.common.time.value, amount: e.space.amount,
    mechanism: { target: cycle.target, seconds: cycle.time, actions: cycle.actions.slice() },
    torch: state.flashlightOn ? 39 : 0, danger: 1 - state.sanity,
    grain: view.finish.uniforms.grain.value, actors: e.encounter?.snapshot() ?? {},
    figures: [...view.figures.values()].map(({ object }) => ({
      visible: object.visible, transforms: rigNodes(object).map(transform),
    })),
    count: actorCount.value, occluders: Array.from(actorOccluder.value),
    capsules: Array.from(actorCapsules.value),
  }
}

const numeric = (a, size) => Array.isArray(a) && a.length === size && a.every(Number.isFinite)
export function compatibleFrame(a, b) {
  return JSON.stringify(a?.identity) === JSON.stringify(b.identity) &&
    numeric(a.camera, 10) && a.fov > 0 && a.fov < 180 &&
    [a.time, a.amount, a.torch, a.danger, a.grain, a.fov].every(Number.isFinite) &&
    a.amount >= 0 && a.amount <= 1 && Number.isInteger(a.count) && a.count >= 0 && a.count <= 3 &&
    numeric(a.occluders, b.occluders.length) && numeric(a.capsules, b.capsules.length) &&
    Array.isArray(a.figures) && a.figures.length === b.figures.length &&
    a.figures.every((fig, i) => typeof fig?.visible === 'boolean' && Array.isArray(fig.transforms) &&
      fig.transforms.length === b.figures[i].transforms.length && fig.transforms.every(t => numeric(t, 10)))
}

// Replay a still on an already loaded level. No controller, actor, worker,
// audio clock or checkpoint advances. Restore even when pixel readback fails.
export function replayFrame(e, frame, read = canvas => canvas.toDataURL('image/png')) {
  const prior = captureFrame(e)
  if (!compatibleFrame(frame, prior)) throw Error('Incompatible spatial frame')
  const { view, camera, space } = e
  function apply(pose) {
    space.set(pose.amount)
    place(camera, pose.camera)
    camera.fov = pose.fov
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)
    let index = 0
    for (const { object } of view.figures.values()) {
      const fig = pose.figures[index++]
      object.visible = fig.visible
      rigNodes(object).forEach((node, i) => place(node, fig.transforms[i]))
      object.updateMatrixWorld(true)
    }
    view.common.actorCount.value = pose.count
    view.common.actorOccluder.value.set(pose.occluders)
    view.common.actorCapsules.value.set(pose.capsules)
    view.finish.uniforms.grain.value = pose.grain
    view.resetHistory()
    view.draw(pose.time, pose.torch, pose.danger, e.settings.get('reduceFlicker'))
  }
  try {
    apply(frame)
    return read(e.renderer.domElement)
  } finally {
    apply(prior)
    e.dirty = true
    if (e.inspector) e.inspector.dirty = true
  }
}
