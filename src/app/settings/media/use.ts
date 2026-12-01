import { tryOnScopeDispose } from '@vueuse/core'
import { computed, ref, watch } from 'vue'

import type { StockPhotoKeyCheck } from '@open-pencil/core/tools'

import { settingsErrorMessage } from '@/app/settings/credentials/errors'
import {
  checkMediaKey,
  exaKeyStatus,
  pexelsKeyStatus,
  setExaKey,
  setPexelsKey,
  unsplashKeyStatus,
  setUnsplashKey
} from '@/app/settings/credentials/media'

export type MediaSettingsService = 'pexels' | 'unsplash' | 'exa'

const stockServices = {
  pexels: { status: pexelsKeyStatus, set: setPexelsKey },
  unsplash: { status: unsplashKeyStatus, set: setUnsplashKey },
  exa: { status: exaKeyStatus, set: setExaKey }
}

export function useMediaSettingsEditor(service: MediaSettingsService, services = stockServices) {
  const key = ref('')
  const removeKey = ref(false)
  const busy = ref(false)
  const saveError = ref('')
  const keyCheck = ref<StockPhotoKeyCheck | 'missing' | 'checking' | null>(null)
  let disposed = false
  tryOnScopeDispose(() => {
    disposed = true
    key.value = ''
  })
  // A result says nothing about a key typed since.
  watch(key, () => {
    if (keyCheck.value !== 'checking') keyCheck.value = null
  })

  const keyStatus = computed(() => {
    if (removeKey.value) return 'missing'
    return services[service].status.value
  })
  const error = computed(() => saveError.value)
  const dirty = computed(
    () => key.value.length > 0 || removeKey.value
  )

  function clearCredential() {
    if (busy.value) return
    key.value = ''
    removeKey.value = true
    keyCheck.value = null
  }

  /** Tries the key typed, or the saved one, against the service; keyed services only. */
  async function checkKey() {
    if (keyCheck.value === 'checking') return
    keyCheck.value = 'checking'
    const result = await checkMediaKey(service, key.value, !removeKey.value)
    if (!isDisposed()) keyCheck.value = result
  }

  function isDisposed() {
    return disposed
  }

  async function save(): Promise<boolean> {
    if (busy.value || isDisposed()) return false
    busy.value = true
    saveError.value = ''
    try {
      if (key.value.trim() || removeKey.value) {
        await services[service].set(key.value.trim())
      }
      return !isDisposed()
    } catch (cause) {
      if (!isDisposed()) saveError.value = settingsErrorMessage(cause)
      return false
    } finally {
      busy.value = false
    }
  }

  return {
    key,
    keyStatus,
    keyCheck,
    error,
    dirty,
    busy,
    clearCredential,
    checkKey,
    save
  }
}
