import {
  ConversationDocument,
  ConversationMessage,
  MessagePart,
  MessageRole,
  RunSettings,
  createDocumentId,
} from '../core/schema';

export interface DomExtractionOptions {
  autoScroll?: boolean;
  maxScrollSteps?: number;
  stepDelayMs?: number;
  settleDelayMs?: number;
  timeoutMs?: number;
  imageTimeoutMs?: number;
}

const GENERIC_TITLES = new Set([
  'google ai studio',
  'ai studio',
  'untitled prompt',
  'untitled',
  'prompt name',
  'title',
  'edit title',
  'rename',
  'new chat',
  'chat',
]);

const GENERIC_ARIA_LABELS = /^(prompt name|title|edit title|rename|name|conversation title)$/i;

const KNOWN_ICON_LIGATURES = new Set([
  'language',
  'info',
  'search',
  'content_copy',
  'thumb_up',
  'thumb_down',
  'more_vert',
  'more_horiz',
  'expand_more',
  'expand_less',
  'open_in_new',
  'link',
  'public',
  'travel_explore',
  'check',
  'close',
  'edit',
  'refresh',
  'delete',
  'share',
  'code',
  'terminal',
  'auto_awesome',
  'spark',
  'schedule',
  'verified',
  'warning',
  'error',
  'help',
  'chevron_right',
  'chevron_left',
  'keyboard_arrow_down',
  'keyboard_arrow_up',
  'arrow_drop_down',
  'arrow_drop_up',
  'menu',
  'star',
  'bookmark',
  'download',
  'upload',
  'attach_file',
  'image',
  'description',
  'visibility',
  'tune',
  'settings',
  'play_arrow',
  'stop',
  'pause',
  'send',
  'mic',
  'volume_up',
  'smart_toy',
  'person',
  'psychology',
  'lightbulb',
  'source',
  'article',
  'web',
  'globe',
  'north_east',
  'launch',
  'content_paste',
  'replay',
  'flag',
  'report',
  'add',
  'remove',
  'done',
  'copy_all',
]);

const UI_NOISE_SELECTORS = [
  'button',
  'mat-icon',
  '.material-symbols-outlined',
  '.material-symbols-rounded',
  '.material-symbols-sharp',
  '.material-icons',
  '.google-symbols',
  '[fonticon]',
  'ms-copy-button',
  'ms-feedback-buttons',
  '.turn-footer',
  '.turn-actions',
  '.actions-container',
  '.code-block-header',
  'ms-chat-turn-options',
  '[role="toolbar"]',
  'svg',
  'ms-search-entry-point',
  '.search-entry-point',
  '.grounding-attributions',
  'ms-grounding-sources',
  '.grounding-sources',
  '.search-suggestions',
  '.sources-container',
  '[class*="grounding-chip"]',
  '.grounding-chunk-chip',
  'ms-grounding-chip',
];

const TURN_HEADER_SELECTORS = [
  '.turn-header',
  '.model-turn-header',
  '.user-turn-header',
  '.turn-role',
  '.author-label',
  '.turn-timestamp',
  '.timestamp',
  '.role-label',
  '[data-testid="turn-header"]',
  '.turn-author',
];

const GROUNDING_CONTAINER_SELECTOR = [
  'ms-grounding-sources',
  '.grounding-sources',
  '.grounding-attributions',
  '.sources-container',
].join(', ');

const THOUGHT_SELECTOR =
  'ms-thought-chunk, .thought-container, [data-testid*="thought" i], mat-expansion-panel[class*="thought" i]';

const HEADER_ONLY_PLACEHOLDER_RE =
  /^(?:model|user|kullanıcı|assistant|gemini)(?:\s+(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+)?\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?)?$/i;

const TIMESTAMP_PATTERN_RE =
  /\b(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+)?\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?\b/i;

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitAnimationFrame(): Promise<void> {
  if (typeof requestAnimationFrame === 'function') {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }
  return Promise.resolve();
}

function cleanSpaces(text: string): string {
  return text.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
}

function isGenericTitle(candidate: string): boolean {
  const norm = cleanSpaces(candidate).toLowerCase();
  if (!norm) return true;
  return GENERIC_TITLES.has(norm);
}

/**
 * Extracts the fullest, unclipped conversation title across all DOM candidates and document.title.
 */
export function extractTitleFromDom(doc: Document = document): string {
  const selectors = [
    'input[aria-label*="Prompt name" i]',
    'input[aria-label*="title" i]',
    'textarea[aria-label*="Prompt name" i]',
    'h1.prompt-title',
    '[data-testid="prompt-title"]',
    '[data-testid*="prompt-name" i]',
    '[class*="prompt-name" i]',
    'ms-toolbar h1',
    'ms-toolbar [title]',
    'ms-toolbar [contenteditable="true"]',
    'header h1',
    'header [title]',
    '[class*="prompt-title"]',
    '[class*="toolbar-title"]',
    'a[aria-current="page"]',
  ];

  const candidates: string[] = [];
  const addCandidate = (raw?: string | null) => {
    if (!raw) return;
    const cleaned = cleanSpaces(raw).replace(/\s*[-|–|—]\s*Google AI Studio\s*$/i, '').trim();
    if (!isGenericTitle(cleaned) && cleaned.length <= 200) {
      candidates.push(cleaned);
    }
  };

  for (const sel of selectors) {
    doc.querySelectorAll(sel).forEach((el) => {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        addCandidate(el.value);
      } else {
        addCandidate(el.textContent);
      }
      addCandidate(el.getAttribute('title'));
      addCandidate(el.getAttribute('data-full-title'));
      const aria = el.getAttribute('aria-label');
      if (aria && !GENERIC_ARIA_LABELS.test(cleanSpaces(aria))) {
        addCandidate(aria);
      }
    });
  }

  // Also check sidebar links matching the current prompt path (e.g. /prompts/<id>)
  try {
    const pathname = doc.location?.pathname || '';
    if (pathname.includes('/prompts/')) {
      doc.querySelectorAll<HTMLAnchorElement>('a[href*="/prompts/"]').forEach((a) => {
        const href = a.getAttribute('href') || '';
        if (href.includes(pathname)) {
          addCandidate(a.getAttribute('title'));
          addCandidate(a.textContent);
        }
      });
    }
  } catch {
    // ignore
  }

  addCandidate(doc.title);

  if (candidates.length === 0) {
    return 'AI Studio Conversation';
  }

  // Deduplicate while preferring non-ellipsis, longest complete string
  const unique = Array.from(new Set(candidates));
  const nonEllipsis = unique.filter((c) => !/(?:\.\.\.|…)$/.test(c));
  const pool = nonEllipsis.length > 0 ? nonEllipsis : unique;

  pool.sort((a, b) => b.length - a.length);
  return pool[0];
}

