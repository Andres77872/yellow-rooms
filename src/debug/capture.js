import * as THREE from 'three'
import { EYE_H, WORLD_GEN_VERSION, worldToCell } from '../world/constants.js'
import { groundHeightAt } from '../player/ground.js'
import { GRAPHICS_KEYS } from '../core/graphics.js'
import { GRID_SCHEMA_VERSION } from '../world/lightGrid/gridSpec.js'
import { SURFACE_SCHEMA_VERSION } from '../render/surfaces.js'
import { LOOK_SCHEMA_VERSION } from '../render/lookProfile.js'
import { RENDER_FEATURES } from '../render/renderFeatures.js'

// Deterministic capture/replay descriptor (engine-improvement R0, chapter 07
// "evidence record"). A capture names everything that decides the pixels of
// one frame — world identity (family, seed text, level, generator version),
// camera pose, simulation time, lighting schema versions, look profile,
// quality, render size and renderer revision — so a before/after comparison
// or a device report can be reproduced exactly. Procedural textures are
// seeded (textures.js) and grid flicker is a pure function of time, so a
// frozen replay is pixel-stable apart from GPU/driver differences.
//
// Console: __game.capture() -> JSON-able object; __game.applyCapture(obj)
// rebuilds the world if needed, places the camera and freezes time there.
//
// Schema 2 (chapter 14): enemies (placed and frozen on replay, so shadow
// captures include their capsules), the look's version, the landed render
// features, the resolved per-feature tiers and the GPU class, and the feet
// height (camera.y: on a stair ramp it is anywhere within ~2.8 m of the
// storey base). Schema 1 captures, and captures without camera.y, still
// load: their feet stand on the ground under the pose.

export const CAPTURE_SCHEMA = 2
const SUPPORTED_SCHEMAS = [1, 2]
const ENEMY_KINDS = ['stalker', 'pursuer', 'husk']

// A strict record describes a reproducible still. Refuse to substitute
// another preset, backing size, shader build or rig. Legacy records are poses.
const GRADE = ['vignette', 'grain', 'aberration', 'dead', 'sensorNoise']
const actorNodes = enemy => {
  const nodes = []
  enemy.mesh?.traverse?.(node => { if (node.isBone) nodes.push(node) })
  return nodes
}
function signature(engine) {
  const d = engine.deferred
  return {
    version: 1, build: import.meta.url.split('/').at(-1), backend: 'webgl2',
    backing: [d.gBuffer?.width ?? 0, d.gBuffer?.height ?? 0],
    shaftScale: d.volUniforms?.uScale.value ?? null,
    packedHDR: !!d.packedHDR,
    reflections: d.quality?.reflectionQuality ?? null,
    windowLight: !!d.quality?.windowLight,
    landmarks: !!engine.materials?.carpet?.defines?.LANDMARK_TRIAL,
    controls: ['look', 'cameraFx', 'sensor', 'noise', 'motionBlur', 'outline', 'dynamicRes', 'pathTracer', 'surfaceDetail', 'decalDetail']
      .map(k => engine.settings.get(k) ?? null),
    models: (engine.enemies ?? []).map(e => [e.modelState ?? null, actorNodes(e).length]),
    furniture: [...(engine.furnitureModels?.geometries?.keys() ?? [])].sort(),
  }
}

function assertReady(engine) {
  if (engine._disposed || engine._graphicsState || engine._loading || engine.deferred.lightingPending ||
      engine.deferred.pathTraceHook?.enabled || engine.pathTrace?.active ||
      engine.deferred.look?.id !== engine.settings.get('look')) {
    throw new Error('Strict capture requires settled raster rendering')
  }
}

function validateStrict(engine, desc) {
  assertReady(engine)
  const current = captureState(engine)
  for (const field of ['versions', 'look', 'lookVersion', 'quality', 'render', 'features', 'tiers', 'variant', 'grid', 'preset']) {
    if (JSON.stringify(desc[field]) !== JSON.stringify(current[field])) throw new Error('Incompatible capture ' + field)
  }
  if (JSON.stringify(desc.strict.signature) !== JSON.stringify(signature(engine))) {
    throw new Error('Incompatible capture build, backing size, controls or assets')
  }
  const tuple = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite)
  if (desc.schema !== CAPTURE_SCHEMA || typeof desc.strict.dipping !== 'boolean' ||
      !tuple(desc.strict.camera, 7) || !tuple(desc.camera?.pos, 2) ||
      ![desc.camera.yaw, desc.camera.pitch, desc.camera.fov].every(Number.isFinite) ||
      !Number.isInteger(desc.camera.floor) || !Number.isFinite(desc.camera.y) ||
      typeof desc.world?.seed !== 'string' || !desc.world.seed.trim() || typeof desc.world.family !== 'string' ||
      !Number.isSafeInteger(desc.world.level) || desc.world.level < 1 || desc.camera.fov <= 0 || desc.camera.fov >= 180 ||
      !Array.isArray(desc.strict.grade) || desc.strict.grade.length !== GRADE.length ||
      desc.strict.grade.some(v => v != null && !Number.isFinite(v)) ||
      !Array.isArray(desc.enemies) || !Array.isArray(desc.strict.bones) ||
      desc.enemies.some(actor => !actor || !Number.isFinite(actor.yaw) || (actor.pos && !tuple(actor.pos, 3))) ||
      !Number.isSafeInteger(desc.strict.frame) || desc.strict.frame < 0 || !Number.isFinite(desc.time) ||
      desc.enemies?.length !== (engine.enemies?.length ?? 0) ||
      desc.strict.bones?.length !== desc.enemies?.length ||
      desc.strict.bones.some((pose, i) => !Array.isArray(pose) ||
        pose.length !== actorNodes(engine.enemies[i]).length || pose.some(bone => !tuple(bone, 10)))) {
    throw new Error('Invalid strict camera or actor state')
  }
}

