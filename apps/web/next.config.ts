import { spawnSync } from 'node:child_process';
import type { NextConfig } from 'next';

const commit = spawnSync('git', ['log', '-1', '--format=%cs'], { encoding: 'utf8' });
const config: NextConfig = {
  poweredByHeader: false,
  env: {
    NEXT_PUBLIC_STUDIO_UPDATED_ON: commit.status === 0 ? commit.stdout.trim() : '',
  },
};
export default config;
