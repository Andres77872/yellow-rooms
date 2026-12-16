import { Color } from 'three'

// Approximate diffuse reflectance of the scanned or procedural finish,
// in addition to the vertex tint. Mirrors and metal return little diffuse
// energy. A physical hull with no matching draw batch is deliberately dull.
const finishes = {
  asphalt: 0x524f51,
  bindings: 0xa88266,
  black: 0x342e2d,
  blue: 0x3766ac,
  brass: 0x957e53,
  brick: 0x975b48,
  brocade: 0x913943,
  candy: 0xbd4340,
  carpet: 0x9d825b,
  ceiling: 0xc6bca6,
  chequer: 0xaca594,
  concrete: 0xa4a1a0,
  curtain: 0x8a2931,
  foam: 0x32877e,
  grass: 0x708448,
  green: 0x547669,
  hazard: 0xd89945,
  iron: 0x686762,
  lapis: 0x34609b,
  leather: 0x815235,
  lemon: 0xecc645,
  marble: 0xc4bbb1,
  mirror: 0x383635,
  silvered: 0x373b3e,
  mosaic: 0x9fc7ca,
  moss: 0x69745a,
  ochre: 0xb59759,
  paint: 0xcdc5b2,
  paper: 0xd9c68f,
  plaster: 0xc7bdac,
  porcelain: 0xd6e5de,
  red: 0xa43d2b,
  rope: 0x94714b,
  rose: 0xab7176,
  rust: 0x975a39,
  shingles: 0x6d6060,
  siding: 0xc0bdb3,
  skirt: 0x756344,
  stone: 0x8c877e,
  tiles: 0xc8cfcb,
  trim: 0x898888,
  veneer: 0xb48353,
  wallpaper: 0xd4b664,
  wood: 0xa97950,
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
