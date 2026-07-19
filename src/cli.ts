#!/usr/bin/env node
import { join } from 'node:path';
import { loadConfig, AppConfig } from './config.js';
import { makeFileCache } from './genre/cache.js';
import { makeMbClient } from './genre/musicbrainz.js';
import { makeLastfmClient } from './genre/lastfm.js';
import { makeGenreEngine } from './genre/engine.js';
import { run } from './core/orchestrator.js';
import { makeFileAdapter } from './adapters/file.js';
import { makeNeteaseAdapter } from './adapters/netease.js';
import { MusicServiceAdapter } from './core/domain.js';

async function buildAdapter(service: string, cfg: AppConfig): Promise<MusicServiceAdapter> {
  if (service === 'file') {
    return makeFileAdapter({ inputPath: '.config/library.json', outDir: 'out' });
  }
  if (service === 'netease') {
    if (!cfg.netease) throw new Error('Missing "netease" config (cookie, uid)');
    let api;
    try {
      api = await import('NeteaseCloudMusicApi');
    } catch {
      throw new Error(
        'NetEase support needs the optional package. Install it with:\n  npm install NeteaseCloudMusicApi',
      );
    }
    return makeNeteaseAdapter({ cookie: cfg.netease.cookie, uid: cfg.netease.uid, api: api as any });
  }
  if (service === 'qqmusic') {
    throw new Error(
      'QQ Music support is implemented but not yet wired to a live client. ' +
        'A concrete QQMusicClient must be provided (see src/adapters/qqmusic.ts).',
    );
  }
  throw new Error(`Unknown or unconfigured service: ${service}`);
}

async function main() {
  const [service, ...flags] = process.argv.slice(2);
  if (!service) {
    console.error('Usage: playlist-generator <file|netease|qqmusic> [--dry-run]');
    process.exit(1);
    return;
  }
  const dryRun = flags.includes('--dry-run');
  const cfg = await loadConfig('.config/config.json');

  const adapter = await buildAdapter(service, cfg);
  await adapter.authenticate();

  const engine = makeGenreEngine({
    mb: makeMbClient({}),
    lastfm: makeLastfmClient({ apiKey: cfg.lastfmApiKey }),
    cache: makeFileCache(join('.cache', 'genre')),
    getServiceTags: (t) => adapter.getServiceTags(t),
  });

  const report = await run(adapter, engine, { dryRun });
  console.log(`\n${dryRun ? '[DRY RUN] ' : ''}Playlist plan for ${adapter.name}:`);
  for (const b of report.buckets) {
    console.log(`  ${b.playlistName}: ${b.total} tracks (+${b.toAdd} -${b.toRemove})`);
  }
  console.log(`  Unclassified: ${report.unresolved} tracks`);
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
