import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';
import { alias } from './aliases';

// Owner command (npm run deploy:check, docs/deploy.md), not a check: it calls the real deployment and Supabase.
// Variables come from the shell or the git-ignored .env.deploy.local (Vite's file for mode `deploy`).
export default defineConfig({
  resolve: { alias },
  test: {
    environment: 'node',
    include: ['tests/deploy/check.deploy.ts'],
    env: loadEnv('deploy', process.cwd(), ['OBSERVER_', 'VERCEL_', 'SUPABASE_']),
    testTimeout: 60_000,
  },
});
