import { BufferAttribute, BufferGeometry, CanvasTexture, FrontSide, Mesh, SRGBColorSpace } from 'three'
import { local } from '../shape.js'
import { RNG } from '../../world/core/rng.js'

// One atlas per level. Static paint belongs to the surface/light pass, not
// to a screen-space HTML label, and is intentionally absent from grey mode.
const swatches = {
  safety: ['#233827', '#ececdb'],
  service: ['#e1d9bf', '#24282c'],
  theatre: ['#552827', '#d9b675'],
  blue: ['#23385a', '#edece5'],
  warning: ['#e2b34c', '#282622'],
}
const W = 512,
  H = 144
function paint(g, sign) {
  const [bg, ink] = swatches[sign.style] ?? swatches.service
  g.fillStyle = bg
  g.fillRect(0, 0, W, H)
  g.strokeStyle = ink
  g.lineWidth = 3
  g.strokeRect(10, 10, W - 20, H - 20)
  g.textBaseline = 'middle'
  g.textAlign = 'center'
  g.fillStyle = ink
  g.font = 'bold 62px sans-serif'
  g.fillText(sign.name, W / 2, sign.sub ? H * 0.409 : H * 0.522, W - 52)
  if (sign.sub) {
    g.font = 'bold 24px monospace'
    g.fillText(sign.sub, W / 2, H * 0.766, W - 42)
  }
  const r = RNG.fromString(sign.name)
  for (let i = 0; i < 360; i++) {
    g.fillStyle = r.chance(0.5) ? '#00000025' : '#fffee327'
    g.fillRect(r.int(11, W - 12), r.int(8, H - 9), r.int(1, 9), r.int(1, 3))
  }
  for (const x of [23, W - 23])
    for (const y of [23, H - 23]) {
      g.fillStyle = '#887f70'
      g.beginPath()
      g.arc(x, y, 4, 0, 2 * Math.PI)
      g.fill()
      g.fillStyle = '#312d2a'
      g.fillRect(x - 3, y, 6, 1.5)
    }
}

export function displayed(panel, amount) {
  if (panel.type === 'exit') return { name: 'EXIT', style: 'safety' }
  return panel.messages?.[amount === 0 ? 0 : amount === 1 ? 1 : 2] ?? panel
}

export function signs(data, surfaces, groups) {
  const panels = data.effects.filter((e) => e.type === 'sign' || e.type === 'exit')
  if (!panels.length) return
  // Exits, different subtitles and opposing directions can share a title.
  const choices = [],
    lookup = new Map()
  const entries = panels.map((panel) => {
    const key = JSON.stringify([panel.type, panel.style, panel.name, panel.sub, panel.messages])
    if (!lookup.has(key)) lookup.set(key, choices.push(panel) - 1)
    return { panel, i: lookup.get(key) }
  })
  const cols = Math.ceil(Math.sqrt((choices.length * H) / W)),
    rows = Math.ceil(choices.length / cols)
  const canvas = document.createElement('canvas')
  canvas.width = cols * W
  canvas.height = rows * H
  const g = canvas.getContext('2d')
  const changing = []
  function redraw(panel, i, state) {
    g.save()
    g.translate((i % cols) * W, Math.floor(i / cols) * H)
    paint(g, displayed(panel, state))
    g.restore()
  }
  let previous = data.cycle.initial
  for (const [i, panel] of choices.entries()) {
    if (panel.messages) changing.push([i, panel])
    redraw(panel, i, previous)
  }
  const atlas = new CanvasTexture(canvas)
  atlas.colorSpace = SRGBColorSpace
  atlas.anisotropy = surfaces.anisotropy
  surfaces.loaded.add(atlas)
  const mat = surfaces.material('atlas', [null, 0xffffff, 0.59, 0.11, 0.058, 0.26])
  mat.uniforms.albedo.value = atlas
  mat.uniforms.kind.value = 21
  mat.side = FrontSide
  const batches = new Map()
  for (const { panel, i } of entries) {
    const { p, heading, group, width = 1.09 } = panel
    const at = local(p, heading)
    const h = ((width * H) / W) * 0.5
    const verts = [at(0, -h, width / 2), at(0, -h, -width / 2), at(0, h, -width / 2), at(0, h, width / 2)]
    if (!batches.has(group)) batches.set(group, { position: [], uv: [] })
    const batch = batches.get(group)
    // Reverse both winding and lettering on the back of a hanging panel.
    for (const back of [false, true])
      for (const k of back ? [1, 0, 3, 1, 3, 2] : [0, 1, 2, 0, 2, 3]) {
        batch.position.push(...verts[k])
        const x = (k === 0 || k === 3) !== back ? 0.008 : 0.992,
          y = k < 2 ? 0.977 : 0.023
        batch.uv.push(((i % cols) + x) / cols, 1 - (Math.floor(i / cols) + y) / rows)
      }
  }
  for (const [group, { position, uv }] of batches) {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
    geometry.computeVertexNormals()
    groups[group].add(new Mesh(geometry, mat))
  }
  if (changing.length)
    return (amount) => {
      // Refresh the sheet only when a sign changes message. This also
      // covers an obstruction and a reversal back to the original gate.
      const state = amount === 0 || amount === 1 ? amount : -1
      if (state === previous) return
      for (const [i, panel] of changing) redraw(panel, i, state)
      atlas.needsUpdate = true
      previous = state
    }
}
