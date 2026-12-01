import type { NimiAppSession } from '@nimiplatform/kit/core/app-session'
import { computed, shallowRef } from 'vue'

export const nimiSession = shallowRef<NimiAppSession>()
export const nimiState = shallowRef<ReturnType<NimiAppSession['getSnapshot']>>()
export const nimiAIReady = computed(() => nimiState.value?.runtime.status === 'connected')

export function captureNimiScope() {
  const runtime = nimiState.value?.runtime
  if (runtime?.status !== 'connected') throw new Error('Connect OpenPencil to your Nimi Home first.')
  runtime.scope.signal.throwIfAborted()
  return runtime.scope
}

export function captureNimiAI() {
  const { client, signal } = captureNimiScope()
  return { ai: client.ai, signal }
}

export function bindNimiSession(session: NimiAppSession) {
  nimiSession.value = session
  const update = () => { nimiState.value = session.getSnapshot() }
  const unsubscribe = session.subscribe(update)
  update()
  void session.start()
  return () => {
    unsubscribe()
    session.dispose()
    nimiState.value = undefined
    nimiSession.value = undefined
  }
}
