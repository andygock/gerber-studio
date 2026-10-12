import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Keep unit-test discovery explicit: browser evidence under tests/e2e is not executed by Vitest, and the 60-second per-test ceiling accommodates geometry/resource suites; the disposable Git workflow suite overrides it where needed.
  test: { include: ['tests/unit/**/*.test.ts'], testTimeout: 60_000 },
});
