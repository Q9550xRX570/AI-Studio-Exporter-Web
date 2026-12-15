import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { ConversationDocument, DEFAULT_EXPORT_OPTIONS } from '../src/core/schema';
import { filterConversation } from '../src/core/exporters/filter';
import { exportMarkdown } from '../src/core/exporters/markdown';
import { exportSelfContainedHtml } from '../src/core/exporters/html';
import {
  exportPdfDirect,
  isEmojiGrapheme,
  PdfFontBundle,
  segmentGraphemes,
} from '../src/core/exporters/pdf';
import { generateExportArtifact } from '../src/core/exporters';
import { generateManifest } from '../scripts/manifest.mjs';

// Valid 1x1 PNG pixel in base64
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const TINY_PNG_BYTES = Uint8Array.from(atob(TINY_PNG_BASE64), (c) => c.charCodeAt(0));

const TEST_DOC: ConversationDocument = {
  schemaVersion: 'aistudio-exporter/v1',
  id: 'doc-test-1',
  title: 'Türkçe Karakter Testi: ğĞüÜşŞıİöÖçÇ 🚀',
  source: 'aistudio-live',
  exportedAt: '2026-12-15T14:00:00Z',
  systemInstruction: 'Her zaman açık kaynak ve ücretsiz çözümler öner.',
  runSettings: {
    model: 'models/gemini-2.5-pro',
    temperature: 0.7,
    topP: 0.9,
    maxOutputTokens: 4096,
  },
  messages: [
    {
      id: 'msg-1',
      index: 0,
      role: 'user',
      timestamp: '2026-12-15T13:59:00Z',
      tokenCount: 12,
      parts: [
        { type: 'text', text: 'Merhaba! Şu resmi, bayrağı 🇹🇷 ve emojileri 🚀🚀✅ incele!' },
        {
          type: 'attachment',
          mimeType: 'image/png',
          name: 'pixel.png',
          dataBase64: TINY_PNG_BASE64,
        },
      ],
    },
    {
      id: 'msg-2',
      index: 1,
      role: 'model',
      timestamp: '2026-12-15T13:59:05Z',
      tokenCount: 55,
      parts: [
        { type: 'thought', text: 'İçsel değerlendirme: ğüşıİöç karakterleri ve 👨‍💻 test ediliyor.' },
        {
          type: 'text',
          text: 'İşte TypeScript örneği:\n\n```ts\nconst selam = "Merhaba Dünya";\nconsole.log(selam);\n```',
        },
      ],
    },
  ],
};

function loadLocalFontBundle(): PdfFontBundle {
  const dir = path.resolve(process.cwd(), 'public/assets/fonts');
  return {
    regular: new Uint8Array(fs.readFileSync(path.join(dir, 'LiberationSans-Regular.ttf'))),
    bold: new Uint8Array(fs.readFileSync(path.join(dir, 'LiberationSans-Bold.ttf'))),
    mono: new Uint8Array(fs.readFileSync(path.join(dir, 'LiberationMono-Regular.ttf'))),
  };
}

