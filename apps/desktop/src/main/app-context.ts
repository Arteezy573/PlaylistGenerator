import { join } from 'node:path';
import {
  makeGenreEngine, makeMbClient, makeLastfmClient, makeFileCache, makeNeteaseAdapter,
} from '@playlist-generator/engine';
import { makeSessionStore, type SessionStore } from './session-store.js';
import { makeQrLogin, type QrApi, type QrCheck } from './netease-qr.js';
import { makeServices, type Services } from './services.js';
import type { SongRow, ClassifiedBucket, SaveGroup, SaveResult } from '../shared/types.js';

export interface AppContext {
  getLoginQr(): Promise<{ qrId: string; qrImageDataUrl: string }>;
  pollLoginStatus(qrId: string): Promise<QrCheck>;
  getSession(): Promise<{ loggedIn: boolean; nickname?: string }>;
  logout(): Promise<void>;
  getLikedSongs(): Promise<SongRow[]>;
  classify(songIds: string[]): Promise<ClassifiedBucket[]>;
  savePlaylists(groups: SaveGroup[]): Promise<SaveResult[]>;
  getLastfmKey(): Promise<string | null>;
  setLastfmKey(key: string): Promise<void>;
}

// `neteaseApi` is the NeteaseCloudMusicApi module (injected so this file has no
// hard dependency on the optional package and stays unit-testable).
export function makeAppContext(deps: {
  userDataDir: string;
  neteaseApi: QrApi & Record<string, (p: any) => Promise<{ body: any }>>;
}): AppContext {
  const store: SessionStore = makeSessionStore(deps.userDataDir);
  const qr = makeQrLogin(deps.neteaseApi);
  let services: Services | null = null;

  function makeSessionAdapter(s: { cookie: string; uid: string }) {
    return makeNeteaseAdapter({ cookie: s.cookie, uid: s.uid, api: deps.neteaseApi as any });
  }

  function buildServices(): Services {
    const session = store.loadSession();
    if (!session) throw new Error('Not logged in');
    const lastfmKey = store.getLastfmKey();
    if (!lastfmKey) throw new Error('Last.fm API key not set (open Settings)');
    const adapter = makeNeteaseAdapter({
      cookie: session.cookie, uid: session.uid, api: deps.neteaseApi as any,
    });
    const engine = makeGenreEngine({
      mb: makeMbClient({}),
      lastfm: makeLastfmClient({ apiKey: lastfmKey }),
      cache: makeFileCache(join(deps.userDataDir, 'genre-cache')),
      getServiceTags: (t) => adapter.getServiceTags(t),
    });
    return makeServices({ adapter, engine });
  }
  const svc = () => (services ??= buildServices());

  return {
    getLoginQr: () => qr.createQr(),
    async pollLoginStatus(qrId) {
      const res = await qr.check(qrId);
      if (res.status === 'confirmed') {
        let status: { body: any };
        try {
          status = await deps.neteaseApi.login_status({ cookie: res.cookie });
        } catch (err) {
          throw new Error(
            `Failed to retrieve your NetEase profile after login: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
        const profile = status.body?.data?.profile ?? status.body?.profile;
        const userId = profile?.userId;
        if (userId === undefined || userId === null || userId === '') {
          throw new Error('Login confirmed but could not read your NetEase profile (no userId). Please try again.');
        }
        store.saveSession({
          cookie: res.cookie,
          uid: String(userId),
          nickname: profile?.nickname,
        });
        services = null; // rebuild with the new session on next use
      }
      return res;
    },
    async getSession() {
      const s = store.loadSession();
      if (!s) return { loggedIn: false };
      const adapter = makeSessionAdapter(s);
      try {
        await adapter.authenticate();
        return { loggedIn: true, nickname: s.nickname };
      } catch {
        store.clearSession();
        services = null;
        return { loggedIn: false };
      }
    },
    async logout() { store.clearSession(); services = null; },
    getLikedSongs: () => svc().getLikedSongs(),
    classify: (ids) => svc().classify(ids),
    savePlaylists: (groups) => svc().savePlaylists(groups),
    async getLastfmKey() { return store.getLastfmKey(); },
    async setLastfmKey(key) { store.setLastfmKey(key); services = null; },
  };
}
