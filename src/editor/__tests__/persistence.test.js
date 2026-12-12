import { afterEach, describe, expect, it, vi } from 'vitest'
import { EditorMap } from '../EditorMap.js'
import { EditorApp } from '../EditorApp.js'
import { decodeMapFile, encodeMapFile } from '../format/yrmap.js'
import { confirmDialog } from '../ui/overlay.js'

vi.mock('../ui/overlay.js', () => ({ confirmDialog: vi.fn() }))

function editor() {
  const app = Object.create(EditorApp.prototype)
  return Object.assign(app, {
    map: new EditorMap(), revision: 0, mode: 'document', world: {}, sim: {}, review: {},
    _scheduleReaudit() {}, panel: { refresh() {} }, select() {}, documentStructures: () => [],
    notify: vi.fn(), view2d: { centerOn() {} },
  })
}

function storage() {
  const entries = new Map()
  const store = {
    getItem: k => entries.get(k) ?? null,
    setItem: vi.fn((k, v) => entries.set(k, v)),
    removeItem: k => entries.delete(k),
  }
  vi.stubGlobal('localStorage', store)
  return store
}
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('editor document ownership', () => {
  it('publishes only the latest name through a delayed write and queued edits', async () => {
    const store = storage()
    const a = editor()
    const gate = Promise.withResolvers()
    const read = Response.prototype.arrayBuffer
    vi.spyOn(Response.prototype, 'arrayBuffer').mockImplementationOnce(async function () {
      const bytes = await read.call(this)
      await gate.promise
      return bytes
    })
    a.map.meta.name = 'First'
    const first = a._autosave()
    a.renameDocument('Second')
    const second = a._autosave()
    a.renameDocument('Latest')
    const last = a._autosave()
    expect(a.autosaveState.state).not.toBe('saved')
    gate.resolve()
    await Promise.all([first, second, last])
    expect(a.autosaveState.state).toBe('saved')
    expect(store.setItem).toHaveBeenCalledTimes(1)
    const b = editor()
    await b._restoreAutosave()
    expect(b.map.meta.name).toBe('Latest')
  })

  it('ignores failures from an obsolete writer through edit, undo and redo', async () => {
    storage()
    const a = editor()
    const delayed = Promise.withResolvers()
    vi.spyOn(Response.prototype, 'arrayBuffer').mockImplementationOnce(() => delayed.promise)
    a.renameDocument('Keep')
    const saving = a._autosave()
    a.map.mutate(() => { a.map.meta.seed = 725 })
    a.onDocumentChanged()
    a.undo()
    expect(a.map.meta.seed).not.toBe(725)
    a.redo()
    expect(a.autosaveState.state).toBe('dirty')
    delayed.reject(Error('old revision'))
    await saving
    expect(a.autosaveState.state).toBe('dirty')
    await a._autosave()
    const b = editor()
    await b._restoreAutosave()
    expect(b.map.meta).toMatchObject({ seed: 725, name: 'Keep' })
  })

  it('holds the save for the new map when the previous one settles', async () => {
    storage()
    const a = editor()
    const delayed = Promise.withResolvers()
    vi.spyOn(Response.prototype, 'arrayBuffer').mockImplementationOnce(() => delayed.promise)
    a.renameDocument('Old')
    const saving = a._autosave()
    a.newMap()
    a.renameDocument('New')
    const next = a._autosave()
    delayed.resolve(new ArrayBuffer(1))
    await Promise.all([saving, next])
    const b = editor()
    await b._restoreAutosave()
    expect(b.map.meta.name).toBe('New')
  })

  it('keeps a newer edit on declined import and pairs export bytes with the original filename', async () => {
    storage()
    const a = editor()
    a.renameDocument('Export source')
    const file = await encodeMapFile(new EditorMap({ name: 'replacement' }))
    const gate = Promise.withResolvers()
    const importTask = a._loadFile({ arrayBuffer: () => gate.promise })
    const link = { click: vi.fn() }
    vi.stubGlobal('document', { createElement: () => link })
    const blob = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test')
    const exporting = a.exportMap()
    a.renameDocument('Changed')
    confirmDialog.mockResolvedValueOnce(false)
    gate.resolve(file)
    await Promise.all([importTask, exporting])
    expect(confirmDialog).toHaveBeenCalledOnce()
    expect(a.map.meta.name).toBe('Changed')
    expect(link.download).toBe('Export_source.yrmap')
    expect((await decodeMapFile(await blob.mock.calls[0][0].arrayBuffer())).meta.name).toBe('Export source')
    await a._autosave()
  })

  it('does not overwrite a rename during restoration or another tab’s save', async () => {
    const store = storage()
    const a = editor()
    a.renameDocument('Saved')
    await a._autosave()
    const b = editor()
    const restore = b._restoreAutosave()
    b.renameDocument('Newer')
    await restore
    expect(b.map.meta.name).toBe('Newer')
    a.renameDocument('Other tab')
    await a._autosave()
    const before = store.getItem('yr-editor-autosave-v1')
    await b._autosave()
    expect(b.autosaveState.state).toBe('conflict')
    expect(store.getItem('yr-editor-autosave-v1')).toBe(before)
  })

  it('rejects an old import after New and after a newer import', async () => {
    storage()
    const a = editor()
    const old = await encodeMapFile(new EditorMap({ name: 'old' }))
    const newer = await encodeMapFile(new EditorMap({ name: 'newer' }))
    const gate = Promise.withResolvers()
    const load = a._loadFile({ arrayBuffer: () => gate.promise })
    a.newMap()
    gate.resolve(old)
    await load
    expect(a.map.meta.name).not.toBe('old')
    const pending = Promise.withResolvers()
    const stale = a._loadFile({ arrayBuffer: () => pending.promise })
    await a._loadFile({ arrayBuffer: async () => newer })
    pending.resolve(old)
    await stale
    await a._autosave()
    expect(a.map.meta.name).toBe('newer')
  })

  it('recovers an edit made inside the debounce window and retains a valid fallback', async () => {
    const store = storage()
    const a = editor()
    a.renameDocument('Good')
    await a._autosave()
    a.renameDocument('Recent')
    expect(a.autosaveState.state).toBe('dirty')
    a._checkpoint()
    const b = editor()
    await b._restoreAutosave()
    expect(b.map.meta.name).toBe('Recent')
    store.setItem('yr-editor-autosave-v1', 'broken')
    const c = editor()
    await c._restoreAutosave()
    expect(c.map.meta.name).toBe('Good')
    expect(c.autosaveState.state).toBe('recovered')
  })

  it('does not report success or destroy the last saved map on quota failure', async () => {
    const store = storage()
    const a = editor()
    a.renameDocument('Good')
    await a._autosave()
    store.setItem.mockImplementation(() => { throw Error('quota') })
    a.renameDocument('Rejected')
    await a._autosave()
    expect(a.autosaveState.state).toBe('failed')
    const b = editor()
    await b._restoreAutosave()
    expect(b.map.meta.name).toBe('Good')
  })

  it('invalidates all calculated fields on edit, replacement and source switch', () => {
    storage()
    vi.useFakeTimers()
    const a = editor()
    for (const fn of [() => a.onDocumentChanged(), () => a.newMap(), () => { a.mode = 'explore'; a.exitExplore() }]) {
      a.sim = { id: 'settings', distance: {}, report: {}, a: {}, b: {}, light: {}, path: {}, relight: {}, isovist: {} }
      fn()
      for (const k of ['distance','report','a','b','light','path','relight','isovist']) expect(a.sim[k]).toBeNull()
      expect(a.sim.id).toBe('settings')
    }
  })
})
