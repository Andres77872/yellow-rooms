import { dimensions, floorArea, SIZES, validRegion } from './dimensions.js'
import { centerSpawn } from './placement.js'
import { Builder } from './builder.js'
import { office } from './worlds/office.js'
import { sewer } from './worlds/sewer.js'
import { tower } from './worlds/tower.js'
import { lattice } from './worlds/lattice.js'
import { hotel } from './worlds/hotel.js'
import { stairwell } from './worlds/stairwell.js'
import { nightlot } from './worlds/nightlot.js'
import { showroom } from './worlds/showroom.js'
import { poolrooms } from './worlds/poolrooms.js'
import { babel } from './worlds/babel.js'
import { suburb } from './worlds/suburb.js'
import { terminal } from './worlds/terminal.js'
import { theater } from './worlds/theater.js'
import { playplace } from './worlds/playplace.js'
import { train } from './worlds/train.js'
import { house } from './worlds/house.js'
import { funhouse } from './worlds/funhouse.js'

const generators = {
  office,
  sewer,
  tower,
  lattice,
  hotel,
  stairwell,
  nightlot,
  showroom,
  poolrooms,
  babel,
  suburb,
  terminal,
  theater,
  playplace,
  train,
  house,
  funhouse,
}

export function generate(family, seed, level = 1, attempt = 0, layout = null) {
  if (!Object.hasOwn(generators, family)) throw Error('Unknown world ' + family)
  const b = new Builder(family, seed, level)
  b.data.attempt = attempt
  if (attempt) b.key += '/repair/' + attempt
  if (layout) {
    b.plan = dimensions(layout)
    b.sizeStep = SIZES[b.plan.size].step
    if (SIZES[b.plan.size].infinite) {
      const region = b.data.region = validRegion(layout.region) ? layout.region : { x: 0, z: 0 }
      if (region.x || region.z) b.key += '/sector/' + region.x + '/' + region.z
    }
  }
  generators[family](b)
  const data = b.finish()
  if (b.plan) {
    if (b.plan.levels && b.plan.levels !== data.storeys.length)
      throw Error('Unexpected floor count for ' + family)
    data.dimensions = { size: b.plan.size, levels: data.storeys.length }
    data.area = floorArea(data.bodies)
    centerSpawn(data, b)
  }
  return data
}
