import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { MusicServiceAdapter, PlaylistRef, Track } from '../core/domain.js';

interface FileTrack extends Omit<Track, 'sourceService'> { tags?: string[]; }

function sanitize(name: string): string {
  return name.replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, ' ');
}

export function makeFileAdapter(opts: { inputPath: string; outDir: string }): MusicServiceAdapter {
  const tagsById = new Map<string, string[]>();
  return {
    name: 'file',
    async authenticate() {},
    async getSavedTracks(): Promise<Track[]> {
      const raw = await readFile(opts.inputPath, 'utf8');
      const rows = JSON.parse(raw) as FileTrack[];
      return rows.map((r) => {
        if (r.tags) tagsById.set(r.id, r.tags);
        return { ...r, sourceService: 'file' } as Track;
      });
    },
    async getServiceTags(track: Track): Promise<string[]> {
      return tagsById.get(track.id) ?? [];
    },
    async findPlaylist(name: string): Promise<PlaylistRef | null> {
      try {
        await readFile(join(opts.outDir, `${sanitize(name)}.json`), 'utf8');
        return { id: name, name };
      } catch {
        return null;
      }
    },
    async createPlaylist(name: string): Promise<PlaylistRef> {
      return { id: name, name };
    },
    async getPlaylistTracks(pl: PlaylistRef): Promise<string[]> {
      try {
        const raw = await readFile(join(opts.outDir, `${sanitize(pl.name)}.json`), 'utf8');
        return (JSON.parse(raw) as { trackIds: string[] }).trackIds;
      } catch {
        return [];
      }
    },
    async setPlaylistTracks(pl: PlaylistRef, trackIds: string[]): Promise<void> {
      await mkdir(opts.outDir, { recursive: true });
      const file = join(opts.outDir, `${sanitize(pl.name)}.json`);
      await writeFile(file, JSON.stringify({ name: pl.name, trackIds }), 'utf8');
    },
  };
}
