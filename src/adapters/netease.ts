import { MusicServiceAdapter, PlaylistRef, Track } from '../core/domain.js';
import { diffPlaylist } from '../core/diff.js';

const NETEASE_SONG_DETAIL_BATCH = 500;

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
      const res = await api.likelist({ uid, cookie }); // throws if cookie invalid
      if (res.body?.code && res.body.code !== 200) {
        throw new Error(`NetEase authentication failed (code ${res.body.code}) - cookie may be expired`);
      }
    },
    async getSavedTracks(): Promise<Track[]> {
      const liked = await api.likelist({ uid, cookie });
      const ids: number[] = liked.body.ids ?? [];
      if (ids.length === 0) return [];
      const songs: any[] = [];
      for (let i = 0; i < ids.length; i += NETEASE_SONG_DETAIL_BATCH) {
        const chunk = ids.slice(i, i + NETEASE_SONG_DETAIL_BATCH);
        const detail = await api.song_detail({ ids: chunk.join(','), cookie });
        songs.push(...(detail.body.songs as any[]));
      }
      return songs.map((s) => ({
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