function extractSystemInstructionFromDom(doc: Document = document): string | undefined {
  const selectors = [
    'textarea[aria-label*="System instructions" i]',
    'textarea[placeholder*="system instruction" i]',
    'ms-system-instructions textarea',
    '[data-testid="system-instructions"] textarea',
  ];
  for (const sel of selectors) {
    const el = doc.querySelector(sel);
    if (el instanceof HTMLTextAreaElement && el.value.trim()) {
      return el.value.trim();
    }
    if (el && el.textContent?.trim()) {
      return el.textContent.trim();
    }
  }
  return undefined;
}

function collectCleanTextBlocks(el: Element): string {
  const clone = el.cloneNode(true) as Element;
  clone
    .querySelectorAll(
      'mat-icon, .material-symbols-outlined, .material-symbols-rounded, .material-symbols-sharp, .material-icons, .google-symbols, [fonticon], svg'
    )
    .forEach((n) => n.remove());

  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === 3 /* TEXT_NODE */) {
      const txt = cleanSpaces(node.textContent || '');
      if (txt) parts.push(txt);
      return;
    }
    if (node.nodeType !== 1 /* ELEMENT_NODE */) return;
    const childEl = node as Element;
    const isAriaHiddenIcon =
      childEl.getAttribute('aria-hidden') === 'true' && isIconTextNode(childEl);
    if (isAriaHiddenIcon) return;

    for (const child of Array.from(childEl.childNodes)) {
      walk(child);
    }
  };

  walk(clone);
  return parts.join('\n');
}

