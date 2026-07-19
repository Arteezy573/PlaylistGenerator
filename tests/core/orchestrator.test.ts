import { describe, it, expect, vi } from 'vitest';
import { run } from '../../src/core/orchestrator.js';
import { MusicServiceAdapter, Track } from '../../src/core/domain.js';

function makeAdapter(tracks: Track[]) {
  const setPlaylistTracks = vi.fn(async () => {});
  const adapter: MusicServiceAdapter = {
    name: 'test',
    authenticate: async () => {},
    getSavedTracks: async () => tracks,
    getServiceTags: async () => [],
    ensurePlaylist: async (name) => ({ id: name, name }),
    setPlaylistTracks,
  };
  return { adapter, setPlaylistTracks };
}

const tracks: Track[] = [
  { id: 't1', title: 'a', artist: 'x', sourceService: 'test' },
  { id: 't2', title: 'b', artist: 'y', sourceService: 'test' },
];

const engine = {
  resolve: async (t: Track) => ({ bucket: (t.id === 't1' ? 'Pop' : 'Rock') as const }),
};

describe('run', () => {
  it('groups tracks into prefixed playlists and writes them', async () => {
    const { adapter, setPlaylistTracks } = makeAdapter(tracks);
    const report = await run(adapter, engine, { dryRun: false });
    expect(setPlaylistTracks).toHaveBeenCalledWith({ id: '[Auto] Pop', name: '[Auto] Pop' }, ['t1']);
    expect(setPlaylistTracks).toHaveBeenCalledWith({ id: '[Auto] Rock', name: '[Auto] Rock' }, ['t2']);
    expect(report.buckets.map((b) => b.bucket).sort()).toEqual(['Pop', 'Rock']);
  });

  it('does not write in dry-run mode', async () => {
    const { adapter, setPlaylistTracks } = makeAdapter(tracks);
    await run(adapter, engine, { dryRun: true });
    expect(setPlaylistTracks).not.toHaveBeenCalled();
  });
});
