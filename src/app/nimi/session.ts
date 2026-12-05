import type { NimiAppSession } from '@nimiplatform/kit/core/app-session'
import { computed, shallowRef, watch } from 'vue'

export const nimiSession = shallowRef<NimiAppSession>()
export const nimiState = shallowRef<ReturnType<NimiAppSession['getSnapshot']>>()
export const nimiScope = computed(() => {
  const runtime = nimiState.value?.runtime
  return runtime?.status === 'connected' ? runtime.scope : null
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
    const snapshot = await scope.client.aiConfig.get()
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

export function bindNimiSession(session: NimiAppSession) {
  nimiSession.value = session
  const update = () => {
    nimiState.value = session.getSnapshot()
  }
  const unsubscribe = session.subscribe(update)
  update()
  const started = session.start()
  return {
    started,
    dispose: () => {
      unsubscribe()
      session.dispose()
      nimiState.value = undefined
      nimiSession.value = undefined
    }
  }
}
