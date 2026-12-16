import { CaptureMode, ConversationDocument } from '../core/schema';
import { parseAiStudioRawJson, RawAiStudioFile } from '../core/importers/ai-studio-raw';
import { getRawExtensionApi } from '../platform/browser-api';
import {
  extractConversationFromDom,
  extractRunSettingsFromDom,
  extractTitleFromDom,
  findTurnElements,
} from './dom-extractor';

const BRIDGE_SOURCE = 'AI_STUDIO_EXPORTER_BRIDGE';

interface CapturedCache {
  payload: RawAiStudioFile;
  pageUrl: string;
  capturedAt: number;
  captureOrigin: 'network' | 'angular-state';
}

let latestCaptured: CapturedCache | null = null;

function getChatKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return url;
  }
}

function getPayloadChunkCount(payload?: RawAiStudioFile | null): number {
  const chunks = payload?.chunkedPrompt?.chunks;
  return Array.isArray(chunks) ? chunks.length : 0;
}

function storeCapturedPayload(
  payload: RawAiStudioFile,
  pageUrl: string,
  capturedAt: number,
  captureOrigin: 'network' | 'angular-state'
): void {
  const newKey = getChatKey(pageUrl);
  const newCount = getPayloadChunkCount(payload);
  if (newCount === 0) return;

  if (latestCaptured && getChatKey(latestCaptured.pageUrl) === newKey) {
    const existingCount = getPayloadChunkCount(latestCaptured.payload);
    // Avoid overwriting a full chat capture with a smaller secondary RPC snippet
    if (newCount < existingCount && existingCount > 0) {
      return;
    }
  }

  latestCaptured = {
    payload,
    pageUrl,
    capturedAt,
    captureOrigin,
  };
}

// Listen for passive payloads from MAIN-world page-bridge.ts
window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window) return;
  const data = event.data as
    | {
        source?: string;
        type?: string;
        payload?: RawAiStudioFile;
        pageUrl?: string;
        capturedAt?: number;
        captureOrigin?: 'network' | 'angular-state';
      }
    | undefined;

  if (!data || data.source !== BRIDGE_SOURCE || data.type !== 'CAPTURED_RAW' || !data.payload) {
    return;
  }

  storeCapturedPayload(
    data.payload,
    data.pageUrl || window.location.href,
    data.capturedAt || Date.now(),
    data.captureOrigin || 'network'
  );
});

function requestLiveAngularState(timeoutMs = 300): Promise<RawAiStudioFile | null> {
  return new Promise((resolve) => {
    const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    let settled = false;

    const cleanup = () => {
      window.removeEventListener('message', onMsg);
      clearTimeout(timer);
    };

    const onMsg = (event: MessageEvent) => {
      if (event.source !== window) return;
      const data = event.data as
        | {
            source?: string;
            type?: string;
            requestId?: string;
            payload?: RawAiStudioFile | null;
            pageUrl?: string;
            capturedAt?: number;
          }
        | undefined;
      if (
        !data ||
        data.source !== BRIDGE_SOURCE ||
        data.type !== 'LIVE_STATE_RESPONSE' ||
        data.requestId !== requestId
      ) {
        return;
      }
      if (settled) return;
      settled = true;
      cleanup();

      if (data.payload && getPayloadChunkCount(data.payload) > 0) {
        storeCapturedPayload(
          data.payload,
          data.pageUrl || window.location.href,
          data.capturedAt || Date.now(),
          'angular-state'
        );
        resolve(data.payload);
      } else {
        resolve(null);
      }
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(null);
    }, timeoutMs);

    window.addEventListener('message', onMsg);
    window.postMessage(
      {
        source: BRIDGE_SOURCE,
        type: 'REQUEST_LIVE_STATE',
        requestId,
      },
      window.location.origin
    );
  });
}

function getCurrentCaptured(): CapturedCache | null {
  if (!latestCaptured) return null;
  if (getChatKey(latestCaptured.pageUrl) !== getChatKey(window.location.href)) {
    return null;
  }
  return latestCaptured;
}

async function extractHybridConversation(captureMode: CaptureMode = 'auto'): Promise<{
  document: ConversationDocument;
  captureMethod: 'hybrid-network' | 'dom-fallback';
  captureOrigin: 'network' | 'angular-state' | 'dom';
}> {
  if (captureMode !== 'dom') {
    let captured = getCurrentCaptured();

    // If initial network load was missed (e.g., tab opened before extension installed),
    // try read-only live Angular state inspection before falling back to DOM scrolling.
    if (!captured) {
      await requestLiveAngularState(350);
      captured = getCurrentCaptured();
    }

    if (captured) {
      const domTitle = extractTitleFromDom(document);
      const doc = parseAiStudioRawJson(
        captured.payload,
        domTitle !== 'AI Studio Conversation' ? domTitle : undefined
      );
      doc.source = 'aistudio-live';
      doc.sourceUrl = window.location.href;
      if (!doc.runSettings?.model) {
        const domRunSettings = extractRunSettingsFromDom(document);
        if (domRunSettings) {
          doc.runSettings = { ...domRunSettings, ...(doc.runSettings ?? {}) };
        }
      }
      if (doc.messages.length > 0) {
        return {
          document: doc,
          captureMethod: 'hybrid-network',
          captureOrigin: captured.captureOrigin,
        };
      }
    }
  }

  // Layer 2: Adaptive DOM + virtual-scroll extraction fallback
  const domDoc = await extractConversationFromDom({ autoScroll: true });
  return {
    document: domDoc,
    captureMethod: 'dom-fallback',
    captureOrigin: 'dom',
  };
}

const api = getRawExtensionApi();
if (api?.runtime?.onMessage) {
  api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const msg = message as { type?: string; captureMode?: CaptureMode } | undefined;
    if (!msg?.type) return;

    if (msg.type === 'GET_STATUS') {
      (async () => {
        let captured = getCurrentCaptured();
        if (!captured) {
          await requestLiveAngularState(250);
          captured = getCurrentCaptured();
        }
        const hasNetworkCapture = Boolean(captured);
        const domTurnCount = findTurnElements(document).length;
        const fullTitle = extractTitleFromDom(document);

        sendResponse({
          ok: true,
          isAiStudio: true,
          url: window.location.href,
          title: fullTitle !== 'AI Studio Conversation' ? fullTitle : 'AI Studio',
          hasNetworkCapture,
          captureOrigin: captured?.captureOrigin ?? 'dom',
          estimatedTurns: hasNetworkCapture
            ? (getPayloadChunkCount(captured?.payload) || domTurnCount)
            : domTurnCount,
        });
      })().catch(() => {
        const domTurnCount = findTurnElements(document).length;
        sendResponse({
          ok: true,
          isAiStudio: true,
          url: window.location.href,
          title: extractTitleFromDom(document),
          hasNetworkCapture: false,
          captureOrigin: 'dom',
          estimatedTurns: domTurnCount,
        });
      });
      return true;
    }

    if (msg.type === 'EXTRACT_CONVERSATION') {
      extractHybridConversation(msg.captureMode ?? 'auto')
        .then((res) => sendResponse({ ok: true, ...res }))
        .catch((err) =>
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          })
        );
      return true; // Async response
    }
  });
}
