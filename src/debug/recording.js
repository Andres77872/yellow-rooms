import * as THREE from 'three'

// Offline camera pass. The consumer decides whether and how to read pixels.
// A sequential frame index drives both camera animation and continuous metering.
export async function withRecording(engine, {
  width = 1280, height = 720, fps = 30, sensor = 0.15, hud = false, startTime = 3.7,
} = {}, run) {
  const g = engine
  if (g._recording || g.captureFrozen || g._loading || g._graphicsState || g._disposed ||
      g.pathTrace?.active || g.deferred.pathTraceHook?.enabled) throw new Error('Recording unavailable')
  if (!Number.isFinite(startTime) || !Number.isFinite(sensor) || ![width, height].every(v => Number.isInteger(v) && v > 0) ||
      width * height > 3840 * 2160 || width > 4096 || height > 4096 ||
      ![24, 30, 60].includes(fps) || !(sensor >= 0 && sensor <= 1)) {
    throw new Error('Invalid recording settings')
  }
  await g.whenAssetsSettled()
  await g.deferred.whenLightingReady()
  if (g._disposed || g._recording || g._loading || g._graphicsState || g.captureFrozen) throw new Error('Recording interrupted')
  const { renderer, camera, deferred: d, controller, ui } = g
  const size = renderer.getSize(new THREE.Vector2())
  const ratio = renderer.getPixelRatio()
  const visibility = ui.root.style.visibility
  const saved = { time: g._time, dropouts: d._dropoutNext, lastTime: d._lastTime, rotation: camera.rotation.clone(), aspect: camera.aspect,
    frame: d.signalUniforms.uFrame.value, sensor: d.grade.sensorNoise.value, input: controller.suspended }
  const session = {}
  g._recording = session
  controller.suspended = true
  let index = 0
  try {
    if (!hud) ui.root.style.visibility = 'hidden'
    renderer.setPixelRatio(1)
    renderer.setSize(width, height, false)
    d.setSize()
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    d.resetAdaptation()
    g.torchBounce.reset()
    d._lastTime = null
    const frame = ({ yaw = saved.rotation.y, pitch = saved.rotation.x } = {}) => {
      if (g._recording !== session || session.cancelled || g._graphicsState || g._disposed) {
        throw new Error('Recording interrupted')
      }
      g._time = startTime + index / fps
      camera.rotation.set(pitch, yaw, 0, 'YXZ')
      g._updateCameraMatrices()
      g._updateFlicker(0, false)
      g._updateTorch(index ? 1 / fps : 0)
      d.captureFrame = index++ % 4096
      d.grade.sensorNoise.value = g.settings.get('noise') === 'off' ? 0 : sensor
      d.render(g._time)
      return renderer.domElement
    }
    return await run({ frame, fps, width, height })
  } finally {
    g._recording = null
    g._time = saved.time
    g._last = performance.now()
    controller.suspended = !!g._graphicsState || saved.input
    ui.root.style.visibility = visibility
    camera.aspect = saved.aspect
    camera.rotation.copy(saved.rotation)
    camera.updateProjectionMatrix()
    g._updateCameraMatrices()
    d.captureFrame = null
    d.signalUniforms.uFrame.value = saved.frame
    d._lastTime = saved.lastTime
    d._dropoutNext = saved.dropouts
    d._motionValid = false
    d.grade.sensorNoise.value = saved.sensor
    if (!g._disposed) {
      renderer.setPixelRatio(ratio)
      renderer.setSize(size.x, size.y, false)
      d.setSize()
      d.resetAdaptation()
      g.torchBounce.reset()
      g._updateTorch(0)
      g._updateFlicker(0, g._dipActive > 0)
      if (session.resized) g._onResize()
      g._invalidateIdleRender()
    }
  }
}
