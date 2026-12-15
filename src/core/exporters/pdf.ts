import { PDFDocument, PDFFont, PDFImage, PDFPage, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { strToU8 } from 'fflate';
import { ConversationDocument, ExportOptions } from '../schema';
import { getExtensionURL } from '../../platform/browser-api';
import { filterConversation } from './filter';
import { exportSelfContainedHtml } from './html';

export const PDF_EMBEDDED_DATA_FILENAME = 'aistudio-export-data.json';

export interface PdfFontBundle {
  regular: Uint8Array;
  bold: Uint8Array;
  mono: Uint8Array;
}

export type GraphemeRasterizer = (
  grapheme: string,
  colorCss: string,
  isEmoji: boolean
) => Uint8Array | null;

export interface PdfDirectOptions {
  injectedFonts?: PdfFontBundle;
  graphemeRasterizer?: GraphemeRasterizer;
}

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN_X = 46;
const MARGIN_TOP = 50;
const MARGIN_BOTTOM = 48;
const CONTENT_WIDTH = A4_WIDTH - MARGIN_X * 2;

let cachedFonts: PdfFontBundle | null = null;

async function fetchFontBytes(relativePath: string): Promise<Uint8Array> {
  const url = getExtensionURL(relativePath);
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to load font asset: ${relativePath} (${res.status})`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

async function loadDefaultFonts(): Promise<PdfFontBundle> {
  if (cachedFonts) return cachedFonts;
  const [regular, bold, mono] = await Promise.all([
    fetchFontBytes('assets/fonts/LiberationSans-Regular.ttf'),
    fetchFontBytes('assets/fonts/LiberationSans-Bold.ttf'),
    fetchFontBytes('assets/fonts/LiberationMono-Regular.ttf'),
  ]);
  cachedFonts = { regular, bold, mono };
  return cachedFonts;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Segments a string into user-perceived grapheme clusters so multi-codepoint emojis
 * (ZWJ families/professions, flags, skin tones, keycaps, variation selectors) stay intact.
 */
export function segmentGraphemes(text: string): string[] {
  const IntlAny = Intl as unknown as {
    Segmenter?: new (
      locale?: string,
      opts?: { granularity: 'grapheme' | 'word' | 'sentence' }
    ) => { segment(input: string): Iterable<{ segment: string }> };
  };

  if (typeof IntlAny.Segmenter === 'function') {
    const seg = new IntlAny.Segmenter(undefined, { granularity: 'grapheme' });
    const out: string[] = [];
    for (const item of seg.segment(text)) {
      out.push(item.segment);
    }
    return out;
  }

  return Array.from(text);
}

const EMOJI_REGEX = /[\p{Extended_Pictographic}\p{Regional_Indicator}]|\uFE0F|\u200D|\u20E3/u;

export function isEmojiGrapheme(grapheme: string): boolean {
  return EMOJI_REGEX.test(grapheme);
}

/**
 * Clean fallback text when Canvas rasterization is unavailable (e.g. headless Node tests)
 * so PDF output NEVER emits .notdef tofu rectangles.
 */
const SYMBOL_FALLBACK_MAP: Record<string, string> = {
  '✦': '*',
  '✧': '*',
  '★': '*',
  '☆': '*',
  '✓': '[v]',
  '✔': '[v]',
  '✅': '[OK]',
  '✗': '[x]',
  '✘': '[x]',
  '❌': '[X]',
  '⚠': '[!]',
  '⚠️': '[!]',
  '→': '->',
  '←': '<-',
  '↔': '<->',
  '⇒': '=>',
  '⇐': '<=',
  '•': '-',
  '·': '.',
  '—': '--',
  '–': '-',
  '…': '...',
  '“': '"',
  '”': '"',
  '‘': "'",
  '’': "'",
  '📎': '[Ek]',
  '💭': '[Dusunme]',
  '📂': '[Dosya]',
  '✨': '*',
  '🚀': '',
};

function canFontRenderGrapheme(grapheme: string, supportedCodePoints: Set<number>): boolean {
  if (!grapheme) return true;
  if (isEmojiGrapheme(grapheme)) return false;

  const cps: number[] = [];
  for (const ch of grapheme) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined) cps.push(cp);
  }
  if (cps.length === 0) return false;
  // Combining marks or multi-codepoint sequences outside single BMP glyph are safer via canvas if unsupported
  return cps.every((cp) => supportedCodePoints.has(cp));
}

/**
 * Browser-side offscreen Canvas rasterizer for full-color emojis & missing Unicode glyphs.
 * Uses the OS/Firefox native emoji font (Twemoji Mozilla on Firefox Desktop, Noto Color Emoji on Fenix Android,
 * Segoe UI Emoji on Windows, Apple Color Emoji on macOS/iOS) with zero extra bundle size.
 */
function defaultBrowserGraphemeRasterizer(
  grapheme: string,
  colorCss: string,
  isEmoji: boolean
): Uint8Array | null {
  if (typeof document === 'undefined') return null;

  try {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.clearRect(0, 0, size, size);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = colorCss;
    ctx.font = isEmoji
      ? '48px "Twemoji Mozilla", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'
      : '46px system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif';

    ctx.fillText(grapheme, size / 2, size / 2 + 2);

    // Verify that real non-transparent pixels were drawn
    const pixels = ctx.getImageData(0, 0, size, size).data;
    let nonEmptyPixels = 0;
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] > 12) {
        nonEmptyPixels++;
        if (nonEmptyPixels >= 6) break;
      }
    }
    if (nonEmptyPixels < 6) return null;

    const dataUrl = canvas.toDataURL('image/png');
    const b64 = dataUrl.split(',')[1];
    if (!b64) return null;
    return base64ToUint8Array(b64);
  } catch {
    return null;
  }
}

type InlineToken =
  | { kind: 'text'; text: string; width: number }
  | { kind: 'image'; cacheKey: string; pngBytes: Uint8Array; width: number };

interface FontContext {
  font: PDFFont;
  charset: Set<number>;
}

function rgbToCss(color: ReturnType<typeof rgb>): string {
  const c = color as unknown as { red?: number; green?: number; blue?: number };
  const r = Math.round((c.red ?? 0.12) * 255);
  const g = Math.round((c.green ?? 0.13) * 255);
  const b = Math.round((c.blue ?? 0.16) * 255);
  return `rgb(${r},${g},${b})`;
}

/**
 * Converts raw text into mixed inline tokens (native PDF text runs + inline rasterized emoji/glyph PNGs),
 * guaranteeing zero .notdef tofu boxes.
 */
function tokenizeLineRuns(
  rawLine: string,
  fontCtx: FontContext,
  fontSize: number,
  colorCss: string,
  rasterizer: GraphemeRasterizer,
  pngCache: Map<string, Uint8Array | null>
): InlineToken[] {
  const graphemes = segmentGraphemes(rawLine);
  const tokens: InlineToken[] = [];
  let textBuf = '';

  const flushText = () => {
    if (!textBuf) return;
    tokens.push({
      kind: 'text',
      text: textBuf,
      width: fontCtx.font.widthOfTextAtSize(textBuf, fontSize),
    });
    textBuf = '';
  };

  for (const g of graphemes) {
    // Strip zero-width invisible controls
    if (/^[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B\u200C\uFEFF]$/.test(g)) {
      continue;
    }

    if (canFontRenderGrapheme(g, fontCtx.charset)) {
      textBuf += g;
      continue;
    }

    const emoji = isEmojiGrapheme(g);
    const cacheKey = `${emoji ? 'e' : 'g'}:${emoji ? '' : colorCss}:${g}`;
    let pngBytes: Uint8Array | null;
    if (pngCache.has(cacheKey)) {
      pngBytes = pngCache.get(cacheKey)!;
    } else {
      pngBytes = rasterizer(g, colorCss, emoji);
      pngCache.set(cacheKey, pngBytes);
    }

    if (pngBytes) {
      flushText();
      tokens.push({
        kind: 'image',
        cacheKey,
        pngBytes,
        width: fontSize * 1.12,
      });
    } else {
      // Safe text fallback (never emit an unsupported codepoint that renders as a tofu box)
      const mapped = SYMBOL_FALLBACK_MAP[g];
      if (mapped !== undefined) {
        for (const ch of mapped) {
          const cp = ch.codePointAt(0);
          if (cp !== undefined && fontCtx.charset.has(cp)) {
            textBuf += ch;
          }
        }
      }
      // If unmapped and cannot be rasterized, skip cleanly rather than drawing a tofu rectangle
    }
  }

  flushText();
  return tokens;
}

/**
 * Splits a paragraph into wrapped visual lines supporting mixed native text + inline emoji PNGs.
 */
function wrapRichParagraph(
  text: string,
  fontCtx: FontContext,
  fontSize: number,
  maxWidth: number,
  colorCss: string,
  rasterizer: GraphemeRasterizer,
  pngCache: Map<string, Uint8Array | null>
): InlineToken[][] {
  const cleaned = text.replace(/\r\n/g, '\n').replace(/\t/g, '  ');
  const rawLines = cleaned.split('\n');
  const wrappedLines: InlineToken[][] = [];

  for (const rawLine of rawLines) {
    if (!rawLine.trim()) {
      wrappedLines.push([]);
      continue;
    }

    const rawTokens = tokenizeLineRuns(rawLine, fontCtx, fontSize, colorCss, rasterizer, pngCache);
    // Split text tokens into word/whitespace pieces for natural wrapping
    const pieces: InlineToken[] = [];
    for (const tok of rawTokens) {
      if (tok.kind === 'image') {
        pieces.push(tok);
      } else {
        const subWords = tok.text.split(/(\s+)/);
        for (const sw of subWords) {
          if (!sw) continue;
          pieces.push({
            kind: 'text',
            text: sw,
            width: fontCtx.font.widthOfTextAtSize(sw, fontSize),
          });
        }
      }
    }

    let currentLine: InlineToken[] = [];
    let currentWidth = 0;

    const pushCurrentLine = () => {
      // Trim trailing whitespace-only token
      while (
        currentLine.length > 0 &&
        currentLine[currentLine.length - 1].kind === 'text' &&
        !(currentLine[currentLine.length - 1] as { kind: 'text'; text: string }).text.trim()
      ) {
        currentLine.pop();
      }
      wrappedLines.push(currentLine);
      currentLine = [];
      currentWidth = 0;
    };

    for (const piece of pieces) {
      if (currentWidth + piece.width <= maxWidth) {
        currentLine.push(piece);
        currentWidth += piece.width;
      } else if (currentLine.length === 0 && piece.kind === 'text') {
        // Hard-wrap single overly long word (URLs, code identifiers, etc.)
        let chunk = '';
        let chunkW = 0;
        for (const ch of piece.text) {
          const cw = fontCtx.font.widthOfTextAtSize(ch, fontSize);
          if (chunkW + cw > maxWidth && chunk.length > 0) {
            wrappedLines.push([{ kind: 'text', text: chunk, width: chunkW }]);
            chunk = ch;
            chunkW = cw;
          } else {
            chunk += ch;
            chunkW += cw;
          }
        }
        if (chunk) {
          currentLine.push({ kind: 'text', text: chunk, width: chunkW });
          currentWidth = chunkW;
        }
      } else {
        pushCurrentLine();
        if (piece.kind === 'text' && !piece.text.trim()) {
          continue;
        }
        currentLine.push(piece);
        currentWidth = piece.width;
      }
    }

    if (currentLine.length > 0) {
      pushCurrentLine();
    }
  }

  return wrappedLines;
}

interface Segment {
  kind: 'text' | 'code';
  content: string;
  language?: string;
}

function splitMarkdownCodeFences(text: string): Segment[] {
  const segments: Segment[] = [];
  const regex = /```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const before = text.slice(lastIndex, match.index).trim();
      if (before) segments.push({ kind: 'text', content: before });
    }
    segments.push({
      kind: 'code',
      language: match[1] || undefined,
      content: match[2].replace(/\n$/, ''),
    });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    const rest = text.slice(lastIndex).trim();
    if (rest) segments.push({ kind: 'text', content: rest });
  }

  return segments.length > 0 ? segments : [{ kind: 'text', content: text }];
}

