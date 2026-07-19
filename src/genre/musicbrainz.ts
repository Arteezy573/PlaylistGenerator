import { Track } from '../core/domain.js';

export interface MbMatch { mbid: string; artist: string; title: string; }
export interface MbClient { lookupRecording(track: Track): Promise<MbMatch | null>; }

const UA = 'playlist-generator/0.1 ( https://github.com/local/playlist-generator )';

function escapeLucene(s: string): string {
  return s.replace(/[+\-&|!(){}\[\]^"~*?:\\/]/g, '\\$&');
}

function buildQuery(track: Track): string {
  if (track.isrc) return `isrc:${track.isrc}`;
  return `recording:"${escapeLucene(track.title)}" AND artist:"${escapeLucene(track.artist)}"`;
}

export function makeMbClient(deps: { fetchFn?: typeof fetch } = {}): MbClient {
  const fetchFn = deps.fetchFn ?? fetch;
  return {
    async lookupRecording(track: Track): Promise<MbMatch | null> {
      const url = new URL('https://musicbrainz.org/ws/2/recording');
      url.searchParams.set('query', buildQuery(track));
      url.searchParams.set('fmt', 'json');
      url.searchParams.set('limit', '1');
      const res = await fetchFn(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        recordings?: Array<{ id: string; title: string; 'artist-credit'?: Array<{ name: string }> }>;
      };
      const top = data.recordings?.[0];
      if (!top) return null;
      return {
        mbid: top.id,
        title: top.title,
        artist: top['artist-credit']?.[0]?.name ?? track.artist,
      };
    },
  };
}
