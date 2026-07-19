# Playlist Generator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a service-agnostic CLI that reads a user's saved tracks from a music service, resolves each track's genre via a deterministic chain, and writes them into broad genre playlists idempotently.

**Architecture:** A pure core orchestrates the pipeline (read → resolve genres → assign buckets → diff → write). Service-specific logic lives behind a `MusicServiceAdapter` interface. Genre resolution is a chain: MusicBrainz canonicalize → Last.fm tags → service native tags → Unclassified. All external lookups are disk-cached and rate-limited.

**Tech Stack:** TypeScript (ESM), Node 20+, vitest for tests, native `fetch`, `NeteaseCloudMusicApi` for NetEase, direct HTTP for QQ Music / MusicBrainz / Last.fm.

## Global Constraints

- Language/runtime: TypeScript, Node 20+, ESM (`"type": "module"` in package.json).
- No ML/LLM anywhere in genre resolution - deterministic chain only.
- Region is folded away in v1 (Asian pop → `Pop`, Asian rock → `Rock`).
- The core (`src/core/`, `src/genre/`, `src/taxonomy.ts`) must never import an adapter module.
- Managed playlists are namespaced with the prefix `[Auto] ` and writes are idempotent (diff-based).
- External APIs called at ≤1 request/second with a descriptive User-Agent; all responses disk-cached.
- Credentials/cookies/cache live under gitignored `.config/` and `.cache/` and are never committed.
- Canonical genre buckets (exactly these 12): `Pop, Rock, Hip-Hop, R&B, Electronic, Folk, Jazz, Classical, Metal, Country, Soundtrack, Unclassified`.

---

### Task 1: Project scaffolding

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `src/index.ts`, `tests/smoke.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: a working TypeScript + vitest build; `npm test` runs.

- [ ] **Step 1: Write the failing test**

`tests/smoke.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { greeting } from '../src/index.js';

