import { PDFDocument, PDFFont, PDFImage, PDFPage, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { strToU8 } from 'fflate';
import { marked, Token, Tokens } from 'marked';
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

// Covers Extended Pictographics, Regional Indicators, play/reverse arrows (▶, ◀),
// Misc Symbols & Dingbats (U+2600–U+27BF), variation selectors, ZWJ, and keycaps.
const EMOJI_REGEX =
  /[\p{Extended_Pictographic}\p{Regional_Indicator}\u25B6\u25C0\u2600-\u27BF]|\uFE0F|\u200D|\u20E3/u;

const REGIONAL_INDICATOR_FLAG_RE = /^[\u{1F1E6}-\u{1F1FF}]{2}$/u;

export function isEmojiGrapheme(grapheme: string): boolean {
  return EMOJI_REGEX.test(grapheme);
}

export function isRegionalIndicatorFlag(grapheme: string): boolean {
  return REGIONAL_INDICATOR_FLAG_RE.test(grapheme);
}

/**
 * Decodes a 2-codepoint Regional Indicator flag emoji (e.g. 🇹🇷 -> "[TR]", 🇺🇸 -> "[US]").
 */
export function decodeRegionalIndicatorFlag(grapheme: string): string | null {
  if (!isRegionalIndicatorFlag(grapheme)) return null;
  const chars = Array.from(grapheme);
  if (chars.length !== 2) return null;
  const c1 = chars[0].codePointAt(0);
  const c2 = chars[1].codePointAt(0);
  if (c1 === undefined || c2 === undefined) return null;
  const iso = String.fromCharCode(65 + (c1 - 0x1f1e6), 65 + (c2 - 0x1f1e6));
  return `[${iso}]`;
}

/**
 * Clean fallback text when Canvas rasterization is unavailable or detects a .notdef tofu box,
 * guaranteeing PDF output NEVER emits blank/broken tofu rectangles.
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
  '▶': '[>]',
  '▶️': '[>]',
  '◀': '[<]',
  '◀️': '[<]',
  '🫡': '[o7]',
  'ℹ': '[i]',
  'ℹ️': '[i]',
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
  '🚀': '[*]',
  '🔥': '[*]',
  '💡': '[!]',
};

export function resolveGraphemeFallback(grapheme: string): string | undefined {
  if (grapheme in SYMBOL_FALLBACK_MAP) {
    return SYMBOL_FALLBACK_MAP[grapheme];
  }
  // Strip optional variation selector-16 and re-check map (e.g. ▶ + FE0F -> ▶)
  const stripped = grapheme.replace(/\uFE0F/g, '');
  if (stripped !== grapheme && stripped in SYMBOL_FALLBACK_MAP) {
    return SYMBOL_FALLBACK_MAP[stripped];
  }
  const flagCode = decodeRegionalIndicatorFlag(grapheme);
  if (flagCode) {
    return flagCode;
  }
  return undefined;
}

function canFontRenderGrapheme(grapheme: string, supportedCodePoints: Set<number>): boolean {
  if (!grapheme) return true;
  if (isEmojiGrapheme(grapheme)) return false;

  const cps: number[] = [];
  for (const ch of grapheme) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined) cps.push(cp);
  }
  if (cps.length === 0) return false;
  return cps.every((cp) => supportedCodePoints.has(cp));
}

export interface PixelSignature {
  nonEmpty: number;
  signature: string;
  hasColor: boolean;
}

/**
 * Computes a compact deterministic pixel fingerprint from an RGBA ImageData buffer
 * to detect blank renders, .notdef tofu boxes, and monochrome-only flag renders (e.g. Windows Segoe UI Emoji).
 */
export function computePixelSignature(pixels: Uint8ClampedArray): PixelSignature {
  let nonEmpty = 0;
  let alphaHash = 2166136261 >>> 0;
  let minIdx = -1;
  let maxIdx = -1;
  let coloredPixels = 0;

  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3];
    if (a > 12) {
      const pxIdx = i >> 2;
      nonEmpty++;
      if (minIdx === -1) minIdx = pxIdx;
      maxIdx = pxIdx;
      // Bucket alpha to absorb minor subpixel antialiasing jitter
      const aBucket = a >> 5;
      alphaHash = Math.imul(alphaHash ^ ((pxIdx & 0xff) ^ (aBucket << 4)), 16777619) >>> 0;

      const r = pixels[i];
      const g = pixels[i + 1];
      const b = pixels[i + 2];
      const maxCh = Math.max(r, g, b);
      const minCh = Math.min(r, g, b);
      if (maxCh - minCh > 18) {
        coloredPixels++;
      }
    }
  }

  return {
    nonEmpty,
    signature: `${nonEmpty}:${minIdx}:${maxIdx}:${alphaHash.toString(16)}`,
    hasColor: coloredPixels >= 6,
  };
}

function renderFlagBadgePng(isoCode: string): Uint8Array | null {
  if (typeof document === 'undefined') return null;
  try {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.clearRect(0, 0, size, size);
    // Clean rounded slate badge with high-contrast ISO country code
    const padX = 4;
    const padY = 12;
    const w = size - padX * 2;
    const h = size - padY * 2;
    const r = 10;

    ctx.fillStyle = isoCode === 'TR' ? '#c8102e' : '#1e3a5f';
    ctx.beginPath();
    ctx.moveTo(padX + r, padY);
    ctx.lineTo(padX + w - r, padY);
    ctx.quadraticCurveTo(padX + w, padY, padX + w, padY + r);
    ctx.lineTo(padX + w, padY + h - r);
    ctx.quadraticCurveTo(padX + w, padY + h, padX + w - r, padY + h);
    ctx.lineTo(padX + r, padY + h);
    ctx.quadraticCurveTo(padX, padY + h, padX, padY + h - r);
    ctx.lineTo(padX, padY + r);
    ctx.quadraticCurveTo(padX, padY, padX + r, padY);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isoCode, size / 2, size / 2 + 1);

    const dataUrl = canvas.toDataURL('image/png');
    const b64 = dataUrl.split(',')[1];
    return b64 ? base64ToUint8Array(b64) : null;
  } catch {
    return null;
  }
}

/**
 * Creates a browser-side offscreen Canvas rasterizer with .notdef tofu detection
 * and cross-platform country-flag badge fallback (so Windows Segoe UI Emoji never outputs
 * blank/tofu or monochrome "TR" letters).
 */
