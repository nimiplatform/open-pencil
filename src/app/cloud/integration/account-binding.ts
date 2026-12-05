import type { NimiAppAccountBinding } from '@nimiplatform/kit/core/app-session'
import { computed, watch } from 'vue'

import { homeCloudServer } from '../servers/store'

/** Local design works without a Cloud account. A change of Cloud user ends its Nimi admission. */
const contextKey = computed(() => {
  const server = homeCloudServer.value
  return server?.account ? JSON.stringify([server.id, server.account.id]) : 'local-editor'
})

export const cloudAccountBinding: NimiAppAccountBinding = {
  current: () => ({ contextKey: contextKey.value }),
  subscribe: (listener) => watch(contextKey, listener, { flush: 'sync' })
}
