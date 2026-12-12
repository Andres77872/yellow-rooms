import { decodeMapFile, encodeMapFile, encodeRawMapFile } from './format/yrmap.js'

const KEY = 'yr-editor-autosave-v1'
const PREVIOUS = KEY + '-previous'

function toBase64(bytes) {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(bin)
}

// The map reference identifies a document. A new revision also supersedes
// old operations within that document (including late errors).
export class DocumentStore {
  constructor(app) {
    this.app = app
    this.pending = null
    this.writer = null
    this.lastGood = null
  }

  status(state) {
    this.app.autosaveState = { state, at: Date.now() }
    this.app.ui?.showSaveState?.(state)
  }

  reset() {
    clearTimeout(this.timer)
    this.pending = null
    this.status('idle')
  }

  changed() {
    clearTimeout(this.timer)
    this.pending = null
    this.status('dirty')
    this.timer = setTimeout(() => this.save(), 800)
  }

  current({ map, revision }) {
    return this.app.map === map && this.app.revision === revision
  }

  save() {
    clearTimeout(this.timer)
    const { map, revision } = this.app
    this.pending = { map, revision }
    this.writer ??= this.drain()
    return this.writer
  }

  async drain() {
    try {
      while (this.pending) {
        const job = this.pending
        this.pending = null
        this.status('saving')
        try {
          // encodeMapFile freezes the payload before its first await.
          const bytes = await encodeMapFile(job.map)
          if (this.current(job)) this.commit(bytes)
        } catch {
          if (this.current(job) && this.app.autosaveState.state !== 'saved') this.status('failed')
        }
      }
    } finally {
      this.writer = null
    }
  }

  commit(bytes) {
    const encoded = toBase64(bytes)
    const current = localStorage.getItem(KEY)
    // A second tab replaced the record while this page was editing.
    if (this.observed !== undefined && current !== this.observed) {
      this.status('conflict')
      return
    }
    if (this.lastGood && this.lastGood !== encoded && this.savedRevision !== this.app.revision) {
      // A spare copy is useful, but it must not prevent updating the
      // primary record when storage is tight.
      try { localStorage.setItem(PREVIOUS, this.lastGood) } catch { /* optional */ }
    }
    try {
      localStorage.setItem(KEY, encoded)
    } catch (error) {
      if (current !== this.lastGood || !current) throw error
      localStorage.removeItem(PREVIOUS)
      localStorage.setItem(KEY, encoded)
    }
    this.lastGood = this.observed = encoded
    this.savedRevision = this.app.revision
    this.status('saved')
  }

  checkpoint() {
    if (!['dirty', 'saving', 'failed'].includes(this.app.autosaveState.state)) return
    try {
      this.commit(encodeRawMapFile(this.app.map))
    } catch {
      // The compressed save can still fit. Keep it scheduled.
      this.status('failed')
    }
  }

  async restore() {
    const { map, revision, _importId } = this.app
    for (const key of [KEY, PREVIOUS]) {
      try {
        const data = localStorage.getItem(key)
        if (key === KEY) this.observed = data
        if (!data) continue
        const restored = await decodeMapFile(Uint8Array.from(atob(data), c => c.charCodeAt(0)))
        if (!this.current({ map, revision }) || _importId !== this.app._importId) return
        this.lastGood = data
        this.app._adoptMap(restored)
        this.status(key === KEY ? 'saved' : 'recovered')
        return
      } catch {
        if (this.current({ map, revision }) && _importId === this.app._importId) this.status('failed')
      }
    }
  }
}