export function captureState(engine, { strict = false, frame = 0 } = {}) {
  if (strict) {
    assertReady(engine)
    if (!Number.isSafeInteger(frame) || frame < 0) throw new Error('Invalid strict frame')
  }
  const c = engine.controller
  const cam = engine.camera
  const d = engine.deferred
  const r = engine.renderer
  const size = r.getSize?.(new THREE.Vector2()) ?? { x: 0, y: 0 }
  const quality = {}
  for (const k of GRAPHICS_KEYS) quality[k] = engine.settings.get(k)
  return {
    schema: CAPTURE_SCHEMA,
    ...(strict ? { strict: {
      signature: signature(engine), frame, dipping: engine._dipActive > 0,
      camera: [...cam.position.toArray(), ...cam.quaternion.toArray()],
      grade: GRADE.map(key => d.grade?.[key]?.value ?? null),
      bones: (engine.enemies ?? []).map(e => actorNodes(e).map(n =>
        [...n.position.toArray(), ...n.quaternion.toArray(), ...n.scale.toArray()])),
    } } : {}),
    versions: {
      generator: WORLD_GEN_VERSION,
      grid: GRID_SCHEMA_VERSION,
      surface: SURFACE_SCHEMA_VERSION,
      look: LOOK_SCHEMA_VERSION,
      three: THREE.REVISION,
    },
    world: {
      family: engine.state.mapFamily,
      seed: engine.state.seedText,
      level: engine.state.level,
    },
    camera: {
      pos: [c.pos.x, c.pos.z],
      y: c.pos.y,
      floor: c.floor,
      yaw: c.yaw,
      pitch: c.pitch,
      fov: cam.fov,
    },
    time: engine._time,
    // Bad-tube strobe depth/rate at `time` depend on it (reduceFlicker).
    reduceFlicker: engine.settings.get('reduceFlicker') !== false,
    flashlight: !!engine.state.flashlightOn,
    look: d.look?.id ?? null,
    lookVersion: d.look?.version ?? null,
    grid: !!d.gridActive,
    quality,
    preset: engine.settings.get('preset'),
    tiers: d.quality
      ? {
          shadow: d.quality.shadow?.tier ?? null,
          flash: d.quality.flash?.tier ?? null,
          ao: d.quality.ao?.tier ?? null,
          vol: d.quality.vol?.tier ?? null,
        }
      : null,
    variant: d.variant ?? null,
    features: [...RENDER_FEATURES],
    gpu: engine.gpu ? { cls: engine.gpu.cls, autoPreset: engine.gpu.autoPreset } : null,
    enemies: (engine.enemies ?? []).map((e, i) => ({
      kind: ENEMY_KINDS[i] ?? `enemy${i}`,
      pos: e.pos ? [e.pos.x, e.pos.y, e.pos.z] : null,
      yaw: e.mesh?.rotation?.y ?? 0,
      active: !!e.active,
      visible: !!e.mesh?.visible,
      model: e.modelState === 'glb' ? 'glb' : 'fallback',
    })),
    render: { width: size.x, height: size.y, pixelRatio: r.getPixelRatio?.() ?? 1 },
  }
}

// Replay a capture. `freeze` (default) stops the simulation and pins the
// clock so flicker, grain and sensor noise hold still between screenshots.
export function applyCapture(engine, desc, options = {}) {
  if (!desc?.strict) {
    if (engine.deferred.captureFrame != null) engine.resumeFromCapture()
    return placeCapture(engine, desc, options)
  }
  if (options.freeze === false) throw new Error('Strict stills require freeze')
  validateStrict(engine, desc)
  // A strict replay must never race an async optional-family import.
  if (desc.world.family !== engine.state.mapFamily && engine._configFor) {
    const f = engine._configFor(desc.world.family)
    if (f.family !== desc.world.family || !engine.canReplayFamily(desc.world.family)) {
      throw new Error('Incompatible capture family. Load that map before strict replay.')
    }
  }
  engine._captureHistory ??= {
    frame: engine.deferred.signalUniforms?.uFrame.value,
    dropout: engine.deferred._dropoutNext, lastTime: engine.deferred._lastTime,
  }
  try {
    const result = placeCapture(engine, desc, options)
    engine.deferred.captureFrame = desc.strict.frame % 4096
    engine._updateFlicker?.(0, desc.strict.dipping)
    GRADE.forEach((key, i) => {
      const value = desc.strict.grade[i]
      if (Number.isFinite(value)) engine.deferred.grade[key].value = value
    })
    return result
  } catch (err) {
    engine.resumeFromCapture()
    throw err
  }
}

