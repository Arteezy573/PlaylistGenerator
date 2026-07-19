import { Track, trackKey } from '../core/domain.js';
import { Bucket, WeightedTag, classifyTags, hasUsableTag } from '../taxonomy.js';
import { Cache } from './cache.js';
import { MbClient } from './musicbrainz.js';
import { LastfmClient } from './lastfm.js';

export interface GenreResult {
  bucket: Bucket;
  source: 'lastfm' | 'lastfm-artist' | 'service' | 'unclassified';
}

export interface GenreEngineDeps {
  mb: MbClient;
  lastfm: LastfmClient;
  cache: Cache;
  getServiceTags: (t: Track) => Promise<string[]>;
}

// Ordered, de-duplicated list of artist names to try for artist-level tags.
// The MusicBrainz-canonical name matches romanization variants, but can also be
// a combined/bilingual form (e.g. "G.E.M. 鄧紫棋") that Last.fm has no tags for,
// while the original service name (e.g. "邓紫棋") does - so try both, plus the
// primary artist when a track credits several (joined with ", ").
export function artistCandidates(canonical: string, original: string): string[] {
  const firstOf = (name: string) => name.split(',')[0].trim();
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of [canonical, original, firstOf(original), firstOf(canonical)]) {
    const t = name.trim();
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

export function makeGenreEngine(deps: GenreEngineDeps) {
  // Run the resolution chain for a track. `canonicalArtist`/`title` are the
  // MusicBrainz-canonicalized identity; `track.artist` is the original name.
  async function classify(track: Track, canonicalArtist: string, title: string): Promise<GenreResult> {
    // Tier 1: Last.fm track-level tags.
    const trackTags = await deps.lastfm.topTags(canonicalArtist, title);
    if (hasUsableTag(trackTags)) {
      return { bucket: classifyTags(trackTags), source: 'lastfm' };
    }
    // Tier 2: Last.fm artist-level tags. Track-level tags are empty for most CJK
    // (and many less-famous Western) tracks, but the artist usually carries
    // genre tags - this tier is what classifies the bulk of a real library.
    for (const candidate of artistCandidates(canonicalArtist, track.artist)) {
      const artistTags = await deps.lastfm.artistTags(candidate);
      if (hasUsableTag(artistTags)) {
        return { bucket: classifyTags(artistTags), source: 'lastfm-artist' };
      }
    }
    // Tier 3: the source service's own tags.
    const serviceTags: WeightedTag[] = (await deps.getServiceTags(track))
      .map((tag) => ({ tag, weight: 1 }));
    if (hasUsableTag(serviceTags)) {
      return { bucket: classifyTags(serviceTags), source: 'service' };
    }
    return { bucket: 'Unclassified', source: 'unclassified' };
  }

  return {
    async resolve(track: Track): Promise<GenreResult> {
      const key = `genre:${trackKey(track)}`;
      const cached = await deps.cache.get<GenreResult>(key);
      if (cached !== null) return cached;

      const match = await deps.mb.lookupRecording(track);
      const artist = match?.artist ?? track.artist;
      const title = match?.title ?? track.title;

      const result = await classify(track, artist, title);

      // Never cache Unclassified: an unmatched track should be retried on later
      // runs so it benefits from coverage improvements instead of being frozen.
      if (result.source !== 'unclassified') {
        await deps.cache.set(key, result);
      }
      return result;
    },
  };
}
