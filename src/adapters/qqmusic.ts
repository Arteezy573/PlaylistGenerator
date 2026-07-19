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
