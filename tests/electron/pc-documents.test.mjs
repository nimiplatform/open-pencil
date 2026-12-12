import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { providePcDocuments } from '../../electron/pc-documents.ts'

test('only the requesting client can read the chosen design until close or expiry', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'pencil-documents-'))
  const selected = path.join(root, '草稿.pen')
  await writeFile(selected, 'draft')
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const pick = t.mock.fn(async () => selected)
  let batch = Promise.withResolvers()
  const replies = new Map()
  const provider = providePcDocuments({
    async registerProvider() { return { targetRef: 'current' } },
    async pollProvider() {
      const calls = await batch.promise
      batch = Promise.withResolvers()
      return { calls }
    },
    async completeProvider(reply) { replies.get(reply.callId).resolve(reply) },
    async unregisterProvider() {}
  }, pick)
  t.after(async () => {
    provider.stop()
    batch.resolve([])
    await rm(root, { recursive: true, force: true })
  })

  async function call(operation, input = {}, consumerRef = 'browser', targetRef = 'current') {
    const callId = String(replies.size)
    const result = Promise.withResolvers()
    replies.set(callId, result)
    batch.resolve([{ callId, operation, inputJson: JSON.stringify(input), consumerRef, targetRef }])
    const { errorCode, resultJson } = await result.promise
    return errorCode || JSON.parse(resultJson)
  }

  assert.equal(await call('document.pick', {}, 'browser', 'retired'), 'DOCUMENT_OPERATION_UNAVAILABLE')
  assert.equal(pick.mock.callCount(), 0)
  const { id, name } = await call('document.pick')
  assert.equal(name, '草稿.pen')
  const read = { id, offset: 0 }
  assert.equal(await call('document.read', read, 'other'), 'DOCUMENT_HANDLE_UNAVAILABLE')
  assert.equal(await call('document.close', { id }, 'other'), 'DOCUMENT_HANDLE_UNAVAILABLE')
  assert.equal(Buffer.from((await call('document.read', read)).data, 'base64').toString(), 'draft')
  now += 15 * 60_000
  assert.equal(await call('document.read', read), 'DOCUMENT_HANDLE_UNAVAILABLE')

  const next = await call('document.pick')
  assert.deepEqual(await call('document.close', { id: next.id }), { closed: true })
  assert.equal(await call('document.read', { id: next.id, offset: 0 }), 'DOCUMENT_HANDLE_UNAVAILABLE')
})
