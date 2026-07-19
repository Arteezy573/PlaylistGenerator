# Playlist Generator - Design

**Date:** 2026-07-19
**Status:** Approved design, pending implementation plan

## Purpose

A tool that classifies a user's saved music from streaming services into
genre-based playlists. The user's library spans multiple regions (China,
Japan, Korea, US, and others), so genre coverage across a broad, multilingual
catalog is a primary concern.

## Goals

- Read a user's saved/liked tracks from a music service.
- Determine a canonical genre for each track using external metadata, with a
  deterministic fallback chain.
- Group tracks into a small set of broad genre playlists (~12).
- Write those playlists back into the source service, idempotently.
- Keep the core logic service-agnostic; support new services via thin adapters.

## Non-Goals

- No machine-learning or LLM-based genre inference (kept deterministic).
- No region-based genre splitting in v1 (all pop folds into `Pop`, etc.).
- No cross-service migration (reading from one service, writing to another) in
  v1. Each run targets a single service.
- No web UI in v1 (CLI only). Stack choice keeps this option open later.

## Key Decisions

| Decision | Choice |
|---|---|
| Stack | TypeScript / Node |
| Architecture | Agnostic core + per-service adapters |
| First adapters | NetEase Cloud Music, QQ Music |
| Genre source | MusicBrainz (canonicalize) + Last.fm (tags) |
| Genre fallback | API tags -> service native tags -> Unclassified |
| Taxonomy | ~12 broad buckets, no region split |
| Playlist write | Idempotent diff against tool-managed playlists |

## Architecture

```
┌─────────────────────────────────────────────────────┐
│                        CLI                           │
└───────────────────────────┬─────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────┐
│                    Core Orchestrator                 │
│   readLibrary → resolveGenres → assignBuckets →      │
│   diffPlaylists → writePlaylists                     │
└───┬───────────────────────┬──────────────────────┬──┘
    │                       │                      │
┌───▼──────────┐   ┌────────▼─────────┐   ┌────────▼────────┐
│  Adapters    │   │  Genre Engine    │   │  Taxonomy       │
│ (per service)│   │ (resolution      │   │ (buckets +      │
│              │   │  chain)          │   │  tag→bucket map)│
│ NetEaseCloud │   │ 1 MusicBrainz    │   └─────────────────┘
│ QQMusic      │   │ 2 Last.fm        │
│ FileAdapter* │   │ 3 service tags   │
└──────────────┘   │ 4 Unclassified   │
                   └──────────────────┘
```

The core never references a specific service. All service interaction goes
through the `MusicServiceAdapter` interface.

### Component boundaries

- **CLI** - argument parsing, selects the target adapter, invokes the
  orchestrator, prints results / dry-run plans.
- **Core Orchestrator** - pure control flow over the pipeline stages. Depends
  only on the adapter interface, the genre engine, and the taxonomy.
- **Adapters** - implement `MusicServiceAdapter` for a concrete service. Own
  all service-specific auth, HTTP, and data mapping.
- **Genre Engine** - resolves a `Track` to a set of raw genre tags via the
  resolution chain. Depends on MusicBrainz and Last.fm clients plus the
  adapter's `getServiceTags`. No knowledge of the taxonomy buckets.
- **Taxonomy** - maps raw tags to canonical buckets. Pure data + a small
  matching function. No I/O.

## Interfaces

```ts
interface Track {
  id: string;            // service-native track id
  title: string;
  artist: string;
  album?: string;
  isrc?: string;         // if the service exposes it; best MB match key
  mbid?: string;         // filled in by the genre engine after MB lookup
  sourceService: string;
}

interface PlaylistRef {
  id: string;
  name: string;
}

interface MusicServiceAdapter {
  name: string;
  authenticate(): Promise<void>;
  getSavedTracks(): Promise<Track[]>;
  getServiceTags(track: Track): Promise<string[]>; // fallback genre source
  ensurePlaylist(name: string): Promise<PlaylistRef>;
  setPlaylistTracks(pl: PlaylistRef, trackIds: string[]): Promise<void>;
}
```

