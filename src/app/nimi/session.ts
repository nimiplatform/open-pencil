import {
  getNimiShell,
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  waitForNimiShell,
  type NimiAppScope,
  type NimiAppSessionSnapshot,
  type NimiRequireRuntimeReason,
  type NimiRequireRuntimeResult,
  type NimiShellElement,
  type NimiShellEvents,
  type NimiShellRequireRuntimeOptions
} from '@nimiplatform/app-shell'
import { computed, shallowRef, watch } from 'vue'

import { anySignal } from '@open-pencil/std/timing'

import type { AIModelRole } from '@/app/ai/models/types'
import { IS_BROWSER } from '@/constants'

export const NIMI_MAIN_SLOT_ID = 'main'

export const NIMI_REVOCATION_REASON_CODES: ReadonlySet<string> = new Set([
  'RUNTIME_CLIENT_SOURCE_PAUSED',
  'RUNTIME_CLIENT_NOT_ADMITTED',
  'SOURCE_NOT_ALLOWED',
  'RUNTIME_CLIENT_CONTEXT_INVALID',
  'PRIMARY_RUNTIME_BINDING_CHANGED',
  'RUNTIME_CLIENT_SOURCE_CHANGED'
])

export type NimiSessionResetReason =
  | 'signed-out'
  | 'revoked'
  | 'account-switch'
  | 'manual-disconnect'

export function isNimiRevocationSnapshot(snapshot: NimiAppSessionSnapshot | undefined): boolean {
  if (!snapshot) return false
  return (
    snapshot.pendingRevocation === true ||
    NIMI_REVOCATION_REASON_CODES.has(snapshot.issue?.reasonCode ?? '')
  )
}

function scopeFromSnapshot(
  snapshot: NimiAppSessionSnapshot | undefined,
  detail?: { readonly scope?: NimiAppScope | null }
): NimiAppScope | null {
  if (detail && 'scope' in detail) return detail.scope ?? null
  if (snapshot?.runtime.status === 'connected') return snapshot.runtime.scope
  return snapshot?.webView?.scope ?? null
}

export function resolveNimiViewKey(
  snapshot: NimiAppSessionSnapshot | undefined,
  detail?: { readonly viewKey?: string | null; readonly scope?: NimiAppScope | null }
): string | null {
  const scope = scopeFromSnapshot(snapshot, detail)
  return detail?.viewKey ?? snapshot?.webView?.viewKey ?? scope?.viewKey ?? null
}

export function nimiSlotForRole(role: AIModelRole) {
  return role === 'design' ? NIMI_MAIN_SLOT_ID : role
}

export const nimiActive = shallowRef(false)
export const nimiShell = shallowRef<NimiShellElement | null>(null)
export const nimiState = shallowRef<NimiAppSessionSnapshot>()
export const nimiViewKey = shallowRef<string | null>(null)
export const nimiRevoked = shallowRef(false)
export const nimiSessionGeneration = shallowRef(0)
export const nimiWorkspaceResetEpoch = shallowRef(0)

export const nimiScope = computed(() => {
  const state = nimiState.value
  if (!state || nimiRevoked.value || isNimiRevocationSnapshot(state)) return null
  const runtime = state.runtime
  return runtime.status === 'connected' ? runtime.scope : null
})
export const nimiIsWebApp = computed(() => {
  void nimiState.value
  const shell = nimiShell.value
  if (!nimiActive.value || !shell) return false
  return (
    shell.session?.account.kind === 'app-session' ||
    shell.bootstrap.carrier === 'hosted-web' ||
    shell.bootstrap.carrier === 'managed-web'
  )
})
export const modelSnapshot =
  shallowRef<
    Awaited<ReturnType<NonNullable<typeof nimiScope.value>['client']['aiConfig']['get']>>
  >()
const textSelection = computed(() =>
  modelSnapshot.value?.effectiveSelections.find(
    (selection) => selection.capabilityContract === 'text.generate'
  )
)
export const nimiAIReady = computed(
  () => !!nimiScope.value && textSelection.value?.state === 'ready'
)

let latestRead = 0
let sessionAbort = new AbortController()
const resetListeners = new Set<(reason: NimiSessionResetReason) => void>()

