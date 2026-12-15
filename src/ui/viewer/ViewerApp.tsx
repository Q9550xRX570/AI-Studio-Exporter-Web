import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  ConversationDocument,
  ExportFormat,
  MessageRole,
  UserPreferences,
  extractPlainTextFromParts,
} from '../../core/schema';
import {
  LibraryEntry,
  deleteLibraryConversation,
  listLibraryConversations,
  saveConversationToLibrary,
} from '../../core/library';
import { importConversationFromBytes, importConversationFromBytesAsync } from '../../core/importers';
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
import { AntigravityShell } from './shells/AntigravityShell';
import { AiStudioShell } from './shells/AiStudioShell';
import { ExternalPdfState, RawTab, ShellSharedProps, ViewMode } from './shells/types';

const SESSION_DOC_KEY = 'pending_studio_session';

const SAMPLE_OFFICIAL_RAW = {
  runSettings: {
    model: 'models/gemini-2.5-pro',
    temperature: 0.7,
    topP: 0.95,
    topK: 64,
    maxOutputTokens: 8192,
    thinkingBudget: 4096,
    enableSearchAsATool: true,
    enableCodeExecution: false,
  },
  systemInstruction: {
    parts: [
      {
        text: 'Sen yardımcı, açık kaynak yanlısı bir yazılım mimarısın. Cevaplarını net ve Türkçe ver.',
      },
    ],
  },
  chunkedPrompt: {
    chunks: [
      {
        role: 'user',
        text: 'Firefox Android (Fenix) üzerinde Türkçe karakter ve renkli emoji 🚀✨🇹🇷 destekli PDF dışa aktarma nasıl çalışır?',
        tokenCount: 24,
        createTime: '2026-12-15T12:00:00Z',
      },
      {
        role: 'model',
        isThought: true,
        text: 'Kullanıcı Firefox Android (Fenix) üzerindeki PDF dışa aktarma kısıtlarını soruyor.\n1. tabs.saveAsPDF() Android sürümünde mevcut değil.\n2. pdf-lib + yerel gömülü TTF font (Liberation) + tarayıcı içi Canvas renkli emoji PNG gömme ile hem Türkçe karakterler hem renkli emojiler kusursuz görünür.',
        createTime: '2026-12-15T12:00:03Z',
      },
      {
        role: 'model',
        text: '### Fenix Android İçin Doğrudan PDF Mimarisi ✅\n\nFirefox Android (Fenix) masaüstündeki `browser.tabs.saveAsPDF()` API\'sini desteklemez. Bu nedenle en güvenilir yöntem:\n\n- **İstemci tarafı gerçek PDF üretimi (`pdf-lib` + `fontkit`)**: Gömülü **Liberation Sans / Mono** TTF fontlarıyla `ğ, ü, ş, ı, İ, ö, ç` karakterleri kusursuz işlenir.\n- **Renkli Emoji & Kayıpsız Yeniden Açma**: Emojiler (🚀, 💡, 🎯, 🇹🇷) yüksek çözünürlüklü satır içi PNG olarak gömülür ve sohbet verisi PDF içine kayıpsız eklenir!\n\n```ts\nconst pdf = await PDFDocument.create();\npdf.registerFontkit(fontkit);\nconst font = await pdf.embedFont(liberationSansBytes, { subset: true });\n```\n\nMasaüstünde ise dilersen tarayıcının yerel **PDF: Yazdır** modunu da seçebilirsin.',
        tokenCount: 148,
        createTime: '2026-12-15T12:00:08Z',
      },
    ],
  },
};

