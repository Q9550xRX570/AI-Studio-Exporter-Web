import {
  AttachmentPart,
  ConversationDocument,
  ConversationMessage,
  MessageRole,
  RunSettings,
  extractPlainTextFromParts,
} from '../../core/schema';
import { turnPartsToMarkdown } from './turn-markdown';

export interface MappedTurn {
  id: string;
  index: number;
  role: MessageRole;
  thoughts: string[];
  textBlocks: string[];
  codeBlocks: Array<{ language?: string; code: string }>;
  codeResults: Array<{ outcome?: string; output: string }>;
  attachments: AttachmentPart[];
  plainCopyText: string;
  markdownCopyText: string;
  previewText: string;
  timestamp?: string;
  tokenCount?: number;
  finishReason?: string;
}

export interface AntigravityViewModel {
  title: string;
  modelLabel?: string;
  systemInstruction?: string;
  turns: MappedTurn[];
}

export interface AiStudioViewModel {
  title: string;
  modelLabel?: string;
  rawModelId?: string;
  totalTokenCount?: number;
  systemInstruction?: string;
  runSettings?: RunSettings;
  hasAnyRunSettings: boolean;
  turns: MappedTurn[];
}

export interface MapperVisibility {
  includeThinking: boolean;
  includeSystemInstruction: boolean;
  includeRunSettings: boolean;
  includeMetadata: boolean;
  includeAttachments: boolean;
}

function cleanModelDisplayName(rawModel?: string): string | undefined {
  if (!rawModel) return undefined;
  return rawModel.replace(/^models\//i, '').trim() || undefined;
}

function mapMessage(msg: ConversationMessage, vis: MapperVisibility): MappedTurn | null {
  const thoughts: string[] = [];
  const textBlocks: string[] = [];
  const codeBlocks: Array<{ language?: string; code: string }> = [];
  const codeResults: Array<{ outcome?: string; output: string }> = [];
  const attachments: AttachmentPart[] = [];

  for (const part of msg.parts) {
    if (part.type === 'thought') {
      if (vis.includeThinking && part.text.trim()) thoughts.push(part.text);
    } else if (part.type === 'text') {
      if (part.text.length > 0) textBlocks.push(part.text);
    } else if (part.type === 'code') {
      codeBlocks.push({ language: part.language, code: part.code });
    } else if (part.type === 'code_result') {
      codeResults.push({ outcome: part.outcome, output: part.output });
    } else if (part.type === 'attachment') {
      if (vis.includeAttachments) attachments.push(part);
    }
  }

  if (
    thoughts.length === 0 &&
    textBlocks.length === 0 &&
    codeBlocks.length === 0 &&
    codeResults.length === 0 &&
    attachments.length === 0
  ) {
    return null;
  }

  const plain = extractPlainTextFromParts(msg.parts, false);
  const preview = plain.replace(/\s+/g, ' ').trim().slice(0, 96);

  return {
    id: msg.id,
    index: msg.index,
    role: msg.role,
    thoughts,
    textBlocks,
    codeBlocks,
    codeResults,
    attachments,
    plainCopyText: plain,
    markdownCopyText: turnPartsToMarkdown(textBlocks, codeBlocks, codeResults),
    previewText: preview,
    timestamp: vis.includeMetadata ? msg.timestamp : undefined,
    tokenCount: vis.includeMetadata ? msg.tokenCount : undefined,
    finishReason: vis.includeMetadata ? msg.finishReason : undefined,
  };
}

function hasAnySettingsValues(rs?: RunSettings): boolean {
  if (!rs) return false;
  return Boolean(
    rs.model ||
      rs.temperature !== undefined ||
      rs.topP !== undefined ||
      rs.topK !== undefined ||
      rs.maxOutputTokens !== undefined ||
      rs.thinkingBudget !== undefined ||
      rs.thinkingLevel ||
      rs.enableSearchAsATool !== undefined ||
      rs.enableCodeExecution !== undefined ||
      rs.responseMimeType
  );
}

/**
 * Centralized mapper from canonical ConversationDocument -> Antigravity view model.
 * Never fabricates fields absent from the exported data.
 */
export function mapDocumentToAntigravityView(
  doc: ConversationDocument,
  messages: ConversationMessage[],
  vis: MapperVisibility
): AntigravityViewModel {
  const turns: MappedTurn[] = [];
  for (const m of messages) {
    const mapped = mapMessage(m, vis);
    if (mapped) turns.push(mapped);
  }

  return {
    title: doc.title,
    modelLabel: vis.includeRunSettings ? cleanModelDisplayName(doc.runSettings?.model) : undefined,
    systemInstruction: vis.includeSystemInstruction ? doc.systemInstruction : undefined,
    turns,
  };
}

/**
 * Centralized mapper from canonical ConversationDocument -> Google AI Studio view model.
 * Only exposes fields genuinely present in the export; hides Run settings panel when none exist.
 */
export function mapDocumentToAiStudioView(
  doc: ConversationDocument,
  messages: ConversationMessage[],
  vis: MapperVisibility
): AiStudioViewModel {
  const turns: MappedTurn[] = [];
  let tokenSum = 0;
  let hasTokenData = false;

  for (const m of messages) {
    const mapped = mapMessage(m, vis);
    if (mapped) turns.push(mapped);
    if (vis.includeMetadata && typeof m.tokenCount === 'number') {
      tokenSum += m.tokenCount;
      hasTokenData = true;
    }
  }

  const rs = vis.includeRunSettings ? doc.runSettings : undefined;
  const sysInstr = vis.includeSystemInstruction ? doc.systemInstruction : undefined;
  return {
    title: doc.title,
    modelLabel: cleanModelDisplayName(rs?.model),
    rawModelId: rs?.model,
    totalTokenCount: hasTokenData ? tokenSum : undefined,
    systemInstruction: sysInstr,
    runSettings: rs,
    hasAnyRunSettings: hasAnySettingsValues(rs) || Boolean(sysInstr),
    turns,
  };
}
