import { WeightedTag } from '../taxonomy.js';

export interface LastfmClient {
  topTags(artist: string, title: string): Promise<WeightedTag[]>;
}

export function makeLastfmClient(deps: { apiKey: string; fetchFn?: typeof fetch }): LastfmClient {
  const fetchFn = deps.fetchFn ?? fetch;
  return {
    async topTags(artist: string, title: string): Promise<WeightedTag[]> {
      const url = new URL('https://ws.audioscrobbler.com/2.0/');
      url.searchParams.set('method', 'track.gettoptags');
      url.searchParams.set('artist', artist);
      url.searchParams.set('track', title);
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
    },
  };
}
