import {
  AttachmentPart,
  ConversationDocument,
  ConversationMessage,
  MessagePart,
  MessageRole,
  RunSettings,
  SafetySetting,
  createDocumentId,
} from '../schema';

interface RawAiStudioPart {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  inlineData?: { mimeType?: string; data?: string; displayName?: string };
  fileData?: { mimeType?: string; fileUri?: string };
  executableCode?: { language?: string; code?: string };
  codeExecutionResult?: { outcome?: string; output?: string };
}

interface RawAiStudioChunk {
  text?: string;
  role?: string;
  isThought?: boolean;
  thoughtSignature?: string;
  tokenCount?: number;
  createTime?: string;
  finishReason?: string;
  parts?: RawAiStudioPart[];
  driveImage?: { id?: string; mimeType?: string; name?: string };
  driveDocument?: { id?: string; mimeType?: string; name?: string };
  inlineImage?: { mimeType?: string; data?: string; name?: string };
  inlineFile?: { mimeType?: string; data?: string; name?: string };
  branchParent?: unknown;
}

export interface RawAiStudioFile {
  runSettings?: Record<string, unknown>;
  systemInstruction?: string | { text?: string; parts?: Array<{ text?: string }> };
  chunkedPrompt?: {
    chunks?: RawAiStudioChunk[];
    pendingInputs?: RawAiStudioChunk[];
  };
  title?: string;
  name?: string;
  [key: string]: unknown;
}

export function isAiStudioRawObject(obj: unknown): obj is RawAiStudioFile {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const rec = obj as Record<string, unknown>;
  if (
    rec.chunkedPrompt &&
    typeof rec.chunkedPrompt === 'object' &&
    Array.isArray((rec.chunkedPrompt as Record<string, unknown>).chunks)
  ) {
    return true;
  }
  if ('runSettings' in rec && 'systemInstruction' in rec) {
    return true;
  }
  return false;
}

function normalizeRole(role?: string): MessageRole {
  const r = (role || '').toLowerCase();
  if (r === 'user' || r === 'human') return 'user';
  if (r === 'system') return 'system';
  return 'model';
}

function parseSystemInstruction(raw: RawAiStudioFile['systemInstruction']): string | undefined {
  if (!raw) return undefined;
  if (typeof raw === 'string') return raw.trim() || undefined;
  if (typeof raw === 'object') {
    if (typeof raw.text === 'string' && raw.text.trim()) return raw.text;
    if (Array.isArray(raw.parts)) {
      const joined = raw.parts
        .map((p) => (typeof p?.text === 'string' ? p.text : ''))
        .filter(Boolean)
        .join('\n');
      return joined.trim() || undefined;
    }
  }
  return undefined;
}

function parseRunSettings(raw?: Record<string, unknown>): RunSettings | undefined {
  if (!raw || typeof raw !== 'object') return undefined;

  const knownKeys = new Set([
    'model',
    'temperature',
    'topP',
    'topK',
    'maxOutputTokens',
    'responseMimeType',
    'thinkingBudget',
    'thinkingLevel',
    'enableSearchAsATool',
    'enableCodeExecution',
    'safetySettings',
  ]);

  const extra: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!knownKeys.has(k)) extra[k] = v;
  }

  let safetySettings: SafetySetting[] | undefined;
  if (Array.isArray(raw.safetySettings)) {
    safetySettings = raw.safetySettings
      .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
      .map((s) => ({
        category: String(s.category ?? ''),
        threshold: String(s.threshold ?? ''),
      }));
  }

  const settings: RunSettings = {
    model: typeof raw.model === 'string' ? raw.model : undefined,
    temperature: typeof raw.temperature === 'number' ? raw.temperature : undefined,
    topP: typeof raw.topP === 'number' ? raw.topP : undefined,
    topK: typeof raw.topK === 'number' ? raw.topK : undefined,
    maxOutputTokens: typeof raw.maxOutputTokens === 'number' ? raw.maxOutputTokens : undefined,
    responseMimeType: typeof raw.responseMimeType === 'string' ? raw.responseMimeType : undefined,
    thinkingBudget: typeof raw.thinkingBudget === 'number' ? raw.thinkingBudget : undefined,
    thinkingLevel: typeof raw.thinkingLevel === 'string' ? raw.thinkingLevel : undefined,
    enableSearchAsATool:
      typeof raw.enableSearchAsATool === 'boolean' ? raw.enableSearchAsATool : undefined,
    enableCodeExecution:
      typeof raw.enableCodeExecution === 'boolean' ? raw.enableCodeExecution : undefined,
    safetySettings,
    extra: Object.keys(extra).length > 0 ? extra : undefined,
  };

  return settings;
}

