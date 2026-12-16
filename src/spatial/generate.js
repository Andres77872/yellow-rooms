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

export function generate(family, seed, level = 1, attempt = 0) {
  if (!Object.hasOwn(generators, family)) throw Error('Unknown world ' + family)
  const b = new Builder(family, seed, level)
  b.data.attempt = attempt
  if (attempt) b.key += '/repair/' + attempt
  generators[family](b)
  return b.finish()
}
