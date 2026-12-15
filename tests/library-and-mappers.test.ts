import { beforeEach, describe, expect, it } from 'vitest';
import { ConversationDocument } from '../src/core/schema';
import {
  clearMemoryLibraryForTests,
  deleteLibraryConversation,
  formatRelativeTime,
  groupEntriesByProject,
  listLibraryConversations,
  saveConversationToLibrary,
  searchLibraryEntries,
} from '../src/core/library';
import {
  mapDocumentToAiStudioView,
  mapDocumentToAntigravityView,
} from '../src/ui/mappers/mode-mappers';

const BASE_DOC: ConversationDocument = {
  schemaVersion: 'aistudio-exporter/v1',
  id: 'conv-1',
  title: 'Gecko Fenix PDF Analizi',
  source: 'aistudio-drive-raw',
  exportedAt: '2026-12-15T16:56:00.000Z',
  updatedAt: '2026-12-15T16:56:00.000Z',
  systemInstruction: 'Kısa ve net cevap ver.',
  runSettings: {
    model: 'models/gemini-2.5-pro',
    temperature: 0.7,
    topP: 0.95,
  },
  messages: [
    {
      id: 'm1',
      index: 0,
      role: 'user',
      tokenCount: 18,
      parts: [{ type: 'text', text: 'Fenix için PDF stratejisi nedir?' }],
    },
    {
      id: 'm2',
      index: 1,
      role: 'model',
      tokenCount: 64,
      parts: [
        { type: 'thought', text: 'pdf-lib ve fontkit değerlendiriliyor.' },
        { type: 'text', text: 'İstemci tarafında pdf-lib kullan.' },
      ],
    },
  ],
};

const SPARSE_DOC: ConversationDocument = {
  schemaVersion: 'aistudio-exporter/v1',
  id: 'conv-sparse',
  title: 'Düz Metin Sohbet',
  source: 'text',
  exportedAt: '2026-12-08T12:00:00.000Z',
  messages: [
    {
      id: 's1',
      index: 0,
      role: 'user',
      parts: [{ type: 'text', text: 'Merhaba' }],
    },
    {
      id: 's2',
      index: 1,
      role: 'model',
      parts: [{ type: 'text', text: 'Selam' }],
    },
  ],
};

describe('Local conversation library & relative timestamps', () => {
  beforeEach(() => {
    clearMemoryLibraryForTests();
  });

  it('saves, lists, searches, groups by project, and deletes conversations', async () => {
    await saveConversationToLibrary(BASE_DOC);
    await saveConversationToLibrary(SPARSE_DOC);

    const all = await listLibraryConversations();
    expect(all).toHaveLength(2);
    expect(all[0].id).toBe('conv-1'); // Newer updatedAt first

    const searchByBody = searchLibraryEntries(all, 'pdf-lib');
    expect(searchByBody).toHaveLength(1);
    expect(searchByBody[0].id).toBe('conv-1');

    const grouped = groupEntriesByProject(all);
    expect(grouped.map((g) => g.project)).toEqual(['Google Drive', 'Local Files']);

    await deleteLibraryConversation('conv-1');
    const afterDelete = await listLibraryConversations();
    expect(afterDelete).toHaveLength(1);
    expect(afterDelete[0].id).toBe('conv-sparse');
  });

  it('formats compact relative times accurately (4m, 1h, 7d, 17d)', () => {
    const now = Date.parse('2026-12-15T17:00:00.000Z');
    expect(formatRelativeTime('2026-12-15T16:56:00.000Z', now)).toBe('4m');
    expect(formatRelativeTime('2026-12-15T16:00:00.000Z', now)).toBe('1h');
    expect(formatRelativeTime('2026-12-08T17:00:00.000Z', now)).toBe('7d');
    expect(formatRelativeTime('2026-11-28T17:00:00.000Z', now)).toBe('17d');
  });
});

describe('Centralized mode mappers (strict zero-fabrication fidelity)', () => {
  const allVisible = {
    includeThinking: true,
    includeSystemInstruction: true,
    includeRunSettings: true,
    includeMetadata: true,
    includeAttachments: true,
  };

  it('maps real metadata, thoughts, and model settings accurately', () => {
    const ag = mapDocumentToAntigravityView(BASE_DOC, BASE_DOC.messages, allVisible, 'Google Drive');
    expect(ag.modelLabel).toBe('gemini-2.5-pro');
    expect(ag.turns[1].thoughts).toEqual(['pdf-lib ve fontkit değerlendiriliyor.']);

    const ais = mapDocumentToAiStudioView(BASE_DOC, BASE_DOC.messages, allVisible);
    expect(ais.totalTokenCount).toBe(82);
    expect(ais.hasAnyRunSettings).toBe(true);
    expect(ais.modelLabel).toBe('gemini-2.5-pro');
  });

  it('never fabricates tokenCount, modelLabel, or runSettings when absent from source data', () => {
    const ag = mapDocumentToAntigravityView(SPARSE_DOC, SPARSE_DOC.messages, allVisible);
    expect(ag.modelLabel).toBeUndefined();
    expect(ag.systemInstruction).toBeUndefined();
    expect(ag.turns[0].tokenCount).toBeUndefined();

    const ais = mapDocumentToAiStudioView(SPARSE_DOC, SPARSE_DOC.messages, allVisible);
    expect(ais.totalTokenCount).toBeUndefined();
    expect(ais.hasAnyRunSettings).toBe(false);
    expect(ais.modelLabel).toBeUndefined();
  });
});
