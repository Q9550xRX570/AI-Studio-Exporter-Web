import {
  getRawExtensionApi,
  openExtensionTab,
  storageSet,
} from '../platform/browser-api';

const SESSION_DOC_KEY = 'pending_studio_session';

const api = getRawExtensionApi();

if (api?.runtime?.onMessage) {
  api.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const msg = message as
      | { type?: string; document?: unknown; captureMethod?: string }
      | undefined;
    if (!msg?.type) return;

    if (msg.type === 'OPEN_STUDIO_WITH_DOC') {
      storageSet(SESSION_DOC_KEY, {
        document: msg.document,
        captureMethod: msg.captureMethod,
        savedAt: Date.now(),
      })
        .then(() => openExtensionTab('viewer.html?source=session'))
        .then(() => sendResponse({ ok: true }))
        .catch((err) =>
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          })
        );
      return true;
    }

    if (msg.type === 'OPEN_STUDIO_EMPTY') {
      openExtensionTab('viewer.html')
        .then(() => sendResponse({ ok: true }))
        .catch((err) =>
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          })
        );
      return true;
    }
  });
}
