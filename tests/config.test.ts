import { describe, it, expect, afterEach } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';

let dir: string;
afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

describe('loadConfig', () => {
  it('loads a valid config', async () => {
    dir = await mkdtemp(join(tmpdir(), 'cfg-'));
    const p = join(dir, 'config.json');
    await writeFile(p, JSON.stringify({ lastfmApiKey: 'abc' }));
    expect(await loadConfig(p)).toEqual({ lastfmApiKey: 'abc' });
  });
  it('throws a clear error when lastfmApiKey is missing', async () => {
    dir = await mkdtemp(join(tmpdir(), 'cfg-'));
    const p = join(dir, 'config.json');
    await writeFile(p, JSON.stringify({}));
    await expect(loadConfig(p)).rejects.toThrow(/lastfmApiKey/);
  });
  it('throws a clear, actionable error when the config file does not exist', async () => {
    dir = await mkdtemp(join(tmpdir(), 'cfg-'));
    const p = join(dir, 'nope', 'config.json');
    await expect(loadConfig(p)).rejects.toThrow(new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    await expect(loadConfig(p)).rejects.not.toThrow(/ENOENT/);
  });
});