function stripIconWords(text: string): string {
  return text
    .replace(
      /\b(?:arrow_drop_down|arrow_drop_up|expand_more|expand_less|keyboard_arrow_down|chevron_right|auto_awesome|spark)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalizes messy/glued AI Studio model selector text (e.g.
 * "Gemini 4 Neongemini-4-neonFrontier-level intelligence...") into a clean model string.
 */
export function normalizeModelLabel(rawText: string): string | undefined {
  if (!rawText) return undefined;
  const cleanedLines = rawText
    .replace(/\u00A0/g, ' ')
    .split(/\r?\n/)
    .map((line) => stripIconWords(line))
    .filter(Boolean);

  if (cleanedLines.length === 0) return undefined;
  const joined = cleanedLines.join('\n');

  // Case-sensitive lowercase suffix stops cleanly before glued Capitalized marketing descriptions
  // like "gemini-4-neonFrontier-level..."
  const idRegex = /(?:models\/)?((?:gemini|gemma|learnlm|imagen|veo)-[a-z0-9][a-z0-9._-]*)/;
  const idMatch = idRegex.exec(joined);

  if (idMatch) {
    const modelId = idMatch[1].replace(/[._-]+$/, '');
    const beforeRaw = joined.slice(0, idMatch.index);
    const beforeLines = beforeRaw
      .split(/\r?\n/)
      .map((l) => l.replace(/^model\s*:?\s*/i, '').trim())
      .filter(Boolean);

    const candidateName = beforeLines[beforeLines.length - 1] || '';
    const cleanDisplayName =
      candidateName &&
      candidateName.length >= 2 &&
      candidateName.length <= 48 &&
      /^(?:gemini|gemma|learnlm|imagen|veo)\b/i.test(candidateName) &&
      candidateName.toLowerCase() !== modelId.toLowerCase()
        ? candidateName
        : '';

    return cleanDisplayName ? `${cleanDisplayName} (${modelId})` : modelId;
  }

  // Case-insensitive fallback when the ID itself might be uppercase/mixed-case on its own line
  for (const line of cleanedLines) {
    const standaloneId = line.match(
      /^(?:models\/)?((?:gemini|gemma|learnlm|imagen|veo)-[a-z0-9._-]+)$/i
    );
    if (standaloneId) {
      return standaloneId[1].toLowerCase();
    }
  }

  // Fallback: display name only (e.g., "Gemini 2.5 Pro"), discarding descriptions
  for (const line of cleanedLines) {
    const displayMatch = line.match(
      /^(?:Model\s*:?\s*)?((?:Gemini|Gemma|LearnLM|Imagen|Veo)(?:\s+[A-Za-z0-9.+()-]+){0,5})/i
    );
    if (displayMatch) {
      return displayMatch[1].trim();
    }
  }

  return undefined;
}

export function extractRunSettingsFromDom(doc: Document = document): RunSettings | undefined {
  const settings: RunSettings = {};

  // 1. Prefer structured child elements inside ms-model-selector
  const nameEl = doc.querySelector(
    'ms-model-selector .model-name, ms-model-selector .title, ms-model-selector [data-testid*="model-name"], [data-testid="model-selector"] .model-name, .model-selector-card .name'
  );
  const idEl = doc.querySelector(
    'ms-model-selector .model-id, [data-testid="model-selector"] .model-id, .model-selector-card .model-id'
  );

  if (nameEl || idEl) {
    const combined = [
      nameEl ? collectCleanTextBlocks(nameEl) : '',
      idEl ? collectCleanTextBlocks(idEl) : '',
    ]
      .filter(Boolean)
      .join('\n');
    const normalized = normalizeModelLabel(combined);
    if (normalized) {
      settings.model = normalized;
    }
  }

  // 2. Fallback to full model selector button with child-boundary preservation
  if (!settings.model) {
    const modelSelectors = [
      'ms-model-selector button',
      'ms-model-selector',
      '[data-testid="model-selector"]',
      'button[aria-label*="Model" i]',
      '.model-selector-card',
    ];
    for (const sel of modelSelectors) {
      const el = doc.querySelector(sel);
      if (!el) continue;
      const blocks = collectCleanTextBlocks(el);
      if (blocks && /gemini|gemma|learnlm|imagen|veo/i.test(blocks)) {
        const normalized = normalizeModelLabel(blocks);
        if (normalized) {
          settings.model = normalized;
          break;
        }
      }
    }
  }

  const tempInput = doc.querySelector<HTMLInputElement>(
    'input[aria-label*="Temperature" i], [data-testid="temperature-input"] input'
  );
  if (tempInput?.value && !Number.isNaN(Number(tempInput.value))) {
    settings.temperature = Number(tempInput.value);
  }

  const topPInput = doc.querySelector<HTMLInputElement>(
    'input[aria-label*="Top P" i], [data-testid="top-p-input"] input'
  );
  if (topPInput?.value && !Number.isNaN(Number(topPInput.value))) {
    settings.topP = Number(topPInput.value);
  }

  return Object.keys(settings).length > 0 ? settings : undefined;
}

function isIconTextNode(el: Element): boolean {
  const cls = typeof el.className === 'string' ? el.className.toLowerCase() : '';
  if (/(?:icon|symbol|material|google-symbols)/.test(cls)) return true;
  if (el.hasAttribute('fonticon')) return true;

  const txt = cleanSpaces(el.textContent || '');
  if (!txt) return true;
  if (KNOWN_ICON_LIGATURES.has(txt.toLowerCase())) return true;
  if (/^[a-z]+_[a-z0-9_]+$/.test(txt) && txt.length <= 36) return true;
  return false;
}

function detectTurnRole(turnEl: Element, fallbackIndex: number): MessageRole {
  const attrRole = (
    turnEl.getAttribute('data-turn-role') ||
    turnEl.getAttribute('data-role') ||
    turnEl.querySelector('[data-turn-role]')?.getAttribute('data-turn-role') ||
    ''
  ).toLowerCase();

  if (attrRole.includes('user')) return 'user';
  if (attrRole.includes('model') || attrRole.includes('assistant')) return 'model';

  const cls = `${turnEl.className || ''} ${turnEl.firstElementChild?.className || ''}`.toLowerCase();
  if (cls.includes('user')) return 'user';
  if (cls.includes('model') || cls.includes('assistant')) return 'model';

  const labelEl = turnEl.querySelector('.turn-role, .author-label, .turn-header, .model-turn-header, [aria-label]');
  const label = (labelEl?.textContent || labelEl?.getAttribute('aria-label') || '').trim().toLowerCase();
  if (label.startsWith('user') || label.startsWith('kullanıcı')) return 'user';
  if (label.startsWith('model') || label.startsWith('gemini') || label.startsWith('assistant')) {
    return 'model';
  }

  return fallbackIndex % 2 === 0 ? 'user' : 'model';
}

export function extractTimestampFromTurn(turnEl: Element): string | undefined {
  const timeEl = turnEl.querySelector('time[datetime]');
  const dt = timeEl?.getAttribute('datetime')?.trim();
  if (dt) return dt;

  const headerSelectors = [
    '.turn-timestamp',
    '.timestamp',
    '[data-testid*="timestamp" i]',
    'time',
    '.turn-header',
    '.model-turn-header',
    '.user-turn-header',
    '.author-label',
    '.turn-role',
  ];

  for (const sel of headerSelectors) {
    const nodes = turnEl.querySelectorAll(sel);
    for (const node of Array.from(nodes)) {
      const txt = cleanSpaces(node.textContent || '');
      const match = txt.match(TIMESTAMP_PATTERN_RE);
      if (match) return match[0].trim();
    }
  }

  return undefined;
}

export function isHeaderOnlyPlaceholderText(text: string): boolean {
  const normalized = cleanSpaces(text);
  if (!normalized) return true;
  return HEADER_ONLY_PLACEHOLDER_RE.test(normalized);
}

function extractGroundingSources(clone: Element): Array<{ title: string; url: string }> {
  const sources: Array<{ title: string; url: string }> = [];
  const seenUrls = new Set<string>();

  const containers = clone.querySelectorAll(GROUNDING_CONTAINER_SELECTOR);
  containers.forEach((container) => {
    container.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((anchor) => {
      const href = (anchor.getAttribute('href') || '').trim();
      if (!/^https?:\/\//i.test(href)) return;
      // Skip Google search suggestion chips rather than real grounding sources
      if (/^https?:\/\/(?:www\.)?google\.[a-z.]+\/search\b/i.test(href)) return;
      if (seenUrls.has(href)) return;

      const aClone = anchor.cloneNode(true) as Element;
      aClone
        .querySelectorAll(
          'mat-icon, .material-symbols-outlined, .material-symbols-rounded, .material-symbols-sharp, .material-icons, .google-symbols, [fonticon], svg, span[aria-hidden="true"]'
        )
        .forEach((n) => n.remove());

      let label = cleanSpaces(aClone.textContent || '');
      if (!label || KNOWN_ICON_LIGATURES.has(label.toLowerCase())) {
        try {
          label = new URL(href).hostname.replace(/^www\./, '');
        } catch {
          label = href;
        }
      }

      seenUrls.add(href);
      sources.push({ title: label, url: href });
    });
  });

  return sources;
}

function annotateCodeBlockLanguages(clone: Element): void {
  clone.querySelectorAll('.code-block-header').forEach((header) => {
    const rawHeader = cleanSpaces(header.textContent || '');
    const langCandidate = rawHeader
      .replace(/\b(?:copy|content_copy|code|download|run|play_arrow)\b/gi, '')
      .trim()
      .split(/\s+/)[0];

    if (!langCandidate || !/^[a-zA-Z0-9_+#.-]{1,24}$/.test(langCandidate)) return;

    const parent = header.parentElement;
    const pre =
      header.nextElementSibling?.tagName === 'PRE'
        ? header.nextElementSibling
        : parent?.querySelector('pre');
    if (pre && !pre.getAttribute('data-extracted-lang')) {
      pre.setAttribute('data-extracted-lang', langCandidate.toLowerCase());
    }
  });
}

function wrapInlineSyntax(inner: string, marker: string): string {
  if (!inner.trim()) return inner;
  const leading = inner.match(/^\s*/)?.[0] ?? '';
  const trailing = inner.match(/\s*$/)?.[0] ?? '';
  const core = inner.trim();
  return `${leading}${marker}${core}${marker}${trailing}`;
}

function escapeTableCell(text: string): string {
  return text
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

function renderTableToMarkdown(tableEl: Element): string {
  const rows: string[][] = [];
  let hasHeaderRow = false;

  const trList = Array.from(tableEl.querySelectorAll('tr'));
  for (let r = 0; r < trList.length; r++) {
    const tr = trList[r];
    const cells = Array.from(tr.children).filter(
      (c) => c.tagName === 'TH' || c.tagName === 'TD'
    );
    if (cells.length === 0) continue;
    if (r === 0 && (tr.parentElement?.tagName === 'THEAD' || cells.every((c) => c.tagName === 'TH'))) {
      hasHeaderRow = true;
    }
    rows.push(cells.map((cell) => escapeTableCell(renderNodeToMarkdown(cell, 0))));
  }

  if (rows.length === 0) return '';
  const colCount = Math.max(...rows.map((r) => r.length));
  const padRow = (row: string[]) => {
    const padded = [...row];
    while (padded.length < colCount) padded.push('');
    return `| ${padded.join(' | ')} |`;
  };

  const lines: string[] = [];
  if (hasHeaderRow) {
    lines.push(padRow(rows[0]));
    lines.push(`| ${Array(colCount).fill('---').join(' | ')} |`);
    for (let i = 1; i < rows.length; i++) {
      lines.push(padRow(rows[i]));
    }
  } else {
    lines.push(`| ${Array(colCount).fill('').join(' | ')} |`);
    lines.push(`| ${Array(colCount).fill('---').join(' | ')} |`);
    for (const row of rows) {
      lines.push(padRow(row));
    }
  }

  return `\n\n${lines.join('\n')}\n\n`;
}

function renderListToMarkdown(listEl: Element, depth: number): string {
  const ordered = listEl.tagName === 'OL';
  const startAttr = Number(listEl.getAttribute('start'));
  let itemNum = Number.isFinite(startAttr) && startAttr > 0 ? startAttr : 1;

  const items = Array.from(listEl.children).filter((c) => c.tagName === 'LI');
  const lines: string[] = [];

  for (const li of items) {
    const indent = '  '.repeat(depth);
    const prefix = ordered ? `${itemNum++}. ` : '- ';

    const inlineParts: string[] = [];
    const nestedBlocks: string[] = [];

    for (const child of Array.from(li.childNodes)) {
      if (child.nodeType === 1 && ((child as Element).tagName === 'UL' || (child as Element).tagName === 'OL')) {
        const nested = renderListToMarkdown(child as Element, depth + 1).trimEnd();
        if (nested.trim()) {
          nestedBlocks.push(nested.replace(/^\n+/, ''));
        }
      } else {
        inlineParts.push(renderNodeToMarkdown(child, depth));
      }
    }

    const mainLine = inlineParts
      .join('')
      .replace(/^\n+|\n+$/g, '')
      .replace(/\n{2,}/g, '\n')
      .trim();

    if (mainLine) {
      const subLines = mainLine.split('\n');
      lines.push(`${indent}${prefix}${subLines[0]}`);
      for (let i = 1; i < subLines.length; i++) {
        lines.push(`${indent}  ${subLines[i]}`);
      }
    } else if (nestedBlocks.length > 0) {
      lines.push(`${indent}${prefix}`);
    }

    for (const nb of nestedBlocks) {
      lines.push(nb);
    }
  }

  if (lines.length === 0) return '';
  return depth === 0 ? `\n\n${lines.join('\n')}\n\n` : `\n${lines.join('\n')}\n`;
}

function renderNodeToMarkdown(node: Node, listDepth: number): string {
  if (node.nodeType === 3 /* TEXT_NODE */) {
    const raw = (node.textContent || '').replace(/\u00A0/g, ' ');
    // Collapse source HTML indentation/newlines in normal flow while preserving inter-word spaces
    if (!raw.trim()) {
      return raw.includes(' ') || raw.includes('\n') || raw.includes('\t') ? ' ' : '';
    }
    return raw.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ');
  }

  if (node.nodeType !== 1 /* ELEMENT_NODE */) {
    return '';
  }

  const el = node as Element;
  const tag = el.tagName.toUpperCase();

  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE') {
    return '';
  }

  if (tag === 'BR') {
    return '\n';
  }

  if (tag === 'HR') {
    return '\n\n---\n\n';
  }

  if (tag === 'PRE') {
    const codeEl = el.querySelector('code');
    const langMatch = (codeEl?.className || el.className || '').match(
      /(?:language-|lang-)([a-zA-Z0-9_+#.-]+)/
    );
    const lang = langMatch?.[1] || el.getAttribute('data-extracted-lang') || '';
    const codeText = (codeEl?.textContent ?? el.textContent ?? '')
      .replace(/\u00A0/g, ' ')
      .replace(/\r\n/g, '\n')
      .replace(/^\n+|\n+$/g, '');
    return `\n\n\`\`\`${lang}\n${codeText}\n\`\`\`\n\n`;
  }

  if (tag === 'CODE') {
    const text = (el.textContent || '').replace(/\u00A0/g, ' ').replace(/\r?\n/g, ' ');
    if (!text) return '';
    if (text.includes('`')) {
      return `\`\` ${text} \`\``;
    }
    return `\`${text}\``;
  }

  if (/^H[1-6]$/.test(tag)) {
    const level = Number(tag[1]);
    const inner = renderChildren(el, listDepth).replace(/\s+/g, ' ').trim();
    if (!inner) return '';
    return `\n\n${'#'.repeat(level)} ${inner}\n\n`;
  }

  if (tag === 'P') {
    const inner = renderChildren(el, listDepth).trim();
    if (!inner) return '';
    return `\n\n${inner}\n\n`;
  }

  if (tag === 'BLOCKQUOTE') {
    const inner = renderChildren(el, listDepth).trim();
    if (!inner) return '';
    const quoted = inner
      .split('\n')
      .map((line) => (line.trim() ? `> ${line}` : '>'))
      .join('\n');
    return `\n\n${quoted}\n\n`;
  }

  if (tag === 'UL' || tag === 'OL') {
    return renderListToMarkdown(el, listDepth);
  }

  if (tag === 'TABLE') {
    return renderTableToMarkdown(el);
  }

  if (tag === 'STRONG' || tag === 'B') {
    return wrapInlineSyntax(renderChildren(el, listDepth), '**');
  }

  if (tag === 'EM' || tag === 'I') {
    return wrapInlineSyntax(renderChildren(el, listDepth), '*');
  }

  if (tag === 'DEL' || tag === 'S') {
    return wrapInlineSyntax(renderChildren(el, listDepth), '~~');
  }

  if (tag === 'A') {
    const href = (el.getAttribute('href') || '').trim();
    const label = renderChildren(el, listDepth).replace(/\s+/g, ' ').trim();
    if (!href || !/^https?:\/\//i.test(href)) {
      return label;
    }
    if (!label || label === href) {
      return href;
    }
    return `[${label}](${href})`;
  }

  const inner = renderChildren(el, listDepth);

  // Generic block wrappers get newline separation so adjacent blocks never glue together
  if (
    tag === 'DIV' ||
    tag === 'SECTION' ||
    tag === 'ARTICLE' ||
    tag === 'HEADER' ||
    tag === 'FOOTER' ||
    tag === 'ASIDE' ||
    tag === 'MAIN' ||
    tag === 'FIGURE' ||
    tag === 'FIGCAPTION' ||
    tag === 'MS-TEXT-CHUNK' ||
    tag === 'MS-CODE-BLOCK' ||
    tag === 'MS-PROMPT-CHUNK' ||
    tag === 'MS-CHAT-TURN' ||
    tag === 'MS-THOUGHT-CHUNK'
  ) {
    if (!inner.trim()) return '';
    return `\n${inner.trim()}\n`;
  }

  return inner;
}

function renderChildren(el: Element, listDepth: number): string {
  let out = '';
  for (const child of Array.from(el.childNodes)) {
    out += renderNodeToMarkdown(child, listDepth);
  }
  return out;
}

function normalizeMarkdownPreservingFences(raw: string): string {
  const fences: string[] = [];
  const placeholderPrefix = '\uE000FENCE_';
  const protectedText = raw.replace(/```[^\n]*\n[\s\S]*?```/g, (block) => {
    const idx = fences.length;
    fences.push(block);
    return `\n\n${placeholderPrefix}${idx}\uE001\n\n`;
  });

  let normalized = protectedText
    .replace(/\u00A0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+(?=[#>`]|$)/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  normalized = normalized.replace(/\uE000FENCE_(\d+)\uE001/g, (_m, idxStr) => {
    return fences[Number(idxStr)] ?? '';
  });

  return normalized.replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Recursively converts an AI Studio DOM subtree into clean, structured Markdown,
 * stripping UI chrome, Material Symbols ligatures, grounding chips, and turn headers.
 */
export function domToCleanMarkdown(root: Element): string {
  const clone = root.cloneNode(true) as Element;

  // Capture code block language labels before removing .code-block-header
  annotateCodeBlockLanguages(clone);

  // Extract clean external grounding links before removing grounding UI widgets
  const groundingSources = extractGroundingSources(clone);

  // Remove AI Studio UI chrome, Material icons, and grounding noise
  for (const sel of UI_NOISE_SELECTORS) {
    clone.querySelectorAll(sel).forEach((n) => n.remove());
  }

  // Remove aria-hidden icon spans/italics (e.g., <span aria-hidden="true">language</span>)
  clone.querySelectorAll('span[aria-hidden="true"], i[aria-hidden="true"]').forEach((n) => {
    if (isIconTextNode(n)) {
      n.remove();
    }
  });

  // Remove turn header / role / timestamp metadata nodes so they don't leak into body
  for (const sel of TURN_HEADER_SELECTORS) {
    clone.querySelectorAll(sel).forEach((n) => n.remove());
  }

  let md = normalizeMarkdownPreservingFences(renderNodeToMarkdown(clone, 0));

  // Strip a stray leading standalone "Model 7:40 PM" or "User 19:40" header line if present
  const lines = md.split('\n');
  if (lines.length > 0 && HEADER_ONLY_PLACEHOLDER_RE.test(cleanSpaces(lines[0]))) {
    lines.shift();
    md = lines.join('\n').trim();
  }

  if (groundingSources.length > 0) {
    const sourceLines = groundingSources.map((s) => `- [${s.title}](${s.url})`).join('\n');
    md = md ? `${md}\n\n**Kaynaklar:**\n${sourceLines}` : `**Kaynaklar:**\n${sourceLines}`;
  }

  return md;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function waitForImageReady(img: HTMLImageElement, timeoutMs: number): Promise<void> {
  if (img.complete && img.naturalWidth > 0) return;
  if (!img.src) return;

  try {
    if (typeof img.decode === 'function') {
      await Promise.race([img.decode().catch(() => {}), sleep(timeoutMs)]);
      if (img.complete && img.naturalWidth > 0) return;
    }
  } catch {
    // fallback to event listener
  }

  if (img.complete) return;

  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      img.removeEventListener('load', finish);
      img.removeEventListener('error', finish);
      resolve();
    };
    img.addEventListener('load', finish, { once: true });
    img.addEventListener('error', finish, { once: true });
    setTimeout(finish, timeoutMs);
  });
}

async function blobToNormalizedImage(
  blob: Blob
): Promise<{ mimeType: string; dataBase64: string } | null> {
  const mime = (blob.type || '').toLowerCase();

  // Already PDF-native PNG or JPEG
  if (mime === 'image/png' || mime === 'image/jpeg') {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (bytes.length === 0) return null;
    return { mimeType: mime, dataBase64: uint8ToBase64(bytes) };
  }

  // Convert WebP / GIF / other raster images to PNG via canvas + createImageBitmap
  if (typeof document !== 'undefined' && typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        const dataUrl = canvas.toDataURL('image/png');
        const b64 = dataUrl.split(',')[1];
        if (b64) return { mimeType: 'image/png', dataBase64: b64 };
      } else {
        bitmap.close();
      }
    } catch {
      // Fall through to raw bytes if bitmap conversion unavailable
    }
  }

  if (mime.startsWith('image/')) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (bytes.length > 0) {
      return { mimeType: mime, dataBase64: uint8ToBase64(bytes) };
    }
  }

  return null;
}

async function captureImageToBase64Async(
  img: HTMLImageElement,
  imageTimeoutMs: number
): Promise<{ mimeType: string; dataBase64: string } | null> {
  await waitForImageReady(img, imageTimeoutMs);

  // 1. Inline data URI
  if (img.src.startsWith('data:image/')) {
    const match = img.src.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (match) {
      const mime = match[1].toLowerCase();
      if (mime === 'image/png' || mime === 'image/jpeg') {
        return { mimeType: mime, dataBase64: match[2] };
      }
      // Try converting data:image/webp or data:image/gif via canvas
      try {
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0);
            const pngUrl = canvas.toDataURL('image/png');
            const pngB64 = pngUrl.split(',')[1];
            if (pngB64) return { mimeType: 'image/png', dataBase64: pngB64 };
          }
        }
      } catch {
        // Return original mimeType so PDF exporter can attempt conversion
      }
      return { mimeType: mime, dataBase64: match[2] };
    }
  }

  // 2. Direct Canvas draw (fast path for same-origin / CORS-enabled images)
  try {
    if (img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0);
        const dataUrl = canvas.toDataURL('image/png');
        const base64 = dataUrl.split(',')[1];
        if (base64) return { mimeType: 'image/png', dataBase64: base64 };
      }
    }
  } catch {
    // Tainted canvas (SecurityError on cross-origin images) — fall through to fetch
  }

  // 3. Fetch fallback for blob: URLs or authenticated/CORS-permitted URLs
  if (img.src && /^(?:blob:|https?:)/i.test(img.src) && typeof fetch === 'function') {
    for (const creds of ['include', 'omit'] as const) {
      try {
        const res = await fetch(img.src, { credentials: creds });
        if (!res.ok) continue;
        const blob = await res.blob();
        const normalized = await blobToNormalizedImage(blob);
        if (normalized) return normalized;
      } catch {
        // Try next credential mode or fall back to sourceUrl
      }
    }
  }

  return null;
}

