import { ConversationDocument, extractPlainTextFromParts } from './schema';

export interface LibraryEntry {
  id: string;
  title: string;
  project: string;
  source: ConversationDocument['source'];
  model?: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
  searchBlob: string;
  document: ConversationDocument;
}

const DB_NAME = 'ai-studio-exporter-library-v1';
const DB_VERSION = 1;
const STORE_NAME = 'conversations';

// In-memory fallback for Node/Vitest or environments where IndexedDB is unavailable
const memoryStore = new Map<string, LibraryEntry>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openLibraryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open error'));
  });
}

function inferProjectName(doc: ConversationDocument, explicitProject?: string): string {
  if (explicitProject?.trim()) return explicitProject.trim();
  switch (doc.source) {
    case 'aistudio-live':
      return 'AI Studio Live';
    case 'aistudio-drive-raw':
      return 'Google Drive';
    case 'exporter-pdf':
    case 'exporter-html':
    case 'exporter-json':
      return 'Exports';
    case 'zip':
      return 'Archives';
    default:
      return 'Local Files';
  }
}

function buildSearchBlob(doc: ConversationDocument): string {
  const chunks: string[] = [doc.title, doc.runSettings?.model ?? '', doc.systemInstruction ?? ''];
  for (const msg of doc.messages) {
    chunks.push(extractPlainTextFromParts(msg.parts, true));
  }
  return chunks.join(' ').toLowerCase().slice(0, 50_000);
}

export function createLibraryEntry(
  doc: ConversationDocument,
  projectName?: string
): LibraryEntry {
  const nowIso = new Date().toISOString();
  return {
    id: doc.id,
    title: doc.title || 'Untitled Conversation',
    project: inferProjectName(doc, projectName),
    source: doc.source,
    model: doc.runSettings?.model,
    messageCount: doc.messages.length,
    createdAt: doc.createdAt || doc.exportedAt || nowIso,
    updatedAt: doc.updatedAt || doc.exportedAt || nowIso,
    searchBlob: buildSearchBlob(doc),
    document: doc,
  };
}

export async function saveConversationToLibrary(
  doc: ConversationDocument,
  projectName?: string
): Promise<LibraryEntry> {
  const entry = createLibraryEntry(doc, projectName);

  if (!hasIndexedDb()) {
    memoryStore.set(entry.id, entry);
    return entry;
  }

  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
    });
    db.close();
  } catch {
    memoryStore.set(entry.id, entry);
  }
  return entry;
}

export async function listLibraryConversations(): Promise<LibraryEntry[]> {
  if (!hasIndexedDb()) {
    return Array.from(memoryStore.values()).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    );
  }

  try {
    const db = await openLibraryDb();
    const rows = await new Promise<LibraryEntry[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as LibraryEntry[]) || []);
      req.onerror = () => reject(req.error || new Error('IndexedDB read failed'));
    });
    db.close();
    return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch {
    return Array.from(memoryStore.values()).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    );
  }
}

export async function deleteLibraryConversation(id: string): Promise<void> {
  memoryStore.delete(id);
  if (!hasIndexedDb()) return;
  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB delete failed'));
    });
    db.close();
  } catch {
    // Ignore fallback errors
  }
}

export function clearMemoryLibraryForTests(): void {
  memoryStore.clear();
}

export function searchLibraryEntries(entries: LibraryEntry[], query: string): LibraryEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return entries;
  return entries.filter(
    (e) =>
      e.title.toLowerCase().includes(q) ||
      e.project.toLowerCase().includes(q) ||
      (e.model && e.model.toLowerCase().includes(q)) ||
      e.searchBlob.includes(q)
  );
}

export function groupEntriesByProject(
  entries: LibraryEntry[]
): Array<{ project: string; entries: LibraryEntry[] }> {
  const map = new Map<string, LibraryEntry[]>();
  for (const entry of entries) {
    const list = map.get(entry.project) ?? [];
    list.push(entry);
    map.set(entry.project, list);
  }
  return Array.from(map.entries()).map(([project, list]) => ({
    project,
    entries: list,
  }));
}

/**
 * Formats relative timestamps cleanly in Antigravity compact style: 4m, 1h, 7d, 17d.
 */
export function formatRelativeTime(isoTimestamp?: string, nowMs = Date.now()): string {
  if (!isoTimestamp) return '';
  const ts = Date.parse(isoTimestamp);
  if (Number.isNaN(ts)) return '';

  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return '1m';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 365) return `${diffDay}d`;
  const diffYear = Math.floor(diffDay / 365);
  return `${diffYear}y`;
}
