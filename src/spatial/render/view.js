import {
  BufferAttribute,
  CapsuleGeometry,
  BufferGeometry,
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  Scene,
  Vector2,
  Vector3,
  Vector4,
} from 'three'
import { capsuleSet, transformCapsules } from '../../render/enemyOccluders.js'
import {
  createEnemyModelLibrary, loadEnemyModels, disposeEnemyModels, createEnemyRig, ENEMY_MODEL_FILES,
} from '../../render/enemyModels.js'
import bestiary from '../../entities/bestiary.json' with { type: 'json' }
import { loadModel } from './staticModel.js'
import { addCasters, indexLights, partitionCasters, PointCasters } from './shadows.js'
import { coverageLayer, coverageMaterial, primeDepth } from './lighting/depth.js'
import { rainUniforms, underCanopy } from './lighting/rain.js'
import { Finish } from './finish.js'
import { photography } from './lighting/profiles.js'
import { LampCache } from './lamps.js'
import { Footprints, Surfaces, tideUniforms } from './surface.js'
import {
  Transmission,
  transmissionUniforms,
  transmissionLayer,
  waterPatches,
  WaterView,
} from './lighting/transmission.js'
import { Fixtures } from './fixtures.js'
import { installParts } from './parts.js'
import { BallPool } from './balls.js'
import { mirrorUniforms, Mirrors } from './mirrors.js'
import { sunUniforms, Sun } from './sun.js'
import { signs } from './signs.js'
import { motes } from './lighting/motes.js'
import { stamp } from './lighting/temporal.js'
import { droplets } from './atmosphere.js'

const unlit = new Set([
  'fluoro',
  'bulb',
  'signal',
  'skyhole',
  'litWindow',
  'frost',
  'clerestory',
  'wiredGlass',
  'nightGlass',
  'exit',
  'water',
  'glass',
  'mesh',
  'grate',
  'guard',
  'sodium',
  'cold',
  'pane',
  'poolwater',
  'tube',
  'reserve',
  'streamer',
  'unbound',
])
const overhead = new Vector3(0, 1, 0)
const shaftOrigin = new Vector3()
// The car pack shares one green body material. Instance only the paint;
// windows, lamps, rims and rubber retain the source materials.
const lacquer = [
  0xced1d4, 0x50565c, 0x1d3348, 0x6f221a, 0xd7cca2, 0x273028, 0x73a590, 0x281f22, 0x8a8993,
].map((hex) => new Color(hex).multiply(new Color(1 / 0.164, 1 / 0.345, 1 / 0.303)))

// A failed or slow download must never remove a role from the simulation.
// Use the same local-space capsule for the silhouette and its cast shadow.
export function fallbackFigure(kind, material) {
  const [{ a, b, r }] = capsuleSet(kind, 'fallback')
  const geometry = new CapsuleGeometry(r, b[1] - a[1], 6, 12)
  const count = geometry.attributes.position.count
  const tint = new Color({ stalker: 0x963d32, pursuer: 0x866f52, husk: 0xb6b89a }[kind])
  const colors = new Float32Array(3 * count)
  const surface = new Float32Array(2 * count)
  for (let i = 0; i < count; i++) {
    tint.toArray(colors, 3 * i)
    surface[2 * i] = 0.8
  }
  geometry.setAttribute('color', new BufferAttribute(colors, 3))
  geometry.setAttribute('surface', new BufferAttribute(surface, 2))
  return { object: new Mesh(geometry, material), fallback: true, height: b[1] - a[1] + 2 * r }
}

