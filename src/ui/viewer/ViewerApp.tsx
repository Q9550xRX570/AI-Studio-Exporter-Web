import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  ConversationDocument,
  ExportFormat,
  UserPreferences,
  extractPlainTextFromParts,
} from '../../core/schema';
import {
  GlobalSearchHit,
  LibraryEntry,
  ProjectFolder,
  createProject,
  deleteLibraryConversation,
  deleteProject,
  listLibraryConversations,
  listProjects,
  moveConversationToProject,
  renameLibraryConversation,
  renameProject,
  saveConversationToLibrary,
} from '../../core/library';
import { importConversationFromBytesAsync } from '../../core/importers';
import {
  downloadConversationExport,
  exportAiStudioRawJson,
  exportCleanJson,
  exportMarkdown,
  exportPlainText,
} from '../../core/exporters';
import { storageGet, storageRemove } from '../../platform/browser-api';
import { getMessages } from '../i18n';
import {
  applyThemeAttributes,
  buildExportOptions,
  getDefaultPreferences,
  loadPreferences,
  savePreferences,
} from '../state/preferences';
import {
  buildViewerUrl,
  findMatchesInTurns,
  parseViewerUrlState,
} from '../mappers/turn-markdown';
import { AntigravityShell } from './shells/AntigravityShell';
import { AiStudioShell } from './shells/AiStudioShell';
import { ExternalPdfState, RawTab, ShellSharedProps, ViewMode } from './shells/types';
import { ActiveModal, ViewerModals } from './components/ViewerModals';

const SESSION_DOC_KEY = 'pending_studio_session';

interface NavSnapshot {
  convId: string | null;
  turnIndex?: number;
}

