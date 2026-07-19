import { app, BrowserWindow, ipcMain } from 'electron';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerIpc } from './ipc.js';
import { makeAppContext } from './app-context.js';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1000,
    height: 720,
    webPreferences: {
      preload: join(__dirname, '../preload/index.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
      // The preload is emitted as ESM (index.mjs) and uses `import` syntax,
      // which Electron's sandboxed preload loader cannot parse ("Cannot use
      // import statement outside a module"). electron-vite's documented
      // requirement is to run ESM preloads unsandboxed. contextIsolation:true
      // and nodeIntegration:false remain the operative renderer-isolation
      // controls and are unaffected by this.
      sandbox: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL']);
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(async () => {
  let neteaseApi: any;
  try {
    const mod = await import('NeteaseCloudMusicApi');
    // The CJS module's `module.exports` lands on `.default` when imported via
    // dynamic import(); unwrap so e.g. neteaseApi.login_qr_key is a function.
    neteaseApi = (mod as any).default ?? mod;
  } catch {
    neteaseApi = undefined;
  }
  if (neteaseApi) {
    const ctx = makeAppContext({ userDataDir: app.getPath('userData'), neteaseApi });
    registerIpc(ipcMain, ctx);
  }
  createWindow();
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
