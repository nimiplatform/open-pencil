import { execFile } from 'node:child_process'
import path from 'node:path'
import type { NimiElectronCommandHandler } from '@nimiplatform/kit/shell/electron/main'

export function symbolHandlers(directory: string, packaged: boolean): Record<string, NimiElectronCommandHandler> {
  if (process.platform !== 'darwin') return {}
  const binary = path.join(packaged ? process.resourcesPath : directory, 'open-pencil-symbols')
  const run = (mode: 'catalogue' | 'render', request = '') => new Promise<string | null>((resolve, reject) => {
    const child = execFile(binary, [mode], { env: {}, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }, (error, out) => {
      if (error) reject(error)
      else resolve(out === 'null' ? null : out)
    })
    child.stdin?.on('error', reject)
    child.stdin?.end(request, 'utf8')
  })
  return {
    'openpencil.symbols.catalogue': () => run('catalogue'),
    'openpencil.symbols.render': ({ payload }) => {
      if (typeof payload.request !== 'string') throw new Error('Expected a symbol drawing request')
      return run('render', payload.request)
    }
  }
}