export function ViewerApp() {
  const [prefs, setPrefs] = useState<UserPreferences>(getDefaultPreferences);
  const [doc, setDoc] = useState<ConversationDocument | null>(null);
  const [externalPdf, setExternalPdf] = useState<ExternalPdfState | null>(null);
  const [detectedFormat, setDetectedFormat] = useState<string>('');
  const [originalFileText, setOriginalFileText] = useState<string>('');

  // Local library & user-created project folders
  const [libraryEntries, setLibraryEntries] = useState<LibraryEntry[]>([]);
  const [projects, setProjects] = useState<ProjectFolder[]>([]);
  const [activeEntryId, setActiveEntryId] = useState<string | null>(null);

  // Viewer navigation history (paired with browser URL history)
  const [navStack, setNavStack] = useState<NavSnapshot[]>([]);
  const [navIndex, setNavIndex] = useState<number>(-1);

  // Find-in-conversation (repurposed bottom message box)
  const [findQuery, setFindQuery] = useState('');
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);

  // Active turn & view mode
  const [activeTurnIndex, setActiveTurnIndex] = useState(0);
  const [viewMode, setViewMode] = useState<ViewMode>('ui');
  const [rawTab, setRawTab] = useState<RawTab>('official');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Modals & UI feedback
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [officialPdfPromptOpen, setOfficialPdfPromptOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copiedRaw, setCopiedRaw] = useState(false);
  const [toast, setToast] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const officialPdfInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const libraryRef = useRef(libraryEntries);
  libraryRef.current = libraryEntries;

  const t = getMessages(prefs.locale);

  const showToast = useCallback((kind: 'ok' | 'error' | 'info', text: string) => {
    setToast({ kind, text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    applyThemeAttributes(prefs.themePreset, prefs.colorMode, prefs.locale);
  }, [prefs.themePreset, prefs.colorMode, prefs.locale]);

  useEffect(() => {
    return () => {
      if (externalPdf?.blobUrl) URL.revokeObjectURL(externalPdf.blobUrl);
    };
  }, [externalPdf]);

  const clearExternalPdf = () => {
    setExternalPdf((prev) => {
      if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
      return null;
    });
  };

  const syncUrl = useCallback(
    (
      mode: 'antigravity' | 'aistudio',
      convId?: string | null,
      turnIndex?: number,
      replace = false
    ) => {
      try {
        const nextUrl = buildViewerUrl(window.location.pathname, {
          mode,
          convId: convId || undefined,
          turnIndex: convId ? turnIndex : undefined,
        });
        const currentUrl = `${window.location.pathname}${window.location.search}`;
        if (nextUrl === currentUrl) return;
        if (replace) {
          window.history.replaceState({ mode, convId, turnIndex }, '', nextUrl);
        } else {
          window.history.pushState({ mode, convId, turnIndex }, '', nextUrl);
        }
      } catch {
        // Ignore history restrictions in sandboxed environments
      }
    },
    []
  );

  const scrollToTurnIndex = useCallback((turnIndex: number) => {
    setActiveTurnIndex(turnIndex);
    window.requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-turn-index="${turnIndex}"]`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  }, []);

  const pushNavSnapshot = useCallback(
    (snap: NavSnapshot) => {
      setNavStack((prev) => {
        const sliced = prev.slice(0, navIndex + 1);
        const last = sliced[sliced.length - 1];
        if (last && last.convId === snap.convId && last.turnIndex === snap.turnIndex) {
          return sliced;
        }
        const next = [...sliced, snap];
        setNavIndex(next.length - 1);
        return next;
      });
    },
    [navIndex]
  );

  const applyLoadedDocument = useCallback(
    async (
      loadedDoc: ConversationDocument,
      formatLabel: string,
      rawText: string,
      opts: {
        persistToLibrary?: boolean;
        recordNav?: boolean;
        targetTurnIndex?: number;
        replaceUrl?: boolean;
      } = {}
    ) => {
      const {
        persistToLibrary = true,
        recordNav = true,
        targetTurnIndex,
        replaceUrl = false,
      } = opts;
      clearExternalPdf();
      setDoc(loadedDoc);
      setDetectedFormat(formatLabel);
      setOriginalFileText(rawText);
      setSelectedIds(new Set(loadedDoc.messages.map((m) => m.id)));
      setFindQuery('');
      setActiveMatchIndex(0);
      setActiveEntryId(loadedDoc.id);
      setViewMode('ui');

      const initialTurn =
        typeof targetTurnIndex === 'number' && targetTurnIndex >= 0 ? targetTurnIndex : 0;
      setActiveTurnIndex(initialTurn);

      if (recordNav) {
        pushNavSnapshot({ convId: loadedDoc.id, turnIndex: targetTurnIndex });
      }

      syncUrl(prefsRef.current.themePreset, loadedDoc.id, targetTurnIndex, replaceUrl);

      if (persistToLibrary) {
        await saveConversationToLibrary(loadedDoc);
        const refreshed = await listLibraryConversations();
        setLibraryEntries(refreshed);
      }

      if (typeof targetTurnIndex === 'number') {
        setTimeout(() => scrollToTurnIndex(targetTurnIndex), 60);
      }
    },
    [pushNavSnapshot, scrollToTurnIndex, syncUrl]
  );

  const refreshLibraryState = useCallback(async () => {
    const [convs, folders] = await Promise.all([listLibraryConversations(), listProjects()]);
    setLibraryEntries(convs);
    setProjects(folders);
    return { convs, folders };
  }, []);

  // Initial load: preferences, library, projects, session doc, and addressable URL state
  useEffect(() => {
    let alive = true;
    (async () => {
      const loadedPrefs = await loadPreferences();
      if (!alive) return;

      const urlState = parseViewerUrlState(window.location.search);
      const effectivePrefs: UserPreferences = {
        ...loadedPrefs,
        themePreset: urlState.mode ?? loadedPrefs.themePreset,
        colorMode: urlState.theme ?? loadedPrefs.colorMode,
        locale: urlState.lang ?? loadedPrefs.locale,
      };
      setPrefs(effectivePrefs);
      prefsRef.current = effectivePrefs;
      applyThemeAttributes(
        effectivePrefs.themePreset,
        effectivePrefs.colorMode,
        effectivePrefs.locale
      );

      const { convs } = await refreshLibraryState();
      if (!alive) return;

      const rawParams = new URLSearchParams(window.location.search);
      if (rawParams.get('action') === 'official-pdf') {
        setOfficialPdfPromptOpen(true);
      }
      if (rawParams.get('source') === 'session') {
        const pending = await storageGet<{
          document?: ConversationDocument;
          captureMethod?: string;
        }>(SESSION_DOC_KEY);
        if (alive && pending?.document) {
          await applyLoadedDocument(
            pending.document,
            pending.captureMethod || 'aistudio-live',
            pending.document.rawOriginal
              ? typeof pending.document.rawOriginal === 'string'
                ? pending.document.rawOriginal
                : JSON.stringify(pending.document.rawOriginal, null, 2)
              : JSON.stringify(pending.document, null, 2),
            { replaceUrl: true }
          );
          await storageRemove(SESSION_DOC_KEY);
          return;
        }
      }

      if (urlState.convId) {
        const match = convs.find((e) => e.id === urlState.convId);
        if (match) {
          const rawStr = match.document.rawOriginal
            ? typeof match.document.rawOriginal === 'string'
              ? match.document.rawOriginal
              : JSON.stringify(match.document.rawOriginal, null, 2)
            : JSON.stringify(match.document, null, 2);
          await applyLoadedDocument(match.document, match.source, rawStr, {
            persistToLibrary: false,
            recordNav: true,
            targetTurnIndex: urlState.turnIndex,
            replaceUrl: true,
          });
          return;
        }
      }

      // Record empty initial state cleanly in URL
      setNavStack([{ convId: null }]);
      setNavIndex(0);
      syncUrl(effectivePrefs.themePreset, null, undefined, true);
    })();

    return () => {
      alive = false;
    };
  }, []);

  // Browser Back / Forward (`popstate`) sync with addressable URL state
  useEffect(() => {
    const onPopState = () => {
      const urlState = parseViewerUrlState(window.location.search);
      if (urlState.mode && urlState.mode !== prefsRef.current.themePreset) {
        setPrefs((prev) => ({ ...prev, themePreset: urlState.mode! }));
      }
      if (!urlState.convId) {
        setDoc(null);
        setActiveEntryId(null);
        setFindQuery('');
        return;
      }
      const found = libraryRef.current.find((e) => e.id === urlState.convId);
      if (found) {
        const rawStr = found.document.rawOriginal
          ? typeof found.document.rawOriginal === 'string'
            ? found.document.rawOriginal
            : JSON.stringify(found.document.rawOriginal, null, 2)
          : JSON.stringify(found.document, null, 2);
        applyLoadedDocument(found.document, found.source, rawStr, {
          persistToLibrary: false,
          recordNav: false,
          targetTurnIndex: urlState.turnIndex,
          replaceUrl: true,
        }).catch(() => {});
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [applyLoadedDocument]);

  const updatePrefs = (updater: (prev: UserPreferences) => UserPreferences) => {
    setPrefs((prev) => {
      const next = updater(prev);
      savePreferences(next).catch(() => {});
      if (next.themePreset !== prev.themePreset) {
        syncUrl(next.themePreset, activeEntryId, activeEntryId ? activeTurnIndex : undefined, false);
      }
      return next;
    });
  };

  const openEntry = useCallback(
    (entry: LibraryEntry, targetTurnIndex?: number, recordNav = true) => {
      const rawStr = entry.document.rawOriginal
        ? typeof entry.document.rawOriginal === 'string'
          ? entry.document.rawOriginal
          : JSON.stringify(entry.document.rawOriginal, null, 2)
        : JSON.stringify(entry.document, null, 2);
      applyLoadedDocument(entry.document, entry.source, rawStr, {
        persistToLibrary: false,
        recordNav,
        targetTurnIndex,
      }).catch(() => {});
    },
    [applyLoadedDocument]
  );

  // Back / Forward buttons in Antigravity top strip
  const canGoBack = navIndex > 0;
  const canGoForward = navIndex >= 0 && navIndex < navStack.length - 1;

  const navigateToSnapshot = useCallback(
    (idx: number) => {
      const snap = navStack[idx];
      if (!snap) return;
      setNavIndex(idx);
      if (!snap.convId) {
        setDoc(null);
        setActiveEntryId(null);
        syncUrl(prefsRef.current.themePreset, null, undefined, true);
        return;
      }
      const target = libraryEntries.find((e) => e.id === snap.convId);
      if (target) {
        openEntry(target, snap.turnIndex, false);
      }
    },
    [navStack, libraryEntries, openEntry, syncUrl]
  );

  const handleGoBack = useCallback(() => {
    if (!canGoBack) return;
    navigateToSnapshot(navIndex - 1);
  }, [canGoBack, navIndex, navigateToSnapshot]);

  const handleGoForward = useCallback(() => {
    if (!canGoForward) return;
    navigateToSnapshot(navIndex + 1);
  }, [canGoForward, navIndex, navigateToSnapshot]);

  // Visible messages (always all messages of open doc; Find highlights in place instead of hiding turns)
  const visibleMessages = useMemo(() => doc?.messages ?? [], [doc]);

  // Find-in-conversation matches across the open conversation
  const findMatches = useMemo(() => {
    if (!doc || !findQuery.trim()) return [];
    const searchableTurns = doc.messages.map((m) => ({
      id: m.id,
      index: m.index,
      searchableText: extractPlainTextFromParts(m.parts, prefs.exportOptions.includeThinking),
    }));
    return findMatchesInTurns(searchableTurns, findQuery);
  }, [doc, findQuery, prefs.exportOptions.includeThinking]);

  useEffect(() => {
    setActiveMatchIndex(0);
    if (findMatches.length > 0) {
      scrollToTurnIndex(findMatches[0].turnIndex);
    }
  }, [findQuery]);

  const handleNextMatch = useCallback(() => {
    if (findMatches.length === 0) return;
    const nextIdx = (activeMatchIndex + 1) % findMatches.length;
    setActiveMatchIndex(nextIdx);
    const match = findMatches[nextIdx];
    if (match) scrollToTurnIndex(match.turnIndex);
  }, [findMatches, activeMatchIndex, scrollToTurnIndex]);

  const handlePrevMatch = useCallback(() => {
    if (findMatches.length === 0) return;
    const prevIdx = (activeMatchIndex - 1 + findMatches.length) % findMatches.length;
    setActiveMatchIndex(prevIdx);
    const match = findMatches[prevIdx];
    if (match) scrollToTurnIndex(match.turnIndex);
  }, [findMatches, activeMatchIndex, scrollToTurnIndex]);

  const handleJumpToTurn = useCallback(
    (turnIndex: number) => {
      if (!doc || doc.messages.length === 0) return;
      const clamped = Math.max(0, Math.min(doc.messages.length - 1, turnIndex));
      scrollToTurnIndex(clamped);
      if (activeEntryId) {
        syncUrl(prefsRef.current.themePreset, activeEntryId, clamped, true);
      }
    },
    [doc, activeEntryId, scrollToTurnIndex, syncUrl]
  );

  const handleCopyTurnLink = useCallback(
    (turnIndex: number) => {
      if (!activeEntryId) return;
      const url = new URL(
        buildViewerUrl(window.location.pathname, {
          mode: prefsRef.current.themePreset,
          convId: activeEntryId,
          turnIndex,
        }),
        window.location.origin
      ).toString();
      if (navigator.clipboard) {
        navigator.clipboard.writeText(url).then(() => {
          showToast('ok', t.linkCopied);
        });
      }
    },
    [activeEntryId, showToast, t.linkCopied]
  );

  // Global keyboard shortcuts: Ctrl/Cmd+K, Alt+Left/Right, Alt+Up/Down & j/k turn navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setActiveModal({ kind: 'global-search' });
        return;
      }

      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        handleGoBack();
        return;
      }
      if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        handleGoForward();
        return;
      }

      if (!doc || activeModal) return;

      if ((e.altKey && e.key === 'ArrowDown') || (!isTyping && e.key === 'j')) {
        e.preventDefault();
        handleJumpToTurn(activeTurnIndex + 1);
      } else if ((e.altKey && e.key === 'ArrowUp') || (!isTyping && e.key === 'k')) {
        e.preventDefault();
        handleJumpToTurn(activeTurnIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [doc, activeModal, activeTurnIndex, handleGoBack, handleGoForward, handleJumpToTurn]);

  // File import (universal — extensionless Drive files, PDF, HTML, JSON, MD, TXT, ZIP)
  const handleFileObject = async (file: File, exportToPdfImmediately = false) => {
    setBusy(true);
    try {
      const buf = await file.arrayBuffer();
      const outcome = await importConversationFromBytesAsync(new Uint8Array(buf), file.name);

      if (outcome.kind === 'external-pdf') {
        setDoc(null);
        setActiveEntryId(null);
        setDetectedFormat('external-pdf');
        setOriginalFileText('');
        const blob = new Blob([outcome.pdfBytes as unknown as BlobPart], {
          type: 'application/pdf',
        });
        const blobUrl = URL.createObjectURL(blob);
        setExternalPdf((prev) => {
          if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
          return {
            filename: file.name,
            blobUrl,
            pageCount: outcome.pageCount,
          };
        });
        return;
      }

      await applyLoadedDocument(outcome.document, outcome.detectedFormat, outcome.rawText);

      if (exportToPdfImmediately) {
        const opts = buildExportOptions(prefsRef.current);
        const filename = await downloadConversationExport(outcome.document, 'pdf', opts);
        showToast('ok', `${t.exportSuccess} ${filename}`);
      }
    } catch (err) {
      showToast('error', `${t.exportError} ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  // Project & Conversation CRUD handlers
  const handleCreateProject = async (name: string) => {
    await createProject(name);
    await refreshLibraryState();
  };

  const handleRenameProject = async (id: string, name: string) => {
    await renameProject(id, name);
    await refreshLibraryState();
  };

  const handleDeleteProject = async (id: string) => {
    await deleteProject(id);
    await refreshLibraryState();
  };

  const handleRenameConversation = async (id: string, title: string) => {
    const updated = await renameLibraryConversation(id, title);
    await refreshLibraryState();
    if (updated && activeEntryId === id) {
      setDoc(updated.document);
    }
  };

  const handleRenameActiveInline = async (newTitle: string) => {
    if (!activeEntryId) return;
    await handleRenameConversation(activeEntryId, newTitle);
  };

  const handleMoveConversation = async (id: string, projectId?: string) => {
    await moveConversationToProject(id, projectId);
    await refreshLibraryState();
  };

  const handleDeleteConversation = async (id: string) => {
    await deleteLibraryConversation(id);
    await refreshLibraryState();
    if (activeEntryId === id) {
      setDoc(null);
      setActiveEntryId(null);
      setDetectedFormat('');
      setOriginalFileText('');
      setFindQuery('');
      syncUrl(prefsRef.current.themePreset, null, undefined, true);
    }
  };

  const activeExportOptions = useMemo(() => {
    const selectedArr = doc ? Array.from(selectedIds) : undefined;
    return buildExportOptions(prefs, selectedArr);
  }, [prefs, doc, selectedIds]);

  const rawTextOutput = useMemo(() => {
    if (!doc) return '';
    switch (rawTab) {
      case 'official':
        return exportAiStudioRawJson(doc, activeExportOptions);
      case 'clean':
        return exportCleanJson(doc, activeExportOptions);
      case 'markdown':
        return exportMarkdown(doc, activeExportOptions);
      case 'txt':
        return exportPlainText(doc, activeExportOptions);
      case 'original':
        return originalFileText || exportAiStudioRawJson(doc, activeExportOptions);
    }
  }, [doc, rawTab, activeExportOptions, originalFileText]);

  const handleExport = async (format: ExportFormat) => {
    if (!doc) return;
    if (selectedIds.size === 0) {
      showToast('error', t.noMessagesFound);
      return;
    }
    setBusy(true);
    try {
      const filename = await downloadConversationExport(doc, format, activeExportOptions);
      showToast('ok', `${t.exportSuccess} ${filename}`);
    } catch (err) {
      showToast('error', `${t.exportError} ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const toggleSelectMessage = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCopyRaw = () => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(rawTextOutput).then(() => {
      setCopiedRaw(true);
      setTimeout(() => setCopiedRaw(false), 1400);
    });
  };

  const handleSelectSearchHit = (hit: GlobalSearchHit) => {
    openEntry(hit.entry, hit.turnIndex, true);
  };

  const sharedProps: ShellSharedProps = {
    t,
    prefs,
    updatePrefs,
    doc,
    detectedFormat,
    externalPdf,
    clearExternalPdf,
    libraryEntries,
    projects,
    activeEntryId,
    onSelectLibraryEntry: (entry, turnIndex) => openEntry(entry, turnIndex, true),
    onOpenGlobalSearch: () => setActiveModal({ kind: 'global-search' }),
    onOpenExportModal: () => setActiveModal({ kind: 'export' }),
    onOpenSettingsModal: () => setActiveModal({ kind: 'settings' }),
    onOpenCreateProject: () => setActiveModal({ kind: 'create-project' }),
    onOpenRenameProject: (project) => setActiveModal({ kind: 'rename-project', project }),
    onRequestDeleteProject: (project) => setActiveModal({ kind: 'confirm-delete-project', project }),
    onOpenRenameConversation: (entry) => setActiveModal({ kind: 'rename-conv', entry }),
    onRenameActiveConversationInline: handleRenameActiveInline,
    onOpenMoveToProject: (entry) => setActiveModal({ kind: 'move-conv', entry }),
    onRequestDeleteConversation: (entry) => setActiveModal({ kind: 'confirm-delete-conv', entry }),
    canGoBack,
    canGoForward,
    onGoBack: handleGoBack,
    onGoForward: handleGoForward,
    findQuery,
    setFindQuery,
    findMatches,
    activeMatchIndex,
    onNextMatch: handleNextMatch,
    onPrevMatch: handlePrevMatch,
    activeTurnIndex,
    onJumpToTurn: handleJumpToTurn,
    onCopyTurnLink: handleCopyTurnLink,
    viewMode,
    setViewMode,
    rawTab,
    setRawTab,
    rawTextOutput,
    copiedRaw,
    onCopyRaw: handleCopyRaw,
    selectedIds,
    toggleSelectMessage,
    visibleMessages,
    onTriggerFilePicker: () => fileInputRef.current?.click(),
    onTriggerOfficialFileToPdf: () => officialPdfInputRef.current?.click(),
    onDropFile: (file) => {
      handleFileObject(file, false).catch(() => {});
    },
    onExport: (format) => {
      handleExport(format).catch(() => {});
    },
    busy,
    toast,
  };

  return (
    <>
      {/* Hidden universal file picker (NO accept attribute so extensionless official AI Studio files show on all OS/Fenix) */}
      <input
        ref={fileInputRef}
        type="file"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = (e.target as HTMLInputElement).files?.[0];
          if (file) handleFileObject(file, false);
          (e.target as HTMLInputElement).value = '';
        }}
      />
      {/* Hidden file picker for Official extensionless file -> direct PDF export */}
      <input
        ref={officialPdfInputRef}
        type="file"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = (e.target as HTMLInputElement).files?.[0];
          if (file) {
            setOfficialPdfPromptOpen(false);
            handleFileObject(file, true);
          }
          (e.target as HTMLInputElement).value = '';
        }}
      />

      {prefs.themePreset === 'antigravity' ? (
        <AntigravityShell {...sharedProps} />
      ) : (
        <AiStudioShell {...sharedProps} />
      )}

      {officialPdfPromptOpen && (
        <div
          class="vm-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setOfficialPdfPromptOpen(false)}
        >
          <div class="vm-dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '420px' }}>
            <div class="vm-header">
              <h2 class="vm-title">{t.officialFileToPdf}</h2>
              <button
                type="button"
                class="vm-close"
                aria-label={t.cancel}
                onClick={() => setOfficialPdfPromptOpen(false)}
              >
                ×
              </button>
            </div>
            <div class="vm-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                {t.dropzoneSubtitle}
              </p>
              <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  class="btn"
                  onClick={() => setOfficialPdfPromptOpen(false)}
                >
                  {t.cancel}
                </button>
                <button
                  type="button"
                  class="btn btn-primary"
                  disabled={busy}
                  onClick={() => officialPdfInputRef.current?.click()}
                >
                  {t.chooseFile}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ViewerModals
        modal={activeModal}
        onClose={() => setActiveModal(null)}
        t={t}
        prefs={prefs}
        updatePrefs={updatePrefs}
        doc={doc}
        libraryEntries={libraryEntries}
        projects={projects}
        selectedCount={selectedIds.size}
        onSelectAll={() => doc && setSelectedIds(new Set(doc.messages.map((m) => m.id)))}
        onSelectNone={() => setSelectedIds(new Set())}
        onSelectSearchHit={handleSelectSearchHit}
        onExport={(fmt) => {
          handleExport(fmt).catch(() => {});
        }}
        onTriggerOfficialFileToPdf={() => officialPdfInputRef.current?.click()}
        onCreateProject={handleCreateProject}
        onRenameProject={handleRenameProject}
        onDeleteProject={handleDeleteProject}
        onRenameConversation={handleRenameConversation}
        onMoveConversation={handleMoveConversation}
        onDeleteConversation={handleDeleteConversation}
        busy={busy}
      />

      {toast && <div class="vm-toast">{toast.text}</div>}
    </>
  );
}
