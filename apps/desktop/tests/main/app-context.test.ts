import { describe, it, expect, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeAppContext } from '../../src/main/app-context.js';

let dir: string;
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

function fakeNeteaseApi(over: Partial<Record<string, (p: any) => Promise<{ body: any }>>> = {}) {
  return {
    login_qr_key: vi.fn(async () => ({ body: { data: { unikey: 'UNI-1' } } })),
    login_qr_create: vi.fn(async () => ({ body: { data: { qrimg: 'data:image/png;base64,ABC' } } })),
    login_qr_check: vi.fn(async () => ({ body: { code: 801 } })),
    login_status: vi.fn(async () => ({ body: { data: { profile: null } } })),
    likelist: vi.fn(async () => ({ body: { ids: [] } })),
    ...over,
  };
}

describe('app-context pollLoginStatus', () => {
  it('confirms and saves a session when login_status returns a valid userId', async () => {
    dir = mkdtempSync(join(tmpdir(), 'appctx-'));
    const neteaseApi = fakeNeteaseApi({
      login_qr_check: vi.fn(async () => ({ body: { code: 803, cookie: 'COOKIE' } })),
      login_status: vi.fn(async () => ({ body: { data: { profile: { userId: 42, nickname: 'Jie' } } } })),
    });
    const ctx = makeAppContext({ userDataDir: dir, neteaseApi });

    await expect(ctx.pollLoginStatus('UNI-1')).resolves.toEqual({ status: 'confirmed', cookie: 'COOKIE' });
    await expect(ctx.getSession()).resolves.toEqual({ loggedIn: true, nickname: 'Jie' });
  });

  it('throws and does not save a session when login_status returns no userId', async () => {
    dir = mkdtempSync(join(tmpdir(), 'appctx-'));
    const neteaseApi = fakeNeteaseApi({
      login_qr_check: vi.fn(async () => ({ body: { code: 803, cookie: 'COOKIE' } })),
      login_status: vi.fn(async () => ({ body: { data: { profile: { nickname: 'x' } } } })),
    });
    const ctx = makeAppContext({ userDataDir: dir, neteaseApi });

    await expect(ctx.pollLoginStatus('UNI-1')).rejects.toThrow();
    await expect(ctx.getSession()).resolves.toEqual({ loggedIn: false });
  });

  it('returns pending and saves no session when the QR has not been scanned', async () => {
    dir = mkdtempSync(join(tmpdir(), 'appctx-'));
    const neteaseApi = fakeNeteaseApi({
      login_qr_check: vi.fn(async () => ({ body: { code: 801 } })),
    });
    const ctx = makeAppContext({ userDataDir: dir, neteaseApi });

    await expect(ctx.pollLoginStatus('UNI-1')).resolves.toEqual({ status: 'pending' });
    await expect(ctx.getSession()).resolves.toEqual({ loggedIn: false });
  });
});

describe('app-context getSession revalidation', () => {
  it('clears a saved session and reports loggedOut when the cookie is no longer valid (likelist rejects)', async () => {
    dir = mkdtempSync(join(tmpdir(), 'appctx-'));
    const neteaseApi = fakeNeteaseApi({
      login_qr_check: vi.fn(async () => ({ body: { code: 803, cookie: 'COOKIE' } })),
      login_status: vi.fn(async () => ({ body: { data: { profile: { userId: 42, nickname: 'Jie' } } } })),
    });
    const ctx = makeAppContext({ userDataDir: dir, neteaseApi });
    await ctx.pollLoginStatus('UNI-1');

    // Cookie has since expired: likelist now rejects.
    (neteaseApi as any).likelist = vi.fn(async () => { throw new Error('cookie expired'); });

    await expect(ctx.getSession()).resolves.toEqual({ loggedIn: false });

    // Session must actually be cleared, not just reported as logged out.
    const ctx2 = makeAppContext({ userDataDir: dir, neteaseApi });
    await expect(ctx2.getSession()).resolves.toEqual({ loggedIn: false });
  });

  it('clears a saved session when likelist responds with a failure in-body code', async () => {
    dir = mkdtempSync(join(tmpdir(), 'appctx-'));
    const neteaseApi = fakeNeteaseApi({
      login_qr_check: vi.fn(async () => ({ body: { code: 803, cookie: 'COOKIE' } })),
      login_status: vi.fn(async () => ({ body: { data: { profile: { userId: 42, nickname: 'Jie' } } } })),
    });
    const ctx = makeAppContext({ userDataDir: dir, neteaseApi });
    await ctx.pollLoginStatus('UNI-1');

    (neteaseApi as any).likelist = vi.fn(async () => ({ body: { code: 301 } }));

    await expect(ctx.getSession()).resolves.toEqual({ loggedIn: false });

    const ctx2 = makeAppContext({ userDataDir: dir, neteaseApi });
    await expect(ctx2.getSession()).resolves.toEqual({ loggedIn: false });
  });

  it('keeps a saved session reporting loggedIn when the cookie is still valid', async () => {
    dir = mkdtempSync(join(tmpdir(), 'appctx-'));
    const neteaseApi = fakeNeteaseApi({
      login_qr_check: vi.fn(async () => ({ body: { code: 803, cookie: 'COOKIE' } })),
      login_status: vi.fn(async () => ({ body: { data: { profile: { userId: 42, nickname: 'Jie' } } } })),
    });
    const ctx = makeAppContext({ userDataDir: dir, neteaseApi });
    await ctx.pollLoginStatus('UNI-1');

    await expect(ctx.getSession()).resolves.toEqual({ loggedIn: true, nickname: 'Jie' });
  });
});
