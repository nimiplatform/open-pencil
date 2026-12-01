import { invokeShell } from '@nimiplatform/kit/shell/renderer/bridge'
import { watch } from 'vue'

import { getTabForStore, openFileInNewTab } from '@/app/tabs'

interface OpenedDesign { id: string; name: string; bytes: Uint8Array<ArrayBuffer>; writable: boolean }

export async function bindAssociatedDesigns(reportError: (e: unknown) => void): Promise<() => void> {
  const desktop = window.openPencilDesktop!
  let draining: Promise<void> | undefined
  async function drain() {
    for (;;) {
      const design = await invokeShell<OpenedDesign | null>('openpencil.associated.take')
      if (!design) break
      const { id } = design
      try {
        const file = new File([design.bytes], design.name, { type: 'application/octet-stream' })
        const store = await openFileInNewTab(file, {
          readAsset: relative => invokeShell('openpencil.associated.resource', { id, relative }),
        })
        if (design.writable) store.setKeptDocumentSource({
          keep: async output => invokeShell('openpencil.associated.save', { id, bytes: new Uint8Array(await output.arrayBuffer()) }),
        })
        const stop = watch(() => Boolean(getTabForStore(store)), open => {
          if (!open) { stop(); void invokeShell('openpencil.associated.release', { id }).catch(reportError) }
        })
      } catch (error) {
        reportError(error)
        await invokeShell('openpencil.associated.release', { id })
      }
    }
  }
  const schedule = () => draining ??= drain().finally(() => { draining = undefined })
  const unsubscribe = desktop.onAssociatedDocument(() => { void schedule().catch(reportError) })
  try { await schedule() } catch (error) { unsubscribe(); throw error }
  return unsubscribe
}