export function createBrowserGraphemeRasterizer(): GraphemeRasterizer {
  const tofuSignaturesByFont = new Map<string, Set<string>>();

  const getTofuSignatures = (
    ctx: CanvasRenderingContext2D,
    size: number,
    fontSpec: string,
    colorCss: string
  ): Set<string> => {
    const cacheKey = `${fontSpec}|${colorCss}`;
    const existing = tofuSignaturesByFont.get(cacheKey);
    if (existing) return existing;

    const sigs = new Set<string>();
    const probes = ['\uFFFF', '\u{10FFFD}', '\u{1F3FF}\u{10FFFD}'];
    for (const probe of probes) {
      ctx.clearRect(0, 0, size, size);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = colorCss;
      ctx.font = fontSpec;
      ctx.fillText(probe, size / 2, size / 2 + 2);
      const sig = computePixelSignature(ctx.getImageData(0, 0, size, size).data);
      if (sig.nonEmpty > 0) {
        sigs.add(sig.signature);
      }
    }

    tofuSignaturesByFont.set(cacheKey, sigs);
    return sigs;
  };

  return (grapheme: string, colorCss: string, isEmoji: boolean): Uint8Array | null => {
    if (typeof document === 'undefined') return null;

    try {
      const size = 64;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;

      const fontSpec = isEmoji
        ? '48px "Twemoji Mozilla", "Apple Color Emoji", "Noto Color Emoji", "Segoe UI Emoji", sans-serif'
        : '46px system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif';

      const tofuSigs = getTofuSignatures(ctx, size, fontSpec, colorCss);

      ctx.clearRect(0, 0, size, size);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = colorCss;
      ctx.font = fontSpec;
      ctx.fillText(grapheme, size / 2, size / 2 + 2);

      const sig = computePixelSignature(ctx.getImageData(0, 0, size, size).data);

      // Country flag fallback when OS font omits flag color glyphs (Windows Segoe UI Emoji)
      if (isRegionalIndicatorFlag(grapheme)) {
        const flagValid = sig.nonEmpty >= 6 && !tofuSigs.has(sig.signature) && sig.hasColor;
        if (!flagValid) {
          const decoded = decodeRegionalIndicatorFlag(grapheme);
          const iso = decoded ? decoded.slice(1, -1) : null;
          if (iso) {
            return renderFlagBadgePng(iso);
          }
          return null;
        }
      } else {
        if (sig.nonEmpty < 6 || tofuSigs.has(sig.signature)) {
          return null;
        }
      }

      const dataUrl = canvas.toDataURL('image/png');
      const b64 = dataUrl.split(',')[1];
      if (!b64) return null;
      return base64ToUint8Array(b64);
    } catch {
      return null;
    }
  };
}

interface FontContext {
  font: PDFFont;
  charset: Set<number>;
}

interface StyledRun {
  text: string;
  fontCtx: FontContext;
  size: number;
  color: ReturnType<typeof rgb>;
  inlineCodeBg?: ReturnType<typeof rgb>;
}

type StyledPiece =
  | {
      kind: 'text';
      text: string;
      width: number;
      fontCtx: FontContext;
      size: number;
      color: ReturnType<typeof rgb>;
      inlineCodeBg?: ReturnType<typeof rgb>;
    }
  | {
      kind: 'image';
      cacheKey: string;
      pngBytes: Uint8Array;
      width: number;
      size: number;
      inlineCodeBg?: ReturnType<typeof rgb>;
    };

interface StyledVisualLine {
  pieces: StyledPiece[];
  lineHeight: number;
  baseSize: number;
  xOffset: number;
  prefixPiece?: StyledPiece;
}

function rgbToCss(color: ReturnType<typeof rgb>): string {
  const c = color as unknown as { red?: number; green?: number; blue?: number };
  const r = Math.round((c.red ?? 0.12) * 255);
  const g = Math.round((c.green ?? 0.13) * 255);
  const b = Math.round((c.blue ?? 0.16) * 255);
  return `rgb(${r},${g},${b})`;
}

function decodeHtmlEntitiesIfEscaped(text: string, escaped?: boolean): string {
  if (!escaped) return text;
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function tokenizeStyledRun(
  run: StyledRun,
  rasterizer: GraphemeRasterizer,
  pngCache: Map<string, Uint8Array | null>
): StyledPiece[] {
  const colorCss = rgbToCss(run.color);
  const graphemes = segmentGraphemes(run.text);
  const tokens: StyledPiece[] = [];
  let textBuf = '';

  const flushText = () => {
    if (!textBuf) return;
    tokens.push({
      kind: 'text',
      text: textBuf,
      width: run.fontCtx.font.widthOfTextAtSize(textBuf, run.size),
      fontCtx: run.fontCtx,
      size: run.size,
      color: run.color,
      inlineCodeBg: run.inlineCodeBg,
    });
    textBuf = '';
  };

  for (const g of graphemes) {
    if (/^[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B\u200C\uFEFF]$/.test(g)) {
      continue;
    }

    if (canFontRenderGrapheme(g, run.fontCtx.charset)) {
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
        width: run.size * 1.12,
        size: run.size,
        inlineCodeBg: run.inlineCodeBg,
      });
    } else {
      const mapped = resolveGraphemeFallback(g);
      if (mapped !== undefined) {
        for (const ch of mapped) {
          const cp = ch.codePointAt(0);
          if (cp !== undefined && run.fontCtx.charset.has(cp)) {
            textBuf += ch;
          }
        }
      }
    }
  }

  flushText();
  return tokens;
}

/**
 * Wraps mixed styled inline runs (regular, bold, inline mono code, links, emojis) into
 * visual lines with natural word boundaries and hard-wrapping for long tokens.
 */
