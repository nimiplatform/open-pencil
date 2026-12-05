import { createDesktopNimiAppSession } from '@nimiplatform/kit/auth/app/desktop'
import { installNimiShellRuntimeBridge } from '@nimiplatform/kit/shell/renderer/bridge'
import { bindNimiSession } from '@/app/nimi/session'

installNimiShellRuntimeBridge()
const { dispose } = bindNimiSession(createDesktopNimiAppSession())
if (import.meta.hot) import.meta.hot.dispose(dispose)
void import('./main')
