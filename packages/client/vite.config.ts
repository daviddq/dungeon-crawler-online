import { defaultClientConditions, defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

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
    chunkSizeWarningLimit: 1200,
  },
});
