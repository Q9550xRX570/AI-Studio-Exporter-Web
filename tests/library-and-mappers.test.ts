import { beforeEach, describe, expect, it } from 'vitest';
import { ConversationDocument, DEFAULT_EXPORT_OPTIONS } from '../src/core/schema';
import {
  clearMemoryLibraryForTests,
  createProject,
  deleteProject,
  formatRelativeTime,
  formatShortDateTime,
  listLibraryConversations,
  listProjects,
  moveConversationToProject,
  renameLibraryConversation,
  renameProject,
  saveConversationToLibrary,
  searchConversationsWithSnippets,
} from '../src/core/library';
import {
  mapDocumentToAiStudioView,
  mapDocumentToAntigravityView,
} from '../src/ui/mappers/mode-mappers';
import {
  buildViewerUrl,
  findMatchesInTurns,
  parseViewerUrlState,
  turnPartsToMarkdown,
} from '../src/ui/mappers/turn-markdown';
import { exportSelfContainedHtml } from '../src/core/exporters/html';
import { importConversationFromBytes } from '../src/core/importers';

const MINIMAL_DOC: ConversationDocument = {
  schemaVersion: 'aistudio-exporter/v1',
  id: 'conv-minimal-1',
  title: 'Minimal Plain Export',
  source: 'text',
  exportedAt: '2026-12-15T10:00:00.000Z',
  messages: [
    {
      id: 'm1',
      index: 0,
      role: 'user',
      parts: [{ type: 'text', text: 'Hello from a neutral plain-text fixture.' }],
    },
    {
      id: 'm2',
      index: 1,
      role: 'model',
      parts: [{ type: 'text', text: 'Plain reply without timestamps, tokens, or run settings.' }],
    },
  ],
};

const RICH_DOC: ConversationDocument = {
  schemaVersion: 'aistudio-exporter/v1',
  id: 'conv-rich-1',
  title: 'Architecture Notes',
  source: 'aistudio-drive-raw',
  createdAt: '2026-12-15T09:00:00.000Z',
  updatedAt: '2026-12-15T10:30:00.000Z',
  exportedAt: '2026-12-15T10:30:00.000Z',
  systemInstruction: 'Be concise and cite exact module names.',
  runSettings: {
    model: 'models/sample-model-pro',
    temperature: 0.4,
    thinkingLevel: 'MEDIUM',
    enableSearchAsATool: true,
    enableCodeExecution: false,
  },
  messages: [
    {
      id: 'r1',
      index: 0,
      role: 'user',
      timestamp: '2026-12-15T10:00:00.000Z',
      tokenCount: 14,
      parts: [{ type: 'text', text: 'Explain IndexedDB schema upgrades briefly.' }],
    },
    {
      id: 'r2',
      index: 1,
      role: 'model',
      timestamp: '2026-12-15T10:01:00.000Z',
      tokenCount: 64,
      parts: [
        { type: 'thought', text: 'Outline version bump and object store creation.' },
        { type: 'text', text: 'Increment **DB_VERSION** and create stores inside `onupgradeneeded`.' },
        { type: 'code', language: 'ts', code: 'const req = indexedDB.open(name, 2);' },
      ],
    },
  ],
};

describe('Local library, projects CRUD, and snippet search', () => {
  beforeEach(() => {
    clearMemoryLibraryForTests();
  });

  it('creates, renames, moves conversations into projects, and preserves conversations when deleting a project', async () => {
    await saveConversationToLibrary(MINIMAL_DOC);
    await saveConversationToLibrary(RICH_DOC);

    const folder = await createProject('Research');
    expect((await listProjects()).map((p) => p.name)).toEqual(['Research']);

    await renameProject(folder.id, 'Systems');
    expect((await listProjects())[0].name).toBe('Systems');

    await moveConversationToProject(RICH_DOC.id, folder.id);
    let all = await listLibraryConversations();
    expect(all.find((e) => e.id === RICH_DOC.id)?.projectId).toBe(folder.id);
    expect(all.find((e) => e.id === MINIMAL_DOC.id)?.projectId).toBeUndefined();

    // Deleting the project MUST return its conversations to the main list, never deleting them
    await deleteProject(folder.id);
    expect(await listProjects()).toHaveLength(0);
    all = await listLibraryConversations();
    expect(all).toHaveLength(2);
    expect(all.find((e) => e.id === RICH_DOC.id)?.projectId).toBeUndefined();
  });

  it('renames conversations locally and omits sourceDate when export lacks genuine dates', async () => {
    const minEntry = await saveConversationToLibrary(MINIMAL_DOC);
    const richEntry = await saveConversationToLibrary(RICH_DOC);

    expect(minEntry.sourceDate).toBeUndefined();
    expect(formatRelativeTime(minEntry.sourceDate)).toBe('');
    expect(richEntry.sourceDate).toBe('2026-12-15T10:30:00.000Z');

    const renamed = await renameLibraryConversation(MINIMAL_DOC.id, 'Renamed Neutral Chat');
    expect(renamed?.title).toBe('Renamed Neutral Chat');
    expect(renamed?.document.title).toBe('Renamed Neutral Chat');
  });

  it('searches across titles and message bodies returning snippets and turn index', async () => {
    await saveConversationToLibrary(MINIMAL_DOC);
    await saveConversationToLibrary(RICH_DOC);
    const all = await listLibraryConversations();

    const hits = searchConversationsWithSnippets(all, 'onupgradeneeded');
    expect(hits).toHaveLength(1);
    expect(hits[0].entry.id).toBe(RICH_DOC.id);
    expect(hits[0].matchedIn).toBe('message');
    expect(hits[0].turnIndex).toBe(1);
    expect(hits[0].snippet.toLowerCase()).toContain('onupgradeneeded');
  });

  it('formats compact relative and short date-time strings cleanly', () => {
    const now = Date.parse('2026-12-15T12:00:00.000Z');
    expect(formatRelativeTime('2026-12-15T11:56:00.000Z', now)).toBe('4m');
    expect(formatRelativeTime('2026-12-15T11:00:00.000Z', now)).toBe('1h');
    expect(formatRelativeTime('2026-12-08T12:00:00.000Z', now)).toBe('7d');
    expect(formatRelativeTime('2026-11-28T12:00:00.000Z', now)).toBe('17d');
    expect(formatShortDateTime('2026-12-15T10:01:00.000Z', 'en')).toContain('Dec');
    expect(formatShortDateTime(undefined, 'en')).toBe('');
  });
});

