import { defaultClientConditions, defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  // Reads VITE_* from the .env at the monorepo root.
  envDir: '../..',
  plugins: [tailwindcss()],
  resolve: {
    // Consumes @dungeon/shared from its source code (HMR without building shared).
    conditions: ['source', ...defaultClientConditions],
  },
  server: {
    port: 5173,
    strictPort: false,
  },
  build: {
    target: 'es2022',
    // Two pages: the game and the dungeon editor.
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        editor: fileURLToPath(new URL('./editor.html', import.meta.url)),
      },
    },
    chunkSizeWarningLimit: 1200,
  },
});