function isUiIconImage(img: HTMLImageElement): boolean {
  if (img.closest('button, mat-icon, .avatar, .user-avatar, .profile-picture, .turn-header, .turn-actions')) {
    return true;
  }
  if (img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
    if (img.naturalWidth < 24 && img.naturalHeight < 24) return true;
  }
  const attrW = Number(img.getAttribute('width'));
  const attrH = Number(img.getAttribute('height'));
  if (attrW > 0 && attrW < 24 && attrH > 0 && attrH < 24) return true;
  return false;
}

async function extractTurnElementAsync(
  turnEl: Element,
  index: number,
  imageTimeoutMs: number
): Promise<ConversationMessage | null> {
  const role = detectTurnRole(turnEl, index);
  const timestamp = extractTimestampFromTurn(turnEl);
  const parts: MessagePart[] = [];

  // 1. Extract thinking / reasoning blocks separately
  const thoughtNodes = turnEl.querySelectorAll(THOUGHT_SELECTOR);
  const seenThoughts = new Set<string>();
  thoughtNodes.forEach((tNode) => {
    const body = tNode.querySelector('.mat-expansion-panel-body, .thought-content') || tNode;
    const txt = domToCleanMarkdown(body);
    if (txt && !isHeaderOnlyPlaceholderText(txt) && !seenThoughts.has(txt)) {
      seenThoughts.add(txt);
      parts.push({ type: 'thought', text: txt });
    }
  });

  // 2. Extract main message text (excluding thought subtrees)
  const mainClone = turnEl.cloneNode(true) as Element;
  mainClone.querySelectorAll(THOUGHT_SELECTOR).forEach((n) => n.remove());

  const contentRoot =
    mainClone.querySelector(
      'ms-text-chunk, .turn-content, .model-prompt-container, .user-prompt-container, ms-cmark-node'
    ) || mainClone;

  const mainText = domToCleanMarkdown(contentRoot);
  if (mainText && !isHeaderOnlyPlaceholderText(mainText)) {
    parts.push({ type: 'text', text: mainText });
  }

  // 3. Extract visible image attachments inside the turn
  const imgs = Array.from(turnEl.querySelectorAll<HTMLImageElement>('img'));
  for (let i = 0; i < imgs.length; i++) {
    const img = imgs[i];
    if (isUiIconImage(img)) continue;
    const captured = await captureImageToBase64Async(img, imageTimeoutMs);
    if (captured) {
      parts.push({
        type: 'attachment',
        mimeType: captured.mimeType,
        name: img.alt || `image-${index + 1}-${i + 1}.png`,
        dataBase64: captured.dataBase64,
      });
    } else if (img.src && /^https?:|^blob:/.test(img.src)) {
      parts.push({
        type: 'attachment',
        mimeType: 'image/png',
        name: img.alt || `image-${index + 1}-${i + 1}`,
        sourceUrl: img.src,
      });
    }
  }

  if (parts.length === 0) return null;

  return {
    id: `dom-msg-${index + 1}`,
    index,
    role,
    parts,
    ...(timestamp ? { timestamp } : {}),
  };
}

