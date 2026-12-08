import {
  getNimiShell,
  waitForNimiShell,
  type NimiAppSessionSnapshot,
  type NimiShellElement
} from '@nimiplatform/app-shell'
import { computed, shallowRef, watch } from 'vue'

export const NIMI_MAIN_SLOT_ID = 'main'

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
export const modelIssue = shallowRef('')
export const textSelection = computed(() =>
  modelSnapshot.value?.effectiveSelections.find(
    (selection) => selection.capabilityContract === 'text.generate'
  )
)
export const nimiAIReady = computed(
  () => !!nimiScope.value && textSelection.value?.state === 'ready'
)

let latestRead = 0
export async function refreshModelSnapshot() {
  const scope = nimiScope.value
  if (!scope) return
  const read = ++latestRead
  try {
    const snapshot = await scope.client.aiConfig.get({ slotId: NIMI_MAIN_SLOT_ID })
    if (scope === nimiScope.value && read === latestRead) {
      modelSnapshot.value = snapshot
      modelIssue.value = ''
    }
  } catch (error) {
    if (scope === nimiScope.value && read === latestRead) {
      modelSnapshot.value = undefined
      modelIssue.value = error instanceof Error ? error.message : String(error)
    }
  }
}
watch(
  nimiScope,
  () => {
    modelSnapshot.value = undefined
    modelIssue.value = ''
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

export function captureNimiAI() {
  const { client, signal } = captureNimiScope()
  return { ai: client.ai, signal }
}

export function openNimiModelDrawer(slotId: string = NIMI_MAIN_SLOT_ID): boolean {
  const shell = nimiShell.value ?? getNimiShell()
  if (!shell) return false
  shell.openModelDrawer(slotId)
  return true
}

export function bindNimiShell(shell: NimiShellElement) {
  nimiActive.value = true
  nimiShell.value = shell
  const sync = () => {
    nimiState.value = shell.snapshot
  }
  const onSlotChange = () => {
    sync()
    void refreshModelSnapshot()
  }
  const onFocus = () => {
    void shell.refreshSlots()
    void refreshModelSnapshot()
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
