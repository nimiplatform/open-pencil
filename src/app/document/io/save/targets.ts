import { save } from '@tauri-apps/plugin-dialog'
import { shallowRef } from 'vue'

import { DOCUMENT_EXTENSIONS } from '@open-pencil/core/io'
import type { DocumentKind } from '@open-pencil/scene-graph'

import { pickBrowserSaveFile } from '@/app/document/io/capability'
import { documentFileName } from '@/app/document/io/names'

/** What the save dialog calls a document's file type. */
const FILE_TYPE_NAMES: Readonly<Record<DocumentKind, string>> = {
  design: 'Figma file',
  board: 'FigJam board',
  slides: 'Figma Slides deck'
}

export async function chooseTauriFigSavePath(kind: DocumentKind) {
  return save({
    defaultPath: documentFileName('Untitled', kind),
    filters: [{ name: FILE_TYPE_NAMES[kind], extensions: [DOCUMENT_EXTENSIONS[kind]] }]
  })
}

export async function chooseBrowserFigSaveHandle(kind: DocumentKind) {
  return pickBrowserSaveFile({
    suggestedName: documentFileName('Untitled', kind),
    types: [
      {
        description: FILE_TYPE_NAMES[kind],
        accept: { 'application/octet-stream': [`.${DOCUMENT_EXTENSIONS[kind]}`] }
      }
    ]
  })
}

export const downloadNameRequest = shallowRef<{
  name: string
  finish: (value: string | null) => void
} | null>(null)

export function chooseDownloadName(name: string): Promise<string | null> {
  if (downloadNameRequest.value) return Promise.resolve(null)
  return new Promise((resolve) => {
    downloadNameRequest.value = {
      name,
      finish(value) {
        downloadNameRequest.value = null
        resolve(value)
      }
    }
  })
}
