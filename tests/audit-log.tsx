// The production dialog, with representative legacy entries and no database connection.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import AuditLogDialog, { type AuditLogFilters } from '../src/AuditLogDialog';
import type { AuditLogEntry } from '../src/auditLog';
import '../src/styles.css';

const options = new URLSearchParams(location.search);
const dark = options.get('theme') !== 'light';
function at(hour: number, minute: number, day = 0) { const date = new Date(); date.setDate(date.getDate() + day); date.setHours(hour, minute, 0, 0); return date.getTime(); }
function record(id: string, type: string, actor: string, message: string, createdAt: number): AuditLogEntry {
  return Object.freeze({ id, type, actorUid: actor.toLowerCase(), actorName: actor, message, targetId: 'legacy-target-' + id, createdAt });
}
const coinHistory = 'Änderung: -1 PP · +9 GP. Vorher: 10 PP · Wert 100 gp · Gewicht 0,2 lb. Nachher: 9 PP · 9 GP · Wert 99 gp · Gewicht 0,36 lb.';
const records = Object.freeze([
  record('quantity', 'item_quantity_changed', 'Mira', '„Pfeile“ geändert. Menge: 140 → 170; Stack-Gewicht: 14 lb → 17 lb; Stack-Wert: 1,4 gp → 1,7 gp', at(18, 42)),
  record('purchase', 'item_purchased', 'Jonas', `1x „Heiltrank“ in „Gruppenwagen“ gekauft. Preis 1 GP. Bezahlt 1 PP. Rückgeld 9 GP. ${coinHistory}`, at(18, 38)),
  record('transfer', 'currency_transferred', 'Mira', '3 GP von „Miras Tasche“ nach „Gruppenwagen“ übertragen. Quelle: Änderung: -3 GP. Vorher: 8 GP · Wert 8 gp · Gewicht 0,16 lb. Nachher: 5 GP · Wert 5 gp · Gewicht 0,1 lb. Ziel: Änderung: +3 GP. Vorher: 2 GP · Wert 2 gp · Gewicht 0,04 lb. Nachher: 5 GP · Wert 5 gp · Gewicht 0,1 lb.', at(18, 30)),
  record('image', 'item_image_updated', 'Mira', 'Bild von „Stab der Funken“ gesetzt.', at(18, 26)),
  record('edit', 'item_updated', 'Jonas', '„Reisebeutel“ geändert. Name: Reisebeutel → Beutel mit Heilerbesteck; Gewicht/Stück: 1 lb → 1,5 lb; Wert/Stück: 2 gp → 5 gp; Beschreibung geändert; Notizen geändert Ressourcen: Verbände 7/12, shortRest, 2', at(21, 12, -1)),
  record('sale', 'item_sold', 'Nora', `Verkauft aus „Beute“: 2x Silberlöffel; 3x Leder; 1x Seil; 4x Glasperle; 1x Schmuckkästchen; 2x Fell. Erlös: 12 GP · 5 SP. ${coinHistory}`, at(20, 45, -1)),
  record('rest', 'item_resources_recovered', 'Mira', 'Long Rest: 3 Exemplar(e) regeneriert. 2x Stab der Funken: Ladungen 3/3; 1x Healer\'s Kit: Anwendungen 7/10', at(8, 0, -1)),
  record('legacy', 'old_import_event', 'Nora', 'Älterer Originaleintrag mit „einem sehr langen Gegenstandsnamen“, 1.234,56 GP und Zeilenumbruch.\n<img src="https://audit-untrusted.test/tracker.png" onerror="window.auditInjected=true">\nhttps://example.test/' + 'sehrlangerlink'.repeat(30), at(17, 15, -2)),
]);

declare global { interface Window { auditEvents: string[]; auditRecords: readonly AuditLogEntry[]; auditInjected?: boolean } }
window.auditEvents = [];
const displayRecords = options.has('many') ? Object.freeze(Array.from({ length: 500 }, (_, index) => record(`mass-${index}`, 'item_quantity_changed', 'Mira', `„Prüfgegenstand #${index}“ geändert. Menge: 140 → 170`, at(18, 42) - index * 60000))) : records;
window.auditRecords = displayRecords;

function Fixture() {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<AuditLogEntry[]>(options.has('loading') || options.has('error') ? [] : [...displayRecords]);
  const [filters, setFilters] = useState<AuditLogFilters>({ category: 'all', actorUid: 'all', search: '' });
  const [limit, setLimit] = useState(options.has('cap') || options.has('many') ? 500 : 50);
  const [fullyLoaded, setFullyLoaded] = useState(options.has('cap') || options.has('many'));
  const loading = options.has('loading');
  return <main className="min-h-screen p-8" style={{ background: dark ? '#16110c' : '#f6edce', color: dark ? '#f3e7c8' : '#2d2116', fontFamily: 'ui-sans-serif, system-ui, sans-serif' }}>
    <h1 className="text-2xl font-black">Inventar · lokaler Logtest</h1><p className="my-4">Diese Vorschau verwendet erfundene Einträge und keine Firebase-Verbindung.</p>
    <button className="rounded-xl border px-4 py-2" onClick={() => setOpen(true)}>Aktivitätslog öffnen</button>
    {open && <AuditLogDialog entries={entries} limit={limit} fullyLoaded={fullyLoaded} loading={loading} error={options.has('error') ? 'Test: Server nicht erreichbar.' : null}
      filters={filters} onFiltersChange={setFilters}
      onLoadMore={() => { window.auditEvents.push('load-more'); setLimit(previous => Math.min(500, previous + 50)); setEntries(previous => [...previous, record('older', 'bag_created', 'Mira', 'Mira hat die Tasche „Reisekasse“ erstellt.', at(10, 0, -3))]); setFullyLoaded(true); }}
      onClose={() => { window.auditEvents.push('close'); setOpen(false); }} isDark={dark}
      panelClass={dark ? 'border-[#7b6237]/50 bg-[#241a12] shadow-black/40' : 'border-[#8a6a35]/35 bg-[#f8edcf] shadow-[#6d4d24]/20'}
      inputClass={dark ? 'border-[#806337]/60 bg-[#1a130d] text-[#f3e7c8] placeholder:text-[#8f7e5e] focus:border-[#d2a94d] focus:outline-none' : 'border-[#a47b39]/45 bg-[#fff8df] text-[#2d2116] placeholder:text-[#9a7a4b] focus:border-[#8a5c14] focus:outline-none'}
      secondaryButton={`inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 ${dark ? 'border-[#8d713e]/60 bg-[#2f2316] text-[#f3e7c8] hover:bg-[#3b2b1b]' : 'border-[#9b7339]/45 bg-[#f1ddb3] text-[#382615] hover:bg-[#e5cd9d]'}`}
      mutedText={dark ? 'text-[#c8b98f]' : 'text-[#6a5130]'} />}
  </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
