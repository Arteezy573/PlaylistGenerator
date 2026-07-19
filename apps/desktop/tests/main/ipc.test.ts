import { describe, it, expect, vi } from 'vitest';
import { registerIpc } from '../../src/main/ipc.js';

function fakeIpc() {
  const handlers = new Map<string, (...a: any[]) => any>();
  return {
    ipc: { handle: (ch: string, fn: any) => handlers.set(ch, fn) },
    invoke: (ch: string, ...args: any[]) => handlers.get(ch)!({}, ...args),
    channels: () => [...handlers.keys()],
  };
}

function fakeCtx() {
  return {
    getLoginQr: vi.fn(async () => ({ qrId: 'k', qrImageDataUrl: 'img' })),
    pollLoginStatus: vi.fn(async () => ({ status: 'pending' as const })),
    getSession: vi.fn(async () => ({ loggedIn: false })),
    logout: vi.fn(async () => {}),
    getLikedSongs: vi.fn(async () => []),
    classify: vi.fn(async () => []),
    savePlaylists: vi.fn(async () => []),
    getLastfmKey: vi.fn(async () => null),
    setLastfmKey: vi.fn(async () => {}),
  };
}

describe('registerIpc', () => {
  it('registers a channel per API method', () => {
    const { ipc, channels } = fakeIpc();
    registerIpc(ipc, fakeCtx() as any);
    expect(channels().sort()).toEqual([
      'classify', 'getLastfmKey', 'getLikedSongs', 'getLoginQr',
      'getSession', 'logout', 'pollLoginStatus', 'savePlaylists', 'setLastfmKey',
    ]);
  });
  it('forwards args and returns results', async () => {
    const { ipc, invoke } = fakeIpc();
    const ctx = fakeCtx();
    registerIpc(ipc, ctx as any);
    expect(await invoke('getLoginQr')).toEqual({ qrId: 'k', qrImageDataUrl: 'img' });
    await invoke('setLastfmKey', 'abc');
    expect(ctx.setLastfmKey).toHaveBeenCalledWith('abc');
  });
});
