import {
  isNimiConnectionRequiredResult,
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  type NimiAppScope,
  type NimiAppSessionSnapshot,
  type NimiRequireRuntimeResult,
  type NimiShellElement,
  type NimiShellEvents
} from '@nimiplatform/app-shell'
import { afterEach, describe, expect, test } from 'bun:test'

import { createDeferred } from '@open-pencil/std/async'
import { asDouble } from '@open-pencil/test-support/doubles'

import { askModel } from '@/app/ai/models/ask'
import { createAIModelRuntime } from '@/app/ai/models/runtime'
import { createAITools } from '@/app/ai/tools'
import { STOPPED_BEFORE_CALL } from '@/app/ai/tools/runner'
import {
  bindNimiShell,
  captureNimiScope,
  isNimiRevocationSnapshot,
  modelSnapshot,
  NIMI_REVOCATION_REASON_CODES,
  nimiAIReady,
  nimiRevoked,
  nimiScope,
  nimiViewKey,
  nimiWorkspaceResetEpoch,
  onNimiSessionReset,
  requestNimiRuntime,
  resetNimiSessionStateForTests,
  resolveNimiViewKey,
  type NimiSessionResetReason
} from '@/app/nimi/session'
import { createTab, getTabsSnapshot, resetTabsForAccountSwitch } from '@/app/tabs'

type MockShell = EventTarget & {
  snapshot: NimiAppSessionSnapshot
  bootstrap: { carrier?: string; accessMode?: string }
  refreshSlots: () => Promise<void>
  openCenter: (target?: unknown) => void
  requireRuntime: (options?: unknown) => NimiRequireRuntimeResult
  emit: <K extends keyof NimiShellEvents>(type: K, detail: NimiShellEvents[K]['detail']) => void
}

