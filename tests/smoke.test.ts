import { describe, it, expect } from 'vitest';
import { greeting } from '../src/index.js';

describe('smoke', () => {
  it('module loads', () => {
    expect(greeting()).toBe('playlist-generator');
  });
});
