import { describe, it, expect } from 'vitest';
import { diffPlaylist } from '../../src/core/diff.js';

describe('diffPlaylist', () => {
  it('computes adds and removes', () => {
    expect(diffPlaylist(['a', 'b'], ['b', 'c'])).toEqual({ toAdd: ['c'], toRemove: ['a'] });
  });
  it('is a no-op when equal', () => {
    expect(diffPlaylist(['a', 'b'], ['a', 'b'])).toEqual({ toAdd: [], toRemove: [] });
  });
});
