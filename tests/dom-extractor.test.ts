// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  domToCleanMarkdown,
  extractConversationFromDom,
  extractRunSettingsFromDom,
  extractTitleFromDom,
  normalizeModelLabel,
} from '../src/content/dom-extractor';

function clearBody(): void {
  while (document.body.firstChild) {
    document.body.removeChild(document.body.firstChild);
  }
  document.title = '';
}

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string>,
  text?: string
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, v);
    }
  }
  if (text !== undefined) {
    el.textContent = text;
  }
  return el;
}

describe('DOM Extractor v3 (Phase 1)', () => {
  beforeEach(() => {
    clearBody();
  });

  it('picks the full unclipped title over a visually truncated input value', () => {
    const input = createEl('input', { 'aria-label': 'Prompt name' });
    input.value = "Gemini 4 Argon'un (Barium-B) E";
    document.body.appendChild(input);

    document.title = "Gemini 4 Argon'un (Barium-B) Emekliliği - Google AI Studio";

    expect(extractTitleFromDom(document)).toBe("Gemini 4 Argon'un (Barium-B) Emekliliği");
  });

  it('prefers full title attribute over truncated h1 text and ignores generic titles', () => {
    const h1 = createEl(
      'h1',
      {
        class: 'prompt-title',
        title: "Gemini 4 Argon'un (Barium-B) Emekliliği",
      },
      "Gemini 4 Argon'un (Barium-B) E..."
    );
    document.body.appendChild(h1);
    document.title = 'Google AI Studio';

    expect(extractTitleFromDom(document)).toBe("Gemini 4 Argon'un (Barium-B) Emekliliği");
  });

  it('extracts clean model label from glued AI Studio model selector button without marketing description', () => {
    expect(
      normalizeModelLabel(
        'Gemini 4 Neongemini-4-neonFrontier-level intelligence for complex reasoning tasks'
      )
    ).toBe('Gemini 4 Neon (gemini-4-neon)');

    const selector = document.createElement('ms-model-selector');
    const btn = createEl('button');
    btn.appendChild(createEl('span', {}, 'Gemini 4 Neon'));
    btn.appendChild(createEl('span', {}, 'gemini-4-neon'));
    btn.appendChild(
      createEl('span', {}, 'Frontier-level intelligence for complex reasoning and coding')
    );
    btn.appendChild(createEl('span', { class: 'material-symbols-outlined' }, 'arrow_drop_down'));
    selector.appendChild(btn);
    document.body.appendChild(selector);

    const settings = extractRunSettingsFromDom(document);
    expect(settings?.model).toBe('Gemini 4 Neon (gemini-4-neon)');
    expect(settings?.model).not.toContain('Frontier');
    expect(settings?.model).not.toContain('arrow_drop_down');
  });

  it('strips Material Symbols ligatures (language, info) and grounding chips while preserving clean source links', () => {
    const root = createEl('div', { class: 'turn-content' });
    root.appendChild(createEl('p', {}, 'Güncel hava durumu güneşli görünüyor.'));

    const icon1 = createEl('span', { class: 'material-symbols-outlined' }, 'language');
    const icon2 = createEl('span', { class: 'google-symbols' }, 'info');
    const icon3 = createEl('span', { 'aria-hidden': 'true' }, 'language');
    root.append(icon1, icon2, icon3);

    const searchEntry = document.createElement('ms-search-entry-point');
    searchEntry.textContent = 'Google Search Suggestions hava durumu ankara';
    root.appendChild(searchEntry);

    const grounding = document.createElement('ms-grounding-sources');
    const searchChip = createEl('a', { href: 'https://www.google.com/search?q=hava' }, 'hava');
    const realSource = createEl('a', { href: 'https://mgm.gov.tr/tahmin' });
    realSource.appendChild(createEl('span', { class: 'material-symbols-outlined' }, 'language'));
    realSource.appendChild(document.createTextNode('Meteoroloji Genel Müdürlüğü'));
    grounding.append(searchChip, realSource);
    root.appendChild(grounding);

    const md = domToCleanMarkdown(root);
    expect(md).toContain('Güncel hava durumu güneşli görünüyor.');
    expect(md).toContain('**Kaynaklar:**');
    expect(md).toContain('[Meteoroloji Genel Müdürlüğü](https://mgm.gov.tr/tahmin)');
    expect(md).not.toMatch(/\blanguage\b/);
    expect(md).not.toMatch(/\binfo\b/);
    expect(md).not.toContain('Google Search Suggestions');
  });

  it('prevents duplicate MODEL blocks and header-only "Model 7:40 PM" leakage while preserving timestamps', async () => {
    // 1. Header-only placeholder turn (should be skipped completely)
    const ghostTurn = document.createElement('ms-chat-turn');
    ghostTurn.setAttribute('data-turn-role', 'model');
    const ghostHeader = createEl('div', { class: 'model-turn-header' }, 'Model 7:40 PM');
    ghostTurn.appendChild(ghostHeader);

    // 2. Real user turn
    const userTurn = document.createElement('ms-chat-turn');
    userTurn.setAttribute('data-turn-role', 'user');
    userTurn.appendChild(createEl('div', { class: 'turn-header' }, 'User 7:39 PM'));
    const userContent = createEl('div', { class: 'turn-content' });
    userContent.appendChild(createEl('p', {}, 'Merhaba, bana Python özetler misin?'));
    userTurn.appendChild(userContent);

    // 3. Real model turn with nested [data-turn-role] and header timestamp
    const modelTurn = document.createElement('ms-chat-turn');
    modelTurn.setAttribute('data-turn-role', 'model');
    modelTurn.appendChild(createEl('div', { class: 'model-turn-header' }, 'Model 7:40 PM'));
    const nestedInner = document.createElement('ms-chat-turn');
    nestedInner.setAttribute('data-turn-role', 'model');
    const modelContent = createEl('div', { class: 'turn-content' });
    modelContent.appendChild(createEl('p', {}, 'Elbette! Python okunabilir bir dildir.'));
    nestedInner.appendChild(modelContent);
    modelTurn.appendChild(nestedInner);

    document.body.append(userTurn, ghostTurn, modelTurn);

    const doc = await extractConversationFromDom({ autoScroll: false, imageTimeoutMs: 10 });
    expect(doc.messages).toHaveLength(2);
    expect(doc.messages[0].role).toBe('user');
    expect(doc.messages[0].timestamp).toBe('7:39 PM');
    expect(doc.messages[1].role).toBe('model');
    expect(doc.messages[1].timestamp).toBe('7:40 PM');

    const modelText = doc.messages[1].parts.find((p) => p.type === 'text');
    expect(modelText?.type === 'text' ? modelText.text : '').toBe(
      'Elbette! Python okunabilir bir dildir.'
    );
    expect(modelText?.type === 'text' ? modelText.text : '').not.toContain('Model 7:40 PM');
  });

  it('converts DOM block & inline structure into clean separated Markdown without gluing <p> and <h3>', () => {
    const root = createEl('div', { class: 'turn-content' });

    const p1 = createEl('p');
    p1.appendChild(document.createTextNode('Şimdi detaylıca anlatayım:'));
    const h3 = createEl('h3', {}, '1. Bu Bir Test Başlığı');
    const p2 = createEl('p');
    p2.appendChild(document.createTextNode('Metinde '));
    p2.appendChild(createEl('strong', {}, 'kalın'));
    p2.appendChild(document.createTextNode(', '));
    p2.appendChild(createEl('em', {}, 'italik'));
    p2.appendChild(document.createTextNode(' ve '));
    p2.appendChild(createEl('code', {}, 'foo_bar'));
    p2.appendChild(document.createTextNode(' bulunur.'));

    const ul = createEl('ul');
    ul.appendChild(createEl('li', {}, 'Birinci madde'));
    ul.appendChild(createEl('li', {}, 'İkinci madde'));

    const bq = createEl('blockquote');
    bq.appendChild(createEl('p', {}, 'Önemli bir alıntı.'));

    const codeWrap = createEl('div', { class: 'code-wrap' });
    codeWrap.appendChild(createEl('div', { class: 'code-block-header' }, 'python Copy'));
    const pre = createEl('pre');
    const code = createEl('code', { class: 'language-python' }, 'def greet(name):\n    print(name)\n');
    pre.appendChild(code);
    codeWrap.appendChild(pre);

    const table = createEl('table');
    const thead = createEl('thead');
    const hr = createEl('tr');
    hr.append(createEl('th', {}, 'Ad'), createEl('th', {}, 'Değer'));
    thead.appendChild(hr);
    const tbody = createEl('tbody');
    const br = createEl('tr');
    br.append(createEl('td', {}, 'CPU'), createEl('td', {}, 'Q9550'));
    tbody.appendChild(br);
    table.append(thead, tbody);

    root.append(p1, h3, p2, ul, bq, codeWrap, table);

    const md = domToCleanMarkdown(root);
    expect(md).toContain('anlatayım:\n\n### 1. Bu Bir Test Başlığı');
    expect(md).not.toContain('anlatayım:###');
    expect(md).toContain('Metinde **kalın**, *italik* ve `foo_bar` bulunur.');
    expect(md).toContain('- Birinci madde\n- İkinci madde');
    expect(md).toContain('> Önemli bir alıntı.');
    expect(md).toContain('```python\ndef greet(name):\n    print(name)\n```');
    expect(md).toContain('| Ad | Değer |\n| --- | --- |\n| CPU | Q9550 |');
  });

  it('captures all 70/70 turns across a synthetic virtualized scroll container (beyond the old 80-step limit)', async () => {
    const TOTAL_TURNS = 70;
    const TURN_HEIGHT = 900; // 70 * 900 = 63,000px total height (old limit stopped at ~44,800px)
    const VIEWPORT_HEIGHT = 700;

    // Add a turn rail with 70 items for expectedTurnCount verification
    const rail = document.createElement('ms-prompt-scrollbar');
    for (let i = 0; i < TOTAL_TURNS; i++) {
      rail.appendChild(createEl('button', { type: 'button' }, String(i + 1)));
    }
    document.body.appendChild(rail);

    const scroller = document.createElement('ms-autoscroll-container') as HTMLElement;
    document.body.appendChild(scroller);

    let currentScrollTop = 0;
    const renderCounts = new Map<number, number>();

    Object.defineProperty(scroller, 'clientHeight', {
      configurable: true,
      get: () => VIEWPORT_HEIGHT,
    });
    Object.defineProperty(scroller, 'scrollHeight', {
      configurable: true,
      get: () => TOTAL_TURNS * TURN_HEIGHT,
    });
    Object.defineProperty(scroller, 'scrollTop', {
      configurable: true,
      get: () => currentScrollTop,
      set: (val: number) => {
        currentScrollTop = Math.max(0, Math.min(TOTAL_TURNS * TURN_HEIGHT - VIEWPORT_HEIGHT, val));
        renderWindow();
      },
    });
    scroller.getBoundingClientRect = () =>
      ({
        top: 0,
        bottom: VIEWPORT_HEIGHT,
        left: 0,
        right: 800,
        width: 800,
        height: VIEWPORT_HEIGHT,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    const renderWindow = () => {
      while (scroller.firstChild) scroller.removeChild(scroller.firstChild);

      const firstVisible = Math.max(0, Math.floor(currentScrollTop / TURN_HEIGHT) - 1);
      const lastVisible = Math.min(
        TOTAL_TURNS - 1,
        Math.ceil((currentScrollTop + VIEWPORT_HEIGHT) / TURN_HEIGHT) + 1
      );

      for (let i = firstVisible; i <= lastVisible; i++) {
        const seenTimes = (renderCounts.get(i) ?? 0) + 1;
        renderCounts.set(i, seenTimes);

        const role = i % 2 === 0 ? 'user' : 'model';
        const turnEl = document.createElement('ms-chat-turn');
        turnEl.setAttribute('data-turn-role', role);
        // Intentionally omit id/data-turn-id on half of turns to test Y-position + repeated short message tracking!
        if (i % 2 === 0) {
          turnEl.setAttribute('data-turn-index', String(i));
        }

        const header = createEl(
          'div',
          { class: 'turn-header' },
          `${role === 'user' ? 'User' : 'Model'} 8:${String(i % 60).padStart(2, '0')} PM`
        );
        turnEl.appendChild(header);

        const content = createEl('div', { class: 'turn-content' });
        // Test identical short user messages at turn 10 and turn 50 (must NOT collide!)
        if (i === 10 || i === 50) {
          content.appendChild(createEl('p', {}, 'devam et'));
        } else if (i === 15 && seenTimes === 1) {
          // Simulate lazy hydration: first render only has a short prefix, second render has full body
          content.appendChild(createEl('p', {}, 'Yükleniyor...'));
        } else {
          content.appendChild(
            createEl('p', {}, `Tur ${i + 1} mesaj içeriği — sanal kaydırma doğrulaması.`)
          );
        }
        turnEl.appendChild(content);

        const absTop = i * TURN_HEIGHT;
        turnEl.getBoundingClientRect = () =>
          ({
            top: absTop - currentScrollTop,
            bottom: absTop - currentScrollTop + TURN_HEIGHT,
            left: 0,
            right: 800,
            width: 800,
            height: TURN_HEIGHT,
            x: 0,
            y: absTop - currentScrollTop,
            toJSON: () => ({}),
          }) as DOMRect;

        scroller.appendChild(turnEl);
      }
    };

    renderWindow();

    const doc = await extractConversationFromDom({
      autoScroll: true,
      stepDelayMs: 0,
      settleDelayMs: 0,
      imageTimeoutMs: 5,
    });

    expect(doc.messages).toHaveLength(TOTAL_TURNS);
    // Verify order and content across start, middle, repeated short messages, and final turn 70
    const textAt = (idx: number) => {
      const part = doc.messages[idx].parts.find((p) => p.type === 'text');
      return part && part.type === 'text' ? part.text : '';
    };

    expect(textAt(0)).toContain('Tur 1 mesaj içeriği');
    expect(textAt(10)).toBe('devam et');
    expect(textAt(50)).toBe('devam et');
    expect(textAt(28)).toContain('Tur 29 mesaj içeriği');
    expect(textAt(29)).toContain('Tur 30 mesaj içeriği');
    expect(textAt(69)).toContain('Tur 70 mesaj içeriği');
  });

  it('captures inline data-URI and fetch-fallback image attachments', async () => {
    const TINY_PNG_BASE64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const TINY_PNG_BYTES = Uint8Array.from(atob(TINY_PNG_BASE64), (c) => c.charCodeAt(0));

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(TINY_PNG_BYTES, {
        status: 200,
        headers: { 'content-type': 'image/png' },
      })
    );

    const turnEl = document.createElement('ms-chat-turn');
    turnEl.setAttribute('data-turn-role', 'user');
    const content = createEl('div', { class: 'turn-content' });
    content.appendChild(createEl('p', {}, 'Bu ekran görüntüsüne bak:'));

    const img = createEl('img', {
      src: 'https://lh3.googleusercontent.com/test-screenshot.png',
      alt: 'ekran-goruntusu.png',
    });
    Object.defineProperty(img, 'complete', { value: true });
    Object.defineProperty(img, 'naturalWidth', { value: 640 });
    Object.defineProperty(img, 'naturalHeight', { value: 480 });
    content.appendChild(img);
    turnEl.appendChild(content);
    document.body.appendChild(turnEl);

    try {
      const doc = await extractConversationFromDom({ autoScroll: false, imageTimeoutMs: 10 });
      expect(doc.messages).toHaveLength(1);
      const att = doc.messages[0].parts.find((p) => p.type === 'attachment');
      expect(att).toBeDefined();
      if (att && att.type === 'attachment') {
        expect(att.mimeType).toBe('image/png');
        expect(att.dataBase64).toBe(TINY_PNG_BASE64);
      }
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