export function onNimiSessionReset(
  listener: (reason: NimiSessionResetReason) => void
): () => void {
  resetListeners.add(listener)
  return () => {
    resetListeners.delete(listener)
  }
}

export function abortInFlightNimiOperations(reason: string): void {
  latestRead++
  modelSnapshot.value = undefined
  nimiSessionGeneration.value++
  const previous = sessionAbort
  sessionAbort = new AbortController()
  previous.abort(new DOMException(`Nimi session ended (${reason})`, 'AbortError'))
}

function retirePrivateNimiSession(
  reason: NimiSessionResetReason,
  options?: { readonly clearWorkspace?: boolean }
): void {
  abortInFlightNimiOperations(reason)
  if (options?.clearWorkspace) {
    nimiWorkspaceResetEpoch.value++
  }
  const snapshotListeners = Array.from(resetListeners)
  for (const listener of snapshotListeners) {
    try {
      listener(reason)
    } catch (error) {
      console.error('[Nimi] Session reset listener failed:', error)
    }
  }
}

async function refreshModelSnapshot() {
  const scope = nimiScope.value
  if (!scope || nimiRevoked.value || isNimiRevocationSnapshot(nimiState.value)) return
  const read = ++latestRead
  const activeAbortSignal = sessionAbort.signal
  try {
    const snapshot = await scope.client.aiConfig.get({ slotId: NIMI_MAIN_SLOT_ID })
    if (
      scope === nimiScope.value &&
      read === latestRead &&
      !scope.signal.aborted &&
      !activeAbortSignal.aborted &&
      !nimiRevoked.value &&
      !isNimiRevocationSnapshot(nimiState.value)
    ) {
      modelSnapshot.value = snapshot
    }
  } catch {
    if (scope === nimiScope.value && read === latestRead) {
      modelSnapshot.value = undefined
    }
  }
}
watch(
  nimiScope,
  (scope) => {
    modelSnapshot.value = undefined
    if (scope) void refreshModelSnapshot()
  },
  { flush: 'sync' }
)
watch(
  nimiRevoked,
  (revoked) => {
    if (revoked) {
      latestRead++
      modelSnapshot.value = undefined
    }
  },
  { flush: 'sync' }
)

export function captureNimiScope(): NimiAppScope {
  const state = nimiState.value
  if (nimiRevoked.value || isNimiRevocationSnapshot(state)) {
    throw new Error('Your Nimi session is paused or revoked. Reconnect in Nimi Center.')
  }
  const runtime = state?.runtime
  if (runtime?.status !== 'connected') {
    throw new Error('Connect OpenPencil to your Nimi Home first.')
  }
  const signal = anySignal([runtime.scope.signal, sessionAbort.signal])
  signal.throwIfAborted()
  return { ...runtime.scope, signal }
}

function blockedRuntimeReason(): NimiRequireRuntimeReason {
  if (nimiRevoked.value || isNimiRevocationSnapshot(nimiState.value)) return 'revoked'
  if (nimiState.value?.identity.status === 'signed-out') return 'signed-out'
  return 'disconnected'
}

export function requestNimiRuntime(
  options: NimiShellRequireRuntimeOptions = {}
): NimiRequireRuntimeResult {
  const shell = nimiShell.value
  if (shell && typeof shell.requireRuntime === 'function') {
    return shell.requireRuntime(options)
  }
  const scope = nimiScope.value
  if (scope && !scope.signal.aborted && !sessionAbort.signal.aborted) {
    return Object.freeze({ ok: true as const, scope })
  }
  return Object.freeze({
    ok: false as const,
    reason: blockedRuntimeReason(),
    reasonCode: NIMI_CONNECTION_REQUIRED_REASON_CODE,
    prompted: false,
    ...(options.slotId ? { slotId: options.slotId } : {})
  })
}

export function openNimiModelSettings(role: AIModelRole = 'design'): void {
  const slotId = nimiSlotForRole(role)
  const shell = nimiShell.value
  if (!shell) return
  if (typeof shell.requireRuntime === 'function' && !nimiScope.value) {
    shell.requireRuntime({ action: 'models', slotId })
    return
  }
  shell.openCenter({ section: 'models', slotId })
}

