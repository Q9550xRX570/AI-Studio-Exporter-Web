/**
 * Passive page-context observer running in MAIN world on https://aistudio.google.com/*.
 * Observes conversation JSON payloads (Drive file loads / MakerSuite RPC responses — including
 * text, json, arraybuffer, and blob responses) AND supports read-only live Angular state
 * inspection without modifying or blocking any host app behavior.
 */

const BRIDGE_SOURCE = 'AI_STUDIO_EXPORTER_BRIDGE';
const MAX_SCAN_BYTES = 15 * 1024 * 1024; // 15 MB safety ceiling

interface NormalizedChunk {
  role: 'user' | 'model' | 'system';
  text?: string;
  isThought?: boolean;
  tokenCount?: number;
  createTime?: string;
  parts?: Array<Record<string, unknown>>;
  driveImage?: { id?: string; mimeType?: string; name?: string };
  driveDocument?: { id?: string; mimeType?: string; name?: string };
  inlineImage?: { mimeType?: string; data?: string; name?: string };
  inlineFile?: { mimeType?: string; data?: string; name?: string };
}

export function stripXssiPrefix(text: string): string {
  return text.replace(/^\)\]\}'\s*\n?/, '').trim();
}

function getChunkCount(payload: Record<string, unknown> | null): number {
  if (!payload || typeof payload !== 'object') return 0;
  const cp = payload.chunkedPrompt as Record<string, unknown> | undefined;
  if (!cp || !Array.isArray(cp.chunks)) return 0;
  return cp.chunks.length;
}

function tryParseJsonString(val: string): unknown | undefined {
  if (val.length < 2 || val.length > MAX_SCAN_BYTES) return undefined;
  const cleaned = stripXssiPrefix(val);
  const first = cleaned[0];
  if (first !== '{' && first !== '[') return undefined;
  try {
    return JSON.parse(cleaned);
  } catch {
    return undefined;
  }
}

/**
 * Recursively searches parsed JSON (including nested stringified JSON inside RPC envelopes)
 * for a canonical Google AI Studio payload containing `chunkedPrompt.chunks`.
 */
export function findConversationPayload(
  node: unknown,
  depth = 0,
  visited?: WeakSet<object>
): Record<string, unknown> | null {
  if (depth > 10 || !node || typeof node !== 'object') return null;

  const seen = visited ?? new WeakSet<object>();
  if (seen.has(node as object)) return null;
  seen.add(node as object);

  let best: Record<string, unknown> | null = null;
  const consider = (candidate: Record<string, unknown> | null) => {
    if (candidate && getChunkCount(candidate) > getChunkCount(best)) {
      best = candidate;
    } else if (candidate && !best) {
      best = candidate;
    }
  };

  if (!Array.isArray(node)) {
    const rec = node as Record<string, unknown>;
    if (
      rec.chunkedPrompt &&
      typeof rec.chunkedPrompt === 'object' &&
      Array.isArray((rec.chunkedPrompt as Record<string, unknown>).chunks)
    ) {
      consider(rec);
      if (getChunkCount(best) > 0) return best;
    }

    for (const val of Object.values(rec)) {
      if (val && typeof val === 'object') {
        consider(findConversationPayload(val, depth + 1, seen));
      } else if (typeof val === 'string' && val.includes('chunkedPrompt') && val.length < MAX_SCAN_BYTES) {
        const parsed = tryParseJsonString(val);
        if (parsed !== undefined) {
          consider(findConversationPayload(parsed, depth + 1, seen));
        }
      }
    }
  } else {
    const limit = Math.min(node.length, 250);
    for (let i = 0; i < limit; i++) {
      const item = node[i];
      if (item && typeof item === 'object') {
        consider(findConversationPayload(item, depth + 1, seen));
      } else if (
        typeof item === 'string' &&
        (item.includes('chunkedPrompt') || item.includes('"chunks"') || item.includes('"role"')) &&
        item.length < MAX_SCAN_BYTES
      ) {
        const parsed = tryParseJsonString(item);
        if (parsed !== undefined) {
          consider(findConversationPayload(parsed, depth + 1, seen));
        }
      }
    }
  }

  return best;
}

