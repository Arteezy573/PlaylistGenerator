import { describe, it, expect } from 'vitest';
import { makeGenreEngine, artistCandidates } from '../../src/genre/engine.js';
import { makeFileCache } from '../../src/genre/cache.js';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Track } from '../../src/core/domain.js';
import { WeightedTag } from '../../src/taxonomy.js';

const track: Track = { id: '1', title: '晴天', artist: '周杰伦', sourceService: 'test' };

async function tmpCache() {
  return makeFileCache(await mkdtemp(join(tmpdir(), 'engine-')));
}

describe('artistCandidates', () => {
  it('dedupes canonical/original and adds the primary artist for multi-artist credits', () => {
    expect(artistCandidates('周杰倫', '周杰伦, 费玉清')).toEqual(['周杰倫', '周杰伦, 费玉清', '周杰伦']);
  });
  it('collapses to one entry when canonical and original are identical', () => {
    expect(artistCandidates('五月天', '五月天')).toEqual(['五月天']);
  });
  it('ignores empty names', () => {
    expect(artistCandidates('', 'Coldplay')).toEqual(['Coldplay']);
  });
});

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
        artistTags: async () => [],
      },
      cache: await tmpCache(),
      getServiceTags: async () => [],
    });
    expect(await engine.resolve(romanizedTrack)).toEqual({ bucket: 'Pop', source: 'lastfm' });
    expect(lastfmCalls).toEqual([['周杰伦', '晴天']]);
  });

  it('falls back to Last.fm artist tags when track-level tags are empty (CJK case)', async () => {
    // Real-world: track.gettoptags returns nothing for most CJK tracks, but
    // artist.gettoptags has rich, mappable tags (e.g. C-pop -> Pop).
    const artistCalls: string[] = [];
    const engine = makeGenreEngine({
      mb: { lookupRecording: async () => null },
      lastfm: {
        topTags: async () => [], // track-level empty, as Last.fm actually returns for 周杰伦-晴天
        artistTags: async (artist) => {
          artistCalls.push(artist);
          return [{ tag: 'C-pop', weight: 100 }, { tag: 'chinese', weight: 90 }];
        },
      },
      cache: await tmpCache(),
      getServiceTags: async () => [],
    });
    expect(await engine.resolve(track)).toEqual({ bucket: 'Pop', source: 'lastfm-artist' });
    expect(artistCalls).toEqual(['周杰伦']);
  });

  it('tries the original service artist when the MusicBrainz-canonical name has no artist tags', async () => {
    // Real case: MusicBrainz canonicalizes 邓紫棋 -> "G.E.M. 鄧紫棋", which Last.fm
    // has no artist tags for, but the original "邓紫棋" does.
    const gemTrack: Track = { id: '2', title: '光年之外', artist: '邓紫棋', sourceService: 'test' };
    const artistCalls: string[] = [];
    const engine = makeGenreEngine({
      mb: { lookupRecording: async () => ({ mbid: 'm', artist: 'G.E.M. 鄧紫棋', title: '光年之外' }) },
      lastfm: {
        topTags: async () => [],
        artistTags: async (artist) => {
          artistCalls.push(artist);
          return artist === '邓紫棋' ? [{ tag: 'C-pop', weight: 100 }] : [];
        },
      },
      cache: await tmpCache(),
      getServiceTags: async () => [],
    });
    expect(await engine.resolve(gemTrack)).toEqual({ bucket: 'Pop', source: 'lastfm-artist' });
    expect(artistCalls).toEqual(['G.E.M. 鄧紫棋', '邓紫棋']); // canonical first, then original
  });

  it('falls back to service tags when both track and artist Last.fm tags are unusable', async () => {
    const engine = makeGenreEngine({
      mb: { lookupRecording: async () => null },
      lastfm: {
        topTags: async () => [{ tag: 'favorites', weight: 100 }],
        artistTags: async () => [],
      },
      cache: await tmpCache(),
      getServiceTags: async () => ['rock'],
    });
    expect(await engine.resolve(track)).toEqual({ bucket: 'Rock', source: 'service' });
  });

  it('returns Unclassified when nothing maps', async () => {
    const engine = makeGenreEngine({
      mb: { lookupRecording: async () => null },
      lastfm: { topTags: async () => [], artistTags: async () => [] },
      cache: await tmpCache(),
      getServiceTags: async () => ['2010s'],
    });
    expect(await engine.resolve(track)).toEqual({ bucket: 'Unclassified', source: 'unclassified' });
  });

  it('does not cache Unclassified, so a later run can reclassify', async () => {
    const cache = await tmpCache();
    let trackTags: WeightedTag[] = [];
    const engine = makeGenreEngine({
      mb: { lookupRecording: async () => null },
      lastfm: { topTags: async () => trackTags, artistTags: async () => [] },
      cache,
      getServiceTags: async () => [],
    });
    expect(await engine.resolve(track)).toEqual({ bucket: 'Unclassified', source: 'unclassified' });
    // Coverage improves (or a bug is fixed) before the next run:
    trackTags = [{ tag: 'pop', weight: 100 }];
    expect(await engine.resolve(track)).toEqual({ bucket: 'Pop', source: 'lastfm' });
  });
});
