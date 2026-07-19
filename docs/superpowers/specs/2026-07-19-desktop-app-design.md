# NetEase Playlist Organizer - Desktop App Design

**Date:** 2026-07-19
**Status:** Approved design, pending implementation plan
**Builds on:** [Playlist Generator engine](2026-07-19-playlist-generator-design.md)

## Purpose

A standalone desktop application that lets a user log into NetEase Cloud Music,
pick songs from their liked-songs library, automatically split the selection
into genre groups, tidy the results, and save each group back into their NetEase
account as a named playlist. It provides the drag/select-and-organize experience
the CLI cannot, while reusing the CLI's tested genre engine unchanged.

## Goals

- A real double-click desktop app (no terminal) with an app icon and installer.
- QR-code login to NetEase (no password stored); session cached between launches.
- Load and browse the user's NetEase liked songs; multi-select a working set.
- Auto-classify the selection into genre buckets using the existing engine.
- Let the user rename buckets, deselect buckets, and move songs between buckets
  (including out of Unclassified) before saving.
- Save each chosen bucket as a new, named NetEase playlist. Non-destructive:
  liked songs are untouched; only new playlists are created.
- Reuse the existing engine with zero duplication via a monorepo.

## Non-Goals

- No LLM genre inference in v1 (Unclassified is handled by manual tidy).
- No editing/deleting of existing playlists; the app only creates new ones.
- No support for QQ Music or other services in v1 (NetEase only). The
  architecture keeps the door open via the existing adapter interface.
- No cross-device sync, accounts, or telemetry.
- No auto-classification of the entire library in one click (that is the CLI's
  job); the desktop app is selection-driven.

## Key Decisions

| Decision | Choice |
|---|---|
| Framework | Electron (Node main process runs the existing TS engine unchanged) |
| UI | React + Vite in the renderer |
| Login | NetEase QR-code login; session cached locally |
| Song source | NetEase liked songs |
| Flow | Select songs -> auto-split by genre -> tidy -> save one playlist per bucket |
| Unclassified | First-class editable bucket; manual tidy (drag songs out) |
| Repo | Monorepo (npm workspaces); shared engine package |
| Packaging | electron-builder -> Windows installer (.exe) |
| Genre source | MusicBrainz -> Last.fm (from the engine); NetEase has no per-track genre |

## Repository Restructure (Monorepo)

The current flat repo becomes an npm-workspaces monorepo so the CLI and desktop
app share one engine with no code duplication:

```
packages/
  engine/            # the reusable library (no CLI, no Electron)
    src/core/        # domain.ts, diff.ts, orchestrator.ts   (moved as-is)
    src/genre/       # cache, musicbrainz, lastfm, engine     (moved as-is)
    src/taxonomy.ts                                            (moved as-is)
    src/adapters/    # file.ts, netease.ts, qqmusic.ts        (moved as-is)
    tests/           # all existing engine/adapter tests       (moved as-is)
  cli/               # the existing CLI
    src/cli.ts, src/config.ts                                 (moved as-is)
    tests/config.test.ts
apps/
  desktop/           # NEW Electron app
    src/main/        # Electron main process (Node)
    src/preload/     # context-bridge IPC surface
    src/renderer/    # React + Vite UI
    tests/
```

- The move is mechanical (paths + import specifiers); all 46 existing tests
  must still pass after the restructure.
- `packages/engine` exports the public surface the CLI and desktop both need:
  `makeGenreEngine`, `makeNeteaseAdapter`, `run`, `makeMbClient`,
  `makeLastfmClient`, `makeFileCache`, taxonomy, and domain types.
- The desktop app depends on `@playlist-generator/engine` via the workspace.

## Architecture

Electron's two processes map onto the existing clean boundary:

```
┌─────────────────────────────────────────────────────────┐
│  Renderer (React + Vite) - the window                    │
│  Login · Liked songs · Genre split/tidy · Save · Settings│
└───────────────────────────┬─────────────────────────────┘
                            │  typed IPC (contextBridge, no Node in renderer)
┌───────────────────────────▼─────────────────────────────┐
│  Main process (Node)                                     │
│  • engine: genre chain, taxonomy, orchestrator (reused)  │
│  • NetEase adapter (reused) + NEW QR-login module        │
│  • Last.fm + MusicBrainz clients (reused)                │
│  • secure local storage: session cookie + Last.fm key    │
└──────────────────────────────────────────────────────────┘
```

- The **renderer** has no network access and never sees the cookie. It calls a
  small, typed IPC API exposed via a `preload` context bridge (Node integration
  disabled, context isolation on - standard Electron security posture).
- The **main process** owns all NetEase/Last.fm/MusicBrainz calls, the session,
  and the Last.fm key, and runs the engine.

### IPC surface (main <- renderer)

