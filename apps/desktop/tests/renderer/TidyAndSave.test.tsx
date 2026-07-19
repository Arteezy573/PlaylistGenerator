import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { TidyAndSave } from '../../src/renderer/screens/TidyAndSave.js';

beforeEach(() => {
  (globalThis as any).window.api = {
    savePlaylists: vi.fn(async (groups) => groups.map((g: any) => ({ name: g.name, playlistId: 'p', added: g.songIds.length }))),
  };
});

describe('TidyAndSave', () => {
  it('saves included buckets as playlists', async () => {
    render(<TidyAndSave classified={[{ bucket: 'Pop', songs: [{ id: 's1', title: 'a', artist: 'x' }] }]} onDone={() => {}} />);
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(window.api.savePlaylists).toHaveBeenCalledWith([{ name: 'Pop', songIds: ['s1'] }]));
    await waitFor(() => expect(screen.getByText(/Created/)).toBeDefined());
  });
});