function extractPartsFromChunk(chunk: RawAiStudioChunk): MessagePart[] {
  const parts: MessagePart[] = [];

  // 1. Canonical top-level text field (AI Studio Drive standard)
  if (typeof chunk.text === 'string' && chunk.text.length > 0) {
    if (chunk.isThought) {
      parts.push({
        type: 'thought',
        text: chunk.text,
        signature: chunk.thoughtSignature,
      });
    } else {
      parts.push({ type: 'text', text: chunk.text });
    }
  } else if (Array.isArray(chunk.parts) && chunk.parts.length > 0) {
    // 2. Parts array (used when chunk has structured parts instead of flat text)
    for (const p of chunk.parts) {
      if (typeof p.text === 'string' && p.text.length > 0) {
        if (p.thought || chunk.isThought) {
          parts.push({
            type: 'thought',
            text: p.text,
            signature: p.thoughtSignature || chunk.thoughtSignature,
          });
        } else {
          parts.push({ type: 'text', text: p.text });
        }
      }
      if (p.executableCode?.code) {
        parts.push({
          type: 'code',
          language: p.executableCode.language || 'python',
          code: p.executableCode.code,
        });
      }
      if (p.codeExecutionResult?.output !== undefined) {
        parts.push({
          type: 'code_result',
          outcome: p.codeExecutionResult.outcome,
          output: p.codeExecutionResult.output,
        });
      }
      if (p.inlineData?.data) {
        parts.push({
          type: 'attachment',
          mimeType: p.inlineData.mimeType || 'application/octet-stream',
          name: p.inlineData.displayName,
          dataBase64: p.inlineData.data,
          sizeBytes: Math.floor((p.inlineData.data.length * 3) / 4),
        });
      }
      if (p.fileData?.fileUri) {
        parts.push({
          type: 'attachment',
          mimeType: p.fileData.mimeType || 'application/octet-stream',
          sourceUrl: p.fileData.fileUri,
        });
      }
    }
  }

  // 3. Drive & inline attachments attached at chunk level
  if (chunk.driveImage?.id) {
    parts.push({
      type: 'attachment',
      mimeType: chunk.driveImage.mimeType || 'image/png',
      name: chunk.driveImage.name || `drive-image-${chunk.driveImage.id}`,
      driveFileId: chunk.driveImage.id,
    });
  }
  if (chunk.driveDocument?.id) {
    parts.push({
      type: 'attachment',
      mimeType: chunk.driveDocument.mimeType || 'application/octet-stream',
      name: chunk.driveDocument.name || `drive-doc-${chunk.driveDocument.id}`,
      driveFileId: chunk.driveDocument.id,
    });
  }
  if (chunk.inlineImage?.data) {
    parts.push({
      type: 'attachment',
      mimeType: chunk.inlineImage.mimeType || 'image/png',
      name: chunk.inlineImage.name,
      dataBase64: chunk.inlineImage.data,
      sizeBytes: Math.floor((chunk.inlineImage.data.length * 3) / 4),
    });
  }
  if (chunk.inlineFile?.data) {
    parts.push({
      type: 'attachment',
      mimeType: chunk.inlineFile.mimeType || 'application/octet-stream',
      name: chunk.inlineFile.name,
      dataBase64: chunk.inlineFile.data,
      sizeBytes: Math.floor((chunk.inlineFile.data.length * 3) / 4),
    });
  }

  // Also inspect nested parts for non-text items if chunk.text was used above
  if (typeof chunk.text === 'string' && chunk.text.length > 0 && Array.isArray(chunk.parts)) {
    for (const p of chunk.parts) {
      if (p.executableCode?.code) {
        parts.push({
          type: 'code',
          language: p.executableCode.language || 'python',
          code: p.executableCode.code,
        });
      }
      if (p.codeExecutionResult?.output !== undefined) {
        parts.push({
          type: 'code_result',
          outcome: p.codeExecutionResult.outcome,
          output: p.codeExecutionResult.output,
        });
      }
      if (p.inlineData?.data) {
        parts.push({
          type: 'attachment',
          mimeType: p.inlineData.mimeType || 'application/octet-stream',
          name: p.inlineData.displayName,
          dataBase64: p.inlineData.data,
          sizeBytes: Math.floor((p.inlineData.data.length * 3) / 4),
        });
      }
    }
  }

  return parts;
}

