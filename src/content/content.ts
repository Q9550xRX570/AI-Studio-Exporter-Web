import { ConversationDocument } from '../core/schema';
import { parseAiStudioRawJson, RawAiStudioFile } from '../core/importers/ai-studio-raw';
import { getRawExtensionApi } from '../platform/browser-api';
import { extractConversationFromDom } from './dom-extractor';

const BRIDGE_SOURCE = 'AI_STUDIO_EXPORTER_BRIDGE';

interface CapturedCache {
  payload: RawAiStudioFile;
  pageUrl: string;
  capturedAt: number;
}

let latestCaptured: CapturedCache | null = null;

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
      }
    | undefined;

  if (!data || data.source !== BRIDGE_SOURCE || data.type !== 'CAPTURED_RAW' || !data.payload) {
    return;
  }

  latestCaptured = {
    payload: data.payload,
    pageUrl: data.pageUrl || window.location.href,
    capturedAt: data.capturedAt || Date.now(),
  };
});

function getChatKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return url;
  }
}

function getCleanPageTitle(): string | undefined {
  const title = (document.title || '')
    .replace(/\s*[-|–]\s*Google AI Studio\s*$/i, '')
    .trim();
  return title || undefined;
}

async function extractHybridConversation(): Promise<{
  document: ConversationDocument;
  captureMethod: 'hybrid-network' | 'dom-fallback';
}> {
  const currentKey = getChatKey(window.location.href);

  // Layer 1: Use captured network raw JSON if it matches the current conversation URL
  if (latestCaptured && getChatKey(latestCaptured.pageUrl) === currentKey) {
    const doc = parseAiStudioRawJson(latestCaptured.payload, getCleanPageTitle());
    doc.source = 'aistudio-live';
    doc.sourceUrl = window.location.href;
    if (doc.messages.length > 0) {
      return { document: doc, captureMethod: 'hybrid-network' };
    }
  }

  // Layer 2: Intelligent DOM + virtual-scroll extraction fallback
  const domDoc = await extractConversationFromDom({ autoScroll: true });
  return { document: domDoc, captureMethod: 'dom-fallback' };
}

const api = getRawExtensionApi();
if (api?.runtime?.onMessage) {
  api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const msg = message as { type?: string } | undefined;
    if (!msg?.type) return;

    if (msg.type === 'GET_STATUS') {
      const currentKey = getChatKey(window.location.href);
      const hasNetworkCapture = Boolean(
        latestCaptured && getChatKey(latestCaptured.pageUrl) === currentKey
      );
      const domTurnCount = document.querySelectorAll(
        'ms-chat-turn, [data-turn-role], .chat-turn-container'
      ).length;

      sendResponse({
        ok: true,
        isAiStudio: true,
        url: window.location.href,
        title: getCleanPageTitle() || 'AI Studio',
        hasNetworkCapture,
        estimatedTurns: hasNetworkCapture
          ? (latestCaptured?.payload.chunkedPrompt?.chunks?.length ?? domTurnCount)
          : domTurnCount,
      });
      return false;
    }

    if (msg.type === 'EXTRACT_CONVERSATION') {
      extractHybridConversation()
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
