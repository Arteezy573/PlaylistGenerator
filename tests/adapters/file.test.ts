import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeFileAdapter } from '../../src/adapters/file.js';

let dir: string;
afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

describe('file adapter', () => {
  it('reads tracks and writes a playlist file', async () => {
    dir = await mkdtemp(join(tmpdir(), 'file-adapter-'));
    const input = join(dir, 'lib.json');
    await writeFile(input, JSON.stringify([
      { id: 't1', title: 'a', artist: 'x', tags: ['rock'] },
    ]));
    const adapter = makeFileAdapter({ inputPath: input, outDir: dir });

    const tracks = await adapter.getSavedTracks();
    expect(tracks[0].id).toBe('t1');
    expect(await adapter.getServiceTags(tracks[0])).toEqual(['rock']);

    // No playlist file yet: findPlaylist returns null, getPlaylistTracks of a
    // fresh ref is empty.
    expect(await adapter.findPlaylist('[Auto] Rock')).toBeNull();

    const pl = await adapter.createPlaylist('[Auto] Rock');
    await adapter.setPlaylistTracks(pl, ['t1']);
    const written = JSON.parse(await readFile(join(dir, 'Auto Rock.json'), 'utf8'));
    expect(written).toEqual({ name: '[Auto] Rock', trackIds: ['t1'] });

    // After writing, findPlaylist locates it and getPlaylistTracks round-trips.
    const found = await adapter.findPlaylist('[Auto] Rock');
    expect(found).not.toBeNull();
    expect(await adapter.getPlaylistTracks(found!)).toEqual(['t1']);
  });
});
