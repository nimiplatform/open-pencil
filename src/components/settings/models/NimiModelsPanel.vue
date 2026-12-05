<script setup lang="ts">
import {
  createNimiCloudAIConfigCapabilityIntent,
  createNimiExternalAIConfigCapabilityIntent,
  createNimiLocalAIConfigCapabilityIntent,
  runtimeAIConfigStructToJson,
  type NimiPortableAppAIConfigIntent
} from '@nimiplatform/kit/core/sdk-contract'
import {
  runModelConfigCurrentMachineLocalAction,
  resolveModelConfigCurrentMachineLocalActionCopy
} from '@nimiplatform/kit/features/model-config/headless'
import { useEventListener } from '@vueuse/core'
import { isEqual } from 'es-toolkit'
import { computed, ref, shallowRef, watch } from 'vue'

import { useLocale } from '@open-pencil/vue/i18n'

import {
  nimiScope as scope,
  modelSnapshot as snapshot,
  modelIssue,
  refreshModelSnapshot,
  textSelection
} from '@/app/nimi/session'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

const { locale } = useLocale()
const zh = computed(() => locale.value.startsWith('zh'))
type Choice = { label: string; current: boolean; intent: NimiPortableAppAIConfigIntent }
const actionCopy = computed(() => resolveModelConfigCurrentMachineLocalActionCopy(locale.value))
const readiness = computed(() =>
  textSelection.value?.state === 'ready'
    ? zh.value
      ? '可用'
      : 'Ready'
    : snapshot.value?.config?.capabilities.some((c) => c.capabilityContract === 'text.generate')
      ? zh.value
        ? '已配置，尚未就绪'
        : 'Configured, not ready'
      : zh.value
        ? '尚未配置'
        : 'Not configured'
)
useEventListener(window, 'focus', refreshModelSnapshot)
const choices = shallowRef<Choice[]>([])
const conflictDraft = shallowRef<NimiPortableAppAIConfigIntent>()
const selected = ref('')
const modelOptions = computed(() =>
  choices.value.map((item, index) => ({ value: String(index), label: item.label }))
)
const message = ref('')
const busy = ref(false)
const capabilityContract = 'text.generate'
function toolLabel(
  behaviors:
    | readonly {
        kind: string
        configuredToolUse?: { supportsSync: boolean; supportsToolResultRoundTrip: boolean }
      }[]
    | undefined
) {
  const tools = behaviors?.find((item) => item.kind === 'tool-use')?.configuredToolUse
  return tools?.supportsSync && tools.supportsToolResultRoundTrip
    ? zh.value
      ? ' · 设计工具'
      : ' · Design tools'
    : ''
}

watch(
  [scope, snapshot],
  async ([current, state], _, onCleanup) => {
    let active = true
    onCleanup(() => {
      active = false
    })
    choices.value = []
    selected.value = ''
    if (!current || !state) return
    const config = current.client.aiConfig
    try {
      const [local, cloud, external] = await Promise.all([
        config.listOptions({ kind: 'local-loadouts', capabilityContract }),
        config.listOptions({ kind: 'cloud-connectors', capabilityContract }),
        config.listOptions({ kind: 'external-executors', capabilityContract })
      ])
      const old = state.config?.capabilities.find(
        (c) => c.capabilityContract === capabilityContract
      )
      const common = {
        capabilityContract,
        requiredFeatures: old?.requiredFeatures ?? [],
        ...(old?.defaults ? { defaults: runtimeAIConfigStructToJson(old.defaults) } : {})
      }
      const effective = state.effectiveSelections.find(
        (item) => item.capabilityContract === capabilityContract
      )?.resource
      const next: Choice[] = []
      if (local.kind === 'local-loadouts') {
        next.push({
          current: effective?.oneofKind === 'local',
          label:
            (zh.value ? '本机默认模型' : 'Local default') +
            (local.options.length
              ? ' · ' + local.options.map((o) => o.label + toolLabel(o.textBehaviors)).join(', ')
              : ''),
          intent: createNimiLocalAIConfigCapabilityIntent(common)
        })
      }
      if (cloud.kind === 'cloud-connectors') {
        const lists = await Promise.all(
          cloud.options
            .filter((o) => o.state === 'ready')
            .map(async (connector) => {
              const result = await config.listOptions({
                kind: 'cloud-targets',
                capabilityContract,
                connectorRef: connector.connectorRef
              })
              return result.kind === 'cloud-targets'
                ? result.options
                    .filter((o) => o.state === 'ready')
                    .map((o) => ({
                      current:
                        effective?.oneofKind === 'cloud' &&
                        effective.cloud.connector.connectorRef === connector.connectorRef &&
                        effective.cloud.target.implementation.implementationId ===
                          o.implementation.implementationId &&
                        isEqual(effective.cloud.target.providerModelTarget, o.providerModelTarget),
                      label: connector.label + ' · ' + o.label + toolLabel(o.textBehaviors),
                      intent: createNimiCloudAIConfigCapabilityIntent({
                        ...common,
                        connectorRef: connector.connectorRef,
                        implementation: o.implementation,
                        providerModelTarget: o.providerModelTarget
                      })
                    }))
                : []
            })
        )
        next.push(...lists.flat())
      }
      if (external.kind === 'external-executors') {
        const lists = await Promise.all(
          external.options
            .filter((o) => o.state === 'ready')
            .map(async (executor) => {
              const result = await config.listOptions({
                kind: 'external-targets',
                capabilityContract,
                executorRef: executor.executorRef
              })
              return result.kind === 'external-targets'
                ? result.options
                    .filter((o) => o.state === 'ready')
                    .map((o) => ({
                      current:
                        effective?.oneofKind === 'external' &&
                        effective.external.executor.executorRef === executor.executorRef &&
                        effective.external.target.targetRef === o.targetRef,
                      label: executor.displayName + ' · ' + o.displayName,
                      intent: createNimiExternalAIConfigCapabilityIntent({
                        ...common,
                        executorRef: executor.executorRef,
                        targetRef: o.targetRef
                      })
                    }))
                : []
            })
        )
        next.push(...lists.flat())
      }
      if (active && !current.signal.aborted) {
        choices.value = next
        const index = conflictDraft.value
          ? next.findIndex((o) => isEqual(o.intent.route, conflictDraft.value?.route))
          : next.findIndex((o) => o.current || isEqual(o.intent.route, old?.route))
        selected.value = index < 0 ? '' : String(index)
      }
    } catch (e) {
      if (active && !current.signal.aborted) message.value = String(e)
    }
  },
  { immediate: true }
)

