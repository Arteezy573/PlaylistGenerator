import { readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export interface Session { cookie: string; uid: string; nickname?: string }

export interface SessionStore {
  loadSession(): Session | null;
  saveSession(s: Session): void;
  clearSession(): void;
  getLastfmKey(): string | null;
  setLastfmKey(key: string): void;
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

export function makeSessionStore(dir: string): SessionStore {
  const sessionFile = join(dir, 'session.json');
  const settingsFile = join(dir, 'settings.json');
  const ensureDir = () => mkdirSync(dir, { recursive: true });
  return {
    loadSession: () => readJson<Session>(sessionFile),
    saveSession: (s) => { ensureDir(); writeFileSync(sessionFile, JSON.stringify(s), 'utf8'); },
    clearSession: () => { try { rmSync(sessionFile, { force: true }); } catch { /* ignore */ } },
    getLastfmKey: () => readJson<{ lastfmKey: string }>(settingsFile)?.lastfmKey ?? null,
    setLastfmKey: (key) => {
      ensureDir();
      writeFileSync(settingsFile, JSON.stringify({ lastfmKey: key }), 'utf8');
    },
  };
}
