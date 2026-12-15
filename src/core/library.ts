import { ConversationDocument, createDocumentId, extractPlainTextFromParts } from './schema';

export interface ProjectFolder {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface LibraryEntry {
  id: string;
  title: string;
  /** Only set when the user assigns this conversation to a project folder. */
  projectId?: string;
  source: ConversationDocument['source'];
  model?: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
  /**
   * Only populated when the imported/exported file genuinely contains a date
   * (createdAt, updatedAt, or a message timestamp). Undefined means no date will be shown.
   */
  sourceDate?: string;
  searchBlob: string;
  document: ConversationDocument;
}

export interface GlobalSearchHit {
  entry: LibraryEntry;
  matchedIn: 'title' | 'message';
  turnId?: string;
  turnIndex?: number;
  snippet: string;
}

const DB_NAME = 'ai-studio-exporter-library-v1';
const DB_VERSION = 2;
const CONV_STORE = 'conversations';
const PROJECT_STORE = 'projects';

// In-memory fallback for Node/Vitest or environments where IndexedDB is unavailable
const memoryConvs = new Map<string, LibraryEntry>();
const memoryProjects = new Map<string, ProjectFolder>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openLibraryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(CONV_STORE)) {
        const store = db.createObjectStore(CONV_STORE, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(PROJECT_STORE)) {
        const pStore = db.createObjectStore(PROJECT_STORE, { keyPath: 'id' });
        pStore.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open error'));
  });
}

function buildSearchBlob(doc: ConversationDocument): string {
  const chunks: string[] = [doc.title, doc.runSettings?.model ?? '', doc.systemInstruction ?? ''];
  for (const msg of doc.messages) {
    chunks.push(extractPlainTextFromParts(msg.parts, true));
  }
  return chunks.join(' ').toLowerCase().slice(0, 120_000);
}

function extractRealSourceDate(doc: ConversationDocument): string | undefined {
  if (doc.updatedAt && !Number.isNaN(Date.parse(doc.updatedAt))) return doc.updatedAt;
  if (doc.createdAt && !Number.isNaN(Date.parse(doc.createdAt))) return doc.createdAt;
  for (let i = doc.messages.length - 1; i >= 0; i--) {
    const ts = doc.messages[i].timestamp;
    if (ts && !Number.isNaN(Date.parse(ts))) return ts;
  }
  return undefined;
}

export function createLibraryEntry(
  doc: ConversationDocument,
  projectId?: string
): LibraryEntry {
  const nowIso = new Date().toISOString();
  const realDate = extractRealSourceDate(doc);
  return {
    id: doc.id,
    title: doc.title || 'Untitled Conversation',
    projectId: projectId?.trim() || undefined,
    source: doc.source,
    model: doc.runSettings?.model,
    messageCount: doc.messages.length,
    createdAt: doc.createdAt || doc.exportedAt || nowIso,
    updatedAt: doc.updatedAt || doc.exportedAt || nowIso,
    sourceDate: realDate,
    searchBlob: buildSearchBlob(doc),
    document: doc,
  };
}

export async function saveConversationToLibrary(
  doc: ConversationDocument,
  projectId?: string
): Promise<LibraryEntry> {
  // Preserve existing folder assignment when updating an already-saved conversation unless explicitly specified
  let effectiveProjectId = projectId;
  if (effectiveProjectId === undefined) {
    const existing = (await listLibraryConversations()).find((e) => e.id === doc.id);
    if (existing?.projectId) effectiveProjectId = existing.projectId;
  }

  const entry = createLibraryEntry(doc, effectiveProjectId);

  if (!hasIndexedDb()) {
    memoryConvs.set(entry.id, entry);
    return entry;
  }

  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CONV_STORE, 'readwrite');
      tx.objectStore(CONV_STORE).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
    });
    db.close();
  } catch {
    memoryConvs.set(entry.id, entry);
  }
  return entry;
}

