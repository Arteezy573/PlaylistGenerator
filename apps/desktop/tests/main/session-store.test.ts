import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeSessionStore } from '../../src/main/session-store.js';

let dir: string;
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

describe('session store', () => {
  it('returns null before any session is saved', () => {
    dir = mkdtempSync(join(tmpdir(), 'sess-'));
    expect(makeSessionStore(dir).loadSession()).toBeNull();
  });
  it('round-trips a session and clears it', () => {
    dir = mkdtempSync(join(tmpdir(), 'sess-'));
    const store = makeSessionStore(dir);
    store.saveSession({ cookie: 'c', uid: '42', nickname: 'Jie' });
    expect(makeSessionStore(dir).loadSession()).toEqual({ cookie: 'c', uid: '42', nickname: 'Jie' });
    store.clearSession();
    expect(makeSessionStore(dir).loadSession()).toBeNull();
  });
  it('round-trips the last.fm key', () => {
    dir = mkdtempSync(join(tmpdir(), 'sess-'));
    const store = makeSessionStore(dir);
    expect(store.getLastfmKey()).toBeNull();
    store.setLastfmKey('abc');
    expect(makeSessionStore(dir).getLastfmKey()).toBe('abc');
  });
  it('clearing the session does not wipe the last.fm key', () => {
    dir = mkdtempSync(join(tmpdir(), 'sess-'));
    const store = makeSessionStore(dir);
    store.setLastfmKey('k');
    store.saveSession({ cookie: 'c', uid: '42', nickname: 'Jie' });
    store.clearSession();
    expect(store.getLastfmKey()).toBe('k');
  });
});
