import { afterEach, expect, test } from 'bun:test'

import { asDouble } from '@open-pencil/test-support/doubles'

import { askModel } from '@/app/ai/models/ask'
import { createAIModelRuntime } from '@/app/ai/models/runtime'
import {
  bindNimiShell,
  modelSnapshot,
  nimiAIReady,
  nimiScope,
  nimiShell,
  nimiState,
  openNimiModelSettings,
  resetNimiSessionStateForTests
} from '@/app/nimi/session'

afterEach(resetNimiSessionStateForTests)

test.each([
  { role: 'design', revision: '0', expectedSelection: { slotId: 'main' } },
  { role: 'design', revision: '2', expectedSelection: { slotId: 'main', expectedRevision: '2' } },
  { role: 'fast', revision: '0', expectedSelection: { slotId: 'fast' } },
  { role: 'fast', revision: '3', expectedSelection: { slotId: 'fast', expectedRevision: '3' } },
  { role: 'review', revision: '4', expectedSelection: { slotId: 'review', expectedRevision: '4' } },
  { role: 'vision', revision: '5', expectedSelection: { slotId: 'vision', expectedRevision: '5' } }
] as const)(
  'resolves a role and sends its selected revision %p',
  async ({ role, revision, expectedSelection }) => {
    const queries: unknown[] = []
    const calls: Array<{ input: unknown; options: unknown }> = []
    const signal = new AbortController().signal
    nimiState.value = asDouble<NonNullable<typeof nimiState.value>>({
      view: {
        viewKey: 'design',
        scope: {
          signal,
          client: {
            aiConfig: {
              get: async (query: { slotId: string }) => {
                queries.push(query.slotId)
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
    const opened: unknown[] = []
    nimiShell.value = asDouble<NonNullable<typeof nimiShell.value>>({
      openCenter: (target: unknown) => opened.push(target)
    })
    openNimiModelSettings(role)
    expect(opened).toEqual([{ section: 'models', slotId: expectedSelection.slotId }])
    queries.length = 0
    const runtime = await createAIModelRuntime(role)
    if (!runtime) throw new Error('Expected a configured role')
    expect(runtime.takesImages).toBe(true)
    expect(await askModel(runtime, { text: '检查' })).toBe('设计')
    expect(queries).toEqual([expectedSelection.slotId])
    expect(calls).toHaveLength(1)
    expect(calls[0]?.input).toMatchObject({ type: 'text-generate' })
    expect(calls[0]?.options).toMatchObject({ selection: expectedSelection })
  }
)

test('only main changes invalidate the active chat, without changing its session', async () => {
  const signal = new AbortController().signal
  const reads: string[] = []
  let ready = false
  const shell = Object.assign(new EventTarget(), {
    snapshot: {
      identity: { status: 'signed-in', user: null, viewKey: 'design', signal },
      runtime: { status: 'connected' },
      view: {
        viewKey: 'design',
        scope: {
          signal,
          client: {
            aiConfig: {
              get: async ({ slotId }: { slotId: string }) => {
                reads.push(slotId)
                return {
                  effectiveSelections: ready ? [{ capabilityContract: 'text.generate', state: 'ready' }] : []
                }
              }
            }
          }
        }
      }
    }
  })
  const changed = (slotId: string) =>
    shell.dispatchEvent(new CustomEvent('nimi:slot-change', { detail: { slotId } }))
  const binding = bindNimiShell(asDouble<NonNullable<typeof nimiShell.value>>(shell))
  try {
    await Promise.resolve()
    expect(nimiAIReady.value).toBe(false)
    ready = true
    changed('review')
    await Promise.resolve()
    expect(nimiAIReady.value).toBe(false)
    changed('main')
    await Promise.resolve()
    expect(nimiAIReady.value).toBe(true)
    expect(nimiScope.value?.signal).toBe(signal)
  } finally {
    binding.dispose()
  }
  changed('main')
  expect(reads).toEqual(['main', 'main'])
})

test('a model lookup from a disconnected session cannot re-enable chat', async () => {
  const pending = Promise.withResolvers<NonNullable<typeof modelSnapshot.value>>()
  nimiState.value = asDouble<NonNullable<typeof nimiState.value>>({
    view: {
      viewKey: 'design',
      scope: {
        signal: new AbortController().signal,
        client: { aiConfig: { get: () => pending.promise } }
      }
    }
  })
  expect(nimiScope.value).not.toBe(null)
  expect(nimiAIReady.value).toBe(false)
  nimiState.value = asDouble<NonNullable<typeof nimiState.value>>({
    runtime: { status: 'recovering' },
    view: { viewKey: 'design', scope: null }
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

test.each(['review', 'vision', 'fast'] as const)(
  'an empty or blocked %s role never uses the design model',
  async (role) => {
    let blocked = false
    const requests: string[] = []
    nimiState.value = asDouble<NonNullable<typeof nimiState.value>>({
      view: {
        viewKey: 'design',
        scope: {
          signal: new AbortController().signal,
          client: {
            aiConfig: {
              get: async ({ slotId }: { slotId: string }) => {
                requests.push(slotId)
                if (!blocked) return { revision: '0', config: null, effectiveSelections: [] }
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
    expect(await createAIModelRuntime(role)).toBeNull()
    blocked = true
    expect(await createAIModelRuntime(role)).toBeNull()
    expect(requests).toEqual([role, role])
  }
)
