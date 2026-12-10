import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { introPlugin } from './scripts/intro-plugin.js';
import { sampleData } from './scripts/sample-data-plugin.js';

const here = path.dirname(fileURLToPath(import.meta.url));

/** The Content-Security-Policy the site is served with (infra/lib/solarsystem-stack.ts; web/test/policy.test.ts holds them equal). */
export const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: https://assets.coingecko.com https://coin-images.coingecko.com",
  "font-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** The headers CloudFront adds, so `vite preview` shows the built site under the real policy. */
const SECURITY_HEADERS = {
  'Content-Security-Policy': CSP,
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

export default defineConfig(({ command, isPreview, mode }) => {
  const env = loadEnv(mode, here, 'VITE_');
  const define: Record<string, string> = {
    'import.meta.env.VITE_DATA_BASE': JSON.stringify(env['VITE_DATA_BASE'] ?? '/data/v1/'),
  };
  // VITE_SAMPLE is '1' in `vite dev`; unset in any build, so also in what `vite preview` serves.
  if (command === 'serve' && isPreview !== true) define['import.meta.env.VITE_SAMPLE'] = JSON.stringify('1');
  return {
    root: here,
    // No index.html fallback: production answers 404 for unknown paths, and app routes are query strings on `/`.
    appType: 'mpa',
    plugins: [react(), sampleData(path.join(here, 'sample/data/v1')), introPlugin(path.join(here, '../.superpowers/video'))],
    define,
    resolve: {
      // The web build reads shared from source, never a possibly stale dist (as vitest.config.mjs does).
      alias: { '@solarsystem/shared': path.join(here, '../shared/src/index.ts') },
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      // font-src and style-src allow 'self' only: never inline an asset as a data: URI.
      assetsInlineLimit: 0,
      // No preload polyfill: the entry is one module, and the polyfill must never become inline script.
      modulePreload: { polyfill: false },
      // The sky's renderer chunk is three.js (about 550 kB, 140 kB gzipped). It is loaded on demand after the page
      // is drawn, never by the entry, so its size is expected: the limit sits above it rather than splitting three.js
      // by hand. The entry script stays far under it.
      chunkSizeWarningLimit: 600,
    },
    preview: { headers: SECURITY_HEADERS },
  };
});
