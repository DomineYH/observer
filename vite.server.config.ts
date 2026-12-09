// The submit function's bundle (#261): one unminified .mjs with the aliases and supabase-js inside, re-exported by api/submit-run.js.
import { defineConfig } from 'vite';
import { alias } from './aliases';

export default defineConfig({
  resolve: { alias },
  ssr: { noExternal: true },
  build: {
    ssr: 'server/submit-run.ts',
    outDir: 'api/_lib',
    minify: false,
    rollupOptions: { output: { entryFileNames: 'submit-run.mjs' } },
  },
});