export async function listLibraryConversations(): Promise<LibraryEntry[]> {
  if (!hasIndexedDb()) {
    return Array.from(memoryConvs.values()).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    );
  }

  try {
    const db = await openLibraryDb();
    const rows = await new Promise<LibraryEntry[]>((resolve, reject) => {
      const tx = db.transaction(CONV_STORE, 'readonly');
      const req = tx.objectStore(CONV_STORE).getAll();
      req.onsuccess = () => resolve((req.result as LibraryEntry[]) || []);
      req.onerror = () => reject(req.error || new Error('IndexedDB read failed'));
    });
    db.close();
    return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch {
    return Array.from(memoryConvs.values()).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    );
  }
}

export async function renameLibraryConversation(
  id: string,
  newTitle: string
): Promise<LibraryEntry | null> {
  const trimmed = newTitle.trim();
  if (!trimmed) return null;
  const all = await listLibraryConversations();
  const target = all.find((e) => e.id === id);
  if (!target) return null;

  const updatedDoc: ConversationDocument = {
    ...target.document,
    title: trimmed,
  };
  const updatedEntry: LibraryEntry = {
    ...target,
    title: trimmed,
    searchBlob: buildSearchBlob(updatedDoc),
    document: updatedDoc,
  };

  if (!hasIndexedDb()) {
    memoryConvs.set(id, updatedEntry);
    return updatedEntry;
  }

  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CONV_STORE, 'readwrite');
      tx.objectStore(CONV_STORE).put(updatedEntry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB rename failed'));
    });
    db.close();
  } catch {
    memoryConvs.set(id, updatedEntry);
  }
  return updatedEntry;
}

export async function moveConversationToProject(
  id: string,
  projectId?: string
): Promise<LibraryEntry | null> {
  const all = await listLibraryConversations();
  const target = all.find((e) => e.id === id);
  if (!target) return null;

  const updatedEntry: LibraryEntry = {
    ...target,
    projectId: projectId?.trim() || undefined,
  };

  if (!hasIndexedDb()) {
    memoryConvs.set(id, updatedEntry);
    return updatedEntry;
  }

  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CONV_STORE, 'readwrite');
      tx.objectStore(CONV_STORE).put(updatedEntry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB move failed'));
    });
    db.close();
  } catch {
    memoryConvs.set(id, updatedEntry);
  }
  return updatedEntry;
}

export async function deleteLibraryConversation(id: string): Promise<void> {
  memoryConvs.delete(id);
  if (!hasIndexedDb()) return;
  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CONV_STORE, 'readwrite');
      tx.objectStore(CONV_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB delete failed'));
    });
    db.close();
  } catch {
    // Ignore fallback errors
  }
}

/* ===========================
   Projects (User Folders) CRUD
   =========================== */

export async function listProjects(): Promise<ProjectFolder[]> {
  if (!hasIndexedDb()) {
    return Array.from(memoryProjects.values()).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    );
  }

  try {
    const db = await openLibraryDb();
    const rows = await new Promise<ProjectFolder[]>((resolve, reject) => {
      const tx = db.transaction(PROJECT_STORE, 'readonly');
      const req = tx.objectStore(PROJECT_STORE).getAll();
      req.onsuccess = () => resolve((req.result as ProjectFolder[]) || []);
      req.onerror = () => reject(req.error || new Error('IndexedDB projects read failed'));
    });
    db.close();
    return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch {
    return Array.from(memoryProjects.values()).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    );
  }
}

export async function createProject(name: string): Promise<ProjectFolder> {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('Project name cannot be empty.');
  }
  const nowIso = new Date().toISOString();
  const folder: ProjectFolder = {
    id: `proj-${createDocumentId()}`,
    name: trimmed,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (!hasIndexedDb()) {
    memoryProjects.set(folder.id, folder);
    return folder;
  }

  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PROJECT_STORE, 'readwrite');
      tx.objectStore(PROJECT_STORE).put(folder);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB create project failed'));
    });
    db.close();
  } catch {
    memoryProjects.set(folder.id, folder);
  }
  return folder;
}

export async function renameProject(id: string, newName: string): Promise<ProjectFolder | null> {
  const trimmed = newName.trim();
  if (!trimmed) return null;
  const all = await listProjects();
  const existing = all.find((p) => p.id === id);
  if (!existing) return null;

  const updated: ProjectFolder = {
    ...existing,
    name: trimmed,
    updatedAt: new Date().toISOString(),
  };

  if (!hasIndexedDb()) {
    memoryProjects.set(id, updated);
    return updated;
  }

  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PROJECT_STORE, 'readwrite');
      tx.objectStore(PROJECT_STORE).put(updated);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB rename project failed'));
    });
    db.close();
  } catch {
    memoryProjects.set(id, updated);
  }
  return updated;
}

