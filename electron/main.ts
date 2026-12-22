import path from 'node:path';
import { existsSync } from 'node:fs';
import { readDocumentAsset } from './document-assets.js';
import { resolveEditorResource } from './editor-resources.js';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, net, protocol, session, shell, webContents } from 'electron';
import { configureNimiElectronAppHostProfile } from '@nimiplatform/kit/shell/electron/host-profile';

declare const __NIMI_ELECTRON_PRODUCTION__: boolean;

// Bind user data, session data and temp to the Host profile Nimi Desktop
// prepared under the selected data root, before any session or window and
// before the rest of Kit loads: a module that failed to load first would
// leave Electron on its default paths in the OS user's profile.
try {
  configureNimiElectronAppHostProfile(app);
} catch (error) {
  process.stderr.write(`[nimi-app-host-profile] ${error instanceof Error ? error.message : String(error)}\n`);
  app.exit(78);
  throw error;
}

const {
  isAllowedElectronRendererUrl,
  NIMI_ELECTRON_APP_ASSET_PROTOCOL_REGISTRATION,
  registerNimiElectronAppBridge,
} = await import('@nimiplatform/kit/shell/electron/main');

const { createDesignMcpHost } = await import('./design-mcp.js');
const designMcp = createDesignMcpHost();
const { providePcDocuments } = await import('./pc-documents.js');
let pcDocuments: ReturnType<typeof providePcDocuments> | undefined;
let editorWindow: BrowserWindow | undefined;
const { associatedDocuments } = await import('./associated-documents.js');
const openedDesigns = associatedDocuments(() => editorWindow);
const { symbolHandlers } = await import('./symbols.js');
const APP_ID = 'io.github.nimiplatform.open-pencil';
const NATIVE_BUNDLE_IDENTIFIER = "ai.nimi.apps.io.github.nimiplatform.open-pencil";
const IS_PRODUCTION_BUNDLE = typeof __NIMI_ELECTRON_PRODUCTION__ !== 'undefined'
  && __NIMI_ELECTRON_PRODUCTION__;
const currentDir = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(currentDir, '..');
const appIconPath = path.join(currentDir, process.platform === 'win32' ? 'app-icon.ico' : process.platform === 'darwin' ? 'app-icon-macos.png' : 'app-icon.png');
if (IS_PRODUCTION_BUNDLE && !existsSync(appIconPath)) throw new Error('Packaged App icon is missing.');
const windowIcon = existsSync(appIconPath) ? appIconPath : undefined;
const preloadPath = path.join(currentDir, 'preload.cjs');
const productionRendererUrl = 'nimi-app://open-pencil/';
const developmentRendererUrl = readDevelopmentRendererUrl();
const rendererUrl = developmentRendererUrl || productionRendererUrl;
const allowedRendererUrls = [rendererUrl];
let resettingRenderer = false;
let quitting = false;

app.setName("OpenPencil");
if (process.platform === 'win32') {
  app.setAppUserModelId(IS_PRODUCTION_BUNDLE ? NATIVE_BUNDLE_IDENTIFIER : `ai.nimi.dev.apps.${APP_ID}`);
}
protocol.registerSchemesAsPrivileged([
  { scheme: 'nimi-app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
  NIMI_ELECTRON_APP_ASSET_PROTOCOL_REGISTRATION,
]);

void app.whenReady().then(async () => {
  if (process.platform === 'darwin' && !IS_PRODUCTION_BUNDLE && windowIcon) app.dock?.setIcon(windowIcon);
  protocol.handle('nimi-app', async request => {
    const resource = resolveEditorResource(request.url, path.join(appRoot, 'dist'));
    if (!resource || request.method !== 'GET') return new Response(null, { status: 404 });
    return net.fetch(pathToFileURL(resource).href);
  });
  ipcMain.handle('open-pencil:read-document-asset', (event, file: string, relative: unknown) => {
    if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame ||
      !isAllowedElectronRendererUrl(event.senderFrame.url, allowedRendererUrls)) {
      throw new Error('Only the editor may read an opened document’s assets.');
    }
    return readDocumentAsset(file, relative);
  });
  registerNimiElectronAppBridge({
    appId: APP_ID,
    allowedRendererUrls,
    assetMediaPlatform: { protocol, webRequest: session.defaultSession.webRequest, webContents },
    ipcMain,
    appCommandHandlers: { ...designMcp.handlers, ...openedDesigns.handlers, ...symbolHandlers(currentDir, app.isPackaged) },
    onSessionReady: services => {
      pcDocuments?.stop();
      pcDocuments = providePcDocuments(services.integration, async extensions => {
        const window = editorWindow;
        if (!window || window.isDestroyed()) throw new Error('DOCUMENT_EDITOR_UNAVAILABLE');
        const result = await dialog.showOpenDialog(window, {
          title: 'Choose a design to send to the connected OpenPencil client',
          properties: ['openFile'],
          filters: [{ name: 'Design files', extensions }],
        });
        return result.canceled ? undefined : result.filePaths[0];
      });
    },
    onSessionInvalidated: () => {
      pcDocuments?.stop();
      pcDocuments = undefined;
      resetAccountScopedRenderer();
    },
  });
  await createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !resettingRenderer && BrowserWindow.getAllWindows().length === 0) app.quit();
});
app.on('before-quit', () => { quitting = true; pcDocuments?.stop(); void designMcp.stop(); });

