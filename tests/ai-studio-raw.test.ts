import { describe, expect, it } from 'vitest';
import {
  isAiStudioRawObject,
  parseAiStudioRawJson,
  serializeToAiStudioRawJson,
} from '../src/core/importers/ai-studio-raw';

const SAMPLE_DRIVE_RAW = {
  runSettings: {
    model: 'models/gemini-2.5-pro',
    temperature: 0.65,
    topP: 0.95,
    topK: 40,
    maxOutputTokens: 8192,
    thinkingBudget: 2048,
    enableSearchAsATool: true,
    customFlag: 'preserved',
  },
  systemInstruction: {
    parts: [{ text: 'Türkçe ve özlü yanıt ver: ğüşıİöç.' }],
  },
  chunkedPrompt: {
    chunks: [
      {
        role: 'user',
        driveDocument: { id: 'drive-doc-123', name: 'notlar.pdf', mimeType: 'application/pdf' },
        createTime: '2026-12-15T10:00:00Z',
      },
      {
        role: 'user',
        text: 'Bu PDF dosyasını özetler misin?',
        tokenCount: 15,
        createTime: '2026-12-15T10:00:01Z',
      },
      {
        role: 'model',
        isThought: true,
        thoughtSignature: 'sig-abc',
        text: 'Önce ekli belgeyi ve Türkçe dil kuralını değerlendireyim.',
        createTime: '2026-12-15T10:00:02Z',
      },
      {
        role: 'model',
        text: 'Elbette! İşte özet:\n\n- Madde 1: Açık kaynak özgürdür.\n- Madde 2: Fenix desteği tamdır.',
        tokenCount: 42,
        finishReason: 'STOP',
        createTime: '2026-12-15T10:00:04Z',
      },
    ],
  },
};

describe('Official AI Studio extensionless Drive JSON parser & serializer', () => {
  it('recognizes official AI Studio JSON objects', () => {
    expect(isAiStudioRawObject(SAMPLE_DRIVE_RAW)).toBe(true);
    expect(isAiStudioRawObject({ foo: 'bar' })).toBe(false);
    expect(isAiStudioRawObject([])).toBe(false);
  });

  it('parses chunks, merges consecutive thought+answer and attachment+prompt turns, and keeps metadata', () => {
    const doc = parseAiStudioRawJson(SAMPLE_DRIVE_RAW, 'Uzantısız Sohbet');

    expect(doc.title).toBe('Uzantısız Sohbet');
    expect(doc.source).toBe('aistudio-drive-raw');
    expect(doc.systemInstruction).toBe('Türkçe ve özlü yanıt ver: ğüşıİöç.');
    expect(doc.runSettings?.model).toBe('models/gemini-2.5-pro');
    expect(doc.runSettings?.temperature).toBe(0.65);
    expect(doc.runSettings?.extra).toEqual({ customFlag: 'preserved' });

    // Attachment + user prompt merged into turn 0; thought + answer merged into turn 1
    expect(doc.messages).toHaveLength(2);
    expect(doc.messages[0].role).toBe('user');
    expect(doc.messages[0].parts).toHaveLength(2);
    expect(doc.messages[0].parts[0].type).toBe('attachment');
    expect(doc.messages[0].parts[1]).toEqual({ type: 'text', text: 'Bu PDF dosyasını özetler misin?' });

    expect(doc.messages[1].role).toBe('model');
    expect(doc.messages[1].parts).toHaveLength(2);
    expect(doc.messages[1].parts[0]).toEqual({
      type: 'thought',
      text: 'Önce ekli belgeyi ve Türkçe dil kuralını değerlendireyim.',
      signature: 'sig-abc',
    });
    expect(doc.messages[1].tokenCount).toBe(42);
  });

  it('round-trips back into valid official AI Studio Drive JSON schema', () => {
    const doc = parseAiStudioRawJson(SAMPLE_DRIVE_RAW, 'RoundTrip');
    const serialized = serializeToAiStudioRawJson(doc);

    expect(isAiStudioRawObject(serialized)).toBe(true);
    expect(serialized.runSettings?.model).toBe('models/gemini-2.5-pro');
    expect(serialized.chunkedPrompt?.chunks?.some((c) => c.isThought === true)).toBe(true);

    const reparsed = parseAiStudioRawJson(serialized, 'RoundTrip');
    expect(reparsed.messages).toHaveLength(2);
    expect(reparsed.systemInstruction).toBe(doc.systemInstruction);
  });
});