/**
 * Finds top-level turn elements without selecting nested descendant containers twice.
 */
export function findTurnElements(doc: Document = document): Element[] {
  const candidates = [
    'ms-chat-turn',
    '[data-turn-role]',
    '.chat-turn-container',
    'ms-prompt-chunk',
  ];
  for (const sel of candidates) {
    const found = Array.from(doc.querySelectorAll(sel));
    if (found.length > 0) {
      // Filter out any element nested inside another matched turn container
      const topLevel = found.filter((el) => !el.parentElement?.closest(sel));
      if (topLevel.length > 0) return topLevel;
    }
  }
  return [];
}

function readExpectedTurnCount(doc: Document = document): number | undefined {
  const railSelectors = [
    'ms-prompt-scrollbar button',
    'ms-prompt-scrollbar [role="button"]',
    '[class*="turn-scrollbar"] button',
    '[class*="prompt-scrollbar"] button',
    '[data-testid="turn-rail"] button',
  ];

  for (const sel of railSelectors) {
    const count = doc.querySelectorAll(sel).length;
    if (count > 0) return count;
  }

  let maxIdx = -1;
  doc.querySelectorAll('[data-turn-index], [data-index]').forEach((el) => {
    const raw = el.getAttribute('data-turn-index') ?? el.getAttribute('data-index');
    if (raw !== null && /^\d+$/.test(raw)) {
      maxIdx = Math.max(maxIdx, Number(raw));
    }
  });

  return maxIdx >= 0 ? maxIdx + 1 : undefined;
}

