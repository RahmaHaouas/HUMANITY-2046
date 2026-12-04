import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const dataDir = fileURLToPath(new URL('../data', import.meta.url));

export default defineConfig({
  resolve: {
    alias: { '@data': dataDir },
  },
  server: {
    port: 5173,
    // The dataset lives one level up, in ../data (shared with the backend).
    fs: { allow: ['..'] },
    // Mnémo's archive server (backend/, FastAPI). If it is not running, Mnémo answers from local records.
    proxy: { '/api': { target: 'http://127.0.0.1:8000', changeOrigin: true } },
  },
  preview: {
    proxy: { '/api': { target: 'http://127.0.0.1:8000', changeOrigin: true } },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
  },
});
