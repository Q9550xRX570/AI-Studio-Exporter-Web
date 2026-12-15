import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { DEFAULT_EXPORT_OPTIONS } from '../src/core/schema';
import {
  importConversationFromBytes,
  importConversationFromBytesAsync,
  importConversationFromText,
} from '../src/core/importers';
import { exportSelfContainedHtml } from '../src/core/exporters/html';
import { exportMarkdown } from '../src/core/exporters/markdown';
import { exportPlainText } from '../src/core/exporters/text';
import { exportZipArchive } from '../src/core/exporters/zip';
import { exportPdfDirect, PdfFontBundle } from '../src/core/exporters/pdf';

function loadLocalFonts(): PdfFontBundle {
  const dir = path.resolve(process.cwd(), 'public/assets/fonts');
  return {
    regular: new Uint8Array(fs.readFileSync(path.join(dir, 'LiberationSans-Regular.ttf'))),
    bold: new Uint8Array(fs.readFileSync(path.join(dir, 'LiberationSans-Bold.ttf'))),
    mono: new Uint8Array(fs.readFileSync(path.join(dir, 'LiberationMono-Regular.ttf'))),
  };
}

const RAW_SAMPLE = {
  runSettings: { model: 'models/gemini-2.5-flash', temperature: 0.4 },
  systemInstruction: { parts: [{ text: 'Kısa ve net cevap ver.' }] },
  chunkedPrompt: {
    chunks: [
      { role: 'user', text: 'Merhaba! İstanbul hakkında 1 cümle yaz. 🚀🇹🇷' },
      { role: 'model', isThought: true, text: 'İstanbul iki kıtayı birleştiren şehir.' },
      { role: 'model', text: 'İstanbul, Asya ve Avrupa kıtalarını birleştiren eşsiz bir şehirdir. ✨' },
    ],
  },
};

describe('Universal content-sniffing file importers', () => {
  it('imports an extensionless official Google Drive file by content sniffing', () => {
    const bytes = new TextEncoder().encode(JSON.stringify(RAW_SAMPLE));
    const res = importConversationFromBytes(bytes, 'Istanbul_Sohbeti_Uzantisiz');

    expect(res.detectedFormat).toBe('aistudio-drive-raw');
    expect(res.document.title).toBe('Istanbul_Sohbeti_Uzantisiz');
    expect(res.document.messages).toHaveLength(2);
    expect(res.document.messages[1].parts[0].type).toBe('thought');
  });

  it('losslessly re-imports our self-contained HTML export', () => {
    const initial = importConversationFromText(JSON.stringify(RAW_SAMPLE), 'HTML_Roundtrip');
    const html = exportSelfContainedHtml(initial.document, DEFAULT_EXPORT_OPTIONS);
    const reimported = importConversationFromText(html, 'HTML_Roundtrip.html');

    expect(reimported.detectedFormat).toBe('exporter-html');
    expect(reimported.document.messages).toHaveLength(2);
    expect(reimported.document.systemInstruction).toBe('Kısa ve net cevap ver.');
    expect(reimported.document.runSettings?.model).toBe('models/gemini-2.5-flash');
  });

  it('losslessly re-imports our exported PDF via embedded conversation attachment (never raw %PDF- binary)', async () => {
    const initial = importConversationFromText(JSON.stringify(RAW_SAMPLE), 'PDF_Roundtrip');
    const pdfBytes = await exportPdfDirect(initial.document, DEFAULT_EXPORT_OPTIONS, loadLocalFonts());
    const outcome = await importConversationFromBytesAsync(pdfBytes, 'PDF_Roundtrip.pdf');

    expect(outcome.kind).toBe('conversation');
    if (outcome.kind === 'conversation') {
      expect(outcome.detectedFormat).toBe('exporter-pdf');
      expect(outcome.document.title).toBe('PDF_Roundtrip');
      expect(outcome.document.messages).toHaveLength(2);
      expect(outcome.document.systemInstruction).toBe('Kısa ve net cevap ver.');
      expect(outcome.document.messages[1].parts.some((p) => p.type === 'thought')).toBe(true);
    }
  });

  it('detects external PDFs without embedded metadata as external-pdf instead of decoding raw binary text', async () => {
    const externalPdf = await PDFDocument.create();
    externalPdf.addPage();
    const bytes = await externalPdf.save();

    const outcome = await importConversationFromBytesAsync(bytes, 'dis-belge.pdf');
    expect(outcome.kind).toBe('external-pdf');
    if (outcome.kind === 'external-pdf') {
      expect(outcome.pageCount).toBe(1);
    }
  });

  it('rejects unsupported raw binary files cleanly instead of showing garbled text', async () => {
    const garbage = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00, 0x00, 0x0d]);
    await expect(importConversationFromBytesAsync(garbage, 'random.bin')).rejects.toThrow();
  });

  it('imports Obsidian Markdown with frontmatter and [!thought] callouts', () => {
    const initial = importConversationFromText(JSON.stringify(RAW_SAMPLE), 'ObsidianTest');
    const md = exportMarkdown(initial.document, {
      ...DEFAULT_EXPORT_OPTIONS,
      markdownStyle: 'obsidian',
    });
    const parsed = importConversationFromText(md, 'ObsidianTest.md');

    expect(parsed.detectedFormat).toBe('markdown');
    expect(parsed.document.messages).toHaveLength(2);
    expect(parsed.document.messages[1].parts.some((p) => p.type === 'thought')).toBe(true);
  });

  it('imports plain text conversation turns', () => {
    const initial = importConversationFromText(JSON.stringify(RAW_SAMPLE), 'PlainText');
    const txt = exportPlainText(initial.document, DEFAULT_EXPORT_OPTIONS);
    const parsed = importConversationFromText(txt, 'PlainText.txt');

    expect(parsed.detectedFormat).toBe('text');
    expect(parsed.document.messages).toHaveLength(2);
  });

  it('imports ZIP archives exported by the extension', async () => {
    const initial = importConversationFromText(JSON.stringify(RAW_SAMPLE), 'ZipArchive');
    const zipBytes = await exportZipArchive(initial.document, {
      ...DEFAULT_EXPORT_OPTIONS,
      zipFormats: ['json', 'raw', 'md', 'txt'],
    });
    const reimported = importConversationFromBytes(zipBytes, 'ZipArchive.zip');

    expect(reimported.detectedFormat).toBe('zip');
    expect(reimported.document.messages).toHaveLength(2);
  });
});
