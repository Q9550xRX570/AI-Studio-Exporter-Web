import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
} from 'pdf-lib';
import { unzlibSync } from 'fflate';
import { ConversationDocument, DEFAULT_EXPORT_OPTIONS } from '../src/core/schema';
import {
  computePixelSignature,
  createBrowserGraphemeRasterizer,
  decodeRegionalIndicatorFlag,
  exportPdfDirect,
  isEmojiGrapheme,
  isRegionalIndicatorFlag,
  PdfFontBundle,
  resolveGraphemeFallback,
} from '../src/core/exporters/pdf';

function loadLocalFontBundle(): PdfFontBundle {
  const dir = path.resolve(process.cwd(), 'public/assets/fonts');
  return {
    regular: new Uint8Array(fs.readFileSync(path.join(dir, 'LiberationSans-Regular.ttf'))),
    bold: new Uint8Array(fs.readFileSync(path.join(dir, 'LiberationSans-Bold.ttf'))),
    mono: new Uint8Array(fs.readFileSync(path.join(dir, 'LiberationMono-Regular.ttf'))),
  };
}

function decodePdfStreamBytes(stream: PDFRawStream): string {
  const filter = stream.dict.get(PDFName.of('Filter'));
  const raw = stream.getContents();
  if (filter instanceof PDFName && filter.asString() === '/FlateDecode') {
    return new TextDecoder('latin1').decode(unzlibSync(raw));
  }
  return new TextDecoder('latin1').decode(raw);
}

function getPageContentStream(pdfDoc: PDFDocument, pageIndex: number): string {
  const page = pdfDoc.getPage(pageIndex);
  const contents = page.node.get(PDFName.of('Contents'));
  const streams: PDFRawStream[] = [];

  if (contents instanceof PDFRef) {
    const obj = pdfDoc.context.lookup(contents);
    if (obj instanceof PDFRawStream) streams.push(obj);
  } else if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i++) {
      const obj = pdfDoc.context.lookup(contents.get(i));
      if (obj instanceof PDFRawStream) streams.push(obj);
    }
  } else if (contents instanceof PDFRawStream) {
    streams.push(contents);
  }

  return streams.map(decodePdfStreamBytes).join('\n');
}

function parseToUnicodeMap(cmapText: string): Map<string, string> {
  const map = new Map<string, string>();
  const bfcharRe = /beginbfchar([\s\S]*?)endbfchar/g;
  let m: RegExpExecArray | null;
  while ((m = bfcharRe.exec(cmapText)) !== null) {
    const lineRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let lm: RegExpExecArray | null;
    while ((lm = lineRe.exec(m[1])) !== null) {
      const srcHex = lm[1].toUpperCase();
      const dstHex = lm[2];
      const codeUnits: number[] = [];
      for (let i = 0; i < dstHex.length; i += 4) {
        codeUnits.push(parseInt(dstHex.slice(i, i + 4), 16));
      }
      map.set(srcHex, String.fromCharCode(...codeUnits));
    }
  }

  const bfrangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = bfrangeRe.exec(cmapText)) !== null) {
    const rangeRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let rm: RegExpExecArray | null;
    while ((rm = rangeRe.exec(m[1])) !== null) {
      const start = parseInt(rm[1], 16);
      const end = parseInt(rm[2], 16);
      const dstStart = parseInt(rm[3], 16);
      const width = rm[1].length;
      for (let c = start; c <= end; c++) {
        const key = c.toString(16).toUpperCase().padStart(width, '0');
        map.set(key, String.fromCodePoint(dstStart + (c - start)));
      }
    }
  }
  return map;
}

function extractRenderedTextFromPdf(pdfDoc: PDFDocument): string {
  const out: string[] = [];

  for (let p = 0; p < pdfDoc.getPageCount(); p++) {
    const page = pdfDoc.getPage(p);
    const resources = page.node.get(PDFName.of('Resources'));
    const resDict = resources instanceof PDFRef ? pdfDoc.context.lookup(resources) : resources;
    const fontMaps = new Map<string, Map<string, string>>();

    if (resDict instanceof PDFDict) {
      const fontsObj = resDict.get(PDFName.of('Font'));
      const fontsDict = fontsObj instanceof PDFRef ? pdfDoc.context.lookup(fontsObj) : fontsObj;
      if (fontsDict instanceof PDFDict) {
        for (const [fontName, fontVal] of fontsDict.entries()) {
          const fDict = fontVal instanceof PDFRef ? pdfDoc.context.lookup(fontVal) : fontVal;
          if (fDict instanceof PDFDict) {
            const toUni = fDict.get(PDFName.of('ToUnicode'));
            const uniStream = toUni instanceof PDFRef ? pdfDoc.context.lookup(toUni) : toUni;
            if (uniStream instanceof PDFRawStream) {
              fontMaps.set(fontName.asString(), parseToUnicodeMap(decodePdfStreamBytes(uniStream)));
            }
          }
        }
      }
    }

    const streamText = getPageContentStream(pdfDoc, p);
    let currentFont = '';
    const lines = streamText.split(/\r?\n/);

    for (const line of lines) {
      const fontMatch = line.match(/^(\/\S+)\s+[\d.]+\s+Tf$/);
      if (fontMatch) {
        currentFont = fontMatch[1];
        continue;
      }

      const hexMatches = line.matchAll(/<([0-9A-Fa-f]+)>/g);
      const cmap = fontMaps.get(currentFont);
      if (cmap) {
        let decoded = '';
        for (const hm of hexMatches) {
          const hex = hm[1].toUpperCase();
          for (let i = 0; i < hex.length; i += 4) {
            const chunk = hex.slice(i, i + 4);
            decoded += cmap.get(chunk) ?? '';
          }
        }
        if (decoded) out.push(decoded);
      }
    }
  }

  return out.join('\n');
}

