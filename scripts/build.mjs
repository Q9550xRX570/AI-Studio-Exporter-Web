import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { writeManifest } from './manifest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const VALID_TARGETS = ['gecko', 'chromium', 'safari'];

async function buildTarget(target) {
  const outDir = path.join(rootDir, 'dist', target);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  console.log(`\n[build] Building extension target: ${target} -> ${outDir}`);

  // Pass 1: Extension HTML pages (popup.html, viewer.html) + public/ assets (icons, fonts)
  await build({
    root: rootDir,
    base: './',
    publicDir: path.join(rootDir, 'public'),
    esbuild: {
      jsx: 'automatic',
      jsxImportSource: 'preact',
    },
    define: {
      __EXT_TARGET__: JSON.stringify(target),
    },
    build: {
      outDir,
      emptyOutDir: true,
      sourcemap: false,
      minify: 'esbuild',
      target: 'es2022',
      rollupOptions: {
        input: {
          popup: path.join(rootDir, 'popup.html'),
          viewer: path.join(rootDir, 'viewer.html'),
        },
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              return 'vendor';
            }
          },
        },
      },
    },
  });

  // Pass 2-4: Self-contained classic IIFE bundles for background, content, and page-bridge scripts
  const scripts = [
    { name: 'background', entry: path.join(rootDir, 'src/background/index.ts'), fileName: 'background.js' },
    { name: 'content', entry: path.join(rootDir, 'src/content/content.ts'), fileName: 'content.js' },
    { name: 'pageBridge', entry: path.join(rootDir, 'src/content/page-bridge.ts'), fileName: 'page-bridge.js' },
  ];

  for (const script of scripts) {
    await build({
      root: rootDir,
      publicDir: false,
      define: {
        __EXT_TARGET__: JSON.stringify(target),
      },
      build: {
        outDir,
        emptyOutDir: false,
        sourcemap: false,
        minify: 'esbuild',
        target: 'es2022',
        lib: {
          entry: script.entry,
          name: `AiStudioExporter_${script.name}`,
          formats: ['iife'],
          fileName: () => script.fileName,
        },
        rollupOptions: {
          output: {
            inlineDynamicImports: true,
          },
        },
      },
    });
  }

  // Pass 5: Emit target-specific manifest.json
  writeManifest(target, outDir, rootDir);
  console.log(`[build] Completed target: ${target}`);
}

async function main() {
  const arg = process.argv[2] || 'gecko';
  const targets = arg === 'all' ? VALID_TARGETS : [arg];

  for (const t of targets) {
    if (!VALID_TARGETS.includes(t)) {
      console.error(`Unknown target "${t}". Use one of: ${VALID_TARGETS.join(', ')}, all`);
      process.exit(1);
    }
    await buildTarget(t);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
