<script setup lang="ts">
import { computed, ref } from 'vue'

import { useLocale, useMessages } from '@open-pencil/vue/i18n'

import { changingDesignShare, designShare, designShareError, toggleDesignShare } from '@/app/automation/mcp/design-share'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppCopyButton from '@/components/ui/button/AppCopyButton.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

const automation = useMessages('automation')
const { locale: language } = useLocale()
const zh = computed(() => language.value.startsWith('zh'))
const selectionOnly = ref(false)
</script>

<template>
  <SettingsSection>
    <template #title>{{ automation.localServer }}</template>
    <template #description>{{ zh ? '让这台电脑上的 MCP 客户端检查所选图层，或编辑已打开的设计。' : 'Let an MCP client on this computer inspect selected layers or edit your open designs.' }}</template>
    <SettingsRow :label="automation.selectionScope" :description="automation.selectionScopeDescription">
      <AppSwitch v-model="selectionOnly" :disabled="Boolean(designShare) || changingDesignShare" :label="automation.selectionScope" />
    </SettingsRow>
    <AppButton :loading="changingDesignShare" @click="toggleDesignShare(selectionOnly)">
      {{ designShare ? (zh ? '停止共享' : 'Stop sharing') : (zh ? '开始共享' : 'Start sharing') }}
    </AppButton>
    <template v-if="designShare">
      <SettingsRow :label="zh ? '服务器地址' : 'Server URL'"><code>{{ designShare.endpoint }}</code></SettingsRow>
      <SettingsRow :label="zh ? '访问令牌' : 'Access token'" :description="zh ? '在客户端中作为 Bearer token 使用。停止共享后失效。' : 'Use this as the bearer token in your client. Stopping sharing revokes access.'">
        <AppCopyButton :value="designShare.clientToken" :label="zh ? '复制令牌' : 'Copy token'" :copied-label="zh ? '已复制' : 'Copied'" />
      </SettingsRow>
    </template>
    <p v-if="designShareError" role="alert">{{ designShareError }}</p>
  </SettingsSection>
</template>
