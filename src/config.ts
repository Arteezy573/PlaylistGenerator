import { readFile } from 'node:fs/promises';

export interface AppConfig {
  lastfmApiKey: string;
  netease?: { cookie: string; uid: string };
  qqmusic?: Record<string, string>;
}

export async function loadConfig(path: string): Promise<AppConfig> {
  const raw = await readFile(path, 'utf8');
  const cfg = JSON.parse(raw) as Partial<AppConfig>;
  if (!cfg.lastfmApiKey) {
    throw new Error(`Config at ${path} is missing required "lastfmApiKey"`);
  }
  return cfg as AppConfig;
}
