import { randomUUID } from 'node:crypto'
import { open, type FileHandle } from 'node:fs/promises'
import path from 'node:path'
import type { NimiIntegrationProviderCall, NimiLocalAppIntegrationClient } from '@nimiplatform/sdk/app'
import {
  PC_DESIGN_CHUNK_BYTES, PC_DESIGN_CLOSE, PC_DESIGN_INTEGRATION, PC_DESIGN_MAX_BYTES,
  PC_DESIGN_PICK, PC_DESIGN_READ,
} from '../src/app/document/pc-contract.ts'

const string = { type: 'string' }
const number = { type: 'integer', minimum: 0 }
const formats = ['fig', 'pen', 'jam', 'deck', 'drawio', 'dio']
const idleLimit = 15 * 60_000
function schema(properties: Record<string, object>) {
  return JSON.stringify({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false })
}
function operation(name: string, displayName: string, input: Record<string, object>, output: Record<string, object>) {
  return { name, displayName, description: displayName, inputSchemaJson: schema(input), outputSchemaJson: schema(output),
    effect: 'read', retryPolicy: 'none' as const, supportsCancel: false as const }
}
const operations = [
  operation(PC_DESIGN_PICK, 'Choose a design file on this PC', {}, { id: string, name: string, size: number }),
  operation(PC_DESIGN_READ, 'Read the selected design', { id: string, offset: number }, { data: string }),
  operation(PC_DESIGN_CLOSE, 'Finish reading the selected design', { id: string }, { closed: { type: 'boolean' } }),
]

export function providePcDocuments(
  integration: NimiLocalAppIntegrationClient,
  pickFile: (extensions: string[]) => Promise<string | undefined>
) {
  const files = new Map<string, { owner: string; file: FileHandle; size: number; mtimeMs: number; touched: number }>()
  let live = true
  let picking = false
  let target = ''
  async function release(id: string) {
    const held = files.get(id)
    files.delete(id)
    await held?.file.close()
  }
  async function execute(call: NimiIntegrationProviderCall) {
    if (call.targetRef !== target) throw new Error('DOCUMENT_OPERATION_UNAVAILABLE')
    if (!call.consumerRef) throw new Error('DOCUMENT_CONSUMER_REQUIRED')
    const input = JSON.parse(call.inputJson)
    if (call.operation === PC_DESIGN_PICK) {
      if (picking) throw new Error('DOCUMENT_PICKER_BUSY')
      picking = true
      try {
        const chosen = await pickFile(formats)
        if (!live) throw new Error('DOCUMENT_SESSION_ENDED')
        if (!chosen) return { id: '', name: '', size: 0 }
        if (!formats.includes(path.extname(chosen).slice(1).toLowerCase())) throw new Error('DOCUMENT_FORMAT_UNSUPPORTED')
        const file = await open(chosen, 'r')
        try {
          const { size, mtimeMs } = await file.stat().then(info => {
            if (!info.isFile()) throw new Error('DOCUMENT_FORMAT_UNSUPPORTED')
            if (info.size > PC_DESIGN_MAX_BYTES) throw new Error('DOCUMENT_TOO_LARGE')
            return info
          })
          if (!live) throw new Error('DOCUMENT_SESSION_ENDED')
          const id = randomUUID()
          files.set(id, { owner: call.consumerRef, file, size, mtimeMs, touched: Date.now() })
          return { id, name: path.basename(chosen), size }
        } catch (error) { await file.close(); throw error }
      } finally { picking = false }
    }
    const held = files.get(input.id)
    if (!held || held.owner !== call.consumerRef) throw new Error('DOCUMENT_HANDLE_UNAVAILABLE')
    if (Date.now() - held.touched >= idleLimit) {
      await release(input.id)
      throw new Error('DOCUMENT_HANDLE_UNAVAILABLE')
    }
    if (call.operation === PC_DESIGN_CLOSE) {
      await release(input.id)
      return { closed: true }
    }
    if (call.operation !== PC_DESIGN_READ) throw new Error('DOCUMENT_OPERATION_UNAVAILABLE')
    const offset = input.offset
    if (!Number.isSafeInteger(offset) || offset < 0 || offset >= held.size) throw new Error('DOCUMENT_OFFSET_INVALID')
    held.touched = Date.now()
    const bytes = Buffer.alloc(Math.min(PC_DESIGN_CHUNK_BYTES, held.size - offset))
    const { bytesRead } = await held.file.read(bytes, 0, bytes.length, offset)
    const current = await held.file.stat()
    if (files.get(input.id) !== held) throw new Error('DOCUMENT_HANDLE_UNAVAILABLE')
    if (bytesRead !== bytes.length || current.size !== held.size || current.mtimeMs !== held.mtimeMs) {
      await release(input.id)
      throw new Error('DOCUMENT_CHANGED')
    }
    return { data: bytes.toString('base64') }
  }
  async function dispatch(call: NimiIntegrationProviderCall) {
    let resultJson = '', errorCode = ''
    try { resultJson = JSON.stringify(await execute(call)) }
    catch (error) { errorCode = error instanceof Error && /^DOCUMENT_[A-Z_]+$/.test(error.message) ? error.message : 'DOCUMENT_READ_FAILED' }
    if (live) await integration.completeProvider({ callId: call.callId, resultJson, errorCode })
  }
  const timer = setInterval(() => {
    for (const [id, item] of files) if (Date.now() - item.touched >= idleLimit) void release(id)
  }, 60_000)
  timer.unref()
  function stop() {
    if (!live) return
    live = false
    clearInterval(timer)
    for (const id of files.keys()) void release(id)
    if (target) void integration.unregisterProvider({ targetRef: target }).catch(() => {})
  }
  void (async () => {
    const provider = await integration.registerProvider({
      integrationId: PC_DESIGN_INTEGRATION, displayName: 'OpenPencil documents on this PC', operations,
      skill: 'Ask the person on this PC to choose one design. Read the bytes using its private handle, then close the handle.',
    })
    target = provider.targetRef
    if (!live) { await integration.unregisterProvider({ targetRef: target }); return }
    while (live) {
      const { calls } = await integration.pollProvider({ waitMs: 25000 })
      if (!live) break
      for (const call of calls) void dispatch(call).catch(fail)
    }
  })().catch(fail)
  function fail(error: unknown) {
    if (live) console.error('OpenPencil PC document sharing:', error instanceof Error ? error.message : String(error))
    stop()
  }
  return { stop }
}
