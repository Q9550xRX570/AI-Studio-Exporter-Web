import { unzipSync, strFromU8 } from 'fflate';
import {
  ConversationDocument,
  ConversationMessage,
  MessagePart,
  MessageRole,
  createDocumentId,
} from '../schema';
import { isAiStudioRawObject, parseAiStudioRawJson } from './ai-studio-raw';
import { importConversationFromPdfBytes, isPdfMagic } from './pdf';

export interface ImportResult {
  document: ConversationDocument;
  detectedFormat:
    | 'aistudio-drive-raw'
    | 'exporter-json'
    | 'exporter-html'
    | 'exporter-pdf'
    | 'generic-json'
    | 'markdown'
    | 'text'
    | 'zip';
  originalFilename?: string;
  rawText: string;
}

export type UniversalImportOutcome =
  | ({ kind: 'conversation' } & ImportResult)
  | {
      kind: 'external-pdf';
      pdfBytes: Uint8Array;
      originalFilename?: string;
      pageCount?: number;
    };

function stripExtension(filename?: string): string | undefined {
  if (!filename) return undefined;
  const base = filename.split(/[\\/]/).pop() || filename;
  const idx = base.lastIndexOf('.');
  if (idx <= 0) return base;
  return base.slice(0, idx);
}

function isZipMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

function isLikelyUnsupportedBinary(bytes: Uint8Array): boolean {
  const sampleLen = Math.min(bytes.length, 4096);
  if (sampleLen === 0) return false;
  let suspicious = 0;
  for (let i = 0; i < sampleLen; i++) {
    const b = bytes[i];
    if (b === 0x00) return true; // Null byte strongly indicates binary format
    if ((b < 0x09 || (b > 0x0d && b < 0x20)) && b !== 0x1b) {
      suspicious++;
    }
  }
  return suspicious / sampleLen > 0.12;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Full async content-sniffing importer supporting lossless PDF re-import, external PDF preview,
 * extensionless official AI Studio Drive files, .json, self-contained .html, .md, .txt, and .zip.
 */
export async function importConversationFromBytesAsync(
  bytes: Uint8Array,
  filename?: string
): Promise<UniversalImportOutcome> {
  if (isPdfMagic(bytes)) {
    const pdfRes = await importConversationFromPdfBytes(bytes, stripExtension(filename));
    if (pdfRes.kind === 'conversation' && pdfRes.document) {
      return {
        kind: 'conversation',
        document: pdfRes.document,
        detectedFormat: 'exporter-pdf',
        originalFilename: filename,
        rawText: pdfRes.rawText || '',
      };
    }
    return {
      kind: 'external-pdf',
      pdfBytes: bytes,
      originalFilename: filename,
      pageCount: pdfRes.pageCount,
    };
  }

  if (isZipMagic(bytes)) {
    return { kind: 'conversation', ...importFromZip(bytes, filename) };
  }

  if (isLikelyUnsupportedBinary(bytes)) {
    throw new Error(
      'Desteklenmeyen ikili dosya biçimi. Lütfen uzantısız AI Studio dosyası, .pdf, .html, .json, .md, .txt veya .zip seçin.'
    );
  }

  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  return { kind: 'conversation', ...importConversationFromText(text, filename) };
}

/**
 * Synchronous content-sniffing importer for non-PDF formats (extensionless Drive JSON, HTML, MD, TXT, ZIP).
 */
export function importConversationFromBytes(
  bytes: Uint8Array,
  filename?: string
): ImportResult {
  if (isPdfMagic(bytes)) {
    throw new Error('PDF files must be opened with importConversationFromBytesAsync().');
  }
  if (isZipMagic(bytes)) {
    return importFromZip(bytes, filename);
  }
  if (isLikelyUnsupportedBinary(bytes)) {
    throw new Error('Unsupported binary file format.');
  }
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  return importConversationFromText(text, filename);
}

export function importConversationFromText(
  rawInput: string,
  filename?: string
): ImportResult {
  // Remove UTF-8 BOM if present
  const text = rawInput.replace(/^\uFEFF/, '');
  const trimmed = text.trim();
  const titleFallback = stripExtension(filename);

  // 1. Self-contained HTML export with embedded canonical JSON
  const embeddedMatch = text.match(
    /<script\b[^>]*id=["']aistudio-export-data["'][^>]*>([\s\S]*?)<\/script>/i
  );
  if (embeddedMatch?.[1]) {
    try {
      const unescaped = embeddedMatch[1].replace(/<\\\/script>/gi, '</script>').trim();
      const parsed = JSON.parse(unescaped) as ConversationDocument;
      if (parsed && Array.isArray(parsed.messages)) {
        return {
          document: {
            ...parsed,
            source: 'exporter-html',
            title: parsed.title || titleFallback || 'AI Studio Conversation',
          },
          detectedFormat: 'exporter-html',
          originalFilename: filename,
          rawText: text,
        };
      }
    } catch {
      // Continue to fallback detection
    }
  }

  // 2. JSON detection (handles BOTH .json AND extensionless official Google Drive AI Studio files!)
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);

      // 2a. Our canonical exporter JSON
      if (
        parsed &&
        typeof parsed === 'object' &&
        !Array.isArray(parsed) &&
        (parsed as Record<string, unknown>).schemaVersion === 'aistudio-exporter/v1' &&
        Array.isArray((parsed as Record<string, unknown>).messages)
      ) {
        const doc = parsed as ConversationDocument;
        return {
          document: {
            ...doc,
            source: 'exporter-json',
            title: doc.title || titleFallback || 'AI Studio Conversation',
          },
          detectedFormat: 'exporter-json',
          originalFilename: filename,
          rawText: text,
        };
      }

      // 2b. Official Google AI Studio Drive file (often extensionless!)
      if (isAiStudioRawObject(parsed)) {
        const doc = parseAiStudioRawJson(parsed, titleFallback);
        return {
          document: doc,
          detectedFormat: 'aistudio-drive-raw',
          originalFilename: filename,
          rawText: text,
        };
      }

      // 2c. Generic conversation JSON (array of { role, content/text/parts })
      const genericDoc = tryParseGenericConversationJson(parsed, titleFallback);
      if (genericDoc) {
        return {
          document: genericDoc,
          detectedFormat: 'generic-json',
          originalFilename: filename,
          rawText: text,
        };
      }
    } catch {
      // Not valid JSON; proceed to HTML / Markdown / Text parsers
    }
  }

  // 3. Generic HTML fallback
  if (/^<!doctype html|^<html\b/i.test(trimmed)) {
    const plain = trimmed
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    const doc = parsePlainTextConversation(plain, titleFallback, 'exporter-html');
    doc.rawOriginal = text;
    return {
      document: doc,
      detectedFormat: 'exporter-html',
      originalFilename: filename,
      rawText: text,
    };
  }

  // 4. Markdown detection
  if (
    filename?.toLowerCase().endsWith('.md') ||
    trimmed.startsWith('---') ||
    /^##\s+(?:User|Model|Assistant|Kullanıcı|Asistan|System)/im.test(text)
  ) {
    const doc = parseMarkdownConversation(text, titleFallback);
    return {
      document: doc,
      detectedFormat: 'markdown',
      originalFilename: filename,
      rawText: text,
    };
  }

  // 5. Plain Text fallback
  const doc = parsePlainTextConversation(text, titleFallback, 'text');
  return {
    document: doc,
    detectedFormat: 'text',
    originalFilename: filename,
    rawText: text,
  };
}

