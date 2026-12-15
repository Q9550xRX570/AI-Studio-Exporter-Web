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
  --border: #3c4043;
  --text: #e3e3e3;
  --muted: #9aa0a6;
  --accent: #8ab4f8;
  --accent-soft: rgba(138, 180, 248, 0.14);
  --user-bg: #1e293b;
  --model-bg: #1e1f20;
  --thought-bg: #191c22;
  --thought-border: #3b4252;
  --code-bg: #0f1115;
  --radius: 14px;
  --font-sans: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  --font-mono: ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace;
}
[data-style="aistudio"][data-mode="light"] {
  --bg: #f8fafd;
  --surface: #ffffff;
  --surface-2: #f0f4f9;
  --border: #dadce0;
  --text: #1f1f1f;
  --muted: #5f6368;
  --accent: #1a73e8;
  --accent-soft: rgba(26, 115, 232, 0.1);
  --user-bg: #e8f0fe;
  --model-bg: #ffffff;
  --thought-bg: #f4f6fa;
  --thought-border: #d2dbe8;
  --code-bg: #f1f3f4;
  --radius: 14px;
}
[data-style="antigravity"][data-mode="dark"] {
  --bg: #090b10;
  --surface: #111520;
  --surface-2: #171c2b;
  --border: #252c40;
  --text: #eef2ff;
  --muted: #8b95b3;
  --accent: #6366f1;
  --accent-soft: rgba(99, 102, 241, 0.16);
  --user-bg: #151b2e;
  --model-bg: #0f131f;
  --thought-bg: #0c101b;
  --thought-border: #2e3856;
  --code-bg: #06080d;
  --radius: 10px;
}
[data-style="antigravity"][data-mode="light"] {
  --bg: #f8fafc;
  --surface: #ffffff;
  --surface-2: #f1f5f9;
  --border: #cbd5e1;
  --text: #0f172a;
  --muted: #475569;
  --accent: #4f46e5;
  --accent-soft: rgba(79, 70, 229, 0.1);
  --user-bg: #eef2ff;
  --model-bg: #ffffff;
  --thought-bg: #f8fafc;
  --thought-border: #cbd5e1;
  --code-bg: #f1f5f9;
  --radius: 10px;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font-family: var(--font-sans);
  line-height: 1.6;
}
.topbar {
  position: sticky;
  top: 0;
  z-index: 20;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  padding: 10px 16px;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
}
.title { font-weight: 700; font-size: 15px; margin: 0; }
.controls { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
button, select, input[type="search"] {
  background: var(--surface-2);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 6px 10px;
  font-size: 13px;
  cursor: pointer;
}
button.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); font-weight: 600; }
.container { max-width: 960px; margin: 0 auto; padding: 20px 16px 60px; }
.meta-card, .sys-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 12px 16px;
  margin-bottom: 16px;
  font-size: 13px;
}
.meta-grid { display: flex; flex-wrap: wrap; gap: 10px; color: var(--muted); }
.meta-pill { background: var(--surface-2); border: 1px solid var(--border); border-radius: 999px; padding: 3px 10px; }
.turn {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 16px;
  margin-bottom: 16px;
}
.turn.user { background: var(--user-bg); }
.turn.model { background: var(--model-bg); }
.turn-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
  font-size: 12px;
  color: var(--muted);
}
.role-badge {
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--accent);
}
details.thought {
  background: var(--thought-bg);
  border: 1px solid var(--thought-border);
  border-radius: 10px;
  padding: 8px 12px;
  margin-bottom: 12px;
}
details.thought summary { cursor: pointer; font-weight: 600; font-size: 13px; color: var(--muted); }
.thought-body { margin-top: 8px; white-space: pre-wrap; font-size: 13px; color: var(--muted); }
.msg-text { white-space: pre-wrap; word-break: break-word; }
pre.code-block {
  background: var(--code-bg);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
  overflow-x: auto;
  font-family: var(--font-mono);
  font-size: 13px;
}
.att-img { max-width: 100%; border-radius: 10px; border: 1px solid var(--border); margin: 8px 0; }
.att-chip { display: inline-block; padding: 6px 10px; border-radius: 8px; background: var(--surface-2); border: 1px solid var(--border); font-size: 12px; margin: 4px 0; }
.raw-panel { display: none; }
.raw-panel.visible { display: block; }
.ui-panel.hidden { display: none; }
.raw-pre {
  background: var(--code-bg);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 16px;
  overflow: auto;
  font-family: var(--font-mono);
  font-size: 13px;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 75vh;
}
@media print {
  .topbar { display: none !important; }
  body { background: #ffffff !important; color: #111111 !important; }
  .turn, .meta-card, .sys-card { break-inside: avoid; border-color: #cccccc !important; background: #ffffff !important; }
  details.thought { open: true; }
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

  return `<!doctype html>
<html lang="${options.locale}" data-style="${options.themePreset}" data-mode="${options.colorMode}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(filtered.title)} — AI Studio Exporter</title>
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
