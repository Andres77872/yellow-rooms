import { Vector3 } from 'three'
import { IS_TOUCH } from '../core/device.js'
import { worlds } from './catalog.js'
import { yawTo } from './shape.js'
import { locationAt, compassText } from './layers.js'

import { minimap, record } from './survey.js'
const a = new Vector3()

export function setupMenu(ui, player, interact) {
  const { title, familySelect, hud } = ui.el
  const link = title.querySelector('#world-mode')
  link.href = location.pathname
  link.firstChild.textContent = 'CLASSIC WORLDS'
  title.querySelector('.kicker').textContent = 'NEW WORLDS  /  FIELD SERIES'
  title.querySelector('.build').textContent = 'NEW WORLDS  ·  VOL. 02'
  familySelect.replaceChildren(...Object.entries(worlds).map(([id, [name]]) => new Option(name, id)))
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
  for (const control of space.data.mechanisms) {
    a.fromArray(control.p)
    if (a.distanceTo(player.camera.position) < control.radius && space.visible(player.camera.position, a))
      return control
  }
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
      `LEVEL ${state.level}   ·   ${locationAt(space.data, pos)}`,
    distanceLabel: compassText(dist, delta),
    floorDelta: Math.abs(delta) >= 1.7 ? Math.sign(delta) : 0,
  })
  const control = controlAt(space, player)
  const action = control && !cycle.moving ? (IS_TOUCH ? 'Use' : 'E') + '  ·  ' + control.name : null
  const label = action || (player.low ? 'Crouched  /  ' : '') + cycle.label()
  if (label !== status.textContent) status.textContent = label
  engine.touch?.setFlashlight(state.flashlightOn)
  ui.el.mapwrap.classList.toggle('hidden', !engine.settings.get('minimap'))
  if (player.grounded) record(engine.track, pos)
  if (engine.settings.get('minimap')) minimap(ui.el.minimap, space, player, engine.track)
}
