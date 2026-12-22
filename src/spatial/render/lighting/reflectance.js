import { Color } from 'three'

// Mean colour that the surface shader draws for each finish, before the vertex
// tint: its scan or pattern, the wear, and half of the light lost in its pores.
// Measured over the 17 worlds. Metal counts whole, because it sends the light
// on as a reflection. Mirrors are drawn apart and return little here. A
// physical hull with no matching draw batch is deliberately dull.
const finishes = {
  asphalt: 0x4e4d49,
  bindings: 0x653f21,
  black: 0x242124,
  blue: 0x1f4a76,
  brass: 0xd19952,
  brick: 0x40382d,
  brocade: 0x612715,
  candy: 0x9d3a2f,
  carpet: 0x6e5433,
  ceiling: 0x9f9989,
  chequer: 0x989179,
  concrete: 0x585545,
  curtain: 0x731a21,
  foam: 0x206f62,
  grass: 0x4e4b25,
  green: 0x3b594b,
  hazard: 0xf1ad33,
  iron: 0x221909,
  lapis: 0x214e79,
  leather: 0x421502,
  lemon: 0xd4982c,
  marble: 0x785d44,
  mirror: 0x383635,
  mosaic: 0xc3dfe0,
  moss: 0x110f07,
  ochre: 0x685536,
  paint: 0xdad6cf,
  paper: 0xc4b674,
  plaster: 0xc3bca7,
  porcelain: 0xdaddd2,
  red: 0x9d3119,
  rope: 0x99764c,
  rose: 0xa66b5f,
  rust: 0x512e16,
  safety: 0xb57933,
  shingles: 0x49413e,
  siding: 0xbfbbb7,
  silvered: 0x373b3e,
  skirt: 0x766140,
  stone: 0x434439,
  tiles: 0x9c8f7a,
  trim: 0x8c9699,
  veneer: 0x2b1305,
  wallpaper: 0xc5b16c,
  wood: 0x4d2604,
}
const transmitting = new Set([
  'glass',
  'pane',
  'mesh',
  'grate',
  'guard',
  'water',
  'poolwater',
  'skyhole',
  'frost',
  'litWindow',
])

export function reflectance({ mat, tint }) {
  if (transmitting.has(mat)) return null
  return new Color(finishes[mat] ?? 0x8d8980).multiply(new Color(tint ?? 0xffffff)).toArray()
}