function importFromZip(bytes: Uint8Array, filename?: string): ImportResult {
  const entries = unzipSync(bytes);
  const names = Object.keys(entries);

  // Prefer canonical JSON, then raw extensionless AI Studio file, then HTML, MD, TXT
  const findEntry = (pred: (name: string) => boolean) =>
    names.find((n) => !n.endsWith('/') && !n.startsWith('attachments/') && pred(n));

  let primaryName =
    findEntry((n) => n.toLowerCase().endsWith('.json')) ||
    findEntry((n) => !n.includes('.') && !n.includes('/')) ||
    findEntry((n) => n.toLowerCase().endsWith('.html')) ||
    findEntry((n) => n.toLowerCase().endsWith('.md')) ||
    findEntry((n) => n.toLowerCase().endsWith('.txt')) ||
    findEntry(() => true);

  if (!primaryName) {
    throw new Error('ZIP archive contains no readable conversation file.');
  }

  const primaryText = strFromU8(entries[primaryName]);
  const inner = importConversationFromText(primaryText, stripExtension(filename) || primaryName);

  // Hydrate attachment binaries from attachments/ folder if present
  const attachmentFiles = names.filter((n) => n.startsWith('attachments/') && !n.endsWith('/'));
  if (attachmentFiles.length > 0) {
    const attMap = new Map<string, Uint8Array>();
    for (const attPath of attachmentFiles) {
      const base = attPath.split('/').pop() || attPath;
      attMap.set(base, entries[attPath]);
    }
    for (const msg of inner.document.messages) {
      for (const part of msg.parts) {
        if (part.type === 'attachment' && !part.dataBase64 && part.name && attMap.has(part.name)) {
          const bin = attMap.get(part.name)!;
          part.dataBase64 = uint8ToBase64(bin);
          part.sizeBytes = bin.byteLength;
        }
      }
    }
  }

  return {
    document: {
      ...inner.document,
      source: 'zip',
    },
    detectedFormat: 'zip',
    originalFilename: filename,
    rawText: inner.rawText,
  };
}

