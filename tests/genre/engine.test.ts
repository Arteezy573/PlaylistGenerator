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
  it('uses Last.fm tags when usable, looked up by the MusicBrainz canonical identity', async () => {
    const romanizedTrack: Track = { id: '2', title: 'Qing Tian', artist: 'Jay Chou', sourceService: 'test' };
    const lastfmCalls: Array<[string, string]> = [];
    const engine = makeGenreEngine({
      mb: { lookupRecording: async () => ({ mbid: 'm', artist: '周杰伦', title: '晴天' }) },
      lastfm: {
        topTags: async (artist, title) => {
          lastfmCalls.push([artist, title]);
          return [{ tag: 'mandopop', weight: 100 }];
        },
      },
      cache: await tmpCache(),
      getServiceTags: async () => [],
    });
    expect(await engine.resolve(romanizedTrack)).toEqual({ bucket: 'Pop', source: 'lastfm' });
    expect(lastfmCalls).toEqual([['周杰伦', '晴天']]);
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
