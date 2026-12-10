import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync, cpSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The version shown on the host pages comes from package.json.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

const server = 'http://localhost:3000';
const here = (path) => fileURLToPath(new URL(path, import.meta.url));

// Cloudflare serves dist/ as static files, so the sample pictures and the data and audio files that the
// Node server serves from seed/ and public/ must be copied in. Only done for `vite build --mode cloudflare`.
function copyStaticForCloudflare() {
  return {
    name: 'copy-static-for-cloudflare',
    apply: 'build',
    closeBundle() {
      for (const [from, to] of [['seed/uploads', 'dist/uploads'], ['public/data', 'dist/data'], ['public/audio', 'dist/audio']]) {
        if (existsSync(here(from))) cpSync(here(from), here(to), { recursive: true });
      }
    },
  };
}

export default defineConfig(({ mode }) => ({
  root: 'client',
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __CLOUDFLARE__: JSON.stringify(mode === 'cloudflare'),
  },
  publicDir: false,
  plugins: [react(), tailwindcss(), ...(mode === 'cloudflare' ? [copyStaticForCloudflare()] : [])],
  build: { outDir: '../dist', emptyOutDir: true },
  server: {
    // Development only. Guests always connect to the production server (npm run show).
    port: 5173,
    proxy: {
      '/api': server,
      '/uploads': server,
      '/data': server,
      '/audio': server,
      '/avatars': server,
      '/socket.io': { target: server, ws: true },
      '/ws': { target: server, ws: true },
    },
  },
}));
