import type { LanguageModelMiddleware } from 'ai'
import { partition } from 'es-toolkit'

import { appendAll } from '@open-pencil/std/arrays'

type Prompt = Parameters<
  NonNullable<LanguageModelMiddleware['transformParams']>
>[0]['params']['prompt']
type PromptMessage = Prompt[number]
type ToolContent = Extract<PromptMessage, { role: 'tool' }>['content'][number]
type UserContent = Extract<PromptMessage, { role: 'user' }>['content'][number]
type ContentOutputPart = Extract<
  Extract<ToolContent, { type: 'tool-result' }>['output'],
  { type: 'content' }
>['value'][number]
type ImagePart = Extract<ContentOutputPart, { type: 'file' }>

function isImagePart(part: ContentOutputPart): part is ImagePart {
  return part.type === 'file' && part.mediaType.startsWith('image/')
}

/** Project tool screenshots according to the selected model's image-input support. */
export function toolImageMiddleware(takesImages: boolean): LanguageModelMiddleware {
  return {
    transformParams: async ({ params }) => {
      const prompt: Prompt = []
      for (const message of params.prompt) {
        if (message.role !== 'tool') {
          prompt.push(message)
          continue
        }
        const images: UserContent[] = []
        const content = message.content.map((part): ToolContent => {
          if (part.type !== 'tool-result' || part.output.type !== 'content') return part
          const [moved, rest] = partition(part.output.value, isImagePart)
          if (moved.length === 0) return part
          const text = rest.flatMap((item) => (item.type === 'text' ? [item.text] : []))
          if (takesImages) {
            // Chat Completions accepts images in user messages following the tool results.
            appendAll(images, [
              { type: 'text', text: `Images from the ${part.toolName} call ${part.toolCallId}:` },
              ...moved.map(({ data, mediaType, filename }) => ({
                type: 'file' as const,
                data,
                mediaType,
                filename
              }))
            ])
            text.push('The images follow in the next user message.')
          } else {
            text.push(
              'This model cannot view the returned images. Use layer properties for verification.'
            )
          }
          return { ...part, output: { type: 'text', value: text.join('\n') } }
        })
        prompt.push({ ...message, content })
        if (images.length > 0) prompt.push({ role: 'user', content: images })
      }
      return { ...params, prompt }
    }
  }
}
