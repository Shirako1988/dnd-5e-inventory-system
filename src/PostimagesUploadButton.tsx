import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Upload } from 'lucide-react';
import { postimagesMessageImage, postimagesUploadUrl } from './postimages';

type Props = { disabled: boolean; buttonClass: string; mutedText: string; onUploaded: (url: string) => void };
type Session = { id: string; popup: Window; timer: number; returnOrigin: string };

export default function PostimagesUploadButton({ disabled, buttonClass, mutedText, onUploaded }: Props) {
  const session = useRef<Session | null>(null);
  const callback = useRef(onUploaded);
  callback.current = onUploaded;
  const [waiting, setWaiting] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  function closeSession() {
    const current = session.current;
    session.current = null;
    if (current) {
      window.clearInterval(current.timer);
      current.popup.close();
    }
  }

  useEffect(() => {
    function receive(event: MessageEvent) {
      const current = session.current;
      if (!current) return;
      try {
        const url = postimagesMessageImage(event, current);
        if (!url) return;
        closeSession();
        setWaiting(false);
        callback.current(url);
        setNotice('Bild übernommen. Prüfe den Ausschnitt und klicke auf Speichern.');
      } catch (reason) {
        closeSession();
        setWaiting(false);
        setNotice('');
        setError(reason instanceof Error ? reason.message : 'Der Bildlink konnte nicht übernommen werden.');
      }
    }
    window.addEventListener('message', receive);
    return () => { window.removeEventListener('message', receive); closeSession(); };
  }, []);

  useEffect(() => {
    if (disabled) { closeSession(); setWaiting(false); setNotice(''); }
  }, [disabled]);

  function openUpload() {
    if (disabled) return;
    closeSession();
    setError('');
    setNotice('');
    const id = `inventory_image_${crypto.randomUUID()}`;
    const site = new URL(import.meta.env.BASE_URL, window.location.origin).href;
    // Postimages needs window.opener for its official postMessage response.
    // Keep its scripts in their own window, outside the inventory app.
    const popup = window.open(postimagesUploadUrl(id, site), id, 'popup,width=760,height=760,resizable=yes,scrollbars=yes');
    if (!popup) {
      setWaiting(false);
      setError('Das Uploadfenster wurde blockiert. Erlaube Pop-ups für diese App und versuche es erneut. Alternativ kannst du weiterhin einen Bildlink einfügen.');
      return;
    }
    const timer = window.setInterval(() => {
      if (session.current?.id === id && popup.closed) {
        closeSession();
        setWaiting(false);
        setNotice('Uploadfenster geschlossen. Du kannst den Upload erneut öffnen.');
      }
    }, 500);
    session.current = { id, popup, timer, returnOrigin: window.location.origin };
    setWaiting(true);
    setNotice('Postimages ist geöffnet. Wähle dort ein einzelnes Bild aus; der Bildlink wird automatisch übernommen.');
  }

  return (
    <div className="space-y-2">
      <button type="button" className={`${buttonClass} w-full px-4 py-2`} onClick={openUpload} disabled={disabled || waiting}>
        <Upload className="h-4 w-4" /> Bild hochladen
        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <p className={`text-xs ${mutedText}`}>Öffnet den kostenlosen Postimages-Upload. Der Bildlink wird automatisch eingefügt.</p>
      {notice && <p role="status" className={`text-xs ${mutedText}`}>{notice}</p>}
      {error && <p role="alert" className="rounded-xl border border-red-500/40 bg-red-950/30 px-3 py-2 text-sm text-red-100">{error}</p>}
      {waiting && <button type="button" className={`${buttonClass} px-3 py-2`} onClick={() => { closeSession(); setWaiting(false); setNotice('Upload abgebrochen.'); }}>Upload abbrechen</button>}
    </div>
  );
}
