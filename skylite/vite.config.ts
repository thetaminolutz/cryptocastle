import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { offlinePlugin } from './build/offline-plugin';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 4000, assetsInlineLimit: 0 },
  worker: { format: 'es' },
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [offlinePlugin(pkg.version)],
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60000 }
} as any);
