import {
  ensureNimiShellMounted,
  getNimiShell
} from '@nimiplatform/app-shell/runtime'

import { attachNimiShell, bindNimiShell } from '@/app/nimi/session'

if (
  typeof document !== 'undefined' &&
  !document.getElementById('nimi-shell-bootstrap') &&
  typeof __NIMI_APP_SHELL_BOOTSTRAP__ !== 'undefined'
) {
  const script = document.createElement('script')
  script.id = 'nimi-shell-bootstrap'
  script.type = 'application/json'
  script.textContent = JSON.stringify(__NIMI_APP_SHELL_BOOTSTRAP__)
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
