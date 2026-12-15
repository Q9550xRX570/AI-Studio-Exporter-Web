import { useMemo, useRef, useState } from 'preact/hooks';
import { ExportFormat } from '../../../core/schema';
import {
  formatRelativeTime,
  groupEntriesByProject,
  searchLibraryEntries,
} from '../../../core/library';
import { mapDocumentToAntigravityView } from '../../mappers/mode-mappers';
import { AgIcon, ExtensionMark } from '../../icons/antigravity-icons';
import { CodeBlock, MarkdownRenderer } from '../../components/MarkdownRenderer';
import { ShellSharedProps } from './types';

export function AntigravityShell(props: ShellSharedProps) {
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
    canGoBack,
    canGoForward,
    onGoBack,
    onGoForward,
    librarySearch,
    setLibrarySearch,
    chatSearch,
    setChatSearch,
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

  const isNarrow = typeof window !== 'undefined' && window.innerWidth <= 900;
  const [sidebarOpen, setSidebarOpen] = useState(!isNarrow);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [projectFilter, setProjectFilter] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const filteredLibrary = useMemo(() => {
    const byQuery = searchLibraryEntries(libraryEntries, librarySearch);
    if (!projectFilter) return byQuery;
    return byQuery.filter((e) => e.project === projectFilter);
  }, [libraryEntries, librarySearch, projectFilter]);

  const projectGroups = useMemo(
    () => groupEntriesByProject(filteredLibrary),
    [filteredLibrary]
  );

  const activeEntry = useMemo(
    () => libraryEntries.find((e) => e.id === activeEntryId),
    [libraryEntries, activeEntryId]
  );

  const vm = useMemo(() => {
    if (!doc) return null;
    return mapDocumentToAntigravityView(
      doc,
      visibleMessages,
      {
        includeThinking: prefs.exportOptions.includeThinking,
        includeSystemInstruction: prefs.exportOptions.includeSystemInstruction,
        includeRunSettings: prefs.exportOptions.includeRunSettings,
        includeMetadata: prefs.exportOptions.includeMetadata,
        includeAttachments: prefs.exportOptions.includeAttachments,
      },
      activeEntry?.project
    );
  }, [doc, visibleMessages, prefs.exportOptions, activeEntry]);

  const formatButtons: Array<{ id: ExportFormat; ext: string; desc: string }> = [
    { id: 'pdf', ext: '.PDF', desc: t.formatPdfDesc },
    { id: 'html', ext: '.HTML', desc: t.formatHtmlDesc },
    { id: 'md', ext: '.MD', desc: t.formatMdDesc },
    { id: 'txt', ext: '.TXT', desc: t.formatTxtDesc },
    { id: 'json', ext: '.JSON', desc: t.formatJsonDesc },
    { id: 'raw', ext: 'AI Studio', desc: t.formatRawDesc },
    { id: 'zip', ext: '.ZIP', desc: t.formatZipDesc },
  ];

  const handleOpenSearch = () => {
    setSidebarOpen(true);
    setSearchOpen(true);
    setTimeout(() => searchInputRef.current?.focus(), 20);
  };

  const handleCopyTurn = (id: string, text: string) => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(text).then(() => {
      setCopiedTurnId(id);
      setTimeout(() => setCopiedTurnId((cur) => (cur === id ? null : cur)), 1300);
    });
  };

  const closeMenus = () => {
    setModeMenuOpen(false);
    setMoreMenuOpen(false);
    setSettingsOpen(false);
  };

  return (
    <div
      class="ag-window"
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest('.ag-popover-anchor')) {
          closeMenus();
        }
      }}
    >
      {/* Top Strip (no OS window buttons) */}
      <header class="ag-topbar">
        <div class="ag-topbar-left">
          <div class="ag-popover-anchor">
            <button
              type="button"
              class="ag-mode-trigger"
              aria-haspopup="menu"
              aria-expanded={modeMenuOpen}
              onClick={() => {
                setModeMenuOpen((v) => !v);
                setMoreMenuOpen(false);
              }}
            >
              <ExtensionMark size={17} />
              <AgIcon name="chevron_down" size={13} />
            </button>
            {modeMenuOpen && (
              <div class="ag-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  class="ag-menu-item active"
                  onClick={() => {
                    updatePrefs((p) => ({ ...p, themePreset: 'antigravity' }));
                    setModeMenuOpen(false);
                  }}
                >
                  <span>Antigravity</span>
                  <AgIcon name="check" size={13} />
                </button>
                <button
                  type="button"
                  role="menuitem"
                  class="ag-menu-item"
                  onClick={() => {
                    updatePrefs((p) => ({ ...p, themePreset: 'aistudio' }));
                    setModeMenuOpen(false);
                  }}
                >
                  <span>Google AI Studio</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            class={`ag-icon-btn ${sidebarOpen ? 'active' : ''}`}
            title={t.sidebarToggle}
            aria-label={t.sidebarToggle}
            onClick={() => setSidebarOpen((v) => !v)}
          >
            <AgIcon name="panel_left" size={15} />
          </button>

          <button
            type="button"
            class="ag-icon-btn"
            disabled={!canGoBack}
            aria-label="Back"
            onClick={onGoBack}
          >
            <AgIcon name="arrow_left" size={15} />
          </button>

          <button
            type="button"
            class="ag-icon-btn"
            disabled={!canGoForward}
            aria-label="Forward"
            onClick={onGoForward}
          >
            <AgIcon name="arrow_right" size={15} />
          </button>

          <button
            type="button"
            class={`ag-icon-btn ${searchOpen ? 'active' : ''}`}
            title={t.searchPlaceholder}
            aria-label={t.searchPlaceholder}
            onClick={handleOpenSearch}
          >
            <AgIcon name="search" size={15} />
          </button>
        </div>

        <div class="ag-topbar-right">
          <div class="ag-popover-anchor">
            <button
              type="button"
              class={`ag-icon-btn ${moreMenuOpen ? 'active' : ''}`}
              aria-haspopup="menu"
              aria-expanded={moreMenuOpen}
              aria-label="More options"
              onClick={() => {
                setMoreMenuOpen((v) => !v);
                setModeMenuOpen(false);
              }}
            >
              <AgIcon name="more_horizontal" size={15} />
            </button>
            {moreMenuOpen && (
              <div class="ag-menu ag-menu-right" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  class="ag-menu-item"
                  onClick={() => {
                    onTriggerFilePicker();
                    setMoreMenuOpen(false);
                  }}
                >
                  <span>{t.chooseFile}</span>
                  <AgIcon name="folder_open" size={13} />
                </button>
                {doc && (
                  <button
                    type="button"
                    role="menuitem"
                    class="ag-menu-item"
                    onClick={() => {
                      setViewMode(viewMode === 'ui' ? 'text' : 'ui');
                      setMoreMenuOpen(false);
                    }}
                  >
                    <span>{viewMode === 'ui' ? t.viewModeText : t.viewModeUi}</span>
                    <AgIcon name="code" size={13} />
                  </button>
                )}
                <div class="ag-menu-divider" />
                <button
                  type="button"
                  role="menuitem"
                  class="ag-menu-item"
                  onClick={() => {
                    updatePrefs((p) => ({
                      ...p,
                      colorMode: p.colorMode === 'dark' ? 'light' : 'dark',
                    }));
                    setMoreMenuOpen(false);
                  }}
                >
                  <span>{prefs.colorMode === 'dark' ? 'Light theme' : 'Dark theme'}</span>
                  <AgIcon name={prefs.colorMode === 'dark' ? 'sun' : 'moon'} size={13} />
                </button>
                <button
                  type="button"
                  role="menuitem"
                  class="ag-menu-item"
                  onClick={() => {
                    updatePrefs((p) => ({ ...p, locale: p.locale === 'tr' ? 'en' : 'tr' }));
                    setMoreMenuOpen(false);
                  }}
                >
                  <span>Language: {prefs.locale.toUpperCase()}</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            class={`ag-icon-btn ${inspectorOpen ? 'active' : ''}`}
            title={t.exportSection}
            aria-label={t.exportSection}
            onClick={() => setInspectorOpen((v) => !v)}
          >
            <AgIcon name="panel_right" size={15} />
          </button>
        </div>
      </header>

      <div class="ag-body">
        {/* Left Sidebar (~255px) */}
        <aside class={`ag-sidebar ${sidebarOpen ? '' : 'collapsed'}`} aria-label="Sidebar">
          <div class="ag-sidebar-top">
            <button
              type="button"
              class="ag-nav-row primary-row"
              onClick={onTriggerFilePicker}
            >
              <AgIcon name="plus" size={14} />
              <span>New Conversation</span>
            </button>
            <button
              type="button"
              class="ag-nav-row"
              disabled
              aria-disabled="true"
              title="Read-only archive viewer"
            >
              <AgIcon name="clock" size={14} />
              <span>Automations</span>
            </button>
            <button
              type="button"
              class="ag-nav-row"
              disabled
              aria-disabled="true"
              title="Read-only archive viewer"
            >
              <AgIcon name="layout_grid" size={14} />
              <span>Plugins</span>
            </button>
          </div>

          {(searchOpen || librarySearch) && (
            <div class="ag-search-box">
              <AgIcon name="search" size={13} />
              <input
                ref={searchInputRef}
                type="search"
                class="ag-search-input"
                placeholder={t.searchPlaceholder}
                value={librarySearch}
                onInput={(e) => setLibrarySearch((e.target as HTMLInputElement).value)}
              />
              {librarySearch && (
                <button
                  type="button"
                  class="ag-section-action"
                  aria-label="Clear search"
                  onClick={() => setLibrarySearch('')}
                >
                  <AgIcon name="x" size={12} />
                </button>
              )}
            </div>
          )}

          <div class="ag-sidebar-scroll">
            {/* Projects Section */}
            <div>
              <div class="ag-section-head">
                <span>Projects</span>
                <button
                  type="button"
                  class="ag-section-action"
                  title={projectFilter ? `Filter: ${projectFilter} (clear)` : 'Filter by project'}
                  onClick={() => {
                    if (projectFilter) {
                      setProjectFilter(null);
                    } else if (projectGroups.length > 0) {
                      setProjectFilter(projectGroups[0].project);
                    }
                  }}
                >
                  <AgIcon name="filter" size={12} />
                </button>
              </div>

              {projectGroups.length === 0 ? (
                <div class="ag-sidebar-empty">—</div>
              ) : (
                projectGroups.map((group) => (
                  <div key={group.project} class="ag-project-group">
                    <button
                      type="button"
                      class="ag-project-row"
                      onClick={() =>
                        setProjectFilter((cur) => (cur === group.project ? null : group.project))
                      }
                    >
                      <AgIcon name="cloud" size={13} />
                      <span class="ag-conv-title">{group.project}</span>
                    </button>
                    {group.entries.slice(0, 4).map((entry) => (
                      <div
                        key={`proj-${entry.id}`}
                        class={`ag-conv-row indented ${entry.id === activeEntryId ? 'selected' : ''}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => onSelectLibraryEntry(entry)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectLibraryEntry(entry);
                          }
                        }}
                      >
                        <span class="ag-conv-title">{entry.title}</span>
                        <span class="ag-conv-time">{formatRelativeTime(entry.updatedAt)}</span>
                        <button
                          type="button"
                          class="ag-conv-delete"
                          aria-label="Remove from history"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteLibraryEntry(entry.id);
                          }}
                        >
                          <AgIcon name="trash" size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                ))
              )}
            </div>

            {/* Conversations Section */}
            <div>
              <div class="ag-section-head">
                <span>Conversations</span>
                <button
                  type="button"
                  class="ag-section-action"
                  title={t.chooseFile}
                  aria-label={t.chooseFile}
                  onClick={onTriggerFilePicker}
                >
                  <AgIcon name="plus" size={13} />
                </button>
              </div>

              {filteredLibrary.length === 0 ? (
                <div class="ag-sidebar-empty">{t.dropzoneSubtitle}</div>
              ) : (
                filteredLibrary.map((entry) => (
                  <div
                    key={entry.id}
                    class={`ag-conv-row ${entry.id === activeEntryId ? 'selected' : ''}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectLibraryEntry(entry)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectLibraryEntry(entry);
                      }
                    }}
                  >
                    <span class="ag-conv-title">{entry.title}</span>
                    <span class="ag-conv-time">{formatRelativeTime(entry.updatedAt)}</span>
                    <button
                      type="button"
                      class="ag-conv-delete"
                      aria-label="Remove from history"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteLibraryEntry(entry.id);
                      }}
                    >
                      <AgIcon name="trash" size={12} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Pinned Settings Row */}
          <div class="ag-sidebar-footer ag-popover-anchor">
            <button
              type="button"
              class="ag-nav-row"
              onClick={() => setSettingsOpen((v) => !v)}
            >
              <AgIcon name="settings" size={14} />
              <span>Settings</span>
            </button>
            {settingsOpen && (
              <div class="ag-menu ag-menu-up" role="menu">
                <button
                  type="button"
                  class="ag-menu-item"
                  onClick={() => {
                    updatePrefs((p) => ({ ...p, themePreset: 'aistudio' }));
                    setSettingsOpen(false);
                  }}
                >
                  <span>Switch to AI Studio mode</span>
                </button>
                <button
                  type="button"
                  class="ag-menu-item"
                  onClick={() => {
                    updatePrefs((p) => ({
                      ...p,
                      colorMode: p.colorMode === 'dark' ? 'light' : 'dark',
                    }));
                    setSettingsOpen(false);
                  }}
                >
                  <span>{prefs.colorMode === 'dark' ? 'Light theme' : 'Dark theme'}</span>
                  <AgIcon name={prefs.colorMode === 'dark' ? 'sun' : 'moon'} size={13} />
                </button>
                <button
                  type="button"
                  class="ag-menu-item"
                  onClick={() => {
                    updatePrefs((p) => ({ ...p, locale: p.locale === 'tr' ? 'en' : 'tr' }));
                    setSettingsOpen(false);
                  }}
                >
                  <span>Language ({prefs.locale.toUpperCase()})</span>
                </button>
                <button
                  type="button"
                  class="ag-menu-item"
                  onClick={() => {
                    setInspectorOpen(true);
                    setSettingsOpen(false);
                  }}
                >
                  <span>{t.exportSection}</span>
                  <AgIcon name="download" size={13} />
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* Inset Rounded Main Panel */}
        <main
          class={`ag-main-panel ${dragging ? 'dragging' : ''}`}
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
          {externalPdf ? (
            <div class="ag-stream-scroll">
              <div class="ag-stream-inner">
                <div class="ag-chat-bar" style={{ padding: '0 0 10px' }}>
                  <h1 class="ag-chat-title">{externalPdf.filename}</h1>
                  <button type="button" class="ag-subtle-btn" onClick={clearExternalPdf}>
                    {t.closePreview}
                  </button>
                </div>
                <div class="ag-sys-block">{t.externalPdfNotice}</div>
                <iframe
                  class="pdf-preview-frame"
                  title={externalPdf.filename}
                  src={externalPdf.blobUrl}
                />
              </div>
            </div>
          ) : !vm ? (
            /* Empty State */
            <div class="ag-empty-stage">
              <ExtensionMark size={56} className="ag-empty-mark" />
              <h1 class="ag-empty-greeting">
                {prefs.locale === 'tr'
                  ? 'Merhaba, hangi sohbeti inceleyelim?'
                  : 'Hey, what should we inspect today?'}
              </h1>
              <div class="ag-empty-actions">
                <button type="button" class="ag-subtle-btn" onClick={onTriggerFilePicker}>
                  <AgIcon name="folder_open" size={14} />
                  <span>{t.chooseFile}</span>
                </button>
                <button type="button" class="ag-subtle-btn" onClick={onLoadSample}>
                  <span>{t.loadSample}</span>
                </button>
              </div>
            </div>
          ) : (
            /* Active Conversation */
            <>
              <div class="ag-chat-bar">
                <h1 class="ag-chat-title">{vm.title}</h1>
                <div class="ag-chat-bar-actions">
                  <div class="ag-search-box" style={{ marginBottom: 0, width: '190px' }}>
                    <AgIcon name="search" size={12} />
                    <input
                      type="search"
                      class="ag-search-input"
                      placeholder={t.searchPlaceholder}
                      value={chatSearch}
                      onInput={(e) => setChatSearch((e.target as HTMLInputElement).value)}
                    />
                  </div>
                  <button
                    type="button"
                    class={`ag-subtle-btn ${viewMode === 'ui' ? 'active' : ''}`}
                    onClick={() => setViewMode('ui')}
                  >
                    {t.viewModeUi}
                  </button>
                  <button
                    type="button"
                    class={`ag-subtle-btn ${viewMode === 'text' ? 'active' : ''}`}
                    onClick={() => setViewMode('text')}
                  >
                    {t.viewModeText}
                  </button>
                  <button
                    type="button"
                    class="ag-subtle-btn"
                    onClick={() => setThoughtsExpanded((x) => !x)}
                  >
                    {thoughtsExpanded ? t.collapseThoughts : t.expandThoughts}
                  </button>
                  <button
                    type="button"
                    class={`ag-subtle-btn ${inspectorOpen ? 'active' : ''}`}
                    onClick={() => setInspectorOpen((v) => !v)}
                  >
                    <AgIcon name="download" size={13} />
                    <span>{t.exportSection}</span>
                  </button>
                </div>
              </div>

              <div class="ag-stream-scroll">
                <div class="ag-stream-inner">
                  {viewMode === 'ui' ? (
                    <>
                      {vm.systemInstruction && (
                        <div class="ag-sys-block">
                          <div class="ag-sys-label">{t.systemInstruction}</div>
                          <MarkdownRenderer
                            markdown={vm.systemInstruction}
                            copyLabel={t.copy}
                            copiedLabel={t.copied}
                          />
                        </div>
                      )}

                      {vm.turns.map((turn) => {
                        const isSelected = selectedIds.has(turn.id);
                        return (
                          <article
                            key={turn.id}
                            class={`ag-turn ${turn.role === 'user' ? 'ag-turn-user' : 'ag-turn-model'} ${isSelected ? '' : 'unselected'}`}
                          >
                            <div class="ag-turn-meta-bar">
                              <div class="ag-turn-left">
                                <span class="ag-turn-role">
                                  {turn.role === 'user'
                                    ? t.userRole
                                    : turn.role === 'system'
                                      ? 'System'
                                      : t.modelRole}
                                </span>
                                {turn.timestamp && (
                                  <span class="ag-turn-timestamp">{turn.timestamp}</span>
                                )}
                                {turn.tokenCount !== undefined && (
                                  <span class="ag-turn-timestamp">{turn.tokenCount} tok</span>
                                )}
                              </div>
                              <div class="ag-turn-actions">
                                <label
                                  class="ag-section-action"
                                  title={t.selectedCount}
                                  style={{ width: 'auto', padding: '0 4px', gap: '4px' }}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={() => toggleSelectMessage(turn.id)}
                                    style={{ margin: 0, accentColor: 'var(--ag-accent-spark)' }}
                                    aria-label={`Select message ${turn.index + 1}`}
                                  />
                                </label>
                                <button
                                  type="button"
                                  class="ag-section-action"
                                  title={t.copy}
                                  onClick={() => handleCopyTurn(turn.id, turn.plainCopyText)}
                                >
                                  <AgIcon name={copiedTurnId === turn.id ? 'check' : 'copy'} size={13} />
                                </button>
                              </div>
                            </div>

                            {turn.thoughts.map((thoughtText, idx) => (
                              <details
                                key={`${turn.id}-th-${idx}`}
                                class="ag-thought"
                                open={thoughtsExpanded}
                              >
                                <summary class="ag-thought-summary">
                                  <AgIcon name="chevron_right" size={13} className="ag-thought-chev" />
                                  <span>{t.thinkingProcess}</span>
                                </summary>
                                <div class="ag-thought-body">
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
                                  <AgIcon name="paperclip" size={13} />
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
                      <div class="ag-raw-tabs">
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
                            class={`ag-subtle-btn ${rawTab === id ? 'active' : ''}`}
                            onClick={() => setRawTab(id)}
                          >
                            {label}
                          </button>
                        ))}
                        <button
                          type="button"
                          class="ag-subtle-btn"
                          style={{ marginLeft: 'auto' }}
                          onClick={onCopyRaw}
                        >
                          <AgIcon name={copiedRaw ? 'check' : 'copy'} size={13} />
                          <span>{copiedRaw ? t.copied : t.copy}</span>
                        </button>
                      </div>
                      <pre class="ag-raw-pre">{rawTextOutput}</pre>
                    </>
                  )}
                </div>
              </div>
            </>
          )}

          {/* Read-Only Centered Bottom Composer (~770px @ 1920) */}
          {!externalPdf && (
            <div class="ag-composer-wrap">
              <div class="ag-composer-top-pills">
                <button type="button" class="ag-context-pill" disabled aria-disabled="true">
                  <AgIcon name="globe" size={12} />
                  <span>Remote</span>
                  <AgIcon name="chevron_down" size={11} />
                </button>
                <button type="button" class="ag-context-pill" disabled aria-disabled="true">
                  <AgIcon name="cloud" size={12} />
                  <span>{vm?.projectLabel || 'Archive'}</span>
                  <AgIcon name="chevron_down" size={11} />
                </button>
                <button type="button" class="ag-context-pill" disabled aria-disabled="true">
                  <AgIcon name="git_branch" size={12} />
                  <span>Repo default</span>
                  <AgIcon name="chevron_down" size={11} />
                </button>
              </div>

              <div class="ag-composer-box">
                <textarea
                  class="ag-composer-input"
                  rows={1}
                  disabled
                  readOnly
                  aria-label="Read-only conversation viewer input"
                  placeholder="Ask anything, @ to mention, / for actions"
                />
                <div class="ag-composer-footer">
                  <div class="ag-composer-left">
                    <button
                      type="button"
                      class="ag-icon-btn"
                      disabled
                      aria-disabled="true"
                      aria-label="Add attachment (disabled)"
                    >
                      <AgIcon name="plus" size={15} />
                    </button>
                    {vm?.modelLabel && (
                      <button
                        type="button"
                        class="ag-composer-chip"
                        disabled
                        aria-disabled="true"
                      >
                        <AgIcon name="sparkles" size={13} className="ag-spark-icon" />
                        <span>{vm.modelLabel}</span>
                        <AgIcon name="chevron_down" size={12} />
                      </button>
                    )}
                  </div>
                  <div class="ag-composer-right">
                    <button
                      type="button"
                      class="ag-composer-chip"
                      disabled
                      aria-disabled="true"
                    >
                      <AgIcon name="zap" size={12} />
                      <span>Turbo</span>
                    </button>
                    <button
                      type="button"
                      class="ag-icon-btn"
                      disabled
                      aria-disabled="true"
                      aria-label="Microphone (disabled)"
                    >
                      <AgIcon name="mic" size={15} />
                    </button>
                    <button
                      type="button"
                      class="ag-send-btn"
                      disabled
                      aria-disabled="true"
                      aria-label="Send (disabled)"
                    >
                      <AgIcon name="arrow_up" size={14} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>

        {/* Right Export & Content Filters Inspector */}
        {inspectorOpen && (
          <aside class="ag-inspector" aria-label={t.exportSection}>
            <div class="ag-inspector-sec">
              <div class="ag-section-head" style={{ padding: 0 }}>
                <span class="ag-inspector-title">{t.contentOptions}</span>
                <button
                  type="button"
                  class="ag-section-action"
                  aria-label="Close panel"
                  onClick={() => setInspectorOpen(false)}
                >
                  <AgIcon name="x" size={13} />
                </button>
              </div>
              <label class="ag-check-row">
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
              <label class="ag-check-row">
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
              <label class="ag-check-row">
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
              <label class="ag-check-row">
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
              <label class="ag-check-row">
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

            {doc && (
              <div class="ag-inspector-sec">
                <div class="ag-inspector-title">
                  {selectedIds.size} / {doc.messages.length} {t.selectedCount}
                </div>
                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                  <button type="button" class="ag-subtle-btn" onClick={onSelectAll}>
                    {t.selectAll}
                  </button>
                  <button type="button" class="ag-subtle-btn" onClick={onSelectNone}>
                    {t.selectNone}
                  </button>
                  <button type="button" class="ag-subtle-btn" onClick={onSelectMatches}>
                    {t.selectMatches}
                  </button>
                </div>
              </div>
            )}

            <div class="ag-inspector-sec">
              <div class="ag-inspector-title">{t.exportSection}</div>
              <div class="ag-export-grid">
                <select
                  class="ag-select"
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
                  class="ag-select"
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
              <div class="ag-export-grid">
                {formatButtons.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    class="ag-export-btn"
                    disabled={!doc || busy}
                    onClick={() => onExport(f.id)}
                  >
                    <span class="ag-export-ext">{f.ext}</span>
                    <span class="ag-export-desc">{f.desc}</span>
                  </button>
                ))}
              </div>
            </div>

            {toast && (
              <div
                class="ag-sys-block"
                style={{
                  borderColor:
                    toast.kind === 'error'
                      ? 'var(--ag-danger)'
                      : toast.kind === 'ok'
                        ? 'var(--ag-success)'
                        : undefined,
                }}
              >
                {toast.text}
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
