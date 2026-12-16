import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Line3, Vector3 } from 'three'
import bestiary from '../../entities/bestiary.json'
import { worldIds } from '../../spatial/catalog.js'
import { worlds } from '../../spatial/catalog.js'
import { ENEMY_CLIPS } from '../enemyAnimator.js'
import { capsuleSet } from '../enemyOccluders.js'
import { createEnemyModelLibrary, createEnemyRig, disposeEnemyModels, loadEnemyModels } from '../enemyModels.js'

const kinds = ['husk', 'pursuer', 'stalker']
const folder = new URL('../../../public/models/enemies/', import.meta.url)

// Check the source primitives before merging. A missing skin on just one
// part would otherwise silently drop it from the runtime model.
function checkExport(bytes, file) {
  const jsonSize = bytes.readUInt32LE(12)
  const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + jsonSize))
  expect(gltf.skins, file).toHaveLength(1)
  const bones = new Set(gltf.skins[0].joints)
  for (const clip of gltf.animations) {
    expect(clip.channels.length, file).toBeGreaterThan(0)
    expect(clip.channels.every((channel) => bones.has(channel.target.node)), file).toBe(true)
  }
  for (const mesh of gltf.meshes) {
    for (const { attributes, material } of mesh.primitives) {
      expect(material, file).toBeTypeOf('number')
      expect(attributes.JOINTS_0, file).toBeTypeOf('number')
      const weights = gltf.accessors[attributes.WEIGHTS_0]
      expect(weights, file).toMatchObject({ type: 'VEC4', componentType: 5121, normalized: true })
      const view = gltf.bufferViews[weights.bufferView]
      const start = 28 + jsonSize + (view.byteOffset ?? 0) + (weights.byteOffset ?? 0)
      for (let i = 0; i < weights.count; i++) {
        const offset = start + (view.byteStride ?? 4) * i
        if (bytes[offset] + bytes[offset + 1] + bytes[offset + 2] + bytes[offset + 3] !== 255)
          throw Error(file + ' has unnormalized skin weights at vertex ' + i)
      }
    }
  }
}

// A shape fingerprint ignores palette, triangle order, duplicated seams,
// translation and per-axis rescaling. All three roles need original bodies.
function shape(geometry) {
  const bounds = geometry.boundingBox
  const point = new Vector3(), uvw = new Vector3(), cells = new Set()
  const position = geometry.attributes.position
  for (let i = 0; i < position.count; i++) {
    bounds.getParameter(point.fromBufferAttribute(position, i), uvw)
    cells.add(uvw.multiplyScalar(24).round().toArray().join(','))
  }
  return [...cells].sort().join('/')
}

function coverage(geometry, capsules) {
  const segments = capsules.map(({ a, b, r }) => ({
    axis: new Line3(new Vector3(...a), new Vector3(...b)),
    max: (r + 0.03) ** 2,
  }))
  const v = new Vector3(), nearest = new Vector3(), { position } = geometry.attributes
  let inside = 0
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i)
    if (segments.some(({ axis, max }) => axis.closestPointToPoint(v, true, nearest).distanceToSquared(v) <= max)) inside++
  }
  return inside / position.count
}

describe('map-specific creatures', () => {
  it('covers the complete v2 catalogue with unique names', () => {
    expect(Object.keys(bestiary).sort()).toEqual([...worldIds].sort())
    expect(Object.keys(bestiary).sort()).toEqual(Object.keys(worlds).sort())
    for (const group of Object.values(bestiary)) expect(Object.keys(group).sort()).toEqual(kinds)
    const names = Object.values(bestiary).flatMap(Object.values)
    expect(new Set(names).size).toBe(3 * worldIds.length)
  })

  it('loads only the selected trio, validates their animations and rejects reskins', async () => {
    const bodies = new Map()
    for (const family of worldIds) {
      const library = createEnemyModelLibrary(family)
      const files = []
      const loader = {
        async loadAsync(file) {
          files.push(file)
          const bytes = await readFile(new URL(file, folder))
          if (bytes.length >= 150_000) throw Error(file + ' exceeds the GLB budget')
          checkExport(bytes, file)
          return new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '')
        },
      }
      await loadEnemyModels(library, { loader, baseUrl: './' })
      const prefix = family === 'office' ? './' : './' + family + '/'
      expect(files.sort()).toEqual(kinds.map((k) => prefix + k + '.glb'))
      expect(library.rigs.size, family).toBe(3)
      for (const kind of kinds) {
        const rig = library.rigs.get(kind)
        const name = bestiary[family][kind]
        const geometry = rig.geometry
        expect(geometry.index.count / 3, name).toBeLessThanOrEqual(3200)
        expect(geometry.boundingBox.min.y, name).toBeCloseTo(0, 2)
        const key = shape(geometry)
        expect(bodies.get(key), name).toBeUndefined()
        bodies.set(key, name)
        expect(coverage(geometry, capsuleSet(kind, 'glb', 3, family)), name).toBeGreaterThanOrEqual(0.9)
        const { object, animator } = createEnemyRig(kind, rig, null)
        expect(animator.clipNames.sort(), name).toEqual(Object.keys(ENEMY_CLIPS[kind]).sort())
        const meshes = []
        object.traverse((n) => { if (n.isSkinnedMesh) meshes.push(n) })
        expect(meshes, name).toHaveLength(1)
        for (const clip of rig.clips) {
          expect(clip.duration, name).toBeGreaterThan(0)
          const overlay = ENEMY_CLIPS[kind][clip.name].overlay
          animator.update(0.3, overlay ? { base: 'idle', overlays: { reach: 1 } } : { base: clip.name, speed: 2 })
          object.updateMatrixWorld(true)
          expect(meshes[0].skeleton.bones.every((bone) => bone.matrixWorld.elements.every(Number.isFinite)), name).toBe(true)
        }
        animator.dispose()
      }
      disposeEnemyModels(library)
      expect(library.rigs.size).toBe(0)
    }
  }, 15000)
})
