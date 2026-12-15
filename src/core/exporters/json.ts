import { ConversationDocument, ExportOptions } from '../schema';
import { serializeToAiStudioRawJson } from '../importers/ai-studio-raw';
import { filterConversation } from './filter';

export function exportCleanJson(doc: ConversationDocument, options: ExportOptions): string {
  const filtered = filterConversation(doc, options);
  const { rawOriginal: _omitRaw, ...cleanDoc } = filtered;
  return JSON.stringify(cleanDoc, null, 2) + '\n';
}

/**
 * Produces the official Google AI Studio Drive-compatible JSON schema (usually saved without extension).
 */
export function exportAiStudioRawJson(doc: ConversationDocument, options: ExportOptions): string {
  const isUnfiltered =
    options.includeThinking &&
    options.includeSystemInstruction &&
    options.includeRunSettings &&
    options.includeMetadata &&
    options.includeAttachments &&
    (!options.selectedMessageIds || options.selectedMessageIds.length === 0);

  if (
    isUnfiltered &&
    doc.source === 'aistudio-drive-raw' &&
    doc.rawOriginal &&
    typeof doc.rawOriginal === 'object'
  ) {
    return JSON.stringify(doc.rawOriginal, null, 2) + '\n';
  }

  const filtered = filterConversation(doc, options);
  const rawObj = serializeToAiStudioRawJson(filtered);
  return JSON.stringify(rawObj, null, 2) + '\n';
}
