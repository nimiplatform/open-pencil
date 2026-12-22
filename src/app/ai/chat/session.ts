import { Chat } from '@ai-sdk/vue'
import type { FinishReason, UIMessage } from 'ai'
import { ref, type ComputedRef } from 'vue'

import { isAbortError } from '@open-pencil/std/errors'

import { classifyAIChatError, type AIChatFailure } from '@/app/ai/chat/failure'
import { notifyReplyEnded } from '@/app/ai/chat/notifications'
import { hasSteeringMessage } from '@/app/ai/chat/queue'
import { createAIModelRuntime } from '@/app/ai/models'
import { settleMessage } from '@/app/ai/reply/settle'
import { currentRun } from '@/app/ai/tools'
import { createToolLoopTransport } from '@/app/ai/transports/tool-loop'
import { diagnosticErrorDetails } from '@/app/diagnostics'
import { recordChatCompleted, recordChatFailed, recordChatStopped } from '@/app/diagnostics/events'
import type { AIDiagnosticContext } from '@/app/diagnostics/events/ai'
import type { getActiveEditorStore } from '@/app/editor/active-store'

import { createTraceStore } from './history/idb'
import { updateMessage } from './metadata'
import { createRunRecorder } from './trace/recorder'

type EditorStore = ReturnType<typeof getActiveEditorStore>
type ChatSessionOptions = {
  isConfigured: ComputedRef<boolean>
  getActiveEditorStore: () => EditorStore
}

/**
 * A reply that ended unfinished is settled once its last edit landed, so it no longer reads as
 * running and the model learns which of its calls changed the document.
 */
async function settleEndedReply(
  chat: Chat<UIMessage>,
  store: EditorStore,
  messageId: string,
  stopped: boolean
): Promise<void> {
  const run = currentRun(store)
  await run.settled()
  updateMessage(chat, messageId, (message) =>
    settleMessage(message, { stopped, changed: (toolCallId) => run.changedCalls.has(toolCallId) })
  )
}

export function createChatSessionManager({
  isConfigured,
  getActiveEditorStore
}: ChatSessionOptions) {
  const failure = ref<AIChatFailure | null>(null)
  let currentChatStore: EditorStore | null = null
  const currentChatMessages = new WeakMap<EditorStore, UIMessage[]>()
  let chat: Chat<UIMessage> | null = null
  let activeProviderError: unknown = null
  const runRecorder = createRunRecorder(createTraceStore())

  function captureProviderError(error: unknown): void {
    activeProviderError ??= error
  }

  function handleChatFinish(
    context: AIDiagnosticContext,
    {
      finishReason,
      isAbort,
      isDisconnect,
      isError
    }: {
      finishReason?: FinishReason
      isAbort: boolean
      isDisconnect: boolean
      isError: boolean
    }
  ): void {
    if (isAbort) recordChatStopped(context)
    else if (!isDisconnect && !isError) {
      recordChatCompleted({ finishReason: finishReason ?? null }, context)
    }
  }

  function clearFailure(): void {
    activeProviderError = null
    failure.value = null
  }

  async function ensureChat(
    initialMessages?: UIMessage[],
    sessionId = crypto.randomUUID()
  ): Promise<Chat<UIMessage> | null> {
    if (!isConfigured.value) return null

    const store = getActiveEditorStore()
    if (currentChatStore && chat) {
      currentChatMessages.set(currentChatStore, chat.messages)
    }

    if (!chat || currentChatStore !== store) {
      const messages = initialMessages ?? currentChatMessages.get(store)
      const diagnosticContext: AIDiagnosticContext = { sessionId, runId: crypto.randomUUID() }
      const created: Chat<UIMessage> = new Chat<UIMessage>({
        transport: {
          async sendMessages(options) {
            diagnosticContext.runId = crypto.randomUUID()
            const { model, signal } = await createAIModelRuntime('design')
            const transport = createToolLoopTransport({
              store,
              model,
              signal,
              effectiveModelID: model.modelId,
              onError: captureProviderError,
              diagnosticContext,
              recorder: runRecorder,
              yieldWhen: hasSteeringMessage
            })
            return transport.sendMessages(options)
          },
          reconnectToStream: async () => null
        },
        messages,
        onError: (error) => {
          const reportedError = activeProviderError ?? error
          activeProviderError = null
          if (isAbortError(reportedError)) return
          failure.value = classifyAIChatError(reportedError, { signInOnly: false })
          const { errorName, errorCode, message, stack } = diagnosticErrorDetails(reportedError)
          recordChatFailed({ errorName, errorCode, message, stack }, diagnosticContext)
        },
        onFinish: (event) => {
          handleChatFinish(diagnosticContext, event)
          if (event.isAbort || event.isDisconnect || event.isError) {
            void settleEndedReply(created, store, event.message.id, event.isAbort)
          }
          // A reply stopped by the person, or cut off with its connection, ends unannounced.
          if (!event.isAbort && !event.isDisconnect)
            void notifyReplyEnded(store, 'Nimi', event.isError ? null : event.message)
        }
      })
      chat = created
      currentChatStore = store
    }
    return chat
  }

  async function resetChat() {
    if (currentChatStore) currentChatMessages.delete(currentChatStore)
    await chat?.stop()
    activeProviderError = null
    failure.value = null
    chat = null
    currentChatStore = null
  }

  return { ensureChat, resetChat, failure, clearFailure }
}
