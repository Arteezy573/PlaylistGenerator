import { describe, it, expect, afterEach } from 'vitest';
import { rm, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeFileCache } from '../../src/genre/cache.js';

let dir: string;
afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

describe('makeFileCache', () => {
  it('returns null for a missing key', async () => {
    dir = await mkdtemp(join(tmpdir(), 'cache-'));
    const cache = makeFileCache(dir);
    expect(await cache.get('missing')).toBeNull();
  });
  it('round-trips a value across instances', async () => {
    dir = await mkdtemp(join(tmpdir(), 'cache-'));
    await makeFileCache(dir).set('isrc:ABC', { bucket: 'Pop' });
    const again = makeFileCache(dir);
    expect(await again.get<{ bucket: string }>('isrc:ABC')).toEqual({ bucket: 'Pop' });
  });
});
