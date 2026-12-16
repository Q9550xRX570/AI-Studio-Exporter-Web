import { LocaleCode } from '../../core/schema';

export interface Messages {
  appTitle: string;
  freeBadge: string;
  openStudio: string;
  openStudioDirect: string;
  openFileStudio: string;
  officialFileToPdf: string;
  statusAiStudio: string;
  statusNotAiStudio: string;
  captureHybrid: string;
  captureDom: string;
  captureModeLabel: string;
  captureModeAuto: string;
  captureModeDom: string;
  reloadForFullData: string;
  reloadingTab: string;
  permissionMissing: string;
  grantPermission: string;
  quickExport: string;
  contentOptions: string;
  includeThinking: string;
  includeSystem: string;
  includeParams: string;
  includeMetadata: string;
  includeAttachments: string;
  includeWatermark: string;
  markdownStyle: string;
  mdStandard: string;
  mdObsidian: string;
  pdfMode: string;
  pdfDirect: string;
  pdfPrint: string;
  exportSuccess: string;
  exportError: string;
  extracting: string;
  noMessagesFound: string;
  viewModeUi: string;
  viewModeText: string;
  dropzoneTitle: string;
  dropzoneSubtitle: string;
  chooseFile: string;
  importFile: string;
  emptyPrompt: string;
  searchPlaceholder: string;
  searchThisConversation: string;
  searchAllConversations: string;
  noSearchResults: string;
  filterAll: string;
  filterUser: string;
  filterModel: string;
  selectAll: string;
  selectNone: string;
  selectMatches: string;
  selectedCount: string;
  systemInstruction: string;
  modelSettings: string;
  thinkingProcess: string;
  expandThoughts: string;
  collapseThoughts: string;
  userRole: string;
  modelRole: string;
  copy: string;
  copied: string;
  copyLinkToTurn: string;
  linkCopied: string;
  rawTabOfficial: string;
  rawTabClean: string;
  rawTabMarkdown: string;
  rawTabText: string;
  rawTabOriginal: string;
  formatPdfDesc: string;
  formatHtmlDesc: string;
  formatMdDesc: string;
  formatTxtDesc: string;
  formatJsonDesc: string;
  formatRawDesc: string;
  formatZipDesc: string;
  detectedFormat: string;
  sidebarToggle: string;
  themeStyle: string;
  colorMode: string;
  exportSection: string;
  messagesCount: string;
  externalPdfNotice: string;
  closePreview: string;
  projects: string;
  conversations: string;
  history: string;
  library: string;
  settings: string;
  newProject: string;
  projectNamePlaceholder: string;
  rename: string;
  moveToProject: string;
  removeFromProject: string;
  deleteLabel: string;
  confirmDeleteTitle: string;
  confirmDeleteConv: string;
  confirmDeleteProject: string;
  cancel: string;
  save: string;
  sortRecent: string;
  sortByName: string;
  nextMatch: string;
  prevMatch: string;
  modeLabel: string;
  languageLabel: string;
  darkTheme: string;
  lightTheme: string;
  expandText: string;
  collapseText: string;
}

