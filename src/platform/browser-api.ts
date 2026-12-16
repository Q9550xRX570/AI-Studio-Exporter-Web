/**
 * Thin cross-browser WebExtension API adapter for Gecko (Firefox Desktop & Fenix Android),
 * Chromium (Chrome/Edge/Brave/Opera/Vivaldi), and Safari WebExtensions.
 * Avoids heavy polyfill bundles and normalizes Promise vs callback APIs cleanly.
 */

export interface ExtTab {
  id?: number;
  url?: string;
  title?: string;
  active?: boolean;
}

interface RawBrowserApi {
  runtime?: {
    id?: string;
    lastError?: { message?: string };
    getURL(path: string): string;
    sendMessage(message: unknown, callback?: (response: unknown) => void): Promise<unknown> | void;
    onMessage: {
      addListener(
        cb: (
          message: unknown,
          sender: { tab?: ExtTab; url?: string },
          sendResponse: (response?: unknown) => void
        ) => boolean | Promise<unknown> | void
      ): void;
    };
  };
  tabs?: {
    query(queryInfo: Record<string, unknown>, callback?: (tabs: ExtTab[]) => void): Promise<ExtTab[]> | void;
    create(createProps: { url: string }, callback?: (tab: ExtTab) => void): Promise<ExtTab> | void;
    reload?(tabId?: number, reloadProperties?: { bypassCache?: boolean }, callback?: () => void): Promise<void> | void;
    sendMessage(
      tabId: number,
      message: unknown,
      callback?: (response: unknown) => void
    ): Promise<unknown> | void;
  };
  storage?: {
    local: {
      get(
        keys?: string | string[] | Record<string, unknown> | null,
        callback?: (items: Record<string, unknown>) => void
      ): Promise<Record<string, unknown>> | void;
      set(items: Record<string, unknown>, callback?: () => void): Promise<void> | void;
      remove(keys: string | string[], callback?: () => void): Promise<void> | void;
    };
  };
  permissions?: {
    contains(
      perms: { origins?: string[]; permissions?: string[] },
      callback?: (result: boolean) => void
    ): Promise<boolean> | void;
    request(
      perms: { origins?: string[]; permissions?: string[] },
      callback?: (granted: boolean) => void
    ): Promise<boolean> | void;
  };
  downloads?: {
    download(
      options: { url: string; filename?: string; saveAs?: boolean },
      callback?: (downloadId: number) => void
    ): Promise<number> | void;
  };
}

function getRawApi(): RawBrowserApi | undefined {
  const g = globalThis as unknown as { browser?: RawBrowserApi; chrome?: RawBrowserApi };
  return g.browser ?? g.chrome;
}

function isPromiseLike<T>(val: unknown): val is Promise<T> {
  return !!val && typeof (val as Promise<T>).then === 'function';
}

function callApi<T>(fn: (cb: (res: T) => void) => Promise<T> | void): Promise<T> {
  const api = getRawApi();
  return new Promise<T>((resolve, reject) => {
    try {
      let settled = false;
      const maybePromise = fn((res: T) => {
        if (settled) return;
        settled = true;
        const err = api?.runtime?.lastError;
        if (err) {
          reject(new Error(err.message || 'Extension API error'));
        } else {
          resolve(res);
        }
      });
      if (isPromiseLike<T>(maybePromise)) {
        maybePromise.then(
          (val) => {
            if (settled) return;
            settled = true;
            resolve(val);
          },
          (err) => {
            if (settled) return;
            settled = true;
            reject(err);
          }
        );
      }
    } catch (err) {
      reject(err);
    }
  });
}

export function isExtensionContext(): boolean {
  const api = getRawApi();
  return Boolean(api?.runtime?.id);
}

export function getExtensionURL(path: string): string {
  const api = getRawApi();
  if (api?.runtime?.getURL) {
    return api.runtime.getURL(path);
  }
  return path;
}

