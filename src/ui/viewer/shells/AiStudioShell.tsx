import { useMemo, useState } from 'preact/hooks';
import { ExportFormat } from '../../../core/schema';
import { searchLibraryEntries } from '../../../core/library';
import { mapDocumentToAiStudioView } from '../../mappers/mode-mappers';
import { MaterialIcon } from '../../icons/material-symbols';
import { ExtensionMark } from '../../icons/antigravity-icons';
import { CodeBlock, MarkdownRenderer } from '../../components/MarkdownRenderer';
import { ShellSharedProps } from './types';

export function AiStudioShell(props: ShellSharedProps) {
  const {
    t,
    prefs,
    updatePrefs,
    doc,
    externalPdf,
    clearExternalPdf,
    libraryEntries,
    activeEntryId,
    onSelectLibraryEntry,
    onDeleteLibraryEntry,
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
    onCopyRaw,
    selectedIds,
    toggleSelectMessage,
    onSelectAll,
    onSelectNone,
    onSelectMatches,
    thoughtsExpanded,
    setThoughtsExpanded,
    visibleMessages,
    onTriggerFilePicker,
    onDropFile,
    onLoadSample,
    onExport,
    busy,
    toast,
  } = props;

  const isNarrow = typeof window !== 'undefined' && window.innerWidth <= 960;
  const [navCollapsed, setNavCollapsed] = useState(isNarrow);
  const [rightOpen, setRightOpen] = useState(!isNarrow);
  const [rightTab, setRightTab] = useState<'settings' | 'export'>('settings');
  const [dragging, setDragging] = useState(false);
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);

  const filteredLibrary = useMemo(
    () => searchLibraryEntries(libraryEntries, librarySearch),
    [libraryEntries, librarySearch]
  );

  const vm = useMemo(() => {
    if (!doc) return null;
    return mapDocumentToAiStudioView(doc, visibleMessages, {
      includeThinking: prefs.exportOptions.includeThinking,
      includeSystemInstruction: prefs.exportOptions.includeSystemInstruction,
      includeRunSettings: prefs.exportOptions.includeRunSettings,
      includeMetadata: prefs.exportOptions.includeMetadata,
      includeAttachments: prefs.exportOptions.includeAttachments,
    });
  }, [doc, visibleMessages, prefs.exportOptions]);

  const formatButtons: Array<{ id: ExportFormat; ext: string; desc: string }> = [
    { id: 'pdf', ext: '.PDF', desc: t.formatPdfDesc },
    { id: 'html', ext: '.HTML', desc: t.formatHtmlDesc },
    { id: 'md', ext: '.MD', desc: t.formatMdDesc },
    { id: 'txt', ext: '.TXT', desc: t.formatTxtDesc },
    { id: 'json', ext: '.JSON', desc: t.formatJsonDesc },
    { id: 'raw', ext: 'AI Studio', desc: t.formatRawDesc },
    { id: 'zip', ext: '.ZIP', desc: t.formatZipDesc },
  ];

  const handleCopyTurn = (id: string, text: string) => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(text).then(() => {
      setCopiedTurnId(id);
      setTimeout(() => setCopiedTurnId((cur) => (cur === id ? null : cur)), 1300);
    });
  };

  return (
    <div class="ais-window">
      {/* Collapsible Left Navigation Rail / Sidebar */}
      <nav class={`ais-nav ${navCollapsed ? 'collapsed' : ''}`} aria-label="Navigation">
        <div class="ais-nav-header">
          <button
            type="button"
            class="ais-icon-btn"
            aria-label={t.sidebarToggle}
            onClick={() => setNavCollapsed((v) => !v)}
          >
            <MaterialIcon name="menu" size={20} />
          </button>
          {!navCollapsed && (
            <>
              <ExtensionMark size={18} />
              <span class="ais-brand-label">AI Studio</span>
            </>
          )}
        </div>

        <div class="ais-nav-actions">
          <button
            type="button"
            class="ais-nav-pill-btn"
            title={t.chooseFile}
            onClick={onTriggerFilePicker}
          >
            <MaterialIcon name="upload_file" size={18} />
            {!navCollapsed && <span>{t.chooseFile}</span>}
          </button>

          {!navCollapsed && (
            <div class="ais-nav-search">
              <MaterialIcon name="search" size={16} />
              <input
                type="search"
                placeholder={t.searchPlaceholder}
                value={librarySearch}
                onInput={(e) => setLibrarySearch((e.target as HTMLInputElement).value)}
              />
            </div>
          )}
        </div>

        <div class="ais-nav-list">
          {!navCollapsed && <div class="ais-nav-section-title">My Library</div>}
          {filteredLibrary.map((entry) => (
            <div
              key={entry.id}
              class={`ais-history-item ${entry.id === activeEntryId ? 'active' : ''}`}
              role="button"
              tabIndex={0}
              title={entry.title}
              onClick={() => {
                onSelectLibraryEntry(entry);
                if (isNarrow) setNavCollapsed(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectLibraryEntry(entry);
                }
              }}
            >
              <MaterialIcon name="chat_bubble_outline" size={16} />
              {!navCollapsed && (
                <>
                  <span class="ais-history-title">{entry.title}</span>
                  <button
                    type="button"
                    class="ais-history-del"
                    aria-label="Remove conversation"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteLibraryEntry(entry.id);
                    }}
                  >
                    <MaterialIcon name="delete" size={15} />
                  </button>
                </>
              )}
            </div>
          ))}
        </div>

        <div class="ais-nav-footer">
          <button
            type="button"
            class="ais-nav-foot-btn"
            title="Switch to Antigravity mode"
            onClick={() => updatePrefs((p) => ({ ...p, themePreset: 'antigravity' }))}
          >
            <MaterialIcon name="swap_horiz" size={18} />
            {!navCollapsed && <span>Antigravity</span>}
          </button>
          <button
            type="button"
            class="ais-nav-foot-btn"
            title={t.colorMode}
            onClick={() =>
              updatePrefs((p) => ({
                ...p,
                colorMode: p.colorMode === 'dark' ? 'light' : 'dark',
              }))
            }
          >
            <MaterialIcon
              name={prefs.colorMode === 'dark' ? 'light_mode' : 'dark_mode'}
              size={18}
            />
            {!navCollapsed && (
              <span>{prefs.colorMode === 'dark' ? 'Light theme' : 'Dark theme'}</span>
            )}
          </button>
          <button
            type="button"
            class="ais-nav-foot-btn"
            onClick={() => updatePrefs((p) => ({ ...p, locale: p.locale === 'tr' ? 'en' : 'tr' }))}
          >
            <MaterialIcon name="description" size={18} />
            {!navCollapsed && <span>Language: {prefs.locale.toUpperCase()}</span>}
          </button>
        </div>
      </nav>

      {/* Center Column */}
      <div
        class="ais-center"
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer?.files?.[0];
          if (file) onDropFile(file);
        }}
      >
        <header class="ais-topbar">
          <div class="ais-topbar-left">
            {isNarrow && navCollapsed && (
              <button
                type="button"
                class="ais-icon-btn"
                aria-label={t.sidebarToggle}
                onClick={() => setNavCollapsed(false)}
              >
                <MaterialIcon name="menu" size={20} />
              </button>
            )}
            <h1 class="ais-doc-title">
              {externalPdf ? externalPdf.filename : vm ? vm.title : t.appTitle}
            </h1>
            {vm?.totalTokenCount !== undefined && (
              <span class="ais-token-pill">{vm.totalTokenCount} tokens</span>
            )}
          </div>

          <div class="ais-topbar-right">
            {vm && (
              <button
                type="button"
                class={`ais-icon-btn ${viewMode === 'text' ? 'active' : ''}`}
                title={viewMode === 'ui' ? t.viewModeText : t.viewModeUi}
                aria-label={viewMode === 'ui' ? t.viewModeText : t.viewModeUi}
                onClick={() => setViewMode(viewMode === 'ui' ? 'text' : 'ui')}
              >
                <MaterialIcon name="code" size={20} />
              </button>
            )}
            <button
              type="button"
              class={`ais-icon-btn ${rightOpen && rightTab === 'export' ? 'active' : ''}`}
              title={t.exportSection}
              aria-label={t.exportSection}
              onClick={() => {
                setRightOpen(true);
                setRightTab('export');
              }}
            >
              <MaterialIcon name="download" size={20} />
            </button>
            <button
              type="button"
              class={`ais-icon-btn ${rightOpen ? 'active' : ''}`}
              title="Run settings"
              aria-label="Run settings"
              onClick={() => setRightOpen((v) => !v)}
            >
              <MaterialIcon name="dock_to_right" size={20} />
            </button>
          </div>
        </header>

        <main class="ais-stream-scroll">
          <div class="ais-stream-inner">
            {externalPdf ? (
              <>
                <div class="ais-filter-strip" style={{ justifyContent: 'space-between' }}>
                  <span>{t.externalPdfNotice}</span>
                  <button type="button" class="ais-chip-btn" onClick={clearExternalPdf}>
                    <MaterialIcon name="close" size={14} />
                    <span>{t.closePreview}</span>
                  </button>
                </div>
                <iframe
                  class="pdf-preview-frame"
                  title={externalPdf.filename}
                  src={externalPdf.blobUrl}
                />
              </>
            ) : !vm ? (
              <div
                class="ais-empty-card"
                style={{ borderColor: dragging ? 'var(--ais-primary)' : undefined }}
              >
                <ExtensionMark size={36} />
                <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 500 }}>{t.dropzoneTitle}</h2>
                <p style={{ margin: '0 0 8px', color: 'var(--ais-on-surface-muted)' }}>
                  {t.dropzoneSubtitle}
                </p>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
                  <button type="button" class="ais-primary-btn" onClick={onTriggerFilePicker}>
                    <MaterialIcon name="folder_open" size={18} />
                    <span>{t.chooseFile}</span>
                  </button>
                  <button type="button" class="ais-chip-btn" style={{ height: '36px' }} onClick={onLoadSample}>
                    {t.loadSample}
                  </button>
                </div>
              </div>
            ) : viewMode === 'ui' ? (
              <>
                {vm.systemInstruction && (
                  <div class="ais-system-box">
                    <div class="ais-system-label">System Instructions</div>
                    <MarkdownRenderer
                      markdown={vm.systemInstruction}
                      copyLabel={t.copy}
                      copiedLabel={t.copied}
                    />
                  </div>
                )}

                <div class="ais-filter-strip">
                  <input
                    type="search"
                    class="ais-search-field"
                    placeholder={t.searchPlaceholder}
                    value={chatSearch}
                    onInput={(e) => setChatSearch((e.target as HTMLInputElement).value)}
                  />
                  <button
                    type="button"
                    class={`ais-chip-btn ${roleFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setRoleFilter('all')}
                  >
                    {t.filterAll}
                  </button>
                  <button
                    type="button"
                    class={`ais-chip-btn ${roleFilter === 'user' ? 'active' : ''}`}
                    onClick={() => setRoleFilter('user')}
                  >
                    {t.filterUser}
                  </button>
                  <button
                    type="button"
                    class={`ais-chip-btn ${roleFilter === 'model' ? 'active' : ''}`}
                    onClick={() => setRoleFilter('model')}
                  >
                    {t.filterModel}
                  </button>
                  <button
                    type="button"
                    class="ais-chip-btn"
                    onClick={() => setThoughtsExpanded((x) => !x)}
                  >
                    {thoughtsExpanded ? t.collapseThoughts : t.expandThoughts}
                  </button>
                </div>

                {vm.turns.map((turn) => {
                  const isSelected = selectedIds.has(turn.id);
                  return (
                    <article
                      key={turn.id}
                      class={`ais-turn ${turn.role === 'user' ? 'ais-turn-user' : 'ais-turn-model'} ${isSelected ? '' : 'unselected'}`}
                    >
                      <div class="ais-turn-head">
                        <div class="ais-turn-role-wrap">
                          <span class="ais-turn-role">
                            {turn.role === 'user'
                              ? t.userRole
                              : turn.role === 'system'
                                ? 'System'
                                : t.modelRole}
                          </span>
                          {turn.timestamp && <span class="ais-turn-meta">{turn.timestamp}</span>}
                          {turn.tokenCount !== undefined && (
                            <span class="ais-turn-meta">{turn.tokenCount} tokens</span>
                          )}
                        </div>

                        <div class="ais-hover-bar">
                          <label class="ais-mini-btn" style={{ cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectMessage(turn.id)}
                              style={{ margin: 0 }}
                              aria-label={`Select message ${turn.index + 1}`}
                            />
                            <span>#{turn.index + 1}</span>
                          </label>
                          <button
                            type="button"
                            class="ais-mini-btn"
                            onClick={() => handleCopyTurn(turn.id, turn.plainCopyText)}
                          >
                            <MaterialIcon
                              name={copiedTurnId === turn.id ? 'check' : 'content_copy'}
                              size={14}
                            />
                            <span>{copiedTurnId === turn.id ? t.copied : t.copy}</span>
                          </button>
                        </div>
                      </div>

                      {turn.thoughts.map((thoughtText, idx) => (
                        <details
                          key={`${turn.id}-th-${idx}`}
                          class="ais-thoughts"
                          open={thoughtsExpanded}
                        >
                          <summary class="ais-thoughts-summary">
                            <span class="ais-thoughts-left">
                              <MaterialIcon name="psychology" size={18} />
                              <span>Thoughts</span>
                            </span>
                            <MaterialIcon
                              name="expand_more"
                              size={18}
                              className="ais-thoughts-arrow"
                            />
                          </summary>
                          <div class="ais-thoughts-body">
                            <MarkdownRenderer
                              markdown={thoughtText}
                              copyLabel={t.copy}
                              copiedLabel={t.copied}
                            />
                          </div>
                        </details>
                      ))}

                      {turn.textBlocks.map((txt, idx) => (
                        <MarkdownRenderer
                          key={`${turn.id}-txt-${idx}`}
                          markdown={txt}
                          copyLabel={t.copy}
                          copiedLabel={t.copied}
                        />
                      ))}

                      {turn.codeBlocks.map((cb, idx) => (
                        <CodeBlock
                          key={`${turn.id}-cb-${idx}`}
                          code={cb.code}
                          language={cb.language}
                          copyLabel={t.copy}
                          copiedLabel={t.copied}
                        />
                      ))}

                      {turn.codeResults.map((cr, idx) => (
                        <CodeBlock
                          key={`${turn.id}-cr-${idx}`}
                          code={cr.output}
                          language={cr.outcome || 'output'}
                          copyLabel={t.copy}
                          copiedLabel={t.copied}
                        />
                      ))}

                      {turn.attachments.map((att, idx) =>
                        att.dataBase64 && att.mimeType.startsWith('image/') ? (
                          <img
                            key={`${turn.id}-att-${idx}`}
                            class="att-image"
                            alt={att.name || 'attachment'}
                            src={`data:${att.mimeType};base64,${att.dataBase64}`}
                          />
                        ) : (
                          <div key={`${turn.id}-att-${idx}`} class="att-chip">
                            <MaterialIcon name="attach_file" size={15} />
                            <span>
                              {att.name || att.mimeType}
                              {att.driveFileId ? ` (Drive: ${att.driveFileId})` : ''}
                            </span>
                          </div>
                        )
                      )}
                    </article>
                  );
                })}
              </>
            ) : (
              <>
                <div class="ais-filter-strip">
                  {(
                    [
                      ['official', t.rawTabOfficial],
                      ['clean', t.rawTabClean],
                      ['markdown', t.rawTabMarkdown],
                      ['txt', t.rawTabText],
                      ['original', t.rawTabOriginal],
                    ] as Array<[typeof rawTab, string]>
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      class={`ais-chip-btn ${rawTab === id ? 'active' : ''}`}
                      onClick={() => setRawTab(id)}
                    >
                      {label}
                    </button>
                  ))}
                  <button
                    type="button"
                    class="ais-chip-btn active"
                    style={{ marginLeft: 'auto' }}
                    onClick={onCopyRaw}
                  >
                    <MaterialIcon name={copiedRaw ? 'check' : 'content_copy'} size={15} />
                    <span>{copiedRaw ? t.copied : t.copy}</span>
                  </button>
                </div>
                <pre class="ais-raw-pre">{rawTextOutput}</pre>
              </>
            )}
          </div>
        </main>

        {/* Bottom Read-Only Prompt Input + Disabled Run Button */}
        {!externalPdf && (
          <div class="ais-composer-wrap">
            <div class="ais-composer-inner">
              <input
                type="text"
                class="ais-composer-input"
                disabled
                readOnly
                aria-label="Read-only prompt input"
                placeholder="Type something or tab to choose an example prompt"
              />
              <button type="button" class="ais-run-btn" disabled aria-disabled="true">
                <MaterialIcon name="play_arrow" size={18} />
                <span>Run</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Right "Run settings" & Export Panel */}
      <aside class={`ais-right-panel ${rightOpen ? '' : 'collapsed'}`} aria-label="Run settings">
        <div class="ais-panel-tabs">
          <button
            type="button"
            class={`ais-tab-btn ${rightTab === 'settings' ? 'active' : ''}`}
            onClick={() => setRightTab('settings')}
          >
            Run settings
          </button>
          <button
            type="button"
            class={`ais-tab-btn ${rightTab === 'export' ? 'active' : ''}`}
            onClick={() => setRightTab('export')}
          >
            {prefs.locale === 'tr' ? 'Dışa Aktar' : 'Export'}
          </button>
          <button
            type="button"
            class="ais-icon-btn"
            style={{ marginLeft: 'auto', alignSelf: 'center' }}
            aria-label="Close panel"
            onClick={() => setRightOpen(false)}
          >
            <MaterialIcon name="close" size={18} />
          </button>
        </div>

        <div class="ais-panel-scroll">
          {rightTab === 'settings' ? (
            vm?.hasAnyRunSettings && vm.runSettings ? (
              <>
                {vm.modelLabel && (
                  <div class="ais-model-card">
                    <div class="ais-setting-label">Model</div>
                    <div class="ais-model-name">{vm.modelLabel}</div>
                  </div>
                )}

                {vm.runSettings.temperature !== undefined && (
                  <div class="ais-param-row">
                    <div class="ais-param-head">
                      <span>Temperature</span>
                      <span class="ais-param-val">{vm.runSettings.temperature}</span>
                    </div>
                    <input
                      type="range"
                      class="ais-slider"
                      min="0"
                      max="2"
                      step="0.05"
                      value={vm.runSettings.temperature}
                      disabled
                      readOnly
                    />
                  </div>
                )}

                {vm.runSettings.topP !== undefined && (
                  <div class="ais-param-row">
                    <div class="ais-param-head">
                      <span>Top P</span>
                      <span class="ais-param-val">{vm.runSettings.topP}</span>
                    </div>
                    <input
                      type="range"
                      class="ais-slider"
                      min="0"
                      max="1"
                      step="0.05"
                      value={vm.runSettings.topP}
                      disabled
                      readOnly
                    />
                  </div>
                )}

                {vm.runSettings.topK !== undefined && (
                  <div class="ais-param-head">
                    <span>Top K</span>
                    <span class="ais-param-val">{vm.runSettings.topK}</span>
                  </div>
                )}

                {vm.runSettings.maxOutputTokens !== undefined && (
                  <div class="ais-param-head">
                    <span>Output length</span>
                    <span class="ais-param-val">{vm.runSettings.maxOutputTokens}</span>
                  </div>
                )}

                {vm.runSettings.thinkingBudget !== undefined && (
                  <div class="ais-param-head">
                    <span>Thinking budget</span>
                    <span class="ais-param-val">{vm.runSettings.thinkingBudget}</span>
                  </div>
                )}

                {vm.runSettings.thinkingLevel && (
                  <div class="ais-param-head">
                    <span>Thinking level</span>
                    <span class="ais-param-val">{vm.runSettings.thinkingLevel}</span>
                  </div>
                )}

                {vm.runSettings.enableSearchAsATool !== undefined && (
                  <div class="ais-switch-row">
                    <span>Grounding with Google Search</span>
                    <span class={`ais-switch-state ${vm.runSettings.enableSearchAsATool ? 'on' : ''}`}>
                      {vm.runSettings.enableSearchAsATool ? 'ON' : 'OFF'}
                    </span>
                  </div>
                )}

                {vm.runSettings.enableCodeExecution !== undefined && (
                  <div class="ais-switch-row">
                    <span>Code execution</span>
                    <span class={`ais-switch-state ${vm.runSettings.enableCodeExecution ? 'on' : ''}`}>
                      {vm.runSettings.enableCodeExecution ? 'ON' : 'OFF'}
                    </span>
                  </div>
                )}
              </>
            ) : (
              <div style={{ fontSize: '12.5px', color: 'var(--ais-on-surface-muted)' }}>
                {prefs.locale === 'tr'
                  ? 'Bu dosyada kayıtlı model parametresi (runSettings) bulunmuyor.'
                  : 'No run settings recorded in this conversation.'}
              </div>
            )
          ) : (
            <>
              <div>
                <div class="ais-setting-label">{t.contentOptions}</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {(
                    [
                      ['includeThinking', t.includeThinking],
                      ['includeSystemInstruction', t.includeSystem],
                      ['includeRunSettings', t.includeParams],
                      ['includeMetadata', t.includeMetadata],
                      ['includeAttachments', t.includeAttachments],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        fontSize: '12.5px',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={prefs.exportOptions[key]}
                        onChange={(e) =>
                          updatePrefs((p) => ({
                            ...p,
                            exportOptions: {
                              ...p.exportOptions,
                              [key]: (e.target as HTMLInputElement).checked,
                            },
                          }))
                        }
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {doc && (
                <div>
                  <div class="ais-setting-label">
                    {selectedIds.size} / {doc.messages.length} {t.selectedCount}
                  </div>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    <button type="button" class="ais-chip-btn" onClick={onSelectAll}>
                      {t.selectAll}
                    </button>
                    <button type="button" class="ais-chip-btn" onClick={onSelectNone}>
                      {t.selectNone}
                    </button>
                    <button type="button" class="ais-chip-btn" onClick={onSelectMatches}>
                      {t.selectMatches}
                    </button>
                  </div>
                </div>
              )}

              <div>
                <div class="ais-setting-label">{t.exportSection}</div>
                <div class="ais-export-grid" style={{ marginBottom: '8px' }}>
                  <select
                    class="select"
                    value={prefs.exportOptions.markdownStyle}
                    onChange={(e) =>
                      updatePrefs((p) => ({
                        ...p,
                        exportOptions: {
                          ...p.exportOptions,
                          markdownStyle: (e.target as HTMLSelectElement).value as
                            | 'standard'
                            | 'obsidian',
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
                <div class="ais-export-grid">
                  {formatButtons.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      class="ais-export-btn"
                      disabled={!doc || busy}
                      onClick={() => onExport(f.id)}
                    >
                      <span class="ais-export-ext">{f.ext}</span>
                      <span class="ais-export-desc">{f.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {toast && (
                <div
                  class="ais-system-box"
                  style={{
                    borderColor:
                      toast.kind === 'error'
                        ? 'var(--ais-danger)'
                        : toast.kind === 'ok'
                          ? 'var(--ais-success)'
                          : undefined,
                  }}
                >
                  {toast.text}
                </div>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
