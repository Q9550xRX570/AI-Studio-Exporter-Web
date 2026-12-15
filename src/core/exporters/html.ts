import { ConversationDocument, ExportOptions } from '../schema';
import { filterConversation } from './filter';
import { exportAiStudioRawJson, exportCleanJson } from './json';
import { exportMarkdown } from './markdown';
import { exportPlainText } from './text';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForScriptTag(obj: unknown): string {
  return JSON.stringify(obj).replace(/<\/script/gi, '<\\/script');
}

const STANDALONE_CSS = `
:root,
[data-style="aistudio"][data-mode="dark"] {
  --bg: #131314;
  --surface: #1e1f20;
  --surface-2: #282a2c;
  --surface-hover: #333537;
  --border: #3c4043;
  --border-subtle: #2c2e31;
  --text: #e3e3e3;
  --muted: #9aa0a6;
  --accent: #8ab4f8;
  --accent-soft: rgba(138, 180, 248, 0.12);
  --user-bg: #282a2c;
  --user-border: #3c4043;
  --model-bg: #131314;
  --model-border: #2c2e31;
  --thought-bg: #1b1c1d;
  --thought-border: #3c4043;
  --code-bg: #1b1c1d;
  --radius-sm: 8px;
  --radius: 12px;
  --radius-lg: 16px;
  --topbar-height: 52px;
  --chat-max-width: 820px;
  --control-height: 30px;
  --font-sans: 'Google Sans Text', 'Google Sans', 'Plus Jakarta Sans', sans-serif;
  --font-mono: 'Google Sans Mono', 'JetBrains Mono', monospace;
}
[data-style="aistudio"][data-mode="light"] {
  --bg: #ffffff;
  --surface: #f8f9fa;
  --surface-2: #f0f4f9;
  --surface-hover: #e8eef6;
  --border: #c4c7c5;
  --border-subtle: #e3e6ea;
  --text: #1f1f1f;
  --muted: #5f6368;
  --accent: #1a73e8;
  --accent-soft: rgba(26, 115, 232, 0.1);
  --user-bg: #e8eef6;
  --user-border: #e3e6ea;
  --model-bg: #ffffff;
  --model-border: transparent;
  --thought-bg: #f8f9fa;
  --thought-border: #e3e6ea;
  --code-bg: #f8f9fa;
  --radius-sm: 8px;
  --radius: 12px;
  --radius-lg: 16px;
  --topbar-height: 52px;
  --chat-max-width: 840px;
  --control-height: 30px;
}
[data-style="antigravity"][data-mode="dark"] {
  --bg: #0c0c0e;
  --surface: #141417;
  --surface-2: #1a1a1e;
  --surface-hover: #222227;
  --border: #2c2c33;
  --border-subtle: #202026;
  --text: #ececef;
  --muted: #6e6e78;
  --accent: #5b9bff;
  --accent-soft: rgba(91, 155, 255, 0.12);
  --user-bg: #1c1c21;
  --user-border: #202026;
  --model-bg: #141417;
  --model-border: transparent;
  --thought-bg: #111114;
  --thought-border: #202026;
  --code-bg: #0f0f12;
  --radius-sm: 6px;
  --radius: 7px;
  --radius-lg: 12px;
  --topbar-height: 40px;
  --chat-max-width: 770px;
  --control-height: 28px;
}
[data-style="antigravity"][data-mode="light"] {
  --bg: #f1f1f4;
  --surface: #ffffff;
  --surface-2: #e6e6eb;
  --surface-hover: #dedee5;
  --border: #d4d4dc;
  --border-subtle: #e6e6ec;
  --text: #141418;
  --muted: #7a7a86;
  --accent: #2563eb;
  --accent-soft: rgba(37, 99, 235, 0.1);
  --user-bg: #f3f4f7;
  --user-border: #e6e6ec;
  --model-bg: #ffffff;
  --model-border: transparent;
  --thought-bg: #f8f8fa;
  --thought-border: #e6e6ec;
  --code-bg: #f5f5f7;
  --radius-sm: 6px;
  --radius: 7px;
  --radius-lg: 12px;
  --topbar-height: 40px;
  --chat-max-width: 770px;
  --control-height: 28px;
}
*, *::before, *::after { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  max-width: 100%;
  overflow-x: clip;
  background: var(--bg);
  color: var(--text);
  font-family: var(--font-sans);
  font-size: 13.5px;
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
}
.topbar {
  position: sticky;
  top: 0;
  z-index: 20;
  min-height: var(--topbar-height);
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  padding: 6px 14px;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
}
.title { font-weight: 600; font-size: 14px; margin: 0; }
.controls { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
button, select, input[type="search"] {
  background: var(--surface-2);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 0 9px;
  min-height: var(--control-height);
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
}
button:hover, select:hover { background: var(--surface-hover); }
input[type="search"] { background: var(--bg); cursor: text; }
button.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); font-weight: 600; }
.container { max-width: var(--chat-max-width); width: 100%; margin: 0 auto; padding: 20px 16px 64px; overflow-wrap: anywhere; }
.meta-card, .sys-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 12px 14px;
  margin-bottom: 14px;
  font-size: 12.5px;
}
.meta-grid { display: flex; flex-wrap: wrap; gap: 6px; color: var(--muted); }
.meta-pill { background: var(--surface-2); border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 2px 8px; font-size: 11px; }
[data-style="aistudio"] .meta-pill { border-radius: 999px; }
.turn {
  border: 1px solid var(--model-border);
  background: var(--model-bg);
  border-radius: var(--radius-lg);
  padding: 14px 16px;
  margin-bottom: 12px;
  min-width: 0;
  max-width: 100%;
  overflow-wrap: anywhere;
  word-break: break-word;
}
.turn.user { background: var(--user-bg); border-color: var(--user-border); }
.turn-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
  font-size: 11.5px;
  color: var(--muted);
}
.role-badge { font-weight: 600; font-size: 12px; color: var(--text); }
.turn.user .role-badge { color: var(--accent); }
details.thought {
  background: var(--thought-bg);
  border: 1px solid var(--thought-border);
  border-radius: var(--radius);
  padding: 7px 11px;
  margin-bottom: 10px;
}
details.thought summary { cursor: pointer; font-weight: 500; font-size: 12px; color: var(--muted); }
.thought-body { margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--border-subtle); white-space: pre-wrap; font-size: 12.5px; color: var(--muted); }
[data-style="antigravity"] .role-badge,
[data-style="antigravity"] .turn-head,
[data-style="antigravity"] .meta-pill,
[data-style="antigravity"] details.thought summary { font-family: var(--font-mono); }
[data-style="antigravity"] .role-badge { text-transform: uppercase; font-size: 11px; letter-spacing: 0.04em; }
[data-style="antigravity"] details.thought { border-left: 2px solid var(--accent); border-radius: var(--radius-sm); }
[data-style="antigravity"] .turn { padding: 12px 14px; }
.msg-text { white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere; }
pre.code-block {
  background: var(--code-bg);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 10px 12px;
  overflow-x: auto;
  max-width: 100%;
  font-family: var(--font-mono);
  font-size: 12.5px;
}
.att-img { max-width: 100%; border-radius: var(--radius-sm); border: 1px solid var(--border); margin: 8px 0; display: block; }
.att-chip { display: inline-block; padding: 5px 9px; border-radius: var(--radius-sm); background: var(--surface); border: 1px solid var(--border); font-size: 12px; color: var(--muted); margin: 4px 0; }
.raw-panel { display: none; }
.raw-panel.visible { display: block; }
.ui-panel.hidden { display: none; }
.raw-pre {
  background: var(--code-bg);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 14px;
  overflow: auto;
  max-width: 100%;
  font-family: var(--font-mono);
  font-size: 12.5px;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 75vh;
}
@media (max-width: 640px) {
  .topbar { padding: 6px 10px; }
  .container { padding: 14px 12px 56px; }
}
@media print {
  .topbar { display: none !important; }
  body { background: #ffffff !important; color: #111111 !important; }
  .turn, .meta-card, .sys-card { break-inside: avoid; border-color: #cccccc !important; background: #ffffff !important; }
}
`;