function isObjectChunkArray(arr: unknown[]): NormalizedChunk[] | null {
  if (arr.length === 0 || arr.length > 5000) return null;
  const chunks: NormalizedChunk[] = [];
  let validCount = 0;

  for (const item of arr) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const roleRaw = typeof rec.role === 'string' ? rec.role.toLowerCase() : '';
    if (roleRaw !== 'user' && roleRaw !== 'model' && roleRaw !== 'system') continue;

    const text = typeof rec.text === 'string' ? rec.text : undefined;
    const parts = Array.isArray(rec.parts)
      ? (rec.parts.filter((p) => p && typeof p === 'object') as Array<Record<string, unknown>>)
      : undefined;

    const hasContent =
      (text !== undefined && text.length > 0) ||
      (parts !== undefined && parts.length > 0) ||
      Boolean(rec.driveImage || rec.driveDocument || rec.inlineImage || rec.inlineFile);

    if (!hasContent) continue;
    validCount++;
    chunks.push({
      role: roleRaw as 'user' | 'model' | 'system',
      ...(text !== undefined ? { text } : {}),
      ...(parts ? { parts } : {}),
      ...(typeof rec.isThought === 'boolean' ? { isThought: rec.isThought } : {}),
      ...(typeof rec.tokenCount === 'number' ? { tokenCount: rec.tokenCount } : {}),
      ...(typeof rec.createTime === 'string' ? { createTime: rec.createTime } : {}),
      ...(rec.driveImage && typeof rec.driveImage === 'object'
        ? { driveImage: rec.driveImage as NormalizedChunk['driveImage'] }
        : {}),
      ...(rec.driveDocument && typeof rec.driveDocument === 'object'
        ? { driveDocument: rec.driveDocument as NormalizedChunk['driveDocument'] }
        : {}),
      ...(rec.inlineImage && typeof rec.inlineImage === 'object'
        ? { inlineImage: rec.inlineImage as NormalizedChunk['inlineImage'] }
        : {}),
      ...(rec.inlineFile && typeof rec.inlineFile === 'object'
        ? { inlineFile: rec.inlineFile as NormalizedChunk['inlineFile'] }
        : {}),
    });
  }

  if (validCount === 0 || validCount < Math.ceil(arr.length * 0.5)) {
    return null;
  }
  return chunks;
}

function parsePositionalChunkTuple(item: unknown[]): NormalizedChunk | null {
  if (item.length < 2 || item.length > 60) return null;

  let roleIdx = -1;
  let role: 'user' | 'model' | 'system' | null = null;
  for (let i = 0; i < item.length; i++) {
    const val = item[i];
    if (typeof val === 'string') {
      const lower = val.toLowerCase();
      if (lower === 'user' || lower === 'model') {
        role = lower;
        roleIdx = i;
        break;
      }
    }
  }
  if (!role) return null;

  // Primary text slot in MakerSuite positional PromptChunk protobuf is index 0
  let text: string | undefined;
  if (typeof item[0] === 'string' && roleIdx !== 0 && item[0].trim().length > 0) {
    text = item[0];
  } else {
    // Check other string slots (excluding role slot, model IDs, and bare URLs)
    for (let i = 0; i < item.length; i++) {
      if (i === roleIdx) continue;
      const val = item[i];
      if (
        typeof val === 'string' &&
        val.trim().length > 0 &&
        !/^(?:models\/)?(?:gemini|gemma|learnlm|imagen|veo)-[a-z0-9._-]+$/i.test(val) &&
        !/^https?:\/\/\S+$/i.test(val)
      ) {
        if (!text || val.length > text.length) {
          text = val;
        }
      }
    }
  }

  // Extract text from nested positional parts array (e.g., [[["part text"], ...]]) if top-level text absent
  if (!text) {
    for (let i = 0; i < item.length; i++) {
      const val = item[i];
      if (!Array.isArray(val) || val.length === 0) continue;
      const partTexts: string[] = [];
      for (const sub of val) {
        if (typeof sub === 'string' && sub.trim()) {
          partTexts.push(sub);
        } else if (Array.isArray(sub) && typeof sub[0] === 'string' && sub[0].trim()) {
          partTexts.push(sub[0]);
        }
      }
      if (partTexts.length > 0) {
        text = partTexts.join('\n');
        break;
      }
    }
  }

  if (!text) return null;

  // Detect thought flag (canonical MakerSuite protobuf slot 19, or boolean right after role in compact tuples)
  const isThought =
    item[19] === true ||
    (roleIdx >= 0 && item[roleIdx + 1] === true && item.length <= roleIdx + 3);

  // Detect optional tokenCount (canonical slot 13 or positive int after role)
  let tokenCount: number | undefined;
  if (typeof item[13] === 'number' && Number.isInteger(item[13]) && item[13] > 0) {
    tokenCount = item[13];
  }

  // Detect optional ISO timestamp anywhere in tuple
  let createTime: string | undefined;
  for (const val of item) {
    if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(val)) {
      createTime = val;
      break;
    }
  }

  return {
    role,
    text,
    ...(isThought ? { isThought: true } : {}),
    ...(tokenCount !== undefined ? { tokenCount } : {}),
    ...(createTime ? { createTime } : {}),
  };
}

