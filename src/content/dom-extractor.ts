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
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractTitleFromDom(): string {
  const selectors = [
    'input[aria-label*="Prompt name" i]',
    'input[aria-label*="title" i]',
    'h1.prompt-title',
    '[data-testid="prompt-title"]',
    'ms-toolbar h1',
    'header h1',
  ];

  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (!el) continue;
    const val =
      el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
        ? el.value.trim()
        : (el.textContent || '').trim();
    if (val && val.toLowerCase() !== 'google ai studio') {
      return val;
    }
  }

  const docTitle = (document.title || '')
    .replace(/\s*[-|–]\s*Google AI Studio\s*$/i, '')
    .trim();
  return docTitle || 'AI Studio Conversation';
}

function extractSystemInstructionFromDom(): string | undefined {
  const selectors = [
    'textarea[aria-label*="System instructions" i]',
    'textarea[placeholder*="system instruction" i]',
    'ms-system-instructions textarea',
    '[data-testid="system-instructions"] textarea',
  ];
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el instanceof HTMLTextAreaElement && el.value.trim()) {
      return el.value.trim();
    }
    if (el && el.textContent?.trim()) {
      return el.textContent.trim();
    }
  }
  return undefined;
}

function extractRunSettingsFromDom(): RunSettings | undefined {
  const settings: RunSettings = {};

  const modelSelectors = [
    'ms-model-selector button',
    '[data-testid="model-selector"]',
    'button[aria-label*="Model" i]',
    '.model-selector-card .name',
  ];
  for (const sel of modelSelectors) {
    const el = document.querySelector(sel);
    const txt = el?.textContent?.trim();
    if (txt && /gemini|gemma|learnlm|imagen|veo/i.test(txt)) {
      settings.model = txt.replace(/\s+/g, ' ');
      break;
    }
  }

  const tempInput = document.querySelector<HTMLInputElement>(
    'input[aria-label*="Temperature" i], [data-testid="temperature-input"] input'
  );
  if (tempInput?.value && !Number.isNaN(Number(tempInput.value))) {
    settings.temperature = Number(tempInput.value);
  }

  const topPInput = document.querySelector<HTMLInputElement>(
    'input[aria-label*="Top P" i], [data-testid="top-p-input"] input'
  );
  if (topPInput?.value && !Number.isNaN(Number(topPInput.value))) {
    settings.topP = Number(topPInput.value);
  }

  return Object.keys(settings).length > 0 ? settings : undefined;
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

  const labelEl = turnEl.querySelector('.turn-role, .author-label, [aria-label]');
  const label = (labelEl?.textContent || labelEl?.getAttribute('aria-label') || '').toLowerCase();
  if (label.startsWith('user')) return 'user';
  if (label.startsWith('model') || label.startsWith('gemini')) return 'model';

  return fallbackIndex % 2 === 0 ? 'user' : 'model';
}

