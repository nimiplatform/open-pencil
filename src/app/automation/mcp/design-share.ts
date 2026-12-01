import { invokeShell } from '@nimiplatform/kit/shell/renderer/bridge'
import { ref, shallowRef } from 'vue'

import { connectAutomation } from '@/app/automation/bridge/server'
import { getActiveEditorStore } from '@/app/editor/active-store'

interface Session {
  endpoint: string
  clientToken: string
  appToken: string
}

export const designShare = shallowRef<Pick<Session, 'endpoint' | 'clientToken'> | null>(null)
export const changingDesignShare = ref(false)
export const designShareError = ref('')
let disconnect: (() => void) | undefined

export async function toggleDesignShare(selectionOnly: boolean) {
  if (changingDesignShare.value) return
  changingDesignShare.value = true
  designShareError.value = ''
  try {
    if (designShare.value) {
      disconnect?.()
      disconnect = undefined
      await invokeShell('openpencil.design.stop')
      designShare.value = null
    } else {
      const share = await invokeShell<Session | null>('openpencil.design.share', { selectionOnly })
      if (!share) return
      const endpoint = new URL(share.endpoint)
      endpoint.protocol = 'ws:'
      endpoint.pathname = '/'
      disconnect = connectAutomation(
        getActiveEditorStore, share.appToken, endpoint.href,
        selectionOnly ? 'selection' : 'document'
      ).disconnect
      designShare.value = { endpoint: share.endpoint, clientToken: share.clientToken }
    }
  } catch (error) {
    designShareError.value = error instanceof Error ? error.message : String(error)
  } finally {
    changingDesignShare.value = false
  }
}
