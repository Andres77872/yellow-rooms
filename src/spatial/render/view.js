import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  Scene,
  Vector2,
  Vector3,
  Vector4,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { capsuleSet, transformCapsules } from '../../render/enemyOccluders.js'
import { EnemyAnimator } from '../../render/enemyAnimator.js'
import { dropModel, loadModel } from './staticModel.js'
import { addCasters, indexLights } from './shadows.js'
import { coverageLayer, coverageMaterial, primeDepth } from './lighting/depth.js'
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
import { BallPool } from './balls.js'
import { mirrorUniforms, Mirrors } from './mirrors.js'
import { sunUniforms, Sun } from './sun.js'
import { signs } from './signs.js'
import { motes } from './lighting/motes.js'
import { droplets } from './atmosphere.js'

const unlit = new Set([
  'fluoro',
  'bulb',
  'signal',
  'skyhole',
  'litWindow',
  'frost',
  'exit',
  'water',
  'glass',
  'mesh',
  'sodium',
  'cold',
  'pane',
  'poolwater',
  'tube',
  'reserve',
  'streamer',
  'unbound',
])
const loader = new GLTFLoader()
const overhead = new Vector3(0, 1, 0)
const shaftOrigin = new Vector3()
// The car pack shares one green body material. Instance only the paint;
// windows, lamps, rims and rubber retain the source materials.
const lacquer = [
  0xced1d4, 0x50565c, 0x1d3348, 0x6f221a, 0xd7cca2, 0x273028, 0x73a590, 0x281f22, 0x8a8993,
].map((hex) => new Color(hex).multiply(new Color(1 / 0.164, 1 / 0.345, 1 / 0.303)))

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
    const g = data.garage
    this.common = {
      wake: { value: this.footprints.contacts },
      court: { value: g?.court ? new Vector4(...g.court) : new Vector4() },
      garage: { value: g ? new Vector4(g.halfWidth, g.minZ, g.maxZ, g.roof) : new Vector4(0, 0, 0, 0) },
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
    this.drops = droplets(data, this.common)
    if (this.drops) this.scene.add(this.drops)
    this.finish.motes = motes(data, this.common, this.finish.buffer.depthTexture)
    this.finish.fog.attach(this.common)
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
    camera.layers.enable(coverageLayer)
    for (const { mat, position, uv, color, group, fixture, emitter } of data.batches) {
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new BufferAttribute(position, 3))
      geometry.setAttribute('uv', new BufferAttribute(uv, 2))
      geometry.setAttribute('color', new BufferAttribute(color, 3, true))
      if (emitter) geometry.setAttribute('emitterIndex', new BufferAttribute(emitter, 1))
      geometry.computeVertexNormals()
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
    const placements = new Map()
    for (const prop of data.props) {
      const key = prop.asset + '/' + prop.group
      if (!placements.has(key)) placements.set(key, [])
      placements.get(key).push(prop)
    }
    const props = Array.from(placements.values(), (group) => this.attach(group))
    this.enemyKind = data.level % 3 === 0 ? 'pursuer' : 'stalker'
    const lighting = space.lighting.then((field) => {
      if (field && !this.disposed) this.lamps.bind(field)
    })
    this.ready = Promise.all([...props, this.actor(), lighting]).then(() => {
      if (!this.disposed) indexLights(this.lamps.lights, this.groups, data.motions)
      return Promise.all(this.surfaces.queue)
    })
    this.resize()
  }
  async actor() {
    const kind = this.enemyKind
    let asset
    try {
      asset = await loader.loadAsync('/models/enemies/' + kind + '.glb')
    } catch {
      this.surfaces.missing.push(kind)
      return
    }
    const { scene, animations } = asset
    if (this.disposed) {
      dropModel(scene)
      return
    }
    const bounds = new Box3().setFromObject(scene)
    const height = bounds.max.y - bounds.min.y
    scene.position.y -= bounds.min.y
    scene.traverse((node) => {
      if (!node.isMesh) return
      const mat = node.material
      const pale = /pale/i.test(mat.name)
      node.material = this.surfaces.material('actor/' + mat.uuid, [
        null,
        mat.color,
        0.57,
        0,
        0,
        pale ? 0.15 : 0.018,
      ])
      mat.dispose()
      node.layers.enable(2)
      node.frustumCulled = false
    })
    this.figure = new Group()
    this.actorModel = scene
    this.figure.add(scene)
    this.figure.visible = false
    this.figure.scale.setScalar((kind === 'pursuer' ? 0.98 : 1.86) / height)
    this.animator = new EnemyAnimator(kind, scene, animations)
    this.scene.add(this.figure)
  }
  animate(hunter, dt, feet) {
    for (const pool of this.pits) pool.update(feet, dt)
    const occluder = this.common.actorOccluder.value
    occluder.w = 0
    this.common.actorCount.value = 0
    if (!this.figure) return
    this.figure.visible = !!hunter?.pos && !hunter.delayed
    if (!this.figure.visible) return
    this.figure.position.copy(hunter.pos)
    occluder.set(hunter.pos.x, hunter.pos.y, hunter.pos.z, hunter.height)
    this.figure.rotation.y = hunter.yaw
    this.animator.drive(
      dt,
      { pos: hunter.pos, mesh: this.figure, stateLabel: hunter.stateLabel },
      hunter.player.pos,
    )
    const u = this.common
    this.actorModel.updateWorldMatrix(true, false)
    const capsules = capsuleSet(this.enemyKind, 'glb', u.shadowQuality.value >= 2 ? 3 : 1)
    u.actorCount.value = transformCapsules(capsules, this.actorModel.matrixWorld, u.actorCapsules.value)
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
      const copies = new InstancedMesh(node.geometry, node.material, placements.length)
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
    common.time.value = time
    common.motionTime.value = this.freezeDecor ? 0 : time
    common.weatherTime.value = common.motionTime.value
    common.amount.value = space.amount
    this.updateSigns?.(space.amount)
    this.finish.uniforms.danger.value = danger
    if (this.lastSurvey.distanceToSquared(camera.position) > 0.097) {
      this.lastSurvey.copy(camera.position)
      if (space.data.climate.rain) {
        this.finish.uniforms.rain.value =
          space.reach(camera.position, overhead, 24) < 24 ? 0 : space.data.climate.rain
      }
      if (this.shafts.length > 6) {
        for (const shaft of this.shafts) {
          shaftOrigin.fromArray(shaft.p)
          shaftOrigin.y -= 0.54 * shaft.height
          shaft.range = shaftOrigin.distanceToSquared(camera.position)
        }
        this.shafts.sort((a, b) => a.range - b.range)
      }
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
      this.mirrors?.draw(renderer, scene, camera)
      this.water?.draw(renderer, scene, camera, this.mirrorScale)
      this.finish.render(renderer, scene, camera, this.lamps, this.shafts, time)
    } finally {
      this.finish.temporal.end()
    }
  }
  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.animator?.dispose()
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
    this.camera.layers.disable(coverageLayer)
    this.drops?.material.dispose()
    this.finish.dispose()
    this.mirrors?.dispose()
    this.water?.dispose()
    this.sun?.dispose()
    this.lamps.dispose()
  }
}