// A revoked/account-changed scope must not leave renderer timers or queued
// promises alive to use the rebound Host. This does not run on normal renewal.
function resetAccountScopedRenderer(): void {
  void designMcp.stop();
  openedDesigns.reset();
  const windows = BrowserWindow.getAllWindows();
  if (quitting || windows.length === 0) return;
  resettingRenderer = true;
  editorWindow = undefined;
  try {
    for (const window of windows) window.destroy();
    void createMainWindow().catch((error: unknown) => {
      process.stderr.write(`[nimi-app-session-reset] ${error instanceof Error ? error.message : String(error)}\n`);
    });
  } finally { resettingRenderer = false; }
}

async function createMainWindow(): Promise<void> {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 360,
    minHeight: 560,
    title: "OpenPencil",
    icon: windowIcon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      // Keep collaborative editing and local design clients responsive behind other windows.
      backgroundThrottling: false,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  editorWindow = window;
  // Slides use a separate, unprivileged presenter and BroadcastChannel.
  const presenter = new URL('/pages/presenter.html', rendererUrl);
  window.webContents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) void designMcp.stop();
  });
  window.on('closed', () => { openedDesigns.reset(); void designMcp.stop(); });
  window.webContents.setWindowOpenHandler(({ url }) => {
    const target = new URL(url);
    target.hash = '';
    if (target.href === presenter.href) {
      return {
        action: 'allow',
        outlivesOpener: false,
        overrideBrowserWindowOptions: {
          webPreferences: { preload: '', nodeIntegration: false, sandbox: true, contextIsolation: true },
        },
      };
    }
    if (['https:', 'http:', 'mailto:'].includes(target.protocol)) {
      void dialog.showMessageBox(window, {
        type: 'question',
        message: 'Open this link in your default application?',
        detail: url,
        buttons: ['Cancel', 'Open'],
        defaultId: 0,
        cancelId: 0,
      }).then(({ response }) => { if (response === 1) return shell.openExternal(url); });
    }
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedElectronRendererUrl(url, allowedRendererUrls)) event.preventDefault();
  });
  try {
    await window.loadURL(rendererUrl);
  } catch (error) {
    if (!window.isDestroyed()) throw error;
  }
}

function readDevelopmentRendererUrl(): string {
  const flag = '--nimi-dev-renderer-url';
  const prefix = '--nimi-dev-renderer-url=';
  const hasDevelopmentRendererArgument = process.argv.some((value) => value === flag || value.startsWith(prefix));
  if (IS_PRODUCTION_BUNDLE && hasDevelopmentRendererArgument) {
    throw new Error('The production Electron bundle rejects --nimi-dev-renderer-url.');
  }
  if (process.argv.includes(flag)) throw new Error('Nimi development renderer URL is missing.');
  const values = process.argv.filter((value) => value.startsWith(prefix));
  if (values.length === 0) return '';
  if (values.length !== 1) throw new Error('Nimi development renderer URL must be singular.');
  const selected = values[0];
  if (!selected) throw new Error('Nimi development renderer URL is missing.');
  const raw = selected.slice(prefix.length);
  const parsed = new URL(raw);
  if (
    parsed.protocol !== 'http:'
    || !['127.0.0.1', 'localhost', '[::1]', '::1'].includes(parsed.hostname.toLowerCase())
    || !parsed.port
    || parsed.username
    || parsed.password
    || (parsed.pathname !== '/' && parsed.pathname !== '')
    || parsed.search
    || parsed.hash
  ) {
    throw new Error('Nimi development renderer URL must be exact loopback.');
  }
  return parsed.origin;
}
