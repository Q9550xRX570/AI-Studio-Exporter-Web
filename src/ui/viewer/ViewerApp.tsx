import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  ConversationDocument,
  ExportFormat,
  MessageRole,
  UserPreferences,
  extractPlainTextFromParts,
} from '../../core/schema';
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
import { CodeBlock, MarkdownRenderer } from '../components/MarkdownRenderer';

const SESSION_DOC_KEY = 'pending_studio_session';

type ViewMode = 'ui' | 'text';
type RawTab = 'official' | 'clean' | 'markdown' | 'txt' | 'original';

interface ExternalPdfState {
  filename: string;
  blobUrl: string;
  pageCount?: number;
}

const SAMPLE_OFFICIAL_RAW = {
  runSettings: {
    model: 'models/gemini-2.5-pro',
    temperature: 0.7,
    topP: 0.95,
    topK: 64,
    maxOutputTokens: 8192,
    thinkingBudget: 4096,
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
  const [viewMode, setViewMode] = useState<ViewMode>('ui');
  const [rawTab, setRawTab] = useState<RawTab>('official');
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | MessageRole>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [thoughtsExpanded, setThoughtsExpanded] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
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

  useEffect(() => {
    let alive = true;
    (async () => {
      const loadedPrefs = await loadPreferences();
      if (!alive) return;
      setPrefs(loadedPrefs);
      applyThemeAttributes(loadedPrefs.themePreset, loadedPrefs.colorMode, loadedPrefs.locale);

      const params = new URLSearchParams(window.location.search);
      if (params.get('source') === 'session') {
        const pending = await storageGet<{
          document?: ConversationDocument;
          captureMethod?: string;
        }>(SESSION_DOC_KEY);
        if (alive && pending?.document) {
          applyLoadedDocument(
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
      }
    })();

    return () => {
      alive = false;
    };
  }, []);

  const clearExternalPdf = () => {
    setExternalPdf((prev) => {
      if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
      return null;
    });
  };

  const applyLoadedDocument = (
    loadedDoc: ConversationDocument,
    formatLabel: string,
    rawText: string
  ) => {
    clearExternalPdf();
    setDoc(loadedDoc);
    setDetectedFormat(formatLabel);
    setOriginalFileText(rawText);
    setSelectedIds(new Set(loadedDoc.messages.map((m) => m.id)));
    setSearchQuery('');
    setRoleFilter('all');
    setToast(null);
  };

  const updatePrefs = (updater: (prev: UserPreferences) => UserPreferences) => {
    setPrefs((prev) => {
      const next = updater(prev);
      savePreferences(next).catch(() => {});
      return next;
    });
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
          // ignore history restrictions
        }
      }

      if (outcome.kind === 'external-pdf') {
        setDoc(null);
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
        setSidebarOpen(false);
        return;
      }

      applyLoadedDocument(outcome.document, outcome.detectedFormat, outcome.rawText);
      setSidebarOpen(false);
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
    // Deliberately pass extensionless filename to demonstrate official Drive file handling
    const result = importConversationFromBytes(bytes, 'Fenix_PDF_Mimarisi_AI_Studio');
    applyLoadedDocument(result.document, result.detectedFormat, result.rawText);
    setSidebarOpen(false);
  };

  const visibleMessages = useMemo(() => {
    if (!doc) return [];
    const q = searchQuery.trim().toLowerCase();
    return doc.messages.filter((m) => {
      if (roleFilter !== 'all' && m.role !== roleFilter) return false;
      if (!q) return true;
      const text = extractPlainTextFromParts(m.parts, prefs.exportOptions.includeThinking).toLowerCase();
      return text.includes(q);
    });
  }, [doc, roleFilter, searchQuery, prefs.exportOptions.includeThinking]);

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

  const formatButtons: Array<{ id: ExportFormat; ext: string; desc: string }> = [
    { id: 'pdf', ext: '.PDF', desc: t.formatPdfDesc },
    { id: 'html', ext: '.HTML', desc: t.formatHtmlDesc },
    { id: 'md', ext: '.MD', desc: t.formatMdDesc },
    { id: 'txt', ext: '.TXT', desc: t.formatTxtDesc },
    { id: 'json', ext: '.JSON', desc: t.formatJsonDesc },
    { id: 'raw', ext: 'AI Studio', desc: t.formatRawDesc },
    { id: 'zip', ext: '.ZIP', desc: t.formatZipDesc },
  ];

  return (
    <div class="studio-shell">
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

      <header class="studio-topbar">
        <div class="brand">
          <button
            type="button"
            class="btn btn-sm mobile-drawer-btn"
            onClick={() => setSidebarOpen((o) => !o)}
          >
            ☰ {t.sidebarToggle}
          </button>
          <span class="brand-mark">✦</span>
          <span>{t.appTitle}</span>
          <span class="badge badge-accent">{t.freeBadge}</span>
        </div>

        <div class="header-controls">
          {doc && (
            <>
              <button
                type="button"
                class={`btn btn-sm ${viewMode === 'ui' ? 'btn-active' : ''}`}
                onClick={() => setViewMode('ui')}
              >
                {t.viewModeUi}
              </button>
              <button
                type="button"
                class={`btn btn-sm ${viewMode === 'text' ? 'btn-active' : ''}`}
                onClick={() => setViewMode('text')}
              >
                {t.viewModeText}
              </button>
            </>
          )}

          <select
            class="select"
            style={{ minHeight: '30px', padding: '4px 8px', fontSize: '12px' }}
            aria-label={t.themeStyle}
            value={prefs.themePreset}
            onChange={(e) =>
              updatePrefs((p) => ({
                ...p,
                themePreset: (e.target as HTMLSelectElement).value as 'aistudio' | 'antigravity',
              }))
            }
          >
            <option value="aistudio">Google AI Studio</option>
            <option value="antigravity">Google Antigravity</option>
          </select>

          <button
            type="button"
            class="btn btn-sm"
            title={t.colorMode}
            onClick={() =>
              updatePrefs((p) => ({
                ...p,
                colorMode: p.colorMode === 'dark' ? 'light' : 'dark',
              }))
            }
          >
            {prefs.colorMode === 'dark' ? '🌙' : '☀️'}
          </button>

          <button
            type="button"
            class="btn btn-sm"
            onClick={() =>
              updatePrefs((p) => ({
                ...p,
                locale: p.locale === 'tr' ? 'en' : 'tr',
              }))
            }
          >
            {prefs.locale.toUpperCase()}
          </button>
        </div>
      </header>

      <div
        class={`drawer-backdrop ${sidebarOpen ? 'open' : ''}`}
        onClick={() => setSidebarOpen(false)}
      />

      <div class="studio-main">
        <aside class={`studio-sidebar ${sidebarOpen ? 'open' : ''}`}>
          {/* Dropzone */}
          <div
            class={`dropzone ${dragging ? 'dragging' : ''}`}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const file = e.dataTransfer?.files?.[0];
              if (file) handleFileObject(file);
            }}
          >
            <div style={{ fontWeight: 600, fontSize: '13px', marginBottom: '4px' }}>
              📂 {t.chooseFile}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {t.dropzoneSubtitle}
            </div>
          </div>

          {/* Content Toggles */}
          <div>
            <div class="section-label">{t.contentOptions}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label class="toggle-item">
                <input
                  type="checkbox"
                  checked={prefs.exportOptions.includeThinking}
                  onChange={(e) =>
                    updatePrefs((p) => ({
                      ...p,
                      exportOptions: {
                        ...p.exportOptions,
                        includeThinking: (e.target as HTMLInputElement).checked,
                      },
                    }))
                  }
                />
                <span>{t.includeThinking}</span>
              </label>
              <label class="toggle-item">
                <input
                  type="checkbox"
                  checked={prefs.exportOptions.includeSystemInstruction}
                  onChange={(e) =>
                    updatePrefs((p) => ({
                      ...p,
                      exportOptions: {
                        ...p.exportOptions,
                        includeSystemInstruction: (e.target as HTMLInputElement).checked,
                      },
                    }))
                  }
                />
                <span>{t.includeSystem}</span>
              </label>
              <label class="toggle-item">
                <input
                  type="checkbox"
                  checked={prefs.exportOptions.includeRunSettings}
                  onChange={(e) =>
                    updatePrefs((p) => ({
                      ...p,
                      exportOptions: {
                        ...p.exportOptions,
                        includeRunSettings: (e.target as HTMLInputElement).checked,
                      },
                    }))
                  }
                />
                <span>{t.includeParams}</span>
              </label>
              <label class="toggle-item">
                <input
                  type="checkbox"
                  checked={prefs.exportOptions.includeMetadata}
                  onChange={(e) =>
                    updatePrefs((p) => ({
                      ...p,
                      exportOptions: {
                        ...p.exportOptions,
                        includeMetadata: (e.target as HTMLInputElement).checked,
                      },
                    }))
                  }
                />
                <span>{t.includeMetadata}</span>
              </label>
              <label class="toggle-item">
                <input
                  type="checkbox"
                  checked={prefs.exportOptions.includeAttachments}
                  onChange={(e) =>
                    updatePrefs((p) => ({
                      ...p,
                      exportOptions: {
                        ...p.exportOptions,
                        includeAttachments: (e.target as HTMLInputElement).checked,
                      },
                    }))
                  }
                />
                <span>{t.includeAttachments}</span>
              </label>
            </div>
          </div>

          {/* Export / Convert Panel */}
          <div>
            <div class="section-label">
              {t.exportSection}
              {doc ? ` (${selectedIds.size}/${doc.messages.length})` : ''}
            </div>
            <div class="select-grid" style={{ marginBottom: '8px' }}>
              <select
                class="select"
                value={prefs.exportOptions.markdownStyle}
                onChange={(e) =>
                  updatePrefs((p) => ({
                    ...p,
                    exportOptions: {
                      ...p.exportOptions,
                      markdownStyle: (e.target as HTMLSelectElement).value as 'standard' | 'obsidian',
                    },
                  }))
                }
              >
                <option value="standard">MD: {t.mdStandard}</option>
                <option value="obsidian">MD: {t.mdObsidian}</option>
              </select>
              <select
                class="select"
                value={prefs.exportOptions.pdfMode}
                onChange={(e) =>
                  updatePrefs((p) => ({
                    ...p,
                    exportOptions: {
                      ...p.exportOptions,
                      pdfMode: (e.target as HTMLSelectElement).value as 'direct' | 'print',
                    },
                  }))
                }
              >
                <option value="direct">{t.pdfDirect}</option>
                <option value="print">{t.pdfPrint}</option>
              </select>
            </div>

            <div class="format-grid">
              {formatButtons.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  class="btn format-btn"
                  disabled={!doc || busy}
                  onClick={() => handleExport(f.id)}
                >
                  <span class="fmt-ext">{f.ext}</span>
                  <span class="fmt-desc">{f.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Model Run Settings Card */}
          {doc?.runSettings && prefs.exportOptions.includeRunSettings && (
            <div class="card">
              <div class="section-label">{t.modelSettings}</div>
              <div class="meta-pills">
                {doc.runSettings.model && <span class="badge">{doc.runSettings.model}</span>}
                {doc.runSettings.temperature !== undefined && (
                  <span class="badge">temp: {doc.runSettings.temperature}</span>
                )}
                {doc.runSettings.topP !== undefined && (
                  <span class="badge">topP: {doc.runSettings.topP}</span>
                )}
                {doc.runSettings.topK !== undefined && (
                  <span class="badge">topK: {doc.runSettings.topK}</span>
                )}
                {doc.runSettings.maxOutputTokens !== undefined && (
                  <span class="badge">maxTok: {doc.runSettings.maxOutputTokens}</span>
                )}
                {doc.runSettings.thinkingBudget !== undefined && (
                  <span class="badge">think: {doc.runSettings.thinkingBudget}</span>
                )}
              </div>
            </div>
          )}

          {toast && (
            <div class={`status-banner ${toast.kind === 'error' ? 'error' : toast.kind === 'ok' ? 'ok' : ''}`}>
              {toast.text}
            </div>
          )}
        </aside>

        <main class="studio-content">
          {externalPdf ? (
            <div>
              <div
                class="toolbar-row"
                style={{ justifyContent: 'space-between', alignItems: 'center' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <h1 style={{ margin: 0, fontSize: '18px' }}>{externalPdf.filename}</h1>
                  <span class="badge badge-accent">PDF</span>
                  {externalPdf.pageCount && (
                    <span class="badge">{externalPdf.pageCount} p.</span>
                  )}
                </div>
                <button type="button" class="btn btn-sm" onClick={clearExternalPdf}>
                  {t.closePreview}
                </button>
              </div>
              <div class="status-banner" style={{ marginBottom: '12px' }}>
                {t.externalPdfNotice}
              </div>
              <iframe
                class="pdf-preview-frame"
                title={externalPdf.filename}
                src={externalPdf.blobUrl}
              />
            </div>
          ) : !doc ? (
            <div
              class={`dropzone dropzone-hero ${dragging ? 'dragging' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const file = e.dataTransfer?.files?.[0];
                if (file) handleFileObject(file);
              }}
            >
              <div style={{ fontSize: '36px', marginBottom: '12px' }}>✦</div>
              <h2 style={{ margin: '0 0 8px', fontSize: '20px' }}>{t.dropzoneTitle}</h2>
              <p style={{ margin: '0 0 20px', color: 'var(--text-muted)' }}>{t.dropzoneSubtitle}</p>
              <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  class="btn btn-primary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  📂 {t.chooseFile}
                </button>
                <button type="button" class="btn" onClick={handleLoadSample}>
                  ✨ {t.loadSample}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div style={{ marginBottom: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <h1 style={{ margin: 0, fontSize: '20px' }}>{doc.title}</h1>
                  {detectedFormat && (
                    <span class="badge badge-accent">
                      {t.detectedFormat}: {detectedFormat}
                    </span>
                  )}
                  <span class="badge">
                    {doc.messages.length} {t.messagesCount}
                  </span>
                </div>
              </div>

              {viewMode === 'ui' ? (
                <>
                  <div class="toolbar-row">
                    <input
                      type="search"
                      class="input"
                      style={{ flex: '1 1 220px' }}
                      placeholder={t.searchPlaceholder}
                      value={searchQuery}
                      onInput={(e) => setSearchQuery((e.target as HTMLInputElement).value)}
                    />
                    <button
                      type="button"
                      class={`btn btn-sm ${roleFilter === 'all' ? 'btn-active' : ''}`}
                      onClick={() => setRoleFilter('all')}
                    >
                      {t.filterAll}
                    </button>
                    <button
                      type="button"
                      class={`btn btn-sm ${roleFilter === 'user' ? 'btn-active' : ''}`}
                      onClick={() => setRoleFilter('user')}
                    >
                      {t.filterUser}
                    </button>
                    <button
                      type="button"
                      class={`btn btn-sm ${roleFilter === 'model' ? 'btn-active' : ''}`}
                      onClick={() => setRoleFilter('model')}
                    >
                      {t.filterModel}
                    </button>
                    <button
                      type="button"
                      class="btn btn-sm"
                      onClick={() => setThoughtsExpanded((x) => !x)}
                    >
                      {thoughtsExpanded ? t.collapseThoughts : t.expandThoughts}
                    </button>
                  </div>

                  <div class="toolbar-row">
                    <span class="badge badge-accent">
                      {selectedIds.size} / {doc.messages.length} {t.selectedCount}
                    </span>
                    <button
                      type="button"
                      class="btn btn-sm"
                      onClick={() => setSelectedIds(new Set(doc.messages.map((m) => m.id)))}
                    >
                      {t.selectAll}
                    </button>
                    <button
                      type="button"
                      class="btn btn-sm"
                      onClick={() => setSelectedIds(new Set())}
                    >
                      {t.selectNone}
                    </button>
                    <button
                      type="button"
                      class="btn btn-sm"
                      onClick={() => setSelectedIds(new Set(visibleMessages.map((m) => m.id)))}
                    >
                      {t.selectMatches}
                    </button>
                  </div>

                  {doc.systemInstruction && prefs.exportOptions.includeSystemInstruction && (
                    <div class="card" style={{ marginBottom: '14px' }}>
                      <div class="section-label">{t.systemInstruction}</div>
                      <MarkdownRenderer
                        markdown={doc.systemInstruction}
                        copyLabel={t.copy}
                        copiedLabel={t.copied}
                      />
                    </div>
                  )}

                  {visibleMessages.map((msg) => {
                    const isSelected = selectedIds.has(msg.id);
                    return (
                      <article
                        key={msg.id}
                        class={`turn-card ${msg.role} ${isSelected ? '' : 'unselected'}`}
                      >
                        <div class="turn-header">
                          <div class="turn-left">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectMessage(msg.id)}
                              aria-label={`Select message ${msg.index + 1}`}
                            />
                            <span class="turn-role">
                              {msg.role === 'user'
                                ? t.userRole
                                : msg.role === 'system'
                                  ? 'System'
                                  : t.modelRole}
                            </span>
                            <span class="turn-meta">#{msg.index + 1}</span>
                          </div>
                          {prefs.exportOptions.includeMetadata && (
                            <div class="turn-meta">
                              {[
                                msg.timestamp,
                                msg.tokenCount !== undefined ? `${msg.tokenCount} tokens` : undefined,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          )}
                        </div>

                        {msg.parts.map((part, pIdx) => {
                          if (part.type === 'thought') {
                            if (!prefs.exportOptions.includeThinking) return null;
                            return (
                              <details
                                key={`${msg.id}-t-${pIdx}`}
                                class="thought-box"
                                open={thoughtsExpanded}
                              >
                                <summary class="thought-summary">
                                  💭 {t.thinkingProcess}
                                </summary>
                                <div class="thought-body">
                                  <MarkdownRenderer
                                    markdown={part.text}
                                    copyLabel={t.copy}
                                    copiedLabel={t.copied}
                                  />
                                </div>
                              </details>
                            );
                          }

                          if (part.type === 'text') {
                            return (
                              <MarkdownRenderer
                                key={`${msg.id}-txt-${pIdx}`}
                                markdown={part.text}
                                copyLabel={t.copy}
                                copiedLabel={t.copied}
                              />
                            );
                          }

                          if (part.type === 'code') {
                            return (
                              <CodeBlock
                                key={`${msg.id}-c-${pIdx}`}
                                code={part.code}
                                language={part.language}
                                copyLabel={t.copy}
                                copiedLabel={t.copied}
                              />
                            );
                          }

                          if (part.type === 'code_result') {
                            return (
                              <CodeBlock
                                key={`${msg.id}-cr-${pIdx}`}
                                code={part.output}
                                language={part.outcome || 'output'}
                                copyLabel={t.copy}
                                copiedLabel={t.copied}
                              />
                            );
                          }

                          if (part.type === 'attachment') {
                            if (!prefs.exportOptions.includeAttachments) return null;
                            if (part.dataBase64 && part.mimeType.startsWith('image/')) {
                              return (
                                <img
                                  key={`${msg.id}-att-${pIdx}`}
                                  class="att-image"
                                  alt={part.name || 'attachment'}
                                  src={`data:${part.mimeType};base64,${part.dataBase64}`}
                                />
                              );
                            }
                            return (
                              <div key={`${msg.id}-att-${pIdx}`} class="att-chip">
                                📎 {part.name || part.mimeType}
                                {part.driveFileId ? ` (Drive: ${part.driveFileId})` : ''}
                              </div>
                            );
                          }

                          return null;
                        })}
                      </article>
                    );
                  })}
                </>
              ) : (
                <>
                  {/* Yazılı (Raw / Text / JSON / Markdown) View */}
                  <div class="toolbar-row">
                    <button
                      type="button"
                      class={`btn btn-sm ${rawTab === 'official' ? 'btn-active' : ''}`}
                      onClick={() => setRawTab('official')}
                    >
                      {t.rawTabOfficial}
                    </button>
                    <button
                      type="button"
                      class={`btn btn-sm ${rawTab === 'clean' ? 'btn-active' : ''}`}
                      onClick={() => setRawTab('clean')}
                    >
                      {t.rawTabClean}
                    </button>
                    <button
                      type="button"
                      class={`btn btn-sm ${rawTab === 'markdown' ? 'btn-active' : ''}`}
                      onClick={() => setRawTab('markdown')}
                    >
                      {t.rawTabMarkdown}
                    </button>
                    <button
                      type="button"
                      class={`btn btn-sm ${rawTab === 'txt' ? 'btn-active' : ''}`}
                      onClick={() => setRawTab('txt')}
                    >
                      {t.rawTabText}
                    </button>
                    <button
                      type="button"
                      class={`btn btn-sm ${rawTab === 'original' ? 'btn-active' : ''}`}
                      onClick={() => setRawTab('original')}
                    >
                      {t.rawTabOriginal}
                    </button>
                    <button
                      type="button"
                      class="btn btn-sm btn-primary"
                      style={{ marginLeft: 'auto' }}
                      onClick={handleCopyRaw}
                    >
                      {copiedRaw ? t.copied : t.copy}
                    </button>
                  </div>

                  <pre class="raw-viewer-box">{rawTextOutput}</pre>
                </>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
