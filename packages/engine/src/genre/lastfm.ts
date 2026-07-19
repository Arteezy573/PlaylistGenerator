import { WeightedTag } from '../taxonomy.js';

export interface LastfmClient {
  /** Track-level top tags (`track.gettoptags`). Often empty for non-Western tracks. */
  topTags(artist: string, title: string): Promise<WeightedTag[]>;
  /** Artist-level top tags (`artist.gettoptags`). The fallback tier that has genre
   *  data when a track has none - essential for CJK and less-famous tracks. */
  artistTags(artist: string): Promise<WeightedTag[]>;
}

export function makeLastfmClient(deps: { apiKey: string; fetchFn?: typeof fetch }): LastfmClient {
  const fetchFn = deps.fetchFn ?? fetch;

  async function getTags(params: Record<string, string>): Promise<WeightedTag[]> {
    const url = new URL('https://ws.audioscrobbler.com/2.0/');
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    url.searchParams.set('api_key', deps.apiKey);
    url.searchParams.set('format', 'json');
    const res = await fetchFn(url);
    if (!res.ok) return [];
    const data = (await res.json()) as {
      toptags?: { tag?: Array<{ name: string; count: number }> };
    };
    const tags = data.toptags?.tag ?? [];
    return tags
      .map((t) => ({ tag: t.name, weight: t.count }))
      .sort((a, b) => b.weight - a.weight);
  }

  return {
    topTags(artist: string, title: string): Promise<WeightedTag[]> {
      return getTags({ method: 'track.gettoptags', artist, track: title });
    },
    artistTags(artist: string): Promise<WeightedTag[]> {
      return getTags({ method: 'artist.gettoptags', artist });
    },
  };
}
