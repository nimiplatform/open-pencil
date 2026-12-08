import { attachNimiShell } from '@/app/nimi/session'

const binding = attachNimiShell()
const stopCloudAccountWatch = __OPENPENCIL_CLOUD__
  ? (await import('@/app/cloud/integration/account-binding')).watchCloudAccountForNimi()
  : undefined

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    stopCloudAccountWatch?.()
    binding.dispose()
  })
}
await import('./main')
