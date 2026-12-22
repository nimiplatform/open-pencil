import { useEventListener } from '@vueuse/core'
import { watch } from 'vue'

import { IS_BROWSER } from '@open-pencil/core/constants'

import { createConversationHistory } from '@/app/ai/chat/history/controller'
import { conversationTitle } from '@/app/ai/chat/history/title'
import { propertiesTab } from '@/app/ai/chat/panel'
import { clearQueuedMessages } from '@/app/ai/chat/queue'
import { createChatSessionManager } from '@/app/ai/chat/session'
import { refreshWebSearchProvider } from '@/app/ai/search'
import { getActiveEditorStore } from '@/app/editor/active-store'
import { nimiAIReady as isConfigured, onNimiSessionReset } from '@/app/nimi/session'
import { exaKeyStatus, refreshMediaCredentials } from '@/app/settings/credentials/media'
import { onBeforeReload } from '@/app/shell/reload'

void refreshMediaCredentials()
watch(
  exaKeyStatus,
  () => {
    void refreshWebSearchProvider(null)
  },
  { immediate: true }
)

const chatSession = createChatSessionManager({ isConfigured, getActiveEditorStore })

const history = createConversationHistory({
  profileId: () => null,
  getEditor: getActiveEditorStore,
  ensureChat: chatSession.ensureChat,
  resetChat: chatSession.resetChat,
  backend: () => 'direct',
  resumingAgent: () => null,
  title: conversationTitle
})

onNimiSessionReset((reason) => {
  chatSession.clearFailure()
  if (reason === 'signed-out' || reason === 'revoked' || reason === 'account-switch') {
    clearQueuedMessages()
    void history.clearInMemory()
    return
  }
  void chatSession.resetChat()
})

// Stop the reply and save the conversation before the page goes. An announced reload waits for
// it; `pagehide` cannot, so other reloads save what they can.
onBeforeReload(({ asks }) =>
  // When leaving asks first, the conversation is saved before the question and the chat keeps
  // running for a user who stays; leaving stops the reply from `pagehide`.
  asks ? history.flush() : history.dispose()
)
if (IS_BROWSER) {
  useEventListener(window, 'pagehide', (event) => {
    // A page kept for back navigation comes back with its chat.
    if (!event.persisted) void history.dispose()
  })
}

export function useAIChat() {
  return {
    activeTab: propertiesTab,
    isConfigured,
    history,
    ensureChat: history.ensureChat,
    resetChat: history.newChat,
    chatFailure: chatSession.failure,
    clearChatFailure: chatSession.clearFailure
  }
}
