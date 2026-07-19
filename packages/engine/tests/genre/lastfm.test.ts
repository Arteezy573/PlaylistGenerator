import { describe, it, expect } from 'vitest';
import { makeLastfmClient } from '../../src/genre/lastfm.js';

function fakeFetch(body: unknown): typeof fetch {
  return (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
}

function capturingFetch(body: unknown) {
  const calls: Array<{ url: URL }> = [];
  const fetchFn = (async (input: URL | string) => {
    calls.push({ url: new URL(input.toString()) });
    return new Response(JSON.stringify(body), { status: 200 });
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

describe('makeLastfmClient', () => {
  it('returns weighted tags sorted descending', async () => {
    const client = makeLastfmClient({ apiKey: 'k', fetchFn: fakeFetch({
      toptags: { tag: [
        { name: 'mandopop', count: 100 },
        { name: 'pop', count: 60 },
      ] },
    }) });
    expect(await client.topTags('周杰伦', '晴天')).toEqual([
      { tag: 'mandopop', weight: 100 },
      { tag: 'pop', weight: 60 },
    ]);
  });

  it('returns [] when the response has no tags', async () => {
    const client = makeLastfmClient({ apiKey: 'k', fetchFn: fakeFetch({ toptags: { tag: [] } }) });
    expect(await client.topTags('x', 'y')).toEqual([]);
  });

  it('builds correct request to track.gettoptags with artist and track params', async () => {
    const { fetchFn, calls } = capturingFetch({ toptags: { tag: [] } });
    const apiKey = 'test-api-key';
    const client = makeLastfmClient({ apiKey, fetchFn });
    await client.topTags('周杰伦', '晴天');
    expect(calls).toHaveLength(1);
    const params = calls[0].url.searchParams;
    expect(params.get('method')).toBe('track.gettoptags');
    expect(params.get('artist')).toBe('周杰伦');
    expect(params.get('track')).toBe('晴天');
    expect(params.get('api_key')).toBe('test-api-key');
    expect(params.get('format')).toBe('json');
  });

  it('artistTags returns weighted tags sorted descending', async () => {
    const client = makeLastfmClient({ apiKey: 'k', fetchFn: fakeFetch({
      toptags: { tag: [
        { name: 'C-pop', count: 100 },
        { name: 'chinese', count: 80 },
      ] },
    }) });
    expect(await client.artistTags('周杰伦')).toEqual([
      { tag: 'C-pop', weight: 100 },
      { tag: 'chinese', weight: 80 },
    ]);
  });

  it('artistTags returns [] when the response has no tags', async () => {
    const client = makeLastfmClient({ apiKey: 'k', fetchFn: fakeFetch({ toptags: { tag: [] } }) });
    expect(await client.artistTags('x')).toEqual([]);
  });

  it('builds correct request to artist.gettoptags with only the artist param', async () => {
    const { fetchFn, calls } = capturingFetch({ toptags: { tag: [] } });
    const client = makeLastfmClient({ apiKey: 'test-api-key', fetchFn });
    await client.artistTags('周杰伦');
    expect(calls).toHaveLength(1);
    const params = calls[0].url.searchParams;
    expect(params.get('method')).toBe('artist.gettoptags');
    expect(params.get('artist')).toBe('周杰伦');
    expect(params.get('track')).toBeNull();
    expect(params.get('api_key')).toBe('test-api-key');
    expect(params.get('format')).toBe('json');
  });
});