function tryParseGenericConversationJson(
  parsed: unknown,
  titleFallback?: string
): ConversationDocument | null {
  let list: unknown[] | null = null;
  let title = titleFallback;
  let systemInstruction: string | undefined;

  if (Array.isArray(parsed)) {
    list = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const rec = parsed as Record<string, unknown>;
    if (typeof rec.title === 'string') title = rec.title;
    if (typeof rec.systemInstruction === 'string') systemInstruction = rec.systemInstruction;
    if (Array.isArray(rec.messages)) list = rec.messages;
    else if (Array.isArray(rec.contents)) list = rec.contents;
    else if (Array.isArray(rec.conversation)) list = rec.conversation;
  }

  if (!list || list.length === 0) return null;

  const messages: ConversationMessage[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawRole = String(rec.role ?? rec.author ?? 'user').toLowerCase();
    const role: MessageRole =
      rawRole === 'user' || rawRole === 'human'
        ? 'user'
        : rawRole === 'system'
          ? 'system'
          : 'model';

    const parts: MessagePart[] = [];
    if (typeof rec.thought === 'string' && rec.thought.trim()) {
      parts.push({ type: 'thought', text: rec.thought });
    }
    if (typeof rec.content === 'string' && rec.content.length > 0) {
      parts.push({ type: 'text', text: rec.content });
    } else if (typeof rec.text === 'string' && rec.text.length > 0) {
      parts.push({ type: 'text', text: rec.text });
    } else if (Array.isArray(rec.parts)) {
      for (const p of rec.parts) {
        if (typeof p === 'string') parts.push({ type: 'text', text: p });
        else if (p && typeof p === 'object') {
          const pr = p as Record<string, unknown>;
          if (typeof pr.text === 'string') {
            parts.push(pr.thought ? { type: 'thought', text: pr.text } : { type: 'text', text: pr.text });
          }
        }
      }
    }

    if (parts.length > 0) {
      messages.push({
        id: `msg-${messages.length + 1}`,
        index: messages.length,
        role,
        parts,
      });
    }
  }

  if (messages.length === 0) return null;

  return {
    schemaVersion: 'aistudio-exporter/v1',
    id: createDocumentId(),
    title: title || 'Imported JSON Conversation',
    source: 'exporter-json',
    exportedAt: new Date().toISOString(),
    systemInstruction,
    messages,
    rawOriginal: parsed,
  };
}

