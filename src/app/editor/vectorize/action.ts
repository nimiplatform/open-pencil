import { createNimiLocalAppVercelLanguageModel } from '@nimiplatform/sdk-adapter-vercel-ai'
import { generateText } from 'ai'

import { preprocessForVectorize, svgToVectorPaths } from '@open-pencil/core/vector'
import type { Fill, SceneNode } from '@open-pencil/scene-graph'

import type { EditorStore } from '@/app/editor/active-store'
import { notificationMessages } from '@/app/i18n/notifications'
import { NIMI_MAIN_SLOT_ID, captureNimiAI } from '@/app/nimi/session'
import { toast } from '@/app/shell/ui'

const activeStores = new WeakSet<EditorStore>()
const ERROR_MAX_LENGTH = 240

function imageFill(node: SceneNode): Fill | null {
  if (node.type !== 'RECTANGLE' || node.childIds.length > 0 || node.fills.length !== 1) return null
  const fill = node.fills[0]
  return fill.type === 'IMAGE' && fill.imageHash ? fill : null
}

export function canVectorizeImageNode(store: EditorStore): boolean {
  if (store.state.selectedIds.size !== 1 || activeStores.has(store)) return false
  const nodeId = store.state.selectedIds.values().next().value
  if (!nodeId) return false
  const node = store.graph.getNode(nodeId)
  return Boolean(node && imageFill(node))
}

function vectorizeErrorMessage(error: unknown): string {
  let message = 'Vectorization failed'
  if (error instanceof TypeError) message = error.message || 'Network request failed'
  else if (error instanceof Error) message = error.message
  return message.length <= ERROR_MAX_LENGTH ? message : `${message.slice(0, ERROR_MAX_LENGTH)}…`
}

export async function vectorizeImageNode(store: EditorStore, nodeId: string): Promise<void> {
  if (activeStores.has(store)) return
  const graph = store.graph
  const node = graph.getNode(nodeId)
  const fill = node ? imageFill(node) : null
  if (!node || fill?.type !== 'IMAGE' || !fill.imageHash) return

  activeStores.add(store)
  try {
    const { ai, signal } = captureNimiAI()
    const imageBytes = graph.images.get(fill.imageHash)
    if (!imageBytes) {
      toast.error(notificationMessages.get().vectorizeImageMissing)
      return
    }

    toast.info(notificationMessages.get().vectorizingImage)
    const preprocessed = preprocessForVectorize(imageBytes, () => store.renderer?.ck ?? null)
    if (!preprocessed) throw new Error('Could not prepare this image for vectorization')

    const response = await generateText({
      model: createNimiLocalAppVercelLanguageModel({
        ai,
        slotId: NIMI_MAIN_SLOT_ID,
        executionMode: 'sync'
      }),
      abortSignal: signal,
      maxRetries: 0,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Trace this image as an editable SVG. Preserve its proportions and prominent boundaries, colors and holes. Return only an SVG document with filled paths and a matching viewBox. Do not embed the input raster.'
            },
            { type: 'file', data: preprocessed.pngBytes, mediaType: 'image/png' }
          ]
        }
      ]
    })
    signal.throwIfAborted()
    const svg = response.text.trim().replace(/^```(?:svg|xml)?\s*|\s*```$/g, '')
    if (!svg.startsWith('<svg') || svg.length > 4 * 1024 * 1024)
      throw new Error('The model did not return an editable SVG.')
    if (store.graph !== graph) throw new Error('The document changed before vectorization finished')
    const currentNode = graph.getNode(node.id)
    const currentFill = currentNode ? imageFill(currentNode) : null
    if (!currentNode || currentFill?.type !== 'IMAGE' || currentFill.imageHash !== fill.imageHash) {
      throw new Error('The image changed before vectorization finished')
    }
    const vectorized = svgToVectorPaths(svg, {
      width: currentNode.width,
      height: currentNode.height
    })
    if (!vectorized?.paths.length) throw new Error('The vectorizer returned no editable paths')

    const frameId = store.replaceNodeWithVectorFrame(currentNode.id, vectorized)
    if (!frameId) throw new Error('Could not replace this image with vector layers')
    toast.info(notificationMessages.get().imageConvertedToVectors)
  } catch (error) {
    toast.error(
      notificationMessages
        .get()
        .vectorizeFailed({ provider: 'Nimi', error: vectorizeErrorMessage(error) })
    )
  } finally {
    activeStores.delete(store)
  }
}
