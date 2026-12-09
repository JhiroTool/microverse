import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

/**
 * The engine and domain layers are pure TypeScript, so they are tested in Node
 * with no native runtime. Only those layers are covered here; UI behaviour is
 * verified on a device.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
