export type MessageRole = 'user' | 'model' | 'system';

export interface AttachmentPart {
  type: 'attachment';
  mimeType: string;
  name?: string;
  dataBase64?: string;
  driveFileId?: string;
  sourceUrl?: string;
  sizeBytes?: number;
}

export type MessagePart =
  | { type: 'text'; text: string }
  | { type: 'thought'; text: string; signature?: string }
  | { type: 'code'; language?: string; code: string }
  | { type: 'code_result'; outcome?: string; output: string }
  | AttachmentPart;

export interface SafetySetting {
  category: string;
  threshold: string;
}

export interface RunSettings {
  model?: string;
  temperature?: number;
  topP?: number;
  topK?: number;
  maxOutputTokens?: number;
  responseMimeType?: string;
  thinkingBudget?: number;
  thinkingLevel?: string;
  enableSearchAsATool?: boolean;
  enableCodeExecution?: boolean;
  safetySettings?: SafetySetting[];
  extra?: Record<string, unknown>;
}

export interface ConversationMessage {
  id: string;
  index: number;
  role: MessageRole;
  parts: MessagePart[];
  timestamp?: string;
  tokenCount?: number;
  finishReason?: string;
}

export type ConversationSource =
  | 'aistudio-live'
  | 'aistudio-drive-raw'
  | 'exporter-json'
  | 'exporter-html'
  | 'exporter-pdf'
  | 'markdown'
  | 'text'
  | 'zip';

export interface ConversationDocument {
  schemaVersion: 'aistudio-exporter/v1';
  id: string;
  title: string;
  source: ConversationSource;
  sourceUrl?: string;
  createdAt?: string;
  updatedAt?: string;
  exportedAt: string;
  systemInstruction?: string;
  runSettings?: RunSettings;
  messages: ConversationMessage[];
  rawOriginal?: unknown;
}

export type ThemePreset = 'aistudio' | 'antigravity';
export type ColorMode = 'dark' | 'light';
export type LocaleCode = 'tr' | 'en';
export type ExportFormat = 'pdf' | 'html' | 'md' | 'txt' | 'json' | 'raw' | 'zip';

export interface ExportOptions {
  includeThinking: boolean;
  includeSystemInstruction: boolean;
  includeRunSettings: boolean;
  includeMetadata: boolean;
  includeAttachments: boolean;
  includeWatermark?: boolean;
  selectedMessageIds?: string[];
  markdownStyle: 'standard' | 'obsidian';
  themePreset: ThemePreset;
  colorMode: ColorMode;
  pdfMode: 'direct' | 'print';
  zipFormats: Array<'html' | 'md' | 'txt' | 'json' | 'raw' | 'pdf'>;
  locale: LocaleCode;
}

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  includeThinking: true,
  includeSystemInstruction: true,
  includeRunSettings: true,
  includeMetadata: true,
  includeAttachments: true,
  includeWatermark: true,
  markdownStyle: 'standard',
  themePreset: 'aistudio',
  colorMode: 'dark',
  pdfMode: 'direct',
  zipFormats: ['html', 'md', 'txt', 'json', 'raw'],
  locale: 'tr',
};

export type CaptureMode = 'auto' | 'dom';

export interface UserPreferences {
  themePreset: ThemePreset;
  colorMode: ColorMode;
  locale: LocaleCode;
  captureMode?: CaptureMode;
  exportOptions: Omit<ExportOptions, 'selectedMessageIds' | 'themePreset' | 'colorMode' | 'locale'>;
}

export function createDocumentId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `conv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function extractPlainTextFromParts(parts: MessagePart[], includeThinking = false): string {
  const out: string[] = [];
  for (const part of parts) {
    if (part.type === 'text') {
      out.push(part.text);
    } else if (part.type === 'thought' && includeThinking) {
      out.push(part.text);
    } else if (part.type === 'code') {
      out.push(part.code);
    } else if (part.type === 'code_result') {
      out.push(part.output);
    }
  }
  return out.join('\n').trim();
}