function wrapStyledRuns(
  runs: StyledRun[],
  maxWidth: number,
  lineHeight: number,
  baseSize: number,
  rasterizer: GraphemeRasterizer,
  pngCache: Map<string, Uint8Array | null>,
  options?: {
    preserveEmptyLines?: boolean;
    firstLinePrefix?: StyledPiece;
    xOffset?: number;
  }
): StyledVisualLine[] {
  const xOffset = options?.xOffset ?? 0;
  const preserveEmptyLines = options?.preserveEmptyLines ?? false;

  // Split runs across explicit '\n' line breaks first
  const logicalLines: StyledRun[][] = [[]];
  for (const run of runs) {
    const cleaned = run.text.replace(/\r\n/g, '\n').replace(/\t/g, '  ');
    const parts = cleaned.split('\n');
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) logicalLines.push([]);
      if (parts[i].length > 0) {
        logicalLines[logicalLines.length - 1].push({ ...run, text: parts[i] });
      }
    }
  }

  const visualLines: StyledVisualLine[] = [];

  for (const logicalLine of logicalLines) {
    if (logicalLine.length === 0) {
      if (preserveEmptyLines) {
        visualLines.push({ pieces: [], lineHeight, baseSize, xOffset });
      }
      continue;
    }

    // Tokenize each run and split text tokens into wrappable word/whitespace pieces
    const pieces: StyledPiece[] = [];
    for (const run of logicalLine) {
      const rawPieces = tokenizeStyledRun(run, rasterizer, pngCache);
      for (const p of rawPieces) {
        if (p.kind === 'image') {
          pieces.push(p);
        } else {
          const subWords = p.text.split(/(\s+)/);
          for (const sw of subWords) {
            if (!sw) continue;
            pieces.push({
              ...p,
              text: sw,
              width: p.fontCtx.font.widthOfTextAtSize(sw, p.size),
            });
          }
        }
      }
    }

    let currentLine: StyledPiece[] = [];
    let currentWidth = 0;

    const coalesceLinePieces = (linePieces: StyledPiece[]): StyledPiece[] => {
      const merged: StyledPiece[] = [];
      for (const p of linePieces) {
        const prev = merged[merged.length - 1];
        if (
          prev &&
          prev.kind === 'text' &&
          p.kind === 'text' &&
          prev.fontCtx === p.fontCtx &&
          prev.size === p.size &&
          prev.color === p.color &&
          prev.inlineCodeBg === p.inlineCodeBg
        ) {
          prev.text += p.text;
          prev.width += p.width;
        } else {
          merged.push({ ...p });
        }
      }
      return merged;
    };

    const pushLine = () => {
      while (
        currentLine.length > 0 &&
        currentLine[currentLine.length - 1].kind === 'text' &&
        !(currentLine[currentLine.length - 1] as Extract<StyledPiece, { kind: 'text' }>).text.trim()
      ) {
        currentLine.pop();
      }
      visualLines.push({
        pieces: coalesceLinePieces(currentLine),
        lineHeight,
        baseSize,
        xOffset,
      });
      currentLine = [];
      currentWidth = 0;
    };

    for (const piece of pieces) {
      if (currentWidth + piece.width <= maxWidth) {
        currentLine.push(piece);
        currentWidth += piece.width;
      } else if (currentLine.length === 0 && piece.kind === 'text') {
        // Hard-wrap single overly long word (URL, long identifier, code line)
        let chunk = '';
        let chunkW = 0;
        for (const ch of piece.text) {
          const cw = piece.fontCtx.font.widthOfTextAtSize(ch, piece.size);
          if (chunkW + cw > maxWidth && chunk.length > 0) {
            visualLines.push({
              pieces: [{ ...piece, text: chunk, width: chunkW }],
              lineHeight,
              baseSize,
              xOffset,
            });
            chunk = ch;
            chunkW = cw;
          } else {
            chunk += ch;
            chunkW += cw;
          }
        }
        if (chunk) {
          currentLine.push({ ...piece, text: chunk, width: chunkW });
          currentWidth = chunkW;
        }
      } else {
        pushLine();
        if (piece.kind === 'text' && !piece.text.trim()) {
          continue;
        }
        if (piece.kind === 'text' && piece.width > maxWidth) {
          // Hard-wrap if the next word itself exceeds maxWidth
          let chunk = '';
          let chunkW = 0;
          for (const ch of piece.text) {
            const cw = piece.fontCtx.font.widthOfTextAtSize(ch, piece.size);
            if (chunkW + cw > maxWidth && chunk.length > 0) {
              visualLines.push({
                pieces: [{ ...piece, text: chunk, width: chunkW }],
                lineHeight,
                baseSize,
                xOffset,
              });
              chunk = ch;
              chunkW = cw;
            } else {
              chunk += ch;
              chunkW += cw;
            }
          }
          if (chunk) {
            currentLine.push({ ...piece, text: chunk, width: chunkW });
            currentWidth = chunkW;
          }
        } else {
          currentLine.push(piece);
          currentWidth = piece.width;
        }
      }
    }

    if (currentLine.length > 0) {
      pushLine();
    } else if (preserveEmptyLines) {
      visualLines.push({ pieces: [], lineHeight, baseSize, xOffset });
    }
  }

  if (options?.firstLinePrefix) {
    if (visualLines.length === 0) {
      visualLines.push({
        pieces: [],
        lineHeight,
        baseSize,
        xOffset,
        prefixPiece: options.firstLinePrefix,
      });
    } else {
      visualLines[0].prefixPiece = options.firstLinePrefix;
    }
  }

  return visualLines;
}

function formatDateLabel(raw: string): string {
  const isoMatch = raw.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})/);
  if (isoMatch) {
    return `${isoMatch[1]} ${isoMatch[2]}`;
  }
  return raw;
}

