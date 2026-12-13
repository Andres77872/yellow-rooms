import { execFileSync } from 'node:child_process'
import { mkdir, writeFile, mkdtemp } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createReadStream } from 'node:fs'
import assert from 'node:assert/strict'

const raw = fps => ['-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', '1280x720', '-framerate', String(fps)]
const ffmpeg = args => execFileSync('ffmpeg', ['-nostdin', '-loglevel', 'error', ...args])
function ssim(filename, reference, fps) {
  const stats = filename + (reference === filename + '.yuv' ? '.own.log' : '.clean.log')
  ffmpeg(['-i', filename, ...raw(fps), '-i', reference, '-lavfi', 'ssim=stats_file=' + stats, '-f', 'null', '-'])
  return stats
}
async function score(file, count) {
  const { readFile } = await import('node:fs/promises')
  const matches = [...(await readFile(file, 'utf8')).matchAll(/Y:([0-9.]+)/g)]
  assert.equal(matches.length, count)
  return matches.reduce((sum, m) => sum + Number(m[1]), 0) / count
}

async function brightness(file) {
  let sum = 0
  let offset = 0
  let n = 0
  for await (const block of createReadStream(file)) {
    for (const v of block) {
      if (offset < 1280 * 720) { sum += v; n++ }
      if (++offset === 1280 * 720 * 1.5) offset = 0
    }
  }
  return sum / n
}

// Store the lossless PNGs, uncompressed comparison sources and two-pass logs
// in a unique directory. Frame numbering is fixed, independent of wall time.
export async function videoTrial(page, output) {
  const dir = await mkdtemp(resolve(output, 'video-'))
  const trials = []
  let dest
  let index = 0
  await page.exposeFunction('writeFrame', async url => {
    if (!dest || index >= 90 || !url.startsWith('data:image/png;base64,')) throw new Error('Unexpected video frame')
    await writeFile(resolve(dest, String(index++).padStart(3, '0') + '.png'), Buffer.from(url.split(',')[1], 'base64'))
  })
  for (const family of ['office', 'sewer', 'lattice']) {
    await page.evaluate(async family => {
      const g = window.__game
      g._running = false
      cancelAnimationFrame(g._raf)
      g.controller.lock = () => {}
      g._applySetting('noise', 'danger')
      g.startRun('perf1', family)
      for (const e of g.enemies) { e.active = false; e.mesh.visible = false }
      g.state.flashlightOn = family === 'lattice'
      g.deferred.lightUniforms.uFlashOn.value = Number(g.state.flashlightOn)
      g._applyFX(0)
      g._updateOccluders()
      await g.deferred.whenLightingReady()
      g.deferred.render(g._time)
    }, family)
    for (const fps of family === 'office' ? [30, 60] : [30]) {
      let clean
      for (const sensor of fps === 30 ? [0, 0.15, 0.7] : [0, 0.15]) {
        dest = resolve(dir, family + '-' + sensor + '-' + fps)
        await mkdir(dest)
        index = 0
        const elapsed = await page.evaluate(async ({ fps, sensor }) => {
          const g = window.__game
          const snapshot = () => JSON.stringify([g.capture().render, g.ui.root.style.visibility,
            g._frameLimit, g.deferred.look.id, g.deferred.grade.sensorNoise.value, localStorage.getItem('yellowrooms.settings')])
          const before = snapshot()
          const start = performance.now()
          const yaw = g.controller.yaw
          await g.withRecording({ fps, sensor }, async ({ frame }) => {
            for (let i = 0; i < 90; i++) {
              const canvas = frame({ yaw: yaw + Math.PI * i / 178, pitch: 0.1 * Math.sin(2 * Math.PI * i / 89) })
              await window.writeFrame(canvas.toDataURL())
            }
          })
          if (snapshot() !== before) throw new Error('Recording leaked player settings')
          return performance.now() - start
        }, { fps, sensor })
        assert.equal(index, 90)
        const file = dest + '.mp4'
        const source = file + '.yuv'
        clean ??= source
        ffmpeg(['-framerate', String(fps), '-i', resolve(dest, '%03d.png'), '-vf',
          'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-f', 'rawvideo', source])
        for (const pass of [1, 2]) {
          ffmpeg([...raw(fps), '-i', source, '-c:v', 'libx264', '-preset', 'medium', '-threads', '4',
            '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'iec61966-2-1',
            '-g', '90', '-b:v', '2000k', '-pass', String(pass), '-passlogfile', dest + '-pass',
            ...(pass === 1 ? ['-f', 'null', '-'] : [file])])
        }
        const meta = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file])).streams[0]
        assert.equal(Number(meta.nb_frames), 90)
        const own = await score(ssim(file, source, fps), 90)
        const reference = clean === source ? own : await score(ssim(file, clean, fps), 90)
        const row = { family, fps, sensor, frames: index, encodedFrames: Number(meta.nb_frames), exportMs: elapsed,
          bitRate: Number(meta.bit_rate), meanY: await brightness(source), own, reference }
        trials.push(row)
        console.log('Video', JSON.stringify(row))
        await writeFile(resolve(dir, 'results.json'), JSON.stringify(trials, null, 2))
      }
    }
  }
  return trials
}
