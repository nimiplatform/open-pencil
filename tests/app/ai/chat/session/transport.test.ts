import { expect, test } from 'bun:test'

import { ref, computed } from 'vue'

import { createChatSessionManager } from '@/app/ai/chat/session'
import { createEditorStore } from '@/app/editor/session/create'

test('reconnecting restores the same editor conversation', async () => {
  const store = createEditorStore()
  const connected = ref(true)
  const session = createChatSessionManager({
    isConfigured: computed(() => connected.value),
    getActiveEditorStore: () => store
  })
  const chat = await session.ensureChat()
  connected.value = false
  expect(await session.ensureChat()).toBeNull()
  connected.value = true
  expect(await session.ensureChat()).toBe(chat)
  store.dispose()
})
