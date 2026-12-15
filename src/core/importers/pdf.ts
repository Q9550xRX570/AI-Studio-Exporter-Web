import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
  decodePDFRawStream,
} from 'pdf-lib';
import { ConversationDocument } from '../schema';
import { PDF_EMBEDDED_DATA_FILENAME } from '../exporters/pdf';

export function isPdfMagic(bytes: Uint8Array): boolean {
  // Check for "%PDF-" within the first 1024 bytes (per PDF spec)
  const limit = Math.min(bytes.length - 5, 1024);
  for (let i = 0; i <= limit; i++) {
    if (
      bytes[i] === 0x25 &&
      bytes[i + 1] === 0x50 &&
      bytes[i + 2] === 0x44 &&
      bytes[i + 3] === 0x46 &&
      bytes[i + 4] === 0x2d
    ) {
      return true;
    }
  }
  return false;
}

function readPdfStringValue(obj: unknown): string | undefined {
  if (obj instanceof PDFString || obj instanceof PDFHexString) {
    return obj.decodeText();
  }
  return undefined;
}

function collectEmbeddedFileSpecs(
  context: PDFDocument['context'],
  node: PDFDict,
  out: Array<{ name?: string; spec: PDFDict }>
): void {
  const namesArr = node.lookupMaybe(PDFName.of('Names'), PDFArray);
  if (namesArr) {
    for (let i = 0; i + 1 < namesArr.size(); i += 2) {
      const keyObj = context.lookup(namesArr.get(i));
      const specObj = context.lookupMaybe(namesArr.get(i + 1), PDFDict);
      if (specObj) {
        out.push({ name: readPdfStringValue(keyObj), spec: specObj });
      }
    }
  }

  const kidsArr = node.lookupMaybe(PDFName.of('Kids'), PDFArray);
  if (kidsArr) {
    for (let i = 0; i < kidsArr.size(); i++) {
      const child = context.lookupMaybe(kidsArr.get(i), PDFDict);
      if (child) collectEmbeddedFileSpecs(context, child, out);
    }
  }
}

export interface PdfImportOutcome {
  kind: 'conversation' | 'external-pdf';
  document?: ConversationDocument;
  rawText?: string;
  pageCount?: number;
}

/**
 * Loads a PDF file. If it was exported by AI Studio Exporter, extracts the embedded
 * `aistudio-export-data.json` stream for 100% lossless UI + text + conversion re-import.
 * Otherwise signals `external-pdf` so Studio Viewer shows a clean native PDF preview instead of binary garbage.
 */
export async function importConversationFromPdfBytes(
  bytes: Uint8Array,
  titleFallback?: string
): Promise<PdfImportOutcome> {
  try {
    const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const pageCount = pdf.getPageCount();

    const namesDict = pdf.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
    const embeddedFiles = namesDict?.lookupMaybe(PDFName.of('EmbeddedFiles'), PDFDict);

    if (embeddedFiles) {
      const specs: Array<{ name?: string; spec: PDFDict }> = [];
      collectEmbeddedFileSpecs(pdf.context, embeddedFiles, specs);

      for (const entry of specs) {
        const ufName = readPdfStringValue(entry.spec.lookup(PDFName.of('UF')));
        const fName = readPdfStringValue(entry.spec.lookup(PDFName.of('F')));
        const matchedName = ufName || fName || entry.name || '';

        if (matchedName !== PDF_EMBEDDED_DATA_FILENAME && !matchedName.endsWith('.json')) {
          continue;
        }

        const efDict = entry.spec.lookupMaybe(PDFName.of('EF'), PDFDict);
        const fObj = efDict?.lookup(PDFName.of('F')) ?? efDict?.lookup(PDFName.of('UF'));
        const stream = fObj instanceof PDFRawStream ? fObj : undefined;

        if (!stream) continue;

        const decodedBytes = decodePDFRawStream(stream).decode();
        const jsonText = new TextDecoder('utf-8').decode(decodedBytes);
        const parsed = JSON.parse(jsonText) as ConversationDocument;

        if (parsed && Array.isArray(parsed.messages)) {
          return {
            kind: 'conversation',
            document: {
              ...parsed,
              source: 'exporter-pdf',
              title: parsed.title || titleFallback || 'AI Studio Conversation',
            },
            rawText: jsonText,
            pageCount,
          };
        }
      }
    }

    return { kind: 'external-pdf', pageCount };
  } catch {
    return { kind: 'external-pdf' };
  }
}
