# NetEase Playlist Organizer - Desktop App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an Electron desktop app that logs into NetEase via QR, loads the user's liked songs, auto-splits a selection into genre buckets (reusing the existing engine), lets the user tidy them, and saves each bucket as a new named NetEase playlist.

**Architecture:** npm-workspaces monorepo. `packages/engine` holds the existing tested engine (moved as-is). `apps/desktop` is an Electron app: a Node main process that runs the engine + a new QR-login module + session storage, and a React renderer that talks to main over a typed IPC bridge. Renderer has no network/Node access.

**Tech Stack:** TypeScript (ESM), Node 20+, Electron, electron-vite, React 18, Vite, vitest, electron-builder. Reuses the existing engine unchanged.

## Global Constraints

- Language/runtime: TypeScript, Node 20+, ESM throughout.
- The renderer runs with `contextIsolation: true`, `nodeIntegration: false`; all privileged work (network, session, engine) is in the main process, reached only via the typed preload bridge.
- The cookie and Last.fm key live in Electron's `app.getPath('userData')` dir - never in the repo, never bundled, never logged.
- Reuse the existing engine via `@playlist-generator/engine`; do not duplicate engine/adapter code.
- All 46 existing engine/CLI tests must stay green after the monorepo restructure.
- No live network in automated tests; NetEase/Last.fm/MusicBrainz calls are mocked/injected.
- NetEase QR check codes: 800 = expired, 801 = waiting for scan, 802 = scanned (awaiting confirm), 803 = confirmed (returns cookie).
- Saving is non-destructive: only new playlists are created; liked songs are never modified.
- Canonical genre buckets come from the engine's taxonomy (12 buckets incl. Unclassified); the app never hard-codes its own genre list.

---

### Task 1: Convert to npm-workspaces monorepo

**Files:**
- Create: `package.json` (root workspaces), `packages/engine/package.json`, `packages/engine/tsconfig.json`, `packages/engine/src/index.ts`, `packages/cli/package.json`, `packages/cli/tsconfig.json`
- Move: `src/core/*`, `src/genre/*`, `src/taxonomy.ts`, `src/adapters/*`, `tests/{core,genre,adapters}/*`, `tests/taxonomy.test.ts` -> under `packages/engine/`; `src/cli.ts`, `src/config.ts`, `tests/config.test.ts`, `src/types/netease-cloud-music-api.d.ts` -> under `packages/cli/`
- Modify: import specifiers only where a moved file crosses package boundaries (CLI imports engine).

**Interfaces:**
- Consumes: the entire existing codebase.
- Produces:
  - Root `package.json` with `"workspaces": ["packages/*", "apps/*"]`.
  - `@playlist-generator/engine` package exporting a barrel `src/index.ts`.
  - `@playlist-generator/cli` depending on the engine.
  - All existing tests pass from their new locations.

- [ ] **Step 1: Create the root workspace package.json**

`package.json` (root):
```json
{
  "name": "playlist-generator-monorepo",
  "private": true,
  "type": "module",
  "workspaces": ["packages/*", "apps/*"],
  "scripts": {
    "test": "npm run test --workspaces --if-present",
    "typecheck": "npm run typecheck --workspaces --if-present"
  },
  "devDependencies": {
    "typescript": "^5.5.0",
    "vitest": "^2.0.0",
    "tsx": "^4.16.0",
    "@types/node": "^20.14.0"
  }
}
```

- [ ] **Step 2: Move engine sources and tests**

Run (from repo root, Git Bash):
```bash
mkdir -p packages/engine/src packages/engine/tests
git mv src/core packages/engine/src/core
git mv src/genre packages/engine/src/genre
git mv src/taxonomy.ts packages/engine/src/taxonomy.ts
git mv src/adapters packages/engine/src/adapters
git mv tests/core packages/engine/tests/core
git mv tests/genre packages/engine/tests/genre
git mv tests/adapters packages/engine/tests/adapters
git mv tests/taxonomy.test.ts packages/engine/tests/taxonomy.test.ts
```

The existing `src/index.ts` (the `greeting` smoke module) and `tests/smoke.test.ts` are obsolete once the real barrel exists; remove them:
```bash
git rm src/index.ts tests/smoke.test.ts
```

- [ ] **Step 3: Create the engine package files**

`packages/engine/package.json`:
```json
{
  "name": "@playlist-generator/engine",
  "version": "0.1.0",
  "type": "module",
  "main": "dist/index.js",
  "types": "dist/index.d.ts",
  "exports": { ".": { "types": "./dist/index.d.ts", "default": "./dist/index.js" } },
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc --noEmit",
    "build": "tsc -p tsconfig.build.json"
  }
}
```

`packages/engine/tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "outDir": "dist",
    "rootDir": ".",
    "strict": true,
    "declaration": true,
    "esModuleInterop": true,
    "skipLibCheck": true
  },
  "include": ["src", "tests"]
}
```

`packages/engine/tsconfig.build.json`:
```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": { "rootDir": "src", "noEmit": false },
  "include": ["src"]
}
```

`packages/engine/src/index.ts` (public barrel):
```ts
export * from './core/domain.js';
export * from './core/diff.js';
export * from './core/orchestrator.js';
export * from './taxonomy.js';
export * from './genre/cache.js';
export * from './genre/musicbrainz.js';
export * from './genre/lastfm.js';
export * from './genre/engine.js';
export * from './adapters/file.js';
export * from './adapters/netease.js';
export * from './adapters/qqmusic.js';
```

- [ ] **Step 4: Move the CLI and create its package**

```bash
mkdir -p packages/cli/src packages/cli/tests
git mv src/cli.ts packages/cli/src/cli.ts
git mv src/config.ts packages/cli/src/config.ts
git mv src/types packages/cli/src/types
git mv tests/config.test.ts packages/cli/tests/config.test.ts
```

Then delete the now-empty top-level `src/`, `tests/`, and old root config files that are superseded (`tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts`, old `package.json` were at root - the old root `package.json` is replaced by Step 1; move the old vitest config into each package). Create per-package configs:

`packages/cli/package.json`:
```json
{
  "name": "@playlist-generator/cli",
  "version": "0.1.0",
  "type": "module",
  "bin": { "playlist-generator": "dist/cli.js" },
  "dependencies": { "@playlist-generator/engine": "*" },
  "optionalDependencies": { "NeteaseCloudMusicApi": "^4.25.0" },
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc --noEmit",
    "build": "tsc -p tsconfig.build.json",
    "start": "tsx src/cli.ts"
  }
}
```

`packages/cli/tsconfig.json` and `tsconfig.build.json`: identical to the engine's two configs (same compilerOptions; build config `rootDir: "src"`, `include: ["src"]`).

Add a `vitest.config.ts` to BOTH `packages/engine/` and `packages/cli/`:
```ts
import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { environment: 'node' } });
```

- [ ] **Step 5: Fix the CLI's engine imports**

In `packages/cli/src/cli.ts`, the imports currently reach into `./core/...`, `./genre/...`, `./adapters/...`. Replace them all with the engine barrel:
```ts
import {
  makeFileCache, makeMbClient, makeLastfmClient, makeGenreEngine,
  run, makeFileAdapter, makeNeteaseAdapter, MusicServiceAdapter,
} from '@playlist-generator/engine';
```
`src/config.ts` has no engine imports - leave it. Keep the `import ... from './config.js'` in `cli.ts` as-is (same package).

- [ ] **Step 6: Install workspaces and run all tests**

