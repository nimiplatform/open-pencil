import { createAIModelRuntime, type AIModelRuntime } from '@/app/ai/models/runtime'

/** A missing title model leaves the local title in place. */
export async function fastTasksRuntime(
  createRuntime: (role: 'fast') => Promise<AIModelRuntime | null> = createAIModelRuntime
): Promise<AIModelRuntime | null> {
  return createRuntime('fast').catch(() => null)
}
