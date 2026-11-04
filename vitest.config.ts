import { defineConfig } from 'vitest/config';

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  test: {
    include: ['packages/**/src/**/*.test.{ts,tsx}', 'packages/**/test/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['./vitest.temp-ordner.ts'],
  },
});