export function resetNimiSessionStateForTests(): void {
  latestRead++
  sessionAbort = new AbortController()
  nimiActive.value = false
  nimiShell.value = null
  nimiState.value = undefined
  nimiViewKey.value = null
  nimiRevoked.value = false
  nimiSessionGeneration.value = 0
  nimiWorkspaceResetEpoch.value = 0
  modelSnapshot.value = undefined
}

interface ShellTracker {
  hadAdmittedSession: boolean
  admittedAccountId: string | null
  manualSignOut: boolean
  lastScope: NimiAppScope | null
  lastViewKey: string | null
  lastIdentityStatus: NimiAppSessionSnapshot['identity']['status'] | undefined
  lastRevoked: boolean
}

function commitShellState(
  tracker: ShellTracker,
  snapshot: NimiAppSessionSnapshot,
  scope: NimiAppScope | null,
  viewKey: string | null
): void {
  nimiViewKey.value = viewKey
  tracker.lastScope = scope
  tracker.lastViewKey = viewKey
  nimiState.value = snapshot
  tracker.lastIdentityStatus = snapshot.identity?.status
}

function isExplicitSignedOut(snapshot: NimiAppSessionSnapshot): boolean {
  return snapshot.runtime.status === 'disconnected' && snapshot.runtime.reason === 'signed-out'
}

function isManualDisconnect(
  snapshot: NimiAppSessionSnapshot,
  detail?: NimiShellEvents['nimi:scope-change']['detail']
): boolean {
  return (
    detail?.reason === 'manual-disconnect' ||
    (snapshot.runtime.status === 'disconnected' && snapshot.runtime.reason === 'manual-disconnect')
  )
}

function isTransientDisconnect(
  snapshot: NimiAppSessionSnapshot,
  detail?: NimiShellEvents['nimi:scope-change']['detail']
): boolean {
  return (
    (detail?.reason === 'transient-disconnect' && detail.retained) ||
    (snapshot.webView != null && snapshot.runtime.status !== 'connected')
  )
}

function applyRevocation(tracker: ShellTracker, snapshot: NimiAppSessionSnapshot): void {
  const shouldRetire =
    !tracker.lastRevoked || tracker.lastScope !== null || tracker.hadAdmittedSession
  nimiRevoked.value = true
  tracker.lastRevoked = true
  tracker.manualSignOut = false
  tracker.hadAdmittedSession = false
  commitShellState(tracker, snapshot, null, null)
  if (shouldRetire) {
    retirePrivateNimiSession('revoked', { clearWorkspace: true })
  }
}

function applyExplicitSignedOut(tracker: ShellTracker, snapshot: NimiAppSessionSnapshot): void {
  const shouldRetire =
    tracker.lastRevoked ||
    tracker.hadAdmittedSession ||
    tracker.lastScope !== null ||
    tracker.lastViewKey !== null ||
    modelSnapshot.value !== undefined
  nimiRevoked.value = false
  tracker.lastRevoked = false
  tracker.manualSignOut = true
  tracker.hadAdmittedSession = false
  commitShellState(tracker, snapshot, null, null)
  if (shouldRetire) {
    retirePrivateNimiSession('signed-out', { clearWorkspace: true })
  }
}

function handleActiveRevocationLatch(
  tracker: ShellTracker,
  snapshot: NimiAppSessionSnapshot
): boolean {
  if (!tracker.lastRevoked) return false
  const identityStatus = snapshot.identity?.status
  const cleanReadmission =
    identityStatus === 'signed-in' &&
    (snapshot.runtime.status === 'connected' || tracker.lastIdentityStatus !== 'signed-in')
  if (!cleanReadmission) {
    nimiRevoked.value = true
    commitShellState(tracker, snapshot, null, null)
    return true
  }
  nimiRevoked.value = false
  tracker.lastRevoked = false
  tracker.manualSignOut = false
  return false
}

function isCrossAccountTransition(
  tracker: ShellTracker,
  snapshot: NimiAppSessionSnapshot,
  nextAccountId: string | null,
  nextViewKey: string | null,
  detail?: NimiShellEvents['nimi:scope-change']['detail']
): boolean {
  if (tracker.admittedAccountId && nextAccountId && tracker.admittedAccountId !== nextAccountId) {
    return true
  }
  return Boolean(
    snapshot.webView != null &&
      tracker.lastViewKey !== null &&
      nextViewKey !== null &&
      tracker.lastViewKey !== nextViewKey &&
      detail?.retained !== true
  )
}

