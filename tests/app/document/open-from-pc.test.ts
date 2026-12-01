import { expect, test } from 'bun:test'
import type { NimiAppScope } from '@nimiplatform/kit/core/app-session'
import { pickDesignFromPC } from '@/app/document/open-from-pc'
import {
  PC_DESIGN_INTEGRATION, PC_DESIGN_PICK, PC_DESIGN_READ, PC_DESIGN_CLOSE, PC_DESIGN_CHUNK_BYTES
} from '@/app/document/pc-contract'

function documentProvider(bytes: Uint8Array, truncate = false) {
  const operations: string[] = []
  const integration = {
    async listCatalog() {
      return [{ integrationId: PC_DESIGN_INTEGRATION, available: true, targetRef: 'pc',
        permittedOperations: [PC_DESIGN_PICK, PC_DESIGN_READ, PC_DESIGN_CLOSE] }]
    },
    async invoke({ operation, inputJson }: { operation: string; inputJson: string }) {
      operations.push(operation)
      const { offset } = JSON.parse(inputJson)
      const result = operation === PC_DESIGN_PICK ? { id: 'selection', name: '设计.fig', size: bytes.length }
        : operation === PC_DESIGN_READ ? { data: Buffer.from(bytes.subarray(offset,
          Math.min(offset + PC_DESIGN_CHUNK_BYTES, bytes.length) - Number(truncate))).toString('base64') }
          : { closed: true }
      return { status: 'completed', resultJson: JSON.stringify(result) }
    }
  }
  return { operations, scope: { client: { integration }, signal: new AbortController().signal } as unknown as NimiAppScope }
}

test('opens the chosen design with its original bytes, name and chunk order', async () => {
  const data = new Uint8Array(PC_DESIGN_CHUNK_BYTES + 13)
  data[0] = 2
  data[PC_DESIGN_CHUNK_BYTES] = 251
  const { scope, operations } = documentProvider(data)
  const file = await pickDesignFromPC(scope)
  expect(file?.name).toBe('设计.fig')
  expect(new Uint8Array(await file!.arrayBuffer())).toEqual(data)
  expect(operations).toEqual([PC_DESIGN_PICK, PC_DESIGN_READ, PC_DESIGN_READ, PC_DESIGN_CLOSE])
})

test('refuses partial files and releases the selected document', async () => {
  const { scope, operations } = documentProvider(new Uint8Array(19), true)
  await expect(pickDesignFromPC(scope)).rejects.toThrow('Incomplete design file')
  expect(operations.at(-1)).toBe(PC_DESIGN_CLOSE)
})
