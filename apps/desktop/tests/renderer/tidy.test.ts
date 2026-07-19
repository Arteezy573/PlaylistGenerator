import { describe, it, expect } from 'vitest';
import { initTidy, renameBucket, toggleBucket, moveSong, toSaveGroups } from '../../src/renderer/state/tidy.js';

const classified = [
  { bucket: 'Pop', songs: [{ id: 's1', title: 'a', artist: 'x' }] },
  { bucket: 'Unclassified', songs: [{ id: 's2', title: 'b', artist: 'y' }] },
];

describe('tidy state', () => {
  it('initializes buckets included, named by genre', () => {
    const s = initTidy(classified);
    expect(s.map((b) => [b.name, b.included])).toEqual([['Pop', true], ['Unclassified', true]]);
  });
  it('renames a bucket', () => {
    const s = renameBucket(initTidy(classified), 'Pop', 'Chinese Pop');
    expect(s.find((b) => b.id === 'Pop')!.name).toBe('Chinese Pop');
  });
  it('toggles inclusion', () => {
    const s = toggleBucket(initTidy(classified), 'Unclassified');
    expect(s.find((b) => b.id === 'Unclassified')!.included).toBe(false);
  });
  it('moves a song between buckets', () => {
    const s = moveSong(initTidy(classified), 's2', 'Unclassified', 'Pop');
    expect(s.find((b) => b.id === 'Pop')!.songs.map((x) => x.id)).toEqual(['s1', 's2']);
    expect(s.find((b) => b.id === 'Unclassified')!.songs).toEqual([]);
  });
  it('produces save groups only for included, non-empty, named buckets', () => {
    let s = initTidy(classified);
    s = renameBucket(s, 'Pop', 'My Pop');
    s = toggleBucket(s, 'Unclassified'); // exclude
    expect(toSaveGroups(s)).toEqual([{ name: 'My Pop', songIds: ['s1'] }]);
  });
});