function applyConnectedOrIdle(
  tracker: ShellTracker,
  snapshot: NimiAppSessionSnapshot,
  nextScope: NimiAppScope | null,
  nextViewKey: string | null,
  nextAccountId: string | null
): void {
  const identityStatus = snapshot.identity?.status
  if (identityStatus === 'signed-in') {
    tracker.manualSignOut = false
    if (snapshot.runtime.status === 'connected' || snapshot.webView != null) {
      tracker.hadAdmittedSession = true
    }
    if (nextAccountId) tracker.admittedAccountId = nextAccountId
  }
  if (
    tracker.lastScope !== null &&
    nextScope === null &&
    snapshot.runtime.status !== 'connected'
  ) {
    abortInFlightNimiOperations('disconnected')
  }
  if (
    nextScope === tracker.lastScope &&
    nextViewKey === tracker.lastViewKey &&
    nimiState.value === snapshot
  ) {
    tracker.lastIdentityStatus = identityStatus
    return
  }
  commitShellState(tracker, snapshot, nextScope, nextViewKey)
}

function isUnexpectedSignOut(
  tracker: ShellTracker,
  snapshot: NimiAppSessionSnapshot,
  explicitSignedOut: boolean
): boolean {
  return (
    tracker.hadAdmittedSession &&
    snapshot.identity?.status === 'signed-out' &&
    !explicitSignedOut &&
    !tracker.manualSignOut
  )
}

function handleDisconnectOrSignOut(
  tracker: ShellTracker,
  snapshot: NimiAppSessionSnapshot,
  nextViewKey: string | null,
  detail?: NimiShellEvents['nimi:scope-change']['detail']
): boolean {
  if (isManualDisconnect(snapshot, detail)) {
    if (tracker.lastScope !== null || modelSnapshot.value !== undefined) {
      retirePrivateNimiSession('manual-disconnect', { clearWorkspace: false })
    }
    commitShellState(tracker, snapshot, null, nextViewKey)
    return true
  }
  if (isTransientDisconnect(snapshot, detail)) {
    if (tracker.lastScope !== null) abortInFlightNimiOperations('transient-disconnect')
    commitShellState(tracker, snapshot, null, nextViewKey)
    return true
  }
  if (detail?.reason === 'signed-out') {
    const shouldRetire =
      tracker.hadAdmittedSession ||
      tracker.lastScope !== null ||
      tracker.lastViewKey !== null ||
      modelSnapshot.value !== undefined
    tracker.hadAdmittedSession = false
    commitShellState(tracker, snapshot, null, null)
    if (shouldRetire) retirePrivateNimiSession('signed-out', { clearWorkspace: true })
    return true
  }
  return false
}

function applyTrackedSnapshot(
  tracker: ShellTracker,
  snapshot: NimiAppSessionSnapshot | undefined,
  detail?: NimiShellEvents['nimi:scope-change']['detail']
): void {
  if (!snapshot) return
  const explicitSignedOut = isExplicitSignedOut(snapshot)

  // 1. Revocation-first: pendingRevocation, canonical 6 revocation codes, revoked event, or unexpected sign-out.
  if (
    isNimiRevocationSnapshot(snapshot) ||
    detail?.reason === 'revoked' ||
    isUnexpectedSignOut(tracker, snapshot, explicitSignedOut)
  ) {
    applyRevocation(tracker, snapshot)
    return
  }

  // 2. Explicit signed-out (including nimi:state-change-only after manual-disconnect or revoked).
  if (explicitSignedOut) {
    applyExplicitSignedOut(tracker, snapshot)
    return
  }

  // 3. Retain revocation latch until explicit signed-out or clean re-admission.
  if (handleActiveRevocationLatch(tracker, snapshot)) return

  const identityStatus = snapshot.identity?.status
  const nextScope = scopeFromSnapshot(snapshot, detail)
  const nextViewKey = resolveNimiViewKey(snapshot, detail)
  const nextAccountId =
    identityStatus === 'signed-in' ? (snapshot.identity.user?.accountId ?? null) : null

  // 4. Cross-account or cross-view switch.
  if (isCrossAccountTransition(tracker, snapshot, nextAccountId, nextViewKey, detail)) {
    retirePrivateNimiSession('account-switch', { clearWorkspace: true })
    if (nextAccountId) tracker.admittedAccountId = nextAccountId
    if (identityStatus === 'signed-in') tracker.hadAdmittedSession = true
    commitShellState(tracker, snapshot, nextScope, nextViewKey)
    return
  }

  // 5-7. Manual disconnect, transient disconnect (retained: true), or signed-out scope-change.
  if (handleDisconnectOrSignOut(tracker, snapshot, nextViewKey, detail)) return

  // 8. Connected / normal state update.
  applyConnectedOrIdle(tracker, snapshot, nextScope, nextViewKey, nextAccountId)
}