function isElementScrollable(el: HTMLElement, doc: Document): boolean {
  if (el.scrollHeight <= el.clientHeight + 20) return false;
  if (el === doc.scrollingElement || el === doc.documentElement || el === doc.body) {
    return true;
  }
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    try {
      const overflowY = window.getComputedStyle(el).overflowY;
      if (overflowY === 'hidden' || overflowY === 'clip') {
        return false;
      }
    } catch {
      // ignore
    }
  }
  // Verify scrollTop can actually move on this element
  const orig = el.scrollTop;
  const probe = orig > 0 ? Math.max(0, orig - 1) : 1;
  el.scrollTop = probe;
  const moved = el.scrollTop !== orig;
  el.scrollTop = orig;
  return moved;
}

function findScrollContainer(doc: Document = document): HTMLElement | null {
  // 1. Walk up from the first turn element to find its true scrollable ancestor (most reliable on desktop & mobile)
  const firstTurn = findTurnElements(doc)[0];
  let cursor = firstTurn?.parentElement ?? null;
  while (cursor && cursor !== doc.documentElement) {
    if (isElementScrollable(cursor, doc)) {
      return cursor;
    }
    cursor = cursor.parentElement;
  }

  // 2. Check known AI Studio / Angular CDK scroll containers and their scrollable inner descendants
  const selectors = [
    'ms-autoscroll-container',
    'cdk-virtual-scroll-viewport',
    '.mat-sidenav-content',
    '.chat-container',
    'main [style*="overflow"]',
    'main',
  ];
  for (const sel of selectors) {
    const el = doc.querySelector<HTMLElement>(sel);
    if (!el) continue;
    if (isElementScrollable(el, doc)) return el;
    const innerCandidates = Array.from(el.querySelectorAll<HTMLElement>('div, section, cdk-virtual-scroll-viewport'));
    for (const inner of innerCandidates.slice(0, 40)) {
      if (isElementScrollable(inner, doc)) return inner;
    }
  }

  // 3. Fallback to document scrolling element
  const scrollingEl = doc.scrollingElement as HTMLElement | null;
  if (scrollingEl && scrollingEl.scrollHeight > scrollingEl.clientHeight + 20) {
    return scrollingEl;
  }
  return null;
}