## Genre Resolution Chain

For each track, stop at the first step that yields at least one usable tag:

1. **MusicBrainz** - resolve the canonical recording. Prefer ISRC match when
   available; otherwise fuzzy match on title + artist. Records the MBID and a
   canonical artist/title (fixes CJK romanization variance).
2. **Last.fm** - fetch top tags for the resolved recording (or artist as a
   secondary) using the canonical identity from step 1.
3. **Service tags** - if steps 1-2 produce nothing usable, call the adapter's
   `getServiceTags` to use NetEase/QQ native genre/tag data.
4. **Unclassified** - if still nothing, the track is assigned to the
   `Unclassified` bucket.

"Usable" means at least one raw tag maps to a non-`Unclassified` bucket after
taxonomy normalization (a step that only returns `2010s`, `favorites`, `seen
live` counts as not usable).

### Caching & rate limits

- Every external lookup result is cached to disk, keyed by stable track
  identity (ISRC or normalized title+artist). Re-runs read from cache.
- MusicBrainz and Last.fm are called at a polite rate (~1 request/second) with
  a proper User-Agent. The cache makes repeat runs cheap and avoids hammering
  the services.

## Taxonomy

~12 canonical buckets (v1):

```
Pop, Rock, Hip-Hop, R&B, Electronic, Folk,
Jazz, Classical, Metal, Country, Soundtrack, Unclassified
```

- A `taxonomy` module holds a map from many raw tags to a single bucket, e.g.
  `mandopop -> Pop`, `city pop -> Pop`, `k-pop -> Pop`, `j-rock -> Rock`,
  `synthwave -> Electronic`, `ost -> Soundtrack`.
- When a track has multiple matching tags, the highest-weighted matching tag
  wins (Last.fm tags carry a count/weight; taxonomy entries may also carry a
  priority for ties).
- Region is intentionally folded away in v1: Asian pop genres map into `Pop`,
  Asian rock into `Rock`. The map is the single place to change this later if a
  region split is desired.
- The taxonomy file is designed to be edited by hand as the user refines
  results.

## Playlist Writing

- The tool manages a namespaced set of playlists, prefixed (e.g. `[Auto] Pop`)
  so it never touches the user's hand-made playlists.
- Writing is idempotent: compute desired `bucket -> trackIds`, read the current
  contents of each managed playlist, and apply only the add/remove deltas.
  Re-running produces no duplicates and reflects library changes.
- `--dry-run` prints the full plan (per bucket: tracks added/removed, counts,
  and the resolution source for each track) without modifying the account.

## Auth & Adapters

- **NetEase Cloud Music** - cookie-based login (QR-code flow or an existing
  cookie), using the established unofficial API surface. Cookie cached locally.
- **QQ Music** - cookie/QR login likewise, unofficial API surface.
- Both are reverse-engineered/unofficial APIs. This is acceptable for personal
  library management but can break when the services change. The adapter
  boundary isolates that risk from the rest of the system.
- Credentials/cookies are stored in a local, gitignored config directory and
  are never committed.

## Testing

- **Core, genre engine, taxonomy** - unit tested against fixtures (recorded
  MusicBrainz / Last.fm responses). No live network calls in tests.
- **Adapters** - a shared contract test verifies each adapter satisfies the
  `MusicServiceAdapter` interface behavior against mocked HTTP.
- **FileAdapter** - a CSV/JSON in-and-out adapter used as a dev/test harness so
  the full pipeline can run offline (including in CI) without hitting the
  Chinese services. It is a supporting tool, not a primary target.

## Risks

- **CJK match coverage**: indie/niche tracks may not exist in MusicBrainz or
  Last.fm. Mitigated by the service-tags fallback and the `Unclassified`
  bucket.
- **Unofficial API fragility**: NetEase/QQ endpoints can change without notice.
  Mitigated by the adapter boundary and contract tests; a broken adapter does
  not affect the core or other adapters.
- **Tag noise**: Last.fm tags include non-genre noise. Mitigated by the
  taxonomy's explicit allow-map (only mapped tags count as usable).
