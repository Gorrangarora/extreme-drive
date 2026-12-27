import { defineConfig } from 'vitest/config';

// The server is installed independently of the Next.js client in CI.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/__tests__/**/*.test.ts'],
  },
});
