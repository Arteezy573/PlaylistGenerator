import { describe, it, expect, vi } from 'vitest';
import { run } from '../../src/core/orchestrator.js';
import { MusicServiceAdapter, Track } from '../../src/core/domain.js';

// currentByName: pre-existing managed playlists and their current track ids.
function makeAdapter(tracks: Track[], currentByName: Record<string, string[]> = {}) {
  const createPlaylist = vi.fn(async (name: string) => ({ id: name, name }));
  const setPlaylistTracks = vi.fn(async () => {});
  const adapter: MusicServiceAdapter = {
    name: 'test',
    authenticate: async () => {},
    getSavedTracks: async () => tracks,
    getServiceTags: async () => [],
    findPlaylist: async (name) => (name in currentByName ? { id: name, name } : null),
    createPlaylist,
    getPlaylistTracks: async (pl) => currentByName[pl.name] ?? [],
    setPlaylistTracks,
  };
  return { adapter, createPlaylist, setPlaylistTracks };
}

const tracks: Track[] = [
  { id: 't1', title: 'a', artist: 'x', sourceService: 'test' },
  { id: 't2', title: 'b', artist: 'y', sourceService: 'test' },
];

const engine = {
  resolve: async (t: Track) => ({ bucket: t.id === 't1' ? ('Pop' as const) : ('Rock' as const) }),
};

describe('run', () => {
  it('groups tracks into prefixed playlists and writes them', async () => {
    const { adapter, createPlaylist, setPlaylistTracks } = makeAdapter(tracks);
    const report = await run(adapter, engine, { dryRun: false });
    expect(createPlaylist).toHaveBeenCalledWith('[Auto] Pop');
    expect(setPlaylistTracks).toHaveBeenCalledWith({ id: '[Auto] Pop', name: '[Auto] Pop' }, ['t1']);
    expect(setPlaylistTracks).toHaveBeenCalledWith({ id: '[Auto] Rock', name: '[Auto] Rock' }, ['t2']);
    expect(report.buckets.map((b) => b.bucket).sort()).toEqual(['Pop', 'Rock']);
  });

  it('reports a truthful diff against existing playlist contents', async () => {
    // [Auto] Pop already contains t1 and a stale tX; desired is just [t1].
    const { adapter } = makeAdapter(tracks, { '[Auto] Pop': ['t1', 'tX'] });
    const report = await run(adapter, engine, { dryRun: true });
    const pop = report.buckets.find((b) => b.bucket === 'Pop')!;
    expect(pop.toAdd).toBe(0);      // t1 already present
    expect(pop.toRemove).toBe(1);   // tX should be removed
    expect(pop.total).toBe(1);
  });

  it('does not write or create in dry-run mode', async () => {
    const { adapter, createPlaylist, setPlaylistTracks } = makeAdapter(tracks);
    await run(adapter, engine, { dryRun: true });
    expect(createPlaylist).not.toHaveBeenCalled();
    expect(setPlaylistTracks).not.toHaveBeenCalled();
  });

  it('reconciles a bucket that emptied out (stale managed playlist is cleared)', async () => {
    // [Auto] Pop already contains t1 and tX, but no track resolves to Pop anymore.
    const allRockEngine = {
      resolve: async (_t: Track) => ({ bucket: 'Rock' as const }),
    };
    const { adapter, createPlaylist, setPlaylistTracks } = makeAdapter(tracks, {
      '[Auto] Pop': ['t1', 'tX'],
    });
    const report = await run(adapter, allRockEngine, { dryRun: false });
    expect(setPlaylistTracks).toHaveBeenCalledWith({ id: '[Auto] Pop', name: '[Auto] Pop' }, []);
    const pop = report.buckets.find((b) => b.bucket === 'Pop')!;
    expect(pop.toRemove).toBe(2);
    expect(pop.total).toBe(0);
    expect(createPlaylist).not.toHaveBeenCalledWith('[Auto] Pop');
  });

  it('does not create or write in dry-run mode even when a managed playlist emptied out', async () => {
    const allRockEngine = {
      resolve: async (_t: Track) => ({ bucket: 'Rock' as const }),
    };
    const { adapter, createPlaylist, setPlaylistTracks } = makeAdapter(tracks, {
      '[Auto] Pop': ['t1', 'tX'],
    });
    await run(adapter, allRockEngine, { dryRun: true });
    expect(createPlaylist).not.toHaveBeenCalled();
    expect(setPlaylistTracks).not.toHaveBeenCalled();
  });
});