export function ViewerApp() {
  const [prefs, setPrefs] = useState<UserPreferences>(getDefaultPreferences);
  const [doc, setDoc] = useState<ConversationDocument | null>(null);
  const [externalPdf, setExternalPdf] = useState<ExternalPdfState | null>(null);
  const [detectedFormat, setDetectedFormat] = useState<string>('');
  const [originalFileText, setOriginalFileText] = useState<string>('');

  // Real local conversation library & navigation history stack
  const [libraryEntries, setLibraryEntries] = useState<LibraryEntry[]>([]);
  const [activeEntryId, setActiveEntryId] = useState<string | null>(null);
  const [navStack, setNavStack] = useState<string[]>([]);
  const [navIndex, setNavIndex] = useState<number>(-1);

  const [librarySearch, setLibrarySearch] = useState('');
  const [chatSearch, setChatSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | MessageRole>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('ui');
  const [rawTab, setRawTab] = useState<RawTab>('official');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [thoughtsExpanded, setThoughtsExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copiedRaw, setCopiedRaw] = useState(false);
  const [toast, setToast] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const t = getMessages(prefs.locale);

  useEffect(() => {
    applyThemeAttributes(prefs.themePreset, prefs.colorMode, prefs.locale);
  }, [prefs.themePreset, prefs.colorMode, prefs.locale]);

  useEffect(() => {
    return () => {
      if (externalPdf?.blobUrl) {
        URL.revokeObjectURL(externalPdf.blobUrl);
      }
    };
  }, [externalPdf]);

  const clearExternalPdf = () => {
    setExternalPdf((prev) => {
      if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
      return null;
    });
  };

  const pushNavHistory = (id: string) => {
    setNavStack((prev) => {
      const sliced = prev.slice(0, navIndex + 1);
      if (sliced[sliced.length - 1] === id) return sliced;
      const next = [...sliced, id];
      setNavIndex(next.length - 1);
      return next;
    });
  };

  const applyLoadedDocument = async (
    loadedDoc: ConversationDocument,
    formatLabel: string,
    rawText: string,
    opts: { persistToLibrary?: boolean; recordNav?: boolean } = {}
  ) => {
    const { persistToLibrary = true, recordNav = true } = opts;
    clearExternalPdf();
    setDoc(loadedDoc);
    setDetectedFormat(formatLabel);
    setOriginalFileText(rawText);
    setSelectedIds(new Set(loadedDoc.messages.map((m) => m.id)));
    setChatSearch('');
    setRoleFilter('all');
    setActiveEntryId(loadedDoc.id);
    setToast(null);

    if (recordNav) {
      pushNavHistory(loadedDoc.id);
    }

    if (persistToLibrary) {
      await saveConversationToLibrary(loadedDoc);
      const refreshed = await listLibraryConversations();
      setLibraryEntries(refreshed);
    }
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      const loadedPrefs = await loadPreferences();
      if (!alive) return;

      const params = new URLSearchParams(window.location.search);
      const urlMode = params.get('mode');
      const urlTheme = params.get('theme');
      const urlLocale = params.get('lang');

      const effectivePrefs: UserPreferences = {
        ...loadedPrefs,
        themePreset:
          urlMode === 'antigravity' || urlMode === 'aistudio' ? urlMode : loadedPrefs.themePreset,
        colorMode: urlTheme === 'dark' || urlTheme === 'light' ? urlTheme : loadedPrefs.colorMode,
        locale: urlLocale === 'tr' || urlLocale === 'en' ? urlLocale : loadedPrefs.locale,
      };
      setPrefs(effectivePrefs);
      applyThemeAttributes(
        effectivePrefs.themePreset,
        effectivePrefs.colorMode,
        effectivePrefs.locale
      );

      const savedList = await listLibraryConversations();
      if (!alive) return;
      setLibraryEntries(savedList);

      if (params.get('source') === 'session') {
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
              : JSON.stringify(pending.document, null, 2)
          );
          await storageRemove(SESSION_DOC_KEY);
        }
      } else if (params.get('demo') === '1') {
        // Seed sample chat only when explicitly requested via ?demo=1 (e.g., visual verification)
        const rawStr = JSON.stringify(SAMPLE_OFFICIAL_RAW, null, 2);
        const bytes = new TextEncoder().encode(rawStr);
        const result = importConversationFromBytes(bytes, 'Fenix_PDF_Mimarisi_AI_Studio');
        result.document.id = 'sample-fenix-pdf';
        await applyLoadedDocument(result.document, result.detectedFormat, result.rawText, {
          persistToLibrary: true,
        });
      }
    })();

    return () => {
      alive = false;
    };
  }, []);

  // Keyboard navigation for history back/forward
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        handleGoBack();
      } else if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        handleGoForward();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navStack, navIndex, libraryEntries]);

  const updatePrefs = (updater: (prev: UserPreferences) => UserPreferences) => {
    setPrefs((prev) => {
      const next = updater(prev);
      savePreferences(next).catch(() => {});
      return next;
    });
  };

  const handleSelectLibraryEntry = (entry: LibraryEntry, recordNav = true) => {
    const rawStr = entry.document.rawOriginal
      ? typeof entry.document.rawOriginal === 'string'
        ? entry.document.rawOriginal
        : JSON.stringify(entry.document.rawOriginal, null, 2)
      : JSON.stringify(entry.document, null, 2);
    applyLoadedDocument(entry.document, entry.source, rawStr, {
      persistToLibrary: false,
      recordNav,
    }).catch(() => {});
  };

  const handleDeleteLibraryEntry = async (id: string) => {
    await deleteLibraryConversation(id);
    const refreshed = await listLibraryConversations();
    setLibraryEntries(refreshed);
    if (activeEntryId === id) {
      setDoc(null);
      setActiveEntryId(null);
      setDetectedFormat('');
      setOriginalFileText('');
    }
  };

  const canGoBack = navIndex > 0;
  const canGoForward = navIndex >= 0 && navIndex < navStack.length - 1;

  const handleGoBack = () => {
    if (!canGoBack) return;
    const nextIdx = navIndex - 1;
    const targetId = navStack[nextIdx];
    const target = libraryEntries.find((e) => e.id === targetId);
    if (target) {
      setNavIndex(nextIdx);
      handleSelectLibraryEntry(target, false);
    }
  };

  const handleGoForward = () => {
    if (!canGoForward) return;
    const nextIdx = navIndex + 1;
    const targetId = navStack[nextIdx];
    const target = libraryEntries.find((e) => e.id === targetId);
    if (target) {
      setNavIndex(nextIdx);
      handleSelectLibraryEntry(target, false);
    }
  };

  const handleFileObject = async (file: File) => {
    setBusy(true);
    try {
      const buf = await file.arrayBuffer();
      const outcome = await importConversationFromBytesAsync(new Uint8Array(buf), file.name);

      if (window.location.search) {
        try {
          window.history.replaceState(null, '', window.location.pathname);
        } catch {
          // ignore
        }
      }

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
        setToast(null);
        return;
      }

      await applyLoadedDocument(outcome.document, outcome.detectedFormat, outcome.rawText);
    } catch (err) {
      setToast({
        kind: 'error',
        text: `${t.exportError} ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleLoadSample = () => {
    const rawStr = JSON.stringify(SAMPLE_OFFICIAL_RAW, null, 2);
    const bytes = new TextEncoder().encode(rawStr);
    const result = importConversationFromBytes(bytes, 'Fenix_PDF_Mimarisi_AI_Studio');
    result.document.id = 'sample-fenix-pdf';
    applyLoadedDocument(result.document, result.detectedFormat, result.rawText).catch(() => {});
  };

  const visibleMessages = useMemo(() => {
    if (!doc) return [];
    const q = chatSearch.trim().toLowerCase();
    return doc.messages.filter((m) => {
      if (roleFilter !== 'all' && m.role !== roleFilter) return false;
      if (!q) return true;
      const text = extractPlainTextFromParts(
        m.parts,
        prefs.exportOptions.includeThinking
      ).toLowerCase();
      return text.includes(q);
    });
  }, [doc, roleFilter, chatSearch, prefs.exportOptions.includeThinking]);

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
      setToast({ kind: 'error', text: t.noMessagesFound });
      return;
    }
    setBusy(true);
    try {
      const filename = await downloadConversationExport(doc, format, activeExportOptions);
      setToast({ kind: 'ok', text: `${t.exportSuccess} ${filename}` });
    } catch (err) {
      setToast({
        kind: 'error',
        text: `${t.exportError} ${err instanceof Error ? err.message : String(err)}`,
      });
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

  const sharedProps: ShellSharedProps = {
    t,
    prefs,
    updatePrefs,
    doc,
    detectedFormat,
    externalPdf,
    clearExternalPdf,
    libraryEntries,
    activeEntryId,
    onSelectLibraryEntry: (entry) => handleSelectLibraryEntry(entry, true),
    onDeleteLibraryEntry: handleDeleteLibraryEntry,
    canGoBack,
    canGoForward,
    onGoBack: handleGoBack,
    onGoForward: handleGoForward,
    librarySearch,
    setLibrarySearch,
    chatSearch,
    setChatSearch,
    roleFilter,
    setRoleFilter,
    viewMode,
    setViewMode,
    rawTab,
    setRawTab,
    rawTextOutput,
    copiedRaw,
    onCopyRaw: handleCopyRaw,
    selectedIds,
    toggleSelectMessage,
    onSelectAll: () => doc && setSelectedIds(new Set(doc.messages.map((m) => m.id))),
    onSelectNone: () => setSelectedIds(new Set()),
    onSelectMatches: () => setSelectedIds(new Set(visibleMessages.map((m) => m.id))),
    thoughtsExpanded,
    setThoughtsExpanded,
    visibleMessages,
    onTriggerFilePicker: () => fileInputRef.current?.click(),
    onDropFile: (file) => {
      handleFileObject(file).catch(() => {});
    },
    onLoadSample: handleLoadSample,
    onExport: (format) => {
      handleExport(format).catch(() => {});
    },
    busy,
    toast,
  };

  return (
    <>
      {/* Hidden universal file picker: intentionally NO `accept` attribute so Android/Fenix shows extensionless Drive files */}
      <input
        ref={fileInputRef}
        type="file"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = (e.target as HTMLInputElement).files?.[0];
          if (file) handleFileObject(file);
          (e.target as HTMLInputElement).value = '';
        }}
      />
      {prefs.themePreset === 'antigravity' ? (
        <AntigravityShell {...sharedProps} />
      ) : (
        <AiStudioShell {...sharedProps} />
      )}
    </>
  );
}
