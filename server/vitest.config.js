import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.js'], setupFiles: ['tests/setup.js'], globals: true,
    pool: 'forks', maxWorkers: 4, testTimeout: 20_000, hookTimeout: 60_000,
  },
});
