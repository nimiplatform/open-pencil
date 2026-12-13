import type { generateText } from 'ai'

import type { AIModelRuntime } from '@/app/ai/models'

/** What asking the Vision model reaches, which tests replace. */
export type VisionModelDependencies = {
  createRuntime: (role: 'vision') => Promise<AIModelRuntime | null>
  /** Calls an API model. */
  inspect: typeof generateText
}
