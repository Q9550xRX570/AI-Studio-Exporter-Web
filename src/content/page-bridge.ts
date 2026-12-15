/**
 * Passive page-context observer running in MAIN world on https://aistudio.google.com/*.
 * Observes conversation JSON payloads (Drive file loads / MakerSuite RPC responses)
 * without modifying or blocking any network requests, then forwards them to content.ts.
 */

const BRIDGE_SOURCE = 'AI_STUDIO_EXPORTER_BRIDGE';
const MAX_SCAN_BYTES = 15 * 1024 * 1024; // 15 MB safety ceiling

function stripXssiPrefix(text: string): string {
  return text.replace(/^\)\]\}'\s*\n?/, '').trim();
}

function findConversationPayload(node: unknown, depth = 0): Record<string, unknown> | null {
  if (depth > 6 || !node || typeof node !== 'object') return null;

  if (!Array.isArray(node)) {
    const rec = node as Record<string, unknown>;
    if (
      rec.chunkedPrompt &&
      typeof rec.chunkedPrompt === 'object' &&
      Array.isArray((rec.chunkedPrompt as Record<string, unknown>).chunks)
    ) {
      return rec;
    }
    for (const val of Object.values(rec)) {
      if (val && typeof val === 'object') {
        const found = findConversationPayload(val, depth + 1);
        if (found) return found;
      } else if (typeof val === 'string' && val.includes('"chunkedPrompt"') && val.length < MAX_SCAN_BYTES) {
        try {
          const parsed = JSON.parse(stripXssiPrefix(val));
          const found = findConversationPayload(parsed, depth + 1);
          if (found) return found;
        } catch {
          // ignore non-JSON string
        }
      }
    }
  } else {
    for (let i = 0; i < Math.min(node.length, 40); i++) {
      const item = node[i];
      if (item && typeof item === 'object') {
        const found = findConversationPayload(item, depth + 1);
        if (found) return found;
      } else if (typeof item === 'string' && item.includes('"chunkedPrompt"') && item.length < MAX_SCAN_BYTES) {
        try {
          const parsed = JSON.parse(stripXssiPrefix(item));
          const found = findConversationPayload(parsed, depth + 1);
          if (found) return found;
        } catch {
          // ignore
        }
      }
    }
  }

  return null;
}

function inspectResponseText(text: string, requestUrl: string): void {
  if (!text || text.length > MAX_SCAN_BYTES) return;
  if (!text.includes('chunkedPrompt')) return;

  try {
    const cleaned = stripXssiPrefix(text);
    const parsed = JSON.parse(cleaned);
    const payload = findConversationPayload(parsed);
    if (payload) {
      window.postMessage(
        {
          source: BRIDGE_SOURCE,
          type: 'CAPTURED_RAW',
          payload,
          requestUrl,
          pageUrl: window.location.href,
          capturedAt: Date.now(),
        },
        window.location.origin
      );
    }
  } catch {
    // Ignore streaming/partial/non-JSON payloads
  }
}

function installObservers(): void {
  const flag = '__AI_STUDIO_EXPORTER_BRIDGE_INSTALLED__';
  const win = window as unknown as Record<string, unknown>;
  if (win[flag]) return;
  win[flag] = true;

  // 1. Passive fetch wrapper
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function patchedFetch(input: RequestInfo | URL, init?: RequestInit) {
      const reqUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const promise = origFetch.call(this, input, init);
      promise
        .then((response) => {
          try {
            if (!response || !response.ok) return;
            const ct = response.headers.get('content-type') || '';
            if (
              ct.includes('json') ||
              ct.includes('text/plain') ||
              ct.includes('javascript') ||
              reqUrl.includes('googleapis.com') ||
              reqUrl.includes('aistudio.google.com')
            ) {
              response
                .clone()
                .text()
                .then((txt) => inspectResponseText(txt, reqUrl))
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

  // 2. Passive XMLHttpRequest wrapper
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

  XMLHttpRequest.prototype.send = function patchedSend(body?: Document | XMLHttpRequestBodyInit | null) {
    this.addEventListener('load', () => {
      try {
        if (this.status >= 200 && this.status < 300) {
          if (!this.responseType || this.responseType === 'text') {
            const url = (this as XMLHttpRequest & { __expUrl?: string }).__expUrl || '';
            inspectResponseText(this.responseText, url);
          }
        }
      } catch {
        // Ignore cross-origin / binary XHRs
      }
    });
    return origSend.call(this, body);
  };
}

installObservers();
