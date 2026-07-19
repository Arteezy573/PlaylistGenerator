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

  it('saves each group as a new playlist', async () => {
    const { adapter, createPlaylist, setPlaylistTracks } = makeAdapter();
    const svc = makeServices({ adapter, engine });
    const results = await svc.savePlaylists([{ name: 'My Pop', songIds: ['s1'] }]);
    expect(createPlaylist).toHaveBeenCalledWith('My Pop');
    expect(setPlaylistTracks).toHaveBeenCalledWith({ id: 'pid-My Pop', name: 'My Pop' }, ['s1']);
    expect(results).toEqual([{ name: 'My Pop', playlistId: 'pid-My Pop', added: 1 }]);
  });
});
