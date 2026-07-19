# Playlist Generator

Classifies your saved/liked music into broad genre playlists. A service-agnostic
core drives adapters for NetEase Cloud Music, QQ Music, and a local file
harness used for offline testing.

## Setup

1. `npm install`
2. Create `.config/config.json`:
   ```json
   {
     "lastfmApiKey": "YOUR_LASTFM_KEY",
     "netease": { "cookie": "YOUR_COOKIE", "uid": "YOUR_UID" }
   }
   ```
   `lastfmApiKey` is required. `netease` is only required if you run the
   `netease` service. `.config/` is gitignored - never commit credentials.
3. NetEase is declared as an optional dependency, so `npm install` installs it
   automatically in most environments. If your install skips optional
   dependencies (e.g. `npm install --no-optional`, or some CI setups) or the
   optional install fails, install it manually with:
   ```
   npm install NeteaseCloudMusicApi
   ```
   The CLI will print a clear message telling you to do this if the package is
   missing at runtime.
4. Run a dry run first: `npm start -- netease --dry-run`
5. Apply: `npm start -- netease`

### Service status

- **file** - fully runnable. Reads a local JSON library and writes playlist
  files to disk; used for offline development and the E2E test.
- **netease** - fully runnable once the optional `NeteaseCloudMusicApi`
  package is installed and `.config/config.json` has a valid `netease`
  cookie/uid.
- **qqmusic** - the adapter (`src/adapters/qqmusic.ts`) is implemented and
  unit tested, but the CLI does not yet wire it to a live client. Running
  `npm start -- qqmusic` currently throws an explanatory error; wiring it up
  means providing a concrete `QQMusicClient` implementation.

## How it works

For each saved track, genre is resolved through a fallback chain:

1. **MusicBrainz** - canonicalize the track (resolve artist/title via its
   recording ID) so subsequent lookups use clean metadata.
2. **Last.fm** - fetch the track's top tags and classify them into a broad
   genre bucket.
3. **Service tags** - if Last.fm has no usable tag, fall back to whatever
   genre/tag information the source service itself provides.
4. **Unclassified** - if none of the above yield a usable tag, the track
   lands in this catch-all bucket.

Raw tags (e.g. `mandopop`, `k-pop`, `city pop`) are folded into ~12 broad,
region-agnostic buckets (`Pop`, `Rock`, `Hip-Hop`, `R&B`, `Electronic`,
`Folk`, `Jazz`, `Classical`, `Metal`, `Country`, `Soundtrack`,
`Unclassified`) - see `src/taxonomy.ts` for the full tag map.

Tracks are grouped by bucket into playlists named `[Auto] <Genre>` (e.g.
`[Auto] Pop`) and written back idempotently: existing playlists are reused,
and only the track list is replaced.

Genre lookups are cached to disk (`.cache/genre` by default), so re-running
the tool against the same library avoids redundant MusicBrainz/Last.fm calls.

### Dry run

`--dry-run` reads each target playlist's *current* contents, computes the
real difference against the desired track list, and reports truthful
`+added`/`-removed` counts per bucket - without creating playlists or writing
any changes. Always safe to run.

## Offline testing

The `file` service needs no network access or credentials:

```
npm start -- file --dry-run
npm start -- file
```

It reads `.config/library.json` - a JSON array of
`{ id, title, artist, tags? }` - and writes one playlist file per bucket
(e.g. `Auto Pop.json`) to `out/`, each containing `{ name, trackIds }`.

This is also how the project is tested end to end offline: see
`tests/e2e/pipeline.test.ts`, which drives the file adapter and genre engine
(with stubbed MusicBrainz/Last.fm clients) through the full pipeline and
asserts the resulting playlist files.

## Scripts

- `npm test` - run the test suite (vitest)
- `npm run typecheck` - type-check with `tsc --noEmit`
- `npm run build` - compile to `dist/cli.js`
