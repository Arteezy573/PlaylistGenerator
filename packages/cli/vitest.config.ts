import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  test: { environment: 'node' },
  resolve: {
    alias: {
      '@playlist-generator/engine': fileURLToPath(
        new URL('../engine/src/index.ts', import.meta.url),
      ),
    },
  },
});
