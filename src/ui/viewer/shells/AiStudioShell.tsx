import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { formatShortDateTime } from '../../../core/library';
import { mapDocumentToAiStudioView } from '../../mappers/mode-mappers';
import { MaterialIcon } from '../../icons/material-symbols';
import { ExtensionMark } from '../../icons/antigravity-icons';
import { CodeBlock, MarkdownRenderer } from '../../components/MarkdownRenderer';
import { ShellSharedProps } from './types';

export function AiStudioShell(props: ShellSharedProps) {
  const {
    t,
    prefs,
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
    onRenameActiveConversationInline,
    onOpenMoveToProject,
    onRequestDeleteConversation,
    findQuery,
    setFindQuery,
    findMatches,
    activeMatchIndex,
    onNextMatch,
    onPrevMatch,
    activeTurnIndex,
    onJumpToTurn,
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
    onDropFile,
  } = props;

  const isNarrow = typeof window !== 'undefined' && window.innerWidth <= 960;
  const [navCollapsed, setNavCollapsed] = useState(isNarrow);
  const [navSection, setNavSection] = useState<'history' | 'projects'>('history');
  const [rightOpen, setRightOpen] = useState(!isNarrow);
  const [topMenuOpen, setTopMenuOpen] = useState(false);
  const [openTurnMenuId, setOpenTurnMenuId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [sysExpanded, setSysExpanded] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);

  const renameInputRef = useRef<HTMLInputElement>(null);

  const activeEntry = useMemo(
    () => libraryEntries.find((e) => e.id === activeEntryId) ?? null,
    [libraryEntries, activeEntryId]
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

  useEffect(() => {
    setEditingTitle(false);
    setSysExpanded(false);
  }, [activeEntryId]);

  const activeMatchTurnId = findMatches[activeMatchIndex]?.turnId;

  const handleCopyTurn = (id: string, markdown: string) => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(markdown).then(() => {
      setCopiedTurnId(id);
      setTimeout(() => setCopiedTurnId((cur) => (cur === id ? null : cur)), 1300);
    });
  };

  const commitInlineRename = async () => {
    setEditingTitle(false);
    const trimmed = titleDraft.trim();
    if (trimmed && vm && trimmed !== vm.title) {
      await onRenameActiveConversationInline(trimmed);
    }
  };

  const hasToolsSettings = Boolean(
    vm?.runSettings &&
      (vm.runSettings.enableSearchAsATool !== undefined ||
        vm.runSettings.enableCodeExecution !== undefined)
  );

  const hasAdvancedSettings = Boolean(
    vm?.runSettings &&
      (vm.runSettings.topP !== undefined ||
        vm.runSettings.topK !== undefined ||
        vm.runSettings.maxOutputTokens !== undefined ||
        vm.runSettings.responseMimeType)
  );

  const showRightPanel = Boolean(vm && vm.hasAnyRunSettings && rightOpen && !externalPdf);

  // Sample rail ticks if conversation has hundreds of turns while keeping every turn reachable
  const railTurns = useMemo(() => {
    if (!vm) return [];
    const total = vm.turns.length;
    if (total <= 80) return vm.turns;
    const step = total / 80;
    const sampled = [];
    for (let i = 0; i < 80; i++) {
      sampled.push(vm.turns[Math.min(total - 1, Math.floor(i * step))]);
    }
    return sampled;
  }, [vm]);

  return (
    <div
      class="ais-window"
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest('.ais-popover-anchor')) {
          setTopMenuOpen(false);
          setOpenTurnMenuId(null);
        }
      }}
    >
      {/* Left Sidebar (~210px) */}
      <nav class={`ais-nav ${navCollapsed ? 'collapsed' : ''}`} aria-label="Sidebar">
        <div class="ais-nav-header">
          {!navCollapsed && (
            <div class="ais-brand-slot">
              <ExtensionMark size={18} />
              <span class="ais-brand-wordmark">AI Studio Exporter</span>
            </div>
          )}
          <button
            type="button"
            class="ais-icon-btn"
            title={t.sidebarToggle}
            aria-label={t.sidebarToggle}
            onClick={() => setNavCollapsed((v) => !v)}
          >
            <MaterialIcon
              name={navCollapsed ? 'left_panel_open' : 'left_panel_close'}
              size={19}
            />
          </button>
        </div>

        {/* Navigation group matching reference uppercase label pattern */}
        <div class="ais-nav-groups">
          {!navCollapsed && <div class="ais-nav-group-label">{t.library}</div>}
          <button
            type="button"
            class={`ais-nav-row ${navSection === 'history' ? 'selected' : ''}`}
            title={t.history}
            onClick={() => {
              setNavSection('history');
              if (navCollapsed) setNavCollapsed(false);
            }}
          >
            <MaterialIcon name="history" size={18} />
            {!navCollapsed && <span>{t.history}</span>}
          </button>
          <button
            type="button"
            class={`ais-nav-row ${navSection === 'projects' ? 'selected' : ''}`}
            title={t.projects}
            onClick={() => {
              setNavSection('projects');
              if (navCollapsed) setNavCollapsed(false);
            }}
          >
            <MaterialIcon name="folder" size={18} />
            {!navCollapsed && <span>{t.projects}</span>}
          </button>
          <button
            type="button"
            class="ais-nav-row"
            title={t.importFile}
            onClick={onTriggerFilePicker}
          >
            <MaterialIcon name="upload_file" size={18} />
            {!navCollapsed && <span>{t.importFile}</span>}
          </button>
        </div>

        {/* History or Projects list */}
        {!navCollapsed && (
          <div class="ais-nav-list">
            {navSection === 'history' ? (
              <>
                {libraryEntries.length === 0 ? (
                  <div
                    style={{
                      padding: '8px 10px',
                      fontSize: '12px',
                      color: 'var(--ais-on-surface-muted)',
                    }}
                  >
                    {t.dropzoneSubtitle}
                  </div>
                ) : (
                  libraryEntries.map((entry) => (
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
                      <span class="ais-history-title">{entry.title}</span>
                      <div class="ais-row-tools">
                        <button
                          type="button"
                          class="ais-mini-icon-btn"
                          title={t.deleteLabel}
                          aria-label={t.deleteLabel}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRequestDeleteConversation(entry);
                          }}
                        >
                          <MaterialIcon name="delete" size={15} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </>
            ) : (
              <>
                <div class="ais-list-head">
                  <span>{t.projects}</span>
                  <button
                    type="button"
                    class="ais-mini-icon-btn"
                    title={t.newProject}
                    aria-label={t.newProject}
                    onClick={onOpenCreateProject}
                  >
                    <MaterialIcon name="create_new_folder" size={15} />
                  </button>
                </div>

                {projects.length === 0 ? (
                  <button
                    type="button"
                    class="ais-nav-row"
                    onClick={onOpenCreateProject}
                    style={{ fontSize: '12px' }}
                  >
                    <MaterialIcon name="create_new_folder" size={16} />
                    <span>{t.newProject}</span>
                  </button>
                ) : (
                  projects.map((project) => {
                    const items = libraryEntries.filter((e) => e.projectId === project.id);
                    return (
                      <div key={project.id}>
                        <div class="ais-folder-row">
                          <MaterialIcon name="folder" size={16} />
                          <span class="ais-history-title">{project.name}</span>
                          <div class="ais-row-tools">
                            <button
                              type="button"
                              class="ais-mini-icon-btn"
                              title={t.rename}
                              aria-label={t.rename}
                              onClick={() => onOpenRenameProject(project)}
                            >
                              <MaterialIcon name="edit" size={14} />
                            </button>
                            <button
                              type="button"
                              class="ais-mini-icon-btn"
                              title={t.deleteLabel}
                              aria-label={t.deleteLabel}
                              onClick={() => onRequestDeleteProject(project)}
                            >
                              <MaterialIcon name="delete" size={14} />
                            </button>
                          </div>
                        </div>
                        {items.map((entry) => (
                          <div
                            key={entry.id}
                            class={`ais-history-item indented ${entry.id === activeEntryId ? 'active' : ''}`}
                            role="button"
                            tabIndex={0}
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
                            <span class="ais-history-title">{entry.title}</span>
                          </div>
                        ))}
                      </div>
                    );
                  })
                )}
              </>
            )}
          </div>
        )}

        {/* Bottom Icon Row: ONLY Settings and Search */}
        <div class="ais-nav-bottom-icons">
          <button
            type="button"
            class="ais-icon-btn"
            title={t.settings}
            aria-label={t.settings}
            onClick={onOpenSettingsModal}
          >
            <MaterialIcon name="settings" size={19} />
          </button>
          <button
            type="button"
            class="ais-icon-btn"
            title={t.searchAllConversations}
            aria-label={t.searchAllConversations}
            onClick={onOpenGlobalSearch}
          >
            <MaterialIcon name="search" size={19} />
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
        {/* Top Bar */}
        <header class="ais-topbar">
          <div class="ais-topbar-left">
            {isNarrow && navCollapsed && (
              <button
                type="button"
                class="ais-icon-btn"
                aria-label={t.sidebarToggle}
                onClick={() => setNavCollapsed(false)}
              >
                <MaterialIcon name="menu" size={19} />
              </button>
            )}

            {externalPdf ? (
              <h1 class="ais-doc-title">{externalPdf.filename}</h1>
            ) : vm ? (
              <>
                {editingTitle ? (
                  <input
                    ref={renameInputRef}
                    type="text"
                    class="ais-inline-rename"
                    value={titleDraft}
                    onInput={(e) => setTitleDraft((e.target as HTMLInputElement).value)}
                    onBlur={commitInlineRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitInlineRename();
                      } else if (e.key === 'Escape') {
                        setEditingTitle(false);
                      }
                    }}
                  />
                ) : (
                  <>
                    <h1 class="ais-doc-title">{vm.title}</h1>
                    <button
                      type="button"
                      class="ais-icon-btn"
                      title={t.rename}
                      aria-label={t.rename}
                      onClick={() => {
                        setTitleDraft(vm.title);
                        setEditingTitle(true);
                        setTimeout(() => renameInputRef.current?.focus(), 10);
                      }}
                    >
                      <MaterialIcon name="edit" size={16} />
                    </button>
                  </>
                )}

                {vm.totalTokenCount !== undefined && (
                  <span class="ais-token-count">
                    {vm.totalTokenCount.toLocaleString()} tokens
                  </span>
                )}
              </>
            ) : (
              <h1 class="ais-doc-title">AI Studio Exporter</h1>
            )}
          </div>

          <div class="ais-topbar-right">
            {vm && (
              <>
                <button
                  type="button"
                  class="ais-icon-btn"
                  title={t.exportSection}
                  aria-label={t.exportSection}
                  onClick={onOpenExportModal}
                >
                  <MaterialIcon name="share" size={18} />
                </button>

                {vm.hasAnyRunSettings && !rightOpen && (
                  <button
                    type="button"
                    class="ais-icon-btn"
                    title="Run settings"
                    aria-label="Run settings"
                    onClick={() => setRightOpen(true)}
                  >
                    <MaterialIcon name="tune" size={18} />
                  </button>
                )}

                {activeEntry && (
                  <div class="ais-popover-anchor">
                    <button
                      type="button"
                      class={`ais-icon-btn ${topMenuOpen ? 'active' : ''}`}
                      aria-haspopup="menu"
                      aria-expanded={topMenuOpen}
                      aria-label="More options"
                      onClick={() => setTopMenuOpen((v) => !v)}
                    >
                      <MaterialIcon name="more_vert" size={18} />
                    </button>
                    {topMenuOpen && (
                      <div class="ais-menu" role="menu">
                        <button
                          type="button"
                          role="menuitem"
                          class="ais-menu-item"
                          onClick={() => {
                            onOpenMoveToProject(activeEntry);
                            setTopMenuOpen(false);
                          }}
                        >
                          <span>{t.moveToProject}</span>
                          <MaterialIcon name="drive_file_move" size={16} />
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          class="ais-menu-item"
                          onClick={() => {
                            setViewMode(viewMode === 'ui' ? 'text' : 'ui');
                            setTopMenuOpen(false);
                          }}
                        >
                          <span>{viewMode === 'ui' ? t.viewModeText : t.viewModeUi}</span>
                          <MaterialIcon name="code" size={16} />
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          class="ais-menu-item danger"
                          onClick={() => {
                            onRequestDeleteConversation(activeEntry);
                            setTopMenuOpen(false);
                          }}
                        >
                          <span>{t.deleteLabel}</span>
                          <MaterialIcon name="delete" size={16} />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </header>

        {/* Conversation Stream (~975px) + Right-Edge Turn Rail */}
        <div class="ais-stream-shell">
          <main class="ais-stream-scroll">
            <div class="ais-stream-inner">
              {externalPdf ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '13px', color: 'var(--ais-on-surface-muted)' }}>
                      {t.externalPdfNotice}
                    </span>
                    <button type="button" class="ais-chip-btn" onClick={clearExternalPdf}>
                      <MaterialIcon name="close" size={15} />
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
                  class="ais-empty-stage"
                  style={{ borderColor: dragging ? 'var(--ais-primary)' : undefined }}
                >
                  <ExtensionMark size={40} />
                  <p style={{ margin: 0, fontSize: '15px', color: 'var(--ais-on-surface)' }}>
                    {t.emptyPrompt}
                  </p>
                  <button type="button" class="ais-primary-btn" onClick={onTriggerFilePicker}>
                    <MaterialIcon name="folder_open" size={17} />
                    <span>{t.chooseFile}</span>
                  </button>
                </div>
              ) : viewMode === 'ui' ? (
                <>
                  {vm.turns.map((turn) => {
                    const isSelected = selectedIds.has(turn.id);
                    const isActiveMatch = activeMatchTurnId === turn.id;
                    const formattedTime = turn.timestamp
                      ? formatShortDateTime(turn.timestamp, prefs.locale)
                      : '';
                    const isUser = turn.role === 'user';

                    return (
                      <article
                        key={turn.id}
                        data-turn-index={turn.index}
                        data-turn-id={turn.id}
                        class={`ais-turn ${isUser ? 'ais-turn-user' : 'ais-turn-model'} ${isSelected ? '' : 'unselected'} ${isActiveMatch ? 'turn-active-match' : ''}`}
                      >
                        {isUser ? (
                          <div class="ais-user-pill">
                            {turn.textBlocks.map((txt, idx) => (
                              <MarkdownRenderer
                                key={`${turn.id}-txt-${idx}`}
                                markdown={txt}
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
                                  <MaterialIcon name="attach_file" size={15} />
                                  <span>{att.name || att.mimeType}</span>
                                </div>
                              )
                            )}
                          </div>
                        ) : (
                          <>
                            {turn.thoughts.map((thoughtText, idx) => (
                              <details key={`${turn.id}-th-${idx}`} class="ais-thoughts">
                                <summary class="ais-thoughts-summary">
                                  <span class="ais-thoughts-left">
                                    <MaterialIcon name="psychology" size={17} />
                                    <span>Thoughts</span>
                                  </span>
                                  <MaterialIcon
                                    name="keyboard_arrow_down"
                                    size={18}
                                    className="ais-thoughts-arrow"
                                  />
                                </summary>
                                <div class="ais-thoughts-body">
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
                                  <MaterialIcon name="attach_file" size={15} />
                                  <span>{att.name || att.mimeType}</span>
                                </div>
                              )
                            )}
                          </>
                        )}

                        {/* Action row under turn: Copy (Markdown) + Three-dot menu + optional Timestamp */}
                        <div class="ais-turn-footer">
                          <button
                            type="button"
                            class="ais-footer-icon-btn"
                            title={copiedTurnId === turn.id ? t.copied : t.copy}
                            aria-label={t.copy}
                            onClick={() => handleCopyTurn(turn.id, turn.markdownCopyText)}
                          >
                            <MaterialIcon
                              name={copiedTurnId === turn.id ? 'check' : 'content_copy'}
                              size={15}
                            />
                          </button>

                          <div class="ais-popover-anchor">
                            <button
                              type="button"
                              class="ais-footer-icon-btn"
                              aria-haspopup="menu"
                              aria-expanded={openTurnMenuId === turn.id}
                              aria-label="Turn actions"
                              onClick={() =>
                                setOpenTurnMenuId((cur) => (cur === turn.id ? null : turn.id))
                              }
                            >
                              <MaterialIcon name="more_vert" size={15} />
                            </button>
                            {openTurnMenuId === turn.id && (
                              <div
                                class={`ais-menu ${isUser ? '' : 'ais-menu-left'}`}
                                role="menu"
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  class="ais-menu-item"
                                  onClick={() => {
                                    onCopyTurnLink(turn.index);
                                    setOpenTurnMenuId(null);
                                  }}
                                >
                                  <span>{t.copyLinkToTurn}</span>
                                  <MaterialIcon name="link" size={15} />
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  class="ais-menu-item"
                                  onClick={() => {
                                    toggleSelectMessage(turn.id);
                                    setOpenTurnMenuId(null);
                                  }}
                                >
                                  <span>
                                    {isSelected ? '✓ ' : ''}#{turn.index + 1} ({t.exportSection})
                                  </span>
                                </button>
                              </div>
                            )}
                          </div>

                          {formattedTime && (
                            <span class="ais-turn-timestamp">{formattedTime}</span>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </>
              ) : (
                <>
                  <div class="ais-raw-strip">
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

          {/* Right-Edge Turn Rail */}
          {vm && viewMode === 'ui' && !externalPdf && railTurns.length > 1 && (
            <aside class="ais-turn-rail" aria-label="Turn navigation rail">
              <div class="ais-turn-rail-track">
                {railTurns.map((turn) => {
                  const isActive = turn.index === activeTurnIndex;
                  const roleLabel = turn.role === 'user' ? t.userRole : t.modelRole;
                  return (
                    <button
                      key={`rail-${turn.id}`}
                      type="button"
                      class={`ais-rail-tick-btn ${turn.role === 'user' ? 'user-tick' : ''} ${isActive ? 'active' : ''}`}
                      aria-label={`Jump to turn ${turn.index + 1}`}
                      onClick={() => onJumpToTurn(turn.index)}
                    >
                      <span class="ais-rail-tick" />
                      <span class="ais-rail-tooltip">
                        #{turn.index + 1} · {roleLabel}
                        {turn.previewText ? `: ${turn.previewText}` : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            </aside>
          )}
        </div>

        {/* Bottom Message Box (~975px) — Repurposed as Find-in-Conversation */}
        {!externalPdf && vm && viewMode === 'ui' && (
          <div class="ais-composer-wrap">
            <div class="ais-composer-box">
              <input
                type="text"
                class="ais-composer-input"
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
              <div class="ais-composer-bottom">
                {findQuery.trim() && (
                  <span class="ais-match-count">
                    {findMatches.length > 0
                      ? `${activeMatchIndex + 1} / ${findMatches.length}`
                      : '0 / 0'}
                  </span>
                )}
                <div class="ais-find-nav-group">
                  <button
                    type="button"
                    class="ais-find-nav-btn"
                    disabled={findMatches.length === 0}
                    title={t.prevMatch}
                    aria-label={t.prevMatch}
                    onClick={onPrevMatch}
                  >
                    <MaterialIcon name="keyboard_arrow_up" size={16} />
                  </button>
                  <button
                    type="button"
                    class="ais-find-nav-btn"
                    disabled={findMatches.length === 0}
                    title={t.nextMatch}
                    aria-label={t.nextMatch}
                    onClick={onNextMatch}
                  >
                    <MaterialIcon name="keyboard_arrow_down" size={16} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Right "Run settings" Read-Only Record Panel (~290px) — hidden entirely when no settings exist */}
      {showRightPanel && vm && (
        <aside class="ais-right-panel" aria-label="Run settings" aria-readonly="true">
          <div class="ais-right-header">
            <h2 class="ais-right-title">Run settings</h2>
            <button
              type="button"
              class="ais-icon-btn"
              aria-label="Close Run settings"
              onClick={() => setRightOpen(false)}
            >
              <MaterialIcon name="close" size={18} />
            </button>
          </div>

          <div class="ais-panel-scroll">
            {/* Model Card (no hard-coded descriptions) */}
            {vm.modelLabel && (
              <div class="ais-ro-card" aria-readonly="true">
                <div class="ais-ro-model-name">{vm.modelLabel}</div>
                {vm.rawModelId && vm.rawModelId !== vm.modelLabel && (
                  <div class="ais-ro-model-id">{vm.rawModelId}</div>
                )}
              </div>
            )}

            {/* System Instructions Card (expands in place) */}
            {vm.systemInstruction && (
              <div class="ais-ro-card" aria-readonly="true">
                <div class="ais-ro-label">System instructions</div>
                <div class={`ais-ro-sys-text ${sysExpanded ? '' : 'clamped'}`}>
                  {vm.systemInstruction}
                </div>
                {(vm.systemInstruction.length > 120 || vm.systemInstruction.includes('\n')) && (
                  <button
                    type="button"
                    class="ais-ro-expand-btn"
                    onClick={() => setSysExpanded((v) => !v)}
                  >
                    {sysExpanded ? t.collapseText : t.expandText}
                  </button>
                )}
              </div>
            )}

            {/* Temperature (read-only slider + numeric box) */}
            {vm.runSettings?.temperature !== undefined && (
              <div class="ais-ro-row" aria-readonly="true">
                <div class="ais-ro-row-head">
                  <span>Temperature</span>
                  <span class="ais-ro-num-box">{vm.runSettings.temperature}</span>
                </div>
                <div
                  class="ais-ro-slider-track"
                  role="slider"
                  aria-label="Temperature"
                  aria-valuemin={0}
                  aria-valuemax={2}
                  aria-valuenow={vm.runSettings.temperature}
                  aria-readonly="true"
                >
                  <div
                    class="ais-ro-slider-fill"
                    style={{
                      width: `${Math.min(100, Math.max(0, (vm.runSettings.temperature / 2) * 100))}%`,
                    }}
                  />
                  <div
                    class="ais-ro-slider-thumb"
                    style={{
                      left: `${Math.min(100, Math.max(0, (vm.runSettings.temperature / 2) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Thinking Level / Budget (read-only dropdown display) */}
            {(vm.runSettings?.thinkingLevel || vm.runSettings?.thinkingBudget !== undefined) && (
              <div class="ais-ro-row" aria-readonly="true">
                <div class="ais-ro-row-head">
                  <span>
                    {vm.runSettings.thinkingLevel ? 'Thinking level' : 'Thinking budget'}
                  </span>
                </div>
                <div class="ais-ro-select-box">
                  <span>
                    {vm.runSettings.thinkingLevel ?? String(vm.runSettings.thinkingBudget)}
                  </span>
                </div>
              </div>
            )}

            {/* Collapsible Tools (only tools recorded in export; zero Google logos, zero Edit links) */}
            {hasToolsSettings && vm.runSettings && (
              <details class="ais-ro-section" open>
                <summary class="ais-ro-section-summary">
                  <span>Tools</span>
                  <MaterialIcon name="keyboard_arrow_down" size={17} />
                </summary>
                <div class="ais-ro-section-body">
                  {vm.runSettings.enableSearchAsATool !== undefined && (
                    <div class="ais-ro-tool-row" aria-readonly="true">
                      <span>Grounding with Web Search</span>
                      <span
                        class={`ais-ro-switch ${vm.runSettings.enableSearchAsATool ? 'on' : ''}`}
                        role="switch"
                        aria-checked={vm.runSettings.enableSearchAsATool}
                        aria-readonly="true"
                      >
                        <span class="ais-ro-switch-knob" />
                      </span>
                    </div>
                  )}
                  {vm.runSettings.enableCodeExecution !== undefined && (
                    <div class="ais-ro-tool-row" aria-readonly="true">
                      <span>Code execution</span>
                      <span
                        class={`ais-ro-switch ${vm.runSettings.enableCodeExecution ? 'on' : ''}`}
                        role="switch"
                        aria-checked={vm.runSettings.enableCodeExecution}
                        aria-readonly="true"
                      >
                        <span class="ais-ro-switch-knob" />
                      </span>
                    </div>
                  )}
                </div>
              </details>
            )}

            {/* Collapsible Advanced Settings (only fields present in export; zero Edit links) */}
            {hasAdvancedSettings && vm.runSettings && (
              <details class="ais-ro-section">
                <summary class="ais-ro-section-summary">
                  <span>Advanced settings</span>
                  <MaterialIcon name="keyboard_arrow_down" size={17} />
                </summary>
                <div class="ais-ro-section-body">
                  {vm.runSettings.topP !== undefined && (
                    <div class="ais-ro-row-head" aria-readonly="true">
                      <span>Top P</span>
                      <span class="ais-ro-num-box">{vm.runSettings.topP}</span>
                    </div>
                  )}
                  {vm.runSettings.topK !== undefined && (
                    <div class="ais-ro-row-head" aria-readonly="true">
                      <span>Top K</span>
                      <span class="ais-ro-num-box">{vm.runSettings.topK}</span>
                    </div>
                  )}
                  {vm.runSettings.maxOutputTokens !== undefined && (
                    <div class="ais-ro-row-head" aria-readonly="true">
                      <span>Output length</span>
                      <span class="ais-ro-num-box">{vm.runSettings.maxOutputTokens}</span>
                    </div>
                  )}
                  {vm.runSettings.responseMimeType && (
                    <div class="ais-ro-row-head" aria-readonly="true">
                      <span>Output format</span>
                      <span class="ais-ro-num-box">{vm.runSettings.responseMimeType}</span>
                    </div>
                  )}
                </div>
              </details>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
