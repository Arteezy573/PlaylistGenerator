import type { SongRow, ClassifiedBucket, SaveGroup } from '../../shared/types.js';

export interface TidyBucket { id: string; name: string; included: boolean; songs: SongRow[] }
export type TidyState = TidyBucket[];

export function initTidy(classified: ClassifiedBucket[]): TidyState {
  return classified.map((c) => ({ id: c.bucket, name: c.bucket, included: true, songs: [...c.songs] }));
}

export function renameBucket(s: TidyState, id: string, name: string): TidyState {
  return s.map((b) => (b.id === id ? { ...b, name } : b));
}

export function toggleBucket(s: TidyState, id: string): TidyState {
  return s.map((b) => (b.id === id ? { ...b, included: !b.included } : b));
}

export function moveSong(s: TidyState, songId: string, fromId: string, toId: string): TidyState {
  const song = s.find((b) => b.id === fromId)?.songs.find((x) => x.id === songId);
  if (!song || fromId === toId) return s;
  return s.map((b) => {
    if (b.id === fromId) return { ...b, songs: b.songs.filter((x) => x.id !== songId) };
    if (b.id === toId) return { ...b, songs: [...b.songs, song] };
    return b;
  });
}

export function toSaveGroups(s: TidyState): SaveGroup[] {
  return s
    .filter((b) => b.included && b.songs.length > 0 && b.name.trim().length > 0)
    .map((b) => ({ name: b.name.trim(), songIds: b.songs.map((x) => x.id) }));
}
