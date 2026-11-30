import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Limit concurrent jsdom workers so storage and canvas tests can settle on developer machines and CI.
  test: { include: ['tests/unit/**/*.test.ts'], maxWorkers: 3, testTimeout: 60_000 },
});
