import { useEffect, useState } from 'preact/hooks';
import {
  ConversationDocument,
  ExportFormat,
  UserPreferences,
} from '../../core/schema';
import { downloadConversationExport } from '../../core/exporters';
import {
  hasHostPermission,
  openExtensionTab,
  queryActiveTab,
  requestHostPermission,
  sendRuntimeMessage,
  sendTabMessage,
} from '../../platform/browser-api';
import { getMessages } from '../i18n';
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
          estimatedTurns?: number;
        }>(tab.id, { type: 'GET_STATUS' });
        if (!alive) return;
        setTabStatus({
          isAiStudio: true,
          tabId: tab.id,
          title: res?.title || tab.title,
          hasNetworkCapture: res?.hasNetworkCapture,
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
    }>(tabStatus.tabId, { type: 'EXTRACT_CONVERSATION' });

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

  const handleOpenStudio = async () => {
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
      // Fallback: still open Studio so user can open local/extensionless files
      await openExtensionTab('viewer.html');
    } finally {
      setBusy(false);
    }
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
    <div class="popup-shell">
      <header class="popup-header">
        <div class="brand">
          <span class="brand-mark">✦</span>
          <div>
            <div>{t.appTitle}</div>
            <span class="badge badge-accent" style={{ fontSize: '10px', marginTop: '2px' }}>
              {t.freeBadge}
            </span>
          </div>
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

      {!hasPermission && (
        <div class="status-banner error">
          <div style={{ marginBottom: '8px' }}>{t.permissionMissing}</div>
          <button type="button" class="btn btn-primary btn-sm" onClick={handleGrantPermission}>
            {t.grantPermission}
          </button>
        </div>
      )}

      <div class="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
          <strong style={{ fontSize: '13px' }}>
            {tabStatus.isAiStudio ? t.statusAiStudio : t.statusNotAiStudio}
          </strong>
          {tabStatus.isAiStudio && (
            <span class={`badge ${tabStatus.hasNetworkCapture ? 'badge-success' : 'badge-warning'}`}>
              {tabStatus.hasNetworkCapture ? t.captureHybrid : t.captureDom}
            </span>
          )}
        </div>
        {tabStatus.isAiStudio && tabStatus.title && (
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
            {tabStatus.title}
            {typeof tabStatus.estimatedTurns === 'number' && tabStatus.estimatedTurns > 0
              ? ` · ~${tabStatus.estimatedTurns} ${t.messagesCount}`
              : ''}
          </div>
        )}
      </div>

      <button
        type="button"
        class="btn btn-primary"
        style={{ width: '100%', minHeight: '42px' }}
        disabled={busy}
        onClick={handleOpenStudio}
      >
        {tabStatus.isAiStudio ? `✦ ${t.openStudio}` : `📂 ${t.openFileStudio}`}
      </button>

      <div class="card">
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
          <label class="toggle-item" style={{ gridColumn: 'span 2' }}>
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

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginTop: '8px' }}>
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
      </div>

      {tabStatus.isAiStudio && (
        <div class="card">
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
        </div>
      )}

      {statusMsg && (
        <div class={`status-banner ${statusMsg.kind === 'error' ? 'error' : statusMsg.kind === 'ok' ? 'ok' : ''}`}>
          {statusMsg.text}
        </div>
      )}

      <div class="footer-license">
        Gecko · Gecko Fenix · Chromium · Safari · GPL-3.0
      </div>
    </div>
  );
}