Run:
```bash
npm install
npm test
```
Expected: PASS - all 46 tests, now reported per-workspace (engine: 42-ish across its files, cli: config tests). Then:
```bash
npm run typecheck
```
Expected: clean across both packages.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "refactor: convert to npm-workspaces monorepo (engine + cli packages)"
```

---

### Task 2: Scaffold the Electron desktop app shell

**Files:**
- Create: `apps/desktop/package.json`, `apps/desktop/electron.vite.config.ts`, `apps/desktop/tsconfig.json`, `apps/desktop/tsconfig.node.json`, `apps/desktop/src/main/index.ts`, `apps/desktop/src/preload/index.ts`, `apps/desktop/src/renderer/index.html`, `apps/desktop/src/renderer/main.tsx`, `apps/desktop/src/renderer/App.tsx`, `apps/desktop/vitest.config.ts`, `apps/desktop/tests/smoke.test.ts`

**Interfaces:**
- Consumes: nothing (shell only).
- Produces: a launchable Electron window rendering a React "Hello" and an `npm --workspace apps/desktop run dev` command; a passing smoke test.

- [ ] **Step 1: Write the failing smoke test**

`apps/desktop/tests/smoke.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { APP_NAME } from '../src/shared/constants.js';

describe('desktop smoke', () => {
  it('exposes the app name', () => {
    expect(APP_NAME).toBe('NetEase Playlist Organizer');
  });
});
```

- [ ] **Step 2: Run it to verify failure**

Run: `npm --workspace apps/desktop run test`
Expected: FAIL - `apps/desktop` has no test script / module missing.

- [ ] **Step 3: Create the desktop package and config**

`apps/desktop/package.json`:
```json
{
  "name": "@playlist-generator/desktop",
  "version": "0.1.0",
  "type": "module",
  "main": "out/main/index.js",
  "dependencies": { "@playlist-generator/engine": "*" },
  "devDependencies": {
    "electron": "^31.0.0",
    "electron-vite": "^2.3.0",
    "electron-builder": "^24.13.0",
    "react": "^18.3.0",
    "react-dom": "^18.3.0",
    "@types/react": "^18.3.0",
    "@types/react-dom": "^18.3.0",
    "@vitejs/plugin-react": "^4.3.0",
    "@testing-library/react": "^16.0.0",
    "jsdom": "^24.1.0"
  },
  "scripts": {
    "dev": "electron-vite dev",
    "build": "electron-vite build",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  }
}
```

`apps/desktop/electron.vite.config.ts`:
```ts
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  main: {},
  preload: {},
  renderer: { plugins: [react()] },
});
```

`apps/desktop/tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "react-jsx",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "types": ["node"]
  },
  "include": ["src", "tests"]
}
```

`apps/desktop/vitest.config.ts`:
```ts
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  test: { environment: 'jsdom', globals: true },
});
```

- [ ] **Step 4: Create the shared constant, main, preload, renderer**

`apps/desktop/src/shared/constants.ts`:
```ts
export const APP_NAME = 'NetEase Playlist Organizer';
```

`apps/desktop/src/main/index.ts`:
```ts
import { app, BrowserWindow } from 'electron';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1000,
    height: 720,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL']);
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
```

`apps/desktop/src/preload/index.ts` (placeholder bridge; real API added in Task 7's dependency):
```ts
import { contextBridge } from 'electron';
contextBridge.exposeInMainWorld('appInfo', { name: 'NetEase Playlist Organizer' });
```

`apps/desktop/src/renderer/index.html`:
```html
<!doctype html>
<html>
  <head><meta charset="UTF-8" /><title>NetEase Playlist Organizer</title></head>
  <body>
    <div id="root"></div>
    <script type="module" src="./main.tsx"></script>
  </body>
</html>
```

`apps/desktop/src/renderer/main.tsx`:
```tsx
import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';

createRoot(document.getElementById('root')!).render(<App />);
```

`apps/desktop/src/renderer/App.tsx`:
```tsx
import React from 'react';
import { APP_NAME } from '../shared/constants.js';

export function App(): React.JSX.Element {
  return <h1>{APP_NAME}</h1>;
}
```

- [ ] **Step 5: Install and run the smoke test**

Run: `npm install && npm --workspace apps/desktop run test`
Expected: PASS (1 test). Then verify the app launches (manual, not automated): `npm --workspace apps/desktop run dev` opens a window titled with the app name. Note in the report whether the window launched.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(desktop): scaffold Electron + React shell"
```

---

### Task 3: Session & settings storage (main process)

**Files:**
- Create: `apps/desktop/src/main/session-store.ts`, `apps/desktop/tests/main/session-store.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `interface Session { cookie: string; uid: string; nickname?: string }`
  - `interface SessionStore { loadSession(): Session | null; saveSession(s: Session): void; clearSession(): void; getLastfmKey(): string | null; setLastfmKey(key: string): void }`
  - `function makeSessionStore(dir: string): SessionStore` - persists `session.json` and `settings.json` under `dir` (synchronous fs; called from main only).

- [ ] **Step 1: Write the failing test**

`apps/desktop/tests/main/session-store.test.ts`:
```ts
import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeSessionStore } from '../../src/main/session-store.js';

let dir: string;
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