async function preparePdfImageBytes(
  mimeType: string,
  dataBase64: string
): Promise<{ kind: 'png' | 'jpg'; bytes: Uint8Array } | null> {
  const mime = mimeType.toLowerCase();
  const rawBytes = base64ToUint8Array(dataBase64);
  if (rawBytes.length === 0) return null;

  if (mime === 'image/png') {
    return { kind: 'png', bytes: rawBytes };
  }
  if (mime === 'image/jpeg' || mime === 'image/jpg') {
    return { kind: 'jpg', bytes: rawBytes };
  }

  // Convert image/webp, image/gif, or other raster formats to PNG via browser Canvas
  if (typeof document !== 'undefined' && mime.startsWith('image/')) {
    try {
      const ab = new ArrayBuffer(rawBytes.byteLength);
      new Uint8Array(ab).set(rawBytes);
      const blob = new Blob([ab], { type: mime });
      if (typeof createImageBitmap === 'function') {
        const bitmap = await createImageBitmap(blob);
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(bitmap, 0, 0);
          bitmap.close();
          const dataUrl = canvas.toDataURL('image/png');
          const b64 = dataUrl.split(',')[1];
          if (b64) {
            return { kind: 'png', bytes: base64ToUint8Array(b64) };
          }
        } else {
          bitmap.close();
        }
      }
    } catch {
      // Fallback via HTMLImageElement + object URL
      try {
        const ab = new ArrayBuffer(rawBytes.byteLength);
        new Uint8Array(ab).set(rawBytes);
        const blob = new Blob([ab], { type: mime });
        const url = URL.createObjectURL(blob);
        try {
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('Image decode failed'));
            el.src = url;
          });
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth || img.width;
          canvas.height = img.naturalHeight || img.height;
          const ctx = canvas.getContext('2d');
          if (ctx && canvas.width > 0 && canvas.height > 0) {
            ctx.drawImage(img, 0, 0);
            const dataUrl = canvas.toDataURL('image/png');
            const b64 = dataUrl.split(',')[1];
            if (b64) {
              return { kind: 'png', bytes: base64ToUint8Array(b64) };
            }
          }
        } finally {
          URL.revokeObjectURL(url);
        }
      } catch {
        return null;
      }
    }
  }

  return null;
}

