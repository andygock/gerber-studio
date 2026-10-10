import next from 'eslint-config-next/core-web-vitals';
import tseslint from 'typescript-eslint';

const config = [
  { ignores: ['**/dist/**', '**/.next/**', '**/node_modules/**', 'artifacts/**', '**/next-env.d.ts', 'tests/fixtures/official/downloads/**'] },
  ...next,
  ...tseslint.configs.recommended,
  { settings: { next: { rootDir: 'apps/web/' } }, rules: { '@typescript-eslint/no-explicit-any': 'error' } },
];

export default config;