const TR: Messages = {
  appTitle: 'AI Studio Exporter',
  freeBadge: 'GPL-3.0 · Ücretsiz',
  openStudio: 'Sohbeti Tara ve Stüdyoda Aç',
  openStudioDirect: 'Tam Ekran Görüntüleyici (Taramadan Aç)',
  openFileStudio: 'Tam Ekran Görüntüleyiciyi Aç',
  officialFileToPdf: 'Uzantısız Resmi Dosyadan PDF Oluştur',
  statusAiStudio: 'Google AI Studio algılandı',
  statusNotAiStudio: 'AI Studio sekmesi açık değil — yerel dosya açabilirsin',
  captureHybrid: 'Hibrit Veri Yakalama',
  captureDom: 'DOM Tarama',
  captureModeLabel: 'Yakalama Modu',
  captureModeAuto: 'Otomatik: Hibrit → DOM',
  captureModeDom: 'Zorla DOM Tarama',
  reloadForFullData: 'Tam Veri İçin Sekmeyi Yenile',
  reloadingTab: 'Sekme yenileniyor — sohbet yüklendikten sonra tekrar açabilirsiniz.',
  permissionMissing: 'aistudio.google.com erişim izni gerekli (Fenix/Firefox MV3).',
  grantPermission: 'İzni Ver',
  quickExport: 'Hızlı Dışa Aktar',
  contentOptions: 'İçerik Seçenekleri',
  includeThinking: 'Düşünme Blokları',
  includeSystem: 'Sistem Talimatı',
  includeParams: 'Model Parametreleri',
  includeMetadata: 'Token / Zaman',
  includeAttachments: 'Görsel / Ekler',
  includeWatermark: 'Filigran (PDF/HTML)',
  markdownStyle: 'Markdown Biçimi',
  mdStandard: 'Standart',
  mdObsidian: 'Obsidian',
  pdfMode: 'PDF Motoru',
  pdfDirect: 'PDF: Doğrudan',
  pdfPrint: 'PDF: Yazdır',
  exportSuccess: 'İndirildi:',
  exportError: 'Hata:',
  extracting: 'Sohbet okunuyor...',
  noMessagesFound: 'Bu sayfada dışa aktarılacak mesaj bulunamadı.',
  viewModeUi: 'Arayüzlü',
  viewModeText: 'Yazılı / Ham',
  dropzoneTitle: 'Bir sohbet seçin veya dosya içe aktarın',
  dropzoneSubtitle:
    'Google Drive\'dan gelen uzantısız resmi dosya, .pdf, .html, .json, .md, .txt veya .zip',
  chooseFile: 'Dosya İçe Aktar (Uzantısız Dahil)',
  importFile: 'Dosya İçe Aktar',
  emptyPrompt: 'İncelemek için bir sohbet seçin',
  searchPlaceholder: 'Ara...',
  searchThisConversation: 'Bu sohbette ara',
  searchAllConversations: 'Tüm dışa aktarılan sohbetlerde ara...',
  noSearchResults: 'Eşleşen sohbet veya mesaj bulunamadı.',
  filterAll: 'Tümü',
  filterUser: 'Kullanıcı',
  filterModel: 'Model',
  selectAll: 'Tümünü Seç',
  selectNone: 'Temizle',
  selectMatches: 'Eşleşenleri Seç',
  selectedCount: 'seçili',
  systemInstruction: 'Sistem Talimatı',
  modelSettings: 'Model Ayarları',
  thinkingProcess: 'Thoughts',
  expandThoughts: 'Düşünmeleri Aç',
  collapseThoughts: 'Düşünmeleri Kapat',
  userRole: 'Kullanıcı',
  modelRole: 'Model',
  copy: 'Kopyala',
  copied: 'Kopyalandı',
  copyLinkToTurn: 'Bu tura bağlantı kopyala',
  linkCopied: 'Bağlantı kopyalandı',
  rawTabOfficial: 'Resmi AI Studio JSON',
  rawTabClean: 'Normalize JSON',
  rawTabMarkdown: 'Markdown',
  rawTabText: 'Düz Metin (.txt)',
  rawTabOriginal: 'Ham Dosya',
  formatPdfDesc: 'Renkli emojili & Türkçe PDF',
  formatHtmlDesc: '4 temalı çevrimdışı sayfa',
  formatMdDesc: 'Standart veya Obsidian',
  formatTxtDesc: 'Sade düz metin',
  formatJsonDesc: 'Temiz yapısal JSON',
  formatRawDesc: 'Drive uzantısız ham şema',
  formatZipDesc: 'Tüm formatlar + ekler',
  detectedFormat: 'Kaynak',
  sidebarToggle: 'Kenar çubuğu',
  themeStyle: 'Arayüz Modu',
  colorMode: 'Tema',
  exportSection: 'Dışa Aktar',
  messagesCount: 'mesaj',
  externalPdfNotice:
    'Harici veya gömülü sohbet verisi içermeyen PDF açıldı — tarayıcı PDF önizleyicisiyle gösteriliyor.',
  closePreview: 'Önizlemeyi Kapat',
  projects: 'Projects',
  conversations: 'Conversations',
  history: 'History',
  library: 'LIBRARY',
  settings: 'Settings',
  newProject: 'Yeni Proje Klasörü',
  projectNamePlaceholder: 'Proje adı...',
  rename: 'Yeniden adlandır',
  moveToProject: 'Projeye taşı',
  removeFromProject: 'Projeden çıkar (Ana liste)',
  deleteLabel: 'Sil',
  confirmDeleteTitle: 'Silmeyi Onayla',
  confirmDeleteConv: 'Bu sohbet yerel kütüphaneden silinecek. Devam edilsin mi?',
  confirmDeleteProject:
    'Bu proje klasörü silinecek. İçindeki sohbetler silinmez, ana listeye geri taşınır.',
  cancel: 'İptal',
  save: 'Kaydet',
  sortRecent: 'Sırala: Son',
  sortByName: 'Sırala: Ad',
  nextMatch: 'Sonraki eşleşme',
  prevMatch: 'Önceki eşleşme',
  modeLabel: 'Arayüz Modu',
  languageLabel: 'Dil',
  darkTheme: 'Koyu',
  lightTheme: 'Açık',
  expandText: 'Genişlet',
  collapseText: 'Daralt',
};

