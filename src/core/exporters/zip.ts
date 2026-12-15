import { zipSync, strToU8 } from 'fflate';
import { ConversationDocument, ExportOptions } from '../schema';
import { sanitizeFilename } from '../../platform/browser-api';
import { filterConversation } from './filter';
import { exportAiStudioRawJson, exportCleanJson } from './json';
import { exportMarkdown } from './markdown';
import { exportPlainText } from './text';
import { exportSelfContainedHtml } from './html';
import { exportPdfDirect, PdfFontBundle } from './pdf';

function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function extFromMime(mime: string): string {
  const map: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'application/pdf': 'pdf',
    'text/plain': 'txt',
    'text/csv': 'csv',
    'application/json': 'json',
  };
  return map[mime.toLowerCase()] || 'bin';
}

export async function exportZipArchive(
  doc: ConversationDocument,
  options: ExportOptions,
  injectedFonts?: PdfFontBundle
): Promise<Uint8Array> {
  const baseName = sanitizeFilename(doc.title);
  const filtered = filterConversation(doc, options);
  const formats = options.zipFormats.length > 0 ? options.zipFormats : ['html', 'md', 'txt', 'json', 'raw'];
  const files: Record<string, Uint8Array> = {};

  for (const fmt of formats) {
    if (fmt === 'json') {
      files[`${baseName}.json`] = strToU8(exportCleanJson(doc, options));
    } else if (fmt === 'raw') {
      // Official AI Studio Drive extensionless file inside the archive!
      files[`${baseName}`] = strToU8(exportAiStudioRawJson(doc, options));
    } else if (fmt === 'md') {
      files[`${baseName}.md`] = strToU8(exportMarkdown(doc, options));
    } else if (fmt === 'txt') {
      files[`${baseName}.txt`] = strToU8(exportPlainText(doc, options));
    } else if (fmt === 'html') {
      files[`${baseName}.html`] = strToU8(exportSelfContainedHtml(doc, options));
    } else if (fmt === 'pdf') {
      files[`${baseName}.pdf`] = await exportPdfDirect(doc, options, injectedFonts);
    }
  }

  if (options.includeAttachments) {
    let attCounter = 1;
    for (const msg of filtered.messages) {
      for (const part of msg.parts) {
        if (part.type === 'attachment' && part.dataBase64) {
          const fallbackName = `attachment-${attCounter}.${extFromMime(part.mimeType)}`;
          const safeAttName = sanitizeFilename(part.name || fallbackName);
          try {
            files[`attachments/${safeAttName}`] = base64ToUint8(part.dataBase64);
            attCounter++;
          } catch {
            // Skip malformed base64
          }
        }
      }
    }
  }

  return zipSync(files, { level: 6 });
}
