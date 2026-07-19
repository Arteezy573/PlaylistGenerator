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
      lastfm: {
        topTags: async (artist) => (artist === '周杰伦' ? [{ tag: 'mandopop', weight: 100 }] : []),
        artistTags: async () => [],
      },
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
