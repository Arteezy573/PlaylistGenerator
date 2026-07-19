import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopApi } from '../shared/api.js';

const api: DesktopApi = {
  getLoginQr: () => ipcRenderer.invoke('getLoginQr'),
  pollLoginStatus: (qrId) => ipcRenderer.invoke('pollLoginStatus', qrId),
  getSession: () => ipcRenderer.invoke('getSession'),
  logout: () => ipcRenderer.invoke('logout'),
  getLikedSongs: () => ipcRenderer.invoke('getLikedSongs'),
  classify: (ids) => ipcRenderer.invoke('classify', ids),
  savePlaylists: (groups) => ipcRenderer.invoke('savePlaylists', groups),
  getLastfmKey: () => ipcRenderer.invoke('getLastfmKey'),
  setLastfmKey: (key) => ipcRenderer.invoke('setLastfmKey', key),
};
contextBridge.exposeInMainWorld('api', api);
