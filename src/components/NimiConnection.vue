<script setup lang="ts">
import { computed } from 'vue'

import { useLocale } from '@open-pencil/vue/i18n'

import { nimiSession, nimiState } from '@/app/nimi/session'
import { openSettingsDialog } from '@/app/settings/dialog'
import AppButton from '@/components/ui/button/AppButton.vue'

import iconUrl from '../../assets/storefront/icon.png'
import enGuide from '../../NIMI_APP.en.md?url&no-inline'
import zhGuide from '../../NIMI_APP.zh.md?url&no-inline'

defineProps<{ inWorkspace: boolean }>()
const { locale } = useLocale()
const zh = computed(() => locale.value.startsWith('zh'))
const signedIn = computed(() => nimiState.value?.identity.status === 'signed-in')
const status = computed(() => nimiState.value?.runtime.status)
const connected = computed(() => status.value === 'connected')
const connecting = computed(() => status.value === 'connecting' || status.value === 'recovering')
const label = computed(() =>
  connected.value
    ? zh.value
      ? '主电脑已连接'
      : 'Primary PC connected'
    : connecting.value
      ? zh.value
        ? '正在重新连接'
        : 'Reconnecting'
      : zh.value
        ? '主电脑未连接'
        : 'Primary PC disconnected'
)
const busy = computed(() => nimiState.value?.busy !== 'none' || connecting.value)
async function connect() {
  const session = nimiSession.value
  if (!session) return
  if (session.account.kind === 'home-managed') return session.recheck()
  if (nimiState.value?.pendingRevocation) return session.account.signOut()
  if (signedIn.value) return session.connectRuntime()
  return session.account.signIn()
}
async function signOut() {
  const session = nimiSession.value
  if (session?.account.kind !== 'app-session') return
  await session.account.signOut()
}
</script>
<template>
  <header
    v-if="inWorkspace"
    class="relative z-30 flex shrink-0 items-center justify-between gap-2 border-b border-border bg-panel px-3 py-1.5 text-xs"
  >
    <button
      class="inline-flex items-center gap-2 rounded px-1 py-0.5"
      @click="openSettingsDialog('ai')"
      :disabled="!connected"
    >
      <img :src="iconUrl" alt="" class="size-5 rounded" />
      {{ zh ? '模型设置' : 'Model settings' }}
    </button>
    <details class="relative">
      <summary
        class="cursor-pointer list-none rounded border border-border px-2 py-1"
        role="button"
      >
        <span aria-live="polite">Nimi · {{ label }}</span>
      </summary>
      <div
        class="absolute right-0 mt-1 grid w-64 gap-2 rounded-lg border border-border bg-panel p-3 text-foreground shadow-lg"
      >
        <span v-if="nimiState?.identity.status === 'signed-in'">{{
          nimiState.identity.user?.displayName
        }}</span>
        <p v-if="!connected">
          {{
            zh
              ? '可以继续编辑设计草稿。连接恢复后即可发送 AI 请求或从电脑打开文件。'
              : 'You can keep editing your design. Reconnect to use AI or open a file from your PC.'
          }}
        </p>
        <AppButton
          v-if="nimiSession?.account.kind === 'app-session'"
          :disabled="nimiState?.busy !== 'none'"
          @click="signOut"
          >{{ zh ? '退出此应用' : 'Sign out of this app' }}</AppButton
        >
      </div>
    </details>
    <AppButton v-if="!connected && !connecting" size="xs" @click="connect">{{
      zh ? '重新连接' : 'Reconnect'
    }}</AppButton>
  </header>
  <main v-else class="grid min-h-0 flex-1 place-items-center overflow-auto bg-muted/20 p-5">
    <section
      class="w-full max-w-[420px] rounded-2xl border border-border bg-panel p-7 text-foreground shadow-sm"
    >
      <img :src="iconUrl" alt="" class="mb-5 size-14 rounded-xl" />
      <h1 class="text-2xl font-semibold">OpenPencil</h1>
      <p class="mt-2 text-sm leading-relaxed text-muted">
        {{
          zh
            ? '绘制界面，用 AI 编辑图层，并从主电脑打开设计文件。'
            : 'Design interfaces, edit layers with AI, and open a design from your primary PC.'
        }}
      </p>
      <p v-if="nimiState?.issue" role="status" class="mt-3 text-sm">
        {{
          zh && nimiState.issue.reasonCode === 'RUNTIME_CLIENT_LOGIN_CANCELLED'
            ? '已取消连接。'
            : nimiState.issue.message
        }}
      </p>
      <AppButton
        class="mt-5 w-full"
        color="primary"
        variant="solid"
        :disabled="busy"
        @click="connect"
      >
        {{
          nimiState?.pendingRevocation
            ? zh
              ? '重试退出此应用'
              : 'Finish signing out'
            : signedIn
              ? zh
                ? '连接主电脑'
                : 'Connect to primary PC'
              : zh
                ? '使用 Nimi 连接'
                : 'Connect with Nimi'
        }}
      </AppButton>
      <a
        class="mt-3 inline-block text-xs underline underline-offset-2"
        :href="zh ? zhGuide : enGuide"
        target="_blank"
        rel="noopener"
        >{{ zh ? 'OpenPencil 使用指南' : 'OpenPencil user guide' }}</a
      >
      <AppButton
        v-if="signedIn && nimiSession?.account.kind === 'app-session'"
        class="mt-2 w-full"
        @click="signOut"
        >{{ zh ? '退出此应用' : 'Sign out of this app' }}</AppButton
      >
      <AppButton
        v-if="nimiSession?.account.kind === 'home-managed' && !signedIn"
        @click="nimiSession.account.openAccountOwner()"
        >Nimi Home</AppButton
      >
    </section>
  </main>
</template>
