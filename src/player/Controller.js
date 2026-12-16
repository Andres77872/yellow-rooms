import * as THREE from 'three'
import { EYE_H, SPRINT_SPEED } from '../core/constants.js'
import { HeadBob } from './headbob.js'
import { CameraFx } from './cameraFx.js'
import { isEditableFocused } from '../core/input.js'

const MAX_PITCH = Math.PI / 2 - 0.05
// Thumb travel on a phone is far shorter than mouse travel, so touch look runs
// hotter than the shared sensitivity setting (which still scales it).
const TOUCH_LOOK_MULT = 2.2
const BATTERY_DRAIN = 1 / 90 // ~90s of light
const _euler = new THREE.Euler(0, 0, 0, 'YXZ')
const _right = new THREE.Vector3()

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
// Camera, input and flashlight. Explorer owns the spatial movement model.
export class Controller {
  constructor(camera, dom, state) {
    this._disposed = false
    this._eventBindings = []
    this.camera = camera
    this.dom = dom
    this.state = state
    camera.rotation.order = 'YXZ'

    this.pos = new THREE.Vector3(0, 0, 0) // feet position (y = ground height)
    this.vel = new THREE.Vector3()
    this.vy = 0
    this.grounded = true
    this.yaw = 0
    this.pitch = 0
    this.speed = 0
    this.speedMul = 1 // external movement multiplier (Engine drives enemy-proximity drag)
    this.sensitivity = 0.0022 // radians per pixel; Engine feeds this from Settings
    this.invertY = false // flight-stick style: pull down to look up
    this.invertX = false
    this.isLocked = false
    this.inputEnabled = true // debug mode parks the player by disabling this
    this.keys = new Set()
    this.move = { x: 0, z: 0 } // analog stick input, unit-clamped by the caller
    this.sprintTouch = false
    this.headbob = new HeadBob()
    this.camFx = new CameraFx()
    this.sprinting = false
    // Captured, not the FOV constant: the camera is the single source of truth,
    // and test cameras built with other fovs keep working.
    this._baseFov = camera.fov
    this._prevPhase = 0

    this.onStep = null // footstep callback
    this.onLand = null // (fallSpeed:number) => void, after a real airborne drop
    this.onLockChange = null // (locked:boolean) => void
    // Fired by pointerlockerror / a rejected requestPointerLock: Chrome refuses
    // re-locks for ~1.3s after an Esc-initiated unlock, and without this signal
    // a rejected resume would leave the game PLAYING with the cursor free and
    // no way to know the mouse is dead.
    this.onLockError = null
    this.onToggleFlashlight = null

    this._bind()
  }

  _bind() {
    const listen = (target, type, listener) => {
      target.addEventListener(type, listener)
      this._eventBindings.push([target, type, listener])
    }
    listen(globalThis, 'keydown', (e) => {
      if (this.suspended || this.acceptInput?.() === false) return
      this.keys.add(e.code)
      // Auto-repeat would strobe the beam (and its click voices) while held.
      if (e.code === 'KeyF' && !e.repeat && this.inputEnabled && !isEditableFocused()) {
        this._toggleFlashlight()
      }
    })
    listen(globalThis, 'keyup', (e) => this.keys.delete(e.code))
    listen(globalThis, 'blur', () => this.resetInput())
    listen(document, 'mousemove', (e) => {
      if (this.suspended || !this.isLocked || !this.inputEnabled || this.acceptInput?.() === false) return
      this._look(e.movementX, e.movementY, this.sensitivity)
    })
    listen(document, 'pointerlockchange', () => {
      this.isLocked = document.pointerLockElement === this.dom
      this.onLockChange?.(this.isLocked)
    })
    // Rejected/failed lock attempts surface here (see onLockError). Without a
    // listener the rejection is invisible to the engine.
    listen(document, 'pointerlockerror', () => this.onLockError?.())
  }

  resetInput() {
    this.keys.clear()
    this.setMove(0, 0, false)
  }

  dispose() {
    if (this._disposed) return
    this._disposed = true
    this.inputEnabled = false
    for (const [target, type, listener] of this._eventBindings) {
      target.removeEventListener(type, listener)
    }
    this._eventBindings.length = 0
    this.keys.clear()
    this.move.x = this.move.z = 0
    this.sprintTouch = false
    if (document.pointerLockElement === this.dom) this.unlock()
    this.isLocked = false
    this.onStep = this.onLand = this.onFloorChange = this.onVoidDeath = null
    this.onLockChange = this.onLockError = this.onToggleFlashlight = null
  }

  lock() {
    if (this._disposed) return
    const reportError = () => {
      if (!this._disposed) this.onLockError?.()
    }
    // The promise form lets the failure callback fire even in engines that
    // deliver a rejected promise without dispatching pointerlockerror.
    try {
      const p = this.dom.requestPointerLock({ unadjustedMovement: true })
      if (p && p.catch) p.catch(() => {
        if (!this._disposed) safeLock(this.dom, reportError)
      })
    } catch {
      safeLock(this.dom, reportError)
    }
  }
  unlock() {
    document.exitPointerLock?.()
  }