describe('PDF Engine v3 (Phase 3)', () => {
  it('draws a single unified code-block background BEFORE all code-line text commands (zero descender clipping)', async () => {
    const fonts = loadLocalFontBundle();
    const doc: ConversationDocument = {
      schemaVersion: 'aistudio-exporter/v1',
      id: 'pdf-code-test',
      title: 'Descender Test',
      source: 'aistudio-live',
      exportedAt: '2026-12-15T19:00:00Z',
      messages: [
        {
          id: 'm1',
          index: 0,
          role: 'model',
          parts: [
            {
              type: 'text',
              text: [
                '```python',
                'def load_pretrained_inputs(query_params):',
                '    print("inputs_ready", query_params)',
                '    foo_bar_baz = get_page_glyphs(p, g, y, q)',
                '    return foo_bar_baz',
                '```',
              ].join('\n'),
            },
          ],
        },
      ],
    };

    const bytes = await exportPdfDirect(doc, DEFAULT_EXPORT_OPTIONS, {
      injectedFonts: fonts,
      graphemeRasterizer: () => null,
    });
    const pdfDoc = await PDFDocument.load(bytes);
    const stream = getPageContentStream(pdfDoc, 0);

    // Find the code background fill color (codeBg = rgb(0.94, 0.95, 0.96))
    // In two-pass rendering, there must be exactly ONE codeBg rectangle for this 5-line code block,
    // and ZERO background rectangles interleaved between the code text BT..ET operators.
    const codeBgOps = [...stream.matchAll(/0\.94\s+0\.95\s+0\.96\s+rg/g)];
    expect(codeBgOps).toHaveLength(1);

    const codeBgIndex = codeBgOps[0].index!;
    const afterCodeBg = stream.slice(codeBgIndex);
    // pdf-lib emits rectangles as `m ... l ... l ... l h f` (one close-path + fill per rectangle).
    // For the entire 5-line code block, there must be exactly ONE filled rectangle path (`h\nf`),
    // drawn BEFORE ALL code-line `BT` text blocks!
    const fillRectMatches = [...afterCodeBg.matchAll(/\bh\s+f\b/g)];
    expect(fillRectMatches).toHaveLength(1);

    const rectFillPos = fillRectMatches[0].index!;
    const btMatches = [...afterCodeBg.matchAll(/\bBT\b/g)];
    expect(btMatches.length).toBeGreaterThanOrEqual(5); // PYTHON + 4 code lines (+ footer)
    expect(btMatches[0].index!).toBeGreaterThan(rectFillPos);
  });

  it('renders Markdown headings, bold, inline code, lists, blockquotes, and tables without leaking raw ### or ** syntax', async () => {
    const fonts = loadLocalFontBundle();
    const doc: ConversationDocument = {
      schemaVersion: 'aistudio-exporter/v1',
      id: 'pdf-md-test',
      title: 'Markdown Rendering Test',
      source: 'aistudio-live',
      exportedAt: '2026-12-15T19:00:00Z',
      messages: [
        {
          id: 'm1',
          index: 0,
          role: 'model',
          parts: [
            {
              type: 'text',
              text: [
                '### 1. Önemli Başlık',
                '',
                'Bu paragrafta **kalın vurgu**, *italik metin* ve `inline_code_var` yer alır.',
                '',
                '- Birinci liste öğesi',
                '- İkinci liste öğesi',
                '',
                '> Bu bir alıntı bloğudur.',
                '',
                '| Özellik | Durum |',
                '| --- | --- |',
                '| Two-Pass PDF | Aktif |',
              ].join('\n'),
            },
          ],
        },
      ],
    };

    const bytes = await exportPdfDirect(doc, DEFAULT_EXPORT_OPTIONS, {
      injectedFonts: fonts,
      graphemeRasterizer: () => null,
    });
    const pdfDoc = await PDFDocument.load(bytes);
    const extractedText = extractRenderedTextFromPdf(pdfDoc);

    expect(extractedText).toContain('1. Önemli Başlık');
    expect(extractedText).toContain('kalın vurgu');
    expect(extractedText).toContain('inline_code_var');
    expect(extractedText).toContain('Birinci liste öğesi');
    expect(extractedText).toContain('Bu bir alıntı bloğudur.');
    expect(extractedText).toContain('Two-Pass PDF');
    expect(extractedText).toContain('Aktif');

    // Must NEVER emit raw Markdown syntax tokens into rendered PDF text
    expect(extractedText).not.toContain('###');
    expect(extractedText).not.toContain('**');
  });

  it('handles 🇹🇷, 🫡, ▶️ graphemes, decodes regional indicator flags, and rejects .notdef tofu renders', async () => {
    expect(isEmojiGrapheme('🇹🇷')).toBe(true);
    expect(isEmojiGrapheme('🫡')).toBe(true);
    expect(isEmojiGrapheme('▶️')).toBe(true);
    expect(isEmojiGrapheme('▶')).toBe(true);
    expect(isEmojiGrapheme('◀')).toBe(true);
    expect(isEmojiGrapheme('ğ')).toBe(false);

    expect(isRegionalIndicatorFlag('🇹🇷')).toBe(true);
    expect(isRegionalIndicatorFlag('🫡')).toBe(false);
    expect(decodeRegionalIndicatorFlag('🇹🇷')).toBe('[TR]');
    expect(decodeRegionalIndicatorFlag('🇺🇸')).toBe('[US]');

    expect(resolveGraphemeFallback('🇹🇷')).toBe('[TR]');
    expect(resolveGraphemeFallback('🫡')).toBe('[o7]');
    expect(resolveGraphemeFallback('▶️')).toBe('[>]');
    expect(resolveGraphemeFallback('▶')).toBe('[>]');
    expect(resolveGraphemeFallback('◀️')).toBe('[<]');

    // Test tofu pixel signature rejection via mocked browser Canvas
    const tofuPixels = new Uint8ClampedArray(64 * 64 * 4);
    for (let i = 0; i < 120; i++) {
      // Monochrome box pixels simulating a .notdef tofu rectangle
      tofuPixels[i * 4] = 30;
      tofuPixels[i * 4 + 1] = 30;
      tofuPixels[i * 4 + 2] = 30;
      tofuPixels[i * 4 + 3] = 255;
    }
    const realColoredEmojiPixels = new Uint8ClampedArray(64 * 64 * 4);
    for (let i = 200; i < 360; i++) {
      realColoredEmojiPixels[i * 4] = 240;
      realColoredEmojiPixels[i * 4 + 1] = 180;
      realColoredEmojiPixels[i * 4 + 2] = 20;
      realColoredEmojiPixels[i * 4 + 3] = 255;
    }

    const sigTofu = computePixelSignature(tofuPixels);
    const sigReal = computePixelSignature(realColoredEmojiPixels);
    expect(sigTofu.hasColor).toBe(false);
    expect(sigReal.hasColor).toBe(true);
    expect(sigTofu.signature).not.toBe(sigReal.signature);

    let lastDrawn = '';
    const fakeCtx = {
      clearRect: vi.fn(),
      fillText: vi.fn((text: string) => {
        lastDrawn = text;
      }),
      getImageData: vi.fn(() => ({
        data: lastDrawn === '✅' ? realColoredEmojiPixels : tofuPixels,
      })),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      textAlign: 'center',
      textBaseline: 'middle',
      fillStyle: '#000',
      font: '',
    };
    const origDocument = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = {
      createElement: () => ({
        width: 64,
        height: 64,
        getContext: () => fakeCtx,
        toDataURL: () =>
          'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      }),
    };

    try {
      const rasterizer = createBrowserGraphemeRasterizer();
      // 🫡 returns identical tofu pixels to \uFFFF -> MUST be rejected (null)
      expect(rasterizer('🫡', 'rgb(0,0,0)', true)).toBeNull();
      // ✅ returns distinct colored pixels -> accepted
      expect(rasterizer('✅', 'rgb(0,0,0)', true)).not.toBeNull();
      // 🇹🇷 with monochrome/tofu pixels -> falls back to crisp generated flag badge PNG
      expect(rasterizer('🇹🇷', 'rgb(0,0,0)', true)).not.toBeNull();
    } finally {
      (globalThis as { document?: unknown }).document = origDocument;
    }

    // End-to-end PDF fallback text test when rasterizer returns null (e.g. tofu rejected)
    const fonts = loadLocalFontBundle();
    const doc: ConversationDocument = {
      schemaVersion: 'aistudio-exporter/v1',
      id: 'pdf-emoji-fallback',
      title: 'Emoji Fallback Test',
      source: 'aistudio-live',
      exportedAt: '2026-12-15T19:00:00Z',
      messages: [
        {
          id: 'm1',
          index: 0,
          role: 'user',
          parts: [{ type: 'text', text: 'Selam 🇹🇷 🫡 ▶️' }],
        },
      ],
    };

    const bytes = await exportPdfDirect(doc, DEFAULT_EXPORT_OPTIONS, {
      injectedFonts: fonts,
      graphemeRasterizer: () => null,
    });
    const pdfDoc = await PDFDocument.load(bytes);
    const extracted = extractRenderedTextFromPdf(pdfDoc);
    expect(extracted).toContain('[TR]');
    expect(extracted).toContain('[o7]');
    expect(extracted).toContain('[>]');
  });

  it('prioritizes real conversation date over export timestamp and never mislabels export time as chat date', async () => {
    const fonts = loadLocalFontBundle();

    // Case 1: Real conversation timestamp exists
    const docWithChatDate: ConversationDocument = {
      schemaVersion: 'aistudio-exporter/v1',
      id: 'date-1',
      title: 'Tarih Testi 1',
      source: 'aistudio-live',
      createdAt: '2026-11-10T09:15:00Z',
      updatedAt: '2026-11-10T10:30:00Z',
      exportedAt: '2026-12-15T19:05:08Z',
      messages: [{ id: 'm1', index: 0, role: 'user', parts: [{ type: 'text', text: 'Merhaba' }] }],
    };

    const pdf1 = await PDFDocument.load(
      await exportPdfDirect(docWithChatDate, DEFAULT_EXPORT_OPTIONS, {
        injectedFonts: fonts,
        graphemeRasterizer: () => null,
      })
    );
    const text1 = extractRenderedTextFromPdf(pdf1);
    expect(text1).toContain('Sohbet Tarihi: 2026-11-10 10:30:00');
    expect(text1).not.toContain('2026-12-15 19:05:08');

    // Case 2: No conversation timestamp -> label explicitly as "Dışa Aktarma:" (not "Tarih:")
    const docWithoutChatDate: ConversationDocument = {
      schemaVersion: 'aistudio-exporter/v1',
      id: 'date-2',
      title: 'Tarih Testi 2',
      source: 'aistudio-live',
      exportedAt: '2026-12-15T19:05:08Z',
      messages: [{ id: 'm1', index: 0, role: 'user', parts: [{ type: 'text', text: 'Merhaba' }] }],
    };

    const pdf2 = await PDFDocument.load(
      await exportPdfDirect(docWithoutChatDate, DEFAULT_EXPORT_OPTIONS, {
        injectedFonts: fonts,
        graphemeRasterizer: () => null,
      })
    );
    const text2 = extractRenderedTextFromPdf(pdf2);
    expect(text2).toContain('Dışa Aktarma: 2026-12-15 19:05:08');
    expect(text2).not.toMatch(/(?<!Sohbet )Tarih:/);
  });

  it('respects includeWatermark true and false in both PDF metadata and page footer', async () => {
    const fonts = loadLocalFontBundle();
    const doc: ConversationDocument = {
      schemaVersion: 'aistudio-exporter/v1',
      id: 'wm-test',
      title: 'Filigran Testi',
      source: 'aistudio-live',
      exportedAt: '2026-12-15T19:00:00Z',
      messages: [{ id: 'm1', index: 0, role: 'user', parts: [{ type: 'text', text: 'Test' }] }],
    };

    const withWmPdf = await PDFDocument.load(
      await exportPdfDirect(
        doc,
        { ...DEFAULT_EXPORT_OPTIONS, includeWatermark: true },
        { injectedFonts: fonts, graphemeRasterizer: () => null }
      )
    );
    expect(withWmPdf.getCreator()).toContain('AI Studio Exporter');
    expect(extractRenderedTextFromPdf(withWmPdf)).toContain('AI Studio Exporter  -  1 / 1');

    const withoutWmPdf = await PDFDocument.load(
      await exportPdfDirect(
        doc,
        { ...DEFAULT_EXPORT_OPTIONS, includeWatermark: false },
        { injectedFonts: fonts, graphemeRasterizer: () => null }
      )
    );
    expect(withoutWmPdf.getCreator() ?? '').toBe('');
    const noWmText = extractRenderedTextFromPdf(withoutWmPdf);
    expect(noWmText).toContain('1 / 1');
    expect(noWmText).not.toContain('AI Studio Exporter');
  });
});
