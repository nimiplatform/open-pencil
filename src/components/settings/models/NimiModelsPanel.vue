<script setup lang="ts">
import {
  createNimiCloudAIConfigCapabilityIntent, createNimiExternalAIConfigCapabilityIntent,
  createNimiLocalAIConfigCapabilityIntent, runtimeAIConfigStructToJson,
  type NimiPortableAppAIConfigIntent
} from '@nimiplatform/kit/core/sdk-contract'
import { isEqual } from 'es-toolkit'
import { computed, ref, shallowRef, watch } from 'vue'
import { useLocale } from '@open-pencil/vue/i18n'
import { nimiState } from '@/app/nimi/session'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import AppButton from '@/components/ui/button/AppButton.vue'

const { locale } = useLocale()
const zh = computed(() => locale.value.startsWith('zh'))
const scope = computed(() => nimiState.value?.runtime.status === 'connected' ? nimiState.value.runtime.scope : null)
type Choice = { label: string; current: boolean; intent: NimiPortableAppAIConfigIntent }
type Snapshot = Awaited<ReturnType<NonNullable<typeof scope.value>['client']['aiConfig']['get']>>
const snapshot = shallowRef<Snapshot>()
const choices = shallowRef<Choice[]>([])
const selected = ref('')
const modelOptions = computed(() => choices.value.map((item, index) => ({ value: String(index), label: item.label })))
const message = ref('')
const busy = ref(false)
const refresh = ref(0)
const capabilityContract = 'text.generate'
function toolLabel(behaviors: readonly { kind: string; configuredToolUse?: { supportsSync: boolean; supportsToolResultRoundTrip: boolean } }[] | undefined) {
  const tools = behaviors?.find(item => item.kind === 'tool-use')?.configuredToolUse
  return tools?.supportsSync && tools.supportsToolResultRoundTrip ? (zh.value ? ' · 设计工具' : ' · Design tools') : ''
}

watch([scope, refresh], async ([current], _, onCleanup) => {
  let active = true
  onCleanup(() => { active = false })
  choices.value = []
  selected.value = ''
  snapshot.value = undefined
  message.value = ''
  busy.value = false
  if (!current) return
  const config = current.client.aiConfig
  try {
    const [state, local, cloud, external] = await Promise.all([
      config.get(), config.listOptions({kind:'local-loadouts', capabilityContract}),
      config.listOptions({kind:'cloud-connectors', capabilityContract}),
      config.listOptions({kind:'external-executors', capabilityContract})
    ])
    const old = state.config?.capabilities.find(c => c.capabilityContract === capabilityContract)
    const common = { capabilityContract, requiredFeatures: old?.requiredFeatures ?? [],
      ...(old?.defaults ? { defaults: runtimeAIConfigStructToJson(old.defaults) } : {}) }
    const effective = state.effectiveSelections.find(item => item.capabilityContract === capabilityContract)?.resource
    const next: Choice[] = []
    if (local.kind === 'local-loadouts') {
      next.push({ current: effective?.oneofKind === 'local', label: (zh.value ? '本机默认模型' : 'Local default') +
        (local.options.length ? ' · ' + local.options.map(o => o.label + toolLabel(o.textBehaviors)).join(', ') : ''),
        intent: createNimiLocalAIConfigCapabilityIntent(common) })
    }
    if (cloud.kind === 'cloud-connectors') {
      const lists = await Promise.all(cloud.options.filter(o => o.state === 'ready').map(async connector => {
        const result = await config.listOptions({kind:'cloud-targets', capabilityContract, connectorRef:connector.connectorRef})
        return result.kind === 'cloud-targets' ? result.options.filter(o => o.state === 'ready').map(o => ({
          current: effective?.oneofKind === 'cloud' &&
            effective.cloud.connector.connectorRef === connector.connectorRef &&
            effective.cloud.target.implementation.implementationId === o.implementation.implementationId &&
            isEqual(effective.cloud.target.providerModelTarget, o.providerModelTarget),
          label: connector.label + ' · ' + o.label + toolLabel(o.textBehaviors),
          intent: createNimiCloudAIConfigCapabilityIntent({...common, connectorRef:connector.connectorRef,
            implementation:o.implementation, providerModelTarget:o.providerModelTarget})
        })) : []
      }))
      next.push(...lists.flat())
    }
    if (external.kind === 'external-executors') {
      const lists = await Promise.all(external.options.filter(o => o.state === 'ready').map(async executor => {
        const result = await config.listOptions({kind:'external-targets', capabilityContract, executorRef:executor.executorRef})
        return result.kind === 'external-targets' ? result.options.filter(o => o.state === 'ready').map(o => ({
          current: effective?.oneofKind === 'external' &&
            effective.external.executor.executorRef === executor.executorRef &&
            effective.external.target.targetRef === o.targetRef,
          label: executor.displayName + ' · ' + o.displayName,
          intent: createNimiExternalAIConfigCapabilityIntent({...common, executorRef:executor.executorRef, targetRef:o.targetRef})
        })) : []
      }))
      next.push(...lists.flat())
    }
    if (active && !current.signal.aborted) {
      choices.value = next
      snapshot.value = state
      const index = next.findIndex(o => o.current || isEqual(o.intent.route, old?.route))
      selected.value = index < 0 ? '' : String(index)
    }
  } catch (e) {
    if (active && !current.signal.aborted) message.value = String(e)
  }
}, { immediate: true })

async function save() {
  const current = scope.value
  const state = snapshot.value
  if (!current || !state || selected.value === '' || busy.value) return
  const { intent } = choices.value[Number(selected.value)]
  busy.value = true
  try {
    const result = await current.client.aiConfig.overwrite({
      expectedRevision:state.revision, ...(state.record ? { record:{action:'save', configRef:state.record.configRef} } : {}),
      capabilities:[...(state.config?.capabilities ?? []).filter(c => c.capabilityContract !== capabilityContract), intent]
    })
    current.signal.throwIfAborted()
    if (result.outcome === 'conflict') {
      message.value = zh.value ? '配置已在其他位置修改，请刷新后重选。' : 'The configuration changed. Refresh before choosing again.'
    } else {
      snapshot.value = {...state, revision:result.revision, config:result.config, record:result.record}
      message.value = zh.value ? '模型已保存。' : 'Model saved.'
    }
  } catch (e) {
    if (!current.signal.aborted) message.value = String(e)
  } finally {
    if (!current.signal.aborted) busy.value = false
  }
}
</script>
<template>
  <section class="flex flex-col gap-3 p-4">
    <h3>Nimi AI</h3>
    <p v-if="!scope">{{ zh ? '连接 Nimi Home 后选择设计模型。' : 'Connect to Nimi Home to choose a design model.' }}</p>
    <template v-else>
      <p>{{ zh ? '设计、评审与图片理解模型' : 'Design, review and image understanding model' }}</p>
      <AppSelect v-model="selected" :options="modelOptions" :label="zh ? '选择设计模型' : 'Choose a design model'"
        :placeholder="zh ? '选择模型' : 'Choose a model'" size="md" :ui="{ trigger: 'w-full' }" />
      <div class="flex gap-2">
        <AppButton :disabled="selected === '' || busy" @click="save">{{ zh ? '保存模型' : 'Save model' }}</AppButton>
        <AppButton :disabled="busy" @click="refresh++">{{ zh ? '刷新' : 'Refresh' }}</AppButton>
      </div>
    </template>
    <p v-if="message" role="status">{{ message }}</p>
  </section>
</template>
