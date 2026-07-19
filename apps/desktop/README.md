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

Installer packaging (NSIS build, code signing) requires a real Windows
machine with network access to download electron-builder's packaging tools;
it cannot run in a sandboxed CI/dev-container environment.

## Tests
- `npm --workspace apps/desktop run test`
- `npm --workspace apps/desktop run typecheck`
