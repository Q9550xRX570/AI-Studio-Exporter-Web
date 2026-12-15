import {
  ConversationDocument,
  ConversationMessage,
  ExportOptions,
  MessagePart,
} from '../schema';

/**
 * Applies partial message selection and the 5 content toggles consistently across all exporters.
 */
export function filterConversation(
  doc: ConversationDocument,
  options: ExportOptions
): ConversationDocument {
  const selectedSet =
    options.selectedMessageIds && options.selectedMessageIds.length > 0
      ? new Set(options.selectedMessageIds)
      : null;

  const filteredMessages: ConversationMessage[] = [];
  let idx = 0;

  for (const msg of doc.messages) {
    if (selectedSet && !selectedSet.has(msg.id)) {
      continue;
    }

    const parts: MessagePart[] = [];
    for (const part of msg.parts) {
      if (part.type === 'thought' && !options.includeThinking) continue;
      if (part.type === 'attachment' && !options.includeAttachments) continue;
      parts.push(part);
    }

    // Keep message if it still has parts, or if it originally had parts only hidden by filters
    if (parts.length === 0) continue;

    filteredMessages.push({
      id: msg.id,
      index: idx++,
      role: msg.role,
      parts,
      timestamp: options.includeMetadata ? msg.timestamp : undefined,
      tokenCount: options.includeMetadata ? msg.tokenCount : undefined,
      finishReason: options.includeMetadata ? msg.finishReason : undefined,
    });
  }

  return {
    ...doc,
    systemInstruction: options.includeSystemInstruction ? doc.systemInstruction : undefined,
    runSettings: options.includeRunSettings ? doc.runSettings : undefined,
    messages: filteredMessages,
  };
}
