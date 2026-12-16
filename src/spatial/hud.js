import { Vector3 } from 'three'
import { IS_TOUCH } from '../core/device.js'
import { yawTo } from './shape.js'
import { locationAt, compassText } from './layers.js'

import { minimap, record } from './survey.js'
const a = new Vector3()

export function setupMenu(ui, player, interact) {
  const { hud } = ui.el
  for (const row of ui.root.querySelectorAll('.chips')) {
    for (const [key, label] of IS_TOUCH
      ? [
          ['▼', 'CROUCH'],
          ['●', 'USE'],
        ]
      : [
          ['C', 'CROUCH'],
          ['E', 'USE'],
        ]) {
      const chip = document.createElement('span')
      chip.className = 'chip'
      const k = document.createElement('b')
      k.textContent = key
      chip.append(k, ' ' + label)
      row.append(chip)
    }
  }
  const status = document.createElement('div')
  status.className = 'chip'
  status.setAttribute('role', 'status')
  status.style.cssText =
    'position:absolute;bottom:9%;left:50%;transform:translateX(-50%);max-width:80vw;text-align:center'
  hud.append(status)
  if (IS_TOUCH) {
    for (const [i, label] of ['Crouch', 'Use'].entries()) {
      const button = document.createElement('button')
      button.textContent = label
      button.className = 'chip'
      button.style.cssText = `position:absolute;right:16px;top:${40 + i * 13}%;padding:10px;pointer-events:auto;z-index:5`
      if (!i) {
        ui.el.crouch = button
        button.setAttribute('aria-pressed', 'false')
      }
      button.onclick = () => {
        if (i) interact()
        else {
          player.touchLow = !player.touchLow
          button.setAttribute('aria-pressed', String(player.touchLow))
        }
      }
      hud.append(button)
    }
  }
  return status
}

export function controlAt(space, player) {
  let nearby
  for (const control of space.data.mechanisms) {
    a.fromArray(control.p)
    if (a.distanceTo(player.camera.position) >= control.radius || !space.visible(player.camera.position, a))
      continue
    if (!space.data.region || (control.passage && a.distanceTo(player.pos) < 1)) return control
    nearby ??= control
  }
  return nearby
}

export function guidance(engine) {
  const { ui, space, player, state, cycle, status } = engine
  const exit = space.data.exit.p,
    pos = player.pos
  const delta = exit[1] - pos.y
  const dist = pos.distanceTo(a.fromArray(exit))
  ui.updateHud(state, {
    relAngle: yawTo(pos.toArray(), exit) - player.yaw,
    dist,
    levelLabel:
      (engine.exploring ? 'EXPLORE  /  ' : '') +
      (space.data.dimensions ? 'RUN ' : 'LEVEL ') + state.level + '   ·   ' + locationAt(space.data, pos),
    distanceLabel: compassText(dist, delta),
    floorDelta: Math.abs(delta) >= 1.7 ? Math.sign(delta) : 0,
  })
  const control = controlAt(space, player)
  const action = control && !cycle.moving ? (IS_TOUCH ? 'Use' : 'E') + '  ·  ' + control.name : null
  const label = engine.stream?.requested ? 'Opening passage…'
    : engine.stream?.retryAt > cycle.time && control?.passage ? 'Passage unavailable · try again'
    : action || (player.low ? 'Crouched  /  ' : '') + cycle.label()
  if (label !== status.textContent) status.textContent = label
  engine.touch?.setFlashlight(state.flashlightOn)
  ui.el.crouch?.setAttribute('aria-pressed', String(player.touchLow))
  ui.el.mapwrap.classList.toggle('hidden', !engine.settings.get('minimap'))
  if (player.grounded) record(engine.track, pos)
  if (engine.settings.get('minimap')) minimap(ui.el.minimap, space, player, engine.track)
}
