import { describe, it, expect } from 'vitest';
import { makeMbClient } from '../../src/genre/musicbrainz.js';
import { Track } from '../../src/core/domain.js';

const track: Track = { id: '1', title: 'Ride On Time', artist: 'Tatsuro Yamashita', sourceService: 'test' };

function fakeFetch(body: unknown): typeof fetch {
  return (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
}

function capturingFetch(body: unknown) {
  const calls: Array<{ url: URL; init?: RequestInit }> = [];
  const fetchFn = (async (input: URL | string, init?: RequestInit) => {
    calls.push({ url: new URL(input.toString()), init });
    return new Response(JSON.stringify(body), { status: 200 });
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

describe('makeMbClient', () => {
  it('returns the top recording match', async () => {
    const client = makeMbClient({ fetchFn: fakeFetch({
      recordings: [{ id: 'mbid-123', title: 'Ride On Time', 'artist-credit': [{ name: 'Tatsuro Yamashita' }] }],
    }) });
    expect(await client.lookupRecording(track)).toEqual({
      mbid: 'mbid-123', artist: 'Tatsuro Yamashita', title: 'Ride On Time',
    });
  });
  it('returns null when there are no matches', async () => {
    const client = makeMbClient({ fetchFn: fakeFetch({ recordings: [] }) });
    expect(await client.lookupRecording(track)).toBeNull();
  });

  it('requests isrc query when track has an isrc', async () => {
    const { fetchFn, calls } = capturingFetch({ recordings: [] });
    const client = makeMbClient({ fetchFn });
    await client.lookupRecording({ ...track, isrc: 'USRC17607839' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url.searchParams.get('query')).toBe('isrc:USRC17607839');
  });

  it('requests recording+artist query when track has no isrc', async () => {
    const { fetchFn, calls } = capturingFetch({ recordings: [] });
    const client = makeMbClient({ fetchFn });
    await client.lookupRecording(track);
    expect(calls).toHaveLength(1);
    expect(calls[0].url.searchParams.get('query')).toBe(
      'recording:"Ride On Time" AND artist:"Tatsuro Yamashita"',
    );
  });

  it('sets fmt=json and limit=1 on the request URL', async () => {
    const { fetchFn, calls } = capturingFetch({ recordings: [] });
    const client = makeMbClient({ fetchFn });
    await client.lookupRecording(track);
    expect(calls[0].url.searchParams.get('fmt')).toBe('json');
    expect(calls[0].url.searchParams.get('limit')).toBe('1');
  });

  it('sends a non-empty User-Agent header', async () => {
    const { fetchFn, calls } = capturingFetch({ recordings: [] });
    const client = makeMbClient({ fetchFn });
    await client.lookupRecording(track);
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers['User-Agent']).toBeTruthy();
  });

  it('escapes Lucene special characters in the title', async () => {
    const { fetchFn, calls } = capturingFetch({ recordings: [] });
    const client = makeMbClient({ fetchFn });
    await client.lookupRecording({ ...track, title: 'Ride On Time (Live)' });
    const query = calls[0].url.searchParams.get('query');
    expect(query).toContain('Ride On Time \\(Live\\)');
  });
});
