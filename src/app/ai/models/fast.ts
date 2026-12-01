import { createAIModelRuntime, type AIModelRuntime } from '@/app/ai/models/runtime'

/** Conversation titles use the connected App’s text model. */
export async function fastTasksRuntime(
  createRuntime: typeof createAIModelRuntime = createAIModelRuntime
): Promise<AIModelRuntime | null> {
  return createRuntime('fast').catch(() => null)
}
