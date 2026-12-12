import { defaultClientConditions, defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  // Lee VITE_* del .env de la raíz del monorepo.
  envDir: '../..',
  plugins: [tailwindcss()],
  resolve: {
    // Consume @dungeon/shared desde su código fuente (HMR sin compilar shared).
    conditions: ['source', ...defaultClientConditions],
  },
  server: {
    port: 5173,
    strictPort: false,
  },
  build: {
    target: 'es2022',
    // Dos páginas: el juego y el editor de mazmorras.
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        editor: fileURLToPath(new URL('./editor.html', import.meta.url)),
      },
    },
    chunkSizeWarningLimit: 1200,
  },
});
