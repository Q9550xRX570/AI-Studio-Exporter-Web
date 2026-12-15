import fs from 'node:fs';
import path from 'node:path';

/**
 * Generates target-specific Manifest V3 JSON for Gecko/Fenix, Chromium, or Safari.
 * @param {'gecko' | 'chromium' | 'safari'} target
 * @param {string} version
 */
export function generateManifest(target, version) {
  const base = {
    manifest_version: 3,
    name: 'AI Studio Exporter',
    short_name: 'AI Studio Export',
    version,
    description:
      '100% free, GPL-3.0 open-source Google AI Studio exporter & universal viewer for PDF, HTML, MD, TXT, JSON, ZIP and extensionless Drive files.',
    icons: {
      '16': 'icons/icon-16.png',
      '32': 'icons/icon-32.png',
      '48': 'icons/icon-48.png',
      '96': 'icons/icon-96.png',
      '128': 'icons/icon-128.png',
    },
    action: {
      default_title: 'AI Studio Exporter',
      default_popup: 'popup.html',
      default_icon: {
        '16': 'icons/icon-16.png',
        '32': 'icons/icon-32.png',
        '48': 'icons/icon-48.png',
      },
    },
    permissions: ['storage', 'activeTab', 'downloads'],
    host_permissions: ['https://aistudio.google.com/*'],
    content_scripts: [
      {
        matches: ['https://aistudio.google.com/*'],
        js: ['page-bridge.js'],
        run_at: 'document_start',
        world: 'MAIN',
      },
      {
        matches: ['https://aistudio.google.com/*'],
        js: ['content.js'],
        run_at: 'document_start',
      },
    ],
    content_security_policy: {
      extension_pages: "script-src 'self'; object-src 'self'",
    },
  };

  if (target === 'gecko') {
    return {
      ...base,
      background: {
        scripts: ['background.js'],
      },
      browser_specific_settings: {
        gecko: {
          id: 'ai-studio-exporter@q9550xrx570.github.io',
          strict_min_version: '128.0',
          data_collection_permissions: {
            required: ['none'],
          },
        },
        gecko_android: {
          strict_min_version: '128.0',
        },
      },
    };
  }

  if (target === 'safari') {
    return {
      ...base,
      background: {
        service_worker: 'background.js',
        persistent: false,
      },
    };
  }

  // Chromium (Chrome, Edge, Brave, Opera, Vivaldi)
  return {
    ...base,
    background: {
      service_worker: 'background.js',
    },
  };
}

export function writeManifest(target, outDir, rootDir) {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const manifest = generateManifest(target, pkg.version);
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
}
