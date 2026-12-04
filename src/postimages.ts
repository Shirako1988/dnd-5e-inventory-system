export const POSTIMAGES_ORIGIN = 'https://postimages.org';

export function postimagesUploadUrl(id: string, siteUrl: string): string {
  const site = new URL(siteUrl);
  // Only identify the public app; never send campaign links, queries or fragments.
  site.search = '';
  site.hash = '';
  const url = new URL('/upload', POSTIMAGES_ORIGIN);
  url.search = new URLSearchParams({
    mode: 'phpbb3', areaid: id, hash: '1', pm: '1', lang: 'de', code: 'hotlink',
    // Match the encoding used by the official Postimages website plugin.
    forumurl: encodeURIComponent(site.href),
  }).toString();
  return url.href;
}

type UploadSession = { id: string; popup: MessageEventSource; returnOrigin?: string };

/** Accept only the current official popup, and extract data without rendering HTML. */
export function postimagesMessageImage(event: Pick<MessageEvent, 'origin' | 'source' | 'data'>, session: UploadSession): string | null {
  if ((event.origin !== POSTIMAGES_ORIGIN && event.origin !== session.returnOrigin) || event.source !== session.popup) return null;
  const data: unknown = event.data;
  if (!data || typeof data !== 'object' || !('id' in data) || data.id !== session.id) return null;
  if (!('message' in data) || typeof data.message !== 'string' || data.message.length > 16384) {
    throw new Error('Postimages hat keinen gültigen Bildlink zurückgegeben. Bitte erneut versuchen.');
  }
  let text = data.message.trim();
  if (!text.startsWith('https://') && !/\[img\]/i.test(text)) {
    try { text = decodeURIComponent(text); }
    catch { throw new Error('Der Bildlink von Postimages konnte nicht gelesen werden. Bitte erneut versuchen.'); }
  }
  const images = [...text.matchAll(/\[img\]([^\[\]\r\n]+)\[\/img\]/gi)];
  if (images.length > 1) throw new Error('Bitte im Uploadfenster nur ein Bild für dieses Item oder diese Tasche auswählen.');
  const candidate = images.length === 1 ? images[0][1].trim() : text;
  try {
    const url = new URL(candidate);
    if (url.protocol === 'https:' && url.hostname === 'i.postimg.cc' && !url.port && !url.username && !url.password
      && /\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(url.pathname) && url.href.length <= 2048) return url.href;
  } catch { /* Report a useful error below; never treat returned markup as executable. */ }
  throw new Error('Postimages hat keinen einzelnen direkten Bildlink zurückgegeben. Bitte ein Bild auswählen oder den direkten Bildlink einfügen.');
}

export function postimagesRedirectData(hash: string): { id: string; message: string } | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const id = params.get('postimage_id');
  const message = params.get('postimage_text');
  if (!id || !/^inventory_image_[0-9a-f-]{36}$/.test(id) || !message || message.length > 16384) return null;
  return { id, message };
}

/** Official legacy fallback: the popup returns to the app with BBCode in its hash. */
export function forwardPostimagesRedirect(): boolean {
  const data = postimagesRedirectData(window.location.hash);
  if (!data || !window.opener) return false;
  window.opener.postMessage(data, window.location.origin);
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  window.close();
  return true;
}
