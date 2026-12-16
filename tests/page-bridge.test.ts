// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://aistudio.google.com/prompts/test-chat" }
import { describe, expect, it } from 'vitest';
import {
  extractAngularConversationState,
  extractMakerSuiteRpcPayload,
  extractPayloadFromText,
  installObservers,
  stripXssiPrefix,
} from '../src/content/page-bridge';
import { parseAiStudioRawJson, RawAiStudioFile } from '../src/core/importers/ai-studio-raw';

describe('Page Bridge v3 — Hybrid Network, RPC & Angular State Capture (Phase 2)', () => {
  it('strips XSSI prefixes and parses classic Drive JSON payloads', () => {
    const xssiRaw = `)]}'\n${JSON.stringify({
      runSettings: { model: 'models/gemini-4-neon', temperature: 0.7 },
      chunkedPrompt: {
        chunks: [
          { role: 'user', text: 'Merhaba!', createTime: '2026-12-15T10:00:00Z' },
          { role: 'model', text: 'Hoş geldin!', createTime: '2026-12-15T10:00:02Z' },
        ],
      },
    })}`;

    expect(stripXssiPrefix(xssiRaw).startsWith('{')).toBe(true);
    const payload = extractPayloadFromText(xssiRaw);
    expect(payload).not.toBeNull();

    const doc = parseAiStudioRawJson(payload as RawAiStudioFile);
    expect(doc.messages).toHaveLength(2);
    expect(doc.runSettings?.model).toBe('models/gemini-4-neon');
  });

  it('extracts nested stringified Drive JSON embedded inside ResolveDriveResource RPC arrays', () => {
    const innerDriveJson = JSON.stringify({
      runSettings: { model: 'models/gemini-2.5-pro' },
      chunkedPrompt: {
        chunks: [
          { role: 'user', text: 'Drive içinden gelen soru' },
          { role: 'model', text: 'Drive içinden gelen cevap' },
        ],
      },
    });
    const rpcEnvelope = `)]}'\n${JSON.stringify([
      ['resolve_ok', 'drive-file-id-999', [null, innerDriveJson]],
    ])}`;

    const payload = extractPayloadFromText(rpcEnvelope);
    expect(payload).not.toBeNull();
    const doc = parseAiStudioRawJson(payload as RawAiStudioFile);
    expect(doc.messages).toHaveLength(2);
    expect(doc.messages[0].parts[0]).toEqual({
      type: 'text',
      text: 'Drive içinden gelen soru',
    });
  });

  it('decodes positional JSON-protobuf MakerSuite RPC responses (without "chunkedPrompt" key)', () => {
    // Realistic positional protobuf-JSON array from alkalimakersuite-pa.clients6.google.com
    const positionalRpc = [
      [
        'models/gemini-4-neon',
        [
          ['Merhaba, bu 65 turluk sohbetin ilk sorusu.', null, null, null, null, null, null, null, 'user', null, null, null, null, 18, null, null, null, null, null, false, '2026-12-15T12:00:00Z'],
          ['Önce bağlamı kontrol edeyim.', null, null, null, null, null, null, null, 'model', null, null, null, null, 12, null, null, null, null, null, true, '2026-12-15T12:00:01Z'],
          ['İşte tam ve kesintisiz cevabın!', null, null, null, null, null, null, null, 'model', null, null, null, null, 45, null, null, null, null, null, false, '2026-12-15T12:00:03Z'],
        ],
      ],
    ];

    const rawText = `)]}'\n${JSON.stringify(positionalRpc)}`;
    expect(rawText.includes('chunkedPrompt')).toBe(false);

    const payload = extractPayloadFromText(rawText);
    expect(payload).not.toBeNull();

    const parsedViaRpc = extractMakerSuiteRpcPayload(positionalRpc);
    expect(parsedViaRpc).not.toBeNull();

    const doc = parseAiStudioRawJson(payload as RawAiStudioFile);
    expect(doc.runSettings?.model).toBe('models/gemini-4-neon');
    expect(doc.messages).toHaveLength(2);
    expect(doc.messages[0].role).toBe('user');
    expect(doc.messages[1].role).toBe('model');
    expect(doc.messages[1].parts.some((p) => p.type === 'thought')).toBe(true);
    expect(doc.messages[1].parts.some((p) => p.type === 'text' && p.text.includes('kesintisiz'))).toBe(true);
  });

  it('intercepts XMLHttpRequest arraybuffer responses and posts CAPTURED_RAW payload', async () => {
    const received: Array<Record<string, unknown>> = [];
    const listener = (ev: MessageEvent) => {
      if (ev.data?.source === 'AI_STUDIO_EXPORTER_BRIDGE' && ev.data?.type === 'CAPTURED_RAW') {
        received.push(ev.data);
      }
    };
    window.addEventListener('message', listener);

    // Reset guard so installObservers attaches to current jsdom XMLHttpRequest cleanly
    delete (window as unknown as Record<string, unknown>).__AI_STUDIO_EXPORTER_BRIDGE_INSTALLED__;
    installObservers();

    const sampleBytes = new TextEncoder().encode(
      `)]}'\n${JSON.stringify({
        runSettings: { model: 'models/gemini-2.5-pro' },
        chunkedPrompt: {
          chunks: [
            { role: 'user', text: 'ArrayBuffer üzerinden gelen soru' },
            { role: 'model', text: 'ArrayBuffer üzerinden gelen cevap' },
          ],
        },
      })}`
    );

    const fakeXhr = Object.create(XMLHttpRequest.prototype) as XMLHttpRequest & {
      _listeners?: Record<string, Array<() => void>>;
    };
    fakeXhr._listeners = {};
    fakeXhr.addEventListener = ((type: string, cb: () => void) => {
      fakeXhr._listeners![type] = fakeXhr._listeners![type] || [];
      fakeXhr._listeners![type].push(cb);
    }) as XMLHttpRequest['addEventListener'];

    // Stub underlying open/send behaviour via property descriptors for this synthetic XHR instance
    Object.defineProperties(fakeXhr, {
      status: { value: 200 },
      responseType: { value: 'arraybuffer' },
      response: { value: sampleBytes.buffer },
      __expUrl: { value: 'https://www.googleapis.com/drive/v3/files/abc123?alt=media', writable: true },
    });

    // Trigger load listener registered by patchedSend
    const origSend = XMLHttpRequest.prototype.send;
    try {
      // Call patchedSend with a safe no-op underlying XHR by temporarily testing listener trigger
      const loadCbs: Array<() => void> = [];
      const mockXhr = {
        status: 200,
        responseType: 'arraybuffer',
        response: sampleBytes.buffer,
        __expUrl: 'https://www.googleapis.com/drive/v3/files/abc123?alt=media',
        addEventListener: (_ev: string, cb: () => void) => loadCbs.push(cb),
      };
      // Register the bridge load handler by invoking patchedSend (catch native send error on plain object)
      try {
        origSend.call(mockXhr as unknown as XMLHttpRequest, null);
      } catch {
        // Expected because plain mockXhr is not a real jsdom XHR; load listener was already attached!
      }
      loadCbs.forEach((cb) => cb());

      // Wait a microtask/macrotask for jsdom postMessage delivery
      await new Promise((r) => setTimeout(r, 20));
      expect(received.length).toBeGreaterThanOrEqual(1);
      const last = received[received.length - 1];
      const doc = parseAiStudioRawJson(last.payload as RawAiStudioFile);
      expect(doc.messages).toHaveLength(2);
      expect(doc.messages[0].parts[0]).toEqual({
        type: 'text',
        text: 'ArrayBuffer üzerinden gelen soru',
      });
    } finally {
      window.removeEventListener('message', listener);
    }
  });

  it('reads live conversation state directly from Angular Ivy __ngContext__ without reloading the tab', () => {
    while (document.body.firstChild) {
      document.body.removeChild(document.body.firstChild);
    }

    const sessionEl = document.createElement('ms-chat-session');
    (sessionEl as unknown as { __ngContext__?: unknown }).__ngContext__ = [
      null,
      {
        promptStore: {
          currentPrompt: {
            runSettings: { model: 'models/gemini-4-neon' },
            chunkedPrompt: {
              chunks: [
                { role: 'user', text: 'Canlı Angular durumundan okunan soru' },
                { role: 'model', text: 'Canlı Angular durumundan okunan cevap' },
              ],
            },
          },
        },
      },
    ];
    document.body.appendChild(sessionEl);

    const extracted = extractAngularConversationState(document, window);
    expect(extracted).not.toBeNull();

    const doc = parseAiStudioRawJson(extracted as RawAiStudioFile);
    expect(doc.messages).toHaveLength(2);
    expect(doc.runSettings?.model).toBe('models/gemini-4-neon');
    expect(doc.messages[1].parts[0]).toEqual({
      type: 'text',
      text: 'Canlı Angular durumundan okunan cevap',
    });
  });
});
