import { describe, it, expect } from 'vitest';
import { trackKey, Track } from '../../src/core/domain.js';

const base: Track = { id: '1', title: 'City Pop', artist: '山下達郎', sourceService: 'test' };

describe('trackKey', () => {
  it('uses ISRC when present', () => {
    expect(trackKey({ ...base, isrc: 'JPAB01234567' })).toBe('isrc:JPAB01234567');
  });
  it('falls back to normalized artist|title, case/space-insensitive', () => {
    expect(trackKey({ ...base, title: '  City   POP ' })).toBe('name:山下達郎|city pop');
  });
});
