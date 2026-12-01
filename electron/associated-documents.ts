import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { app, type BrowserWindow } from 'electron'
import type { NimiElectronCommandHandler } from '@nimiplatform/kit/shell/electron/main'
import { readDocumentAsset } from './document-assets.js'

const formats = ['fig', 'jam', 'deck', 'pen', 'drawio', 'dio', 'mmd', 'mermaid']
const writable = new Set(['fig', 'jam', 'deck'])

/** OS-open events grant one selected path. Renderers receive an opaque document reference. */
export function associatedDocuments(window: () => BrowserWindow | undefined) {
  const queue = new Set<string>()
  const grants = new Map<string, { path: string; ext: string; mtimeMs: number }>()
  function enqueue(file: string) {
    if (!path.isAbsolute(file) || !formats.includes(path.extname(file).slice(1).toLowerCase())) return
    queue.add(file)
    const editor = window()
    if (editor && !editor.isDestroyed()) editor.webContents.send('open-pencil:associated')
  }
  app.on('open-file', (event, file) => { event.preventDefault(); enqueue(file) })
  // On Windows, Explorer hands the selected document to the process in its arguments.
  if (process.platform === 'win32') for (const arg of process.argv.slice(1)) enqueue(arg)

  const handlers: Record<string, NimiElectronCommandHandler> = {
    'openpencil.associated.take': async () => {
      const selected: string | undefined = queue.values().next().value
      if (!selected) return null
      queue.delete(selected)
      const filePath = await realpath(selected)
      const info = await stat(filePath)
      if (!info.isFile()) throw new Error('The selected design is not a regular file')
      const id = randomUUID()
      const ext = path.extname(selected).slice(1).toLowerCase()
      const bytes = await readFile(filePath)
      grants.set(id, { path: filePath, ext, mtimeMs: info.mtimeMs })
      return { id, name: path.basename(selected), bytes, writable: writable.has(ext) }
    },
    'openpencil.associated.resource': ({ payload }) => {
      const held = typeof payload.id === 'string' && grants.get(payload.id)
      if (!held) throw new Error('The document is no longer open')
      return readDocumentAsset(held.path, payload.relative)
    },
    'openpencil.associated.save': async ({ payload }) => {
      const held = typeof payload.id === 'string' && grants.get(payload.id)
      if (!held || !writable.has(held.ext) || !(payload.bytes instanceof Uint8Array)) throw new Error('Invalid design save')
      const info = await stat(held.path)
      if (info.mtimeMs !== held.mtimeMs) throw new Error('The design changed on disk. Save a copy to keep both versions.')
      const staged = await mkdtemp(path.join(path.dirname(held.path), '.open-pencil-'))
      try {
        const temporary = path.join(staged, 'document')
        await writeFile(temporary, payload.bytes, { mode: info.mode })
        await rename(temporary, held.path)
        held.mtimeMs = (await stat(held.path)).mtimeMs
      } finally { await rm(staged, { recursive: true, force: true }) }
    },
    'openpencil.associated.release': ({ payload }) => { if (typeof payload.id === 'string') grants.delete(payload.id) },
  }
  return { handlers, reset() { grants.clear(); queue.clear() } }
}
