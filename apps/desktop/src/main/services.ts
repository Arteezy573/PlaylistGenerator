import { BUCKETS, type Bucket, type MusicServiceAdapter, type Track } from '@playlist-generator/engine';
import type { SongRow, ClassifiedBucket, SaveGroup, SaveResult } from '../shared/types.js';

export interface Services {
  getLikedSongs(): Promise<SongRow[]>;
  classify(songIds: string[]): Promise<ClassifiedBucket[]>;
  savePlaylists(groups: SaveGroup[]): Promise<SaveResult[]>;
}

function toRow(t: Track): SongRow {
  return { id: t.id, title: t.title, artist: t.artist, album: t.album };
}

export function makeServices(deps: {
  adapter: MusicServiceAdapter;
  engine: { resolve(t: Track): Promise<{ bucket: Bucket }> };
}): Services {
  const { adapter, engine } = deps;
  const tracksById = new Map<string, Track>();

  return {
    async getLikedSongs(): Promise<SongRow[]> {
      const tracks = await adapter.getSavedTracks();
      tracksById.clear();
      for (const t of tracks) tracksById.set(t.id, t);
      return tracks.map(toRow);
    },

    async classify(songIds: string[]): Promise<ClassifiedBucket[]> {
      const byBucket = new Map<Bucket, SongRow[]>();
      for (const id of songIds) {
        const track = tracksById.get(id);
        if (!track) continue;
        const { bucket } = await engine.resolve(track);
        const list = byBucket.get(bucket) ?? [];
        list.push(toRow(track));
        byBucket.set(bucket, list);
      }
      return BUCKETS.filter((b) => byBucket.has(b)).map((b) => ({ bucket: b, songs: byBucket.get(b)! }));
    },

    async savePlaylists(groups: SaveGroup[]): Promise<SaveResult[]> {
      const results: SaveResult[] = [];
      for (const g of groups) {
        try {
          const pl = await adapter.createPlaylist(g.name);
          await adapter.setPlaylistTracks(pl, g.songIds);
          results.push({ name: g.name, playlistId: pl.id, added: g.songIds.length });
        } catch (e) {
          results.push({ name: g.name, added: 0, error: (e as Error).message });
        }
      }
      return results;
    },
  };
}
