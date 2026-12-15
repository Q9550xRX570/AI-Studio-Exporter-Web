import { PDFDocument, PDFFont, PDFPage, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { ConversationDocument, ExportOptions } from '../schema';
import { getExtensionURL } from '../../platform/browser-api';
import { filterConversation } from './filter';
import { exportSelfContainedHtml } from './html';

export interface PdfFontBundle {
  regular: Uint8Array;
  bold: Uint8Array;
  mono: Uint8Array;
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

/**
 * Strips control chars and replaces glyphs absent from the embedded font
 * (e.g., color emojis) with a safe fallback so pdf-lib never crashes on arbitrary chat text.
 */
function sanitizeForFont(text: string, font: PDFFont): string {
  const cleaned = text.replace(/\r\n/g, '\n').replace(/\t/g, '  ').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  let out = '';
  for (const ch of cleaned) {
    if (ch === '\n') {
      out += ch;
      continue;
    }
    try {
      font.encodeText(ch);
      out += ch;
    } catch {
      // Fallback for characters not in LiberationSans/Mono (e.g., surrogate emojis)
      out += '?';
    }
  }
  return out;
}

function wrapParagraph(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const safe = sanitizeForFont(text, font);
  const rawLines = safe.split('\n');
  const wrapped: string[] = [];

  for (const rawLine of rawLines) {
    if (!rawLine.trim()) {
      wrapped.push('');
      continue;
    }
    const words = rawLine.split(/(\s+)/);
    let current = '';

    for (const token of words) {
      if (!token) continue;
      const candidate = current + token;
      const w = font.widthOfTextAtSize(candidate, fontSize);
      if (w <= maxWidth) {
        current = candidate;
      } else if (!current.trim()) {
        // Hard-break very long single token (URLs, minified code, etc.)
        let chunk = '';
        for (const ch of token) {
          if (font.widthOfTextAtSize(chunk + ch, fontSize) > maxWidth && chunk.length > 0) {
            wrapped.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        current = chunk;
      } else {
        wrapped.push(current.trimEnd());
        current = token.trimStart();
      }
    }
    if (current.length > 0) {
      wrapped.push(current.trimEnd());
    }
  }

  return wrapped;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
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
 * Direct client-side searchable PDF generator powered by pdf-lib + bundled Liberation TTF fonts.
 * Works identically on Firefox Android (Fenix), Firefox Desktop, Chromium, and Safari with full Turkish support.
 */
export async function exportPdfDirect(
  doc: ConversationDocument,
  options: ExportOptions,
  injectedFonts?: PdfFontBundle
): Promise<Uint8Array> {
  const filtered = filterConversation(doc, options);
  const isTr = options.locale === 'tr';
  const fonts = injectedFonts ?? (await loadDefaultFonts());

  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(filtered.title);
  pdf.setCreator('AI Studio Exporter (GPL-3.0)');
  pdf.setProducer('AI Studio Exporter pdf-lib engine');

  const regularFont = await pdf.embedFont(fonts.regular, { subset: true });
  const boldFont = await pdf.embedFont(fonts.bold, { subset: true });
  const monoFont = await pdf.embedFont(fonts.mono, { subset: true });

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

  function drawWrappedLines(
    lines: string[],
    opts: {
      font: PDFFont;
      size: number;
      lineHeight: number;
      x: number;
      color: ReturnType<typeof rgb>;
      bg?: ReturnType<typeof rgb>;
      bgX?: number;
      bgWidth?: number;
      leftAccent?: ReturnType<typeof rgb>;
    }
  ): void {
    for (const line of lines) {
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
      if (line.length > 0) {
        page.drawText(line, {
          x: opts.x,
          y: cursorY - opts.size,
          size: opts.size,
          font: opts.font,
          color: opts.color,
        });
      }
      cursorY -= opts.lineHeight;
    }
  }

  // Title header
  const titleLines = wrapParagraph(filtered.title, boldFont, 17, CONTENT_WIDTH);
  drawWrappedLines(titleLines, {
    font: boldFont,
    size: 17,
    lineHeight: 22,
    x: MARGIN_X,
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
    metaItems.push(`${isTr ? 'Tarih' : 'Exported'}: ${filtered.exportedAt.slice(0, 19).replace('T', ' ')}`);
  }

  if (metaItems.length > 0) {
    const metaLines = wrapParagraph(metaItems.join('  |  '), regularFont, 9, CONTENT_WIDTH);
    drawWrappedLines(metaLines, {
      font: regularFont,
      size: 9,
      lineHeight: 13,
      x: MARGIN_X,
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
    drawWrappedLines([sanitizeForFont(sysHeading, boldFont)], {
      font: boldFont,
      size: 9.5,
      lineHeight: 14,
      x: MARGIN_X + 10,
      color: accentColor,
      bg: thoughtBg,
      bgX: MARGIN_X,
      bgWidth: CONTENT_WIDTH,
      leftAccent: accentColor,
    });
    const sysLines = wrapParagraph(filtered.systemInstruction, regularFont, 9.5, CONTENT_WIDTH - 18);
    drawWrappedLines(sysLines, {
      font: regularFont,
      size: 9.5,
      lineHeight: 13.5,
      x: MARGIN_X + 10,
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
    page.drawRectangle({
      x: MARGIN_X,
      y: cursorY - 17,
      width: CONTENT_WIDTH,
      height: 19,
      color: msg.role === 'user' ? userBg : thoughtBg,
    });
    page.drawText(sanitizeForFont(headerText, boldFont), {
      x: MARGIN_X + 8,
      y: cursorY - 12,
      size: 9.5,
      font: boldFont,
      color: msg.role === 'user' ? accentColor : textColor,
    });
    cursorY -= 25;

    for (const part of msg.parts) {
      if (part.type === 'thought') {
        const label = isTr ? 'Düşünme Süreci' : 'Thinking Process';
        drawWrappedLines([sanitizeForFont(label, boldFont)], {
          font: boldFont,
          size: 9,
          lineHeight: 13,
          x: MARGIN_X + 10,
          color: mutedColor,
          bg: thoughtBg,
          bgX: MARGIN_X,
          bgWidth: CONTENT_WIDTH,
          leftAccent: borderColor,
        });
        const tLines = wrapParagraph(part.text.trim(), regularFont, 9, CONTENT_WIDTH - 18);
        drawWrappedLines(tLines, {
          font: regularFont,
          size: 9,
          lineHeight: 13,
          x: MARGIN_X + 10,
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
              drawWrappedLines([sanitizeForFont(seg.language.toUpperCase(), boldFont)], {
                font: boldFont,
                size: 8,
                lineHeight: 12,
                x: MARGIN_X + 10,
                color: mutedColor,
                bg: codeBg,
                bgX: MARGIN_X,
                bgWidth: CONTENT_WIDTH,
              });
            }
            const cLines = wrapParagraph(seg.content, monoFont, 8.5, CONTENT_WIDTH - 18);
            drawWrappedLines(cLines, {
              font: monoFont,
              size: 8.5,
              lineHeight: 12,
              x: MARGIN_X + 10,
              color: textColor,
              bg: codeBg,
              bgX: MARGIN_X,
              bgWidth: CONTENT_WIDTH,
            });
            cursorY -= 6;
          } else {
            const pLines = wrapParagraph(seg.content, regularFont, 10.5, CONTENT_WIDTH);
            drawWrappedLines(pLines, {
              font: regularFont,
              size: 10.5,
              lineHeight: 15,
              x: MARGIN_X,
              color: textColor,
            });
            cursorY -= 6;
          }
        }
      } else if (part.type === 'code') {
        const cLines = wrapParagraph(part.code, monoFont, 8.5, CONTENT_WIDTH - 18);
        drawWrappedLines(cLines, {
          font: monoFont,
          size: 8.5,
          lineHeight: 12,
          x: MARGIN_X + 10,
          color: textColor,
          bg: codeBg,
          bgX: MARGIN_X,
          bgWidth: CONTENT_WIDTH,
        });
        cursorY -= 6;
      } else if (part.type === 'code_result') {
        const rLines = wrapParagraph(part.output, monoFont, 8.5, CONTENT_WIDTH - 18);
        drawWrappedLines(rLines, {
          font: monoFont,
          size: 8.5,
          lineHeight: 12,
          x: MARGIN_X + 10,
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
          const aLines = wrapParagraph(note, regularFont, 9, CONTENT_WIDTH);
          drawWrappedLines(aLines, {
            font: regularFont,
            size: 9,
            lineHeight: 13,
            x: MARGIN_X,
            color: mutedColor,
          });
          cursorY -= 4;
        }
      }
    }

    cursorY -= 8;
  }

  // Footer with page numbers
  const totalPages = pages.length;
  for (let i = 0; i < totalPages; i++) {
    const p = pages[i];
    const footer = `AI Studio Exporter (GPL-3.0)  ·  ${i + 1} / ${totalPages}`;
    const safeFooter = sanitizeForFont(footer, regularFont);
    const w = regularFont.widthOfTextAtSize(safeFooter, 8.5);
    p.drawText(safeFooter, {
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
