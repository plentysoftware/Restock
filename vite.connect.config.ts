// 1.2.0: Restock's own web page code that Plenty Connect's Restock page uses (src/connect-tools.ts): spreadsheet
// exports, importing a file, phone backups' locks and the words for Activity, as one ES module for the browser.
// Build with: npm run build:connect-tools. Output: dist-connect/restock-tools.js and its pbkdf2 worker, or
// CONNECT_TOOLS_OUT=<folder>. Plenty Connect copies them into its public/ for each Restock release
// (its vendor/restock/README.md says how).
import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  publicDir: false,
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  // Nothing native: it runs in Plenty Connect's web page.
  resolve: { alias: { '@capacitor/core': fileURLToPath(new URL('./src/server-core/capacitor-shim.ts', import.meta.url)) } },
  worker: { format: 'es' },
  build: {
    lib: { entry: 'src/connect-tools.ts', formats: ['es'], fileName: () => 'restock-tools.js' },
    outDir: process.env.CONNECT_TOOLS_OUT || 'dist-connect',
    emptyOutDir: true,
    minify: true,
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
