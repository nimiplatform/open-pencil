<script setup lang="ts">
import { computed } from 'vue'
import { useLocale } from '@open-pencil/vue/i18n'
import { nimiSession, nimiState } from '@/app/nimi/session'
import { openSettingsDialog } from '@/app/settings/dialog'

const { locale } = useLocale()
const zh = computed(() => locale.value.startsWith('zh'))
const status = computed(() => {
  switch (nimiState.value?.runtime.status) {
    case 'connected': return zh.value ? '已连接' : 'Connected'
    case 'connecting': return zh.value ? '正在连接' : 'Connecting'
    case 'recovering': return zh.value ? '正在重新连接' : 'Reconnecting'
    default: return zh.value ? '未连接' : 'Disconnected'
  }
})
async function connect() {
  const s = nimiSession.value
  if (!s) return
  if (s.account.kind === 'home-managed') return s.recheck()
  if (nimiState.value?.identity.status === 'signed-in') return s.connectRuntime()
  return s.account.signIn()
}
</script>
<template>
  <div v-if="nimiState && nimiSession" class="flex shrink-0 items-center gap-3 border-b border-border px-3 py-1 text-xs">
    <span role="status">Nimi · {{ status }}</span>
    <span v-if="nimiState.issue" role="alert">{{ nimiState.issue.message }}</span>
    <button v-if="nimiState.runtime.status === 'connected'" @click="openSettingsDialog('ai')">{{ zh ? '模型设置' : 'Model settings' }}</button>
    <button v-else :disabled="nimiState.busy !== 'none' || nimiState.runtime.status === 'connecting'" @click="connect">{{ zh ? '连接 Home' : 'Connect to Home' }}</button>
    <button v-if="nimiSession.account.kind === 'app-session' && nimiState.identity.status === 'signed-in'" @click="nimiSession.account.signOut()">{{ zh ? '退出账号' : 'Sign out' }}</button>
    <button v-if="nimiSession.account.kind === 'home-managed' && nimiState.identity.status !== 'signed-in'" @click="nimiSession.account.openAccountOwner()">Nimi Home</button>
  </div>
</template>