/**
 * Deletes a project folder and returns all conversations inside it to the main ungrouped list.
 * NEVER deletes conversations.
 */
export async function deleteProject(id: string): Promise<void> {
  const convs = await listLibraryConversations();
  const affected = convs.filter((c) => c.projectId === id);

  memoryProjects.delete(id);
  for (const c of affected) {
    if (memoryConvs.has(c.id)) {
      memoryConvs.set(c.id, { ...c, projectId: undefined });
    }
  }

  if (!hasIndexedDb()) return;

  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([PROJECT_STORE, CONV_STORE], 'readwrite');
      tx.objectStore(PROJECT_STORE).delete(id);
      const convStore = tx.objectStore(CONV_STORE);
      for (const c of affected) {
        convStore.put({ ...c, projectId: undefined });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB delete project failed'));
    });
    db.close();
  } catch {
    // Ignore fallback errors
  }
}

export function clearMemoryLibraryForTests(): void {
  memoryConvs.clear();
  memoryProjects.clear();
}

/* ===========================
   Search & Snippet Extraction
   =========================== */

function buildSnippet(text: string, queryLower: string, maxLen = 132): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  const idx = clean.toLowerCase().indexOf(queryLower);
  if (idx === -1) return clean.slice(0, maxLen);

  const half = Math.floor((maxLen - queryLower.length) / 2);
  const start = Math.max(0, idx - half);
  const end = Math.min(clean.length, idx + queryLower.length + half);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return `${prefix}${clean.slice(start, end)}${suffix}`;
}

/**
 * Searches across titles and message bodies of all exported conversations,
 * returning matching snippets and the target turn so clicking opens directly at that turn.
 */
export function searchConversationsWithSnippets(
  entries: LibraryEntry[],
  query: string,
  limit = 60
): GlobalSearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const hits: GlobalSearchHit[] = [];
  for (const entry of entries) {
    if (hits.length >= limit) break;

    // Prefer first matching turn so clicking lands directly at the matching turn
    let foundMessageHit = false;
    for (const msg of entry.document.messages) {
      const body = extractPlainTextFromParts(msg.parts, true);
      if (body.toLowerCase().includes(q)) {
        hits.push({
          entry,
          matchedIn: 'message',
          turnId: msg.id,
          turnIndex: msg.index,
          snippet: buildSnippet(body, q),
        });
        foundMessageHit = true;
        break;
      }
    }

    if (!foundMessageHit && entry.title.toLowerCase().includes(q)) {
      const firstBody = entry.document.messages[0]
        ? extractPlainTextFromParts(entry.document.messages[0].parts, false)
            .replace(/\s+/g, ' ')
            .slice(0, 120)
        : '';
      hits.push({
        entry,
        matchedIn: 'title',
        snippet: firstBody || entry.title,
      });
    }
  }
  return hits;
}

export function searchLibraryEntries(entries: LibraryEntry[], query: string): LibraryEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return entries;
  return entries.filter(
    (e) =>
      e.title.toLowerCase().includes(q) ||
      (e.model && e.model.toLowerCase().includes(q)) ||
      e.searchBlob.includes(q)
  );
}

/**
 * Formats relative timestamps in Antigravity compact style: 4m, 1h, 7d, 17d.
 * Returns empty string if the export has no genuine date.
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

/**
 * Formats turn timestamps in AI Studio compact style ("Dec 13, 11:03 AM").
 * Returns empty string if no valid timestamp exists in the export.
 */
export function formatShortDateTime(isoTimestamp?: string, locale: 'tr' | 'en' = 'en'): string {
  if (!isoTimestamp) return '';
  const ts = Date.parse(isoTimestamp);
  if (Number.isNaN(ts)) return '';
  try {
    return new Intl.DateTimeFormat(locale === 'tr' ? 'tr-TR' : 'en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return isoTimestamp;
  }
}
