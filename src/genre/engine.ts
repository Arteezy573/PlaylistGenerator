import { Track, trackKey } from '../core/domain.js';
import { Bucket, WeightedTag, classifyTags, hasUsableTag } from '../taxonomy.js';
import { Cache } from './cache.js';
import { MbClient } from './musicbrainz.js';
import { LastfmClient } from './lastfm.js';

export interface GenreResult {
  bucket: Bucket;
  source: 'lastfm' | 'service' | 'unclassified';
}

export interface GenreEngineDeps {
  mb: MbClient;
  lastfm: LastfmClient;
  cache: Cache;
  getServiceTags: (t: Track) => Promise<string[]>;
}

export function makeGenreEngine(deps: GenreEngineDeps) {
  return {
    async resolve(track: Track): Promise<GenreResult> {
      const key = `genre:${trackKey(track)}`;
      const cached = await deps.cache.get<GenreResult>(key);
      if (cached !== null) return cached;

      const match = await deps.mb.lookupRecording(track);
      const artist = match?.artist ?? track.artist;
      const title = match?.title ?? track.title;

      const lastfmTags = await deps.lastfm.topTags(artist, title);
      let result: GenreResult;
      if (hasUsableTag(lastfmTags)) {
        result = { bucket: classifyTags(lastfmTags), source: 'lastfm' };
      } else {
        const serviceTags: WeightedTag[] = (await deps.getServiceTags(track))
          .map((tag) => ({ tag, weight: 1 }));
        if (hasUsableTag(serviceTags)) {
          result = { bucket: classifyTags(serviceTags), source: 'service' };
        } else {
          result = { bucket: 'Unclassified', source: 'unclassified' };
        }
      }
      await deps.cache.set(key, result);
      return result;
    },
  };
}
