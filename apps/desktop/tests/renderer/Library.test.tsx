import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { Library } from '../../src/renderer/screens/Library.js';

beforeEach(() => {
  (globalThis as any).window.api = {
    getLikedSongs: vi.fn(async () => [
      { id: 's1', title: '晴天', artist: '周杰伦' },
      { id: 's2', title: 'Puppets', artist: 'Metallica' },
    ]),
    classify: vi.fn(async () => [{ bucket: 'Pop', songs: [{ id: 's1', title: '晴天', artist: '周杰伦' }] }]),
  };
});

describe('Library', () => {
  it('loads songs, selects one, and classifies', async () => {
    const onClassified = vi.fn();
    render(<Library onClassified={onClassified} />);
    await waitFor(() => expect(screen.getByText('晴天')).toBeDefined());
    fireEvent.click(screen.getByLabelText('select 晴天'));
    fireEvent.click(screen.getByText(/Organize selected/));
    await waitFor(() => expect(onClassified).toHaveBeenCalledWith([
      { bucket: 'Pop', songs: [{ id: 's1', title: '晴天', artist: '周杰伦' }] },
    ]));
    expect((window.api.classify as any)).toHaveBeenCalledWith(['s1']);
  });
});