function htmlNodeToMarkdown(root: Element): string {
  const clone = root.cloneNode(true) as Element;

  // Remove AI Studio UI chrome (edit/copy/thumb/rerun/menu buttons)
  const uiNoiseSelectors = [
    'button',
    'mat-icon',
    '.turn-footer',
    '.turn-actions',
    '.actions-container',
    '.code-block-header',
    'ms-chat-turn-options',
    '[role="toolbar"]',
    'svg',
  ];
  for (const sel of uiNoiseSelectors) {
    clone.querySelectorAll(sel).forEach((n) => n.remove());
  }

  // Convert <pre><code> blocks into fenced markdown
  clone.querySelectorAll('pre').forEach((pre) => {
    const codeEl = pre.querySelector('code');
    const langMatch = (codeEl?.className || pre.className || '').match(/language-([a-zA-Z0-9_+-]+)/);
    const lang = langMatch ? langMatch[1] : '';
    const codeText = (codeEl?.textContent || pre.textContent || '').replace(/\n$/, '');
    const marker = document.createTextNode(`\n\`\`\`${lang}\n${codeText}\n\`\`\`\n`);
    pre.replaceWith(marker);
  });

  // Preserve list items and line breaks cleanly
  clone.querySelectorAll('li').forEach((li) => {
    li.prepend(document.createTextNode('- '));
    li.append(document.createTextNode('\n'));
  });
  clone.querySelectorAll('p, div, h1, h2, h3, h4, h5, h6, br').forEach((el) => {
    if (el.tagName === 'BR') {
      el.replaceWith(document.createTextNode('\n'));
    } else if (/^H[1-6]$/.test(el.tagName)) {
      const level = Number(el.tagName[1]);
      el.prepend(document.createTextNode(`${'#'.repeat(level)} `));
      el.append(document.createTextNode('\n\n'));
    }
  });

  return (clone.textContent || '')
    .replace(/\u00A0/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function captureImageToBase64(img: HTMLImageElement): { mimeType: string; dataBase64: string } | null {
  try {
    if (img.src.startsWith('data:image/')) {
      const match = img.src.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (match) return { mimeType: match[1], dataBase64: match[2] };
    }
    if (!img.complete || img.naturalWidth === 0) return null;
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    const dataUrl = canvas.toDataURL('image/png');
    const base64 = dataUrl.split(',')[1];
    return base64 ? { mimeType: 'image/png', dataBase64: base64 } : null;
  } catch {
    return null;
  }
}

function extractTurnElement(turnEl: Element, index: number): ConversationMessage | null {
  const role = detectTurnRole(turnEl, index);
  const parts: MessagePart[] = [];

  // 1. Extract thinking / reasoning blocks separately
  const thoughtNodes = turnEl.querySelectorAll(
    'ms-thought-chunk, .thought-container, [data-testid*="thought" i], mat-expansion-panel[class*="thought" i]'
  );
  const seenThoughts = new Set<string>();
  thoughtNodes.forEach((tNode) => {
    const body = tNode.querySelector('.mat-expansion-panel-body, .thought-content') || tNode;
    const txt = htmlNodeToMarkdown(body);
    if (txt && !seenThoughts.has(txt)) {
      seenThoughts.add(txt);
      parts.push({ type: 'thought', text: txt });
    }
  });

  // 2. Extract main message text (excluding thought subtrees)
  const mainClone = turnEl.cloneNode(true) as Element;
  mainClone
    .querySelectorAll(
      'ms-thought-chunk, .thought-container, [data-testid*="thought" i], mat-expansion-panel[class*="thought" i]'
    )
    .forEach((n) => n.remove());

  const contentRoot =
    mainClone.querySelector(
      'ms-text-chunk, .turn-content, .model-prompt-container, .user-prompt-container, ms-cmark-node'
    ) || mainClone;

  const mainText = htmlNodeToMarkdown(contentRoot);
  if (mainText) {
    parts.push({ type: 'text', text: mainText });
  }

  // 3. Extract visible image attachments inside the turn
  turnEl.querySelectorAll<HTMLImageElement>('img').forEach((img, i) => {
    if (img.naturalWidth < 24 && img.naturalHeight < 24) return; // Skip tiny UI avatars/icons
    const captured = captureImageToBase64(img);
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
  });

  if (parts.length === 0) return null;

  return {
    id: `dom-msg-${index + 1}`,
    index,
    role,
    parts,
  };
}

function findTurnElements(): Element[] {
  const candidates = [
    'ms-chat-turn',
    '[data-turn-role]',
    '.chat-turn-container',
    'ms-prompt-chunk',
  ];
  for (const sel of candidates) {
    const found = Array.from(document.querySelectorAll(sel));
    if (found.length > 0) return found;
  }
  return [];
}

function findScrollContainer(): HTMLElement | null {
  const selectors = [
    'ms-autoscroll-container',
    '.chat-container',
    'main [style*="overflow"]',
    'main',
  ];
  for (const sel of selectors) {
    const el = document.querySelector<HTMLElement>(sel);
    if (el && el.scrollHeight > el.clientHeight + 40) {
      return el;
    }
  }
  return document.scrollingElement as HTMLElement | null;
}

/**
 * Extracts the current Google AI Studio conversation from the DOM, stepping through
 * virtualized scroll containers if needed so long conversations are captured in full.
 */
export async function extractConversationFromDom(
  options: DomExtractionOptions = {}
): Promise<ConversationDocument> {
  const autoScroll = options.autoScroll ?? true;
  const maxSteps = options.maxScrollSteps ?? 80;
  const collected = new Map<string, ConversationMessage>();

  const harvestCurrentView = () => {
    const turns = findTurnElements();
    for (let i = 0; i < turns.length; i++) {
      const turnEl = turns[i];
      const stableKey =
        turnEl.getAttribute('id') ||
        turnEl.getAttribute('data-turn-id') ||
        `${detectTurnRole(turnEl, i)}::${(turnEl.textContent || '').trim().slice(0, 120)}`;
      if (collected.has(stableKey)) continue;
      const msg = extractTurnElement(turnEl, collected.size);
      if (msg) {
        collected.set(stableKey, msg);
      }
    }
  };

  const scroller = autoScroll ? findScrollContainer() : null;
  if (scroller) {
    const origScrollTop = scroller.scrollTop;
    scroller.scrollTop = 0;
    await sleep(120);
    harvestCurrentView();

    const stepPx = Math.max(300, Math.floor(scroller.clientHeight * 0.75));
    let lastTop = -1;
    for (let step = 0; step < maxSteps; step++) {
      const nextTop = Math.min(scroller.scrollHeight, scroller.scrollTop + stepPx);
      if (nextTop === lastTop || scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4) {
        break;
      }
      lastTop = nextTop;
      scroller.scrollTop = nextTop;
      await sleep(90);
      harvestCurrentView();
    }

    // Restore user's original scroll position
    scroller.scrollTop = origScrollTop;
  } else {
    harvestCurrentView();
  }

  const messages = Array.from(collected.values()).map((m, i) => ({
    ...m,
    id: `msg-${i + 1}`,
    index: i,
  }));

  return {
    schemaVersion: 'aistudio-exporter/v1',
    id: createDocumentId(),
    title: extractTitleFromDom(),
    source: 'aistudio-live',
    sourceUrl: window.location.href,
    exportedAt: new Date().toISOString(),
    systemInstruction: extractSystemInstructionFromDom(),
    runSettings: extractRunSettingsFromDom(),
    messages,
  };
}