function placeCapture(engine, desc, { freeze = true } = {}) {
  if (!desc || !SUPPORTED_SCHEMAS.includes(desc.schema)) throw new Error('unsupported capture schema')
  const { world, camera } = desc
  const state = engine.state
  const sameWorld =
    state.seedText === world.seed && state.mapFamily === world.family && state.level === world.level
  if (!sameWorld) {
    engine.startRun(world.seed, world.family)
    if (world.level > 1) {
      state.level = world.level
      state.resetLevel()
      engine._setupLevel()
    }
  }
  if (desc.look && engine.settings.get('look') !== desc.look) engine._applySetting('look', desc.look)
  // The capture's flicker profile, applied at runtime only: a replay must not
  // switch off a player's photosensitivity setting behind their back (the
  // frame is frozen anyway; resumeFromCapture restores the stored choice).
  // Captures that predate the field keep the current profile.
  if (typeof desc.reduceFlicker === 'boolean') engine._setFlickerProfile(desc.reduceFlicker)
  const [x, z] = camera.pos
  engine.controller.teleport(x, z, camera.floor, camera.yaw)
  engine.controller.pitch = camera.pitch
  engine.cm.prewarm(x, z, camera.floor)
  // Teleport stands the body on the storey base; the frozen frame never runs
  // the controller's ground snap, so restore the captured feet height.
  const feetY = Number.isFinite(camera.y) ? camera.y : groundHeightAt(engine.cm, x, z, camera.floor)
  engine.controller.pos.y = feetY
  // The same stair-transit visibility live play had there (Engine._tick).
  const transit = engine.cm.stairAt?.(worldToCell(x), worldToCell(z), camera.floor) ?? null
  engine._transitStair = transit
  engine.cm.updateVisibility(camera.floor, transit)
  engine.camera.fov = camera.fov
  engine.camera.updateProjectionMatrix()
  engine.camera.position.set(x, feetY + EYE_H, z)
  engine.camera.rotation.set(camera.pitch, camera.yaw, 0, 'YXZ')
  if (desc.strict) {
    engine.camera.position.fromArray(desc.strict.camera)
    engine.camera.quaternion.fromArray(desc.strict.camera, 3)
  }
  engine._updateCameraMatrices()
  state.flashlightOn = !!desc.flashlight
  engine.deferred.lightUniforms.uFlashOn.value = state.flashlightOn ? 1 : 0
  engine._time = desc.time
  // Enemies (schema 2): placed and held still by the capture freeze. An
  // entry without a position only sets activity and visibility.
  if (Array.isArray(desc.enemies)) {
    desc.enemies.forEach((e, i) => {
      const enemy = engine.enemies?.[i]
      if (!enemy || !e) return
      enemy.active = !!e.active
      if (desc.strict) actorNodes(enemy).forEach((node, j) => {
        const pose = desc.strict.bones[i][j]
        node.position.fromArray(pose)
        node.quaternion.fromArray(pose, 3)
        node.scale.fromArray(pose, 7)
      })
      if (e.pos) enemy.pos?.set?.(e.pos[0], e.pos[1], e.pos[2])
      if (enemy.mesh) {
        if (e.pos) enemy.mesh.position.set(e.pos[0], e.pos[1] + (enemy.meshYOffset ?? 0), e.pos[2])
        enemy.mesh.rotation.y = e.yaw ?? 0
        enemy.mesh.visible = !!e.visible
      }
    })
  }
  // Nothing ticks while frozen, so the frame-loop derived state is rebuilt
  // here from the replayed pose, in _tick's order: the capsules always (a
  // capture without enemies must not keep the previous world's), then the
  // torch bounce light, which raycasts against them. The bounce filter is
  // cleared first: an active one would lerp towards the new hit point with
  // weight 0 at dt = 0 and keep the pre-replay position and colour.
  engine._updateOccluders?.()
  engine.torchBounce?.reset?.()
  engine._updateTorch?.(0)
  engine._refreshLamps()
  engine.deferred.resetAdaptation()
  // A look or tier change that needs a new lighting build commits only when
  // that build links; meter again then, so a frozen capture (dt = 0) is
  // exposed for the build it records. Tooling awaits whenLightingReady().
  if (!desc.strict) engine.deferred.whenLightingReady?.().then(() => {
    if (!engine._disposed && engine.captureFrozen) engine.deferred.resetAdaptation()
  })
  engine.captureFrozen = !!freeze
  return desc
}