async function save() {
  const current = scope.value
  const state = snapshot.value
  if (!current || !state || selected.value === '' || busy.value) return
  const { intent } = choices.value[Number(selected.value)]
  conflictDraft.value = undefined
  busy.value = true
  try {
    const result = await current.client.aiConfig.overwrite({
      expectedRevision: state.revision,
      ...(state.record ? { record: { action: 'save', configRef: state.record.configRef } } : {}),
      capabilities: [
        ...(state.config?.capabilities ?? []).filter(
          (c) => c.capabilityContract !== capabilityContract
        ),
        intent
      ]
    })
    current.signal.throwIfAborted()
    if (result.outcome === 'conflict') {
      conflictDraft.value = intent
      message.value = actionCopy.value.conflictLabel
      await refreshModelSnapshot()
    } else {
      await refreshModelSnapshot()
      message.value = zh.value ? '模型已保存。' : 'Model saved.'
    }
  } catch (e) {
    if (!current.signal.aborted) message.value = String(e)
  } finally {
    if (!current.signal.aborted) busy.value = false
  }
}
async function useCurrentMachine() {
  const current = scope.value
  const state = snapshot.value
  if (!current || !state || busy.value) return
  busy.value = true
  try {
    const manager = current.client.aiConfig
    const result = await runModelConfigCurrentMachineLocalAction({
      capabilityContracts: [capabilityContract],
      capabilities: state.config?.capabilities ?? [],
      revision: state.revision,
      listOptions: (query) => manager.listOptions(query),
      onOverwrite: (input) =>
        manager.overwrite(
          state.record
            ? { ...input, record: { action: 'save', configRef: state.record.configRef } }
            : input
        ),
      isCurrent: () => current === scope.value && state === snapshot.value
    })
    if (current !== scope.value) return
    message.value = {
      'no-change': actionCopy.value.appliedLabel,
      'no-selection': actionCopy.value.noSelectionLabel,
      committed: actionCopy.value.committedLabel,
      conflict: actionCopy.value.conflictLabel
    }[result.outcome]
    conflictDraft.value =
      result.outcome === 'conflict'
        ? result.draftCapabilities.find((c) => c.capabilityContract === capabilityContract)
        : undefined
    await refreshModelSnapshot()
  } catch (error) {
    if (current === scope.value) message.value = String(error)
  } finally {
    if (current === scope.value) busy.value = false
  }
}
watch(scope, () => {
  conflictDraft.value = undefined
  busy.value = false
  message.value = ''
})
</script>
<template>
  <section class="flex flex-col gap-3 p-4">
    <h3 class="font-semibold">{{ zh ? '设计模型' : 'Design model' }}</h3>
    <p v-if="!scope">
      {{
        zh ? '连接 Nimi Home 后选择设计模型。' : 'Connect to Nimi Home to choose a design model.'
      }}
    </p>
    <template v-else>
      <p role="status">
        {{ modelIssue || (snapshot ? readiness : actionCopy.loadingLabel)
        }}<template v-if="textSelection?.reasons.length">
          · {{ textSelection.reasons.join(', ') }}</template
        >
      </p>
      <AppButton :disabled="!snapshot || busy" @click="useCurrentMachine">{{
        zh ? '应用本机当前模型' : 'Use current on-device model'
      }}</AppButton>
      <AppSelect
        v-model="selected"
        :options="modelOptions"
        :label="zh ? '选择设计模型' : 'Choose a design model'"
        :placeholder="zh ? '选择模型' : 'Choose a model'"
        size="md"
        :ui="{ trigger: 'w-full' }"
      />
      <div class="flex gap-2">
        <AppButton :disabled="selected === '' || busy" @click="save">{{
          zh ? '保存模型' : 'Save model'
        }}</AppButton>
        <AppButton :disabled="busy" @click="refreshModelSnapshot">{{
          zh ? '刷新' : 'Refresh'
        }}</AppButton>
      </div>
    </template>
    <p v-if="message" role="status">{{ message }}</p>
  </section>
</template>
