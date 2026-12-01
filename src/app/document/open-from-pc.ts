import * as v from 'valibot'
import { sleep } from '@open-pencil/std/timing'
import type { NimiAppScope } from '@nimiplatform/kit/core/app-session'
import {
  PC_DESIGN_INTEGRATION, PC_DESIGN_PICK, PC_DESIGN_READ, PC_DESIGN_CLOSE,
  PC_DESIGN_CHUNK_BYTES, PC_DESIGN_MAX_BYTES
} from './pc-contract'

const documentInfo = v.object({
  id: v.string(), name: v.string(),
  size: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(PC_DESIGN_MAX_BYTES))
})
const chunk = v.object({ data: v.pipe(v.string(), v.maxLength(Math.ceil(PC_DESIGN_CHUNK_BYTES / 3) * 4)) })

/** The primary PC asks its user to choose one document for this transfer. */
export async function pickDesignFromPC({ client, signal }: NimiAppScope): Promise<File | null> {
  signal.throwIfAborted()
  const integration = client.integration
  const targets = (await integration.listCatalog()).filter(row =>
    row.integrationId === PC_DESIGN_INTEGRATION && row.available &&
    [PC_DESIGN_PICK, PC_DESIGN_READ, PC_DESIGN_CLOSE].every(op => row.permittedOperations.includes(op))
  )
  signal.throwIfAborted()
  if (targets.length === 0) throw new Error('Open OpenPencil on your primary PC and allow its document integration in Nimi Home.')
  if (targets.length > 1) throw new Error('Choose a single OpenPencil document connection in Nimi Home.')
  const targetRef = targets[0].targetRef
  async function call(operation: string, input: object) {
    signal.throwIfAborted()
    let call = await integration.invoke({ targetRef, operation, inputJson: JSON.stringify(input) })
    while (call.status === 'accepted') {
      await sleep(100, signal)
      call = await integration.getCall({ callId: call.callId })
    }
    signal.throwIfAborted()
    if (call.status !== 'completed') throw new Error(call.errorCode || 'The PC could not complete the file transfer.')
    return JSON.parse(call.resultJson) as unknown
  }

  const { id, name, size } = v.parse(documentInfo, await call(PC_DESIGN_PICK, {}))
  if (!id) return null
  try {
    if (!/^[^/\\]+\.(?:fig|pen|jam|deck|drawio|dio)$/i.test(name)) throw new Error('Unsupported design document.')
    const parts: ArrayBuffer[] = []
    for (let offset = 0; offset < size; offset += PC_DESIGN_CHUNK_BYTES) {
      const { data } = v.parse(chunk, await call(PC_DESIGN_READ, { id, offset }))
      const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
      if (bytes.length !== Math.min(size - offset, PC_DESIGN_CHUNK_BYTES)) throw new Error('Incomplete design file from the PC.')
      parts.push(bytes.buffer)
    }
    return new File(parts, name)
  } finally {
    if (!signal.aborted) await call(PC_DESIGN_CLOSE, { id })
  }
}
