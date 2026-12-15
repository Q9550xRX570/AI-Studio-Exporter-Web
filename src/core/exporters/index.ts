import { ConversationDocument, ExportFormat, ExportOptions } from '../schema';
import { sanitizeFilename, triggerFileDownload } from '../../platform/browser-api';
import { exportAiStudioRawJson, exportCleanJson } from './json';
import { exportPlainText } from './text';
import { exportMarkdown } from './markdown';
import { exportSelfContainedHtml } from './html';
import { exportPdfDirect, openPrintToPdfView, PdfFontBundle } from './pdf';
import { exportZipArchive } from './zip';

export interface ExportArtifact {
  bytes: Uint8Array;
  mimeType: string;
  filename: string;
}

export async function generateExportArtifact(
  doc: ConversationDocument,
  format: ExportFormat,
  options: ExportOptions,
  injectedFonts?: PdfFontBundle
): Promise<ExportArtifact> {
  const baseName = sanitizeFilename(doc.title);
  const enc = new TextEncoder();

  switch (format) {
    case 'json':
      return {
        bytes: enc.encode(exportCleanJson(doc, options)),
        mimeType: 'application/json;charset=utf-8',
        filename: `${baseName}.json`,
      };
    case 'raw':
      // Official Google AI Studio Drive file has NO file extension
      return {
        bytes: enc.encode(exportAiStudioRawJson(doc, options)),
        mimeType: 'application/octet-stream',
        filename: baseName,
      };
    case 'txt':
      return {
        bytes: enc.encode(exportPlainText(doc, options)),
        mimeType: 'text/plain;charset=utf-8',
        filename: `${baseName}.txt`,
      };
    case 'md':
      return {
        bytes: enc.encode(exportMarkdown(doc, options)),
        mimeType: 'text/markdown;charset=utf-8',
        filename: `${baseName}.md`,
      };
    case 'html':
      return {
        bytes: enc.encode(exportSelfContainedHtml(doc, options)),
        mimeType: 'text/html;charset=utf-8',
        filename: `${baseName}.html`,
      };
    case 'pdf': {
      const pdfBytes = await exportPdfDirect(doc, options, injectedFonts);
      return {
        bytes: pdfBytes,
        mimeType: 'application/pdf',
        filename: `${baseName}.pdf`,
      };
    }
    case 'zip': {
      const zipBytes = await exportZipArchive(doc, options, injectedFonts);
      return {
        bytes: zipBytes,
        mimeType: 'application/zip',
        filename: `${baseName}.zip`,
      };
    }
  }
}

export async function downloadConversationExport(
  doc: ConversationDocument,
  format: ExportFormat,
  options: ExportOptions
): Promise<string> {
  if (format === 'pdf' && options.pdfMode === 'print') {
    openPrintToPdfView(doc, options);
    return `${sanitizeFilename(doc.title)}.pdf`;
  }

  const artifact = await generateExportArtifact(doc, format, options);
  const blob = new Blob([artifact.bytes as unknown as BlobPart], { type: artifact.mimeType });
  await triggerFileDownload(blob, artifact.filename);
  return artifact.filename;
}

export {
  exportCleanJson,
  exportAiStudioRawJson,
  exportPlainText,
  exportMarkdown,
  exportSelfContainedHtml,
  exportPdfDirect,
  openPrintToPdfView,
  exportZipArchive,
};