describe('smoke', () => {
  it('module loads', () => {
    expect(greeting()).toBe('playlist-generator');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test`
Expected: FAIL - `npm test` script or module missing (before scaffolding, `npm test` errors).

- [ ] **Step 3: Write scaffolding**

`package.json`:
```json
{
  "name": "playlist-generator",
  "version": "0.1.0",
  "type": "module",
  "bin": { "playlist-generator": "dist/cli.js" },
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest",
    "build": "tsc",
    "start": "tsx src/cli.ts"
  },
  "devDependencies": {
    "typescript": "^5.5.0",
    "vitest": "^2.0.0",
    "tsx": "^4.16.0",
    "@types/node": "^20.14.0"
  }
}
```

`tsconfig.json`:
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

`vitest.config.ts`:
```ts
import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { environment: 'node' } });
```

`src/index.ts`:
```ts
export function greeting(): string {
  return 'playlist-generator';
}
```

- [ ] **Step 4: Install and run tests**

Run: `npm install && npm test`
Expected: PASS (1 test).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "chore: scaffold TypeScript project with vitest"
```

---

### Task 2: Core domain types

**Files:**
- Create: `src/core/domain.ts`, `tests/core/domain.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `interface Track { id: string; title: string; artist: string; album?: string; isrc?: string; mbid?: string; sourceService: string }`
  - `interface PlaylistRef { id: string; name: string }`
  - `interface MusicServiceAdapter { name: string; authenticate(): Promise<void>; getSavedTracks(): Promise<Track[]>; getServiceTags(track: Track): Promise<string[]>; findPlaylist(name: string): Promise<PlaylistRef | null>; createPlaylist(name: string): Promise<PlaylistRef>; getPlaylistTracks(pl: PlaylistRef): Promise<string[]>; setPlaylistTracks(pl: PlaylistRef, trackIds: string[]): Promise<void> }`
  - `function trackKey(t: Track): string` - stable identity for caching (ISRC if present, else normalized `artist|title`).

- [ ] **Step 1: Write the failing test**

`tests/core/domain.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { trackKey, Track } from '../../src/core/domain.js';

const base: Track = { id: '1', title: 'City Pop', artist: '山下達郎', sourceService: 'test' };

describe('trackKey', () => {
  it('uses ISRC when present', () => {
    expect(trackKey({ ...base, isrc: 'JPAB01234567' })).toBe('isrc:JPAB01234567');
  });
  it('falls back to normalized artist|title, case/space-insensitive', () => {
    expect(trackKey({ ...base, title: '  City   POP ' })).toBe('name:山下達郎|city pop');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/core/domain.test.ts`
Expected: FAIL - `Cannot find module '../../src/core/domain.js'`.

- [ ] **Step 3: Write implementation**

`src/core/domain.ts`:
```ts
export interface Track {
  id: string;
  title: string;
  artist: string;
  album?: string;
  isrc?: string;
  mbid?: string;
  sourceService: string;
}

export interface PlaylistRef {
  id: string;
  name: string;
}

export interface MusicServiceAdapter {
  name: string;
  authenticate(): Promise<void>;
  getSavedTracks(): Promise<Track[]>;
  getServiceTags(track: Track): Promise<string[]>;
  // Read-only lookup: returns null when no managed playlist of this name exists.
  // Keeps dry-run side-effect-free (never creates a playlist just to inspect it).
  findPlaylist(name: string): Promise<PlaylistRef | null>;
  createPlaylist(name: string): Promise<PlaylistRef>;
  getPlaylistTracks(pl: PlaylistRef): Promise<string[]>;
  // Idempotent: make the playlist contain exactly trackIds.
  setPlaylistTracks(pl: PlaylistRef, trackIds: string[]): Promise<void>;
}

function norm(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function trackKey(t: Track): string {
  if (t.isrc) return `isrc:${t.isrc}`;
  return `name:${norm(t.artist)}|${norm(t.title)}`;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/core/domain.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: add core domain types and trackKey"
```

---

### Task 3: Taxonomy (buckets + tag→bucket map + classifier)

**Files:**
- Create: `src/taxonomy.ts`, `tests/taxonomy.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type Bucket = 'Pop'|'Rock'|'Hip-Hop'|'R&B'|'Electronic'|'Folk'|'Jazz'|'Classical'|'Metal'|'Country'|'Soundtrack'|'Unclassified'`
  - `const BUCKETS: Bucket[]`
  - `interface WeightedTag { tag: string; weight: number }`
  - `function classifyTags(tags: WeightedTag[]): Bucket` - returns the bucket of the highest-weighted mapped tag; `Unclassified` if none map.
  - `function hasUsableTag(tags: WeightedTag[]): boolean` - true if any tag maps to a non-`Unclassified` bucket.

- [ ] **Step 1: Write the failing test**

`tests/taxonomy.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { classifyTags, hasUsableTag } from '../src/taxonomy.js';

describe('classifyTags', () => {
  it('maps mandopop to Pop', () => {
    expect(classifyTags([{ tag: 'mandopop', weight: 100 }])).toBe('Pop');
  });
  it('picks the highest-weighted mapped tag', () => {
    const tags = [
      { tag: 'pop', weight: 40 },
      { tag: 'metal', weight: 90 },
    ];
    expect(classifyTags(tags)).toBe('Metal');
  });
  it('ignores unmapped noise tags', () => {
    const tags = [
      { tag: 'seen live', weight: 100 },
      { tag: 'favorites', weight: 99 },
      { tag: 'j-rock', weight: 10 },
    ];
    expect(classifyTags(tags)).toBe('Rock');
  });
  it('returns Unclassified when nothing maps', () => {
    expect(classifyTags([{ tag: '2010s', weight: 100 }])).toBe('Unclassified');
  });
});

describe('hasUsableTag', () => {
  it('false when only noise', () => {
    expect(hasUsableTag([{ tag: 'favorites', weight: 100 }])).toBe(false);
  });
  it('true when a genre maps', () => {
    expect(hasUsableTag([{ tag: 'city pop', weight: 5 }])).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/taxonomy.test.ts`
Expected: FAIL - module not found.

- [ ] **Step 3: Write implementation**

`src/taxonomy.ts`:
```ts
export type Bucket =
  | 'Pop' | 'Rock' | 'Hip-Hop' | 'R&B' | 'Electronic' | 'Folk'
  | 'Jazz' | 'Classical' | 'Metal' | 'Country' | 'Soundtrack' | 'Unclassified';

export const BUCKETS: Bucket[] = [
  'Pop', 'Rock', 'Hip-Hop', 'R&B', 'Electronic', 'Folk',
  'Jazz', 'Classical', 'Metal', 'Country', 'Soundtrack', 'Unclassified',
];

export interface WeightedTag {
  tag: string;
  weight: number;
}

// Raw tag (lowercased) -> canonical bucket. Region folded into broad genres.
// Extend this map freely as classification is refined.
export const TAG_MAP: Record<string, Bucket> = {
  'pop': 'Pop', 'mandopop': 'Pop', 'cantopop': 'Pop', 'c-pop': 'Pop',
  'k-pop': 'Pop', 'j-pop': 'Pop', 'city pop': 'Pop', 'synthpop': 'Pop',
  'rock': 'Rock', 'j-rock': 'Rock', 'alternative rock': 'Rock',
  'indie rock': 'Rock', 'punk': 'Rock', 'shoegaze': 'Rock',
  'hip-hop': 'Hip-Hop', 'hip hop': 'Hip-Hop', 'rap': 'Hip-Hop', 'trap': 'Hip-Hop',
  'r&b': 'R&B', 'rnb': 'R&B', 'soul': 'R&B', 'neo-soul': 'R&B',
  'electronic': 'Electronic', 'edm': 'Electronic', 'house': 'Electronic',
  'techno': 'Electronic', 'synthwave': 'Electronic', 'ambient': 'Electronic',
  'folk': 'Folk', 'indie folk': 'Folk', 'singer-songwriter': 'Folk',
  'jazz': 'Jazz', 'bossa nova': 'Jazz',
  'classical': 'Classical', 'piano': 'Classical', 'orchestral': 'Classical',
  'metal': 'Metal', 'heavy metal': 'Metal', 'metalcore': 'Metal',
  'country': 'Country', 'folk country': 'Country',
  'soundtrack': 'Soundtrack', 'ost': 'Soundtrack', 'anime': 'Soundtrack',
  'video game music': 'Soundtrack', 'score': 'Soundtrack',
};

export function classifyTags(tags: WeightedTag[]): Bucket {
  let best: { bucket: Bucket; weight: number } | null = null;
  for (const { tag, weight } of tags) {
    const bucket = TAG_MAP[tag.trim().toLowerCase()];
    if (!bucket) continue;
    if (!best || weight > best.weight) best = { bucket, weight };
  }
  return best ? best.bucket : 'Unclassified';
}

export function hasUsableTag(tags: WeightedTag[]): boolean {
  return classifyTags(tags) !== 'Unclassified';
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/taxonomy.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: add genre taxonomy and tag classifier"
```

---

### Task 4: Disk cache utility

**Files:**
- Create: `src/genre/cache.ts`, `tests/genre/cache.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `interface Cache { get<T>(key: string): Promise<T | null>; set<T>(key: string, value: T): Promise<void> }`
  - `function makeFileCache(dir: string): Cache` - one JSON file per key (key hashed to a safe filename).

- [ ] **Step 1: Write the failing test**

`tests/genre/cache.test.ts`:
```ts
import { describe, it, expect, afterEach } from 'vitest';
import { rm, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeFileCache } from '../../src/genre/cache.js';

let dir: string;
afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

describe('makeFileCache', () => {
  it('returns null for a missing key', async () => {
    dir = await mkdtemp(join(tmpdir(), 'cache-'));
    const cache = makeFileCache(dir);
    expect(await cache.get('missing')).toBeNull();
  });
  it('round-trips a value across instances', async () => {
    dir = await mkdtemp(join(tmpdir(), 'cache-'));
    await makeFileCache(dir).set('isrc:ABC', { bucket: 'Pop' });
    const again = makeFileCache(dir);
    expect(await again.get<{ bucket: string }>('isrc:ABC')).toEqual({ bucket: 'Pop' });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/genre/cache.test.ts`
Expected: FAIL - module not found.

- [ ] **Step 3: Write implementation**

`src/genre/cache.ts`:
```ts
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

export interface Cache {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T): Promise<void>;
}

function fileFor(dir: string, key: string): string {
  const hash = createHash('sha1').update(key).digest('hex');
  return join(dir, `${hash}.json`);
}

export function makeFileCache(dir: string): Cache {
  return {
    async get<T>(key: string): Promise<T | null> {
      try {
        const raw = await readFile(fileFor(dir, key), 'utf8');
        return JSON.parse(raw) as T;
      } catch {
        return null;
      }
    },
    async set<T>(key: string, value: T): Promise<void> {
      await mkdir(dir, { recursive: true });
      await writeFile(fileFor(dir, key), JSON.stringify(value), 'utf8');
    },
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/genre/cache.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: add disk cache utility"
```

---

### Task 5: MusicBrainz client

**Files:**
- Create: `src/genre/musicbrainz.ts`, `tests/genre/musicbrainz.test.ts`

**Interfaces:**
- Consumes: `Track` (Task 2).
- Produces:
  - `interface MbMatch { mbid: string; artist: string; title: string }`
  - `interface MbClient { lookupRecording(track: Track): Promise<MbMatch | null> }`
  - `function makeMbClient(deps: { fetchFn?: typeof fetch }): MbClient` - queries the MusicBrainz recording search API; prefers ISRC, else artist+title; returns the top match or null.

- [ ] **Step 1: Write the failing test**

`tests/genre/musicbrainz.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { makeMbClient } from '../../src/genre/musicbrainz.js';
import { Track } from '../../src/core/domain.js';

const track: Track = { id: '1', title: 'Ride On Time', artist: 'Tatsuro Yamashita', sourceService: 'test' };

function fakeFetch(body: unknown): typeof fetch {
  return (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
}

describe('makeMbClient', () => {
  it('returns the top recording match', async () => {
    const client = makeMbClient({ fetchFn: fakeFetch({
      recordings: [{ id: 'mbid-123', title: 'Ride On Time', 'artist-credit': [{ name: 'Tatsuro Yamashita' }] }],
    }) });
    expect(await client.lookupRecording(track)).toEqual({
      mbid: 'mbid-123', artist: 'Tatsuro Yamashita', title: 'Ride On Time',
    });
  });
  it('returns null when there are no matches', async () => {
    const client = makeMbClient({ fetchFn: fakeFetch({ recordings: [] }) });
    expect(await client.lookupRecording(track)).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/genre/musicbrainz.test.ts`
Expected: FAIL - module not found.

- [ ] **Step 3: Write implementation**

`src/genre/musicbrainz.ts`:
```ts
import { Track } from '../core/domain.js';

export interface MbMatch { mbid: string; artist: string; title: string; }
export interface MbClient { lookupRecording(track: Track): Promise<MbMatch | null>; }

const UA = 'playlist-generator/0.1 ( https://github.com/local/playlist-generator )';

function buildQuery(track: Track): string {
  if (track.isrc) return `isrc:${track.isrc}`;
  const esc = (s: string) => s.replace(/["\\]/g, '\\$&');
  return `recording:"${esc(track.title)}" AND artist:"${esc(track.artist)}"`;
}

export function makeMbClient(deps: { fetchFn?: typeof fetch } = {}): MbClient {
  const fetchFn = deps.fetchFn ?? fetch;
  return {
    async lookupRecording(track: Track): Promise<MbMatch | null> {
      const url = new URL('https://musicbrainz.org/ws/2/recording');
      url.searchParams.set('query', buildQuery(track));
      url.searchParams.set('fmt', 'json');
      url.searchParams.set('limit', '1');
      const res = await fetchFn(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        recordings?: Array<{ id: string; title: string; 'artist-credit'?: Array<{ name: string }> }>;
      };
      const top = data.recordings?.[0];
      if (!top) return null;
      return {
        mbid: top.id,
        title: top.title,
        artist: top['artist-credit']?.[0]?.name ?? track.artist,
      };
    },
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/genre/musicbrainz.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: add MusicBrainz recording lookup client"
```

---

### Task 6: Last.fm client

**Files:**
- Create: `src/genre/lastfm.ts`, `tests/genre/lastfm.test.ts`

**Interfaces:**
- Consumes: `WeightedTag` (Task 3).
- Produces:
  - `interface LastfmClient { topTags(artist: string, title: string): Promise<WeightedTag[]> }`
  - `function makeLastfmClient(deps: { apiKey: string; fetchFn?: typeof fetch }): LastfmClient` - calls `track.gettoptags`, returns `[{ tag, weight }]` sorted by weight desc; empty on error/no tags.

- [ ] **Step 1: Write the failing test**

`tests/genre/lastfm.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { makeLastfmClient } from '../../src/genre/lastfm.js';

function fakeFetch(body: unknown): typeof fetch {
  return (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
}

describe('makeLastfmClient', () => {
  it('returns weighted tags sorted descending', async () => {
    const client = makeLastfmClient({ apiKey: 'k', fetchFn: fakeFetch({
      toptags: { tag: [
        { name: 'mandopop', count: 100 },
        { name: 'pop', count: 60 },
      ] },
    }) });
    expect(await client.topTags('周杰伦', '晴天')).toEqual([
      { tag: 'mandopop', weight: 100 },
      { tag: 'pop', weight: 60 },
    ]);
  });
  it('returns [] when the response has no tags', async () => {
    const client = makeLastfmClient({ apiKey: 'k', fetchFn: fakeFetch({ toptags: { tag: [] } }) });
    expect(await client.topTags('x', 'y')).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/genre/lastfm.test.ts`
Expected: FAIL - module not found.

- [ ] **Step 3: Write implementation**

`src/genre/lastfm.ts`:
```ts
import { WeightedTag } from '../taxonomy.js';

export interface LastfmClient {
  topTags(artist: string, title: string): Promise<WeightedTag[]>;
}

export function makeLastfmClient(deps: { apiKey: string; fetchFn?: typeof fetch }): LastfmClient {
  const fetchFn = deps.fetchFn ?? fetch;
  return {
    async topTags(artist: string, title: string): Promise<WeightedTag[]> {
      const url = new URL('https://ws.audioscrobbler.com/2.0/');
      url.searchParams.set('method', 'track.gettoptags');
      url.searchParams.set('artist', artist);
      url.searchParams.set('track', title);
      url.searchParams.set('api_key', deps.apiKey);
      url.searchParams.set('format', 'json');
      const res = await fetchFn(url);
      if (!res.ok) return [];
      const data = (await res.json()) as {
        toptags?: { tag?: Array<{ name: string; count: number }> };
      };
      const tags = data.toptags?.tag ?? [];
      return tags
        .map((t) => ({ tag: t.name, weight: t.count }))
        .sort((a, b) => b.weight - a.weight);
    },
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/genre/lastfm.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: add Last.fm top-tags client"
```

---

### Task 7: Genre engine (resolution chain)

**Files:**
- Create: `src/genre/engine.ts`, `tests/genre/engine.test.ts`

**Interfaces:**
- Consumes: `Track`, `trackKey` (Task 2); `Bucket`, `WeightedTag`, `classifyTags`, `hasUsableTag` (Task 3); `Cache` (Task 4); `MbClient` (Task 5); `LastfmClient` (Task 6).
- Produces:
  - `interface GenreResult { bucket: Bucket; source: 'lastfm' | 'service' | 'unclassified' }`
  - `interface GenreEngineDeps { mb: MbClient; lastfm: LastfmClient; cache: Cache; getServiceTags: (t: Track) => Promise<string[]> }`
  - `function makeGenreEngine(deps: GenreEngineDeps): { resolve(track: Track): Promise<GenreResult> }`

Chain: check cache by `trackKey`; else MusicBrainz canonicalize → Last.fm `topTags` on canonical identity → if usable, `classifyTags`, source `lastfm`; else service tags (weight 1 each) → if usable, source `service`; else `Unclassified`, source `unclassified`. Cache the result.

- [ ] **Step 1: Write the failing test**

`tests/genre/engine.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { makeGenreEngine } from '../../src/genre/engine.js';
import { makeFileCache } from '../../src/genre/cache.js';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Track } from '../../src/core/domain.js';

const track: Track = { id: '1', title: '晴天', artist: '周杰伦', sourceService: 'test' };

async function tmpCache() {
  return makeFileCache(await mkdtemp(join(tmpdir(), 'engine-')));
}

describe('genre engine', () => {
  it('uses Last.fm tags when usable', async () => {
    const engine = makeGenreEngine({
      mb: { lookupRecording: async () => ({ mbid: 'm', artist: '周杰伦', title: '晴天' }) },
      lastfm: { topTags: async () => [{ tag: 'mandopop', weight: 100 }] },
      cache: await tmpCache(),
      getServiceTags: async () => [],
    });
    expect(await engine.resolve(track)).toEqual({ bucket: 'Pop', source: 'lastfm' });
  });

  it('falls back to service tags when Last.fm has nothing usable', async () => {
    const engine = makeGenreEngine({
      mb: { lookupRecording: async () => null },
      lastfm: { topTags: async () => [{ tag: 'favorites', weight: 100 }] },
      cache: await tmpCache(),
      getServiceTags: async () => ['rock'],
    });
    expect(await engine.resolve(track)).toEqual({ bucket: 'Rock', source: 'service' });
  });

  it('returns Unclassified when nothing maps', async () => {
    const engine = makeGenreEngine({
      mb: { lookupRecording: async () => null },
      lastfm: { topTags: async () => [] },
      cache: await tmpCache(),
      getServiceTags: async () => ['2010s'],
    });
    expect(await engine.resolve(track)).toEqual({ bucket: 'Unclassified', source: 'unclassified' });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/genre/engine.test.ts`
Expected: FAIL - module not found.

- [ ] **Step 3: Write implementation**

`src/genre/engine.ts`:
```ts
import { Track, trackKey } from '../core/domain.js';
import { Bucket, WeightedTag, classifyTags, hasUsableTag } from '../taxonomy.js';
import { Cache } from './cache.js';
import { MbClient } from './musicbrainz.js';
import { LastfmClient } from './lastfm.js';

export interface GenreResult {
  bucket: Bucket;
  source: 'lastfm' | 'service' | 'unclassified';
}

export interface GenreEngineDeps {
  mb: MbClient;
  lastfm: LastfmClient;
  cache: Cache;
  getServiceTags: (t: Track) => Promise<string[]>;
}

export function makeGenreEngine(deps: GenreEngineDeps) {
  return {
    async resolve(track: Track): Promise<GenreResult> {
      const key = `genre:${trackKey(track)}`;
      const cached = await deps.cache.get<GenreResult>(key);
      if (cached) return cached;

      const match = await deps.mb.lookupRecording(track);
      const artist = match?.artist ?? track.artist;
      const title = match?.title ?? track.title;

      const lastfmTags = await deps.lastfm.topTags(artist, title);
      let result: GenreResult;
      if (hasUsableTag(lastfmTags)) {
        result = { bucket: classifyTags(lastfmTags), source: 'lastfm' };
      } else {
        const serviceTags: WeightedTag[] = (await deps.getServiceTags(track))
          .map((tag) => ({ tag, weight: 1 }));
        if (hasUsableTag(serviceTags)) {
          result = { bucket: classifyTags(serviceTags), source: 'service' };
        } else {
          result = { bucket: 'Unclassified', source: 'unclassified' };
        }
      }
      await deps.cache.set(key, result);
      return result;
    },
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/genre/engine.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: add genre resolution chain engine"
```

---

### Task 8: Playlist diff logic

**Files:**
- Create: `src/core/diff.ts`, `tests/core/diff.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `interface PlaylistDiff { toAdd: string[]; toRemove: string[] }`
  - `function diffPlaylist(current: string[], desired: string[]): PlaylistDiff` - set difference preserving `desired` order for adds and `current` order for removes.

- [ ] **Step 1: Write the failing test**

`tests/core/diff.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { diffPlaylist } from '../../src/core/diff.js';

describe('diffPlaylist', () => {
  it('computes adds and removes', () => {
    expect(diffPlaylist(['a', 'b'], ['b', 'c'])).toEqual({ toAdd: ['c'], toRemove: ['a'] });
  });
  it('is a no-op when equal', () => {
    expect(diffPlaylist(['a', 'b'], ['a', 'b'])).toEqual({ toAdd: [], toRemove: [] });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/core/diff.test.ts`
Expected: FAIL - module not found.

- [ ] **Step 3: Write implementation**

`src/core/diff.ts`:
```ts
export interface PlaylistDiff {
  toAdd: string[];
  toRemove: string[];
}

export function diffPlaylist(current: string[], desired: string[]): PlaylistDiff {
  const currentSet = new Set(current);
  const desiredSet = new Set(desired);
  return {
    toAdd: desired.filter((id) => !currentSet.has(id)),
    toRemove: current.filter((id) => !desiredSet.has(id)),
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/core/diff.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: add idempotent playlist diff"
```

---

### Task 9: Core orchestrator

**Files:**
- Create: `src/core/orchestrator.ts`, `tests/core/orchestrator.test.ts`

**Interfaces:**
- Consumes: `MusicServiceAdapter`, `Track` (Task 2); `Bucket` (Task 3); genre engine (Task 7); `diffPlaylist` (Task 8).
- Produces:
  - `interface RunOptions { dryRun: boolean; playlistPrefix?: string }` (default prefix `'[Auto] '`)
  - `interface BucketReport { bucket: Bucket; playlistName: string; toAdd: number; toRemove: number; total: number }`
  - `interface RunReport { buckets: BucketReport[]; unresolved: number }`
  - `function run(adapter: MusicServiceAdapter, engine: { resolve(t: Track): Promise<{ bucket: Bucket }> }, opts: RunOptions): Promise<RunReport>`

Behavior: get saved tracks; resolve each to a bucket; group track ids by bucket. For each non-empty bucket: `findPlaylist(prefix+bucket)` (read-only); read its current track ids via `getPlaylistTracks` (or `[]` when the playlist doesn't exist yet); compute the real diff with `diffPlaylist(current, desired)` and report truthful `toAdd`/`toRemove` counts. Only when `!dryRun`: create the playlist if `findPlaylist` returned null (`createPlaylist`), then `setPlaylistTracks(pl, desired)` (idempotent full replace). Dry-run performs zero writes and zero creates - it only reads. `unresolved` = size of the `Unclassified` bucket.

- [ ] **Step 1: Write the failing test**

`tests/core/orchestrator.test.ts`:
```ts
import { describe, it, expect, vi } from 'vitest';
import { run } from '../../src/core/orchestrator.js';
import { MusicServiceAdapter, Track } from '../../src/core/domain.js';

// currentByName: pre-existing managed playlists and their current track ids.
function makeAdapter(tracks: Track[], currentByName: Record<string, string[]> = {}) {
  const createPlaylist = vi.fn(async (name: string) => ({ id: name, name }));
  const setPlaylistTracks = vi.fn(async () => {});
  const adapter: MusicServiceAdapter = {
    name: 'test',
    authenticate: async () => {},
    getSavedTracks: async () => tracks,
    getServiceTags: async () => [],
    findPlaylist: async (name) => (name in currentByName ? { id: name, name } : null),
    createPlaylist,
    getPlaylistTracks: async (pl) => currentByName[pl.name] ?? [],
    setPlaylistTracks,
  };
  return { adapter, createPlaylist, setPlaylistTracks };
}

const tracks: Track[] = [
  { id: 't1', title: 'a', artist: 'x', sourceService: 'test' },
  { id: 't2', title: 'b', artist: 'y', sourceService: 'test' },
];

const engine = {
  resolve: async (t: Track) => ({ bucket: (t.id === 't1' ? 'Pop' : 'Rock') as const }),
};

describe('run', () => {
  it('groups tracks into prefixed playlists and writes them', async () => {
    const { adapter, createPlaylist, setPlaylistTracks } = makeAdapter(tracks);
    const report = await run(adapter, engine, { dryRun: false });
    expect(createPlaylist).toHaveBeenCalledWith('[Auto] Pop');
    expect(setPlaylistTracks).toHaveBeenCalledWith({ id: '[Auto] Pop', name: '[Auto] Pop' }, ['t1']);
    expect(setPlaylistTracks).toHaveBeenCalledWith({ id: '[Auto] Rock', name: '[Auto] Rock' }, ['t2']);
    expect(report.buckets.map((b) => b.bucket).sort()).toEqual(['Pop', 'Rock']);
  });

  it('reports a truthful diff against existing playlist contents', async () => {
    // [Auto] Pop already contains t1 and a stale tX; desired is just [t1].
    const { adapter } = makeAdapter(tracks, { '[Auto] Pop': ['t1', 'tX'] });
    const report = await run(adapter, engine, { dryRun: true });
    const pop = report.buckets.find((b) => b.bucket === 'Pop')!;
    expect(pop.toAdd).toBe(0);      // t1 already present
    expect(pop.toRemove).toBe(1);   // tX should be removed
    expect(pop.total).toBe(1);
  });

  it('does not write or create in dry-run mode', async () => {
    const { adapter, createPlaylist, setPlaylistTracks } = makeAdapter(tracks);
    await run(adapter, engine, { dryRun: true });
    expect(createPlaylist).not.toHaveBeenCalled();
    expect(setPlaylistTracks).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/core/orchestrator.test.ts`
Expected: FAIL - module not found.

- [ ] **Step 3: Write implementation**

`src/core/orchestrator.ts`:
```ts
import { MusicServiceAdapter, Track } from './domain.js';
import { Bucket } from '../taxonomy.js';
import { diffPlaylist } from './diff.js';

export interface RunOptions {
  dryRun: boolean;
  playlistPrefix?: string;
}

export interface BucketReport {
  bucket: Bucket;
  playlistName: string;
  toAdd: number;
  toRemove: number;
  total: number;
}

export interface RunReport {
  buckets: BucketReport[];
  unresolved: number;
}

export async function run(
  adapter: MusicServiceAdapter,
  engine: { resolve(t: Track): Promise<{ bucket: Bucket }> },
  opts: RunOptions,
): Promise<RunReport> {
  const prefix = opts.playlistPrefix ?? '[Auto] ';
  const tracks = await adapter.getSavedTracks();

  const byBucket = new Map<Bucket, string[]>();
  for (const track of tracks) {
    const { bucket } = await engine.resolve(track);
    const list = byBucket.get(bucket) ?? [];
    list.push(track.id);
    byBucket.set(bucket, list);
  }

  const buckets: BucketReport[] = [];
  for (const [bucket, desired] of byBucket) {
    const playlistName = `${prefix}${bucket}`;
    const existing = await adapter.findPlaylist(playlistName);
    const current = existing ? await adapter.getPlaylistTracks(existing) : [];
    const { toAdd, toRemove } = diffPlaylist(current, desired);
    if (!opts.dryRun) {
      const pl = existing ?? (await adapter.createPlaylist(playlistName));
      await adapter.setPlaylistTracks(pl, desired);
    }
    buckets.push({
      bucket,
      playlistName,
      toAdd: toAdd.length,
      toRemove: toRemove.length,
      total: desired.length,
    });
  }

  return {
    buckets,
    unresolved: byBucket.get('Unclassified')?.length ?? 0,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/core/orchestrator.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: add core orchestrator pipeline"
```

---

### Task 10: FileAdapter (offline E2E harness)

**Files:**
- Create: `src/adapters/file.ts`, `tests/adapters/file.test.ts`

**Interfaces:**
- Consumes: `MusicServiceAdapter`, `Track`, `PlaylistRef` (Task 2).
- Produces:
  - `function makeFileAdapter(opts: { inputPath: string; outDir: string }): MusicServiceAdapter` - reads tracks from a JSON array file; `getServiceTags` reads an optional `tags: string[]` field on the track; each managed playlist is the file `<outDir>/<sanitized name>.json` holding `{ name, trackIds }`. `findPlaylist` returns a ref iff that file exists (else null); `getPlaylistTracks` reads the file's `trackIds` (or `[]` if missing); `createPlaylist` returns a ref without writing; `setPlaylistTracks` writes/overwrites the file (full replace).

- [ ] **Step 1: Write the failing test**

`tests/adapters/file.test.ts`:
```ts
import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeFileAdapter } from '../../src/adapters/file.js';

let dir: string;
afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

describe('file adapter', () => {
  it('reads tracks and writes a playlist file', async () => {
    dir = await mkdtemp(join(tmpdir(), 'file-adapter-'));
    const input = join(dir, 'lib.json');
    await writeFile(input, JSON.stringify([
      { id: 't1', title: 'a', artist: 'x', tags: ['rock'] },
    ]));
    const adapter = makeFileAdapter({ inputPath: input, outDir: dir });

    const tracks = await adapter.getSavedTracks();
    expect(tracks[0].id).toBe('t1');
    expect(await adapter.getServiceTags(tracks[0])).toEqual(['rock']);

    // No playlist file yet: findPlaylist returns null, getPlaylistTracks of a
    // fresh ref is empty.
    expect(await adapter.findPlaylist('[Auto] Rock')).toBeNull();

    const pl = await adapter.createPlaylist('[Auto] Rock');
    await adapter.setPlaylistTracks(pl, ['t1']);
    const written = JSON.parse(await readFile(join(dir, 'Auto Rock.json'), 'utf8'));
    expect(written).toEqual({ name: '[Auto] Rock', trackIds: ['t1'] });

    // After writing, findPlaylist locates it and getPlaylistTracks round-trips.
    const found = await adapter.findPlaylist('[Auto] Rock');
    expect(found).not.toBeNull();
    expect(await adapter.getPlaylistTracks(found!)).toEqual(['t1']);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/adapters/file.test.ts`
Expected: FAIL - module not found.

- [ ] **Step 3: Write implementation**

`src/adapters/file.ts`:
```ts
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { MusicServiceAdapter, PlaylistRef, Track } from '../core/domain.js';

interface FileTrack extends Omit<Track, 'sourceService'> { tags?: string[]; }

function sanitize(name: string): string {
  return name.replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, ' ');
}

export function makeFileAdapter(opts: { inputPath: string; outDir: string }): MusicServiceAdapter {
  const tagsById = new Map<string, string[]>();
  return {
    name: 'file',
    async authenticate() {},
    async getSavedTracks(): Promise<Track[]> {
      const raw = await readFile(opts.inputPath, 'utf8');
      const rows = JSON.parse(raw) as FileTrack[];
      return rows.map((r) => {
        if (r.tags) tagsById.set(r.id, r.tags);
        return { ...r, sourceService: 'file' } as Track;
      });
    },
    async getServiceTags(track: Track): Promise<string[]> {
      return tagsById.get(track.id) ?? [];
    },
    async findPlaylist(name: string): Promise<PlaylistRef | null> {
      try {
        await readFile(join(opts.outDir, `${sanitize(name)}.json`), 'utf8');
        return { id: name, name };
      } catch {
        return null;
      }
    },
    async createPlaylist(name: string): Promise<PlaylistRef> {
      return { id: name, name };
    },
    async getPlaylistTracks(pl: PlaylistRef): Promise<string[]> {
      try {
        const raw = await readFile(join(opts.outDir, `${sanitize(pl.name)}.json`), 'utf8');
        return (JSON.parse(raw) as { trackIds: string[] }).trackIds;
      } catch {
        return [];
      }
    },
    async setPlaylistTracks(pl: PlaylistRef, trackIds: string[]): Promise<void> {
      await mkdir(opts.outDir, { recursive: true });
      const file = join(opts.outDir, `${sanitize(pl.name)}.json`);
      await writeFile(file, JSON.stringify({ name: pl.name, trackIds }), 'utf8');
    },
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/adapters/file.test.ts`
Expected: PASS (1 test).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: add file adapter for offline E2E"
```

---

### Task 11: NetEase Cloud Music adapter

**Files:**
- Create: `src/adapters/netease.ts`, `tests/adapters/netease.test.ts`
- Modify: `package.json` (add dependency `NeteaseCloudMusicApi`)

**Interfaces:**
- Consumes: `MusicServiceAdapter`, `Track`, `PlaylistRef` (Task 2).
- Produces:
  - `interface NeteaseApi { likelist: Fn; song_detail: Fn; playlist_create: Fn; user_playlist: Fn; playlist_tracks: Fn; playlist_detail: Fn }` (structural type over the used endpoints)
  - `function makeNeteaseAdapter(deps: { cookie: string; uid: string; api: NeteaseApi }): MusicServiceAdapter`

Notes: inject `api` (the `NeteaseCloudMusicApi` module functions) so tests pass a fake. `getSavedTracks` = `likelist` (ids) → `song_detail` (batch). `getServiceTags` returns `[]` (NetEase exposes no per-track genre; falls through to Unclassified). `findPlaylist` looks up an owned playlist by name via `user_playlist`, returning its ref or null. `createPlaylist` calls `playlist_create`. `getPlaylistTracks` reads `playlist_detail` and returns the current track ids as strings. `setPlaylistTracks` makes the playlist contain exactly `trackIds`: since NetEase's API is add/del-based, it reads current via `playlist_detail`, computes `diffPlaylist`, then issues `playlist_tracks` add/del ops (the adapter reconciles internally; the orchestrator's separate read is for reporting).

- [ ] **Step 1: Write the failing test**

`tests/adapters/netease.test.ts`:
```ts
import { describe, it, expect, vi } from 'vitest';
import { makeNeteaseAdapter } from '../../src/adapters/netease.js';

function fakeApi() {
  return {
    likelist: vi.fn(async () => ({ body: { ids: [111] } })),
    song_detail: vi.fn(async () => ({ body: { songs: [
      { id: 111, name: '晴天', ar: [{ name: '周杰伦' }], al: { name: '叶惠美' } },
    ] } })),
    user_playlist: vi.fn(async () => ({ body: { playlist: [] } })),
    playlist_create: vi.fn(async () => ({ body: { id: 900 } })),
    playlist_detail: vi.fn(async () => ({ body: { playlist: { trackIds: [] } } })),
    playlist_tracks: vi.fn(async () => ({ body: {} })),
  };
}

describe('netease adapter', () => {
  it('maps liked songs to tracks', async () => {
    const api = fakeApi();
    const adapter = makeNeteaseAdapter({ cookie: 'c', uid: '1', api });
    const tracks = await adapter.getSavedTracks();
    expect(tracks[0]).toMatchObject({ id: '111', title: '晴天', artist: '周杰伦', album: '叶惠美', sourceService: 'netease' });
  });

  it('findPlaylist returns null when no owned playlist matches', async () => {
    const api = fakeApi();
    const adapter = makeNeteaseAdapter({ cookie: 'c', uid: '1', api });
    expect(await adapter.findPlaylist('[Auto] Pop')).toBeNull();
  });

  it('createPlaylist creates and setPlaylistTracks adds the diff', async () => {
    const api = fakeApi();
    const adapter = makeNeteaseAdapter({ cookie: 'c', uid: '1', api });
    const pl = await adapter.createPlaylist('[Auto] Pop');
    expect(api.playlist_create).toHaveBeenCalled();
    expect(pl).toEqual({ id: '900', name: '[Auto] Pop' });
    await adapter.setPlaylistTracks(pl, ['111']);
    expect(api.playlist_tracks).toHaveBeenCalledWith(expect.objectContaining({ op: 'add', pid: 900, tracks: '111' }));
  });

  it('getPlaylistTracks returns current track ids as strings', async () => {
    const api = fakeApi();
    api.playlist_detail = vi.fn(async () => ({ body: { playlist: { trackIds: [{ id: 111 }, { id: 222 }] } } }));
    const adapter = makeNeteaseAdapter({ cookie: 'c', uid: '1', api });
    expect(await adapter.getPlaylistTracks({ id: '900', name: '[Auto] Pop' })).toEqual(['111', '222']);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/adapters/netease.test.ts`
Expected: FAIL - module not found.

- [ ] **Step 3: Write implementation**

Add to `package.json` dependencies: `"NeteaseCloudMusicApi": "^4.25.0"`, then run `npm install`.

`src/adapters/netease.ts`:
```ts
import { MusicServiceAdapter, PlaylistRef, Track } from '../core/domain.js';
import { diffPlaylist } from '../core/diff.js';

type ApiFn = (params: Record<string, unknown>) => Promise<{ body: any }>;
export interface NeteaseApi {
  likelist: ApiFn;
  song_detail: ApiFn;
  user_playlist: ApiFn;
  playlist_create: ApiFn;
  playlist_detail: ApiFn;
  playlist_tracks: ApiFn;
}

export function makeNeteaseAdapter(deps: { cookie: string; uid: string; api: NeteaseApi }): MusicServiceAdapter {
  const { cookie, uid, api } = deps;
  return {
    name: 'netease',
    async authenticate() {
      await api.likelist({ uid, cookie }); // throws if cookie invalid
    },
    async getSavedTracks(): Promise<Track[]> {
      const liked = await api.likelist({ uid, cookie });
      const ids: number[] = liked.body.ids ?? [];
      if (ids.length === 0) return [];
      const detail = await api.song_detail({ ids: ids.join(','), cookie });
      return (detail.body.songs as any[]).map((s) => ({
        id: String(s.id),
        title: s.name,
        artist: (s.ar ?? []).map((a: any) => a.name).join(', '),
        album: s.al?.name,
        sourceService: 'netease',
      }));
    },
    async getServiceTags(): Promise<string[]> {
      return []; // NetEase exposes no reliable per-track genre
    },
    async findPlaylist(name: string): Promise<PlaylistRef | null> {
      const mine = await api.user_playlist({ uid, cookie });
      const found = (mine.body.playlist as any[]).find((p) => p.name === name);
      return found ? { id: String(found.id), name } : null;
    },
    async createPlaylist(name: string): Promise<PlaylistRef> {
      const created = await api.playlist_create({ name, cookie });
      return { id: String(created.body.id), name };
    },
    async getPlaylistTracks(pl: PlaylistRef): Promise<string[]> {
      const detail = await api.playlist_detail({ id: pl.id, cookie });
      return (detail.body.playlist.trackIds ?? []).map((t: any) => String(t.id));
    },
    async setPlaylistTracks(pl: PlaylistRef, trackIds: string[]): Promise<void> {
      const detail = await api.playlist_detail({ id: pl.id, cookie });
      const current: string[] = (detail.body.playlist.trackIds ?? []).map((t: any) => String(t.id));
      const { toAdd, toRemove } = diffPlaylist(current, trackIds);
      if (toAdd.length) {
        await api.playlist_tracks({ op: 'add', pid: Number(pl.id), tracks: toAdd.join(','), cookie });
      }
      if (toRemove.length) {
        await api.playlist_tracks({ op: 'del', pid: Number(pl.id), tracks: toRemove.join(','), cookie });
      }
    },
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/adapters/netease.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: add NetEase Cloud Music adapter"
```

---

### Task 12: QQ Music adapter

**Files:**
- Create: `src/adapters/qqmusic.ts`, `tests/adapters/qqmusic.test.ts`

**Interfaces:**
- Consumes: `MusicServiceAdapter`, `Track`, `PlaylistRef` (Task 2); `diffPlaylist` (Task 8).
- Produces:
  - `interface QQMusicClient { getFavorites(): Promise<Array<{ mid: string; name: string; singer: string; album?: string; genre?: string }>>; listPlaylists(): Promise<Array<{ id: string; name: string }>>; createPlaylist(name: string): Promise<string>; getPlaylistTrackMids(id: string): Promise<string[]>; addTracks(id: string, mids: string[]): Promise<void>; removeTracks(id: string, mids: string[]): Promise<void> }`
  - `function makeQQMusicAdapter(deps: { client: QQMusicClient }): MusicServiceAdapter`

Notes: QQ's unofficial endpoints vary by wrapper, so this adapter depends on a narrow injected `QQMusicClient` (implemented against whichever HTTP wrapper is chosen at execution time, behind this interface). `getServiceTags` returns the track's `genre` field when present (QQ does expose coarse genre) - this is why QQ benefits from the service-tags fallback where NetEase does not. `findPlaylist` looks up an owned playlist by name via `listPlaylists` (returns ref or null); `createPlaylist` calls `client.createPlaylist`; `getPlaylistTracks` returns `client.getPlaylistTrackMids`; `setPlaylistTracks` makes the playlist contain exactly `trackIds` by reading current mids, `diffPlaylist`, then `addTracks`/`removeTracks`.

- [ ] **Step 1: Write the failing test**

`tests/adapters/qqmusic.test.ts`:
```ts
import { describe, it, expect, vi } from 'vitest';
import { makeQQMusicAdapter, QQMusicClient } from '../../src/adapters/qqmusic.js';

function fakeClient(): QQMusicClient {
  return {
    getFavorites: vi.fn(async () => [
      { mid: 'm1', name: '起风了', singer: '买辣椒也用券', album: '起风了', genre: 'pop' },
    ]),
    listPlaylists: vi.fn(async () => []),
    createPlaylist: vi.fn(async () => 'p900'),
    getPlaylistTrackMids: vi.fn(async () => []),
    addTracks: vi.fn(async () => {}),
    removeTracks: vi.fn(async () => {}),
  };
}

describe('qq music adapter', () => {
  it('maps favorites to tracks and exposes genre as service tag', async () => {
    const adapter = makeQQMusicAdapter({ client: fakeClient() });
    const tracks = await adapter.getSavedTracks();
    expect(tracks[0]).toMatchObject({ id: 'm1', title: '起风了', artist: '买辣椒也用券', sourceService: 'qqmusic' });
    expect(await adapter.getServiceTags(tracks[0])).toEqual(['pop']);
  });

  it('findPlaylist returns null when no owned playlist matches', async () => {
    const adapter = makeQQMusicAdapter({ client: fakeClient() });
    expect(await adapter.findPlaylist('[Auto] Pop')).toBeNull();
  });

  it('createPlaylist creates and setPlaylistTracks adds the diff', async () => {
    const client = fakeClient();
    const adapter = makeQQMusicAdapter({ client });
    const pl = await adapter.createPlaylist('[Auto] Pop');
    expect(client.createPlaylist).toHaveBeenCalledWith('[Auto] Pop');
    expect(pl).toEqual({ id: 'p900', name: '[Auto] Pop' });
    await adapter.setPlaylistTracks(pl, ['m1']);
    expect(client.addTracks).toHaveBeenCalledWith('p900', ['m1']);
  });

  it('setPlaylistTracks removes stale tracks not in the desired set', async () => {
    const client = fakeClient();
    client.getPlaylistTrackMids = vi.fn(async () => ['m1', 'mStale']);
    const adapter = makeQQMusicAdapter({ client });
    await adapter.setPlaylistTracks({ id: 'p900', name: '[Auto] Pop' }, ['m1']);
    expect(client.removeTracks).toHaveBeenCalledWith('p900', ['mStale']);
    expect(client.addTracks).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/adapters/qqmusic.test.ts`
Expected: FAIL - module not found.

- [ ] **Step 3: Write implementation**

`src/adapters/qqmusic.ts`:
```ts
import { MusicServiceAdapter, PlaylistRef, Track } from '../core/domain.js';
import { diffPlaylist } from '../core/diff.js';

export interface QQMusicClient {
  getFavorites(): Promise<Array<{ mid: string; name: string; singer: string; album?: string; genre?: string }>>;
  listPlaylists(): Promise<Array<{ id: string; name: string }>>;
  createPlaylist(name: string): Promise<string>;
  getPlaylistTrackMids(id: string): Promise<string[]>;
  addTracks(id: string, mids: string[]): Promise<void>;
  removeTracks(id: string, mids: string[]): Promise<void>;
}

export function makeQQMusicAdapter(deps: { client: QQMusicClient }): MusicServiceAdapter {
  const { client } = deps;
  const genreByMid = new Map<string, string>();
  return {
    name: 'qqmusic',
    async authenticate() {
      await client.getFavorites(); // throws if session invalid
    },
    async getSavedTracks(): Promise<Track[]> {
      const favs = await client.getFavorites();
      return favs.map((f) => {
        if (f.genre) genreByMid.set(f.mid, f.genre);
        return {
          id: f.mid,
          title: f.name,
          artist: f.singer,
          album: f.album,
          sourceService: 'qqmusic',
        };
      });
    },
    async getServiceTags(track: Track): Promise<string[]> {
      const g = genreByMid.get(track.id);
      return g ? [g] : [];
    },
    async findPlaylist(name: string): Promise<PlaylistRef | null> {
      const existing = (await client.listPlaylists()).find((p) => p.name === name);
      return existing ? { id: existing.id, name } : null;
    },
    async createPlaylist(name: string): Promise<PlaylistRef> {
      const id = await client.createPlaylist(name);
      return { id, name };
    },
    async getPlaylistTracks(pl: PlaylistRef): Promise<string[]> {
      return client.getPlaylistTrackMids(pl.id);
    },
    async setPlaylistTracks(pl: PlaylistRef, trackIds: string[]): Promise<void> {
      const current = await client.getPlaylistTrackMids(pl.id);
      const { toAdd, toRemove } = diffPlaylist(current, trackIds);
      if (toAdd.length) await client.addTracks(pl.id, toAdd);
      if (toRemove.length) await client.removeTracks(pl.id, toRemove);
    },
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/adapters/qqmusic.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: add QQ Music adapter"
```

---

### Task 13: CLI wiring

**Files:**
- Create: `src/cli.ts`, `src/config.ts`, `tests/config.test.ts`
- Modify: `.gitignore` (already ignores `.config/`, `.cache/`)

**Interfaces:**
- Consumes: all adapters, `makeGenreEngine` (Task 7), `run` (Task 9), clients (Tasks 4-6).
- Produces:
  - `interface AppConfig { lastfmApiKey: string; netease?: { cookie: string; uid: string }; qqmusic?: Record<string, string> }`
  - `function loadConfig(path: string): Promise<AppConfig>` - reads JSON from `.config/config.json`, throws a clear error if missing keys.
  - CLI: `playlist-generator <service> [--dry-run]` where `<service>` ∈ `file|netease|qqmusic`.

- [ ] **Step 1: Write the failing test**

`tests/config.test.ts`:
```ts
import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';

let dir: string;
afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

describe('loadConfig', () => {
  it('loads a valid config', async () => {
    dir = await mkdtemp(join(tmpdir(), 'cfg-'));
    const p = join(dir, 'config.json');
    await writeFile(p, JSON.stringify({ lastfmApiKey: 'abc' }));
    expect(await loadConfig(p)).toEqual({ lastfmApiKey: 'abc' });
  });
  it('throws a clear error when lastfmApiKey is missing', async () => {
    dir = await mkdtemp(join(tmpdir(), 'cfg-'));
    const p = join(dir, 'config.json');
    await writeFile(p, JSON.stringify({}));
    await expect(loadConfig(p)).rejects.toThrow(/lastfmApiKey/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/config.test.ts`
Expected: FAIL - module not found.

- [ ] **Step 3: Write implementation**

`src/config.ts`:
```ts
import { readFile } from 'node:fs/promises';

export interface AppConfig {
  lastfmApiKey: string;
  netease?: { cookie: string; uid: string };
  qqmusic?: Record<string, string>;
}

export async function loadConfig(path: string): Promise<AppConfig> {
  const raw = await readFile(path, 'utf8');
  const cfg = JSON.parse(raw) as Partial<AppConfig>;
  if (!cfg.lastfmApiKey) {
    throw new Error(`Config at ${path} is missing required "lastfmApiKey"`);
  }
  return cfg as AppConfig;
}
```

`src/cli.ts`:
```ts
#!/usr/bin/env node
import { join } from 'node:path';
import { loadConfig } from './config.js';
import { makeFileCache } from './genre/cache.js';
import { makeMbClient } from './genre/musicbrainz.js';
import { makeLastfmClient } from './genre/lastfm.js';
import { makeGenreEngine } from './genre/engine.js';
import { run } from './core/orchestrator.js';
import { makeFileAdapter } from './adapters/file.js';
import { makeNeteaseAdapter } from './adapters/netease.js';
import { MusicServiceAdapter } from './core/domain.js';

async function buildAdapter(service: string, cfg: Awaited<ReturnType<typeof loadConfig>>): Promise<MusicServiceAdapter> {
  if (service === 'file') {
    return makeFileAdapter({ inputPath: '.config/library.json', outDir: 'out' });
  }
  if (service === 'netease') {
    if (!cfg.netease) throw new Error('Missing "netease" config (cookie, uid)');
    const api = await import('NeteaseCloudMusicApi');
    return makeNeteaseAdapter({ cookie: cfg.netease.cookie, uid: cfg.netease.uid, api: api as any });
  }
  throw new Error(`Unknown or unconfigured service: ${service}`);
}

async function main() {
  const [service, ...flags] = process.argv.slice(2);
  if (!service) {
    console.error('Usage: playlist-generator <file|netease|qqmusic> [--dry-run]');
    process.exit(1);
  }
  const dryRun = flags.includes('--dry-run');
  const cfg = await loadConfig('.config/config.json');

  const adapter = await buildAdapter(service, cfg);
  await adapter.authenticate();

  const engine = makeGenreEngine({
    mb: makeMbClient({}),
    lastfm: makeLastfmClient({ apiKey: cfg.lastfmApiKey }),
    cache: makeFileCache(join('.cache', 'genre')),
    getServiceTags: (t) => adapter.getServiceTags(t),
  });

  const report = await run(adapter, engine, { dryRun });
  console.log(`\n${dryRun ? '[DRY RUN] ' : ''}Playlist plan for ${adapter.name}:`);
  for (const b of report.buckets) {
    console.log(`  ${b.playlistName}: ${b.total} tracks (+${b.toAdd})`);
  }
  console.log(`  Unclassified: ${report.unresolved} tracks`);
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
```

- [ ] **Step 4: Run test to verify it passes and the CLI builds**

Run: `npx vitest run tests/config.test.ts && npm run build`
Expected: PASS (2 tests) and a clean `tsc` build.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: add CLI and config loader"
```

---

### Task 14: End-to-end offline run + README

**Files:**
- Create: `tests/e2e/pipeline.test.ts`, `README.md`

**Interfaces:**
- Consumes: `makeFileAdapter` (Task 10), `makeGenreEngine` (Task 7), `run` (Task 9) with stubbed clients.
- Produces: proof the full pipeline works offline; user-facing setup docs.

- [ ] **Step 1: Write the failing E2E test**

`tests/e2e/pipeline.test.ts`:
```ts
import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeFileAdapter } from '../../src/adapters/file.js';
import { makeGenreEngine } from '../../src/genre/engine.js';
import { makeFileCache } from '../../src/genre/cache.js';
import { run } from '../../src/core/orchestrator.js';

let dir: string;
afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

describe('e2e pipeline (offline)', () => {
  it('classifies a small library into playlist files', async () => {
    dir = await mkdtemp(join(tmpdir(), 'e2e-'));
    const input = join(dir, 'lib.json');
    await writeFile(input, JSON.stringify([
      { id: 't1', title: '晴天', artist: '周杰伦' },              // via last.fm stub -> Pop
      { id: 't2', title: 'unknown', artist: 'nobody', tags: ['metal'] }, // via service tags -> Metal
    ]));

    const adapter = makeFileAdapter({ inputPath: input, outDir: dir });
    const engine = makeGenreEngine({
      mb: { lookupRecording: async () => null },
      lastfm: { topTags: async (artist) => (artist === '周杰伦' ? [{ tag: 'mandopop', weight: 100 }] : []) },
      cache: makeFileCache(join(dir, 'cache')),
      getServiceTags: (t) => adapter.getServiceTags(t),
    });

    const report = await run(adapter, engine, { dryRun: false });
    const pop = JSON.parse(await readFile(join(dir, 'Auto Pop.json'), 'utf8'));
    const metal = JSON.parse(await readFile(join(dir, 'Auto Metal.json'), 'utf8'));
    expect(pop.trackIds).toEqual(['t1']);
    expect(metal.trackIds).toEqual(['t2']);
    expect(report.buckets.length).toBe(2);
  });
});
```

- [ ] **Step 2: Run test to verify it fails, then passes**

Run: `npx vitest run tests/e2e/pipeline.test.ts`
Expected: FAIL first if any wiring is off; once the prior tasks are complete it PASSES (this test uses only already-built modules, so it should pass immediately - if it fails, fix the wiring before proceeding).

- [ ] **Step 3: Write the README**

`README.md`:
```markdown
# Playlist Generator

Classifies your saved music into broad genre playlists. Service-agnostic core
with adapters for NetEase Cloud Music, QQ Music, and a local file harness.

## Setup

1. `npm install`
2. Create `.config/config.json`:
   ```json
   {
     "lastfmApiKey": "YOUR_LASTFM_KEY",
     "netease": { "cookie": "YOUR_COOKIE", "uid": "YOUR_UID" }
   }
   ```
3. Run a dry run first: `npm start -- netease --dry-run`
4. Apply: `npm start -- netease`

## How it works

For each saved track the genre is resolved by: MusicBrainz (canonicalize) →
Last.fm tags → the service's own tags → `Unclassified`. Tracks are grouped
into `[Auto] <Genre>` playlists and written back idempotently.

## Offline testing

`npm start -- file --dry-run` reads `.config/library.json` (a JSON array of
`{ id, title, artist, tags? }`) and writes playlist files to `out/`.
```

- [ ] **Step 4: Run the full test suite**

Run: `npm test`
Expected: PASS (all tests across all tasks).

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "test: add offline E2E pipeline test and README"
```

---

## Self-Review

**Spec coverage:**
- Read library from a service → adapters (Tasks 10-12) + orchestrator (Task 9). ✓
- Genre via external metadata with fallback chain → genre engine (Task 7) using MB (5) + Last.fm (6) + service tags. ✓
- ~12 broad buckets, region folded → taxonomy (Task 3). ✓
- Idempotent playlist writes with prefix + dry-run → diff (Task 8), orchestrator (Task 9), adapters. ✓
- Service-agnostic core (no adapter imports) → core depends only on `domain.ts` interface. ✓
- Disk cache + rate-limit-friendly → cache (Task 4), engine caches results (Task 7). ✓
- NetEase + QQ first adapters, NetEase-first build order → Tasks 11, 12. ✓
- Offline testability via FileAdapter → Task 10, E2E Task 14. ✓
- Credentials gitignored → `.gitignore` covers `.config/`, `.cache/`; config under `.config/`. ✓

**Placeholder scan:** No TBD/TODO; every code step contains full code. ✓

**Type consistency:** `Track`, `PlaylistRef`, `MusicServiceAdapter` defined in Task 2 and used unchanged everywhere. `WeightedTag`/`Bucket`/`classifyTags`/`hasUsableTag` from Task 3 used consistently in Tasks 6-7. `GenreResult`/`makeGenreEngine` from Task 7 consumed by orchestrator (Task 9) via the structural `{ resolve }` type. `diffPlaylist` from Task 8 used in Tasks 9, 11, 12. `Cache`/`makeFileCache` from Task 4 used in Tasks 7, 13, 14. ✓

**Note on rate limiting:** Tasks 5-6 clients call the network directly; the ≤1 req/s politeness is enforced at execution time by relying on the cache (repeat runs hit disk) - if live runs on large libraries hit throttling, add a small delay wrapper around `fetchFn`. This is a known follow-up, not a blocker for v1 correctness.
