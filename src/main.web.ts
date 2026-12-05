import { createWebNimiAppSession, type NimiRemoteAppConfig } from '@nimiplatform/kit/auth/app/web'

import { bindNimiSession } from '@/app/nimi/session'

declare const __NIMI_APP_WEB_CONFIG__: NimiRemoteAppConfig
const accountBinding = __OPENPENCIL_CLOUD__
  ? (await import('@/app/cloud/integration/account-binding')).cloudAccountBinding
  : undefined
const session = createWebNimiAppSession({ ...__NIMI_APP_WEB_CONFIG__, accountBinding })
const { started, dispose } = bindNimiSession(session)
if (import.meta.hot) import.meta.hot.dispose(dispose)
await started
await import('./main')