export function bindNimiShell(shell: NimiShellElement) {
  nimiActive.value = true
  nimiShell.value = shell

  const tracker: ShellTracker = {
    hadAdmittedSession: false,
    admittedAccountId: null,
    manualSignOut: false,
    lastScope: null,
    lastViewKey: null,
    lastIdentityStatus: undefined,
    lastRevoked: false
  }

  const onReady = (event: Event) => {
    const detail = (event as NimiShellEvents['nimi:ready']).detail
    applyTrackedSnapshot(tracker, detail?.snapshot ?? shell.snapshot)
  }
  const onStateChange = (event: Event) => {
    const detail = (event as NimiShellEvents['nimi:state-change']).detail
    applyTrackedSnapshot(tracker, detail?.snapshot ?? shell.snapshot)
  }
  const onScopeChange = (event: Event) => {
    const detail = (event as NimiShellEvents['nimi:scope-change']).detail
    applyTrackedSnapshot(tracker, shell.snapshot, detail)
  }
  const onRevoked = () => {
    if (shell.snapshot) applyRevocation(tracker, shell.snapshot)
  }
  const onSlotChange = (event: Event) => {
    if ((event as CustomEvent<{ slotId: string }>).detail.slotId === NIMI_MAIN_SLOT_ID) {
      void refreshModelSnapshot()
    }
  }
  const onFocus = () => {
    if (nimiRevoked.value || isNimiRevocationSnapshot(nimiState.value)) return
    if (typeof shell.refreshSlots === 'function') void shell.refreshSlots()
    if (!modelSnapshot.value && nimiScope.value) void refreshModelSnapshot()
  }

  shell.addEventListener('nimi:ready', onReady)
  shell.addEventListener('nimi:state-change', onStateChange)
  shell.addEventListener('nimi:scope-change', onScopeChange)
  shell.addEventListener('nimi:revoked', onRevoked)
  shell.addEventListener('nimi:slot-change', onSlotChange)
  if (IS_BROWSER) window.addEventListener('focus', onFocus)
  applyTrackedSnapshot(tracker, shell.snapshot)

  return {
    dispose: () => {
      shell.removeEventListener('nimi:ready', onReady)
      shell.removeEventListener('nimi:state-change', onStateChange)
      shell.removeEventListener('nimi:scope-change', onScopeChange)
      shell.removeEventListener('nimi:revoked', onRevoked)
      shell.removeEventListener('nimi:slot-change', onSlotChange)
      if (IS_BROWSER) window.removeEventListener('focus', onFocus)
      if (nimiShell.value === shell) {
        nimiShell.value = null
        nimiState.value = undefined
        nimiViewKey.value = null
        nimiRevoked.value = false
        modelSnapshot.value = undefined
      }
    }
  }
}

export function attachNimiShell() {
  nimiActive.value = true
  const controller = new AbortController()
  let bound: { dispose: () => void } | null = null
  const existing = getNimiShell()
  if (existing?.ready) {
    bound = bindNimiShell(existing)
  }
  const ready = bound
    ? Promise.resolve(existing)
    : waitForNimiShell({ signal: controller.signal, timeoutMs: 0 })
        .then((shell) => {
          if (controller.signal.aborted) return null
          bound = bindNimiShell(shell)
          return shell
        })
        .catch(() => null)
  return {
    ready,
    dispose: () => {
      controller.abort()
      bound?.dispose()
      bound = null
      nimiActive.value = false
    }
  }
}