export async function storageGet<T = unknown>(key: string): Promise<T | undefined> {
  const api = getRawApi();
  if (api?.storage?.local) {
    const res = await callApi<Record<string, unknown>>((cb) => api.storage!.local.get(key, cb));
    return res?.[key] as T | undefined;
  }
  try {
    const raw = globalThis.localStorage?.getItem(`aistudio_exp_${key}`);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

export async function storageSet(key: string, value: unknown): Promise<void> {
  const api = getRawApi();
  if (api?.storage?.local) {
    await callApi<void>((cb) => api.storage!.local.set({ [key]: value }, cb));
    return;
  }
  try {
    globalThis.localStorage?.setItem(`aistudio_exp_${key}`, JSON.stringify(value));
  } catch {
    // Ignore quota errors in fallback mode
  }
}

export async function storageRemove(key: string): Promise<void> {
  const api = getRawApi();
  if (api?.storage?.local) {
    await callApi<void>((cb) => api.storage!.local.remove(key, cb));
    return;
  }
  try {
    globalThis.localStorage?.removeItem(`aistudio_exp_${key}`);
  } catch {
    // ignore
  }
}

export async function queryActiveTab(): Promise<ExtTab | undefined> {
  const api = getRawApi();
  if (!api?.tabs?.query) return undefined;
  const tabs = await callApi<ExtTab[]>((cb) =>
    api.tabs!.query({ active: true, currentWindow: true }, cb)
  );
  return tabs?.[0];
}

export async function openExtensionTab(relativeUrl: string): Promise<void> {
  const fullUrl = getExtensionURL(relativeUrl);
  const api = getRawApi();
  if (api?.tabs?.create) {
    await callApi<ExtTab>((cb) => api.tabs!.create({ url: fullUrl }, cb));
  } else {
    globalThis.open(fullUrl, '_blank', 'noopener,noreferrer');
  }
}

export async function sendTabMessage<T = unknown>(tabId: number, message: unknown): Promise<T> {
  const api = getRawApi();
  if (!api?.tabs?.sendMessage) {
    throw new Error('tabs.sendMessage unavailable');
  }
  const res = await callApi<unknown>((cb) => api.tabs!.sendMessage(tabId, message, cb));
  return res as T;
}

export async function reloadTab(tabId: number): Promise<void> {
  const api = getRawApi();
  if (!api?.tabs?.reload) {
    throw new Error('tabs.reload unavailable');
  }
  await callApi<void>((cb) => api.tabs!.reload!(tabId, { bypassCache: false }, cb));
}

export async function sendRuntimeMessage<T = unknown>(message: unknown): Promise<T> {
  const api = getRawApi();
  if (!api?.runtime?.sendMessage) {
    throw new Error('runtime.sendMessage unavailable');
  }
  const res = await callApi<unknown>((cb) => api.runtime!.sendMessage(message, cb));
  return res as T;
}

export async function hasHostPermission(origin = 'https://aistudio.google.com/*'): Promise<boolean> {
  const api = getRawApi();
  if (!api?.permissions?.contains) return true;
  try {
    return await callApi<boolean>((cb) => api.permissions!.contains({ origins: [origin] }, cb));
  } catch {
    return true;
  }
}

export async function requestHostPermission(origin = 'https://aistudio.google.com/*'): Promise<boolean> {
  const api = getRawApi();
  if (!api?.permissions?.request) return true;
  try {
    return await callApi<boolean>((cb) => api.permissions!.request({ origins: [origin] }, cb));
  } catch {
    return false;
  }
}

/**
 * Reliable cross-platform download helper (Desktop Firefox, Fenix Android, Chromium, Safari).
 * On Firefox Android (Fenix), blob URLs work reliably via anchor click, while downloads.download
 * works cleanly on Desktop and Chromium. We gracefully fall back so downloads never silently fail.
 */
export async function triggerFileDownload(blob: Blob, filename: string): Promise<void> {
  const safeName = sanitizeFilename(filename);
  const url = URL.createObjectURL(blob);

  const isAndroid =
    typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent || '');

  const api = getRawApi();
  if (!isAndroid && api?.downloads?.download) {
    try {
      await callApi<number>((cb) =>
        api.downloads!.download({ url, filename: safeName, saveAs: false }, cb)
      );
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      return;
    } catch {
      // Fall through to anchor download
    }
  }

  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 60_000);
}

export function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return cleaned || 'ai-studio-conversation';
}

export function getRawExtensionApi(): RawBrowserApi | undefined {
  return getRawApi();
}
