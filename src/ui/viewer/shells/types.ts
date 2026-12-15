import {
  ConversationDocument,
  ConversationMessage,
  ExportFormat,
  MessageRole,
  UserPreferences,
} from '../../../core/schema';
import { LibraryEntry } from '../../../core/library';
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
  libraryEntries: LibraryEntry[];
  activeEntryId: string | null;
  onSelectLibraryEntry: (entry: LibraryEntry) => void;
  onDeleteLibraryEntry: (id: string) => void;
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  librarySearch: string;
  setLibrarySearch: (q: string) => void;
  chatSearch: string;
  setChatSearch: (q: string) => void;
  roleFilter: 'all' | MessageRole;
  setRoleFilter: (r: 'all' | MessageRole) => void;
  viewMode: ViewMode;
  setViewMode: (m: ViewMode) => void;
  rawTab: RawTab;
  setRawTab: (tab: RawTab) => void;
  rawTextOutput: string;
  copiedRaw: boolean;
  onCopyRaw: () => void;
  selectedIds: Set<string>;
  toggleSelectMessage: (id: string) => void;
  onSelectAll: () => void;
  onSelectNone: () => void;
  onSelectMatches: () => void;
  thoughtsExpanded: boolean;
  setThoughtsExpanded: (fn: (prev: boolean) => boolean) => void;
  visibleMessages: ConversationMessage[];
  onTriggerFilePicker: () => void;
  onDropFile: (file: File) => void;
  onLoadSample: () => void;
  onExport: (format: ExportFormat) => void;
  busy: boolean;
  toast: { kind: 'ok' | 'error' | 'info'; text: string } | null;
}
