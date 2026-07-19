export interface Track {
  id: string;
  title: string;
  artist: string;
  album?: string;
  isrc?: string;
  mbid?: string;
  sourceService: string;
}

export interface PlaylistRef {
  id: string;
  name: string;
}

export interface MusicServiceAdapter {
  name: string;
  authenticate(): Promise<void>;
  getSavedTracks(): Promise<Track[]>;
  getServiceTags(track: Track): Promise<string[]>;
  ensurePlaylist(name: string): Promise<PlaylistRef>;
  setPlaylistTracks(pl: PlaylistRef, trackIds: string[]): Promise<void>;
}

function norm(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function trackKey(t: Track): string {
  if (t.isrc) return `isrc:${t.isrc}`;
  return `name:${norm(t.artist)}|${norm(t.title)}`;
}
