import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsDir: 'bundle',
    sourcemap: false,
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    // `npm run pvp` alongside `npm run dev` gives the dev page working rooms
    proxy: {
      '/api': 'http://127.0.0.1:8787',
      '/ws': { target: 'ws://127.0.0.1:8787', ws: true },
    },
  },
});