describe('Mode mappers, find-in-conversation, URL state, and watermark setting', () => {
  const vis = {
    includeThinking: true,
    includeSystemInstruction: true,
    includeRunSettings: true,
    includeMetadata: true,
    includeAttachments: true,
  };

  it('hides optional fields and Run settings panel when export lacks them', () => {
    const ais = mapDocumentToAiStudioView(MINIMAL_DOC, MINIMAL_DOC.messages, vis);
    expect(ais.totalTokenCount).toBeUndefined();
    expect(ais.modelLabel).toBeUndefined();
    expect(ais.hasAnyRunSettings).toBe(false);
    expect(ais.turns[0].timestamp).toBeUndefined();

    const ag = mapDocumentToAntigravityView(MINIMAL_DOC, MINIMAL_DOC.messages, vis);
    expect(ag.modelLabel).toBeUndefined();
    expect(ag.systemInstruction).toBeUndefined();
  });

  it('formats Markdown turn copy, locates in-conversation matches, and roundtrips URL state', () => {
    const md = turnPartsToMarkdown(
      ['Hello **world**.'],
      [{ language: 'ts', code: 'const x = 1;' }],
      []
    );
    expect(md).toContain('Hello **world**.');
    expect(md).toContain('```ts\nconst x = 1;\n```');

    const matches = findMatchesInTurns(
      [
        { id: 't0', index: 0, searchableText: 'alpha beta alpha' },
        { id: 't1', index: 1, searchableText: 'gamma ALPHA' },
      ],
      'alpha'
    );
    expect(matches).toHaveLength(3);
    expect(matches[2].turnId).toBe('t1');

    const url = buildViewerUrl('/viewer.html', {
      mode: 'aistudio',
      convId: 'conv-rich-1',
      turnIndex: 4,
    });
    const parsed = parseViewerUrlState(url.split('?')[1]);
    expect(parsed).toEqual({
      mode: 'aistudio',
      convId: 'conv-rich-1',
      turnIndex: 4,
      theme: undefined,
      lang: undefined,
    });
  });

  it('enables AI Studio Exporter watermark by default and removes it when disabled', () => {
    expect(DEFAULT_EXPORT_OPTIONS.includeWatermark).toBe(true);

    const htmlDefault = exportSelfContainedHtml(MINIMAL_DOC, DEFAULT_EXPORT_OPTIONS);
    expect(htmlDefault).toContain('— AI Studio Exporter</title>');

    const htmlNoWatermark = exportSelfContainedHtml(MINIMAL_DOC, {
      ...DEFAULT_EXPORT_OPTIONS,
      includeWatermark: false,
    });
    expect(htmlNoWatermark).not.toContain('— AI Studio Exporter</title>');
    expect(htmlNoWatermark).toContain(`<title>${MINIMAL_DOC.title}</title>`);
  });

  it('imports an extensionless official AI Studio Drive file without .json extension', () => {
    const officialRaw = JSON.stringify({
      runSettings: { model: 'models/sample-model-pro', temperature: 0.7 },
      chunkedPrompt: {
        chunks: [
          { role: 'user', text: 'Extensionless official file test.' },
          { role: 'model', text: 'Successfully parsed without a .json extension.' },
        ],
      },
    });
    const imported = importConversationFromBytes(
      new TextEncoder().encode(officialRaw),
      'Official_Drive_Export_No_Ext'
    );
    expect(imported.detectedFormat).toBe('aistudio-drive-raw');
    expect(imported.document.messages).toHaveLength(2);
    expect(imported.document.title).toBe('Official_Drive_Export_No_Ext');
  });
});
