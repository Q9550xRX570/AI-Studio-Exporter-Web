import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ConversationDocument, ExportFormat, UserPreferences } from '../../../core/schema';
import {
  GlobalSearchHit,
  LibraryEntry,
  ProjectFolder,
  formatRelativeTime,
  searchConversationsWithSnippets,
} from '../../../core/library';
import { Messages } from '../../i18n';
import { AgIcon } from '../../icons/antigravity-icons';
import { renderHighlightedText } from '../../components/MarkdownRenderer';

export type ActiveModal =
  | null
  | { kind: 'global-search' }
  | { kind: 'export' }
  | { kind: 'settings' }
  | { kind: 'create-project' }
  | { kind: 'rename-project'; project: ProjectFolder }
  | { kind: 'rename-conv'; entry: LibraryEntry }
  | { kind: 'move-conv'; entry: LibraryEntry }
  | { kind: 'confirm-delete-conv'; entry: LibraryEntry }
  | { kind: 'confirm-delete-project'; project: ProjectFolder };

export function ViewerModals({
  modal,
  onClose,
  t,
  prefs,
  updatePrefs,
  doc,
  libraryEntries,
  projects,
  selectedCount,
  onSelectAll,
  onSelectNone,
  onSelectSearchHit,
  onExport,
  onTriggerOfficialFileToPdf,
  onCreateProject,
  onRenameProject,
  onDeleteProject,
  onRenameConversation,
  onMoveConversation,
  onDeleteConversation,
  busy,
}: {
  modal: ActiveModal;
  onClose: () => void;
  t: Messages;
  prefs: UserPreferences;
  updatePrefs: (updater: (prev: UserPreferences) => UserPreferences) => void;
  doc: ConversationDocument | null;
  libraryEntries: LibraryEntry[];
  projects: ProjectFolder[];
  selectedCount: number;
  onSelectAll: () => void;
  onSelectNone: () => void;
  onSelectSearchHit: (hit: GlobalSearchHit) => void;
  onExport: (format: ExportFormat) => void;
  onTriggerOfficialFileToPdf: () => void;
  onCreateProject: (name: string) => Promise<void>;
  onRenameProject: (id: string, name: string) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onRenameConversation: (id: string, title: string) => Promise<void>;
  onMoveConversation: (id: string, projectId?: string) => Promise<void>;
  onDeleteConversation: (id: string) => Promise<void>;
  busy: boolean;
}) {
  const [globalQuery, setGlobalQuery] = useState('');
  const [textValue, setTextValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!modal) return;
    if (modal.kind === 'global-search') {
      setGlobalQuery('');
    } else if (modal.kind === 'create-project') {
      setTextValue('');
    } else if (modal.kind === 'rename-project') {
      setTextValue(modal.project.name);
    } else if (modal.kind === 'rename-conv') {
      setTextValue(modal.entry.title);
    }
    setTimeout(() => inputRef.current?.focus(), 20);
  }, [modal]);

  useEffect(() => {
    if (!modal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal, onClose]);

  const searchHits = useMemo(
    () => searchConversationsWithSnippets(libraryEntries, globalQuery),
    [libraryEntries, globalQuery]
  );

  if (!modal) return null;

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
    <div
      class="vm-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div class="vm-dialog">
        {modal.kind === 'global-search' && (
          <>
            <div class="vm-header">
              <h2 class="vm-title">{t.searchPlaceholder}</h2>
              <button type="button" class="vm-close-btn" aria-label="Close" onClick={onClose}>
                <AgIcon name="x" size={15} />
              </button>
            </div>
            <div class="vm-body">
              <input
                ref={inputRef}
                type="search"
                class="vm-search-input"
                placeholder={t.searchAllConversations}
                value={globalQuery}
                onInput={(e) => setGlobalQuery((e.target as HTMLInputElement).value)}
              />
              <div class="vm-search-results">
                {!globalQuery.trim() ? (
                  libraryEntries.length === 0 ? (
                    <div class="vm-empty">{t.dropzoneSubtitle}</div>
                  ) : (
                    libraryEntries.slice(0, 12).map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        class="vm-search-hit"
                        onClick={() => {
                          onSelectSearchHit({
                            entry,
                            matchedIn: 'title',
                            snippet: entry.title,
                          });
                          onClose();
                        }}
                      >
                        <div class="vm-hit-head">
                          <span class="vm-hit-title">{entry.title}</span>
                          {entry.sourceDate && (
                            <span class="vm-hit-meta">{formatRelativeTime(entry.sourceDate)}</span>
                          )}
                        </div>
                      </button>
                    ))
                  )
                ) : searchHits.length === 0 ? (
                  <div class="vm-empty">{t.noSearchResults}</div>
                ) : (
                  searchHits.map((hit, i) => (
                    <button
                      key={`${hit.entry.id}-${hit.turnId ?? 'title'}-${i}`}
                      type="button"
                      class="vm-search-hit"
                      onClick={() => {
                        onSelectSearchHit(hit);
                        onClose();
                      }}
                    >
                      <div class="vm-hit-head">
                        <span class="vm-hit-title">
                          {renderHighlightedText(hit.entry.title, globalQuery, `ht-${i}`)}
                        </span>
                        <span class="vm-hit-meta">
                          {typeof hit.turnIndex === 'number' ? `#${hit.turnIndex + 1}` : ''}
                        </span>
                      </div>
                      <div class="vm-hit-snippet">
                        {renderHighlightedText(hit.snippet, globalQuery, `hs-${i}`)}
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          </>
        )}

        {modal.kind === 'export' && (
          <>
            <div class="vm-header">
              <h2 class="vm-title">{t.exportSection}</h2>
              <button type="button" class="vm-close-btn" aria-label="Close" onClick={onClose}>
                <AgIcon name="x" size={15} />
              </button>
            </div>
            <div class="vm-body">
              <div>
                <div class="vm-section-label">{t.contentOptions}</div>
                <div class="vm-toggle-grid">
                  {(
                    [
                      ['includeThinking', t.includeThinking],
                      ['includeSystemInstruction', t.includeSystem],
                      ['includeRunSettings', t.includeParams],
                      ['includeMetadata', t.includeMetadata],
                      ['includeAttachments', t.includeAttachments],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} class="vm-check-row">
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
                  <label class="vm-check-row">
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
              </div>

              {doc && (
                <div class="vm-row">
                  <span style={{ fontSize: '12px', color: 'var(--vm-muted)' }}>
                    {selectedCount} / {doc.messages.length} {t.selectedCount}
                  </span>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button type="button" class="vm-btn" onClick={onSelectAll}>
                      {t.selectAll}
                    </button>
                    <button type="button" class="vm-btn" onClick={onSelectNone}>
                      {t.selectNone}
                    </button>
                  </div>
                </div>
              )}

              <div class="vm-export-grid">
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

              <div class="vm-export-grid">
                {formatButtons.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    class="vm-export-btn"
                    disabled={!doc || busy}
                    onClick={() => onExport(f.id)}
                  >
                    <span class="vm-export-ext">{f.ext}</span>
                    <span class="vm-export-desc">{f.desc}</span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                class="vm-btn"
                style={{ width: '100%' }}
                disabled={busy}
                onClick={() => {
                  onClose();
                  onTriggerOfficialFileToPdf();
                }}
              >
                {t.officialFileToPdf}
              </button>
            </div>
          </>
        )}

        {modal.kind === 'settings' && (
          <>
            <div class="vm-header">
              <h2 class="vm-title">{t.settings}</h2>
              <button type="button" class="vm-close-btn" aria-label="Close" onClick={onClose}>
                <AgIcon name="x" size={15} />
              </button>
            </div>
            <div class="vm-body">
              <div class="vm-row">
                <span style={{ fontSize: '13px' }}>{t.modeLabel}</span>
                <div class="vm-seg">
                  <button
                    type="button"
                    class={prefs.themePreset === 'antigravity' ? 'active' : ''}
                    onClick={() => updatePrefs((p) => ({ ...p, themePreset: 'antigravity' }))}
                  >
                    Antigravity
                  </button>
                  <button
                    type="button"
                    class={prefs.themePreset === 'aistudio' ? 'active' : ''}
                    onClick={() => updatePrefs((p) => ({ ...p, themePreset: 'aistudio' }))}
                  >
                    AI Studio
                  </button>
                </div>
              </div>

              <div class="vm-row">
                <span style={{ fontSize: '13px' }}>{t.colorMode}</span>
                <div class="vm-seg">
                  <button
                    type="button"
                    class={prefs.colorMode === 'dark' ? 'active' : ''}
                    onClick={() => updatePrefs((p) => ({ ...p, colorMode: 'dark' }))}
                  >
                    {t.darkTheme}
                  </button>
                  <button
                    type="button"
                    class={prefs.colorMode === 'light' ? 'active' : ''}
                    onClick={() => updatePrefs((p) => ({ ...p, colorMode: 'light' }))}
                  >
                    {t.lightTheme}
                  </button>
                </div>
              </div>

              <div class="vm-row">
                <span style={{ fontSize: '13px' }}>{t.languageLabel}</span>
                <div class="vm-seg">
                  <button
                    type="button"
                    class={prefs.locale === 'tr' ? 'active' : ''}
                    onClick={() => updatePrefs((p) => ({ ...p, locale: 'tr' }))}
                  >
                    TR
                  </button>
                  <button
                    type="button"
                    class={prefs.locale === 'en' ? 'active' : ''}
                    onClick={() => updatePrefs((p) => ({ ...p, locale: 'en' }))}
                  >
                    EN
                  </button>
                </div>
              </div>

              <div>
                <div class="vm-section-label">{t.contentOptions}</div>
                <div class="vm-toggle-grid">
                  <label class="vm-check-row" style={{ gridColumn: 'span 2' }}>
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
                  <label class="vm-check-row">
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
                  <label class="vm-check-row">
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
                  <label class="vm-check-row">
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
                  <label class="vm-check-row">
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
                </div>
              </div>
            </div>
          </>
        )}

        {(modal.kind === 'create-project' ||
          modal.kind === 'rename-project' ||
          modal.kind === 'rename-conv') && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const val = textValue.trim();
              if (!val) return;
              if (modal.kind === 'create-project') {
                await onCreateProject(val);
              } else if (modal.kind === 'rename-project') {
                await onRenameProject(modal.project.id, val);
              } else {
                await onRenameConversation(modal.entry.id, val);
              }
              onClose();
            }}
          >
            <div class="vm-header">
              <h2 class="vm-title">
                {modal.kind === 'create-project' ? t.newProject : t.rename}
              </h2>
              <button type="button" class="vm-close-btn" aria-label="Close" onClick={onClose}>
                <AgIcon name="x" size={15} />
              </button>
            </div>
            <div class="vm-body">
              <input
                ref={inputRef}
                type="text"
                class="vm-search-input"
                placeholder={t.projectNamePlaceholder}
                value={textValue}
                onInput={(e) => setTextValue((e.target as HTMLInputElement).value)}
              />
            </div>
            <div class="vm-footer">
              <button type="button" class="vm-btn" onClick={onClose}>
                {t.cancel}
              </button>
              <button type="submit" class="vm-btn vm-btn-primary">
                {t.save}
              </button>
            </div>
          </form>
        )}

        {modal.kind === 'move-conv' && (
          <>
            <div class="vm-header">
              <h2 class="vm-title">{t.moveToProject}</h2>
              <button type="button" class="vm-close-btn" aria-label="Close" onClick={onClose}>
                <AgIcon name="x" size={15} />
              </button>
            </div>
            <div class="vm-body">
              <button
                type="button"
                class={`vm-folder-option ${!modal.entry.projectId ? 'active' : ''}`}
                onClick={async () => {
                  await onMoveConversation(modal.entry.id, undefined);
                  onClose();
                }}
              >
                <span>{t.removeFromProject}</span>
                {!modal.entry.projectId && <AgIcon name="check" size={14} />}
              </button>
              {projects.map((proj) => (
                <button
                  key={proj.id}
                  type="button"
                  class={`vm-folder-option ${modal.entry.projectId === proj.id ? 'active' : ''}`}
                  onClick={async () => {
                    await onMoveConversation(modal.entry.id, proj.id);
                    onClose();
                  }}
                >
                  <span>{proj.name}</span>
                  {modal.entry.projectId === proj.id && <AgIcon name="check" size={14} />}
                </button>
              ))}
            </div>
          </>
        )}

        {(modal.kind === 'confirm-delete-conv' || modal.kind === 'confirm-delete-project') && (
          <>
            <div class="vm-header">
              <h2 class="vm-title">{t.confirmDeleteTitle}</h2>
              <button type="button" class="vm-close-btn" aria-label="Close" onClick={onClose}>
                <AgIcon name="x" size={15} />
              </button>
            </div>
            <div class="vm-body">
              <p style={{ margin: 0, fontSize: '13px', lineHeight: 1.5 }}>
                {modal.kind === 'confirm-delete-conv'
                  ? t.confirmDeleteConv
                  : t.confirmDeleteProject}
              </p>
              <div style={{ fontSize: '12.5px', color: 'var(--vm-muted)' }}>
                {modal.kind === 'confirm-delete-conv' ? modal.entry.title : modal.project.name}
              </div>
            </div>
            <div class="vm-footer">
              <button type="button" class="vm-btn" onClick={onClose}>
                {t.cancel}
              </button>
              <button
                type="button"
                class="vm-btn vm-btn-danger"
                onClick={async () => {
                  if (modal.kind === 'confirm-delete-conv') {
                    await onDeleteConversation(modal.entry.id);
                  } else {
                    await onDeleteProject(modal.project.id);
                  }
                  onClose();
                }}
              >
                {t.deleteLabel}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