function findPositionalChunkArray(node: unknown, depth = 0): NormalizedChunk[] | null {
  if (depth > 10 || !node || typeof node !== 'object') return null;

  let best: NormalizedChunk[] | null = null;
  const consider = (candidate: NormalizedChunk[] | null) => {
    if (candidate && (!best || candidate.length > best.length)) {
      best = candidate;
    }
  };

  if (Array.isArray(node)) {
    // Check if this array is an object-style chunks/contents list
    consider(isObjectChunkArray(node));

    // Check if this array is a positional protobuf tuple list
    if (node.length >= 1 && node.length <= 5000 && node.every((x) => Array.isArray(x) || x === null)) {
      const parsedTuples: NormalizedChunk[] = [];
      let nonNullCount = 0;
      for (const item of node) {
        if (!Array.isArray(item)) continue;
        nonNullCount++;
        const chunk = parsePositionalChunkTuple(item);
        if (chunk) parsedTuples.push(chunk);
      }
      if (
        parsedTuples.length > 0 &&
        nonNullCount > 0 &&
        parsedTuples.length >= Math.ceil(nonNullCount * 0.6)
      ) {
        consider(parsedTuples);
      }
    }

    // Recurse into elements (including nested JSON strings inside RPC arrays)
    const limit = Math.min(node.length, 200);
    for (let i = 0; i < limit; i++) {
      const item = node[i];
      if (item && typeof item === 'object') {
        consider(findPositionalChunkArray(item, depth + 1));
      } else if (typeof item === 'string' && item.length > 20 && item.length < MAX_SCAN_BYTES) {
        const inner = tryParseJsonString(item);
        if (inner !== undefined) {
          consider(findPositionalChunkArray(inner, depth + 1));
        }
      }
    }
  } else {
    const rec = node as Record<string, unknown>;
    for (const val of Object.values(rec)) {
      if (val && typeof val === 'object') {
        consider(findPositionalChunkArray(val, depth + 1));
      } else if (typeof val === 'string' && val.length > 20 && val.length < MAX_SCAN_BYTES) {
        const inner = tryParseJsonString(val);
        if (inner !== undefined) {
          consider(findPositionalChunkArray(inner, depth + 1));
        }
      }
    }
  }

  return best;
}

