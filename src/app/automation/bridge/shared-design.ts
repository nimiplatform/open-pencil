import { createToolDescriptors, isSelectionScopeTool } from '@open-pencil/mcp/tools'
import { isRecord } from '@open-pencil/std/records'

const openDesignTools = new Set(createToolDescriptors(false).filter(tool =>
  tool.availability === 'default' && tool.capabilities.every(capability =>
    capability === 'document:read' || capability === 'document:write'
  )
).map(tool => tool.name))

/** The editor independently enforces what the person shared on this connection. */
export function checkSharedDesignCommand(scope: 'document' | 'selection', command: string, args: unknown): void {
  if (command === 'agent_session_opened' || command === 'agent_session_closed') return
  if (command === 'tool' && isRecord(args) && typeof args.name === 'string' && openDesignTools.has(args.name)) {
    if (scope === 'document' || (args.scope === 'selection' && isSelectionScopeTool(args.name))) return
  }
  if (scope === 'document' && openDesignTools.has(command) &&
    ['list_documents', 'create_document', 'activate_document', 'undo', 'redo'].includes(command)) return
  throw new Error('This operation is outside the shared design tools.')
}