const EN: Messages = {
  appTitle: 'AI Studio Exporter',
  freeBadge: 'GPL-3.0 · Free',
  openStudio: 'Scan Chat & Open Studio',
  openStudioDirect: 'Open Full-Screen Viewer (No Scan)',
  openFileStudio: 'Open Full-Screen Viewer',
  officialFileToPdf: 'Official File (No Ext) → PDF',
  statusAiStudio: 'Google AI Studio detected',
  statusNotAiStudio: 'Not on AI Studio — open local/extensionless files',
  captureHybrid: 'Hybrid Data Capture',
  captureDom: 'DOM Scan',
  captureModeLabel: 'Capture Mode',
  captureModeAuto: 'Auto: Hybrid → DOM',
  captureModeDom: 'Force DOM Scan',
  reloadForFullData: 'Reload Tab for Full Data',
  reloadingTab: 'Reloading tab — reopen popup once the chat finishes loading.',
  permissionMissing: 'Host permission for aistudio.google.com is required (Firefox/Fenix MV3).',
  grantPermission: 'Grant Access',
  quickExport: 'Quick Export',
  contentOptions: 'Content Options',
  includeThinking: 'Thinking Blocks',
  includeSystem: 'System Instruction',
  includeParams: 'Model Parameters',
  includeMetadata: 'Tokens / Timestamps',
  includeAttachments: 'Images / Attachments',
  includeWatermark: 'Watermark (PDF/HTML)',
  markdownStyle: 'Markdown Style',
  mdStandard: 'Standard',
  mdObsidian: 'Obsidian',
  pdfMode: 'PDF Engine',
  pdfDirect: 'PDF: Direct',
  pdfPrint: 'PDF: Print',
  exportSuccess: 'Downloaded:',
  exportError: 'Error:',
  extracting: 'Extracting conversation...',
  noMessagesFound: 'No messages found to export on this page.',
  viewModeUi: 'Rich UI',
  viewModeText: 'Text / Raw',
  dropzoneTitle: 'Pick a conversation or import a file',
  dropzoneSubtitle:
    'Extensionless official Google Drive file, .pdf, .html, .json, .md, .txt, or .zip',
  chooseFile: 'Import File (Any / No Ext)',
  importFile: 'Import File',
  emptyPrompt: 'Pick a conversation to revisit',
  searchPlaceholder: 'Search...',
  searchThisConversation: 'Search this conversation',
  searchAllConversations: 'Search across all exported conversations...',
  noSearchResults: 'No matching conversations or messages found.',
  filterAll: 'All',
  filterUser: 'User',
  filterModel: 'Model',
  selectAll: 'Select All',
  selectNone: 'Clear',
  selectMatches: 'Select Matches',
  selectedCount: 'selected',
  systemInstruction: 'System Instructions',
  modelSettings: 'Run settings',
  thinkingProcess: 'Thoughts',
  expandThoughts: 'Expand Thoughts',
  collapseThoughts: 'Collapse Thoughts',
  userRole: 'User',
  modelRole: 'Model',
  copy: 'Copy',
  copied: 'Copied',
  copyLinkToTurn: 'Copy link to turn',
  linkCopied: 'Link copied',
  rawTabOfficial: 'Official AI Studio JSON',
  rawTabClean: 'Normalized JSON',
  rawTabMarkdown: 'Markdown',
  rawTabText: 'Plain Text (.txt)',
  rawTabOriginal: 'Original File',
  formatPdfDesc: 'Color emoji & Unicode PDF',
  formatHtmlDesc: '4-theme offline reader',
  formatMdDesc: 'Standard or Obsidian',
  formatTxtDesc: 'Clean plain text',
  formatJsonDesc: 'Normalized JSON',
  formatRawDesc: 'Drive extensionless raw',
  formatZipDesc: 'Multi-format + media',
  detectedFormat: 'Source',
  sidebarToggle: 'Sidebar',
  themeStyle: 'Interface Mode',
  colorMode: 'Theme',
  exportSection: 'Export',
  messagesCount: 'messages',
  externalPdfNotice:
    'Opened an external PDF without embedded conversation metadata — showing built-in browser PDF preview.',
  closePreview: 'Close Preview',
  projects: 'Projects',
  conversations: 'Conversations',
  history: 'History',
  library: 'LIBRARY',
  settings: 'Settings',
  newProject: 'New Project Folder',
  projectNamePlaceholder: 'Project name...',
  rename: 'Rename',
  moveToProject: 'Move to project',
  removeFromProject: 'Remove from project',
  deleteLabel: 'Delete',
  confirmDeleteTitle: 'Confirm Delete',
  confirmDeleteConv: 'Remove this conversation from your local library?',
  confirmDeleteProject:
    'Delete this project folder? Its conversations will be returned to the main list and never deleted.',
  cancel: 'Cancel',
  save: 'Save',
  sortRecent: 'Sort: Recent',
  sortByName: 'Sort: Name',
  nextMatch: 'Next match',
  prevMatch: 'Previous match',
  modeLabel: 'Interface Mode',
  languageLabel: 'Language',
  darkTheme: 'Dark',
  lightTheme: 'Light',
  expandText: 'Expand',
  collapseText: 'Collapse',
};

export function getMessages(locale: LocaleCode): Messages {
  return locale === 'tr' ? TR : EN;
}

export function detectDefaultLocale(): LocaleCode {
  if (typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('tr')) {
    return 'tr';
  }
  return 'en';
}