describe('session store', () => {
  it('returns null before any session is saved', () => {
    dir = mkdtempSync(join(tmpdir(), 'sess-'));
    expect(makeSessionStore(dir).loadSession()).toBeNull();
  });
  it('round-trips a session and clears it', () => {
    dir = mkdtempSync(join(tmpdir(), 'sess-'));
    const store = makeSessionStore(dir);
    store.saveSession({ cookie: 'c', uid: '42', nickname: 'Jie' });
    expect(makeSessionStore(dir).loadSession()).toEqual({ cookie: 'c', uid: '42', nickname: 'Jie' });
    store.clearSession();
    expect(makeSessionStore(dir).loadSession()).toBeNull();
  });
  it('round-trips the last.fm key', () => {
    dir = mkdtempSync(join(tmpdir(), 'sess-'));
    const store = makeSessionStore(dir);
    expect(store.getLastfmKey()).toBeNull();
    store.setLastfmKey('abc');
    expect(makeSessionStore(dir).getLastfmKey()).toBe('abc');
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm --workspace apps/desktop run test -- session-store`
Expected: FAIL - module not found.

- [ ] **Step 3: Implement**

`apps/desktop/src/main/session-store.ts`:
```ts
import { readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export interface Session { cookie: string; uid: string; nickname?: string }

export interface SessionStore {
  loadSession(): Session | null;
  saveSession(s: Session): void;
  clearSession(): void;
  getLastfmKey(): string | null;
  setLastfmKey(key: string): void;
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

export function makeSessionStore(dir: string): SessionStore {
  const sessionFile = join(dir, 'session.json');
  const settingsFile = join(dir, 'settings.json');
  const ensureDir = () => mkdirSync(dir, { recursive: true });
  return {
    loadSession: () => readJson<Session>(sessionFile),
    saveSession: (s) => { ensureDir(); writeFileSync(sessionFile, JSON.stringify(s), 'utf8'); },
    clearSession: () => { try { rmSync(sessionFile, { force: true }); } catch { /* ignore */ } },
    getLastfmKey: () => readJson<{ lastfmKey: string }>(settingsFile)?.lastfmKey ?? null,
    setLastfmKey: (key) => {
      ensureDir();
      writeFileSync(settingsFile, JSON.stringify({ lastfmKey: key }), 'utf8');
    },
  };
}
```

- [ ] **Step 4: Run to verify pass**

Run: `npm --workspace apps/desktop run test -- session-store`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(desktop): add session and settings storage"
```

---

### Task 4: NetEase QR login module (main process)

**Files:**
- Create: `apps/desktop/src/main/netease-qr.ts`, `apps/desktop/tests/main/netease-qr.test.ts`

**Interfaces:**
- Consumes: nothing (structural `QrApi` injected).
- Produces:
  - `interface QrApi { login_qr_key(p): Promise<any>; login_qr_create(p): Promise<any>; login_qr_check(p): Promise<any> }`
  - `interface QrCreated { qrId: string; qrImageDataUrl: string }`
  - `type QrCheck = { status: 'pending' | 'scanned' | 'confirmed' | 'expired'; cookie?: string }`
  - `interface QrLogin { createQr(): Promise<QrCreated>; check(qrId: string): Promise<QrCheck> }`
  - `function makeQrLogin(api: QrApi): QrLogin`

Mapping: `createQr` = `login_qr_key` -> `unikey`, then `login_qr_create({ key: unikey, qrimg: true })` -> `qrimg` (a base64 data URL); returns `{ qrId: unikey, qrImageDataUrl: qrimg }`. `check(qrId)` = `login_qr_check({ key: qrId })` -> map `body.code`: 800 -> expired, 801 -> pending, 802 -> scanned, 803 -> confirmed (with `cookie: body.cookie`).

- [ ] **Step 1: Write the failing test**

`apps/desktop/tests/main/netease-qr.test.ts`:
```ts
import { describe, it, expect, vi } from 'vitest';
import { makeQrLogin, QrApi } from '../../src/main/netease-qr.js';

function fakeApi(over: Partial<QrApi> = {}): QrApi {
  return {
    login_qr_key: vi.fn(async () => ({ body: { data: { unikey: 'UNI-1' } } })),
    login_qr_create: vi.fn(async () => ({ body: { data: { qrimg: 'data:image/png;base64,ABC' } } })),
    login_qr_check: vi.fn(async () => ({ body: { code: 801 } })),
    ...over,
  };
}

describe('qr login', () => {
  it('creates a QR with id and image', async () => {
    const qr = makeQrLogin(fakeApi());
    expect(await qr.createQr()).toEqual({ qrId: 'UNI-1', qrImageDataUrl: 'data:image/png;base64,ABC' });
  });
  it('maps check codes to statuses', async () => {
    const mk = (code: number, cookie?: string) =>
      makeQrLogin(fakeApi({ login_qr_check: vi.fn(async () => ({ body: { code, cookie } })) }));
    expect(await mk(800).check('k')).toEqual({ status: 'expired' });
    expect(await mk(801).check('k')).toEqual({ status: 'pending' });
    expect(await mk(802).check('k')).toEqual({ status: 'scanned' });
    expect(await mk(803, 'COOKIE').check('k')).toEqual({ status: 'confirmed', cookie: 'COOKIE' });
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm --workspace apps/desktop run test -- netease-qr`
Expected: FAIL - module not found.

- [ ] **Step 3: Implement**

`apps/desktop/src/main/netease-qr.ts`:
```ts
type ApiFn = (params: Record<string, unknown>) => Promise<{ body: any }>;
export interface QrApi {
  login_qr_key: ApiFn;
  login_qr_create: ApiFn;
  login_qr_check: ApiFn;
}

export interface QrCreated { qrId: string; qrImageDataUrl: string }
export type QrCheck =
  | { status: 'pending' }
  | { status: 'scanned' }
  | { status: 'confirmed'; cookie: string }
  | { status: 'expired' };

export interface QrLogin {
  createQr(): Promise<QrCreated>;
  check(qrId: string): Promise<QrCheck>;
}

export function makeQrLogin(api: QrApi): QrLogin {
  return {
    async createQr(): Promise<QrCreated> {
      const keyRes = await api.login_qr_key({ timestamp: Date.now() });
      const unikey: string = keyRes.body.data.unikey;
      const createRes = await api.login_qr_create({ key: unikey, qrimg: true, timestamp: Date.now() });
      return { qrId: unikey, qrImageDataUrl: createRes.body.data.qrimg };
    },
    async check(qrId: string): Promise<QrCheck> {
      const res = await api.login_qr_check({ key: qrId, timestamp: Date.now() });
      const code: number = res.body.code;
      switch (code) {
        case 803: return { status: 'confirmed', cookie: res.body.cookie };
        case 802: return { status: 'scanned' };
        case 800: return { status: 'expired' };
        default: return { status: 'pending' }; // 801 and anything unexpected
      }
    },
  };
}
```

- [ ] **Step 4: Run to verify pass**

Run: `npm --workspace apps/desktop run test -- netease-qr`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(desktop): add NetEase QR-login module"
```

---

### Task 5: Main-process services (library, classify, save)

**Files:**
- Create: `apps/desktop/src/shared/types.ts`, `apps/desktop/src/main/services.ts`, `apps/desktop/tests/main/services.test.ts`

**Interfaces:**
- Consumes: `MusicServiceAdapter`, `Track`, `Bucket` from `@playlist-generator/engine`.
- Produces (in `shared/types.ts`):
  - `interface SongRow { id: string; title: string; artist: string; album?: string }`
  - `interface ClassifiedBucket { bucket: string; songs: SongRow[] }`
  - `interface SaveGroup { name: string; songIds: string[] }`
  - `interface SaveResult { name: string; playlistId: string; added: number }`
- Produces (in `services.ts`):
  - `interface Services { getLikedSongs(): Promise<SongRow[]>; classify(songIds: string[]): Promise<ClassifiedBucket[]>; savePlaylists(groups: SaveGroup[]): Promise<SaveResult[]> }`
  - `function makeServices(deps: { adapter: MusicServiceAdapter; engine: { resolve(t: Track): Promise<{ bucket: Bucket }> } }): Services`

Behavior: `getLikedSongs` = `adapter.getSavedTracks()` mapped to `SongRow`, caching the full `Track`s by id internally. `classify` resolves each requested id's cached `Track` through the engine, groups into `ClassifiedBucket[]` (bucket order = engine `BUCKETS` order, empty buckets omitted). `savePlaylists` = for each group, `adapter.createPlaylist(name)` then `adapter.setPlaylistTracks(pl, songIds)`, returning `SaveResult`.

- [ ] **Step 1: Write the failing test**

`apps/desktop/tests/main/services.test.ts`:
```ts
import { describe, it, expect, vi } from 'vitest';
import { makeServices } from '../../src/main/services.js';
import type { MusicServiceAdapter, Track } from '@playlist-generator/engine';

const tracks: Track[] = [
  { id: 's1', title: '晴天', artist: '周杰伦', sourceService: 'netease' },
  { id: 's2', title: 'Master of Puppets', artist: 'Metallica', sourceService: 'netease' },
];

function makeAdapter() {
  const createPlaylist = vi.fn(async (name: string) => ({ id: 'pid-' + name, name }));
  const setPlaylistTracks = vi.fn(async () => {});
  const adapter = {
    name: 'netease',
    authenticate: async () => {},
    getSavedTracks: async () => tracks,
    getServiceTags: async () => [],
    findPlaylist: async () => null,
    createPlaylist,
    getPlaylistTracks: async () => [],
    setPlaylistTracks,
  } as MusicServiceAdapter;
  return { adapter, createPlaylist, setPlaylistTracks };
}

const engine = {
  resolve: async (t: Track) => ({ bucket: (t.id === 's1' ? 'Pop' : 'Metal') as const }),
};

describe('services', () => {
  it('maps liked songs to rows', async () => {
    const { adapter } = makeAdapter();
    const svc = makeServices({ adapter, engine });
    expect(await svc.getLikedSongs()).toEqual([
      { id: 's1', title: '晴天', artist: '周杰伦', album: undefined },
      { id: 's2', title: 'Master of Puppets', artist: 'Metallica', album: undefined },
    ]);
  });

  it('classifies selected songs into buckets', async () => {
    const { adapter } = makeAdapter();
    const svc = makeServices({ adapter, engine });
    await svc.getLikedSongs(); // populate cache
    const buckets = await svc.classify(['s1', 's2']);
    expect(buckets).toEqual([
      { bucket: 'Pop', songs: [{ id: 's1', title: '晴天', artist: '周杰伦', album: undefined }] },
      { bucket: 'Metal', songs: [{ id: 's2', title: 'Master of Puppets', artist: 'Metallica', album: undefined }] },
    ]);
  });

  it('saves each group as a new playlist', async () => {
    const { adapter, createPlaylist, setPlaylistTracks } = makeAdapter();
    const svc = makeServices({ adapter, engine });
    const results = await svc.savePlaylists([{ name: 'My Pop', songIds: ['s1'] }]);
    expect(createPlaylist).toHaveBeenCalledWith('My Pop');
    expect(setPlaylistTracks).toHaveBeenCalledWith({ id: 'pid-My Pop', name: 'My Pop' }, ['s1']);
    expect(results).toEqual([{ name: 'My Pop', playlistId: 'pid-My Pop', added: 1 }]);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm --workspace apps/desktop run test -- services`
Expected: FAIL - module not found.

- [ ] **Step 3: Implement**

`apps/desktop/src/shared/types.ts`:
```ts
export interface SongRow { id: string; title: string; artist: string; album?: string }
export interface ClassifiedBucket { bucket: string; songs: SongRow[] }
export interface SaveGroup { name: string; songIds: string[] }
export interface SaveResult { name: string; playlistId: string; added: number }
```

`apps/desktop/src/main/services.ts`:
```ts
import { BUCKETS, type Bucket, type MusicServiceAdapter, type Track } from '@playlist-generator/engine';
import type { SongRow, ClassifiedBucket, SaveGroup, SaveResult } from '../shared/types.js';

export interface Services {
  getLikedSongs(): Promise<SongRow[]>;
  classify(songIds: string[]): Promise<ClassifiedBucket[]>;
  savePlaylists(groups: SaveGroup[]): Promise<SaveResult[]>;
}

function toRow(t: Track): SongRow {
  return { id: t.id, title: t.title, artist: t.artist, album: t.album };
}

export function makeServices(deps: {
  adapter: MusicServiceAdapter;
  engine: { resolve(t: Track): Promise<{ bucket: Bucket }> };
}): Services {
  const { adapter, engine } = deps;
  const tracksById = new Map<string, Track>();

  return {
    async getLikedSongs(): Promise<SongRow[]> {
      const tracks = await adapter.getSavedTracks();
      tracksById.clear();
      for (const t of tracks) tracksById.set(t.id, t);
      return tracks.map(toRow);
    },

    async classify(songIds: string[]): Promise<ClassifiedBucket[]> {
      const byBucket = new Map<Bucket, SongRow[]>();
      for (const id of songIds) {
        const track = tracksById.get(id);
        if (!track) continue;
        const { bucket } = await engine.resolve(track);
        const list = byBucket.get(bucket) ?? [];
        list.push(toRow(track));
        byBucket.set(bucket, list);
      }
      return BUCKETS.filter((b) => byBucket.has(b)).map((b) => ({ bucket: b, songs: byBucket.get(b)! }));
    },

    async savePlaylists(groups: SaveGroup[]): Promise<SaveResult[]> {
      const results: SaveResult[] = [];
      for (const g of groups) {
        const pl = await adapter.createPlaylist(g.name);
        await adapter.setPlaylistTracks(pl, g.songIds);
        results.push({ name: g.name, playlistId: pl.id, added: g.songIds.length });
      }
      return results;
    },
  };
}
```

- [ ] **Step 4: Run to verify pass**

Run: `npm --workspace apps/desktop run test -- services`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(desktop): add main-process services (library, classify, save)"
```

---

### Task 6: IPC bridge + main wiring

**Files:**
- Create: `apps/desktop/src/main/app-context.ts`, `apps/desktop/src/main/ipc.ts`, `apps/desktop/tests/main/ipc.test.ts`
- Modify: `apps/desktop/src/main/index.ts` (register IPC), `apps/desktop/src/preload/index.ts` (expose typed `window.api`)

**Interfaces:**
- Consumes: `makeSessionStore` (Task 3), `makeQrLogin` (Task 4), `makeServices` (Task 5); `makeNeteaseAdapter`, `makeGenreEngine`, `makeMbClient`, `makeLastfmClient`, `makeFileCache` from the engine.
- Produces:
  - `interface DesktopApi { getLoginQr(): Promise<{ qrId: string; qrImageDataUrl: string }>; pollLoginStatus(qrId: string): Promise<QrCheck>; getSession(): Promise<{ loggedIn: boolean; nickname?: string }>; logout(): Promise<void>; getLikedSongs(): Promise<SongRow[]>; classify(songIds: string[]): Promise<ClassifiedBucket[]>; savePlaylists(groups: SaveGroup[]): Promise<SaveResult[]>; getLastfmKey(): Promise<string | null>; setLastfmKey(key: string): Promise<void> }`
  - `function registerIpc(ipcMain: IpcMainLike, ctx: AppContext): void` - registers one `handle` per `DesktopApi` method under channel names equal to the method name.
  - `AppContext` (in `app-context.ts`): lazily builds the NetEase api client, adapter, engine, and services once a session + Last.fm key exist; owns the session store and QR login.

The `IpcMainLike` seam (`{ handle(channel: string, fn: (...args) => any): void }`) lets the test register against a fake and invoke handlers without Electron.

- [ ] **Step 1: Write the failing test** (behavior of registration + a couple of handlers via a fake ipcMain)

`apps/desktop/tests/main/ipc.test.ts`:
```ts
import { describe, it, expect, vi } from 'vitest';
import { registerIpc } from '../../src/main/ipc.js';

function fakeIpc() {
  const handlers = new Map<string, (...a: any[]) => any>();
  return {
    ipc: { handle: (ch: string, fn: any) => handlers.set(ch, fn) },
    invoke: (ch: string, ...args: any[]) => handlers.get(ch)!({}, ...args),
    channels: () => [...handlers.keys()],
  };
}

function fakeCtx() {
  return {
    getLoginQr: vi.fn(async () => ({ qrId: 'k', qrImageDataUrl: 'img' })),
    pollLoginStatus: vi.fn(async () => ({ status: 'pending' as const })),
    getSession: vi.fn(async () => ({ loggedIn: false })),
    logout: vi.fn(async () => {}),
    getLikedSongs: vi.fn(async () => []),
    classify: vi.fn(async () => []),
    savePlaylists: vi.fn(async () => []),
    getLastfmKey: vi.fn(async () => null),
    setLastfmKey: vi.fn(async () => {}),
  };
}

describe('registerIpc', () => {
  it('registers a channel per API method', () => {
    const { ipc, channels } = fakeIpc();
    registerIpc(ipc, fakeCtx() as any);
    expect(channels().sort()).toEqual([
      'classify', 'getLastfmKey', 'getLikedSongs', 'getLoginQr',
      'getSession', 'logout', 'pollLoginStatus', 'savePlaylists', 'setLastfmKey',
    ]);
  });
  it('forwards args and returns results', async () => {
    const { ipc, invoke } = fakeIpc();
    const ctx = fakeCtx();
    registerIpc(ipc, ctx as any);
    expect(await invoke('getLoginQr')).toEqual({ qrId: 'k', qrImageDataUrl: 'img' });
    await invoke('setLastfmKey', 'abc');
    expect(ctx.setLastfmKey).toHaveBeenCalledWith('abc');
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm --workspace apps/desktop run test -- ipc`
Expected: FAIL - module not found.

- [ ] **Step 3: Implement app-context and ipc**

`apps/desktop/src/main/app-context.ts`:
```ts
import { join } from 'node:path';
import {
  makeGenreEngine, makeMbClient, makeLastfmClient, makeFileCache, makeNeteaseAdapter,
} from '@playlist-generator/engine';
import { makeSessionStore, type SessionStore } from './session-store.js';
import { makeQrLogin, type QrApi, type QrCheck } from './netease-qr.js';
import { makeServices, type Services } from './services.js';
import type { SongRow, ClassifiedBucket, SaveGroup, SaveResult } from '../shared/types.js';

export interface AppContext {
  getLoginQr(): Promise<{ qrId: string; qrImageDataUrl: string }>;
  pollLoginStatus(qrId: string): Promise<QrCheck>;
  getSession(): Promise<{ loggedIn: boolean; nickname?: string }>;
  logout(): Promise<void>;
  getLikedSongs(): Promise<SongRow[]>;
  classify(songIds: string[]): Promise<ClassifiedBucket[]>;
  savePlaylists(groups: SaveGroup[]): Promise<SaveResult[]>;
  getLastfmKey(): Promise<string | null>;
  setLastfmKey(key: string): Promise<void>;
}

// `neteaseApi` is the NeteaseCloudMusicApi module (injected so this file has no
// hard dependency on the optional package and stays unit-testable).
export function makeAppContext(deps: {
  userDataDir: string;
  neteaseApi: QrApi & Record<string, (p: any) => Promise<{ body: any }>>;
}): AppContext {
  const store: SessionStore = makeSessionStore(deps.userDataDir);
  const qr = makeQrLogin(deps.neteaseApi);
  let services: Services | null = null;

  function buildServices(): Services {
    const session = store.loadSession();
    if (!session) throw new Error('Not logged in');
    const lastfmKey = store.getLastfmKey();
    if (!lastfmKey) throw new Error('Last.fm API key not set (open Settings)');
    const adapter = makeNeteaseAdapter({
      cookie: session.cookie, uid: session.uid, api: deps.neteaseApi as any,
    });
    const engine = makeGenreEngine({
      mb: makeMbClient({}),
      lastfm: makeLastfmClient({ apiKey: lastfmKey }),
      cache: makeFileCache(join(deps.userDataDir, 'genre-cache')),
      getServiceTags: (t) => adapter.getServiceTags(t),
    });
    return makeServices({ adapter, engine });
  }
  const svc = () => (services ??= buildServices());

  return {
    getLoginQr: () => qr.createQr(),
    async pollLoginStatus(qrId) {
      const res = await qr.check(qrId);
      if (res.status === 'confirmed') {
        const status = await deps.neteaseApi.login_status({ cookie: res.cookie });
        const profile = status.body?.data?.profile ?? status.body?.profile;
        store.saveSession({
          cookie: res.cookie,
          uid: String(profile?.userId ?? ''),
          nickname: profile?.nickname,
        });
        services = null; // rebuild with the new session on next use
      }
      return res;
    },
    async getSession() {
      const s = store.loadSession();
      return s ? { loggedIn: true, nickname: s.nickname } : { loggedIn: false };
    },
    async logout() { store.clearSession(); services = null; },
    getLikedSongs: () => svc().getLikedSongs(),
    classify: (ids) => svc().classify(ids),
    savePlaylists: (groups) => svc().savePlaylists(groups),
    async getLastfmKey() { return store.getLastfmKey(); },
    async setLastfmKey(key) { store.setLastfmKey(key); services = null; },
  };
}
```

`apps/desktop/src/main/ipc.ts`:
```ts
import type { AppContext } from './app-context.js';

export interface IpcMainLike {
  handle(channel: string, listener: (event: unknown, ...args: any[]) => any): void;
}

export function registerIpc(ipcMain: IpcMainLike, ctx: AppContext): void {
  ipcMain.handle('getLoginQr', () => ctx.getLoginQr());
  ipcMain.handle('pollLoginStatus', (_e, qrId: string) => ctx.pollLoginStatus(qrId));
  ipcMain.handle('getSession', () => ctx.getSession());
  ipcMain.handle('logout', () => ctx.logout());
  ipcMain.handle('getLikedSongs', () => ctx.getLikedSongs());
  ipcMain.handle('classify', (_e, songIds: string[]) => ctx.classify(songIds));
  ipcMain.handle('savePlaylists', (_e, groups) => ctx.savePlaylists(groups));
  ipcMain.handle('getLastfmKey', () => ctx.getLastfmKey());
  ipcMain.handle('setLastfmKey', (_e, key: string) => ctx.setLastfmKey(key));
}
```

- [ ] **Step 4: Wire into main and preload**

Modify `apps/desktop/src/main/index.ts` - after `app.whenReady()`, before `createWindow`, load the optional NetEase package and register IPC:
```ts
import { app, BrowserWindow, ipcMain } from 'electron';
import { registerIpc } from './ipc.js';
import { makeAppContext } from './app-context.js';
// ... existing imports ...

app.whenReady().then(async () => {
  let neteaseApi: any;
  try {
    neteaseApi = await import('NeteaseCloudMusicApi');
  } catch {
    neteaseApi = undefined;
  }
  if (neteaseApi) {
    const ctx = makeAppContext({ userDataDir: app.getPath('userData'), neteaseApi });
    registerIpc(ipcMain, ctx);
  }
  createWindow();
});
```
Add `NeteaseCloudMusicApi` to `apps/desktop/package.json` `optionalDependencies` (`"^4.25.0"`) and an ambient `apps/desktop/src/types/netease-cloud-music-api.d.ts` with `declare module 'NeteaseCloudMusicApi';` (mirrors the CLI's handling of the optional package).

Rewrite `apps/desktop/src/preload/index.ts` to expose the typed bridge:
```ts
import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopApi } from '../shared/api.js';

const api: DesktopApi = {
  getLoginQr: () => ipcRenderer.invoke('getLoginQr'),
  pollLoginStatus: (qrId) => ipcRenderer.invoke('pollLoginStatus', qrId),
  getSession: () => ipcRenderer.invoke('getSession'),
  logout: () => ipcRenderer.invoke('logout'),
  getLikedSongs: () => ipcRenderer.invoke('getLikedSongs'),
  classify: (ids) => ipcRenderer.invoke('classify', ids),
  savePlaylists: (groups) => ipcRenderer.invoke('savePlaylists', groups),
  getLastfmKey: () => ipcRenderer.invoke('getLastfmKey'),
  setLastfmKey: (key) => ipcRenderer.invoke('setLastfmKey', key),
};
contextBridge.exposeInMainWorld('api', api);
```

Create `apps/desktop/src/shared/api.ts` with the `DesktopApi` interface and re-exported shared types, plus a global declaration:
```ts
import type { SongRow, ClassifiedBucket, SaveGroup, SaveResult } from './types.js';
import type { QrCheck } from '../main/netease-qr.js';
export type { SongRow, ClassifiedBucket, SaveGroup, SaveResult, QrCheck };

export interface DesktopApi {
  getLoginQr(): Promise<{ qrId: string; qrImageDataUrl: string }>;
  pollLoginStatus(qrId: string): Promise<QrCheck>;
  getSession(): Promise<{ loggedIn: boolean; nickname?: string }>;
  logout(): Promise<void>;
  getLikedSongs(): Promise<SongRow[]>;
  classify(songIds: string[]): Promise<ClassifiedBucket[]>;
  savePlaylists(groups: SaveGroup[]): Promise<SaveResult[]>;
  getLastfmKey(): Promise<string | null>;
  setLastfmKey(key: string): Promise<void>;
}

declare global {
  interface Window { api: DesktopApi }
}
```

- [ ] **Step 5: Run tests + typecheck**

Run: `npm --workspace apps/desktop run test -- ipc` (PASS, 2 tests) and `npm --workspace apps/desktop run typecheck` (clean).

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(desktop): add typed IPC bridge and app context wiring"
```

---

### Task 7: Renderer - app state, API client, Settings

**Files:**
- Create: `apps/desktop/src/renderer/state/tidy.ts`, `apps/desktop/tests/renderer/tidy.test.ts`, `apps/desktop/src/renderer/screens/Settings.tsx`
- Modify: `apps/desktop/src/renderer/App.tsx` (screen routing by app phase)

**Interfaces:**
- Consumes: shared types; `window.api`.
- Produces (pure tidy-state module - the core interaction logic):
  - `interface TidyBucket { id: string; name: string; included: boolean; songs: SongRow[] }`
  - `type TidyState = TidyBucket[]`
  - `function initTidy(classified: ClassifiedBucket[]): TidyState`
  - `function renameBucket(s: TidyState, id: string, name: string): TidyState`
  - `function toggleBucket(s: TidyState, id: string): TidyState`
  - `function moveSong(s: TidyState, songId: string, fromId: string, toId: string): TidyState`
  - `function toSaveGroups(s: TidyState): SaveGroup[]` - only included buckets with >=1 song and a non-empty name.

- [ ] **Step 1: Write the failing test** (the tidy reducer is pure and fully testable)

`apps/desktop/tests/renderer/tidy.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { initTidy, renameBucket, toggleBucket, moveSong, toSaveGroups } from '../../src/renderer/state/tidy.js';

const classified = [
  { bucket: 'Pop', songs: [{ id: 's1', title: 'a', artist: 'x' }] },
  { bucket: 'Unclassified', songs: [{ id: 's2', title: 'b', artist: 'y' }] },
];

describe('tidy state', () => {
  it('initializes buckets included, named by genre', () => {
    const s = initTidy(classified);
    expect(s.map((b) => [b.name, b.included])).toEqual([['Pop', true], ['Unclassified', true]]);
  });
  it('renames a bucket', () => {
    const s = renameBucket(initTidy(classified), 'Pop', 'Chinese Pop');
    expect(s.find((b) => b.id === 'Pop')!.name).toBe('Chinese Pop');
  });
  it('toggles inclusion', () => {
    const s = toggleBucket(initTidy(classified), 'Unclassified');
    expect(s.find((b) => b.id === 'Unclassified')!.included).toBe(false);
  });
  it('moves a song between buckets', () => {
    const s = moveSong(initTidy(classified), 's2', 'Unclassified', 'Pop');
    expect(s.find((b) => b.id === 'Pop')!.songs.map((x) => x.id)).toEqual(['s1', 's2']);
    expect(s.find((b) => b.id === 'Unclassified')!.songs).toEqual([]);
  });
  it('produces save groups only for included, non-empty, named buckets', () => {
    let s = initTidy(classified);
    s = renameBucket(s, 'Pop', 'My Pop');
    s = toggleBucket(s, 'Unclassified'); // exclude
    expect(toSaveGroups(s)).toEqual([{ name: 'My Pop', songIds: ['s1'] }]);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm --workspace apps/desktop run test -- tidy`
Expected: FAIL - module not found.

- [ ] **Step 3: Implement the tidy reducer**

`apps/desktop/src/renderer/state/tidy.ts`:
```ts
import type { SongRow, ClassifiedBucket, SaveGroup } from '../../shared/types.js';

export interface TidyBucket { id: string; name: string; included: boolean; songs: SongRow[] }
export type TidyState = TidyBucket[];

export function initTidy(classified: ClassifiedBucket[]): TidyState {
  return classified.map((c) => ({ id: c.bucket, name: c.bucket, included: true, songs: [...c.songs] }));
}

export function renameBucket(s: TidyState, id: string, name: string): TidyState {
  return s.map((b) => (b.id === id ? { ...b, name } : b));
}

export function toggleBucket(s: TidyState, id: string): TidyState {
  return s.map((b) => (b.id === id ? { ...b, included: !b.included } : b));
}

export function moveSong(s: TidyState, songId: string, fromId: string, toId: string): TidyState {
  const song = s.find((b) => b.id === fromId)?.songs.find((x) => x.id === songId);
  if (!song || fromId === toId) return s;
  return s.map((b) => {
    if (b.id === fromId) return { ...b, songs: b.songs.filter((x) => x.id !== songId) };
    if (b.id === toId) return { ...b, songs: [...b.songs, song] };
    return b;
  });
}

export function toSaveGroups(s: TidyState): SaveGroup[] {
  return s
    .filter((b) => b.included && b.songs.length > 0 && b.name.trim().length > 0)
    .map((b) => ({ name: b.name.trim(), songIds: b.songs.map((x) => x.id) }));
}
```

- [ ] **Step 4: Run to verify pass**

Run: `npm --workspace apps/desktop run test -- tidy`
Expected: PASS (5 tests).

- [ ] **Step 5: Add the Settings screen and phase routing**

`apps/desktop/src/renderer/screens/Settings.tsx`:
```tsx
import React, { useEffect, useState } from 'react';

export function Settings({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [key, setKey] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => { window.api.getLastfmKey().then((k) => setKey(k ?? '')); }, []);
  return (
    <div>
      <h2>Settings</h2>
      <label>
        Last.fm API key{' '}
        <input value={key} onChange={(e) => setKey(e.target.value)} />
      </label>
      <p>Get a free key at last.fm/api/account/create</p>
      <button onClick={async () => { await window.api.setLastfmKey(key.trim()); setSaved(true); }}>
        Save
      </button>
      {saved && <span> Saved</span>}
      <button onClick={onClose}>Close</button>
    </div>
  );
}
```

Modify `apps/desktop/src/renderer/App.tsx` to route by phase (login/library/tidy/save) and open Settings. Use a simple `useState` phase machine:
```tsx
import React, { useEffect, useState } from 'react';
import { Settings } from './screens/Settings.js';
import { Login } from './screens/Login.js';
import { Library } from './screens/Library.js';
import { TidyAndSave } from './screens/TidyAndSave.js';
import type { ClassifiedBucket } from '../shared/types.js';

type Phase = 'login' | 'library' | 'organize';

export function App(): React.JSX.Element {
  const [phase, setPhase] = useState<Phase>('login');
  const [showSettings, setShowSettings] = useState(false);
  const [classified, setClassified] = useState<ClassifiedBucket[]>([]);

  useEffect(() => {
    window.api.getSession().then((s) => { if (s.loggedIn) setPhase('library'); });
  }, []);

  if (showSettings) return <Settings onClose={() => setShowSettings(false)} />;
  return (
    <div>
      <button onClick={() => setShowSettings(true)}>Settings</button>
      {phase === 'login' && <Login onLoggedIn={() => setPhase('library')} />}
      {phase === 'library' && (
        <Library onClassified={(c) => { setClassified(c); setPhase('organize'); }} />
      )}
      {phase === 'organize' && (
        <TidyAndSave classified={classified} onDone={() => setPhase('library')} />
      )}
    </div>
  );
}
```
(The `Login`, `Library`, and `TidyAndSave` screens are created in Tasks 8-9. This file will not typecheck until those exist; that is expected - it is completed alongside Task 9's typecheck. For this task's commit, add minimal placeholder components in their files exporting the named component returning `<div/>`, then flesh them out in Tasks 8-9.)

- [ ] **Step 6: Run tidy tests + commit**

Run: `npm --workspace apps/desktop run test -- tidy` (PASS).
```bash
git add -A
git commit -m "feat(desktop): add tidy-state reducer, Settings screen, phase routing"
```

---

### Task 8: Renderer - Login screen (QR + polling)

**Files:**
- Create: `apps/desktop/src/renderer/screens/Login.tsx`, `apps/desktop/tests/renderer/Login.test.tsx`

**Interfaces:**
- Consumes: `window.api.getLoginQr`, `window.api.pollLoginStatus`.
- Produces: `function Login({ onLoggedIn }: { onLoggedIn: () => void }): React.JSX.Element` - fetches a QR, shows it, polls status every ~2s, shows the human-readable status, and calls `onLoggedIn` on `confirmed`; on `expired`, offers a "refresh QR" button.

- [ ] **Step 1: Write the failing test** (mock `window.api`, assert it advances on confirmed)

`apps/desktop/tests/renderer/Login.test.tsx`:
```tsx
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { Login } from '../../src/renderer/screens/Login.js';

beforeEach(() => {
  (globalThis as any).window.api = {
    getLoginQr: vi.fn(async () => ({ qrId: 'k', qrImageDataUrl: 'data:image/png;base64,AAA' })),
    pollLoginStatus: vi.fn(async () => ({ status: 'confirmed' })),
  };
});

describe('Login', () => {
  it('shows the QR image and calls onLoggedIn when confirmed', async () => {
    const onLoggedIn = vi.fn();
    render(<Login onLoggedIn={onLoggedIn} />);
    await waitFor(() => expect(screen.getByAltText(/qr/i)).toBeDefined());
    await waitFor(() => expect(onLoggedIn).toHaveBeenCalled(), { timeout: 3000 });
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm --workspace apps/desktop run test -- Login`
Expected: FAIL - module not found (or placeholder renders nothing).

- [ ] **Step 3: Implement**

`apps/desktop/src/renderer/screens/Login.tsx`:
```tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';

const LABEL: Record<string, string> = {
  pending: 'Scan the QR code with your NetEase mobile app',
  scanned: 'Scanned - confirm on your phone',
  confirmed: 'Logged in!',
  expired: 'QR code expired',
};

export function Login({ onLoggedIn }: { onLoggedIn: () => void }): React.JSX.Element {
  const [img, setImg] = useState('');
  const [status, setStatus] = useState<string>('pending');
  const qrId = useRef<string>('');
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const start = useCallback(async () => {
    const { qrId: id, qrImageDataUrl } = await window.api.getLoginQr();
    qrId.current = id;
    setImg(qrImageDataUrl);
    setStatus('pending');
  }, []);

  useEffect(() => { start(); }, [start]);

  useEffect(() => {
    timer.current = setInterval(async () => {
      if (!qrId.current) return;
      const res = await window.api.pollLoginStatus(qrId.current);
      setStatus(res.status);
      if (res.status === 'confirmed') {
        if (timer.current) clearInterval(timer.current);
        onLoggedIn();
      }
      if (res.status === 'expired' && timer.current) clearInterval(timer.current);
    }, 2000);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [onLoggedIn]);

  return (
    <div>
      <h2>Log in to NetEase</h2>
      {img && <img src={img} alt="NetEase login QR code" width={220} height={220} />}
      <p>{LABEL[status] ?? status}</p>
      {status === 'expired' && <button onClick={start}>Refresh QR</button>}
    </div>
  );
}
```

- [ ] **Step 4: Run to verify pass**

Run: `npm --workspace apps/desktop run test -- Login`
Expected: PASS (1 test).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(desktop): add QR login screen"
```

---

### Task 9: Renderer - Library and Tidy/Save screens

**Files:**
- Create: `apps/desktop/src/renderer/screens/Library.tsx`, `apps/desktop/src/renderer/screens/TidyAndSave.tsx`, `apps/desktop/tests/renderer/Library.test.tsx`, `apps/desktop/tests/renderer/TidyAndSave.test.tsx`

**Interfaces:**
- Consumes: `window.api.getLikedSongs`, `window.api.classify`, `window.api.savePlaylists`; tidy reducer (Task 7).
- Produces:
  - `function Library({ onClassified }: { onClassified: (c: ClassifiedBucket[]) => void }): React.JSX.Element` - loads liked songs, search + multi-select, "Organize selected (N)" calls `classify` and hands buckets up.
  - `function TidyAndSave({ classified, onDone }: { classified: ClassifiedBucket[]; onDone: () => void }): React.JSX.Element` - renders the tidy buckets (rename, include toggle, move-song select), then "Save" calls `savePlaylists(toSaveGroups(state))` and shows the summary.

- [ ] **Step 1: Write the failing tests**

`apps/desktop/tests/renderer/Library.test.tsx`:
```tsx
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { Library } from '../../src/renderer/screens/Library.js';

beforeEach(() => {
  (globalThis as any).window.api = {
    getLikedSongs: vi.fn(async () => [
      { id: 's1', title: '晴天', artist: '周杰伦' },
      { id: 's2', title: 'Puppets', artist: 'Metallica' },
    ]),
    classify: vi.fn(async () => [{ bucket: 'Pop', songs: [{ id: 's1', title: '晴天', artist: '周杰伦' }] }]),
  };
});

describe('Library', () => {
  it('loads songs, selects one, and classifies', async () => {
    const onClassified = vi.fn();
    render(<Library onClassified={onClassified} />);
    await waitFor(() => expect(screen.getByText('晴天')).toBeDefined());
    fireEvent.click(screen.getByLabelText('select 晴天'));
    fireEvent.click(screen.getByText(/Organize selected/));
    await waitFor(() => expect(onClassified).toHaveBeenCalledWith([
      { bucket: 'Pop', songs: [{ id: 's1', title: '晴天', artist: '周杰伦' }] },
    ]));
    expect((window.api.classify as any)).toHaveBeenCalledWith(['s1']);
  });
});
```

`apps/desktop/tests/renderer/TidyAndSave.test.tsx`:
```tsx
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { TidyAndSave } from '../../src/renderer/screens/TidyAndSave.js';

beforeEach(() => {
  (globalThis as any).window.api = {
    savePlaylists: vi.fn(async (groups) => groups.map((g: any) => ({ name: g.name, playlistId: 'p', added: g.songIds.length }))),
  };
});

describe('TidyAndSave', () => {
  it('saves included buckets as playlists', async () => {
    render(<TidyAndSave classified={[{ bucket: 'Pop', songs: [{ id: 's1', title: 'a', artist: 'x' }] }]} onDone={() => {}} />);
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(window.api.savePlaylists).toHaveBeenCalledWith([{ name: 'Pop', songIds: ['s1'] }]));
    await waitFor(() => expect(screen.getByText(/Created/)).toBeDefined());
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npm --workspace apps/desktop run test -- Library TidyAndSave`
Expected: FAIL - modules not found.

- [ ] **Step 3: Implement Library**

`apps/desktop/src/renderer/screens/Library.tsx`:
```tsx
import React, { useEffect, useMemo, useState } from 'react';
import type { SongRow, ClassifiedBucket } from '../../shared/types.js';

export function Library({ onClassified }: { onClassified: (c: ClassifiedBucket[]) => void }): React.JSX.Element {
  const [songs, setSongs] = useState<SongRow[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { window.api.getLikedSongs().then(setSongs); }, []);

  const shown = useMemo(
    () => songs.filter((s) => (s.title + s.artist).toLowerCase().includes(query.toLowerCase())),
    [songs, query],
  );

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const organize = async () => {
    setBusy(true);
    try {
      onClassified(await window.api.classify([...selected]));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <h2>Your liked songs</h2>
      <input placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
      <button onClick={() => setSelected(new Set(shown.map((s) => s.id)))}>Select all</button>
      <ul>
        {shown.map((s) => (
          <li key={s.id}>
            <label>
              <input
                type="checkbox"
                aria-label={`select ${s.title}`}
                checked={selected.has(s.id)}
                onChange={() => toggle(s.id)}
              />
              {s.title} - {s.artist}
            </label>
          </li>
        ))}
      </ul>
      <button disabled={busy || selected.size === 0} onClick={organize}>
        Organize selected ({selected.size})
      </button>
    </div>
  );
}
```

- [ ] **Step 4: Implement TidyAndSave**

`apps/desktop/src/renderer/screens/TidyAndSave.tsx`:
```tsx
import React, { useState } from 'react';
import type { ClassifiedBucket, SaveResult } from '../../shared/types.js';
import {
  initTidy, renameBucket, toggleBucket, moveSong, toSaveGroups, type TidyState,
} from '../state/tidy.js';

export function TidyAndSave(
  { classified, onDone }: { classified: ClassifiedBucket[]; onDone: () => void },
): React.JSX.Element {
  const [state, setState] = useState<TidyState>(() => initTidy(classified));
  const [results, setResults] = useState<SaveResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const bucketIds = state.map((b) => b.id);

  const save = async () => {
    setBusy(true);
    try {
      setResults(await window.api.savePlaylists(toSaveGroups(state)));
    } finally {
      setBusy(false);
    }
  };

  if (results) {
    return (
      <div>
        <h2>Done</h2>
        <ul>{results.map((r) => <li key={r.name}>Created "{r.name}" - {r.added} songs</li>)}</ul>
        <button onClick={onDone}>Back to library</button>
      </div>
    );
  }

  return (
    <div>
      <h2>Review genre groups</h2>
      {state.map((b) => (
        <section key={b.id}>
          <label>
            <input type="checkbox" checked={b.included} onChange={() => setState(toggleBucket(state, b.id))} />
            <input
              aria-label={`name ${b.id}`}
              value={b.name}
              onChange={(e) => setState(renameBucket(state, b.id, e.target.value))}
            />
            ({b.songs.length})
          </label>
          <ul>
            {b.songs.map((s) => (
              <li key={s.id}>
                {s.title} - {s.artist}{' '}
                <select
                  aria-label={`move ${s.title}`}
                  value={b.id}
                  onChange={(e) => setState(moveSong(state, s.id, b.id, e.target.value))}
                >
                  {bucketIds.map((id) => <option key={id} value={id}>{id}</option>)}
                </select>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <button disabled={busy} onClick={save}>Save</button>
    </div>
  );
}
```

- [ ] **Step 5: Run tests + typecheck**

Run: `npm --workspace apps/desktop run test` (all desktop tests PASS) and `npm --workspace apps/desktop run typecheck` (clean - App.tsx now resolves all screen imports).

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(desktop): add library selection and tidy/save screens"
```

---

### Task 10: Packaging, launch verification, and README

**Files:**
- Create: `apps/desktop/electron-builder.yml`, `apps/desktop/README.md`
- Modify: `apps/desktop/package.json` (add `dist` script + `build` config reference)

**Interfaces:**
- Consumes: everything.
- Produces: a build config that produces a Windows installer; documentation for running and packaging the app.

- [ ] **Step 1: Add electron-builder config**

`apps/desktop/electron-builder.yml`:
```yaml
appId: com.playlistgenerator.desktop
productName: NetEase Playlist Organizer
directories:
  output: release
files:
  - out/**/*
  - package.json
win:
  target: nsis
```

Add scripts to `apps/desktop/package.json`:
```json
"dist": "electron-vite build && electron-builder --win --config electron-builder.yml"
```
Ensure `NeteaseCloudMusicApi` is a real (non-optional) `dependency` of `apps/desktop` for packaging so it is bundled into the installed app (the CLI keeps it optional; the desktop app ships it). Run `npm install` to pull it into the desktop workspace.

- [ ] **Step 2: Build the renderer/main bundle**

Run: `npm --workspace apps/desktop run build`
Expected: `electron-vite build` completes, producing `apps/desktop/out/{main,preload,renderer}`.

- [ ] **Step 3: Launch verification (manual checklist, record results in report)**

Run: `npm --workspace apps/desktop run dev`, then verify and note each in the report:
1. Window opens titled "NetEase Playlist Organizer".
2. Settings accepts and persists a Last.fm key (reopen app - key still there).
3. Login screen shows a QR image (real NetEase account needed to complete login; if unavailable, note it).
4. If logged in: liked songs load; selecting songs + Organize shows genre buckets; Save reports created playlists.

(Full login-to-save requires a real account + the optional package installed; automate what is unit-testable and document the manual path.)

- [ ] **Step 4: Write the app README**

`apps/desktop/README.md`:
```markdown
# NetEase Playlist Organizer (Desktop)

Log into NetEase Cloud Music, pick from your liked songs, auto-split them by
genre, tidy the groups, and save each as a new playlist in your account.

## Develop
- `npm install` (from the monorepo root)
- `npm --workspace apps/desktop run dev` - launches the app with hot reload

## First run
1. Open **Settings**, paste a free Last.fm API key (last.fm/api/account/create).
2. On the Login screen, scan the QR with the NetEase mobile app.
3. Pick songs -> **Organize selected** -> review/rename genre groups -> **Save**.

Genre comes from MusicBrainz + Last.fm. Tracks with no match land in
**Unclassified** - drag them into the right group before saving, or save it
as its own playlist. Saving only creates new playlists; your liked songs are
never modified.

## Package a Windows installer
- `npm --workspace apps/desktop run dist` -> `apps/desktop/release/`

## Tests
- `npm --workspace apps/desktop run test`
- `npm --workspace apps/desktop run typecheck`
```

- [ ] **Step 5: Full monorepo verification**

Run from root: `npm test` (all packages green) and `npm run typecheck` (clean across engine, cli, desktop).

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(desktop): add packaging config and README"
```

---

## Self-Review

**Spec coverage:**
- Monorepo sharing the engine -> Task 1. ✓
- Electron app, React renderer, secure IPC boundary -> Tasks 2, 6 (contextIsolation/no nodeIntegration in Task 2's main; typed preload bridge in Task 6). ✓
- QR login, session cached -> Tasks 3 (session store), 4 (QR module), 6 (persist on confirm, revalidate via getSession). ✓
- Load liked songs -> Task 5 (services) + Task 9 (Library). ✓
- Auto-split via existing engine -> Task 5 (classify uses `makeGenreEngine`) + Task 6 (context wires the real engine). ✓
- Tidy: rename/exclude/move songs, Unclassified first-class -> Task 7 (reducer) + Task 9 (TidyAndSave UI). ✓
- Save one playlist per bucket, non-destructive -> Task 5 (`savePlaylists` uses `createPlaylist`+`setPlaylistTracks`, never touches liked songs). ✓
- Last.fm key in Settings, stored locally -> Task 3 (store) + Task 6 (getLastfmKey/setLastfmKey) + Task 7 (Settings UI). ✓
- Storage in userData, not repo/bundle -> Task 3 (dir param) + Task 6 (`app.getPath('userData')`). ✓
- Packaging to a Windows installer -> Task 10. ✓
- Engine's 46 tests stay green -> Task 1 Step 6. ✓

**Placeholder scan:** No TBD/TODO. Task 7 intentionally uses temporary minimal screen components that Tasks 8-9 replace; this is called out explicitly and each screen has full code by Task 9. No code step lacks its code.

**Type consistency:** `SongRow`, `ClassifiedBucket`, `SaveGroup`, `SaveResult` defined once in `shared/types.ts` (Task 5) and reused by services, IPC, and all renderer screens. `QrCheck` defined in `netease-qr.ts` (Task 4), reused by app-context and `DesktopApi` (Task 6). `DesktopApi` (Task 6) matches the preload bridge and every `window.api.*` call in Tasks 7-9. Tidy reducer functions (Task 7) consumed by `TidyAndSave` (Task 9) with matching signatures. `makeServices` deps `{ adapter, engine }` (Task 5) supplied by `makeAppContext` (Task 6).

**Known deferred items (documented, not gaps):** engine's ~1 req/s throttle still cache-based (inherited); full login-to-save path is manually verified (documented checklist in Task 10) since it needs a real account and the optional package.
