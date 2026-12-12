import { afterEach, expect, test } from 'bun:test'

import { asDouble } from '@open-pencil/test-support/doubles'

import { askModel } from '@/app/ai/models/ask'
import { createAIModelRuntime } from '@/app/ai/models/runtime'
import { modelSnapshot, nimiAIReady, nimiScope, nimiState } from '@/app/nimi/session'

afterEach(() => {
  nimiState.value = undefined
})

test.each([
  { role: 'design', revision: '0', expectedSelection: { slotId: 'main' } },
  { role: 'design', revision: '2', expectedSelection: { slotId: 'main', expectedRevision: '2' } },
  { role: 'fast', revision: '3', expectedSelection: { slotId: 'fast', expectedRevision: '3' } },
  { role: 'review', revision: '4', expectedSelection: { slotId: 'review', expectedRevision: '4' } },
  { role: 'vision', revision: '5', expectedSelection: { slotId: 'main', expectedRevision: '5' } }
] as const)(
  'resolves a role and sends its selected revision %p',
  async ({ role, revision, expectedSelection }) => {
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
              get: async (query: { slotId: string }) => {
                queries.push(query.slotId)
                if (query.slotId === 'vision')
                  return { config: null, effectiveSelections: [], revision: '0' }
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
    const runtime = await createAIModelRuntime(role)
    expect(runtime.takesImages).toBe(true)
    expect(await askModel(runtime, { text: '检查' })).toBe('设计')
    expect(queries).toContain(role === 'design' ? 'main' : role)
    expect(queries.at(-1)).toBe(expectedSelection.slotId)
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

test('an explicitly blocked review does not send the design to the primary model', async () => {
  const requests: string[] = []
  nimiState.value = asDouble<NonNullable<typeof nimiState.value>>({
    runtime: {
      status: 'connected',
      scope: {
        signal: new AbortController().signal,
        client: {
          aiConfig: {
            get: async ({ slotId }: { slotId: string }) => {
              requests.push(slotId)
              return {
                revision: '1',
                config: {},
                effectiveSelections: [{ capabilityContract: 'text.generate', state: 'blocked' }]
              }
            }
          }
        }
      }
    }
  })
  requests.length = 0
  await expect(createAIModelRuntime('review')).rejects.toThrow()
  expect(requests).toEqual(['review'])
})
