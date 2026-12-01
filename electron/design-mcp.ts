import { randomBytes } from 'node:crypto'
import { BrowserWindow, dialog } from 'electron'
import type { NimiElectronCommandHandler } from '@nimiplatform/kit/shell/electron/main'
import type { ServerHandle } from '@open-pencil/mcp'

// The upstream MCP server runs inside this Host, with its own ephemeral credentials.
// No child inherits the Nimi process environment.
export function createDesignMcpHost() {
  let pending: Promise<ServerHandle | null> | undefined
  let server: ServerHandle | null = null
  let generation = 0

  async function stop() {
    generation++
    const closing = server
    server = null
    await closing?.close()
    await pending?.catch(() => undefined)
  }

  const start: NimiElectronCommandHandler = async ({ event, payload }) => {
    if (pending || server) throw new Error('Design sharing is already active')
    const selectionOnly = payload.selectionOnly === true
    const owner = BrowserWindow.getAllWindows().find(w => w.webContents.id === event.sender?.id)
    if (!owner) throw new Error('The editor window is unavailable')
    const epoch = generation
    let connection: { endpoint: string; appToken: string; clientToken: string } | undefined
    pending = (async () => {
      const allowed = await dialog.showMessageBox(owner, {
        type: 'question',
        message: selectionOnly ? 'Share selected layers with local MCP clients?' : 'Share your open designs with local MCP clients?',
        detail: selectionOnly ? 'Clients with the access token can inspect the selected layers.' : 'Clients with the access token can inspect and edit your open designs.',
        buttons: ['Cancel', 'Share'], cancelId: 0, defaultId: 0,
      })
      if (allowed.response !== 1 || epoch !== generation) return null
      const { startServer } = await import('@open-pencil/mcp')
      const { createToolDescriptors, mcpClientToken } = await import('@open-pencil/mcp/tools')
      const authToken = randomBytes(32).toString('hex')
      const appToken = randomBytes(32).toString('hex')
      const clientToken = await mcpClientToken(authToken)
      const disabledTools = createToolDescriptors(false)
        .filter(tool => !tool.capabilities.every(capability => capability === 'document:read' || capability === 'document:write'))
        .map(tool => tool.name)
      const handle = await startServer({
        withTcp: true, privateTcpEndpoint: true, httpPort: 0,
        authToken, appToken, mcpRoot: null, enableEval: false, disabledTools,
        scope: selectionOnly ? 'selection' : 'document',
      })
      if (epoch !== generation || owner.isDestroyed()) {
        await handle.close()
        return null
      }
      server = handle
      connection = { endpoint: `http://127.0.0.1:${handle.httpPort}/mcp`, appToken, clientToken }
      return handle
    })()
    try {
      await pending
      return connection ?? null
    } finally {
      pending = undefined
    }
  }
  return { handlers: { 'openpencil.design.share': start, 'openpencil.design.stop': stop }, stop }
}