/**
 * Parses an official Google AI Studio extensionless Drive JSON file into ConversationDocument.
 */
export function parseAiStudioRawJson(raw: RawAiStudioFile, fallbackTitle?: string): ConversationDocument {
  const chunks = raw.chunkedPrompt?.chunks ?? [];
  const messages: ConversationMessage[] = [];

  for (const chunk of chunks) {
    const role = normalizeRole(chunk.role);
    const chunkParts = extractPartsFromChunk(chunk);
    if (chunkParts.length === 0) continue;

    const prev = messages[messages.length - 1];
    const shouldMergeWithPrev =
      prev &&
      prev.role === role &&
      // Merge consecutive chunks of same role (e.g., user attachment + user prompt, or model thought + model answer)
      (role === 'model' ||
        prev.parts.every((p) => p.type === 'attachment') ||
        chunkParts.every((p) => p.type === 'attachment'));

    if (shouldMergeWithPrev) {
      prev.parts.push(...chunkParts);
      if (typeof chunk.tokenCount === 'number') {
        prev.tokenCount = (prev.tokenCount ?? 0) + chunk.tokenCount;
      }
      if (chunk.createTime && !prev.timestamp) {
        prev.timestamp = chunk.createTime;
      }
      if (chunk.finishReason) {
        prev.finishReason = chunk.finishReason;
      }
    } else {
      messages.push({
        id: `msg-${messages.length + 1}`,
        index: messages.length,
        role,
        parts: chunkParts,
        timestamp: chunk.createTime,
        tokenCount: typeof chunk.tokenCount === 'number' ? chunk.tokenCount : undefined,
        finishReason: chunk.finishReason,
      });
    }
  }

  const firstTimestamp = messages.find((m) => m.timestamp)?.timestamp;
  const lastTimestamp = [...messages].reverse().find((m) => m.timestamp)?.timestamp;

  const inferredTitle =
    raw.title ||
    raw.name ||
    fallbackTitle ||
    deriveTitleFromMessages(messages) ||
    'AI Studio Conversation';

  return {
    schemaVersion: 'aistudio-exporter/v1',
    id: createDocumentId(),
    title: inferredTitle,
    source: 'aistudio-drive-raw',
    createdAt: firstTimestamp,
    updatedAt: lastTimestamp,
    exportedAt: new Date().toISOString(),
    systemInstruction: parseSystemInstruction(raw.systemInstruction),
    runSettings: parseRunSettings(raw.runSettings),
    messages,
    rawOriginal: raw,
  };
}

/**
 * Serializes a ConversationDocument back into official Google AI Studio Drive-compatible raw JSON.
 */
