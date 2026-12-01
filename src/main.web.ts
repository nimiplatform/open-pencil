import { createWebNimiAppSession, type NimiRemoteAppConfig } from '@nimiplatform/kit/auth/app/web'
import { bindNimiSession } from '@/app/nimi/session'

declare const __NIMI_APP_WEB_CONFIG__: NimiRemoteAppConfig
const dispose = bindNimiSession(createWebNimiAppSession(__NIMI_APP_WEB_CONFIG__))
if (import.meta.hot) import.meta.hot.dispose(dispose)
void import('./main')
