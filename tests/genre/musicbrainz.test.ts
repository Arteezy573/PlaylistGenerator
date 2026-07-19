import { describe, it, expect } from 'vitest';
import { makeMbClient } from '../../src/genre/musicbrainz.js';
import { Track } from '../../src/core/domain.js';

const track: Track = { id: '1', title: 'Ride On Time', artist: 'Tatsuro Yamashita', sourceService: 'test' };

function fakeFetch(body: unknown): typeof fetch {
  return (async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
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
});
