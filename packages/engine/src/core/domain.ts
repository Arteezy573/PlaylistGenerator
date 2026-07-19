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
  // Read-only lookup: returns null when no managed playlist of this name exists.
  // Keeps dry-run side-effect-free (never creates a playlist just to inspect it).
  findPlaylist(name: string): Promise<PlaylistRef | null>;
  createPlaylist(name: string): Promise<PlaylistRef>;
  getPlaylistTracks(pl: PlaylistRef): Promise<string[]>;
  // Idempotent: make the playlist contain exactly trackIds.
  setPlaylistTracks(pl: PlaylistRef, trackIds: string[]): Promise<void>;
}

function norm(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function trackKey(t: Track): string {
  if (t.isrc) return `isrc:${t.isrc}`;
  return `name:${norm(t.artist)}|${norm(t.title)}`;
}
