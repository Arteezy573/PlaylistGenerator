import { describe, it, expect } from 'vitest';
import { classifyTags, hasUsableTag } from '../src/taxonomy.js';

describe('classifyTags', () => {
  it('maps mandopop to Pop', () => {
    expect(classifyTags([{ tag: 'mandopop', weight: 100 }])).toBe('Pop');
  });
  it('picks the highest-weighted mapped tag', () => {
    const tags = [
      { tag: 'pop', weight: 40 },
      { tag: 'metal', weight: 90 },
    ];
    expect(classifyTags(tags)).toBe('Metal');
  });
  it('ignores unmapped noise tags', () => {
    const tags = [
      { tag: 'seen live', weight: 100 },
      { tag: 'favorites', weight: 99 },
      { tag: 'j-rock', weight: 10 },
    ];
    expect(classifyTags(tags)).toBe('Rock');
  });
  it('returns Unclassified when nothing maps', () => {
    expect(classifyTags([{ tag: '2010s', weight: 100 }])).toBe('Unclassified');
  });
});

describe('hasUsableTag', () => {
  it('false when only noise', () => {
    expect(hasUsableTag([{ tag: 'favorites', weight: 100 }])).toBe(false);
  });
  it('true when a genre maps', () => {
    expect(hasUsableTag([{ tag: 'city pop', weight: 5 }])).toBe(true);
  });
});
