import { useEffect, useRef, useState, type CSSProperties } from 'react';

// Only network work is queued. A slow host must not delay a saved preview.
const jobs: (() => Promise<void>)[] = [];
let running = 0;
function drain() {
  while (running < 4 && jobs.length) {
    running++;
    void jobs.shift()!().finally(() => { running--; drain(); });
  }
}
function queued<T>(task: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    jobs.push(() => task().then(resolve, reject));
    drain();
  });
}

const INACTIVITY_LIMIT_MS = 60 * 24 * 60 * 60 * 1000;
type CachedThumbnail = { url: string; blob: Blob; createdAt: number; lastUsedAt?: number };

function expired(entry: CachedThumbnail, now: number): boolean {
  return entry.lastUsedAt !== undefined && now - entry.lastUsedAt >= INACTIVITY_LIMIT_MS;
}

function scheduleCleanup(connection: IDBDatabase) {
  function cleanup() {
    try {
      const store = connection.transaction('images', 'readwrite').objectStore('images');
      const now = Date.now();
      const request = store.openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        const entry = cursor.value as CachedThumbnail;
        if (expired(entry, now)) {
          cursor.delete();
        } else if (entry.lastUsedAt === undefined) {
          // Older releases only recorded creation. Start tracking inactivity now.
          cursor.update({ ...entry, lastUsedAt: now });
        }
        cursor.continue();
      };
    } catch { /* The browser may disable or clear local storage. */ }
  }

  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(cleanup, { timeout: 5000 });
  } else {
    window.setTimeout(cleanup, 1000);
  }
}

let database: Promise<IDBDatabase> | undefined;
function db(): Promise<IDBDatabase> {
  return database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('inventory-thumbnails-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('images', { keyPath: 'url' });
    request.onsuccess = () => {
      resolve(request.result);
      scheduleCleanup(request.result);
    };
    request.onerror = () => reject(request.error);
  });
}

async function cached(url: string): Promise<Blob | null> {
  try {
    const connection = await db();
    return await new Promise(resolve => {
      const tx = connection.transaction('images', 'readwrite');
      const store = tx.objectStore('images');
      const request = store.get(url);
      let blob: Blob | null = null;
      request.onsuccess = () => {
        const entry = request.result as CachedThumbnail | undefined;
        if (!entry || !(entry.blob instanceof Blob)) return;
        const now = Date.now();
        if (expired(entry, now)) {
          store.delete(url);
        } else {
          blob = entry.blob;
          store.put({ ...entry, lastUsedAt: now });
        }
      };
      tx.oncomplete = () => resolve(blob);
      tx.onabort = () => resolve(blob);
    });
  } catch {
    return null;
  }
}

async function save(url: string, blob: Blob) {
  try {
    const connection = await db();
    await new Promise<void>(resolve => {
      const tx = connection.transaction('images', 'readwrite');
      const now = Date.now();
      tx.objectStore('images').put({ url, blob, createdAt: now, lastUsedAt: now } satisfies CachedThumbnail);
      tx.oncomplete = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch { /* Local caching is optional, including private browsing and quota errors. */ }
}

const pendingPreviews = new Map<string, Promise<string | Blob>>();
const noCors = new Set<string>();

function original(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.referrerPolicy = 'no-referrer';
    image.decoding = 'async';
    const timer = setTimeout(() => {
      image.src = '';
      reject(new Error('Bildserver antwortet zu langsam.'));
    }, 25000);
    image.onload = () => { clearTimeout(timer); resolve(url); };
    image.onerror = () => { clearTimeout(timer); reject(new Error('Bild nicht erreichbar.')); };
    image.src = url;
  });
}

async function downloadPreview(url: string): Promise<string | Blob> {
  const host = new URL(url).host;
  if (noCors.has(host)) return original(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch(url, { mode: 'cors', referrerPolicy: 'no-referrer', signal: controller.signal });
    if (!response.ok) throw new Error('Bildserver meldet einen Fehler.');
    const blob = await response.blob();
    if (blob.size > 30 * 1024 * 1024) throw new Error('Bild ist größer als 30 MB.');
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, 384 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const small = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(preview => preview ? resolve(preview) : reject(new Error('Vorschau fehlgeschlagen.')), 'image/webp', 0.82);
    });
    await save(url, small);
    return small;
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Bildserver antwortet zu langsam.');
    noCors.add(host);
    return original(url);
  } finally {
    clearTimeout(timer);
  }
}

function preview(url: string): Promise<string | Blob> {
  const existing = pendingPreviews.get(url);
  if (existing) return existing;
  const promise = cached(url).then(hit => hit ?? queued(() => downloadPreview(url)));
  pendingPreviews.set(url, promise);
  const clear = () => { pendingPreviews.delete(url); };
  void promise.then(clear, clear);
  return promise;
}

export function ThumbnailImage({ src, style }: { src: string; style: CSSProperties }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const [resolved, setResolved] = useState('');
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!ref.current) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: '150px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    let objectUrl: string | undefined;
    setResolved('');
    setFailed(false);
    void preview(src).then(value => {
      if (!alive) return;
      if (typeof value === 'string') {
        setResolved(value);
      } else {
        objectUrl = URL.createObjectURL(value);
        setResolved(objectUrl);
      }
    }, () => {
      if (alive) setFailed(true);
    });
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src, visible, attempt]);

  const retry = () => setAttempt(count => count + 1);
  return (
    <span ref={ref} className="flex h-full w-full items-center justify-center" aria-busy={!resolved && !failed}>
      {resolved ? (
        <img src={resolved} alt="" draggable={false} loading="lazy" decoding="async" className="h-full w-full select-none" style={style} referrerPolicy="no-referrer"
          onError={() => { setResolved(''); setFailed(true); }} />
      ) : failed ? (
        <span className="p-1 text-center text-[10px]" role="img" aria-label="Bild konnte nicht geladen werden">
          Bild nicht geladen<br />
          <span role="button" tabIndex={0} className="underline" onClick={event => { event.stopPropagation(); retry(); }}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                event.stopPropagation();
                retry();
              }
            }}>
            Erneut laden
          </span>
        </span>
      ) : (
        <span className="animate-pulse text-[10px] opacity-60">Bild lädt…</span>
      )}
    </span>
  );
}