export class View {
  constructor(renderer, camera, space, quality = 'ultra') {
    const data = space.data,
      climate = data.climate
    this.renderer = renderer
    this.camera = camera
    this.space = space
    this.scene = new Scene()
    const profile = photography[data.family]
    this.finish = new Finish(renderer, camera, climate, profile)
    this.lamps = new LampCache(data, this.finish.hdr, renderer.capabilities.maxTextureSize)
    this.footprints = new Footprints()
    this.common = {
      wake: { value: this.footprints.contacts },
      ...rainUniforms(data),
      motionTime: { value: 0 },
      ...this.lamps.uniforms,
      ...tideUniforms(data.tide),
      ...mirrorUniforms(),
      ...sunUniforms(),
      ...transmissionUniforms(climate, profile),
      lensProjection: { value: camera.projectionMatrix },
      windowShadows: { value: true },
      diskRotation: { value: new Vector2(1, 0) },
      sunDisk: { value: climate.sunDisk ?? 0.006 },
      weather: { value: new Vector4(...(climate.weather ?? [0, 0, 0, 0])) },
      weatherTime: { value: 0 },
      upper: { value: new Color(climate.ambient).multiplyScalar(climate.intensity) },
      lower: { value: new Color(climate.bounce).multiplyScalar(climate.intensity * 0.48) },
      sun: { value: new Color(climate.sun ?? 0).multiplyScalar(climate.sunPower ?? 1) },
      sunDir: { value: new Vector3(...(climate.direction ?? [1, 2, -1])).normalize() },
      time: { value: 0 },
      amount: { value: 0 },
      neutral: { value: 0 },
      radiometry: { value: new Vector4(...profile.radiometry) },
    }
    const pools = waterPatches(data.batches)
    if (pools.length) this.water = new WaterView(pools, space, this.finish.hdr, this.common)
    if (data.reflectors) {
      this.mirrors = new Mirrors(data.reflectors, this.finish.hdr, this.common, data.batches)
      camera.layers.enable(3)
    }
    if (climate.sun) this.sun = new Sun(this.common, quality, renderer.capabilities.maxTextureSize)
    this.surfaces = new Surfaces(
      this.common,
      Math.min(renderer.capabilities.getMaxAnisotropy(), quality === 'low' ? 2 : 8),
    )
    this.groups = space.transforms.map((matrix) => {
      const group = new Group()
      group.matrixAutoUpdate = false
      group.matrix = matrix
      this.scene.add(group)
      return group
    })
    this.rest = new Matrix4()
    this.updateSigns = signs(data, this.surfaces, this.groups)
    this.fixtures = new Fixtures(data, this.surfaces, this.groups)
    this.finish.drops = droplets(data, this.common, this.finish.uniforms)
    this.finish.motes = motes(data, this.common, this.finish.buffer.depthTexture)
    this.finish.fog.attach(this.common, data.effects)
    this.finish.uniforms.weather = this.common.weather
    this.finish.uniforms.weatherTime = this.common.weatherTime
    this.shafts = data.effects
      .filter((e) => e.type === 'shaft')
      .map((s) => {
        let source = -1,
          best = 4.6
        for (const [id, l] of data.lights.entries()) {
          if (l.group !== s.group || !!l.follow !== !!s.follow) continue
          const distance = Math.hypot(l.p[0] - s.p[0], l.p[1] - s.p[1], l.p[2] - s.p[2])
          if (distance < best) {
            best = distance
            source = id
          }
        }
        return { ...s, source, range: 0 }
      })
    this.lastSurvey = new Vector3(Infinity, Infinity, Infinity)
    this.pits = data.effects
      .filter((e) => e.type === 'balls')
      .map((spec) => {
        const pool = new BallPool(spec, this.surfaces.material('ball', [null, 0xfafafa, 0.34, 0.02, 0.094]))
        this.scene.add(pool.mesh)
        return pool
      })
    this.models = new Map()
    this.coverage = coverageMaterial()
    this.reflectedCoverage = coverageMaterial(this.common)
    if (data.parts) this.updateParts = installParts(data.parts, this.groups, this.surfaces, this.coverage)
    camera.layers.enable(coverageLayer)
    for (const { mat, position, uv, color, group, fixture, emitter, normal, index } of data.batches) {
      const geometry = new BufferGeometry()
      if (index) geometry.setIndex(new BufferAttribute(index, 1))
      geometry.setAttribute('position', new BufferAttribute(position, 3))
      geometry.setAttribute('uv', new BufferAttribute(uv, 2))
      geometry.setAttribute('color', new BufferAttribute(color, 3, true))
      if (emitter) geometry.setAttribute('emitterIndex', new BufferAttribute(emitter, 1))
      if (normal) geometry.setAttribute('normal', new BufferAttribute(normal, 3, true))
      else geometry.computeVertexNormals()
      const mesh = new Mesh(geometry, this.surfaces.material(mat))
      if (!fixture && !unlit.has(mat)) mesh.layers.enable(1)
      if (this.finish.hdr && (mat === 'pane' || mat === 'poolwater')) {
        this.finish.transmission ??= new Transmission(camera, this.finish.buffer, this.common)
        mesh.layers.set(transmissionLayer)
        mesh.material.uniforms.hasInterface.value = true
        mesh.material.transparent = false
        mesh.material.depthWrite = true
      }
      if (mat === 'mirror') mesh.layers.set(3)
      mesh.name = mat
      this.groups[group].add(mesh)
      primeDepth(this.groups[group], mesh, this.coverage)
    }
    if (data.parts) partitionCasters(this.groups[0], this.lamps.depth)
    for (let id = 1; id < this.groups.length; id++) this.finish.temporal.track(this.groups[id], id)
    const placements = new Map()
    for (const prop of data.props) {
      const key = prop.asset + '/' + prop.group
      if (!placements.has(key)) placements.set(key, [])
      placements.get(key).push(prop)
    }
    const props = Array.from(placements.values(), (group) => this.attach(group))
    this.enemies = createEnemyModelLibrary(data.family)
    this.figures = new Map()
    const lighting = space.lighting.then((field) => {
      if (field && !this.disposed) this.lamps.bind(field)
    })
    this.ready = Promise.all([...props, this.loadActors(), lighting]).then(() => {
      if (!this.disposed) {
        indexLights(this.lamps.lights, this.groups, data.motions)
        this.lamps.casters = new PointCasters(this.groups, this.lamps.depth)
        if (this.mirrors || this.water)
          this.reflectionPass = this.surfaces.reflectionPass(this.scene, {
            direct: this.coverage,
            reflected: this.reflectedCoverage,
          })
      }
      return Promise.all(this.surfaces.queue)
    })
    this.resize()
  }
  // A mesh for each program of the level, with the material a pass draws it
  // in. Creatures and reflected views use programs that the engine keeps.
  programs() {
    const jobs = new Map()
    const add = (mesh, material) => {
      const shape = [mesh.isInstancedMesh, mesh.isSkinnedMesh, !!mesh.geometry.attributes.normal]
      const key = [material.id, ...shape].join()
      if (!jobs.has(key)) jobs.set(key, [mesh, material])
    }
    this.scene.traverse((mesh) => {
      if (!mesh.isMesh || mesh.layers.isEnabled(2)) return
      add(mesh, mesh.material)
      if (mesh.material === this.coverage && (this.mirrors || this.water)) add(mesh, this.reflectedCoverage)
      if (mesh.layers.isEnabled(1)) add(mesh, this.lamps.depth)
    })
    const screen = new Mesh(new BufferGeometry())
    for (const material of this.finish.materials) jobs.set(material, [screen, material])
    for (const layer of [this.finish.drops, this.finish.motes])
      if (layer) jobs.set(layer, [layer.object, layer.object.material])
    return jobs.values()
  }
  async loadActors() {
    const pending = loadEnemyModels(this.enemies)
    // Bound the wait before switching to silhouettes. Late models can
    // replace them in place without recreating an encounter.
    let timer
    const deadline = new Promise((resolve) => { timer = setTimeout(resolve, 3000) })
    await Promise.race([pending, deadline])
    clearTimeout(timer)
    if (this.disposed) return
    // All three use the same shader. Surface colour and response are baked
    // per vertex, keeping even the most articulated creature to one draw.
    const install = () => {
      if (this.disposed) return
      for (const [i, kind] of Object.keys(ENEMY_MODEL_FILES).entries()) {
        const old = this.figures.get(kind)
        const rig = this.enemies.rigs.get(kind)
        if (old && (!old.fallback || !rig)) continue
        const figure = rig
          ? { ...createEnemyRig(kind, rig, this.surfaces.creature(true)), height: rig.geometry.boundingBox.max.y }
          : fallbackFigure(kind, this.surfaces.creature(false))
        const { object } = figure
        object.name = bestiary[this.enemies.family][kind]
        object.visible = false
        object.traverse((node) => {
          if (node.isMesh) node.layers.enable(2)
        })
        if (old) {
          old.object.removeFromParent()
          old.object.geometry.dispose()
          this.surfaces.missing = this.surfaces.missing.filter((name) => name !== kind)
        }
        if (figure.fallback) this.surfaces.missing.push(kind)
        this.figures.set(kind, figure)
        this.scene.add(object)
        this.finish.temporal.track(object, this.groups.length + i)
      }
    }
    install()
    if (this.enemies._pending) pending.then(install)
  }
  animate(encounter, dt, feet) {
    for (const pool of this.pits) pool.update(feet, dt)
    const u = this.common
    u.actorCount.value = 0
    for (const [kind, { object, animator, height, fallback }] of this.figures) {
      const actor = encounter?.actors[kind]
      object.visible = !!actor?.pos
      if (!object.visible) continue
      object.position.copy(actor.pos)
      object.rotation.y = actor.yaw
      const scale = Math.min(1, actor.height / height)
      object.scale.setScalar(scale)
      if (fallback) object.position.y += height * scale * 0.5
      animator?.drive(dt, { pos: actor.pos, mesh: object, stateLabel: actor.stateLabel }, feet)
      object.updateWorldMatrix(true, false)
      const index = u.actorCount.value++
      const center = u.actorOccluder.value
      actor.pos.toArray(center, index * 4)
      center[index * 4 + 3] = height * scale
      const caps = capsuleSet(kind, fallback ? 'fallback' : 'glb', u.shadowQuality.value >= 2 ? 3 : 1, this.enemies.family)
      transformCapsules(caps, object.matrixWorld, u.actorCapsules.value, index * 24)
    }
  }
  async attach(placements) {
    const { asset, group } = placements[0]
    if (!this.models.has(asset))
      this.models.set(
        asset,
        loadModel(asset, this.surfaces).catch(() => {
          this.surfaces.missing.push(asset)
          return null
        }),
      )
    const source = await this.models.get(asset) // resolves after all parts have been batched
    if (this.disposed || !source) return
    source.updateMatrixWorld(true)
    const local = new Matrix4(),
      world = new Matrix4()
    // Each material part of the source owns one instance buffer for the
    // whole static set or moving carriage. Keep the original vertex streams.
    let first
    source.traverse((node) => {
      if (!node.isMesh) return
      // Repeated props can share a lens finish but draw power from
      // different lamps. Only a group with wired lenses needs a wrapper.
      let geometry = node.geometry
      if (placements.some(p => p.emitters?.[node.name])) {
        geometry = new BufferGeometry()
        for (const [key, attribute] of Object.entries(node.geometry.attributes))
          geometry.setAttribute(key, attribute)
        const ids = Uint16Array.from(placements, p => p.emitters?.[node.name] ?? 0)
        geometry.setAttribute('emitterIndex', new InstancedBufferAttribute(ids, 1))
      }
      const copies = new InstancedMesh(geometry, node.material, placements.length)
      const enamel = asset === 'props/sedan' && node.name === 'Studio / Celadon'
      for (const [i, { p, yaw, scale, tilt }] of placements.entries()) {
        const size = Array.isArray(scale)
          ? new Vector3(...scale)
          : source.userData.size.clone().multiplyScalar(scale)
        local.makeRotationY(-yaw)
        if (tilt) {
          local.multiply(world.makeRotationZ(tilt[0])).multiply(world.makeRotationX(tilt[1]))
        }
        local.scale(size).setPosition(...p)
        if (enamel) {
          const token = Math.abs(Math.round(p[0] * 731 + p[2] * 1117 + p[1] * 1297))
          copies.setColorAt(i, lacquer[token % lacquer.length])
        }
        copies.setMatrixAt(i, world.multiplyMatrices(local, node.matrixWorld))
      }
      first ??= copies
      if (group) stamp(copies, group)
      this.groups[group].add(copies)
    })
    if (first) addCasters(this.groups[group], source, first, placements, this.lamps.depth)
    // A fixture that arrived after the first frame also needs a shadow.
    for (const lamp of this.lamps.lights) lamp.last = null
  }
  resize() {
    const { width, height } = this.renderer.domElement
    this.finish.resize(width, height)
    this.water?.resize(width, height)
    this.mirrors?.resize(width, height)
  }
  resetHistory() {
    this.finish.lens.reset()
    this.finish.bounce.reset()
    this.finish.temporal.reset()
    for (const light of this.lamps.lights) {
      light.slot = -1
      light.pair = -1
      light.last = null
      light.lastFrame = null
      light.blend = 1
    }
    this.lamps.slots.fill(null)
    this.lamps.pairs.fill(null)
  }
  draw(time, torch = 0, danger = 0, steady = true) {
    if (!this.lamps.ready) return
    const { renderer, camera, space, scene, common } = this
    renderer.info.reset()
    this.updateParts?.(camera, renderer.domElement.height)
    common.time.value = time
    common.motionTime.value = this.freezeDecor ? 0 : time
    common.weatherTime.value = common.motionTime.value
    common.amount.value = space.amount
    this.updateSigns?.(space.amount)
    this.finish.uniforms.danger.value = danger
    if (this.lastSurvey.distanceToSquared(camera.position) > 0.097) {
      this.lastSurvey.copy(camera.position)
      if (space.data.climate.rain)
        this.underCover = underCanopy(common, camera.position) || space.reach(camera.position, overhead, 24) < 24
      if (this.shafts.length > 6) {
        for (const shaft of this.shafts) {
          shaftOrigin.fromArray(shaft.p)
          shaftOrigin.y -= 0.54 * shaft.height
          shaft.range = shaftOrigin.distanceToSquared(camera.position)
        }
        this.shafts.sort((a, b) => a.range - b.range)
      }
    }
    // World-space rain already sees the roof silhouettes. Use the screen
    // version only as a low-tier fallback outdoors.
    if (space.data.climate.rain) {
      this.finish.uniforms.rain.value =
        this.freezeDecor || this.finish.motes?.enabled || this.underCover
          ? 0 : space.data.climate.rain
    }
    for (let i = 1; i < this.groups.length; i++) {
      const group = this.groups[i]
      group.matrix = this.freezeDecor && space.data.motions[i - 1].decor ? this.rest : space.transforms[i]
      group.matrixWorldNeedsUpdate = true
    }
    this.fixtures.update(time, space.amount, camera.position, this.freezeDecor, steady)
    this.lamps.update(renderer, scene, camera, space, time, torch, steady, this.freezeDecor)
    this.sun?.update(renderer, scene, camera, this.lamps.depth, space.amount)
    this.finish.temporal.begin(common.diskRotation.value)
    try {
      if (this.reflectionPass) {
        this.reflectionPass(true)
        try {
          this.mirrors?.draw(renderer, scene, camera)
          this.water?.draw(renderer, scene, camera, this.mirrorScale)
        } finally {
          this.reflectionPass(false)
        }
      }
      this.finish.render(renderer, scene, camera, this.lamps, this.shafts, time)
    } finally {
      this.finish.temporal.end()
    }
  }
  dispose() {
    if (this.disposed) return
    this.disposed = true
    for (const { object, animator, fallback } of this.figures.values()) {
      animator?.dispose()
      if (fallback) object.geometry.dispose()
      object.removeFromParent()
    }
    this.figures.clear()
    disposeEnemyModels(this.enemies)
    const geometries = new Set()
    this.scene.traverse((node) => {
      if (node.geometry) geometries.add(node.geometry)
      if (node.isInstancedMesh) node.dispose()
    })
    for (const g of geometries) g.dispose()
    this.scene.clear()
    this.models.clear()
    this.surfaces.dispose()
    this.coverage.dispose()
    this.reflectedCoverage.dispose()
    this.camera.layers.disable(coverageLayer)
    this.finish.dispose()
    this.mirrors?.dispose()
    this.water?.dispose()
    this.sun?.dispose()
    this.lamps.dispose()
  }
}
