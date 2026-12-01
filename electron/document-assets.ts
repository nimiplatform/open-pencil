import { lstat, open, realpath } from 'node:fs/promises'
import path from 'node:path'

// The same relative resources the upstream desktop reader permits (desktop/src/files/grants.rs).
const assetTypes = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico', 'svg', 'ttf', 'otf', 'woff', 'woff2', 'css', 'pen'])

/** Read artwork referenced by a document the user selected in Chromium's picker or dropped. */
export async function readDocumentAsset(document: string, relative: unknown): Promise<Uint8Array | null> {
  if (!document || typeof relative !== 'string' || !relative || /[\\:\0]/.test(relative) || path.isAbsolute(relative)) {
    return null
  }
  const parts = relative.split('/').filter(part => part && part !== '.')
  if (parts.some(part => part.startsWith('.')) || !assetTypes.has(path.extname(relative).slice(1).toLowerCase())) return null
  const directory = path.dirname(await realpath(document))
  let candidate = directory
  try {
    for (const part of parts) {
      candidate = path.join(candidate, part)
      if ((await lstat(candidate)).isSymbolicLink()) return null
    }
    const handle = await open(candidate, 'r')
    try {
      const info = await handle.stat()
      if (!info.isFile() || await realpath(candidate) !== candidate) return null
      return await handle.readFile()
    } finally {
      await handle.close()
    }
  } catch (error) {
    if (error instanceof Error && 'code' in error && ['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(String(error.code))) return null
    throw error
  }
}
