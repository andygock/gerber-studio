import { defineConfig } from '@playwright/test';

// Reserved for explicitly requested browser checks from M01 onwards.
// The e2e directory currently holds captured evidence and stress inputs, not Playwright spec files; keep browser execution opt-in per repository policy.
export default defineConfig({ testDir: './tests/e2e', use: { baseURL: 'http://localhost:3000' } });
