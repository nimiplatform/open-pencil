import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { installNimiElectronRuntimeBridge } from '@nimiplatform/kit/shell/electron/preload-cjs';

installNimiElectronRuntimeBridge({ contextBridge, ipcRenderer });

// The packaged editor has a fixed address for durable browser storage and its protected bridge.
contextBridge.exposeInMainWorld('openPencilDesktop', {
  platform: process.platform,
  onAssociatedDocument(notify: () => void) {
    const listener = () => notify();
    ipcRenderer.on('open-pencil:associated', listener);
    return () => ipcRenderer.removeListener('open-pencil:associated', listener);
  },
  readDocumentAsset(file: File, relative: string): Promise<Uint8Array | null> {
    // Only a file backed by the OS and selected by the user yields a path.
    const selected = webUtils.getPathForFile(file);
    if (!selected) return Promise.resolve(null);
    return ipcRenderer.invoke('open-pencil:read-document-asset', selected, relative);
  },
})
