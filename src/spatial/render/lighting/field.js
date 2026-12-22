import { Matrix4, Vector3 } from 'three'
import { pose } from '../../space.js'
import { reflectance } from './reflectance.js'
import { clusterGrid } from './clusters.js'
import { bakeVolume } from './irradiance.js'
import { packVolume } from './probes.js'
import { CubeRaster, rasterGeometry, visibilityAtlas } from './visibility.js'

// Use walls, soffits, furniture hulls, steps and ground. Glass, water,
// curtains of spray and open grating transmit the low-frequency light.
// Visible furniture silhouettes are drawn separately for live shadows.
export function fieldInput(data, quality = 'ultra', maxTextureSize = 16384) {
  const { lights, motions, finishes, climate, family } = data
  const bodies = data.bodies.filter((b) => ['solid', 'floor', 'riser'].includes(b.kind))
  return { bodies, lights, motions, finishes, climate, family, quality, maxTextureSize }
}

export function endpoints(world, stop) {
  const transforms = [new Matrix4()]
  for (const m of world.motions) {
    const t = pose(new Matrix4(), m, stop)
    if (m.parent) t.premultiply(transforms[m.parent])
    transforms.push(t)
  }
  const v = new Vector3()
  const positions = world.lights.map((l) =>
    l.group ? v.fromArray(l.p).applyMatrix4(transforms[l.group]).toArray() : l.p,
  )
  const directions = world.lights.map((l) =>
    l.direction ? v.fromArray(l.direction).transformDirection(transforms[l.group]).toArray() : null,
  )
  const bodies = world.bodies.map((b) => {
    if (!b.group) return b
    const position = b.position.slice()
    for (let i = 0; i < position.length; i += 3)
      v.fromArray(position, i).applyMatrix4(transforms[b.group]).toArray(position, i)
    return { ...b, position }
  })
  return { positions, directions, bodies }
}

// Lamps sorted into cells and their shadow maps. With bake, the CPU also solves
// the reflected light, for a GPU that cannot follow it in time.
export function makeField(world, bake = false) {
  const grid = clusterGrid(world.lights, world.motions)
  const layers = [endpoints(world, 0), endpoints(world, 1)]
  const { quality, lights } = world
  const side = { low: 24, medium: 32, high: 48, ultra: 64, cinematic: 80 }[quality] ?? 48
  const atlas = visibilityAtlas(lights.length, side, world.maxTextureSize)
  const raster = new CubeRaster(atlas)
  const transparent = world.finishes?.map((f) => !reflectance(f))
  const stamp = { last: new Uint32Array(lights.length), token: 0, transparent }
  const moving = lights.some((l) => l.group)
  for (const [stop, { positions, bodies }] of layers.entries()) {
    stamp.phase = stop
    for (const b of bodies) {
      stamp.finishes = b.finish
      if (b.group) rasterGeometry(raster, grid, lights, positions, b.position, stop, stamp)
      else {
        if (!stop) rasterGeometry(raster, grid, lights, positions, b.position, 2, stamp)
        if (moving) rasterGeometry(raster, grid, lights, positions, b.position, 3, stamp)
      }
    }
  }
  const light = bake ? packVolume(layers, bakeVolume(world, grid, atlas, layers)) : null
  return { grid, atlas, light }
}
