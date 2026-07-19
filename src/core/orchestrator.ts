import { MusicServiceAdapter, Track } from './domain.js';
import { Bucket, BUCKETS } from '../taxonomy.js';
import { diffPlaylist } from './diff.js';

export interface RunOptions {
  dryRun: boolean;
  playlistPrefix?: string;
}

export interface BucketReport {
  bucket: Bucket;
  playlistName: string;
  toAdd: number;
  toRemove: number;
  total: number;
}

export interface RunReport {
  buckets: BucketReport[];
  unresolved: number;
}

export async function run(
  adapter: MusicServiceAdapter,
  engine: { resolve(t: Track): Promise<{ bucket: Bucket }> },
  opts: RunOptions,
): Promise<RunReport> {
  const prefix = opts.playlistPrefix ?? '[Auto] ';
  const tracks = await adapter.getSavedTracks();

  const byBucket = new Map<Bucket, string[]>();
  for (const track of tracks) {
    const { bucket } = await engine.resolve(track);
    const list = byBucket.get(bucket) ?? [];
    list.push(track.id);
    byBucket.set(bucket, list);
  }

  const buckets: BucketReport[] = [];
  for (const bucket of BUCKETS) {
    const desired = byBucket.get(bucket) ?? [];
    const playlistName = `${prefix}${bucket}`;
    const existing = await adapter.findPlaylist(playlistName);
    // Nothing desired and no managed playlist exists -> nothing to do.
    if (desired.length === 0 && !existing) continue;
    const current = existing ? await adapter.getPlaylistTracks(existing) : [];
    const { toAdd, toRemove } = diffPlaylist(current, desired);
    if (!opts.dryRun && (toAdd.length > 0 || toRemove.length > 0)) {
      const pl = existing ?? (await adapter.createPlaylist(playlistName));
      await adapter.setPlaylistTracks(pl, desired);
    }
    buckets.push({
      bucket,
      playlistName,
      toAdd: toAdd.length,
      toRemove: toRemove.length,
      total: desired.length,
    });
  }

  return {
    buckets,
    unresolved: byBucket.get('Unclassified')?.length ?? 0,
  };
}