function findModelIdInTree(node: unknown, depth = 0): string | undefined {
  if (depth > 8 || node === null || node === undefined) return undefined;
  if (typeof node === 'string') {
    const match = node.match(/^((?:models\/)?(?:gemini|gemma|learnlm|imagen|veo)-[a-z0-9._-]+)$/i);
    return match ? match[1] : undefined;
  }
  if (typeof node !== 'object') return undefined;

  if (Array.isArray(node)) {
    const limit = Math.min(node.length, 100);
    for (let i = 0; i < limit; i++) {
      const found = findModelIdInTree(node[i], depth + 1);
      if (found) return found;
    }
  } else {
    for (const val of Object.values(node as Record<string, unknown>)) {
      const found = findModelIdInTree(val, depth + 1);
      if (found) return found;
    }
  }
  return undefined;
}

/**
 * Decodes both canonical Drive `chunkedPrompt` objects and positional JSON-protobuf
 * MakerSuite / Drive `ResolveDriveResource` / `clients6.google.com` RPC payloads.
 */
export function extractMakerSuiteRpcPayload(parsed: unknown): Record<string, unknown> | null {
  // 1. Canonical Drive JSON object (including nested inside JSON string values)
  const classic = findConversationPayload(parsed);
  if (classic && getChunkCount(classic) > 0) {
    return classic;
  }

  // 2. Positional JSON-protobuf RPC arrays or Gemini `contents` object arrays
  const chunks = findPositionalChunkArray(parsed);
  if (!chunks || chunks.length === 0) {
    return classic; // Return classic even if empty only if nothing else found
  }

  const model = findModelIdInTree(parsed);
  const normalized: Record<string, unknown> = {
    runSettings: model ? { model } : {},
    chunkedPrompt: {
      chunks,
    },
  };

  return normalized;
}

/**
 * Parses a raw response text (with optional XSSI `)]}'` prefix) into a canonical
 * RawAiStudioFile-compatible payload if it contains a conversation.
 */
export function extractPayloadFromText(text: string): Record<string, unknown> | null {
  if (!text || text.length > MAX_SCAN_BYTES) return null;

  // Quick fast-path reject for obviously unrelated responses
  const mightContainChat =
    text.includes('chunkedPrompt') ||
    text.includes('"model"') ||
    text.includes('"user"') ||
    text.includes('\\"chunkedPrompt\\"') ||
    text.includes('\\"model\\"');
  if (!mightContainChat) return null;

  const cleaned = stripXssiPrefix(text);
  const first = cleaned[0];
  if (first !== '{' && first !== '[') return null;

  try {
    const parsed = JSON.parse(cleaned);
    const payload = extractMakerSuiteRpcPayload(parsed);
    return payload && getChunkCount(payload) > 0 ? payload : null;
  } catch {
    return null;
  }
}

function postCapturedPayload(
  payload: Record<string, unknown>,
  requestUrl: string,
  captureOrigin: 'network' | 'angular-state'
): void {
  if (typeof window === 'undefined' || typeof window.postMessage !== 'function') return;
  window.postMessage(
    {
      source: BRIDGE_SOURCE,
      type: 'CAPTURED_RAW',
      captureOrigin,
      payload,
      requestUrl,
      pageUrl: window.location.href,
      capturedAt: Date.now(),
    },
    window.location.origin
  );
}

function inspectResponseText(text: string, requestUrl: string): void {
  const payload = extractPayloadFromText(text);
  if (payload) {
    postCapturedPayload(payload, requestUrl, 'network');
  }
}

function inspectResponseBuffer(buffer: ArrayBuffer, requestUrl: string): void {
  if (!buffer || buffer.byteLength === 0 || buffer.byteLength > MAX_SCAN_BYTES) return;
  try {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(buffer));
    inspectResponseText(text, requestUrl);
  } catch {
    // Ignore binary non-text buffers
  }
}

/**
 * Read-only live Angular component/service state inspector (`window.ng.getComponent` and
 * Ivy `__ngContext__`). Allows hybrid direct-data capture even if the tab was opened
 * before the extension installed or loaded.
 */
