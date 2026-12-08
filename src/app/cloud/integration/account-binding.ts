import { getNimiShell } from '@nimiplatform/app-shell'
import { computed, watch } from 'vue'

import { homeCloudServer } from '../servers/store'

/** Local design works without a Cloud account. A change of Cloud user ends its Nimi admission. */
const contextKey = computed(() => {
  const server = homeCloudServer.value
  return server?.account ? JSON.stringify([server.id, server.account.id]) : 'local-editor'
})

export function watchCloudAccountForNimi(): () => void {
  return watch(
    contextKey,
    () => {
      const shell = getNimiShell()
      if (
        shell?.session?.account.kind === 'app-session' &&
        shell.snapshot.identity.status === 'signed-in'
      ) {
        void shell.session.account.signOut()
      }
    },
    { flush: 'sync' }
  )
}
