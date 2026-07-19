import type { AppContext } from './app-context.js';

export interface IpcMainLike {
  handle(channel: string, listener: (event: unknown, ...args: any[]) => any): void;
}

export function registerIpc(ipcMain: IpcMainLike, ctx: AppContext): void {
  ipcMain.handle('getLoginQr', () => ctx.getLoginQr());
  ipcMain.handle('pollLoginStatus', (_e, qrId: string) => ctx.pollLoginStatus(qrId));
  ipcMain.handle('getSession', () => ctx.getSession());
  ipcMain.handle('logout', () => ctx.logout());
  ipcMain.handle('getLikedSongs', () => ctx.getLikedSongs());
  ipcMain.handle('classify', (_e, songIds: string[]) => ctx.classify(songIds));
  ipcMain.handle('savePlaylists', (_e, groups) => ctx.savePlaylists(groups));
  ipcMain.handle('getLastfmKey', () => ctx.getLastfmKey());
  ipcMain.handle('setLastfmKey', (_e, key: string) => ctx.setLastfmKey(key));
}
