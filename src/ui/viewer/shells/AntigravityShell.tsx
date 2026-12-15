import { useMemo, useRef, useState } from 'preact/hooks';
import { formatRelativeTime } from '../../../core/library';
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
    projects,
    activeEntryId,
    onSelectLibraryEntry,
    onOpenGlobalSearch,
    onOpenExportModal,
    onOpenSettingsModal,
    onOpenCreateProject,
    onOpenRenameProject,
    onRequestDeleteProject,
    onOpenRenameConversation,
    onOpenMoveToProject,
    onRequestDeleteConversation,
    canGoBack,
    canGoForward,
    onGoBack,
    onGoForward,
    findQuery,
    setFindQuery,
    findMatches,
    activeMatchIndex,
    onNextMatch,
    onPrevMatch,
    onCopyTurnLink,
    viewMode,
    setViewMode,
    rawTab,
    setRawTab,
    rawTextOutput,
    copiedRaw,
    onCopyRaw,
    selectedIds,
    toggleSelectMessage,
    visibleMessages,
    onTriggerFilePicker,
    onTriggerOfficialFileToPdf,
    onDropFile,
  } = props;

  const isNarrow = typeof window !== 'undefined' && window.innerWidth <= 900;
  const [sidebarOpen, setSidebarOpen] = useState(!isNarrow);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [sortBy, setSortBy] = useState<'recent' | 'name'>('recent');
  const [dragging, setDragging] = useState(false);
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);
  const findInputRef = useRef<HTMLInputElement>(null);

  const activeEntry = useMemo(
    () => libraryEntries.find((e) => e.id === activeEntryId) ?? null,
    [libraryEntries, activeEntryId]
  );

  const sortedProjects = useMemo(() => {
    const copy = [...projects];
    if (sortBy === 'name') {
      copy.sort((a, b) => a.name.localeCompare(b.name));
    } else {
      copy.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
    return copy;
  }, [projects, sortBy]);

  const sortedEntries = useMemo(() => {
    const copy = [...libraryEntries];
    if (sortBy === 'name') {
      copy.sort((a, b) => a.title.localeCompare(b.title));
    } else {
      copy.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
    return copy;
  }, [libraryEntries, sortBy]);

  const ungroupedConversations = useMemo(() => {
    const projectIds = new Set(projects.map((p) => p.id));
    return sortedEntries.filter((e) => !e.projectId || !projectIds.has(e.projectId));
  }, [sortedEntries, projects]);

  const vm = useMemo(() => {
    if (!doc) return null;
    return mapDocumentToAntigravityView(doc, visibleMessages, {
      includeThinking: prefs.exportOptions.includeThinking,
      includeSystemInstruction: prefs.exportOptions.includeSystemInstruction,
      includeRunSettings: prefs.exportOptions.includeRunSettings,
      includeMetadata: prefs.exportOptions.includeMetadata,
      includeAttachments: prefs.exportOptions.includeAttachments,
    });
  }, [doc, visibleMessages, prefs.exportOptions]);

  const activeMatchTurnId = findMatches[activeMatchIndex]?.turnId;

  const handleCopyTurn = (id: string, markdown: string) => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(markdown).then(() => {
      setCopiedTurnId(id);
      setTimeout(() => setCopiedTurnId((cur) => (cur === id ? null : cur)), 1300);
    });
  };

  return (
    <div
      class="ag-window"
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest('.ag-popover-anchor')) {
          setModeMenuOpen(false);
          setMoreMenuOpen(false);
        }
      }}
    >
      {/* Top Strip (no OS window buttons, no right panel icon) */}
      <header class="ag-topbar">
        <div class="ag-topbar-left">
          <div class="ag-popover-anchor">
            <button
              type="button"
              class="ag-mode-trigger"
              aria-haspopup="menu"
              aria-expanded={modeMenuOpen}
              title={t.modeLabel}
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
                  <span>AI Studio</span>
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
            class="ag-icon-btn"
            title={t.searchAllConversations}
            aria-label={t.searchAllConversations}
            onClick={onOpenGlobalSearch}
          >
            <AgIcon name="search" size={15} />
          </button>

          {vm && <span class="ag-topbar-title">{vm.title}</span>}
        </div>

        <div class="ag-topbar-right">
          <div class="ag-popover-anchor">
            <button
              type="button"
              class={`ag-icon-btn ${moreMenuOpen ? 'active' : ''}`}
              aria-haspopup="menu"
              aria-expanded={moreMenuOpen}
              aria-label="Conversation menu"
              onClick={() => {
                setMoreMenuOpen((v) => !v);
                setModeMenuOpen(false);
              }}
            >
              <AgIcon name="more_horizontal" size={15} />
            </button>
            {moreMenuOpen && (
              <div class="ag-menu ag-menu-right" role="menu">
                {activeEntry && doc ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      class="ag-menu-item"
                      onClick={() => {
                        onOpenRenameConversation(activeEntry);
                        setMoreMenuOpen(false);
                      }}
                    >
                      <span>{t.rename}</span>
                      <AgIcon name="pencil" size={13} />
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      class="ag-menu-item"
                      onClick={() => {
                        onOpenMoveToProject(activeEntry);
                        setMoreMenuOpen(false);
                      }}
                    >
                      <span>{t.moveToProject}</span>
                      <AgIcon name="folder" size={13} />
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      class="ag-menu-item"
                      onClick={() => {
                        onOpenExportModal();
                        setMoreMenuOpen(false);
                      }}
                    >
                      <span>{t.exportSection}</span>
                      <AgIcon name="download" size={13} />
                    </button>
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
                    <div class="ag-menu-divider" />
                    <button
                      type="button"
                      role="menuitem"
                      class="ag-menu-item danger"
                      onClick={() => {
                        onRequestDeleteConversation(activeEntry);
                        setMoreMenuOpen(false);
                      }}
                    >
                      <span>{t.deleteLabel}</span>
                      <AgIcon name="trash" size={13} />
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      class="ag-menu-item"
                      onClick={() => {
                        onTriggerFilePicker();
                        setMoreMenuOpen(false);
                      }}
                    >
                      <span>{t.importFile}</span>
                      <AgIcon name="upload" size={13} />
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      class="ag-menu-item"
                      onClick={() => {
                        onTriggerOfficialFileToPdf();
                        setMoreMenuOpen(false);
                      }}
                    >
                      <span>{t.officialFileToPdf}</span>
                      <AgIcon name="download" size={13} />
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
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
              <span>{t.importFile}</span>
            </button>
          </div>

          <div class="ag-sidebar-scroll">
            {/* Projects (User Folders) */}
            <div>
              <div class="ag-section-head">
                <span>{t.projects}</span>
                <div class="ag-section-actions">
                  <button
                    type="button"
                    class="ag-section-action"
                    title={t.newProject}
                    aria-label={t.newProject}
                    onClick={onOpenCreateProject}
                  >
                    <AgIcon name="folder_plus" size={12} />
                  </button>
                  <button
                    type="button"
                    class={`ag-section-action ${sortBy === 'name' ? 'active' : ''}`}
                    title={sortBy === 'recent' ? t.sortRecent : t.sortByName}
                    aria-label={sortBy === 'recent' ? t.sortRecent : t.sortByName}
                    onClick={() => setSortBy((s) => (s === 'recent' ? 'name' : 'recent'))}
                  >
                    <AgIcon name="filter" size={12} />
                  </button>
                </div>
              </div>

              {sortedProjects.map((project) => {
                const items = sortedEntries.filter((e) => e.projectId === project.id);
                return (
                  <div key={project.id} class="ag-project-group">
                    <div class="ag-project-row">
                      <AgIcon name="folder" size={13} />
                      <span class="ag-conv-title">{project.name}</span>
                      <div class="ag-row-hover-tools">
                        <button
                          type="button"
                          class="ag-section-action"
                          title={t.rename}
                          aria-label={t.rename}
                          onClick={() => onOpenRenameProject(project)}
                        >
                          <AgIcon name="pencil" size={11} />
                        </button>
                        <button
                          type="button"
                          class="ag-section-action"
                          title={t.deleteLabel}
                          aria-label={t.deleteLabel}
                          onClick={() => onRequestDeleteProject(project)}
                        >
                          <AgIcon name="trash" size={11} />
                        </button>
                      </div>
                    </div>
                    {items.map((entry) => {
                      const relTime = entry.sourceDate ? formatRelativeTime(entry.sourceDate) : '';
                      return (
                        <div
                          key={entry.id}
                          class={`ag-conv-row indented ${entry.id === activeEntryId ? 'selected' : ''}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            onSelectLibraryEntry(entry);
                            if (isNarrow) setSidebarOpen(false);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onSelectLibraryEntry(entry);
                            }
                          }}
                        >
                          <span class="ag-conv-title">{entry.title}</span>
                          {relTime && <span class="ag-conv-time">{relTime}</span>}
                          <div class="ag-row-hover-tools">
                            <button
                              type="button"
                              class="ag-section-action"
                              title={t.deleteLabel}
                              aria-label={t.deleteLabel}
                              onClick={(e) => {
                                e.stopPropagation();
                                onRequestDeleteConversation(entry);
                              }}
                            >
                              <AgIcon name="trash" size={11} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            {/* Conversations (not in any project) */}
            <div>
              <div class="ag-section-head">
                <span>{t.conversations}</span>
                <button
                  type="button"
                  class="ag-section-action"
                  title={t.importFile}
                  aria-label={t.importFile}
                  onClick={onTriggerFilePicker}
                >
                  <AgIcon name="plus" size={13} />
                </button>
              </div>

              {ungroupedConversations.length === 0 ? (
                <div class="ag-sidebar-empty">{t.dropzoneSubtitle}</div>
              ) : (
                ungroupedConversations.map((entry) => {
                  const relTime = entry.sourceDate ? formatRelativeTime(entry.sourceDate) : '';
                  return (
                    <div
                      key={entry.id}
                      class={`ag-conv-row ${entry.id === activeEntryId ? 'selected' : ''}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        onSelectLibraryEntry(entry);
                        if (isNarrow) setSidebarOpen(false);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectLibraryEntry(entry);
                        }
                      }}
                    >
                      <span class="ag-conv-title">{entry.title}</span>
                      {relTime && <span class="ag-conv-time">{relTime}</span>}
                      <div class="ag-row-hover-tools">
                        <button
                          type="button"
                          class="ag-section-action"
                          title={t.deleteLabel}
                          aria-label={t.deleteLabel}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRequestDeleteConversation(entry);
                          }}
                        >
                          <AgIcon name="trash" size={11} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Pinned Settings Row */}
          <div class="ag-sidebar-footer">
            <button type="button" class="ag-nav-row" onClick={onOpenSettingsModal}>
              <AgIcon name="settings" size={14} />
              <span>{t.settings}</span>
            </button>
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
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>{externalPdf.filename}</span>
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
            <div class="ag-empty-stage">
              <ExtensionMark size={56} className="ag-empty-mark" />
              <h1 class="ag-empty-greeting">{t.emptyPrompt}</h1>
            </div>
          ) : (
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
                          highlightQuery={findQuery}
                        />
                      </div>
                    )}

                    {vm.turns.map((turn) => {
                      const isSelected = selectedIds.has(turn.id);
                      const isActiveMatch = activeMatchTurnId === turn.id;
                      return (
                        <article
                          key={turn.id}
                          data-turn-index={turn.index}
                          data-turn-id={turn.id}
                          class={`ag-turn ${turn.role === 'user' ? 'ag-turn-user' : 'ag-turn-model'} ${isSelected ? '' : 'unselected'} ${isActiveMatch ? 'turn-active-match' : ''}`}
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
                                <span class="ag-turn-timestamp">
                                  {turn.tokenCount.toLocaleString()} tokens
                                </span>
                              )}
                            </div>
                            <div class="ag-turn-actions">
                              <label
                                class="ag-section-action"
                                title={t.selectedCount}
                                style={{ width: 'auto', padding: '0 4px' }}
                              >
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => toggleSelectMessage(turn.id)}
                                  style={{ margin: 0, accentColor: 'var(--ag-accent-spark)' }}
                                  aria-label={`Select turn ${turn.index + 1}`}
                                />
                              </label>
                              <button
                                type="button"
                                class="ag-section-action"
                                title={t.copyLinkToTurn}
                                aria-label={t.copyLinkToTurn}
                                onClick={() => onCopyTurnLink(turn.index)}
                              >
                                <AgIcon name="link" size={12} />
                              </button>
                              <button
                                type="button"
                                class="ag-section-action"
                                title={t.copy}
                                aria-label={t.copy}
                                onClick={() => handleCopyTurn(turn.id, turn.markdownCopyText)}
                              >
                                <AgIcon name={copiedTurnId === turn.id ? 'check' : 'copy'} size={13} />
                              </button>
                            </div>
                          </div>

                          {turn.thoughts.map((thoughtText, idx) => (
                            <details key={`${turn.id}-th-${idx}`} class="ag-thought">
                              <summary class="ag-thought-summary">
                                <AgIcon name="chevron_right" size={13} className="ag-thought-chev" />
                                <span>{t.thinkingProcess}</span>
                              </summary>
                              <div class="ag-thought-body">
                                <MarkdownRenderer
                                  markdown={thoughtText}
                                  copyLabel={t.copy}
                                  copiedLabel={t.copied}
                                  highlightQuery={findQuery}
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
                              highlightQuery={findQuery}
                            />
                          ))}

                          {turn.codeBlocks.map((cb, idx) => (
                            <CodeBlock
                              key={`${turn.id}-cb-${idx}`}
                              code={cb.code}
                              language={cb.language}
                              copyLabel={t.copy}
                              copiedLabel={t.copied}
                              highlightQuery={findQuery}
                            />
                          ))}

                          {turn.codeResults.map((cr, idx) => (
                            <CodeBlock
                              key={`${turn.id}-cr-${idx}`}
                              code={cr.output}
                              language={cr.outcome || 'output'}
                              copyLabel={t.copy}
                              copiedLabel={t.copied}
                              highlightQuery={findQuery}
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
                        <AgIcon name={copiedRaw ? 'check' : 'copy'} size={12} />
                        <span>{copiedRaw ? t.copied : t.copy}</span>
                      </button>
                    </div>
                    <pre class="ag-raw-pre">{rawTextOutput}</pre>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Bottom Message Box (~770px) — Repurposed as Find-in-Conversation */}
          {!externalPdf && vm && viewMode === 'ui' && (
            <div class="ag-composer-wrap">
              <div class="ag-composer-box">
                <input
                  ref={findInputRef}
                  type="text"
                  class="ag-composer-input"
                  placeholder={t.searchThisConversation}
                  aria-label={t.searchThisConversation}
                  value={findQuery}
                  onInput={(e) => setFindQuery((e.target as HTMLInputElement).value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (e.shiftKey) onPrevMatch();
                      else onNextMatch();
                    }
                  }}
                />
                <div class="ag-composer-bottom">
                  <div class="ag-composer-left">
                    {vm.modelLabel && <span class="ag-model-plain-label">{vm.modelLabel}</span>}
                  </div>
                  <div class="ag-composer-right">
                    {findQuery.trim() && (
                      <span class="ag-match-counter">
                        {findMatches.length > 0
                          ? `${activeMatchIndex + 1} / ${findMatches.length}`
                          : '0 / 0'}
                      </span>
                    )}
                    <button
                      type="button"
                      class="ag-send-btn"
                      disabled={findMatches.length === 0}
                      title={t.nextMatch}
                      aria-label={t.nextMatch}
                      onClick={onNextMatch}
                    >
                      <AgIcon name="arrow_down" size={14} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