describe('Exporters, filtering, PDF engine, and multi-browser manifests', () => {
  it('applies partial selection and content filter toggles accurately', () => {
    const filtered = filterConversation(TEST_DOC, {
      ...DEFAULT_EXPORT_OPTIONS,
      includeThinking: false,
      includeSystemInstruction: false,
      includeRunSettings: false,
      includeMetadata: false,
      includeAttachments: false,
      selectedMessageIds: ['msg-2'],
    });

    expect(filtered.systemInstruction).toBeUndefined();
    expect(filtered.runSettings).toBeUndefined();
    expect(filtered.messages).toHaveLength(1);
    expect(filtered.messages[0].id).toBe('msg-2');
    expect(filtered.messages[0].timestamp).toBeUndefined();
    expect(filtered.messages[0].parts.some((p) => p.type === 'thought')).toBe(false);
  });

  it('produces self-contained HTML containing all 4 theme presets and embedded JSON', () => {
    const html = exportSelfContainedHtml(TEST_DOC, {
      ...DEFAULT_EXPORT_OPTIONS,
      themePreset: 'antigravity',
      colorMode: 'dark',
    });

    expect(html).toContain('data-style="antigravity" data-mode="dark"');
    expect(html).toContain('[data-style="aistudio"][data-mode="dark"]');
    expect(html).toContain('[data-style="aistudio"][data-mode="light"]');
    expect(html).toContain('[data-style="antigravity"][data-mode="dark"]');
    expect(html).toContain('[data-style="antigravity"][data-mode="light"]');
    expect(html).toContain('id="aistudio-export-data"');
  });

  it('produces Obsidian and Standard Markdown variants', () => {
    const obsidian = exportMarkdown(TEST_DOC, {
      ...DEFAULT_EXPORT_OPTIONS,
      markdownStyle: 'obsidian',
    });
    expect(obsidian).toContain('---\ntitle:');
    expect(obsidian).toContain('> [!thought]-');

    const standard = exportMarkdown(TEST_DOC, {
      ...DEFAULT_EXPORT_OPTIONS,
      markdownStyle: 'standard',
    });
    expect(standard).toContain('<details>');
  });

  it('segments multi-codepoint emojis intact and distinguishes them from Turkish letters', () => {
    const segs = segmentGraphemes('ğİ🚀🇹🇷👨‍💻✅');
    expect(segs).toEqual(['ğ', 'İ', '🚀', '🇹🇷', '👨‍💻', '✅']);
    expect(isEmojiGrapheme('ğ')).toBe(false);
    expect(isEmojiGrapheme('İ')).toBe(false);
    expect(isEmojiGrapheme('🚀')).toBe(true);
    expect(isEmojiGrapheme('🇹🇷')).toBe(true);
    expect(isEmojiGrapheme('👨‍💻')).toBe(true);
    expect(isEmojiGrapheme('✅')).toBe(true);
  });

  it('generates a valid searchable Unicode Turkish PDF with cached inline emoji PNGs (no tofu boxes)', async () => {
    const fonts = loadLocalFontBundle();
    const rasterizedCalls: string[] = [];

    const pdfBytes = await exportPdfDirect(TEST_DOC, DEFAULT_EXPORT_OPTIONS, {
      injectedFonts: fonts,
      graphemeRasterizer: (grapheme, _colorCss, isEmoji) => {
        rasterizedCalls.push(grapheme);
        return isEmoji ? TINY_PNG_BYTES : null;
      },
    });

    const header = new TextDecoder().decode(pdfBytes.slice(0, 5));
    expect(header).toBe('%PDF-');

    const loaded = await PDFDocument.load(pdfBytes);
    expect(loaded.getPageCount()).toBeGreaterThanOrEqual(1);

    // Each unique emoji rasterized ONCE (cached even though 🚀 appears multiple times)
    expect(rasterizedCalls).toContain('🚀');
    expect(rasterizedCalls).toContain('🇹🇷');
    expect(rasterizedCalls).toContain('👨‍💻');
    expect(rasterizedCalls).toContain('✅');
    expect(rasterizedCalls.filter((g) => g === '🚀')).toHaveLength(1);
    // Native Turkish letters must NOT fall back to rasterizer
    expect(rasterizedCalls).not.toContain('ğ');
    expect(rasterizedCalls).not.toContain('İ');
    expect(rasterizedCalls).not.toContain('ş');
  });

  it('exports official AI Studio raw file without a file extension', async () => {
    const artifact = await generateExportArtifact(TEST_DOC, 'raw', DEFAULT_EXPORT_OPTIONS);
    expect(artifact.filename.includes('.')).toBe(false);
    const parsed = JSON.parse(new TextDecoder().decode(artifact.bytes));
    expect(parsed.chunkedPrompt.chunks.length).toBeGreaterThan(0);
  });

  it('generates valid browser-specific manifests for Gecko/Fenix, Chromium, and Safari', () => {
    const gecko = generateManifest('gecko', '1.0.0');
    expect(gecko.manifest_version).toBe(3);
    expect((gecko.background as { scripts?: string[] }).scripts).toEqual(['background.js']);
    expect(gecko.browser_specific_settings?.gecko?.id).toBe(
      'ai-studio-exporter@q9550xrx570.github.io'
    );
    expect(gecko.browser_specific_settings?.gecko?.data_collection_permissions).toEqual({
      required: ['none'],
    });
    expect(gecko.browser_specific_settings?.gecko_android?.strict_min_version).toBe('128.0');

    const chromium = generateManifest('chromium', '1.0.0');
    expect((chromium.background as { service_worker?: string }).service_worker).toBe(
      'background.js'
    );
    expect('browser_specific_settings' in chromium).toBe(false);

    const safari = generateManifest('safari', '1.0.0');
    expect((safari.background as { service_worker?: string }).service_worker).toBe('background.js');
  });
});
