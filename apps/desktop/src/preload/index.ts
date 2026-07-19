import { contextBridge } from 'electron';
contextBridge.exposeInMainWorld('appInfo', { name: 'NetEase Playlist Organizer' });