export function extractAngularConversationState(
  doc: Document = document,
  win: Window = window
): Record<string, unknown> | null {
  const roots: unknown[] = [];
  const winAny = win as unknown as {
    ng?: {
      getComponent?: (el: Element) => unknown;
      getOwningComponent?: (el: Element) => unknown;
    };
  };

  const selectors = [
    'ms-chat-session',
    'ms-prompt-renderer',
    'ms-autoscroll-container',
    'ms-app',
    'ms-chat-turn',
    'main',
  ];

  for (const sel of selectors) {
    const el = doc.querySelector(sel);
    if (!el) continue;

    if (typeof winAny.ng?.getComponent === 'function') {
      try {
        const comp = winAny.ng.getComponent(el);
        if (comp && typeof comp === 'object') roots.push(comp);
      } catch {
        // ignore
      }
    }
    if (typeof winAny.ng?.getOwningComponent === 'function') {
      try {
        const comp = winAny.ng.getOwningComponent(el);
        if (comp && typeof comp === 'object') roots.push(comp);
      } catch {
        // ignore
      }
    }

    const ngCtx = (el as unknown as { __ngContext__?: unknown }).__ngContext__;
    if (Array.isArray(ngCtx)) {
      for (let i = 0; i < Math.min(ngCtx.length, 60); i++) {
        const entry = ngCtx[i];
        if (entry && typeof entry === 'object' && !(entry instanceof Node) && entry !== win) {
          roots.push(entry);
        }
      }
    } else if (ngCtx && typeof ngCtx === 'object') {
      roots.push(ngCtx);
    }
  }

  if (roots.length === 0) return null;

  const visited = new WeakSet<object>();
  let visitedNodes = 0;
  const MAX_VISITED_NODES = 400;
  let best: Record<string, unknown> | null = null;

  const consider = (candidate: Record<string, unknown> | null) => {
    if (candidate && getChunkCount(candidate) > getChunkCount(best)) {
      best = candidate;
    }
  };

  const scan = (obj: unknown, depth: number) => {
    if (depth > 6 || visitedNodes >= MAX_VISITED_NODES || !obj || typeof obj !== 'object') return;
    if (obj instanceof Node || obj === win || obj === doc) return;
    if (visited.has(obj as object)) return;
    visited.add(obj as object);
    visitedNodes++;

    if (Array.isArray(obj)) {
      const objChunks = isObjectChunkArray(obj);
      if (objChunks && objChunks.length > 0) {
        consider({ chunkedPrompt: { chunks: objChunks } });
        return;
      }
      for (let i = 0; i < Math.min(obj.length, 40); i++) {
        scan(obj[i], depth + 1);
      }
      return;
    }

    const rec = obj as Record<string, unknown>;
    if (
      rec.chunkedPrompt &&
      typeof rec.chunkedPrompt === 'object' &&
      Array.isArray((rec.chunkedPrompt as Record<string, unknown>).chunks)
    ) {
      consider(rec);
      return;
    }

    // Prioritize likely Angular state property names first
    let keys: string[];
    try {
      keys = Object.keys(rec);
    } catch {
      return;
    }

    const priority = keys.filter((k) =>
      /prompt|chunk|turn|message|chat|session|state|store|model|data|conversation/i.test(k)
    );
    const rest = keys.filter((k) => !priority.includes(k)).slice(0, 25);

    for (const k of [...priority, ...rest]) {
      if (visitedNodes >= MAX_VISITED_NODES) break;
      let val: unknown;
      try {
        val = rec[k];
      } catch {
        continue;
      }
      if (!val || typeof val !== 'object') continue;
      if (val instanceof Node || val === win || val === doc) continue;
      scan(val, depth + 1);
    }
  };

  for (const root of roots) {
    scan(root, 0);
  }

  return best && getChunkCount(best) > 0 ? best : null;
}

function shouldInspectUrlOrType(reqUrl: string, contentType: string): boolean {
  const ct = contentType.toLowerCase();
  if (
    ct.includes('json') ||
    ct.includes('text/plain') ||
    ct.includes('javascript') ||
    ct.includes('octet-stream')
  ) {
    return true;
  }
  return (
    reqUrl.includes('googleapis.com') ||
    reqUrl.includes('aistudio.google.com') ||
    reqUrl.includes('clients6.google.com') ||
    reqUrl.includes('makersuite')
  );
}