interface CollectedTurnEntry {
  key: string;
  message: ConversationMessage;
  explicitIndex?: number;
  absY?: number;
  seenOrder: number;
  richnessScore: number;
}

function computeRichnessScore(msg: ConversationMessage): number {
  let score = 0;
  for (const p of msg.parts) {
    if (p.type === 'text') score += p.text.length;
    else if (p.type === 'thought') score += p.text.length;
    else if (p.type === 'attachment') score += p.dataBase64 ? 500 : 50;
    else if (p.type === 'code') score += p.code.length;
    else if (p.type === 'code_result') score += p.output.length;
  }
  if (msg.timestamp) score += 10;
  return score;
}

function getExplicitTurnIndex(turnEl: Element): number | undefined {
  const raw =
    turnEl.getAttribute('data-turn-index') ??
    turnEl.getAttribute('data-index') ??
    turnEl.getAttribute('aria-posinset');
  if (raw !== null && /^\d+$/.test(raw.trim())) {
    return Number(raw.trim());
  }
  return undefined;
}

function getTurnAbsoluteY(turnEl: Element, scroller: HTMLElement | null): number | undefined {
  const rect = turnEl.getBoundingClientRect();
  const hasRectGeometry = rect.height > 0 || rect.top !== 0 || rect.bottom !== 0;

  if (scroller) {
    if (hasRectGeometry) {
      const scrollerRect = scroller.getBoundingClientRect();
      return Math.round(rect.top - scrollerRect.top + scroller.scrollTop);
    }
    const htmlEl = turnEl as HTMLElement;
    if (typeof htmlEl.offsetTop === 'number' && htmlEl.offsetTop > 0) {
      return htmlEl.offsetTop;
    }
    return undefined;
  }

  if (hasRectGeometry) {
    return Math.round(rect.top + (typeof window !== 'undefined' ? window.scrollY || 0 : 0));
  }
  const htmlEl = turnEl as HTMLElement;
  if (typeof htmlEl.offsetTop === 'number' && htmlEl.offsetTop > 0) {
    return htmlEl.offsetTop;
  }
  return undefined;
}

function extractMainTextFingerprint(msg: ConversationMessage): string {
  return msg.parts
    .map((p) => (p.type === 'text' || p.type === 'thought' ? p.text : p.type))
    .join('\n')
    .trim();
}

/**
 * Extracts the current Google AI Studio conversation from the DOM, stepping adaptively
 * through virtualized scroll containers so arbitrarily long (65+ turn) conversations are captured in full.
 */