```ts
interface DesktopApi {
  // Auth
  getLoginQr(): Promise<{ qrId: string; qrImageDataUrl: string }>;
  pollLoginStatus(qrId: string): Promise<
    | { status: 'pending' }
    | { status: 'scanned' }
    | { status: 'confirmed' }        // session now cached in main
    | { status: 'expired' }
  >;
  getSession(): Promise<{ loggedIn: boolean; nickname?: string }>;
  logout(): Promise<void>;

  // Library
  getLikedSongs(): Promise<SongRow[]>;      // { id, title, artist, album? }

  // Classification (reuses the engine's genre chain)
  classify(songIds: string[]): Promise<ClassifiedBucket[]>;
  // ClassifiedBucket = { bucket: Bucket; songs: SongRow[] }

  // Save
  savePlaylists(groups: SaveGroup[]): Promise<SaveResult[]>;
  // SaveGroup = { name: string; songIds: string[] }
  // SaveResult = { name: string; playlistId: string; added: number }

  // Settings
  getLastfmKey(): Promise<string | null>;
  setLastfmKey(key: string): Promise<void>;
}
```

The renderer's manual tidy (rename buckets, move songs between buckets, deselect
buckets) is pure client-side state on the `ClassifiedBucket[]`; only the final
`SaveGroup[]` crosses IPC.

## NetEase QR Login (new work)

The one genuinely new backend piece. Using the established unofficial endpoints:

1. `login/qr/key` -> unique key.
2. `login/qr/create` (with key) -> QR image (data URL) shown in the renderer.
3. Poll `login/qr/check` (with key): 800 = expired, 801 = waiting, 802 = scanned
   (awaiting confirm), 803 = confirmed (returns the auth cookie).
4. On 803, persist the cookie to secure local storage; derive `uid`/`nickname`
   from `login/status` or `user/account`.
5. On next launch, load the cached cookie and validate it (a lightweight
   authenticated call); if invalid/expired, fall back to the QR flow.

The existing `makeNeteaseAdapter` is then constructed with the cached
`{ cookie, uid }` and drives all library/playlist operations.

## Screens & Flow

1. **Login** - QR image; live status ("waiting -> scanned -> confirmed"); auto
   advances on confirm. Skipped when a valid cached session exists.
2. **Liked songs** - virtualized list (libraries can be large), search box,
   checkboxes, select-all. "Organize selected (N)" advances.
3. **Genre split & tidy** - selected songs auto-grouped into buckets. Each
   bucket: editable name (default = genre), song count, checkbox to include.
   Songs can be dragged between buckets to correct classification. Unclassified
   is an ordinary bucket here. "Save selected buckets" advances.
4. **Save** - creates one NetEase playlist per included bucket, then shows a
   summary (name -> created, N songs added), with per-bucket success/error.
5. **Settings** (reachable any time) - Last.fm API key field with a link to
   obtain one; logout.

## Genre Coverage & Unclassified

NetEase exposes no per-track genre, so genre resolves via MusicBrainz -> Last.fm.
Western/mainstream tracks resolve well; many Chinese/indie tracks will not match
and will land in **Unclassified**. This is expected and made visible rather than
hidden:

- Unclassified is a normal, editable bucket on the tidy screen.
- The user can rename it, split songs out of it into the correct genre by drag,
  or leave it as-is and save it like any other bucket.
- A future enhancement (not v1) may add the engine's optional LLM fallback to
  shrink Unclassified automatically.

Classification runs through the existing engine unchanged, including its
disk cache, so re-classifying the same songs is instant.

## Storage & Security

- Session cookie and Last.fm key live in Electron's per-user app-data directory
  (e.g. `app.getPath('userData')`), never in the repo, never bundled.
- Renderer runs with `contextIsolation: true`, `nodeIntegration: false`; all
  privileged work is behind the typed preload bridge.
- Nothing logs the cookie or key.

## Testing

- **Engine**: existing 46 tests move with the code and must stay green after the
  monorepo restructure.
- **QR login module**: unit tests against mocked `login/qr/*` endpoints covering
  the 801/802/803/800 state transitions and cookie persistence.
- **IPC handlers**: unit tests for classify/save mapping (song ids -> engine ->
  buckets -> NetEase playlist creation) with a mocked NetEase adapter; no live
  network.
- **Renderer**: component tests for the tidy screen's core interactions
  (rename bucket, move song between buckets, include/exclude bucket, resulting
  `SaveGroup[]`).
- **Packaging smoke**: `electron-builder` produces an installer; a manual
  launch checklist verifies login -> classify -> save against a real account
  (documented, not automated).

## Risks

- **Unofficial NetEase API fragility**: endpoints (incl. QR login) can change.
  Isolated behind the adapter + login module; a break there does not affect the
  engine or CLI.
- **QR/login edge cases**: expiry, network drop mid-poll, already-expired cached
  cookie. Handled by explicit status states and revalidation on launch.
- **Genre coverage for CJK tracks**: mitigated by the first-class Unclassified
  bucket and manual tidy (see above).
- **Electron app size**: larger installer due to bundled Chromium; accepted for
  the maintainability win of a single-language stack.
- **Rate limits on first large classify**: MusicBrainz/Last.fm politeness relies
  on the engine's disk cache; a first run over a large uncached selection may be
  slow. Same known follow-up as the CLI (an explicit throttle wrapper).
