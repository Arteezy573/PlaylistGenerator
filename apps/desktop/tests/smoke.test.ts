import { describe, it, expect } from 'vitest';
import { APP_NAME } from '../src/shared/constants.js';

describe('desktop smoke', () => {
  it('exposes the app name', () => {
    expect(APP_NAME).toBe('NetEase Playlist Organizer');
  });
});