function makeScope(
  viewKey: string,
  options: {
    aiConfigGet?: (query: { slotId: string }) => Promise<unknown>
    execute?: (input: unknown, callOptions?: unknown) => Promise<unknown>
  } = {}
) {
  const controller = new AbortController()
  const reads: string[] = []
  const scope = asDouble<NimiAppScope>({
    viewKey,
    signal: controller.signal,
    features: { modelSettings: true },
    client: {
      aiConfig: {
        get: async (query: { slotId: string }) => {
          reads.push(query.slotId)
          if (options.aiConfigGet) return options.aiConfigGet(query)
          return {
            revision: '1',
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
          execute:
            options.execute ??
            (async () => ({
              output: {
                type: 'text-generate',
                items: [{ type: 'text', text: 'ok' }],
                finishReason: 'stop'
              },
              traceId: 'trace-test'
            }))
        }
      }
    }
  })
  return { scope, controller, reads }
}

function makeSnapshot(overrides: Partial<NimiAppSessionSnapshot> = {}): NimiAppSessionSnapshot {
  return asDouble<NimiAppSessionSnapshot>({
    identity: { status: 'signed-out' },
    runtime: { status: 'disconnected' },
    busy: 'none',
    issue: null,
    pendingRevocation: false,
    webView: null,
    ...overrides
  })
}

function createMockShell(
  initial: NimiAppSessionSnapshot,
  bootstrap: { carrier?: string; accessMode?: string } = {
    carrier: 'hosted-web',
    accessMode: 'guest-preview'
  }
): MockShell {
  const target = new EventTarget()
  const shell = Object.assign(target, {
    snapshot: initial,
    bootstrap,
    refreshSlots: async () => undefined,
    openCenter: () => undefined,
    requireRuntime: () =>
      Object.freeze({
        ok: false as const,
        reason: 'signed-out' as const,
        reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
        prompted: true
      }),
    emit<K extends keyof NimiShellEvents>(type: K, detail: NimiShellEvents[K]['detail']) {
      target.dispatchEvent(new CustomEvent(type, { detail }))
    }
  })
  return shell
}

afterEach(() => {
  resetTabsForAccountSwitch()
  resetNimiSessionStateForTests()
})

describe('app-shell 0.27.0 viewKey & Desktop consistency', () => {
  test('enforces ev.detail.viewKey > snapshot.webView.viewKey > scope.viewKey > null precedence', () => {
    const { scope } = makeScope('connection-1')
    const snapshot = makeSnapshot({
      identity: {
        status: 'signed-in',
        user: { displayName: 'Alice', accountId: 'acc-a' },
        viewKey: 'identity-alice',
        signal: new AbortController().signal
      },
      runtime: { status: 'connected', scope },
      webView: { viewKey: 'web-alice-1', scope }
    })

    expect(resolveNimiViewKey(snapshot, { viewKey: 'web-override-9', scope })).toBe(
      'web-override-9'
    )
    expect(resolveNimiViewKey(snapshot)).toBe('web-alice-1')
    expect(
      resolveNimiViewKey(
        makeSnapshot({
          identity: snapshot.identity,
          runtime: { status: 'connected', scope },
          webView: null
        })
      )
    ).toBe('connection-1')
    expect(
      resolveNimiViewKey(
        makeSnapshot({
          identity: snapshot.identity,
          runtime: { status: 'disconnected' },
          webView: null
        })
      )
    ).toBeNull()
  })

  test('Desktop (webView === null) stays consistent across nimi:scope-change and same-tick nimi:state-change without double refresh', async () => {
    const { scope, reads } = makeScope('connection-desktop-1')
    const initial = makeSnapshot({
      identity: {
        status: 'signed-in',
        user: { displayName: 'Desktop User', accountId: 'acc-desktop' },
        viewKey: 'identity-desktop',
        signal: new AbortController().signal
      },
      runtime: { status: 'connecting' },
      webView: null
    })
    const shell = createMockShell(initial, { carrier: 'native', accessMode: 'guest-preview' })
    const binding = bindNimiShell(asDouble<NimiShellElement>(shell))
    try {
      const connected = makeSnapshot({
        identity: initial.identity,
        runtime: { status: 'connected', scope },
        webView: null
      })
      shell.snapshot = connected
      shell.emit('nimi:scope-change', {
        scope,
        viewKey: 'connection-desktop-1',
        retained: false,
        reason: 'connected'
      })
      shell.emit('nimi:state-change', { snapshot: connected })
      await Promise.resolve()

      expect(nimiViewKey.value).toBe('connection-desktop-1')
      expect(nimiScope.value).toBe(scope)
      expect(reads).toEqual(['main'])
      expect(nimiAIReady.value).toBe(true)
    } finally {
      binding.dispose()
    }
  })
})

describe('revocation-first & nimi:state-change-only explicit signed-out', () => {
  test.each([
    { label: 'pendingRevocation', pendingRevocation: true, reasonCode: undefined },
    ...[...NIMI_REVOCATION_REASON_CODES].map((reasonCode) => ({
      label: reasonCode,
      pendingRevocation: false,
      reasonCode
    }))
  ])(
    'immediately revokes, latches, clears caches, and aborts in-flight scopes on $label',
    async ({ pendingRevocation, reasonCode }) => {
      const { scope } = makeScope('connection-a')
      const connected = makeSnapshot({
        identity: {
          status: 'signed-in',
          user: { displayName: 'Alice', accountId: 'acc-a' },
          viewKey: 'identity-a',
          signal: new AbortController().signal
        },
        runtime: { status: 'connected', scope },
        webView: { viewKey: 'web-a-1', scope }
      })
      const shell = createMockShell(connected)
      const resets: NimiSessionResetReason[] = []
      const stopReset = onNimiSessionReset((reason) => resets.push(reason))
      const binding = bindNimiShell(asDouble<NimiShellElement>(shell))
      try {
        await Promise.resolve()
        expect(nimiAIReady.value).toBe(true)
        const captured = captureNimiScope()
        expect(captured.signal.aborted).toBe(false)

        const revokedSnapshot = makeSnapshot({
          ...connected,
          pendingRevocation,
          issue: reasonCode
            ? { area: 'runtime', message: 'Revoked', reasonCode }
            : null
        })
        expect(isNimiRevocationSnapshot(revokedSnapshot)).toBe(true)
        shell.snapshot = revokedSnapshot
        shell.emit('nimi:state-change', { snapshot: revokedSnapshot })

        expect(nimiRevoked.value).toBe(true)
        expect(nimiScope.value).toBeNull()
        expect(nimiViewKey.value).toBeNull()
        expect(modelSnapshot.value).toBeUndefined()
        expect(captured.signal.aborted).toBe(true)
        expect(resets).toEqual(['revoked'])
        expect(() => captureNimiScope()).toThrow('paused or revoked')
      } finally {
        stopReset()
        binding.dispose()
      }
    }
  )

  test('latches revocation across unexpected sign-out and clears latch + private caches on nimi:state-change-only explicit signed-out', async () => {
    const { scope } = makeScope('connection-a')
    const connected = makeSnapshot({
      identity: {
        status: 'signed-in',
        user: { displayName: 'Alice', accountId: 'acc-a' },
        viewKey: 'identity-a',
        signal: new AbortController().signal
      },
      runtime: { status: 'connected', scope },
      webView: { viewKey: 'web-a-1', scope }
    })
    const shell = createMockShell(connected)
    const resets: NimiSessionResetReason[] = []
    const stopReset = onNimiSessionReset((reason) => resets.push(reason))
    const binding = bindNimiShell(asDouble<NimiShellElement>(shell))
    try {
      await Promise.resolve()
      // Unexpected sign-out (no runtime.reason: 'signed-out') latches revocation.
      const unexpected = makeSnapshot({
        identity: { status: 'signed-out' },
        runtime: { status: 'disconnected' },
        webView: null
      })
      shell.snapshot = unexpected
      shell.emit('nimi:state-change', { snapshot: unexpected })
      expect(nimiRevoked.value).toBe(true)
      expect(resets).toEqual(['revoked'])

      // Subsequent non-explicit signed-out snapshot keeps latch active.
      shell.emit('nimi:state-change', { snapshot: makeSnapshot() })
      expect(nimiRevoked.value).toBe(true)

      // Explicit signed-out via nimi:state-change ONLY clears the revocation latch & retires session.
      const explicitSignOut = makeSnapshot({
        identity: { status: 'signed-out' },
        runtime: { status: 'disconnected', reason: 'signed-out' },
        pendingRevocation: false,
        issue: null,
        webView: null
      })
      const epochBefore = nimiWorkspaceResetEpoch.value
      shell.snapshot = explicitSignOut
      shell.emit('nimi:state-change', { snapshot: explicitSignOut })

      expect(nimiRevoked.value).toBe(false)
      expect(nimiScope.value).toBeNull()
      expect(modelSnapshot.value).toBeUndefined()
      expect(nimiWorkspaceResetEpoch.value).toBe(epochBefore + 1)
      expect(resets).toEqual(['revoked', 'signed-out'])
    } finally {
      stopReset()
      binding.dispose()
    }
  })

  test('clears private caches and resets tabs on nimi:state-change-only explicit signed-out after manual-disconnect', async () => {
    const { scope } = makeScope('connection-a')
    const connected = makeSnapshot({
      identity: {
        status: 'signed-in',
        user: { displayName: 'Alice', accountId: 'acc-a' },
        viewKey: 'identity-a',
        signal: new AbortController().signal
      },
      runtime: { status: 'connected', scope },
      webView: { viewKey: 'web-a-1', scope }
    })
    const shell = createMockShell(connected)
    const binding = bindNimiShell(asDouble<NimiShellElement>(shell))
    try {
      await Promise.resolve()
      const tab = createTab()
      tab.store.graph.createNode('TEXT', tab.store.state.currentPageId, {
        name: 'Private Note',
        text: 'Account A secret'
      })
      expect(getTabsSnapshot()).toHaveLength(1)

      // Manual disconnect keeps local tab while aborting live Nimi runtime.
      const manualDisconnected = makeSnapshot({
        identity: connected.identity,
        runtime: { status: 'disconnected', reason: 'manual-disconnect' },
        webView: null
      })
      shell.snapshot = manualDisconnected
      shell.emit('nimi:scope-change', {
        scope: null,
        viewKey: null,
        retained: false,
        reason: 'manual-disconnect'
      })
      shell.emit('nimi:state-change', { snapshot: manualDisconnected })
      expect(nimiScope.value).toBeNull()
      expect(getTabsSnapshot()).toHaveLength(1)

      // Explicit sign-out arrives via nimi:state-change ONLY (scope/viewKey were already null).
      const explicitSignedOut = makeSnapshot({
        identity: { status: 'signed-out' },
        runtime: { status: 'disconnected', reason: 'signed-out' },
        webView: null
      })
      shell.snapshot = explicitSignedOut
      shell.emit('nimi:state-change', { snapshot: explicitSignedOut })

      expect(nimiRevoked.value).toBe(false)
      expect(getTabsSnapshot()).toHaveLength(0)
    } finally {
      binding.dispose()
    }
  })
})

describe('cross-account isolation & Adapter 0.11 AI abort no-backfill', () => {
  test('preserves canvas and tabs on transient-disconnect (retained: true) and reconnect', async () => {
    const { scope: scope1 } = makeScope('connection-1')
    const connected = makeSnapshot({
      identity: {
        status: 'signed-in',
        user: { displayName: 'Alice', accountId: 'acc-a' },
        viewKey: 'identity-a',
        signal: new AbortController().signal
      },
      runtime: { status: 'connected', scope: scope1 },
      webView: { viewKey: 'web-a-1', scope: scope1 }
    })
    const shell = createMockShell(connected)
    const binding = bindNimiShell(asDouble<NimiShellElement>(shell))
    try {
      await Promise.resolve()
      const tab = createTab()
      const rect = tab.store.graph.createNode('RECTANGLE', tab.store.state.currentPageId, {
        name: 'Draft Card',
        width: 120,
        height: 80
      })
      const epochBefore = nimiWorkspaceResetEpoch.value

      // Transient disconnect retains webView.viewKey and workspace.
      const transient = makeSnapshot({
        identity: connected.identity,
        runtime: { status: 'recovering' },
        webView: { viewKey: 'web-a-1', scope: null }
      })
      shell.snapshot = transient
      shell.emit('nimi:scope-change', {
        scope: null,
        viewKey: 'web-a-1',
        retained: true,
        reason: 'transient-disconnect'
      })
      shell.emit('nimi:state-change', { snapshot: transient })

      expect(nimiViewKey.value).toBe('web-a-1')
      expect(nimiWorkspaceResetEpoch.value).toBe(epochBefore)
      expect(getTabsSnapshot().map((t) => t.id)).toEqual([tab.id])
      expect(tab.store.graph.getNode(rect.id)?.name).toBe('Draft Card')

      // Reconnect on same webView preserves edits cleanly.
      const { scope: scope2 } = makeScope('connection-2')
      const reconnected = makeSnapshot({
        identity: connected.identity,
        runtime: { status: 'connected', scope: scope2 },
        webView: { viewKey: 'web-a-1', scope: scope2 }
      })
      shell.snapshot = reconnected
      shell.emit('nimi:scope-change', {
        scope: scope2,
        viewKey: 'web-a-1',
        retained: true,
        reason: 'connected'
      })
      shell.emit('nimi:state-change', { snapshot: reconnected })
      await Promise.resolve()

      expect(nimiScope.value).toBe(scope2)
      expect(nimiWorkspaceResetEpoch.value).toBe(epochBefore)
      expect(tab.store.graph.getNode(rect.id)?.name).toBe('Draft Card')
    } finally {
      binding.dispose()
    }
  })

  test('switching accounts aborts in-flight Adapter 0.11 AI generation and prevents stale layers from backfilling into Account B canvas', async () => {
    const delayedAI = createDeferred<string>()
    const started = createDeferred<undefined>()
    const { scope: scopeA } = makeScope('connection-a', {
      execute: async () => {
        started.resolve(undefined)
        return {
          output: {
            type: 'text-generate',
            items: [{ type: 'text', text: await delayedAI.promise }],
            finishReason: 'stop'
          },
          traceId: 'trace-a'
        }
      }
    })
    const snapshotA = makeSnapshot({
      identity: {
        status: 'signed-in',
        user: { displayName: 'Alice', accountId: 'acc-a' },
        viewKey: 'identity-a',
        signal: new AbortController().signal
      },
      runtime: { status: 'connected', scope: scopeA },
      webView: { viewKey: 'web-a-1', scope: scopeA }
    })
    const shell = createMockShell(snapshotA)
    const binding = bindNimiShell(asDouble<NimiShellElement>(shell))
    try {
      await Promise.resolve()
      const tabA = createTab()
      tabA.store.graph.createNode('TEXT', tabA.store.state.currentPageId, {
        name: 'Account A Heading',
        text: 'Secret A'
      })

      // Start an in-flight Adapter 0.11 AI call + bind AI tools for Account A's runtime signal.
      const runtimeA = await createAIModelRuntime('design')
      const toolsA = createAITools(tabA.store, undefined, undefined, () => !runtimeA.signal.aborted)
      const inFlightAsk = askModel(runtimeA, { text: 'Create a hero banner' })
      await started.promise

      // Switch to Account B while Account A's AI generation is still in flight.
      const { scope: scopeB } = makeScope('connection-b')
      const snapshotB = makeSnapshot({
        identity: {
          status: 'signed-in',
          user: { displayName: 'Bob', accountId: 'acc-b' },
          viewKey: 'identity-b',
          signal: new AbortController().signal
        },
        runtime: { status: 'connected', scope: scopeB },
        webView: { viewKey: 'web-b-2', scope: scopeB }
      })
      shell.snapshot = snapshotB
      shell.emit('nimi:scope-change', {
        scope: scopeB,
        viewKey: 'web-b-2',
        retained: false,
        reason: 'connected'
      })
      shell.emit('nimi:state-change', { snapshot: snapshotB })

      // Account A's tabs are cleared immediately; open Account B's fresh tab.
      expect(getTabsSnapshot()).toHaveLength(0)
      expect(runtimeA.signal.aborted).toBe(true)

      const tabB = createTab()
      expect(tabB.store.graph.getChildren(tabB.store.state.currentPageId)).toHaveLength(0)

      // Account A's stale AI promise resolves late -> askModel rejects due to aborted signal.
      delayedAI.resolve('Late Account A generation')
      await expect(inFlightAsk).rejects.toThrow()

      // A late mutating tool call bound to Account A's aborted runtime MUST refuse to write layers.
      const lateToolResult = await toolsA.create_shape.execute?.(
        { type: 'RECTANGLE', name: 'Stale Layer A', x: 0, y: 0, width: 100, height: 50 },
        {
          toolCallId: 'late-call-1',
          messages: [],
          context: undefined,
          abortSignal: runtimeA.signal
        }
      )
      expect(lateToolResult).toEqual({ error: STOPPED_BEFORE_CALL })
      expect(tabB.store.graph.getChildren(tabB.store.state.currentPageId)).toHaveLength(0)
      expect(getTabsSnapshot().map((t) => t.id)).toEqual([tabB.id])
    } finally {
      binding.dispose()
    }
  })

  test('on-demand requestNimiRuntime gates disconnected guest actions without crashing', () => {
    const shell = createMockShell(makeSnapshot())
    const prompts: unknown[] = []
    shell.requireRuntime = (options) => {
      prompts.push(options)
      return Object.freeze({
        ok: false as const,
        reason: 'signed-out' as const,
        reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
        prompted: true
      })
    }
    const binding = bindNimiShell(asDouble<NimiShellElement>(shell))
    try {
      const gate = requestNimiRuntime({ feature: 'Design chat', action: 'ai', slotId: 'main' })
      expect(isNimiConnectionRequiredResult(gate)).toBe(true)
      expect(gate.ok).toBe(false)
      if (!gate.ok) {
        expect(gate.prompted).toBe(true)
        expect(gate.reason).toBe('signed-out')
      }
      expect(prompts).toEqual([{ feature: 'Design chat', action: 'ai', slotId: 'main' }])
    } finally {
      binding.dispose()
    }
  })
})
