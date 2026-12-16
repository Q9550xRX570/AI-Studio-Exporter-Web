import { useEffect, useState } from 'preact/hooks';
import {
  CaptureMode,
  ConversationDocument,
  ExportFormat,
  UserPreferences,
} from '../../core/schema';
import { downloadConversationExport } from '../../core/exporters';
import {
  hasHostPermission,
  openExtensionTab,
  queryActiveTab,
  reloadTab,
  requestHostPermission,
  sendRuntimeMessage,
  sendTabMessage,
} from '../../platform/browser-api';
import { getMessages } from '../i18n';
import { ExtensionMark } from '../icons/antigravity-icons';
import {
  applyThemeAttributes,
  buildExportOptions,
  getDefaultPreferences,
  loadPreferences,
  savePreferences,
} from '../state/preferences';

interface TabStatus {
  isAiStudio: boolean;
  tabId?: number;
  title?: string;
  hasNetworkCapture?: boolean;
  captureOrigin?: 'network' | 'angular-state' | 'dom';
  estimatedTurns?: number;
}

export function PopupApp() {
  const [prefs, setPrefs] = useState<UserPreferences>(getDefaultPreferences);
  const [tabStatus, setTabStatus] = useState<TabStatus>({ isAiStudio: false });
  const [hasPermission, setHasPermission] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'info' | 'ok' | 'error'; text: string } | null>(
    null
  );

  const t = getMessages(prefs.locale);

  useEffect(() => {
    applyThemeAttributes(prefs.themePreset, prefs.colorMode, prefs.locale);
  }, [prefs.themePreset, prefs.colorMode, prefs.locale]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const loaded = await loadPreferences();
      if (!alive) return;
      setPrefs(loaded);
      applyThemeAttributes(loaded.themePreset, loaded.colorMode, loaded.locale);

      const permOk = await hasHostPermission();
      if (!alive) return;
      setHasPermission(permOk);

      const tab = await queryActiveTab();
      if (!alive || !tab?.id || !tab.url?.startsWith('https://aistudio.google.com')) {
        setTabStatus({ isAiStudio: false });
        return;
      }

      try {
        const res = await sendTabMessage<{
          ok?: boolean;
          title?: string;
          hasNetworkCapture?: boolean;
          captureOrigin?: 'network' | 'angular-state' | 'dom';
          estimatedTurns?: number;
        }>(tab.id, { type: 'GET_STATUS' });
        if (!alive) return;
        setTabStatus({
          isAiStudio: true,
          tabId: tab.id,
          title: res?.title || tab.title,
          hasNetworkCapture: res?.hasNetworkCapture,
          captureOrigin: res?.captureOrigin,
          estimatedTurns: res?.estimatedTurns,
        });
      } catch {
        if (!alive) return;
        setTabStatus({
          isAiStudio: true,
          tabId: tab.id,
          title: tab.title,
        });
      }
    })();

    return () => {
      alive = false;
    };
  }, []);

  const updatePrefs = (updater: (prev: UserPreferences) => UserPreferences) => {
    setPrefs((prev) => {
      const next = updater(prev);
      savePreferences(next).catch(() => {});
      return next;
    });
  };

  const handleGrantPermission = async () => {
    const granted = await requestHostPermission();
    setHasPermission(granted);
  };

  const handleReloadTab = async () => {
    if (tabStatus.tabId === undefined) return;
    setBusy(true);
    setStatusMsg({ kind: 'info', text: t.reloadingTab });
    try {
      await reloadTab(tabStatus.tabId);
    } catch (err) {
      setStatusMsg({
        kind: 'error',
        text: `${t.exportError} ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setBusy(false);
    }
  };

  const extractActiveChat = async (): Promise<{
    document: ConversationDocument;
    captureMethod: string;
  }> => {
    if (!tabStatus.isAiStudio || tabStatus.tabId === undefined) {
      throw new Error(t.statusNotAiStudio);
    }
    const res = await sendTabMessage<{
      ok?: boolean;
      document?: ConversationDocument;
      captureMethod?: string;
      error?: string;
    }>(tabStatus.tabId, {
      type: 'EXTRACT_CONVERSATION',
      captureMode: prefs.captureMode ?? 'auto',
    });

    if (!res?.ok || !res.document) {
      throw new Error(res?.error || t.noMessagesFound);
    }
    if (res.document.messages.length === 0) {
      throw new Error(t.noMessagesFound);
    }
    return {
      document: res.document,
      captureMethod: res.captureMethod || 'dom-fallback',
    };
  };

  const handleQuickExport = async (format: ExportFormat) => {
    setBusy(true);
    setStatusMsg({ kind: 'info', text: t.extracting });
    try {
      const { document: doc } = await extractActiveChat();
      const opts = buildExportOptions(prefs);
      const filename = await downloadConversationExport(doc, format, opts);
      setStatusMsg({ kind: 'ok', text: `${t.exportSuccess} ${filename}` });
    } catch (err) {
      setStatusMsg({
        kind: 'error',
        text: `${t.exportError} ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleOpenStudioDirect = async () => {
    await openExtensionTab('viewer.html');
  };

  const handleOpenStudioWithScan = async () => {
    if (!tabStatus.isAiStudio || tabStatus.tabId === undefined) {
      await openExtensionTab('viewer.html');
      return;
    }

    setBusy(true);
    setStatusMsg({ kind: 'info', text: t.extracting });
    try {
      const { document: doc, captureMethod } = await extractActiveChat();
      await sendRuntimeMessage({
        type: 'OPEN_STUDIO_WITH_DOC',
        document: doc,
        captureMethod,
      });
      setStatusMsg(null);
    } catch {
      await openExtensionTab('viewer.html');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenOfficialFileToPdf = async () => {
    await openExtensionTab('viewer.html?action=official-pdf');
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

  const iconProps = {
    class: 'ui-icon',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.5',
    'stroke-linecap': 'round' as const,
    'stroke-linejoin': 'round' as const,
    'aria-hidden': 'true' as const,
  };

  return (
    <div class="popup-shell">

      <header class="popup-header">
        <div class="brand">
          <ExtensionMark size={18} />
          <span>{t.appTitle}</span>
        </div>
        <div class="header-controls">
          <button
            type="button"
            class="btn btn-sm"
            title={t.themeStyle}
            onClick={() =>
              updatePrefs((p) => ({
                ...p,
                themePreset: p.themePreset === 'aistudio' ? 'antigravity' : 'aistudio',
              }))
            }
          >
            {prefs.themePreset === 'aistudio' ? 'AI Studio' : 'Antigravity'}
          </button>
          <button
            type="button"
            class="btn btn-sm btn-icon"
            title={t.colorMode}
            aria-label={t.colorMode}
            onClick={() =>
              updatePrefs((p) => ({
                ...p,
                colorMode: p.colorMode === 'dark' ? 'light' : 'dark',
              }))
            }
          >
            {prefs.colorMode === 'dark' ? (
              <svg {...iconProps} class="ui-icon ui-icon-sm">
                <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
              </svg>
            ) : (
              <svg {...iconProps} class="ui-icon ui-icon-sm">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41" />
              </svg>
            )}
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

      {!hasPermission && (
        <section class="popup-section">
          <div class="status-banner error">
            <div style={{ marginBottom: '8px' }}>{t.permissionMissing}</div>
            <button type="button" class="btn btn-primary btn-sm" onClick={handleGrantPermission}>
              {t.grantPermission}
            </button>
          </div>
        </section>
      )}

      <section class="popup-section">
        <div class="popup-status-row">
          <span class="popup-status-title">
            {tabStatus.isAiStudio ? t.statusAiStudio : t.statusNotAiStudio}
          </span>
          {tabStatus.isAiStudio && (
            <span
              class={`badge ${
                (prefs.captureMode ?? 'auto') !== 'dom' && tabStatus.hasNetworkCapture
                  ? 'badge-success'
                  : 'badge-warning'
              }`}
            >
              {(prefs.captureMode ?? 'auto') !== 'dom' && tabStatus.hasNetworkCapture
                ? t.captureHybrid
                : t.captureDom}
            </span>
          )}
        </div>
        {tabStatus.isAiStudio && tabStatus.title && (
          <div class="popup-status-sub">
            {tabStatus.title}
            {typeof tabStatus.estimatedTurns === 'number' && tabStatus.estimatedTurns > 0
              ? ` · ~${tabStatus.estimatedTurns} ${t.messagesCount}`
              : ''}
          </div>
        )}
        {tabStatus.isAiStudio && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <select
              class="select"
              style={{ width: '100%', minHeight: 'var(--control-height-sm)', fontSize: '12px' }}
              aria-label={t.captureModeLabel}
              value={prefs.captureMode ?? 'auto'}
              onChange={(e) =>
                updatePrefs((p) => ({
                  ...p,
                  captureMode: (e.target as HTMLSelectElement).value as CaptureMode,
                }))
              }
            >
              <option value="auto">{t.captureModeAuto}</option>
              <option value="dom">{t.captureModeDom}</option>
            </select>
            {(prefs.captureMode ?? 'auto') !== 'dom' && !tabStatus.hasNetworkCapture && (
              <button
                type="button"
                class="btn btn-sm"
                style={{ width: '100%' }}
                disabled={busy}
                onClick={handleReloadTab}
                title={t.reloadForFullData}
              >
                <svg {...iconProps} class="ui-icon ui-icon-sm">
                  <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                  <path d="M21 3v6h-6" />
                </svg>
                <span>{t.reloadForFullData}</span>
              </button>
            )}
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {tabStatus.isAiStudio ? (
            <>
              <button
                type="button"
                class="btn btn-primary"
                style={{ width: '100%' }}
                disabled={busy}
                onClick={handleOpenStudioWithScan}
              >
                <svg {...iconProps} class="ui-icon ui-icon-sm">
                  <path d="M15 3h6v6" />
                  <path d="M10 14 21 3" />
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                </svg>
                <span>{t.openStudio}</span>
              </button>
              <button
                type="button"
                class="btn"
                style={{ width: '100%' }}
                disabled={busy}
                onClick={handleOpenStudioDirect}
              >
                <svg {...iconProps} class="ui-icon ui-icon-sm">
                  <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
                </svg>
                <span>{t.openStudioDirect}</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              class="btn btn-primary"
              style={{ width: '100%' }}
              disabled={busy}
              onClick={handleOpenStudioDirect}
            >
              <svg {...iconProps} class="ui-icon ui-icon-sm">
                <path d="M15 3h6v6" />
                <path d="M10 14 21 3" />
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
              </svg>
              <span>{t.openFileStudio}</span>
            </button>
          )}

          <button
            type="button"
            class="btn"
            style={{ width: '100%' }}
            disabled={busy}
            onClick={handleOpenOfficialFileToPdf}
          >
            <svg {...iconProps} class="ui-icon ui-icon-sm">
              <path d="M12 3v12" />
              <path d="m7 10 5 5 5-5" />
              <path d="M5 20h14" />
            </svg>
            <span>{t.officialFileToPdf}</span>
          </button>
        </div>
      </section>

      <section class="popup-section">
        <div class="section-label">{t.contentOptions}</div>
        <div class="toggle-grid">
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
          <label class="toggle-item">
            <input
              type="checkbox"
              checked={prefs.exportOptions.includeWatermark !== false}
              onChange={(e) =>
                updatePrefs((p) => ({
                  ...p,
                  exportOptions: {
                    ...p.exportOptions,
                    includeWatermark: (e.target as HTMLInputElement).checked,
                  },
                }))
              }
            />
            <span>{t.includeWatermark}</span>
          </label>
        </div>

        <div class="select-grid">
          <select
            class="select"
            aria-label={t.markdownStyle}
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
            aria-label={t.pdfMode}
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
      </section>

      {tabStatus.isAiStudio && (
        <section class="popup-section">
          <div class="section-label">{t.quickExport}</div>
          <div class="format-grid">
            {formatButtons.map((f) => (
              <button
                key={f.id}
                type="button"
                class="btn format-btn"
                disabled={busy}
                onClick={() => handleQuickExport(f.id)}
              >
                <span class="fmt-ext">{f.ext}</span>
                <span class="fmt-desc">{f.desc}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {statusMsg && (
        <section class="popup-section">
          <div class={`status-banner ${statusMsg.kind === 'error' ? 'error' : statusMsg.kind === 'ok' ? 'ok' : ''}`}>
            {statusMsg.text}
          </div>
        </section>
      )}
    </div>
  );
}
