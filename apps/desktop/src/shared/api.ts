import type { SongRow, ClassifiedBucket, SaveGroup, SaveResult } from './types.js';
import type { QrCheck } from '../main/netease-qr.js';
export type { SongRow, ClassifiedBucket, SaveGroup, SaveResult, QrCheck };

export interface DesktopApi {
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

declare global {
  interface Window { api: DesktopApi }
}
