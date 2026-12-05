import { afterEach, expect, test } from 'bun:test'

import { asDouble } from '@open-pencil/test-support/doubles'

import { askModel } from '@/app/ai/models/ask'
import { createAIModelRuntime } from '@/app/ai/models/runtime'
import { modelSnapshot, nimiAIReady, nimiScope, nimiState } from '@/app/nimi/session'

afterEach(() => {
  nimiState.value = undefined
})

test.each([false, true])(
  'a ready route can answer with or without a named config record (%p)',
  async (named) => {
    const inputs: unknown[] = []
    const signal = new AbortController().signal
    nimiState.value = asDouble<NonNullable<typeof nimiState.value>>({
      runtime: {
        status: 'connected',
        scope: {
          signal,
          client: {
            aiConfig: {
              get: async () => ({
                record: named ? { configRef: '0123456789abcdef0123456789abcdef' } : undefined,
                revision: '2',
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
              })
            },
            ai: {
              scenario: {
                execute: async (input: unknown) => {
                  inputs.push(input)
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
    expect(inputs).toHaveLength(1)
    expect(inputs[0]).toMatchObject({ type: 'text-generate' })
    if (named)
      expect(inputs[0]).toHaveProperty('configuration', {
        configRef: '0123456789abcdef0123456789abcdef',
        expectedRevision: '2'
      })
    else expect(inputs[0]).not.toHaveProperty('configuration')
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