export async function extractConversationFromDom(
  options: DomExtractionOptions = {}
): Promise<ConversationDocument> {
  const autoScroll = options.autoScroll ?? true;
  const maxSteps = options.maxScrollSteps ?? 2000;
  const stepDelayMs = options.stepDelayMs ?? 140;
  const settleDelayMs = options.settleDelayMs ?? 100;
  const timeoutMs = options.timeoutMs ?? 90_000;
  const imageTimeoutMs = options.imageTimeoutMs ?? 800;

  const collected = new Map<string, CollectedTurnEntry>();
  const elementKeyMap = new WeakMap<Element, string>();
  let seenCounter = 0;

  const harvestCurrentView = async (
    scroller: HTMLElement | null
  ): Promise<{ added: number; updated: number }> => {
    const turns = findTurnElements(document);
    let added = 0;
    let updated = 0;

    for (let i = 0; i < turns.length; i++) {
      const turnEl = turns[i];
      const msg = await extractTurnElementAsync(turnEl, i, imageTimeoutMs);
      if (!msg) continue;

      const explicitId =
        turnEl.getAttribute('id') ||
        turnEl.getAttribute('data-turn-id') ||
        turnEl.getAttribute('data-message-id');
      const explicitIndex = getExplicitTurnIndex(turnEl);
      const absY = getTurnAbsoluteY(turnEl, scroller);

      let key = elementKeyMap.get(turnEl);
      if (!key) {
        if (explicitId) {
          key = `id:${explicitId}`;
        } else if (explicitIndex !== undefined) {
          key = `idx:${explicitIndex}:${msg.role}`;
        } else if (absY !== undefined) {
          // Check if an existing entry at essentially the same Y position & role was a lazy placeholder
          let matchedKey: string | undefined;
          const newFp = extractMainTextFingerprint(msg);
          for (const [existingKey, existing] of collected.entries()) {
            if (existing.message.role !== msg.role || existing.absY === undefined) continue;
            if (Math.abs(existing.absY - absY) <= 36) {
              const oldFp = extractMainTextFingerprint(existing.message);
              if (
                oldFp === newFp ||
                newFp.startsWith(oldFp) ||
                oldFp.startsWith(newFp) ||
                Math.abs(existing.absY - absY) <= 12
              ) {
                matchedKey = existingKey;
                break;
              }
            }
          }
          key = matchedKey ?? `pos:${msg.role}:${Math.round(absY / 24)}`;
        } else {
          // Static / non-layout DOM fallback: include DOM order index so repeated short messages
          // (like two "devam et" turns) never collide with each other.
          const fp = extractMainTextFingerprint(msg).slice(0, 80);
          key = `dom:${i}:${msg.role}:${fp}`;
        }
        elementKeyMap.set(turnEl, key);
      }

      const richnessScore = computeRichnessScore(msg);
      const existing = collected.get(key);
      if (!existing) {
        collected.set(key, {
          key,
          message: msg,
          explicitIndex,
          absY,
          seenOrder: seenCounter++,
          richnessScore,
        });
        added++;
      } else if (richnessScore > existing.richnessScore) {
        // Lazy-hydrated replacement: update placeholder in place without creating duplicates
        collected.set(key, {
          ...existing,
          message: msg,
          explicitIndex: explicitIndex ?? existing.explicitIndex,
          absY: absY ?? existing.absY,
          richnessScore,
        });
        updated++;
      }
    }

    return { added, updated };
  };

  const scroller = autoScroll ? findScrollContainer(document) : null;
  if (scroller) {
    const origScrollTop = scroller.scrollTop;
    const startTime = Date.now();
    let expectedTurnCount = readExpectedTurnCount(document);

    scroller.scrollTop = 0;
    scroller.dispatchEvent(new Event('scroll'));
    await waitAnimationFrame();
    await sleep(stepDelayMs);
    await harvestCurrentView(scroller);

    let consecutiveBottomStalls = 0;
    let consecutiveNoMoveStalls = 0;

    for (let step = 0; step < maxSteps; step++) {
      if (Date.now() - startTime > timeoutMs) {
        break;
      }

      const prevScrollTop = scroller.scrollTop;
      const prevScrollHeight = scroller.scrollHeight;
      const clientH = scroller.clientHeight || 600;
      const stepPx = Math.max(240, Math.floor(clientH * 0.65));
      const maxScrollTop = Math.max(0, prevScrollHeight - clientH);
      const targetTop = Math.min(maxScrollTop, prevScrollTop + stepPx);

      scroller.scrollTop = targetTop;
      scroller.dispatchEvent(new Event('scroll'));

      await waitAnimationFrame();
      await sleep(stepDelayMs);

      let { added, updated } = await harvestCurrentView(scroller);

      // Give lazy-hydrated turns an extra moment to finish mounting/rendering
      if (added > 0 || updated > 0) {
        await sleep(settleDelayMs);
        const settled = await harvestCurrentView(scroller);
        added += settled.added;
        updated += settled.updated;
      }

      const latestExpected = readExpectedTurnCount(document);
      if (latestExpected && (!expectedTurnCount || latestExpected > expectedTurnCount)) {
        expectedTurnCount = latestExpected;
      }

      const atBottom = scroller.scrollTop + clientH >= scroller.scrollHeight - 6;
      const heightGrew = scroller.scrollHeight > prevScrollHeight + 2;

      if (atBottom && !heightGrew && added === 0 && updated === 0) {
        consecutiveBottomStalls++;
        const requiredStalls =
          expectedTurnCount && collected.size < expectedTurnCount ? 5 : 3;
        if (consecutiveBottomStalls >= requiredStalls) {
          break;
        }
      } else {
        consecutiveBottomStalls = 0;
      }

      if (Math.abs(scroller.scrollTop - prevScrollTop) < 1 && !heightGrew && added === 0 && updated === 0) {
        consecutiveNoMoveStalls++;
        if (consecutiveNoMoveStalls >= 3) {
          break;
        }
      } else {
        consecutiveNoMoveStalls = 0;
      }
    }

    // Restore user's original scroll position
    scroller.scrollTop = origScrollTop;
  } else {
    await harvestCurrentView(null);
  }

  // Sort collected entries in canonical document order
  const sortedEntries = Array.from(collected.values()).sort((a, b) => {
    if (a.explicitIndex !== undefined && b.explicitIndex !== undefined && a.explicitIndex !== b.explicitIndex) {
      return a.explicitIndex - b.explicitIndex;
    }
    if (a.absY !== undefined && b.absY !== undefined && a.absY !== b.absY) {
      return a.absY - b.absY;
    }
    return a.seenOrder - b.seenOrder;
  });

  // Final safeguard: drop any residual empty/header-only turns
  const messages: ConversationMessage[] = [];
  for (const entry of sortedEntries) {
    const msg = entry.message;
    const hasMeaningfulPart = msg.parts.some((p) => {
      if (p.type === 'text') return !isHeaderOnlyPlaceholderText(p.text);
      if (p.type === 'thought') return p.text.trim().length > 0;
      return true;
    });
    if (!hasMeaningfulPart) continue;

    messages.push({
      ...msg,
      id: `msg-${messages.length + 1}`,
      index: messages.length,
    });
  }

  return {
    schemaVersion: 'aistudio-exporter/v1',
    id: createDocumentId(),
    title: extractTitleFromDom(document),
    source: 'aistudio-live',
    sourceUrl: window.location.href,
    exportedAt: new Date().toISOString(),
    systemInstruction: extractSystemInstructionFromDom(document),
    runSettings: extractRunSettingsFromDom(document),
    messages,
  };
}
