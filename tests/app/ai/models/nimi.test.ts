import { afterEach, expect, test } from 'bun:test'

import { asDouble } from '@open-pencil/test-support/doubles'

import { askModel } from '@/app/ai/models/ask'
import { createAIModelRuntime } from '@/app/ai/models/runtime'
import { modelSnapshot, nimiAIReady, nimiScope, nimiState } from '@/app/nimi/session'

afterEach(() => {
  nimiState.value = undefined
})

test.each([
  { revision: '0', expectedSelection: { slotId: 'main' } },
  { revision: '2', expectedSelection: { slotId: 'main', expectedRevision: '2' } }
])(
  'a ready route can answer with revision %p on the main slot',
  async ({ revision, expectedSelection }) => {
    const queries: unknown[] = []
    const calls: Array<{ input: unknown; options: unknown }> = []
    const signal = new AbortController().signal
    nimiState.value = asDouble<NonNullable<typeof nimiState.value>>({
      runtime: {
        status: 'connected',
        scope: {
          signal,
          client: {
            aiConfig: {
              get: async (query?: unknown) => {
                queries.push(query)
                return {
                  revision,
                  effectiveSelections: [
                    {
                      capabilityContract: 'text.generate',
                      state: 'ready',
                      resource: {
                        oneofKind: 'cloud',
                        cloud: { target: { supportedFeatures: ['input.image'] } }
                      }
                    }
                  ]
                }
              }
            },
            ai: {
              scenario: {
                execute: async (input: unknown, options?: unknown) => {
                  calls.push({ input, options })
                  return {
                    output: {
                      type: 'text-generate',
                      items: [{ type: 'text', text: '设计' }],
                      finishReason: 'stop'
                    },
                    traceId: 'test'
                  }
                }
              }
            }
          }
        }
      }
    })
    const runtime = await createAIModelRuntime('design')
    expect(runtime.takesImages).toBe(true)
    expect(await askModel(runtime, { text: '检查' })).toBe('设计')
    expect(queries.length).toBeGreaterThanOrEqual(1)
    expect(queries.every((q) => (q as { slotId?: string } | undefined)?.slotId === 'main')).toBe(
      true
    )
    expect(calls).toHaveLength(1)
    expect(calls[0]?.input).toMatchObject({ type: 'text-generate' })
    expect(calls[0]?.options).toMatchObject({ selection: expectedSelection })
  }
)

test('a model lookup from a disconnected session cannot re-enable chat', async () => {
  const pending = Promise.withResolvers<NonNullable<typeof modelSnapshot.value>>()
  nimiState.value = asDouble<NonNullable<typeof nimiState.value>>({
    runtime: {
      status: 'connected',
      scope: {
        signal: new AbortController().signal,
        client: { aiConfig: { get: () => pending.promise } }
      }
    }
  })
  expect(nimiScope.value).not.toBe(null)
  expect(nimiAIReady.value).toBe(false)
  nimiState.value = asDouble<NonNullable<typeof nimiState.value>>({
    runtime: { status: 'recovering' }
  })
  pending.resolve(
    asDouble<NonNullable<typeof modelSnapshot.value>>({
      effectiveSelections: [{ capabilityContract: 'text.generate', state: 'ready' }]
    })
  )
  await pending.promise
  expect(modelSnapshot.value).toBeUndefined()
  expect(nimiAIReady.value).toBe(false)
})
