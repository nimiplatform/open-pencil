import {
  getNimiShell,
  waitForNimiShell,
  type NimiAppSessionSnapshot,
  type NimiShellElement
} from '@nimiplatform/app-shell'
import { computed, shallowRef, watch } from 'vue'

import type { AIModelRole } from '@/app/ai/models/types'

export const NIMI_MAIN_SLOT_ID = 'main'

export function nimiSlotForRole(role: AIModelRole) {
  return role === 'design' ? NIMI_MAIN_SLOT_ID : role
}

export const nimiActive = shallowRef(false)
export const nimiShell = shallowRef<NimiShellElement | null>(null)
export const nimiState = shallowRef<NimiAppSessionSnapshot>()
export const nimiScope = computed(() => {
  const runtime = nimiState.value?.runtime
  return runtime?.status === 'connected' ? runtime.scope : null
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
async function refreshModelSnapshot() {
  const scope = nimiScope.value
  if (!scope) return
  const read = ++latestRead
  try {
    const snapshot = await scope.client.aiConfig.get({ slotId: NIMI_MAIN_SLOT_ID })
    if (scope === nimiScope.value && read === latestRead) {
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
  () => {
    modelSnapshot.value = undefined
    void refreshModelSnapshot()
  },
  { flush: 'sync' }
)

export function captureNimiScope() {
  const runtime = nimiState.value?.runtime
  if (runtime?.status !== 'connected')
    throw new Error('Connect OpenPencil to your Nimi Home first.')
  runtime.scope.signal.throwIfAborted()
  return runtime.scope
}

export function openNimiModelSettings(role: AIModelRole = 'design'): void {
  nimiShell.value?.openCenter({ section: 'models', slotId: nimiSlotForRole(role) })
}

export function bindNimiShell(shell: NimiShellElement) {
  nimiActive.value = true
  nimiShell.value = shell
  const sync = () => {
    nimiState.value = shell.snapshot
  }
  const onSlotChange = (event: Event) => {
    if ((event as CustomEvent<{ slotId: string }>).detail.slotId === NIMI_MAIN_SLOT_ID)
      void refreshModelSnapshot()
  }
  const onFocus = () => {
    void shell.refreshSlots()
    if (!modelSnapshot.value) void refreshModelSnapshot()
  }
  shell.addEventListener('nimi:ready', sync)
  shell.addEventListener('nimi:state-change', sync)
  shell.addEventListener('nimi:scope-change', sync)
  shell.addEventListener('nimi:slot-change', onSlotChange)
  if (typeof window !== 'undefined') window.addEventListener('focus', onFocus)
  sync()
  return {
    dispose: () => {
      shell.removeEventListener('nimi:ready', sync)
      shell.removeEventListener('nimi:state-change', sync)
      shell.removeEventListener('nimi:scope-change', sync)
      shell.removeEventListener('nimi:slot-change', onSlotChange)
      if (typeof window !== 'undefined') window.removeEventListener('focus', onFocus)
      if (nimiShell.value === shell) {
        nimiShell.value = null
        nimiState.value = undefined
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
