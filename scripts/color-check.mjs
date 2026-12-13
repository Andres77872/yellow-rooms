// Push neutral sRGB codes through the same range, matrix and transfer as the
// motion benchmark. Compare decoded samples at patch centres, without a display.
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

export function colorCheck(output) {
  const levels = [0, 4, 8, 12, 16, 24, 32, 48, 64, 96, 128, 160, 192, 224, 248, 255]
  const source = Buffer.alloc(1280 * 720 * 3)
  for (let i = 0; i < source.length; i++) source[i] = levels[Math.floor((i / 3 % 1280) / 80)]
  const file = resolve(output, 'range-test.mp4')
  const run = (args, input) => execFileSync('ffmpeg', ['-loglevel', 'error', ...args], { input, maxBuffer: 5000000 })
  run(['-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '1280x720', '-i', 'pipe:0',
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    '-c:v', 'libx264', '-b:v', '2000k', '-color_range', 'tv', '-colorspace', 'bt709',
    '-color_primaries', 'bt709', '-color_trc', 'iec61966-2-1', file], source)
  const decoded = run(['-i', file, '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'])
  const yuv = run(['-i', file, '-pix_fmt', 'yuv420p', '-f', 'rawvideo', 'pipe:1'])
  const patches = levels.map((value, i) => {
    const pos = 1280 * 360 + i * 80 + 40
    const rgb = [...decoded.subarray(3 * pos, 3 * pos + 3)]
    const y = yuv[pos]
    assert.ok(rgb.every(v => Math.abs(v - value) <= 3))
    assert.ok(Math.abs(y - (16 + 219 * value / 255)) <= 2)
    return { value, rgb, y }
  })
  assert.ok(patches.every(({ y }, i) => !i || y > patches[i - 1].y))
  return patches
}
