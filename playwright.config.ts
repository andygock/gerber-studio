import { defineConfig } from '@playwright/test';

// Reserved for explicitly requested browser checks from M01 onwards.
export default defineConfig({ testDir: './tests/e2e', use: { baseURL: 'http://localhost:3000' } });