/**
 * Direct client-side searchable PDF generator powered by pdf-lib + bundled Liberation TTF fonts,
 * with two-pass non-clipping block backgrounds, marked.lexer() rich Markdown layout,
 * tofu-free inline emoji PNG rendering, and lossless embedded JSON attachment.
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
  const rasterizer = directOpts.graphemeRasterizer ?? createBrowserGraphemeRasterizer();

  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(filtered.title);
  if (options.includeWatermark !== false) {
    pdf.setCreator('AI Studio Exporter (GPL-3.0)');
    pdf.setProducer('AI Studio Exporter pdf-lib engine');
  } else {
    pdf.setCreator('');
    pdf.setProducer('');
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
  const inlineCodeBgColor = rgb(0.92, 0.93, 0.95);
  const borderColor = rgb(0.82, 0.85, 0.89);

  const pages: PDFPage[] = [];
  let page = pdf.addPage([A4_WIDTH, A4_HEIGHT]);
  pages.push(page);
  let cursorY = A4_HEIGHT - MARGIN_TOP;

  function startNewPage(): void {
    page = pdf.addPage([A4_WIDTH, A4_HEIGHT]);
    pages.push(page);
    cursorY = A4_HEIGHT - MARGIN_TOP;
  }

  function ensureSpace(neededHeight: number): void {
    if (cursorY - neededHeight < MARGIN_BOTTOM) {
      startNewPage();
    }
  }

  /**
   * Two-pass per-page-slice block renderer:
   * Pass 1 draws ONE unified background rectangle (+ left accent + inline code pills)
   * for the entire slice that fits on the current page.
   * Pass 2 draws all text & inline emoji images ON TOP so subsequent lines can NEVER
   * clip or paint over preceding lines' descenders (p, g, y, q, _).
   */
  async function drawStyledBlock(
    lines: StyledVisualLine[],
    opts: {
      x: number;
      bg?: ReturnType<typeof rgb>;
      bgX?: number;
      bgWidth?: number;
      leftAccent?: ReturnType<typeof rgb>;
      padTop?: number;
      padBottom?: number;
    }
  ): Promise<void> {
    if (lines.length === 0) return;
    const padTop = opts.padTop ?? (opts.bg || opts.leftAccent ? 6 : 0);
    const padBottom = opts.padBottom ?? (opts.bg || opts.leftAccent ? 6 : 0);

    let lineIdx = 0;
    while (lineIdx < lines.length) {
      const firstLineH = lines[lineIdx].lineHeight;
      if (cursorY - (padTop + firstLineH + padBottom) < MARGIN_BOTTOM) {
        startNewPage();
      }

      const available = cursorY - MARGIN_BOTTOM;
      let sliceLinesH = 0;
      let endIdx = lineIdx;
      while (endIdx < lines.length) {
        const nextH = sliceLinesH + lines[endIdx].lineHeight;
        if (padTop + nextH + padBottom > available && endIdx > lineIdx) {
          break;
        }
        sliceLinesH = nextH;
        endIdx++;
      }

      const slice = lines.slice(lineIdx, endIdx);
      const sliceTotalHeight = padTop + sliceLinesH + padBottom;
      const sliceTopY = cursorY;
      const sliceBottomY = sliceTopY - sliceTotalHeight;

      // PASS 1: Unified block background + left accent + inline code pill backgrounds
      if (opts.bg && opts.bgX !== undefined && opts.bgWidth !== undefined) {
        page.drawRectangle({
          x: opts.bgX,
          y: sliceBottomY,
          width: opts.bgWidth,
          height: sliceTotalHeight,
          color: opts.bg,
        });
      }
      if (opts.leftAccent && opts.bgX !== undefined) {
        page.drawRectangle({
          x: opts.bgX,
          y: sliceBottomY,
          width: 3,
          height: sliceTotalHeight,
          color: opts.leftAccent,
        });
      }

      // Inline code pill backgrounds drawn before ANY text on this slice
      let pillLineTopY = sliceTopY - padTop;
      for (const line of slice) {
        let px = opts.x + line.xOffset;
        const baselineY = pillLineTopY - line.baseSize * 0.92;
        for (const piece of line.pieces) {
          if (piece.inlineCodeBg && piece.width > 0) {
            page.drawRectangle({
              x: px - 1.5,
              y: baselineY - piece.size * 0.25,
              width: piece.width + 3,
              height: piece.size * 1.25,
              color: piece.inlineCodeBg,
            });
          }
          px += piece.width;
        }
        pillLineTopY -= line.lineHeight;
      }

      // PASS 2: All text & inline emoji images drawn strictly ON TOP of backgrounds
      let textLineTopY = sliceTopY - padTop;
      for (const line of slice) {
        const baselineY = textLineTopY - line.baseSize * 0.92;

        if (line.prefixPiece && line.prefixPiece.kind === 'text') {
          page.drawText(line.prefixPiece.text, {
            x: opts.x + line.xOffset - line.prefixPiece.width,
            y: baselineY,
            size: line.prefixPiece.size,
            font: line.prefixPiece.fontCtx.font,
            color: line.prefixPiece.color,
          });
        }

        let cursorX = opts.x + line.xOffset;
        for (const piece of line.pieces) {
          if (piece.kind === 'text') {
            if (piece.text.length > 0) {
              page.drawText(piece.text, {
                x: cursorX,
                y: baselineY,
                size: piece.size,
                font: piece.fontCtx.font,
                color: piece.color,
              });
            }
            cursorX += piece.width;
          } else {
            try {
              const img = await getEmbeddedGlyphImage(piece.cacheKey, piece.pngBytes);
              const drawSize = piece.size * 1.06;
              page.drawImage(img, {
                x: cursorX,
                y: baselineY - piece.size * 0.16,
                width: drawSize,
                height: drawSize,
              });
            } catch {
              // Skip malformed glyph PNG gracefully
            }
            cursorX += piece.width;
          }
        }
        textLineTopY -= line.lineHeight;
      }

      cursorY = sliceBottomY;
      lineIdx = endIdx;
      if (lineIdx < lines.length) {
        startNewPage();
      }
    }
  }

  async function drawPlainBlock(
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
      padTop?: number;
      padBottom?: number;
      preserveEmptyLines?: boolean;
    }
  ): Promise<void> {
    const lines = wrapStyledRuns(
      [{ text: paragraphText, fontCtx: opts.fontCtx, size: opts.size, color: opts.color }],
      opts.maxWidth,
      opts.lineHeight,
      opts.size,
      rasterizer,
      pngCache,
      { preserveEmptyLines: opts.preserveEmptyLines ?? true }
    );
    await drawStyledBlock(lines, {
      x: opts.x,
      bg: opts.bg,
      bgX: opts.bgX,
      bgWidth: opts.bgWidth,
      leftAccent: opts.leftAccent,
      padTop: opts.padTop,
      padBottom: opts.padBottom,
    });
  }

  async function drawCodeBlock(
    codeText: string,
    language: string | undefined,
    x: number,
    maxWidth: number,
    codeColor: ReturnType<typeof rgb> = textColor
  ): Promise<void> {
    const lines: StyledVisualLine[] = [];
    if (language && language.trim()) {
      const langLines = wrapStyledRuns(
        [
          {
            text: language.trim().toUpperCase(),
            fontCtx: boldCtx,
            size: 8,
            color: mutedColor,
          },
        ],
        maxWidth - 18,
        13,
        8,
        rasterizer,
        pngCache
      );
      lines.push(...langLines);
    }

    const codeLines = wrapStyledRuns(
      [
        {
          text: codeText,
          fontCtx: monoCtx,
          size: 8.5,
          color: codeColor,
        },
      ],
      maxWidth - 18,
      14,
      8.5,
      rasterizer,
      pngCache,
      { preserveEmptyLines: true }
    );
    lines.push(...codeLines);

    await drawStyledBlock(lines, {
      x: x + 10,
      bg: codeBg,
      bgX: x,
      bgWidth: maxWidth,
      padTop: 6,
      padBottom: 6,
    });
    cursorY -= 7;
  }

  /**
   * Flattens marked inline tokens (`strong`, `em`, `codespan`, `link`, `del`, `br`, `text`)
   * into StyledRun[] so bold, inline code, links, and emojis mix naturally on one line.
   */
  function collectInlineRuns(
    tokens: Token[] | undefined,
    base: {
      fontCtx: FontContext;
      size: number;
      color: ReturnType<typeof rgb>;
    }
  ): StyledRun[] {
    if (!tokens || tokens.length === 0) return [];
    const out: StyledRun[] = [];

    for (const tok of tokens) {
      switch (tok.type) {
        case 'text': {
          const t = tok as Tokens.Text;
          if (t.tokens && t.tokens.length > 0) {
            out.push(...collectInlineRuns(t.tokens, base));
          } else if (t.text) {
            out.push({
              text: decodeHtmlEntitiesIfEscaped(t.text, (t as { escaped?: boolean }).escaped),
              fontCtx: base.fontCtx,
              size: base.size,
              color: base.color,
            });
          }
          break;
        }
        case 'escape': {
          const e = tok as Tokens.Escape;
          if (e.text) {
            out.push({
              text: e.text,
              fontCtx: base.fontCtx,
              size: base.size,
              color: base.color,
            });
          }
          break;
        }
        case 'strong': {
          const s = tok as Tokens.Strong;
          out.push(
            ...collectInlineRuns(s.tokens, {
              ...base,
              fontCtx: boldCtx,
            })
          );
          break;
        }
        case 'em': {
          const em = tok as Tokens.Em;
          out.push(
            ...collectInlineRuns(em.tokens, {
              ...base,
              color: base.color === textColor ? rgb(0.22, 0.24, 0.29) : base.color,
            })
          );
          break;
        }
        case 'del': {
          const d = tok as Tokens.Del;
          out.push(
            ...collectInlineRuns(d.tokens, {
              ...base,
              color: mutedColor,
            })
          );
          break;
        }
        case 'codespan': {
          const c = tok as Tokens.Codespan;
          if (c.text) {
            out.push({
              text: decodeHtmlEntitiesIfEscaped(c.text, true),
              fontCtx: monoCtx,
              size: Math.max(8, base.size - 1.2),
              color: base.color,
              inlineCodeBg: inlineCodeBgColor,
            });
          }
          break;
        }
        case 'link': {
          const l = tok as Tokens.Link;
          const labelRuns = collectInlineRuns(l.tokens, {
            ...base,
            color: accentColor,
          });
          if (labelRuns.length > 0) {
            out.push(...labelRuns);
            const labelText = labelRuns.map((r) => r.text).join('').trim();
            if (l.href && /^https?:\/\//i.test(l.href) && labelText !== l.href) {
              out.push({
                text: ` (${l.href})`,
                fontCtx: regularCtx,
                size: Math.max(8, base.size - 1.5),
                color: mutedColor,
              });
            }
          } else if (l.href) {
            out.push({
              text: l.href,
              fontCtx: base.fontCtx,
              size: base.size,
              color: accentColor,
            });
          }
          break;
        }
        case 'image': {
          const imgTok = tok as Tokens.Image;
          const label = imgTok.text || imgTok.title || imgTok.href;
          if (label) {
            out.push({
              text: `[Image: ${label}]`,
              fontCtx: regularCtx,
              size: Math.max(8.5, base.size - 1),
              color: mutedColor,
            });
          }
          break;
        }
        case 'br': {
          out.push({
            text: '\n',
            fontCtx: base.fontCtx,
            size: base.size,
            color: base.color,
          });
          break;
        }
        case 'html': {
          const h = tok as Tokens.HTML;
          const stripped = (h.text || '').replace(/<[^>]+>/g, '');
          if (stripped) {
            out.push({
              text: stripped,
              fontCtx: base.fontCtx,
              size: base.size,
              color: base.color,
            });
          }
          break;
        }
        default: {
          const rawText = (tok as { text?: string }).text;
          if (rawText) {
            out.push({
              text: rawText,
              fontCtx: base.fontCtx,
              size: base.size,
              color: base.color,
            });
          }
        }
      }
    }

    return out;
  }

  async function renderTableToken(
    table: Tokens.Table,
    x: number,
    maxWidth: number
  ): Promise<void> {
    const colCount = Math.max(
      table.header.length,
      ...table.rows.map((r) => r.length)
    );
    if (colCount === 0) return;

    const cellPadX = 6;
    const cellPadY = 4;
    const cellFontSize = 9;
    const cellLineHeight = 13;

    // Estimate proportional column widths based on text length
    const weights = new Array<number>(colCount).fill(8);
    for (let c = 0; c < colCount; c++) {
      const hLen = (table.header[c]?.text || '').length;
      weights[c] = Math.max(weights[c], Math.min(40, hLen));
      for (const row of table.rows) {
        const rLen = (row[c]?.text || '').length;
        weights[c] = Math.max(weights[c], Math.min(40, rLen));
      }
    }
    const weightSum = weights.reduce((a, b) => a + b, 0) || colCount;
    const minColW = Math.min(54, maxWidth / colCount);
    const colWidths = weights.map((w) =>
      Math.max(minColW, (w / weightSum) * maxWidth)
    );
    const actualSum = colWidths.reduce((a, b) => a + b, 0);
    const scale = maxWidth / actualSum;
    for (let c = 0; c < colCount; c++) {
      colWidths[c] *= scale;
    }

    const drawRow = async (cells: Tokens.TableCell[], isHeader: boolean) => {
      const wrappedCells = [];
      let maxLines = 1;

      for (let c = 0; c < colCount; c++) {
        const cell = cells[c];
        const cellInnerW = Math.max(20, colWidths[c] - cellPadX * 2);
        const runs = cell
          ? collectInlineRuns(cell.tokens, {
              fontCtx: isHeader ? boldCtx : regularCtx,
              size: cellFontSize,
              color: textColor,
            })
          : [];
        const lines = wrapStyledRuns(
          runs.length > 0
            ? runs
            : [{ text: cell?.text || '', fontCtx: isHeader ? boldCtx : regularCtx, size: cellFontSize, color: textColor }],
          cellInnerW,
          cellLineHeight,
          cellFontSize,
          rasterizer,
          pngCache
        );
        wrappedCells.push(lines);
        maxLines = Math.max(maxLines, lines.length);
      }

      const rowHeight = cellPadY * 2 + maxLines * cellLineHeight;
      ensureSpace(rowHeight + 2);

      const rowTopY = cursorY;
      const rowBottomY = rowTopY - rowHeight;

      // PASS 1: Row background (header) + cell grid lines
      if (isHeader) {
        page.drawRectangle({
          x,
          y: rowBottomY,
          width: maxWidth,
          height: rowHeight,
          color: thoughtBg,
        });
      }
      page.drawLine({
        start: { x, y: rowBottomY },
        end: { x: x + maxWidth, y: rowBottomY },
        thickness: isHeader ? 1 : 0.5,
        color: borderColor,
      });

      // PASS 2: Cell text runs on top
      let colX = x;
      for (let c = 0; c < colCount; c++) {
        const lines = wrappedCells[c];
        let lineTopY = rowTopY - cellPadY;
        for (const line of lines) {
          const baselineY = lineTopY - line.baseSize * 0.92;
          let drawX = colX + cellPadX;
          for (const piece of line.pieces) {
            if (piece.kind === 'text') {
              if (piece.text.length > 0) {
                page.drawText(piece.text, {
                  x: drawX,
                  y: baselineY,
                  size: piece.size,
                  font: piece.fontCtx.font,
                  color: piece.color,
                });
              }
              drawX += piece.width;
            } else {
              try {
                const img = await getEmbeddedGlyphImage(piece.cacheKey, piece.pngBytes);
                const drawSize = piece.size * 1.06;
                page.drawImage(img, {
                  x: drawX,
                  y: baselineY - piece.size * 0.16,
                  width: drawSize,
                  height: drawSize,
                });
              } catch {
                // ignore
              }
              drawX += piece.width;
            }
          }
          lineTopY -= line.lineHeight;
        }
        colX += colWidths[c];
      }

      cursorY = rowBottomY;
    };

    // Top border
    ensureSpace(24);
    page.drawLine({
      start: { x, y: cursorY },
      end: { x: x + maxWidth, y: cursorY },
      thickness: 0.7,
      color: borderColor,
    });

    await drawRow(table.header, true);
    for (const row of table.rows) {
      await drawRow(row, false);
    }
    cursorY -= 8;
  }

  async function renderMarkdownTokens(
    tokens: Token[],
    x: number,
    maxWidth: number,
    baseColor: ReturnType<typeof rgb> = textColor,
    baseSize = 10.5,
    baseLineHeight = 15.5,
    listDepth = 0
  ): Promise<void> {
    const bulletChar = regularCtx.charset.has(0x2022) ? '•' : '-';

    for (const tok of tokens) {
      switch (tok.type) {
        case 'space':
          break;

        case 'heading': {
          const h = tok as Tokens.Heading;
          const size =
            h.depth === 1 ? 14 : h.depth === 2 ? 12.5 : h.depth === 3 ? 11.5 : 10.5;
          const lh = Math.round(size * 1.42 * 10) / 10;
          cursorY -= h.depth <= 2 ? 7 : 5;
          ensureSpace(lh + 18);
          const runs = collectInlineRuns(h.tokens, {
            fontCtx: boldCtx,
            size,
            color: baseColor,
          });
          const lines = wrapStyledRuns(
            runs.length > 0 ? runs : [{ text: h.text, fontCtx: boldCtx, size, color: baseColor }],
            maxWidth,
            lh,
            size,
            rasterizer,
            pngCache
          );
          await drawStyledBlock(lines, { x });
          cursorY -= 4;
          break;
        }

        case 'paragraph': {
          const p = tok as Tokens.Paragraph;
          const runs = collectInlineRuns(p.tokens, {
            fontCtx: regularCtx,
            size: baseSize,
            color: baseColor,
          });
          const lines = wrapStyledRuns(
            runs.length > 0
              ? runs
              : [{ text: p.text, fontCtx: regularCtx, size: baseSize, color: baseColor }],
            maxWidth,
            baseLineHeight,
            baseSize,
            rasterizer,
            pngCache
          );
          await drawStyledBlock(lines, { x });
          cursorY -= 6;
          break;
        }

        case 'code': {
          const c = tok as Tokens.Code;
          await drawCodeBlock(c.text, c.lang, x, maxWidth, baseColor);
          break;
        }

        case 'list': {
          const list = tok as Tokens.List;
          const indentPx = 14;
          const itemX = x + indentPx;
          const itemMaxW = Math.max(80, maxWidth - indentPx);
          let num = typeof list.start === 'number' ? list.start : 1;

          for (const item of list.items) {
            const markerText = list.ordered ? `${num++}. ` : `${bulletChar} `;
            const prefixPiece: StyledPiece = {
              kind: 'text',
              text: markerText,
              width: Math.max(12, boldCtx.font.widthOfTextAtSize(markerText, baseSize)),
              fontCtx: list.ordered ? boldCtx : regularCtx,
              size: baseSize,
              color: baseColor,
            };

            // Separate inline/text tokens from nested block tokens (nested lists, code, blockquotes)
            let prefixUsed = false;
            for (const subTok of item.tokens) {
              if (subTok.type === 'text' || subTok.type === 'paragraph') {
                const subInline =
                  'tokens' in subTok && Array.isArray(subTok.tokens)
                    ? collectInlineRuns(subTok.tokens, {
                        fontCtx: regularCtx,
                        size: baseSize,
                        color: baseColor,
                      })
                    : [
                        {
                          text: (subTok as { text: string }).text,
                          fontCtx: regularCtx,
                          size: baseSize,
                          color: baseColor,
                        },
                      ];

                const lines = wrapStyledRuns(
                  subInline,
                  itemMaxW,
                  baseLineHeight,
                  baseSize,
                  rasterizer,
                  pngCache,
                  { firstLinePrefix: !prefixUsed ? prefixPiece : undefined }
                );
                prefixUsed = true;
                await drawStyledBlock(lines, { x: itemX });
                cursorY -= 3;
              } else {
                if (!prefixUsed) {
                  const emptyPrefixLine: StyledVisualLine[] = [
                    {
                      pieces: [],
                      lineHeight: baseLineHeight,
                      baseSize,
                      xOffset: 0,
                      prefixPiece,
                    },
                  ];
                  await drawStyledBlock(emptyPrefixLine, { x: itemX });
                  prefixUsed = true;
                }
                await renderMarkdownTokens(
                  [subTok],
                  itemX,
                  itemMaxW,
                  baseColor,
                  baseSize,
                  baseLineHeight,
                  listDepth + 1
                );
              }
            }
          }

          if (listDepth === 0) {
            cursorY -= 4;
          }
          break;
        }

        case 'blockquote': {
          const bq = tok as Tokens.Blockquote;
          const bqLines: StyledVisualLine[] = [];
          const innerTokens = bq.tokens || [];

          const flattenQuote = (qTokens: Token[]) => {
            for (const qt of qTokens) {
              if (qt.type === 'paragraph' || qt.type === 'text') {
                const runs =
                  'tokens' in qt && Array.isArray(qt.tokens)
                    ? collectInlineRuns(qt.tokens, {
                        fontCtx: regularCtx,
                        size: Math.max(9.5, baseSize - 0.5),
                        color: mutedColor,
                      })
                    : [
                        {
                          text: (qt as { text: string }).text,
                          fontCtx: regularCtx,
                          size: Math.max(9.5, baseSize - 0.5),
                          color: mutedColor,
                        },
                      ];
                bqLines.push(
                  ...wrapStyledRuns(
                    runs,
                    Math.max(80, maxWidth - 20),
                    Math.max(13.5, baseLineHeight - 1),
                    Math.max(9.5, baseSize - 0.5),
                    rasterizer,
                    pngCache
                  )
                );
              } else if (qt.type === 'blockquote' && 'tokens' in qt && Array.isArray(qt.tokens)) {
                flattenQuote(qt.tokens);
              } else if ('text' in qt && typeof qt.text === 'string' && qt.text.trim()) {
                bqLines.push(
                  ...wrapStyledRuns(
                    [
                      {
                        text: qt.text.trim(),
                        fontCtx: regularCtx,
                        size: Math.max(9.5, baseSize - 0.5),
                        color: mutedColor,
                      },
                    ],
                    Math.max(80, maxWidth - 20),
                    Math.max(13.5, baseLineHeight - 1),
                    Math.max(9.5, baseSize - 0.5),
                    rasterizer,
                    pngCache
                  )
                );
              }
            }
          };

          flattenQuote(innerTokens);
          if (bqLines.length > 0) {
            await drawStyledBlock(bqLines, {
              x: x + 12,
              bg: thoughtBg,
              bgX: x,
              bgWidth: maxWidth,
              leftAccent: borderColor,
              padTop: 5,
              padBottom: 5,
            });
            cursorY -= 6;
          }
          break;
        }

        case 'table': {
          await renderTableToken(tok as Tokens.Table, x, maxWidth);
          break;
        }

        case 'hr': {
          ensureSpace(14);
          cursorY -= 5;
          page.drawLine({
            start: { x, y: cursorY },
            end: { x: x + maxWidth, y: cursorY },
            thickness: 0.7,
            color: borderColor,
          });
          cursorY -= 9;
          break;
        }

        case 'text': {
          const t = tok as Tokens.Text;
          const runs = collectInlineRuns(t.tokens, {
            fontCtx: regularCtx,
            size: baseSize,
            color: baseColor,
          });
          const lines = wrapStyledRuns(
            runs.length > 0
              ? runs
              : [{ text: t.text, fontCtx: regularCtx, size: baseSize, color: baseColor }],
            maxWidth,
            baseLineHeight,
            baseSize,
            rasterizer,
            pngCache
          );
          await drawStyledBlock(lines, { x });
          cursorY -= 4;
          break;
        }

        case 'html': {
          const h = tok as Tokens.HTML;
          const cleaned = (h.text || '').replace(/<[^>]+>/g, '').trim();
          if (cleaned) {
            await drawPlainBlock(cleaned, {
              fontCtx: regularCtx,
              size: baseSize,
              lineHeight: baseLineHeight,
              x,
              maxWidth,
              color: baseColor,
            });
            cursorY -= 4;
          }
          break;
        }

        default: {
          const rawText = (tok as { text?: string }).text?.trim();
          if (rawText) {
            await drawPlainBlock(rawText, {
              fontCtx: regularCtx,
              size: baseSize,
              lineHeight: baseLineHeight,
              x,
              maxWidth,
              color: baseColor,
            });
            cursorY -= 4;
          }
        }
      }
    }
  }

  // Title header
  await drawPlainBlock(filtered.title, {
    fontCtx: boldCtx,
    size: 17,
    lineHeight: 22,
    x: MARGIN_X,
    maxWidth: CONTENT_WIDTH,
    color: accentColor,
  });
  cursorY -= 4;

  // Subtitle / metadata line (with real chat date prioritized over export timestamp)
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
    const firstMsgTs = filtered.messages.find((m) => m.timestamp)?.timestamp;
    const lastMsgTs = [...filtered.messages].reverse().find((m) => m.timestamp)?.timestamp;
    const chatDate = filtered.updatedAt || filtered.createdAt || lastMsgTs || firstMsgTs;
    if (chatDate) {
      metaItems.push(`${isTr ? 'Sohbet Tarihi' : 'Chat Date'}: ${formatDateLabel(chatDate)}`);
    } else {
      metaItems.push(
        `${isTr ? 'Dışa Aktarma' : 'Exported'}: ${formatDateLabel(filtered.exportedAt)}`
      );
    }
  }

  if (metaItems.length > 0) {
    await drawPlainBlock(metaItems.join('  |  '), {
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

  // System Instruction box (unified two-pass block)
  if (filtered.systemInstruction) {
    const sysHeading = isTr ? 'SİSTEM TALİMATI' : 'SYSTEM INSTRUCTION';
    const sysLines: StyledVisualLine[] = [
      ...wrapStyledRuns(
        [{ text: sysHeading, fontCtx: boldCtx, size: 9.5, color: accentColor }],
        CONTENT_WIDTH - 18,
        14,
        9.5,
        rasterizer,
        pngCache
      ),
      ...wrapStyledRuns(
        [{ text: filtered.systemInstruction, fontCtx: regularCtx, size: 9.5, color: textColor }],
        CONTENT_WIDTH - 18,
        14,
        9.5,
        rasterizer,
        pngCache,
        { preserveEmptyLines: true }
      ),
    ];
    await drawStyledBlock(sysLines, {
      x: MARGIN_X + 10,
      bg: thoughtBg,
      bgX: MARGIN_X,
      bgWidth: CONTENT_WIDTH,
      leftAccent: accentColor,
      padTop: 6,
      padBottom: 6,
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

    // Role banner bar (unified two-pass block)
    await drawPlainBlock(headerText, {
      fontCtx: boldCtx,
      size: 9.5,
      lineHeight: 14,
      x: MARGIN_X + 8,
      maxWidth: CONTENT_WIDTH - 16,
      color: msg.role === 'user' ? accentColor : textColor,
      bg: msg.role === 'user' ? userBg : thoughtBg,
      bgX: MARGIN_X,
      bgWidth: CONTENT_WIDTH,
      padTop: 4,
      padBottom: 4,
    });
    cursorY -= 7;

    for (const part of msg.parts) {
      if (part.type === 'thought') {
        const label = isTr ? 'Düşünme Süreci' : 'Thinking Process';
        const thoughtLines: StyledVisualLine[] = [
          ...wrapStyledRuns(
            [{ text: label, fontCtx: boldCtx, size: 9, color: mutedColor }],
            CONTENT_WIDTH - 18,
            13.5,
            9,
            rasterizer,
            pngCache
          ),
          ...wrapStyledRuns(
            [{ text: part.text.trim(), fontCtx: regularCtx, size: 9, color: mutedColor }],
            CONTENT_WIDTH - 18,
            13.5,
            9,
            rasterizer,
            pngCache,
            { preserveEmptyLines: true }
          ),
        ];
        await drawStyledBlock(thoughtLines, {
          x: MARGIN_X + 10,
          bg: thoughtBg,
          bgX: MARGIN_X,
          bgWidth: CONTENT_WIDTH,
          leftAccent: borderColor,
          padTop: 6,
          padBottom: 6,
        });
        cursorY -= 8;
      } else if (part.type === 'text') {
        const tokens = marked.lexer(part.text, { gfm: true, breaks: false });
        await renderMarkdownTokens(tokens, MARGIN_X, CONTENT_WIDTH, textColor, 10.5, 15.5, 0);
      } else if (part.type === 'code') {
        await drawCodeBlock(part.code, part.language, MARGIN_X, CONTENT_WIDTH, textColor);
      } else if (part.type === 'code_result') {
        await drawCodeBlock(
          part.output,
          part.outcome ? `OUTPUT (${part.outcome})` : 'OUTPUT',
          MARGIN_X,
          CONTENT_WIDTH,
          mutedColor
        );
      } else if (part.type === 'attachment') {
        let embedded = false;
        if (part.dataBase64 && part.mimeType.toLowerCase().startsWith('image/')) {
          try {
            const prepared = await preparePdfImageBytes(part.mimeType, part.dataBase64);
            if (prepared) {
              const img =
                prepared.kind === 'png'
                  ? await pdf.embedPng(prepared.bytes)
                  : await pdf.embedJpg(prepared.bytes);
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
            }
          } catch {
            embedded = false;
          }
        }
        if (!embedded) {
          const driveTag = part.driveFileId
            ? isTr
              ? ` (Google Drive ID: ${part.driveFileId} — çevrimdışı gömülemedi)`
              : ` (Google Drive ID: ${part.driveFileId} — Drive-only attachment)`
            : '';
          const note = `[${isTr ? 'Ek Dosya' : 'Attachment'}: ${part.name || part.mimeType}${driveTag}]`;
          await drawPlainBlock(note, {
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
