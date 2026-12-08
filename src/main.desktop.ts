import {
  ensureNimiShellMounted,
  getNimiShell,
  type NimiShellBootstrap
} from '@nimiplatform/app-shell/runtime'

import { NIMI_MAIN_SLOT_ID, attachNimiShell, bindNimiShell } from '@/app/nimi/session'

const DESKTOP_SHELL_BOOTSTRAP: NimiShellBootstrap = {
  appId: 'io.github.nimiplatform.open-pencil',
  displayName: 'OpenPencil',
  surfaceTone: 'dark',
  accessMode: 'auth-required',
  carrier: 'native',
  aiSlots: [
    {
      slotId: NIMI_MAIN_SLOT_ID,
      capabilityContract: 'text.generate',
      label: 'Design Model',
      description:
        'Primary text and tool-calling model for design chat, layout edits, and vectorization.',
      required: true
    }
  ]
}

if (typeof document !== 'undefined' && !document.getElementById('nimi-shell-bootstrap')) {
  const script = document.createElement('script')
  script.id = 'nimi-shell-bootstrap'
  script.type = 'application/json'
  script.textContent = JSON.stringify(DESKTOP_SHELL_BOOTSTRAP)
  ;(document.head ?? document.documentElement).appendChild(script)
}

const mountedShell = typeof document !== 'undefined' ? ensureNimiShellMounted(document) : null
const binding = mountedShell ? bindNimiShell(mountedShell) : attachNimiShell()

const onPageHide = () => {
  getNimiShell()?.session?.dispose()
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', onPageHide, { once: true })
}
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', onPageHide)
    binding.dispose()
  })
}
void import('./main')
