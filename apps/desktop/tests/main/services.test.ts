import { describe, it, expect, vi } from 'vitest';
import { makeServices } from '../../src/main/services.js';
import type { MusicServiceAdapter, Track, Bucket } from '@playlist-generator/engine';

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
  resolve: async (t: Track) => ({ bucket: (t.id === 's1' ? 'Pop' : 'Metal') as Bucket }),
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

  it('returns buckets in BUCKETS order even when resolution order diverges', async () => {
    const { adapter } = makeAdapter();
    const svc = makeServices({ adapter, engine });
    await svc.getLikedSongs(); // populate cache
    // s2 resolves to Metal, s1 resolves to Pop; passing s2 first means
    // insertion order into the internal Map would be [Metal, Pop], but
    // BUCKETS order is [..., Pop, ..., Metal, ...], so Pop must come first.
    const buckets = await svc.classify(['s2', 's1']);
    expect(buckets.map((b) => b.bucket)).toEqual(['Pop', 'Metal']);
  });

  it('silently skips unknown song ids during classify', async () => {
    const { adapter } = makeAdapter();
    const svc = makeServices({ adapter, engine });
    await svc.getLikedSongs(); // populate cache
    const buckets = await svc.classify(['s1', 'does-not-exist']);
    expect(buckets).toEqual([
      { bucket: 'Pop', songs: [{ id: 's1', title: '晴天', artist: '周杰伦', album: undefined }] },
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

  it('reports a per-group error without aborting the remaining groups (partial success)', async () => {
    const { adapter } = makeAdapter();
    adapter.createPlaylist = vi.fn(async (name: string) => {
      if (name === 'Bad') throw new Error('quota exceeded');
      return { id: 'pid-' + name, name };
    });
    const svc = makeServices({ adapter, engine });
    const results = await svc.savePlaylists([
      { name: 'Bad', songIds: ['s1'] },
      { name: 'Good', songIds: ['s2'] },
    ]);
    expect(results).toEqual([
      { name: 'Bad', added: 0, error: 'quota exceeded' },
      { name: 'Good', playlistId: 'pid-Good', added: 1 },
    ]);
  });
});
