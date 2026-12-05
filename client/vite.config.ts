import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// В dev-режиме клиент ходит на /api, Vite проксирует запросы на backend.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
  },
});
