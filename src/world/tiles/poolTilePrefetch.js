import { ChunkData } from '../ChunkData.js'
import { LOAD_RADIUS } from '../constants.js'
import { deepFreeze, resolveMapFamily } from '../mapFamily.js'
import { CHUNK_DESCRIPTORS } from './cloneChunk.js'
import { configSignature, tileCache } from './familyChunk.js'
import { keyString, tileKeyOf } from './tileKey.js'

// Poolrooms covers the three storeys with one tile. At a 4-chunk load
// radius the existing neighbour ring of 3-chunk tiles is already cached.
// Instead prepare the strip that will enter the radius at the next crossing.
// Movement only, one tile in flight. Gameplay never awaits a worker.
export class PoolTilePrefetch {
  constructor(gen, seed, config, current) {
    this.gen = gen
    this.seed = seed >>> 0
    this.config = config
    this.profile = resolveMapFamily(config)
    this.signature = configSignature(config, this.profile)
    this.current = current
    this.worker = null
    this.pending = null
    this.failed = false
    this.completed = null
    this.serial = 0
  }

  step(cx, cy, cz, dx, dz) {
    if (this.pending || this.failed || !Number.isFinite(dx + dz)) return
    const speed = Math.max(Math.abs(dx), Math.abs(dz))
    if (speed < 0.0001) return
    const sx = Math.abs(dx) >= speed * 0.1 ? Math.sign(dx) : 0
    const sz = Math.abs(dz) >= speed * 0.1 ? Math.sign(dz) : 0
    const stamp = `${cx},${cy},${cz}:${sx},${sz}`
    if (stamp === this.completed) return
    const r = LOAD_RADIUS + 1
    // Centre first, then fan out on both leading edges including the
    // diagonal. The band's key deduplicates all rows of each tile.
    for (let i = 0; i <= r; i++) {
      for (let sign = 1; sign >= -1; sign -= 2) {
        const offset = i * sign
        if (sx && (i < r || sign === sz) && this._request(cx + sx * r, cy, cz + offset)) return
        if (sz && i < r && this._request(cx + offset, cy, cz + sz * r)) return
        if (!i) break
      }
    }
    this.completed = stamp
  }

  _request(cx, cy, cz) {
    const k = tileKeyOf(this.gen.tile, cx, cy, cz)
    if (!k || this.gen.footprint(this.seed, cx, cy, cz, this.profile) !== 'tile') return false
    const key = keyString(this.profile.family, this.seed, this.signature, k)
    if (tileCache.has(this.gen, key)) return false
    try {
      if (!this.worker) {
        this.worker = new Worker(new URL('./poolTileWorker.js', import.meta.url), { type: 'module' })
        this.worker.onmessage = ({ data }) => this._accept(data)
        this.worker.onmessageerror = this.worker.onerror = () => this.dispose()
      }
      const id = ++this.serial
      this.pending = { key, id }
      this.worker.postMessage({ id, seed: this.seed, config: this.config, k })
    } catch {
      this.dispose()
    }
    return true
  }

  _accept({ id, bake }) {
    if (!this.pending || id !== this.pending.id) return
    const { key } = this.pending
    this.pending = null
    if (!this.current()) return
    if (!bake || bake.fallback || keyString(this.profile.family, this.seed, this.signature, bake.key) !== key) {
      this.dispose()
      return
    }
    // A foreground miss can win the race. Never replace a live bake or
    // transfer from it. Restore the prototype and frozen descriptor
    // contract lost by structured clone before publishing to the same LRU.
    if (tileCache.has(this.gen, key)) return
    for (const d of bake.chunks.values()) {
      Object.setPrototypeOf(d, ChunkData.prototype)
      for (const f of CHUNK_DESCRIPTORS) deepFreeze(d[f])
    }
    for (const field of ['key', 'spawns', 'exits', 'notes', 'stats']) deepFreeze(bake[field])
    tileCache.set(this.gen, key, Object.freeze(bake))
  }

  dispose() {
    this.failed = true
    this.pending = null
    this.worker?.terminate()
    this.worker = null
  }
}
