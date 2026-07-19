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