/**
 * Generates a 100% offline, self-contained HTML file with:
 * - Embedded canonical JSON for lossless re-import
 * - Arayüzlü (Rich UI) <-> Yazılı (Raw JSON / Clean JSON / Markdown / Plain Text) switcher
 * - 4-theme switcher (Google AI Studio & Google Antigravity × Light/Dark)
 * - Client-side search and collapsible thinking blocks
 */
export function exportSelfContainedHtml(
  doc: ConversationDocument,
  options: ExportOptions
): string {
  const filtered = filterConversation(doc, options);
  const rawViews = {
    rawJson: exportAiStudioRawJson(doc, options),
    cleanJson: exportCleanJson(doc, options),
    markdown: exportMarkdown(doc, options),
    text: exportPlainText(doc, options),
  };

  const isTr = options.locale === 'tr';
  const labels = {
    uiMode: isTr ? 'Arayüzlü' : 'Rich UI',
    textMode: isTr ? 'Yazılı' : 'Raw / Text',
    searchPlaceholder: isTr ? 'Sohbette ara...' : 'Search conversation...',
    toggleThoughts: isTr ? 'Düşünmeleri Aç/Kapat' : 'Toggle Thoughts',
    copyRaw: isTr ? 'Kopyala' : 'Copy',
    copied: isTr ? 'Kopyalandı' : 'Copied',
    systemInstruction: isTr ? 'Sistem Talimatı' : 'System Instruction',
    thinking: isTr ? 'Düşünme Süreci' : 'Thinking Process',
    user: isTr ? 'Kullanıcı' : 'User',
    model: 'Model',
  };

  const embedDoc = { ...filtered, rawOriginal: undefined };

  const titleText =
    options.includeWatermark !== false
      ? `${escapeHtml(filtered.title)} — AI Studio Exporter`
      : escapeHtml(filtered.title);

  return `<!doctype html>
<html lang="${options.locale}" data-style="${options.themePreset}" data-mode="${options.colorMode}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${titleText}</title>
  <style>${STANDALONE_CSS}</style>
</head>
<body>
  <header class="topbar">
    <h1 class="title">${escapeHtml(filtered.title)}</h1>
    <div class="controls">
      <button id="btn-ui" class="active" type="button">${escapeHtml(labels.uiMode)}</button>
      <button id="btn-raw" type="button">${escapeHtml(labels.textMode)}</button>
      <select id="sel-style" aria-label="Theme style">
        <option value="aistudio"${options.themePreset === 'aistudio' ? ' selected' : ''}>AI Studio</option>
        <option value="antigravity"${options.themePreset === 'antigravity' ? ' selected' : ''}>Antigravity</option>
      </select>
      <button id="btn-mode" type="button">${options.colorMode === 'dark' ? '☀️ / 🌙' : '🌙 / ☀️'}</button>
      <input id="search-input" type="search" placeholder="${escapeHtml(labels.searchPlaceholder)}" />
      <button id="btn-thoughts" type="button">${escapeHtml(labels.toggleThoughts)}</button>
    </div>
  </header>

  <main class="container">
    <section id="ui-panel" class="ui-panel"></section>
    <section id="raw-panel" class="raw-panel">
      <div class="controls" style="margin-bottom: 10px;">
        <button data-raw-tab="rawJson" class="active" type="button">Resmi AI Studio JSON</button>
        <button data-raw-tab="cleanJson" type="button">JSON</button>
        <button data-raw-tab="markdown" type="button">Markdown</button>
        <button data-raw-tab="text" type="button">TXT</button>
        <button id="btn-copy-raw" type="button">${escapeHtml(labels.copyRaw)}</button>
      </div>
      <pre id="raw-content" class="raw-pre"></pre>
    </section>
  </main>

  <script type="application/json" id="aistudio-export-data">${safeJsonForScriptTag(embedDoc)}</script>
  <script type="application/json" id="aistudio-raw-views">${safeJsonForScriptTag(rawViews)}</script>
  <script>
  (function() {
    var doc = JSON.parse(document.getElementById('aistudio-export-data').textContent || '{}');
    var rawViews = JSON.parse(document.getElementById('aistudio-raw-views').textContent || '{}');
    var labels = ${safeJsonForScriptTag(labels)};
    var uiPanel = document.getElementById('ui-panel');
    var rawPanel = document.getElementById('raw-panel');
    var rawContent = document.getElementById('raw-content');
    var currentRawTab = 'rawJson';
    var thoughtsExpanded = false;

    function el(tag, cls, text) {
      var node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text !== undefined) node.textContent = text;
      return node;
    }

    function renderTextWithFences(container, text) {
      var parts = text.split(/(\`\`\`[\\s\\S]*?\`\`\`)/g);
      for (var i = 0; i < parts.length; i++) {
        var seg = parts[i];
        if (!seg) continue;
        if (seg.startsWith('\`\`\`') && seg.endsWith('\`\`\`')) {
          var inner = seg.slice(3, -3).replace(/^[a-zA-Z0-9_-]*\\r?\\n/, '');
          container.appendChild(el('pre', 'code-block', inner));
        } else {
          container.appendChild(el('div', 'msg-text', seg));
        }
      }
    }

    function renderUi(query) {
      uiPanel.textContent = '';
      var q = (query || '').trim().toLowerCase();

      if (doc.runSettings) {
        var metaCard = el('div', 'meta-card');
        var grid = el('div', 'meta-grid');
        var rs = doc.runSettings;
        var pairs = [
          ['Model', rs.model],
          ['Temp', rs.temperature],
          ['Top-P', rs.topP],
          ['Top-K', rs.topK],
          ['Max Tokens', rs.maxOutputTokens],
          ['Thinking Budget', rs.thinkingBudget],
          ['Exported', doc.exportedAt]
        ];
        for (var i = 0; i < pairs.length; i++) {
          if (pairs[i][1] !== undefined && pairs[i][1] !== null && pairs[i][1] !== '') {
            grid.appendChild(el('span', 'meta-pill', pairs[i][0] + ': ' + pairs[i][1]));
          }
        }
        if (grid.childNodes.length > 0) {
          metaCard.appendChild(grid);
          uiPanel.appendChild(metaCard);
        }
      }

      if (doc.systemInstruction) {
        var sysCard = el('div', 'sys-card');
        sysCard.appendChild(el('div', 'role-badge', labels.systemInstruction));
        sysCard.appendChild(el('div', 'msg-text', doc.systemInstruction));
        uiPanel.appendChild(sysCard);
      }

      var msgs = doc.messages || [];
      for (var m = 0; m < msgs.length; m++) {
        var msg = msgs[m];
        var combined = (msg.parts || []).map(function(p) { return p.text || p.code || p.output || p.name || ''; }).join(' ').toLowerCase();
        if (q && combined.indexOf(q) === -1) continue;

        var turn = el('article', 'turn ' + (msg.role === 'user' ? 'user' : 'model'));
        var head = el('div', 'turn-head');
        head.appendChild(el('span', 'role-badge', msg.role === 'user' ? labels.user : labels.model));
        var metaBits = [];
        if (msg.timestamp) metaBits.push(msg.timestamp);
        if (msg.tokenCount !== undefined) metaBits.push(msg.tokenCount + ' tokens');
        if (metaBits.length > 0) head.appendChild(el('span', '', metaBits.join(' · ')));
        turn.appendChild(head);

        var parts = msg.parts || [];
        for (var p = 0; p < parts.length; p++) {
          var part = parts[p];
          if (part.type === 'thought') {
            var det = el('details', 'thought');
            if (thoughtsExpanded) det.open = true;
            det.appendChild(el('summary', '', labels.thinking));
            det.appendChild(el('div', 'thought-body', part.text || ''));
            turn.appendChild(det);
          } else if (part.type === 'text') {
            renderTextWithFences(turn, part.text || '');
          } else if (part.type === 'code') {
            turn.appendChild(el('pre', 'code-block', part.code || ''));
          } else if (part.type === 'code_result') {
            turn.appendChild(el('pre', 'code-block', part.output || ''));
          } else if (part.type === 'attachment') {
            if (part.dataBase64 && part.mimeType && part.mimeType.indexOf('image/') === 0) {
              var img = document.createElement('img');
              img.className = 'att-img';
              img.alt = part.name || 'attachment';
              img.src = 'data:' + part.mimeType + ';base64,' + part.dataBase64;
              turn.appendChild(img);
            } else {
              turn.appendChild(el('div', 'att-chip', '📎 ' + (part.name || part.mimeType || 'Attachment')));
            }
          }
        }
        uiPanel.appendChild(turn);
      }
    }

    function renderRaw() {
      rawContent.textContent = rawViews[currentRawTab] || '';
    }

    document.getElementById('btn-ui').addEventListener('click', function() {
      this.classList.add('active');
      document.getElementById('btn-raw').classList.remove('active');
      uiPanel.classList.remove('hidden');
      rawPanel.classList.remove('visible');
    });
    document.getElementById('btn-raw').addEventListener('click', function() {
      this.classList.add('active');
      document.getElementById('btn-ui').classList.remove('active');
      uiPanel.classList.add('hidden');
      rawPanel.classList.add('visible');
      renderRaw();
    });
    document.getElementById('sel-style').addEventListener('change', function(e) {
      document.documentElement.setAttribute('data-style', e.target.value);
    });
    document.getElementById('btn-mode').addEventListener('click', function() {
      var cur = document.documentElement.getAttribute('data-mode');
      document.documentElement.setAttribute('data-mode', cur === 'dark' ? 'light' : 'dark');
    });
    document.getElementById('search-input').addEventListener('input', function(e) {
      renderUi(e.target.value);
    });
    document.getElementById('btn-thoughts').addEventListener('click', function() {
      thoughtsExpanded = !thoughtsExpanded;
      renderUi(document.getElementById('search-input').value);
    });
    var rawTabs = document.querySelectorAll('[data-raw-tab]');
    for (var t = 0; t < rawTabs.length; t++) {
      rawTabs[t].addEventListener('click', function() {
        for (var j = 0; j < rawTabs.length; j++) rawTabs[j].classList.remove('active');
        this.classList.add('active');
        currentRawTab = this.getAttribute('data-raw-tab');
        renderRaw();
      });
    }
    document.getElementById('btn-copy-raw').addEventListener('click', function() {
      var btn = this;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(rawContent.textContent || '').then(function() {
          btn.textContent = labels.copied;
          setTimeout(function() { btn.textContent = labels.copyRaw; }, 1400);
        });
      }
    });

    renderUi('');
  })();
  </script>
</body>
</html>
`;
}
