import {
  MAP_FAMILY_STAIRWELL,
  MAP_FAMILY_NIGHTLOT,
  MAP_FAMILY_SHOWROOM,
  MAP_FAMILY_POOLROOMS,
  MAP_FAMILY_BABEL,
  MAP_FAMILY_SUBURB,
  MAP_FAMILY_TERMINAL,
  MAP_FAMILY_THEATER,
  MAP_FAMILY_PLAYPLACE,
  MAP_FAMILY_TRAIN,
  MAP_FAMILY_HOUSE,
  MAP_FAMILY_FUNHOUSE,
} from './ids.js'
import * as stairwell from './stairwell/hooks.js'
import * as nightlot from './nightlot/hooks.js'
import * as showroom from './showroom/hooks.js'
import * as poolrooms from './poolrooms/hooks.js'
import * as babel from './babel/hooks.js'
import * as suburb from './suburb/hooks.js'
import * as terminal from './terminal/hooks.js'
import * as theater from './theater/hooks.js'
import * as playplace from './playplace/hooks.js'
import * as train from './train/hooks.js'
import * as house from './house/hooks.js'
import * as funhouse from './funhouse/hooks.js'

// Registration list of the per-family spawn/exit hooks (spec §3.1, §8).
//
// It imports generate.js, so NOTHING under tiles/ may import this module
// (generate → pipeline → familyChunk cycle; import-boundary.test).
export default Object.freeze({
  [MAP_FAMILY_STAIRWELL]: stairwell,
  [MAP_FAMILY_NIGHTLOT]: nightlot,
  [MAP_FAMILY_SHOWROOM]: showroom,
  [MAP_FAMILY_POOLROOMS]: poolrooms,
  [MAP_FAMILY_BABEL]: babel,
  [MAP_FAMILY_SUBURB]: suburb,
  [MAP_FAMILY_TERMINAL]: terminal,
  [MAP_FAMILY_THEATER]: theater,
  [MAP_FAMILY_PLAYPLACE]: playplace,
  [MAP_FAMILY_TRAIN]: train,
  [MAP_FAMILY_HOUSE]: house,
  [MAP_FAMILY_FUNHOUSE]: funhouse,
})
