<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { downloadNameRequest } from '@/app/document/io/save/targets'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppFormDialog from '@/components/ui/dialog/AppFormDialog.vue'
import AppInput from '@/components/ui/input/AppInput.vue'

const files = useMessages('files')
const common = useMessages('common')
const name = ref('')
watch(downloadNameRequest, (request) => {
  if (request) name.value = request.name
})
onUnmounted(() => downloadNameRequest.value?.finish(null))
</script>

<template>
  <AppFormDialog
    :open="!!downloadNameRequest"
    :heading="files.saveAsPrompt"
    @update:open="
      (open) => {
        if (!open) downloadNameRequest?.finish(null)
      }
    "
    @submit="name.trim() && downloadNameRequest?.finish(name.trim())"
  >
    <AppInput v-model="name" :aria-label="files.saveAsPrompt" autofocus />
    <template #footer>
      <AppButton @click="downloadNameRequest?.finish(null)">{{ common.cancel }}</AppButton>
      <AppButton type="submit" color="primary" variant="solid" :disabled="!name.trim()">{{
        common.save
      }}</AppButton>
    </template>
  </AppFormDialog>
</template>
