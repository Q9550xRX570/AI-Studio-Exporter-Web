import {
  ConversationDocument,
  ConversationMessage,
  ExportFormat,
  UserPreferences,
} from '../../../core/schema';
import { LibraryEntry, ProjectFolder } from '../../../core/library';
import { ConversationMatch } from '../../mappers/turn-markdown';
import { Messages } from '../../i18n';

export type ViewMode = 'ui' | 'text';
export type RawTab = 'official' | 'clean' | 'markdown' | 'txt' | 'original';

export interface ExternalPdfState {
  filename: string;
  blobUrl: string;
  pageCount?: number;
}

export interface ShellSharedProps {
  t: Messages;
  prefs: UserPreferences;
  updatePrefs: (updater: (prev: UserPreferences) => UserPreferences) => void;
  doc: ConversationDocument | null;
  detectedFormat: string;
  externalPdf: ExternalPdfState | null;
  clearExternalPdf: () => void;

  // Real local IndexedDB library & projects
  libraryEntries: LibraryEntry[];
  projects: ProjectFolder[];
  activeEntryId: string | null;
  onSelectLibraryEntry: (entry: LibraryEntry, targetTurnIndex?: number) => void;

  // Project & conversation management actions (with UI modals handled in ViewerApp)
  onOpenGlobalSearch: () => void;
  onOpenExportModal: () => void;
  onOpenSettingsModal: () => void;
  onOpenCreateProject: () => void;
  onOpenRenameProject: (project: ProjectFolder) => void;
  onRequestDeleteProject: (project: ProjectFolder) => void;
  onOpenRenameConversation: (entry: LibraryEntry) => void;
  onRenameActiveConversationInline: (newTitle: string) => Promise<void>;
  onOpenMoveToProject: (entry: LibraryEntry) => void;
  onRequestDeleteConversation: (entry: LibraryEntry) => void;

  // Navigation history (wired to viewer + browser history)
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;

  // Find-in-conversation (repurposed bottom message box)
  findQuery: string;
  setFindQuery: (v: string) => void;
  findMatches: ConversationMatch[];
  activeMatchIndex: number;
  onNextMatch: () => void;
  onPrevMatch: () => void;

  // Turn navigation & addressable URLs
  activeTurnIndex: number;
  onJumpToTurn: (turnIndex: number) => void;
  onCopyTurnLink: (turnIndex: number) => void;

  // View & raw inspection
  viewMode: ViewMode;
  setViewMode: (v: ViewMode) => void;
  rawTab: RawTab;
  setRawTab: (v: RawTab) => void;
  rawTextOutput: string;
  copiedRaw: boolean;
  onCopyRaw: () => void;

  // Partial export selection & messages
  selectedIds: Set<string>;
  toggleSelectMessage: (id: string) => void;
  visibleMessages: ConversationMessage[];

  // File import & export
  onTriggerFilePicker: () => void;
  onTriggerOfficialFileToPdf: () => void;
  onDropFile: (file: File) => void;
  onExport: (format: ExportFormat) => void;
  busy: boolean;
  toast: { kind: 'ok' | 'error' | 'info'; text: string } | null;
}