export function installObservers(): void {
  if (typeof window === 'undefined') return;
  const flag = '__AI_STUDIO_EXPORTER_BRIDGE_INSTALLED__';
  const win = window as unknown as Record<string, unknown>;
  if (win[flag]) return;
  win[flag] = true;

  // 1. Passive fetch wrapper (supports JSON, text, arraybuffer, and Drive v3 raw streams)
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function patchedFetch(input: RequestInfo | URL, init?: RequestInit) {
      const reqUrl =
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const promise = origFetch.call(this, input, init);
      promise
        .then((response) => {
          try {
            if (!response || !response.ok) return;
            const lenHeader = Number(response.headers.get('content-length') || '0');
            if (lenHeader > MAX_SCAN_BYTES) return;
            const ct = response.headers.get('content-type') || '';
            if (shouldInspectUrlOrType(reqUrl, ct)) {
              response
                .clone()
                .arrayBuffer()
                .then((buf) => inspectResponseBuffer(buf, reqUrl))
                .catch(() => {});
            }
          } catch {
            // Never interfere with host app
          }
        })
        .catch(() => {});
      return promise;
    };
  }

  // 2. Passive XMLHttpRequest wrapper (supports text, json, arraybuffer, and blob)
  if (typeof XMLHttpRequest !== 'undefined' && XMLHttpRequest.prototype) {
    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function patchedOpen(
      method: string,
      url: string | URL,
      async?: boolean,
      username?: string | null,
      password?: string | null
    ) {
      (this as XMLHttpRequest & { __expUrl?: string }).__expUrl = String(url);
      return origOpen.call(this, method, url, async ?? true, username, password);
    };

    XMLHttpRequest.prototype.send = function patchedSend(
      body?: Document | XMLHttpRequestBodyInit | null
    ) {
      this.addEventListener('load', () => {
        try {
          if (this.status < 200 || this.status >= 300) return;
          const url = (this as XMLHttpRequest & { __expUrl?: string }).__expUrl || '';

          if (!this.responseType || this.responseType === 'text') {
            inspectResponseText(this.responseText, url);
          } else if (this.responseType === 'json' && this.response) {
            const payload = extractMakerSuiteRpcPayload(this.response);
            if (payload && getChunkCount(payload) > 0) {
              postCapturedPayload(payload, url, 'network');
            }
          } else if (
            this.responseType === 'arraybuffer' &&
            this.response &&
            (this.response instanceof ArrayBuffer ||
              Object.prototype.toString.call(this.response) === '[object ArrayBuffer]')
          ) {
            inspectResponseBuffer(this.response as ArrayBuffer, url);
          } else if (
            this.responseType === 'blob' &&
            this.response &&
            typeof (this.response as Blob).arrayBuffer === 'function'
          ) {
            const blob = this.response as Blob;
            if (blob.size > 0 && blob.size <= MAX_SCAN_BYTES) {
              blob
                .arrayBuffer()
                .then((buf) => inspectResponseBuffer(buf, url))
                .catch(() => {});
            }
          }
        } catch {
          // Ignore cross-origin / unreadable XHRs
        }
      });
      return origSend.call(this, body);
    };
  }

  // 3. Respond to on-demand live Angular state inspection requests from content.ts
  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window) return;
    const data = event.data as
      | { source?: string; type?: string; requestId?: string }
      | undefined;
    if (!data || data.source !== BRIDGE_SOURCE || data.type !== 'REQUEST_LIVE_STATE') {
      return;
    }

    let payload: Record<string, unknown> | null = null;
    try {
      payload = extractAngularConversationState(document, window);
    } catch {
      payload = null;
    }

    window.postMessage(
      {
        source: BRIDGE_SOURCE,
        type: 'LIVE_STATE_RESPONSE',
        requestId: data.requestId,
        payload,
        pageUrl: window.location.href,
        capturedAt: Date.now(),
      },
      window.location.origin
    );
  });
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  installObservers();
}