/**
 * Direct client-side searchable PDF generator powered by pdf-lib + bundled Liberation TTF fonts,
 * with inline full-color emoji & missing-glyph Canvas PNG rendering and lossless embedded JSON attachment.
 */
export async function exportPdfDirect(
  doc: ConversationDocument,
  options: ExportOptions,
  injectedOrOpts?: PdfFontBundle | PdfDirectOptions
): Promise<Uint8Array> {
  const directOpts: PdfDirectOptions =
    injectedOrOpts && 'regular' in injectedOrOpts
      ? { injectedFonts: injectedOrOpts }
      : (injectedOrOpts ?? {});

  const filtered = filterConversation(doc, options);
  const isTr = options.locale === 'tr';
  const fonts = directOpts.injectedFonts ?? (await loadDefaultFonts());
  const rasterizer = directOpts.graphemeRasterizer ?? defaultBrowserGraphemeRasterizer;

  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(filtered.title);
  if (options.includeWatermark !== false) {
    pdf.setCreator('AI Studio Exporter (GPL-3.0)');
    pdf.setProducer('AI Studio Exporter pdf-lib engine');
  }

  // Attach canonical conversation JSON inside the PDF so opening it in Studio Viewer is 100% lossless!
  const embedPayload = { ...filtered, rawOriginal: undefined };
  await pdf.attach(strToU8(JSON.stringify(embedPayload)), PDF_EMBEDDED_DATA_FILENAME, {
    mimeType: 'application/json',
    description: 'AI Studio Exporter lossless conversation payload',
    creationDate: new Date(),
    modificationDate: new Date(),
  });

  const regularFont = await pdf.embedFont(fonts.regular, { subset: true });
  const boldFont = await pdf.embedFont(fonts.bold, { subset: true });
  const monoFont = await pdf.embedFont(fonts.mono, { subset: true });

  const regularCtx: FontContext = { font: regularFont, charset: new Set(regularFont.getCharacterSet()) };
  const boldCtx: FontContext = { font: boldFont, charset: new Set(boldFont.getCharacterSet()) };
  const monoCtx: FontContext = { font: monoFont, charset: new Set(monoFont.getCharacterSet()) };

  const pngCache = new Map<string, Uint8Array | null>();
  const embeddedGlyphCache = new Map<string, PDFImage>();

  async function getEmbeddedGlyphImage(cacheKey: string, pngBytes: Uint8Array): Promise<PDFImage> {
    const existing = embeddedGlyphCache.get(cacheKey);
    if (existing) return existing;
    const img = await pdf.embedPng(pngBytes);
    embeddedGlyphCache.set(cacheKey, img);
    return img;
  }

  const isAntigravity = options.themePreset === 'antigravity';
  const accentColor = isAntigravity ? rgb(0.31, 0.27, 0.9) : rgb(0.1, 0.45, 0.91);
  const textColor = rgb(0.12, 0.13, 0.16);
  const mutedColor = rgb(0.42, 0.45, 0.5);
  const userBg = isAntigravity ? rgb(0.93, 0.94, 0.99) : rgb(0.91, 0.94, 0.99);
  const thoughtBg = rgb(0.95, 0.96, 0.97);
  const codeBg = rgb(0.94, 0.95, 0.96);
  const borderColor = rgb(0.82, 0.85, 0.89);

  const pages: PDFPage[] = [];
  let page = pdf.addPage([A4_WIDTH, A4_HEIGHT]);
  pages.push(page);
  let cursorY = A4_HEIGHT - MARGIN_TOP;

  function ensureSpace(neededHeight: number): void {
    if (cursorY - neededHeight < MARGIN_BOTTOM) {
      page = pdf.addPage([A4_WIDTH, A4_HEIGHT]);
      pages.push(page);
      cursorY = A4_HEIGHT - MARGIN_TOP;
    }
  }

  async function drawRichParagraph(
    paragraphText: string,
    opts: {
      fontCtx: FontContext;
      size: number;
      lineHeight: number;
      x: number;
      maxWidth: number;
      color: ReturnType<typeof rgb>;
      bg?: ReturnType<typeof rgb>;
      bgX?: number;
      bgWidth?: number;
      leftAccent?: ReturnType<typeof rgb>;
    }
  ): Promise<void> {
    const colorCss = rgbToCss(opts.color);
    const lines = wrapRichParagraph(
      paragraphText,
      opts.fontCtx,
      opts.size,
      opts.maxWidth,
      colorCss,
      rasterizer,
      pngCache
    );

    for (const tokens of lines) {
      ensureSpace(opts.lineHeight + 2);
      if (opts.bg && opts.bgX !== undefined && opts.bgWidth !== undefined) {
        page.drawRectangle({
          x: opts.bgX,
          y: cursorY - opts.lineHeight + 3,
          width: opts.bgWidth,
          height: opts.lineHeight + 1,
          color: opts.bg,
        });
      }
      if (opts.leftAccent && opts.bgX !== undefined) {
        page.drawRectangle({
          x: opts.bgX,
          y: cursorY - opts.lineHeight + 3,
          width: 3,
          height: opts.lineHeight + 1,
          color: opts.leftAccent,
        });
      }

      let cursorX = opts.x;
      const baselineY = cursorY - opts.size;

      for (const tok of tokens) {
        if (tok.kind === 'text') {
          if (tok.text.length > 0) {
            page.drawText(tok.text, {
              x: cursorX,
              y: baselineY,
              size: opts.size,
              font: opts.fontCtx.font,
              color: opts.color,
            });
          }
          cursorX += tok.width;
        } else {
          try {
            const img = await getEmbeddedGlyphImage(tok.cacheKey, tok.pngBytes);
            const drawSize = opts.size * 1.06;
            page.drawImage(img, {
              x: cursorX,
              y: baselineY - opts.size * 0.16,
              width: drawSize,
              height: drawSize,
            });
          } catch {
            // Skip malformed glyph PNG gracefully
          }
          cursorX += tok.width;
        }
      }

      cursorY -= opts.lineHeight;
    }
  }

  // Title header
  await drawRichParagraph(filtered.title, {
    fontCtx: boldCtx,
    size: 17,
    lineHeight: 22,
    x: MARGIN_X,
    maxWidth: CONTENT_WIDTH,
    color: accentColor,
  });
  cursorY -= 4;

  // Subtitle / metadata line
  const metaItems: string[] = [];
  if (filtered.runSettings?.model) metaItems.push(`Model: ${filtered.runSettings.model}`);
  if (filtered.runSettings?.temperature !== undefined) {
    metaItems.push(`Temp: ${filtered.runSettings.temperature}`);
  }
  if (filtered.runSettings?.topP !== undefined) metaItems.push(`Top-P: ${filtered.runSettings.topP}`);
  if (filtered.runSettings?.maxOutputTokens !== undefined) {
    metaItems.push(`Max Tokens: ${filtered.runSettings.maxOutputTokens}`);
  }
  if (options.includeMetadata) {
    metaItems.push(
      `${isTr ? 'Tarih' : 'Exported'}: ${filtered.exportedAt.slice(0, 19).replace('T', ' ')}`
    );
  }

  if (metaItems.length > 0) {
    await drawRichParagraph(metaItems.join('  |  '), {
      fontCtx: regularCtx,
      size: 9,
      lineHeight: 13,
      x: MARGIN_X,
      maxWidth: CONTENT_WIDTH,
      color: mutedColor,
    });
  }

  // Divider line
  ensureSpace(12);
  page.drawLine({
    start: { x: MARGIN_X, y: cursorY - 2 },
    end: { x: A4_WIDTH - MARGIN_X, y: cursorY - 2 },
    thickness: 0.8,
    color: borderColor,
  });
  cursorY -= 14;

  // System Instruction box
  if (filtered.systemInstruction) {
    const sysHeading = isTr ? 'SİSTEM TALİMATI' : 'SYSTEM INSTRUCTION';
    await drawRichParagraph(sysHeading, {
      fontCtx: boldCtx,
      size: 9.5,
      lineHeight: 14,
      x: MARGIN_X + 10,
      maxWidth: CONTENT_WIDTH - 18,
      color: accentColor,
      bg: thoughtBg,
      bgX: MARGIN_X,
      bgWidth: CONTENT_WIDTH,
      leftAccent: accentColor,
    });
    await drawRichParagraph(filtered.systemInstruction, {
      fontCtx: regularCtx,
      size: 9.5,
      lineHeight: 13.5,
      x: MARGIN_X + 10,
      maxWidth: CONTENT_WIDTH - 18,
      color: textColor,
      bg: thoughtBg,
      bgX: MARGIN_X,
      bgWidth: CONTENT_WIDTH,
      leftAccent: accentColor,
    });
    cursorY -= 12;
  }

  // Conversation turns
  for (const msg of filtered.messages) {
    ensureSpace(36);
    const roleLabel =
      msg.role === 'user'
        ? isTr
          ? 'KULLANICI'
          : 'USER'
        : msg.role === 'system'
          ? 'SYSTEM'
          : 'MODEL';

    const metaBits: string[] = [];
    if (msg.timestamp) metaBits.push(msg.timestamp);
    if (msg.tokenCount !== undefined) metaBits.push(`${msg.tokenCount} tokens`);
    const headerText = metaBits.length > 0 ? `${roleLabel}   (${metaBits.join(' · ')})` : roleLabel;

    // Role banner bar
    await drawRichParagraph(headerText, {
      fontCtx: boldCtx,
      size: 9.5,
      lineHeight: 19,
      x: MARGIN_X + 8,
      maxWidth: CONTENT_WIDTH - 16,
      color: msg.role === 'user' ? accentColor : textColor,
      bg: msg.role === 'user' ? userBg : thoughtBg,
      bgX: MARGIN_X,
      bgWidth: CONTENT_WIDTH,
    });
    cursorY -= 6;

    for (const part of msg.parts) {
      if (part.type === 'thought') {
        const label = isTr ? 'Düşünme Süreci' : 'Thinking Process';
        await drawRichParagraph(label, {
          fontCtx: boldCtx,
          size: 9,
          lineHeight: 13,
          x: MARGIN_X + 10,
          maxWidth: CONTENT_WIDTH - 18,
          color: mutedColor,
          bg: thoughtBg,
          bgX: MARGIN_X,
          bgWidth: CONTENT_WIDTH,
          leftAccent: borderColor,
        });
        await drawRichParagraph(part.text.trim(), {
          fontCtx: regularCtx,
          size: 9,
          lineHeight: 13,
          x: MARGIN_X + 10,
          maxWidth: CONTENT_WIDTH - 18,
          color: mutedColor,
          bg: thoughtBg,
          bgX: MARGIN_X,
          bgWidth: CONTENT_WIDTH,
          leftAccent: borderColor,
        });
        cursorY -= 8;
      } else if (part.type === 'text') {
        const segments = splitMarkdownCodeFences(part.text);
        for (const seg of segments) {
          if (seg.kind === 'code') {
            if (seg.language) {
              await drawRichParagraph(seg.language.toUpperCase(), {
                fontCtx: boldCtx,
                size: 8,
                lineHeight: 12,
                x: MARGIN_X + 10,
                maxWidth: CONTENT_WIDTH - 18,
                color: mutedColor,
                bg: codeBg,
                bgX: MARGIN_X,
                bgWidth: CONTENT_WIDTH,
              });
            }
            await drawRichParagraph(seg.content, {
              fontCtx: monoCtx,
              size: 8.5,
              lineHeight: 12,
              x: MARGIN_X + 10,
              maxWidth: CONTENT_WIDTH - 18,
              color: textColor,
              bg: codeBg,
              bgX: MARGIN_X,
              bgWidth: CONTENT_WIDTH,
            });
            cursorY -= 6;
          } else {
            await drawRichParagraph(seg.content, {
              fontCtx: regularCtx,
              size: 10.5,
              lineHeight: 15,
              x: MARGIN_X,
              maxWidth: CONTENT_WIDTH,
              color: textColor,
            });
            cursorY -= 6;
          }
        }
      } else if (part.type === 'code') {
        await drawRichParagraph(part.code, {
          fontCtx: monoCtx,
          size: 8.5,
          lineHeight: 12,
          x: MARGIN_X + 10,
          maxWidth: CONTENT_WIDTH - 18,
          color: textColor,
          bg: codeBg,
          bgX: MARGIN_X,
          bgWidth: CONTENT_WIDTH,
        });
        cursorY -= 6;
      } else if (part.type === 'code_result') {
        await drawRichParagraph(part.output, {
          fontCtx: monoCtx,
          size: 8.5,
          lineHeight: 12,
          x: MARGIN_X + 10,
          maxWidth: CONTENT_WIDTH - 18,
          color: mutedColor,
          bg: codeBg,
          bgX: MARGIN_X,
          bgWidth: CONTENT_WIDTH,
        });
        cursorY -= 6;
      } else if (part.type === 'attachment') {
        let embedded = false;
        if (part.dataBase64 && (part.mimeType === 'image/png' || part.mimeType === 'image/jpeg')) {
          try {
            const imgBytes = base64ToUint8Array(part.dataBase64);
            const img =
              part.mimeType === 'image/png'
                ? await pdf.embedPng(imgBytes)
                : await pdf.embedJpg(imgBytes);
            const maxW = CONTENT_WIDTH;
            const maxH = 260;
            const scale = Math.min(1, maxW / img.width, maxH / img.height);
            const drawW = img.width * scale;
            const drawH = img.height * scale;
            ensureSpace(drawH + 12);
            page.drawImage(img, {
              x: MARGIN_X,
              y: cursorY - drawH,
              width: drawW,
              height: drawH,
            });
            cursorY -= drawH + 10;
            embedded = true;
          } catch {
            embedded = false;
          }
        }
        if (!embedded) {
          const note = `[${isTr ? 'Ek Dosya' : 'Attachment'}: ${part.name || part.mimeType}${part.driveFileId ? ` (Drive ID: ${part.driveFileId})` : ''}]`;
          await drawRichParagraph(note, {
            fontCtx: regularCtx,
            size: 9,
            lineHeight: 13,
            x: MARGIN_X,
            maxWidth: CONTENT_WIDTH,
            color: mutedColor,
          });
          cursorY -= 4;
        }
      }
    }

    cursorY -= 8;
  }

  // Footer with page numbers (and optional AI Studio Exporter watermark, ON by default)
  const totalPages = pages.length;
  const showWatermark = options.includeWatermark !== false;
  for (let i = 0; i < totalPages; i++) {
    const p = pages[i];
    const footer = showWatermark
      ? `AI Studio Exporter  -  ${i + 1} / ${totalPages}`
      : `${i + 1} / ${totalPages}`;
    const w = regularFont.widthOfTextAtSize(footer, 8.5);
    p.drawText(footer, {
      x: A4_WIDTH - MARGIN_X - w,
      y: 24,
      size: 8.5,
      font: regularFont,
      color: mutedColor,
    });
  }

  return pdf.save();
}

/**
 * Opens a print-ready HTML document for desktop browser native Save-as-PDF printing.
 */
export function openPrintToPdfView(doc: ConversationDocument, options: ExportOptions): void {
  const html = exportSelfContainedHtml(doc, { ...options, colorMode: 'light' });
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank');
  if (win) {
    win.addEventListener('load', () => {
      setTimeout(() => {
        try {
          win.print();
        } catch {
          // User can manually print from opened tab
        }
      }, 300);
    });
  }
  setTimeout(() => URL.revokeObjectURL(url), 120_000);
}
