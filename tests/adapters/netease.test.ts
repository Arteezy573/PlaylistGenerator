import { describe, it, expect, vi } from 'vitest';
import { makeNeteaseAdapter, NeteaseApi } from '../../src/adapters/netease.js';

function fakeApi(): NeteaseApi {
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

  it('batches song_detail requests in chunks of 500 for large liked lists', async () => {
    const api = fakeApi();
    const ids = Array.from({ length: 1200 }, (_, i) => i + 1);
    api.likelist = vi.fn(async () => ({ body: { ids } }));
    api.song_detail = vi.fn(async (params: Record<string, unknown>) => ({
      body: {
        songs: (params.ids as string).split(',').map((id) => ({
          id: Number(id),
          name: 's' + id,
          ar: [{ name: 'a' }],
          al: { name: 'al' },
        })),
      },
    }));
    const adapter = makeNeteaseAdapter({ cookie: 'c', uid: '1', api });
    const tracks = await adapter.getSavedTracks();
    expect(api.song_detail).toHaveBeenCalledTimes(3);
    expect(tracks).toHaveLength(1200);
  });

  it('authenticate rejects when likelist responds with a non-200 in-body error code', async () => {
    const api = fakeApi();
    api.likelist = vi.fn(async () => ({ body: { code: 301 } }));
    const adapter = makeNeteaseAdapter({ cookie: 'c', uid: '1', api });
    await expect(adapter.authenticate()).rejects.toThrow();
  });
});