export function serializeToAiStudioRawJson(doc: ConversationDocument): RawAiStudioFile {
  const runSettings: Record<string, unknown> = {
    ...(doc.runSettings?.extra ?? {}),
  };

  if (doc.runSettings?.model !== undefined) runSettings.model = doc.runSettings.model;
  if (doc.runSettings?.temperature !== undefined) runSettings.temperature = doc.runSettings.temperature;
  if (doc.runSettings?.topP !== undefined) runSettings.topP = doc.runSettings.topP;
  if (doc.runSettings?.topK !== undefined) runSettings.topK = doc.runSettings.topK;
  if (doc.runSettings?.maxOutputTokens !== undefined) {
    runSettings.maxOutputTokens = doc.runSettings.maxOutputTokens;
  }
  if (doc.runSettings?.responseMimeType !== undefined) {
    runSettings.responseMimeType = doc.runSettings.responseMimeType;
  }
  if (doc.runSettings?.thinkingBudget !== undefined) {
    runSettings.thinkingBudget = doc.runSettings.thinkingBudget;
  }
  if (doc.runSettings?.thinkingLevel !== undefined) {
    runSettings.thinkingLevel = doc.runSettings.thinkingLevel;
  }
  if (doc.runSettings?.enableSearchAsATool !== undefined) {
    runSettings.enableSearchAsATool = doc.runSettings.enableSearchAsATool;
  }
  if (doc.runSettings?.enableCodeExecution !== undefined) {
    runSettings.enableCodeExecution = doc.runSettings.enableCodeExecution;
  }
  if (doc.runSettings?.safetySettings !== undefined) {
    runSettings.safetySettings = doc.runSettings.safetySettings;
  }

  const chunks: RawAiStudioChunk[] = [];

  for (const msg of doc.messages) {
    for (const part of msg.parts) {
      if (part.type === 'thought') {
        chunks.push({
          text: part.text,
          role: msg.role,
          isThought: true,
          ...(part.signature ? { thoughtSignature: part.signature } : {}),
          ...(msg.timestamp ? { createTime: msg.timestamp } : {}),
        });
      } else if (part.type === 'text') {
        chunks.push({
          text: part.text,
          role: msg.role,
          ...(msg.tokenCount !== undefined ? { tokenCount: msg.tokenCount } : {}),
          ...(msg.timestamp ? { createTime: msg.timestamp } : {}),
          ...(msg.finishReason ? { finishReason: msg.finishReason } : {}),
        });
      } else if (part.type === 'code') {
        chunks.push({
          role: msg.role,
          parts: [{ executableCode: { language: part.language || 'python', code: part.code } }],
          ...(msg.timestamp ? { createTime: msg.timestamp } : {}),
        });
      } else if (part.type === 'code_result') {
        chunks.push({
          role: msg.role,
          parts: [{ codeExecutionResult: { outcome: part.outcome || 'OUTCOME_OK', output: part.output } }],
          ...(msg.timestamp ? { createTime: msg.timestamp } : {}),
        });
      } else if (part.type === 'attachment') {
        chunks.push(attachmentToRawChunk(part, msg.role, msg.timestamp));
      }
    }
  }

  const out: RawAiStudioFile = {
    runSettings,
    systemInstruction: doc.systemInstruction ? { parts: [{ text: doc.systemInstruction }] } : {},
    chunkedPrompt: {
      chunks,
      pendingInputs: [{ text: '', role: 'user' }],
    },
  };

  return out;
}

function attachmentToRawChunk(
  att: AttachmentPart,
  role: MessageRole,
  timestamp?: string
): RawAiStudioChunk {
  const base: RawAiStudioChunk = {
    role,
    ...(timestamp ? { createTime: timestamp } : {}),
  };

  if (att.driveFileId) {
    if (att.mimeType.startsWith('image/')) {
      base.driveImage = { id: att.driveFileId };
    } else {
      base.driveDocument = { id: att.driveFileId };
    }
    return base;
  }

  if (att.dataBase64) {
    base.parts = [
      {
        inlineData: {
          mimeType: att.mimeType,
          data: att.dataBase64,
          ...(att.name ? { displayName: att.name } : {}),
        },
      },
    ];
    return base;
  }

  base.text = `[Attachment: ${att.name || att.mimeType}]`;
  return base;
}

function deriveTitleFromMessages(messages: ConversationMessage[]): string | undefined {
  const firstUser = messages.find((m) => m.role === 'user');
  if (!firstUser) return undefined;
  const textPart = firstUser.parts.find((p) => p.type === 'text');
  if (!textPart || textPart.type !== 'text') return undefined;
  const line = textPart.text.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim();
  if (!line) return undefined;
  return line.length > 72 ? `${line.slice(0, 69)}...` : line;
}