function parseMarkdownConversation(text: string, titleFallback?: string): ConversationDocument {
  let body = text;
  let title = titleFallback || 'Markdown Conversation';
  let model: string | undefined;

  // Strip optional YAML frontmatter (Obsidian exports)
  const fmMatch = body.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (fmMatch) {
    const fm = fmMatch[1];
    const titleLine = fm.match(/^title:\s*["']?(.+?)["']?\s*$/m);
    if (titleLine) title = titleLine[1];
    const modelLine = fm.match(/^model:\s*["']?(.+?)["']?\s*$/m);
    if (modelLine) model = modelLine[1];
    body = body.slice(fmMatch[0].length);
  }

  const h1Match = body.match(/^#\s+(.+)$/m);
  if (h1Match && !fmMatch) {
    title = h1Match[1].trim();
  }

  let systemInstruction: string | undefined;
  const sysMatch = body.match(
    /^##\s+(?:System Instruction|Sistem Talimatı)\s*\r?\n([\s\S]*?)(?=\r?\n##\s+|$)/im
  );
  if (sysMatch) {
    systemInstruction = sysMatch[1].trim();
  }

  const turnRegex = /^##\s+(User|Model|Assistant|Kullanıcı|Asistan|System)(?=\s|$|[—:-])[^\r\n]*$/gim;
  const matches = [...body.matchAll(turnRegex)];
  const messages: ConversationMessage[] = [];

  if (matches.length > 0) {
    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      const label = m[1].toLocaleLowerCase('tr');
      if (label === 'system') continue;
      const role: MessageRole = label === 'user' || label === 'kullanıcı' ? 'user' : 'model';
      const start = (m.index ?? 0) + m[0].length;
      const end = i + 1 < matches.length ? (matches[i + 1].index ?? body.length) : body.length;
      const segment = body.slice(start, end).trim();
      const parts = extractMarkdownThoughtsAndText(segment);
      if (parts.length > 0) {
        messages.push({
          id: `msg-${messages.length + 1}`,
          index: messages.length,
          role,
          parts,
        });
      }
    }
  } else if (body.trim()) {
    messages.push({
      id: 'msg-1',
      index: 0,
      role: 'user',
      parts: [{ type: 'text', text: body.trim() }],
    });
  }

  return {
    schemaVersion: 'aistudio-exporter/v1',
    id: createDocumentId(),
    title,
    source: 'markdown',
    exportedAt: new Date().toISOString(),
    systemInstruction,
    runSettings: model ? { model } : undefined,
    messages,
    rawOriginal: text,
  };
}

function extractMarkdownThoughtsAndText(segment: string): MessagePart[] {
  const parts: MessagePart[] = [];
  let remaining = segment;

  // Standard <details><summary>Thinking...</summary>...</details>
  const detailsRegex = /<details>\s*<summary>[^<]*(?:Think|Düşün|Reason)[^<]*<\/summary>([\s\S]*?)<\/details>/gi;
  remaining = remaining.replace(detailsRegex, (_, thoughtBody: string) => {
    const clean = thoughtBody.trim();
    if (clean) parts.push({ type: 'thought', text: clean });
    return '';
  });

  // Obsidian > [!thought]- ... callout
  const calloutRegex = /^>\s*\[!thought\][-+]?[^\r\n]*\r?\n((?:>[^\r\n]*(?:\r?\n|$))+)/gim;
  remaining = remaining.replace(calloutRegex, (_, calloutBody: string) => {
    const clean = calloutBody
      .split(/\r?\n/)
      .map((line) => line.replace(/^>\s?/, ''))
      .join('\n')
      .trim();
    if (clean) parts.push({ type: 'thought', text: clean });
    return '';
  });

  const cleanText = remaining.replace(/^---\s*$/gm, '').trim();
  if (cleanText) {
    parts.push({ type: 'text', text: cleanText });
  }
  return parts;
}

function parsePlainTextConversation(
  text: string,
  titleFallback: string | undefined,
  source: 'text' | 'exporter-html'
): ConversationDocument {
  const turnRegex =
    /^(?:={2,}\s*)?\[?(USER|MODEL|ASSISTANT|KULLANICI|ASİSTAN)\]?(?:\s*={2,})?:?\s*$/gim;
  const matches = [...text.matchAll(turnRegex)];
  const messages: ConversationMessage[] = [];

  if (matches.length > 0) {
    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      const label = m[1].toLowerCase();
      const role: MessageRole = label === 'user' || label === 'kullanıcı' ? 'user' : 'model';
      const start = (m.index ?? 0) + m[0].length;
      const end = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : text.length;
      const body = text.slice(start, end).trim();
      if (!body) continue;

      const parts: MessagePart[] = [];
      const thoughtMatch = body.match(
        /\[(?:THINKING|DÜŞÜNME)\]\s*([\s\S]*?)\s*\[\/(?:THINKING|DÜŞÜNME)\]/i
      );
      if (thoughtMatch) {
        parts.push({ type: 'thought', text: thoughtMatch[1].trim() });
        const rest = body.replace(thoughtMatch[0], '').trim();
        if (rest) parts.push({ type: 'text', text: rest });
      } else {
        parts.push({ type: 'text', text: body });
      }

      messages.push({
        id: `msg-${messages.length + 1}`,
        index: messages.length,
        role,
        parts,
      });
    }
  } else if (text.trim()) {
    messages.push({
      id: 'msg-1',
      index: 0,
      role: 'user',
      parts: [{ type: 'text', text: text.trim() }],
    });
  }

  return {
    schemaVersion: 'aistudio-exporter/v1',
    id: createDocumentId(),
    title: titleFallback || 'Text Conversation',
    source,
    exportedAt: new Date().toISOString(),
    messages,
    rawOriginal: text,
  };
}