  // Touch look: same integrator as the mousemove handler, minus the pointer-lock
  // gate (touch mode never locks). dx/dy are drag deltas in px.
  lookDelta(dx, dy) {
    if (this.suspended || !this.inputEnabled || this.acceptInput?.() === false) return
    this._look(dx, dy, this.sensitivity * TOUCH_LOOK_MULT)
  }

  // The one place look input becomes rotation, so mouse and touch can't drift
  // apart on invert/clamp behaviour. dx/dy are pointer deltas in px, scale is
  // radians per px. Pitch stops just short of the poles so the view never flips.
  _look(dx, dy, scale) {
    this.yaw -= dx * scale * (this.invertX ? -1 : 1)
    const dp = dy * scale * (this.invertY ? -1 : 1)
    this.pitch = clamp(this.pitch - dp, -MAX_PITCH, MAX_PITCH)
  }

  // Touch move: analog vector (x strafe, z forward), caller-clamped to the
  // unit circle; consumed alongside the keyboard in step().
  setMove(x, z, sprint) {
    this.move.x = x
    this.move.z = z
    this.sprintTouch = sprint
  }

  toggleFlashlight() {
    if (!this.suspended && this.acceptInput?.() !== false) this._toggleFlashlight()
  }

  _toggleFlashlight() {
    if (this.state.phase !== 'PLAYING') return
    // A dead battery can't power the light back on (applyFrame auto-kills it at
    // 0); without this guard a depleted battery still grants free light + freeze.
    if (!this.state.flashlightOn && this.state.battery <= 0) return
    this.state.flashlightOn = !this.state.flashlightOn
    this.onToggleFlashlight?.(this.state.flashlightOn)
  }

  teleport(point, yaw = 0) {
    this.pos.fromArray(point)
    this.vel.set(0, 0, 0)
    this.vy = 0
    this.grounded = true
    this.yaw = yaw
    this.pitch = 0
    this.speed = 0
    this.speedMul = 1
    this.sprinting = false
    this.resetCameraFx()
  }

  setBobEnabled(on) {
    this.headbob.enabled = on
  }

  setCameraFxEnabled(on) {
    this.camFx.enabled = on
    this.headbob.fx = on
    if (!on) this.resetCameraFx()
  }

  // Snap the camera fx home NOW. applyFrame only runs while PLAYING, so a
  // pause-menu toggle (or quit to title) must not leave a kicked FOV frozen
  // behind the overlay.
  resetCameraFx() {
    this.camFx.reset()
    if (this.camera.fov !== this._baseFov) {
      this.camera.fov = this._baseFov
      this.camera.updateProjectionMatrix()
    }
  }

  // Per-frame: resources, camera transform, footsteps.
  applyFrame(dt) {
    // Flashlight battery
    if (this.state.flashlightOn && this.state.battery > 0) {
      this.state.battery = Math.max(0, this.state.battery - BATTERY_DRAIN * dt)
      if (this.state.battery <= 0) {
        this.state.flashlightOn = false
        this.onToggleFlashlight?.(false)
      }
    }

    // Head-bob + camera fx + camera
    const moving = this.speed > 0.4
    this.headbob.update(dt, this.speed, moving)
    const cam = this.camera
    const right = _right.set(1, 0, 0).applyEuler(_euler.set(0, this.yaw, 0))
    // Lean follows VELOCITY projected on right, not raw input: ACCEL gives free
    // ease-in/out and a blocking wall zeroes the lean with the motion.
    const strafe = clamp((this.vel.x * right.x + this.vel.z * right.z) / SPRINT_SPEED, -1, 1)
    this.camFx.update(dt, this.sprinting, strafe)
    cam.position.set(this.pos.x, this.pos.y + EYE_H, this.pos.z)
    cam.position.y += this.headbob.bobY + this.camFx.dipY
    cam.position.addScaledVector(right, this.headbob.bobX)
    cam.rotation.set(this.pitch, this.yaw, this.camFx.roll + this.headbob.bobRoll, 'YXZ')
    const fov = this._baseFov + this.camFx.fovOffset
    if (cam.fov !== fov) {
      cam.fov = fov
      cam.updateProjectionMatrix()
    }

    // Footstep on each downward bob crossing
    const phase = this.headbob.phase
    if (this._prevPhase >= 0 && phase < 0 && moving) this.onStep?.(this.speed)
    this._prevPhase = phase
  }
}

function safeLock(dom, reportError) {
  try {
    const p = dom.requestPointerLock()
    // Some browsers reject without dispatching document.pointerlockerror.
    // Notify the controller directly: a synthetic non-bubbling event on the
    // canvas never reaches the document listener.
    if (p && p.catch) p.catch(reportError)
  } catch {
    reportError()
  }
}
