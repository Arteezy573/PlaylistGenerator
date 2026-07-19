import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

export interface Cache {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T): Promise<void>;
}

function fileFor(dir: string, key: string): string {
  const hash = createHash('sha1').update(key).digest('hex');
  return join(dir, `${hash}.json`);
}

export function makeFileCache(dir: string): Cache {
  return {
    async get<T>(key: string): Promise<T | null> {
      try {
        const raw = await readFile(fileFor(dir, key), 'utf8');
        return JSON.parse(raw) as T;
      } catch {
        return null;
      }
    },
    async set<T>(key: string, value: T): Promise<void> {
      await mkdir(dir, { recursive: true });
      await writeFile(fileFor(dir, key), JSON.stringify(value), 'utf8');
    },
  };
}
