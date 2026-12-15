import { LocaleCode } from '../../core/schema';

export interface Messages {
  appTitle: string;
  freeBadge: string;
  openStudio: string;
  openFileStudio: string;
  statusAiStudio: string;
  statusNotAiStudio: string;
  captureHybrid: string;
  captureDom: string;
  permissionMissing: string;
  grantPermission: string;
  quickExport: string;
  contentOptions: string;
  includeThinking: string;
  includeSystem: string;
  includeParams: string;
  includeMetadata: string;
  includeAttachments: string;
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
  loadSample: string;
  searchPlaceholder: string;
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
}

const TR: Messages = {
  appTitle: 'AI Studio Exporter',
  freeBadge: 'GPL-3.0 · Ücretsiz',
  openStudio: 'Tam Ekran Stüdyoda Aç',
  openFileStudio: 'Dosya Aç / Görüntüleyici',
  statusAiStudio: 'Google AI Studio algılandı',
  statusNotAiStudio: 'AI Studio sekmesi açık değil — yerel dosya açabilirsin',
  captureHybrid: 'Hibrit Ağ Yakalama',
  captureDom: 'DOM Kaydırma Yedeği',
  permissionMissing: 'aistudio.google.com erişim izni gerekli (Fenix/Firefox MV3).',
  grantPermission: 'İzni Ver',
  quickExport: 'Hızlı Dışa Aktar',
  contentOptions: 'İçerik Seçenekleri',
  includeThinking: 'Düşünme Blokları',
  includeSystem: 'Sistem Talimatı',
  includeParams: 'Model Parametreleri',
  includeMetadata: 'Token / Zaman',
  includeAttachments: 'Görsel / Ekler',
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
  viewModeText: 'Yazılı',
  dropzoneTitle: 'Uzantısız Resmi AI Studio Dosyası veya Export Aç',
  dropzoneSubtitle:
    'Google Drive\'dan gelen uzantısız dosya, .pdf, .html, .json, .md, .txt veya .zip sürükle-bırak ya da seç',
  chooseFile: 'Dosya Seç (Uzantısız Dahil)',
  loadSample: 'Örnek Sohbet Yükle',
  searchPlaceholder: 'Sohbette ara...',
  filterAll: 'Tümü',
  filterUser: 'Kullanıcı',
  filterModel: 'Model',
  selectAll: 'Tümünü Seç',
  selectNone: 'Temizle',
  selectMatches: 'Eşleşenleri Seç',
  selectedCount: 'seçili',
  systemInstruction: 'Sistem Talimatı',
  modelSettings: 'Model Ayarları',
  thinkingProcess: 'Düşünme Süreci',
  expandThoughts: 'Düşünmeleri Aç',
  collapseThoughts: 'Düşünmeleri Kapat',
  userRole: 'Kullanıcı',
  modelRole: 'Model',
  copy: 'Kopyala',
  copied: 'Kopyalandı',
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
  sidebarToggle: 'Menü',
  themeStyle: 'Tasarım',
  colorMode: 'Mod',
  exportSection: 'Dışa Aktar / Dönüştür',
  messagesCount: 'mesaj',
  externalPdfNotice:
    'Harici veya gömülü sohbet verisi içermeyen PDF açıldı — tarayıcı PDF önizleyicisiyle gösteriliyor.',
  closePreview: 'Önizlemeyi Kapat',
};

const EN: Messages = {
  appTitle: 'AI Studio Exporter',
  freeBadge: 'GPL-3.0 · Free',
  openStudio: 'Open in Full Studio',
  openFileStudio: 'Open File / Viewer',
  statusAiStudio: 'Google AI Studio detected',
  statusNotAiStudio: 'Not on AI Studio — open local/extensionless files',
  captureHybrid: 'Hybrid Network Capture',
  captureDom: 'DOM Scroll Fallback',
  permissionMissing: 'Host permission for aistudio.google.com is required (Firefox/Fenix MV3).',
  grantPermission: 'Grant Access',
  quickExport: 'Quick Export',
  contentOptions: 'Content Options',
  includeThinking: 'Thinking Blocks',
  includeSystem: 'System Instruction',
  includeParams: 'Model Parameters',
  includeMetadata: 'Tokens / Timestamps',
  includeAttachments: 'Images / Attachments',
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
  dropzoneTitle: 'Open Extensionless Official AI Studio File or Export',
  dropzoneSubtitle:
    'Drop or choose an extensionless Google Drive file, .pdf, .html, .json, .md, .txt, or .zip',
  chooseFile: 'Choose File (Any / No Ext)',
  loadSample: 'Load Sample Chat',
  searchPlaceholder: 'Search messages...',
  filterAll: 'All',
  filterUser: 'User',
  filterModel: 'Model',
  selectAll: 'Select All',
  selectNone: 'Clear',
  selectMatches: 'Select Matches',
  selectedCount: 'selected',
  systemInstruction: 'System Instruction',
  modelSettings: 'Model Settings',
  thinkingProcess: 'Thinking Process',
  expandThoughts: 'Expand Thoughts',
  collapseThoughts: 'Collapse Thoughts',
  userRole: 'User',
  modelRole: 'Model',
  copy: 'Copy',
  copied: 'Copied',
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
  sidebarToggle: 'Panel',
  themeStyle: 'Style',
  colorMode: 'Mode',
  exportSection: 'Export / Convert',
  messagesCount: 'messages',
  externalPdfNotice:
    'Opened an external PDF without embedded conversation metadata — showing built-in browser PDF preview.',
  closePreview: 'Close Preview',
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
