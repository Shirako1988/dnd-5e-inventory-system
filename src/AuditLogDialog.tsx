import { useEffect, useMemo, useRef } from 'react';
import {
  Activity, ArrowLeftRight, Backpack, ChevronRight, Coins, History, Image, LoaderCircle,
  Minus, Package, PackagePlus, Pencil, Plus, RotateCcw, Search, ShieldCheck, ShoppingCart,
  Sparkles, Sun, Trash2, UserCheck, UserMinus, UserRound, Users, Wrench, X, type LucideIcon,
} from 'lucide-react';
import {
  auditCategory, auditCategoryLabel, auditCategoryOptions, auditDateTime, auditIsoTime,
  auditTime, groupAuditEntries, normalizeAuditSearch, presentAuditEntry,
  type AuditLogCategory, type AuditLogEntry, type AuditPresentation,
} from './auditLog';

export type AuditLogFilters = { category: AuditLogCategory; actorUid: string; search: string };
type Props = {
  entries: AuditLogEntry[]; limit: number; fullyLoaded: boolean; loading: boolean; error: string | null;
  filters: AuditLogFilters; onFiltersChange: (filters: AuditLogFilters) => void; onLoadMore: () => void; onClose: () => void;
  isDark: boolean; panelClass: string; inputClass: string; secondaryButton: string; mutedText: string;
};

function actionIcon(entry: AuditLogEntry): LucideIcon {
  const type = entry.type;
  if (type.includes('_image_') || type === 'image_undo') return Image;
  if (type.endsWith('_undo')) return RotateCcw;
  if (type === 'item_purchased') return ShoppingCart;
  if (type === 'item_sold') return Coins;
  if (type.endsWith('_deleted') || type === 'member_removed') return type === 'member_removed' ? UserMinus : Trash2;
  if (type === 'item_moved' || type === 'currency_transferred' || type === 'currency_converted') return ArrowLeftRight;
  if (type === 'item_created') return PackagePlus;
  if (type === 'item_quantity_changed') return Package;
  if (type === 'item_resource_used' || type === 'currency_removed') return Minus;
  if (type === 'item_resource_restored') return Sparkles;
  if (type === 'item_resources_recovered') return Sun;
  if (type === 'currency_added') return Plus;
  if (type === 'member_approved') return UserCheck;
  if (type.includes('repaired')) return Wrench;
  if (type === 'join_code_rotated') return ShieldCheck;
  if (type.endsWith('_updated')) return Pencil;
  return ({ items: Package, currency: Coins, bags: Backpack, members: Users, campaign: History, system: Activity, all: Activity })[auditCategory(entry)];
}

function categoryColor(category: AuditLogCategory, dark: boolean) {
  if (category === 'currency') return dark ? 'border-yellow-600/35 bg-yellow-950/45 text-yellow-200' : 'border-yellow-700/25 bg-yellow-100 text-yellow-900';
  if (category === 'items') return dark ? 'border-sky-600/35 bg-sky-950/45 text-sky-200' : 'border-sky-700/20 bg-sky-100 text-sky-900';
  if (category === 'bags') return dark ? 'border-amber-600/35 bg-amber-950/45 text-amber-200' : 'border-amber-700/20 bg-amber-100 text-amber-900';
  if (category === 'members') return dark ? 'border-emerald-600/35 bg-emerald-950/45 text-emerald-200' : 'border-emerald-700/20 bg-emerald-100 text-emerald-900';
  if (category === 'campaign') return dark ? 'border-violet-600/35 bg-violet-950/45 text-violet-200' : 'border-violet-700/20 bg-violet-100 text-violet-900';
  return dark ? 'border-stone-500/35 bg-stone-900 text-stone-200' : 'border-stone-600/20 bg-stone-100 text-stone-800';
}

function QuotedText({ text }: { text: string }) {
  return <>{text.split(/(„[^„“]*“)/g).map((part, index) => part.startsWith('„') && part.endsWith('“') ? <strong key={index} className="font-bold">{part}</strong> : part)}</>;
}

const fieldNames: Record<string, string> = { 'Stack-Gewicht': 'Gewicht gesamt', 'Stack-Wert': 'Wert gesamt', 'Gewicht/Stück': 'Gewicht pro Stück', 'Volumen/Stück': 'Volumen pro Stück', 'Wert/Stück': 'Wert pro Stück' };

function LogCard({ entry, view, isDark, mutedText }: { entry: AuditLogEntry; view: AuditPresentation; isDark: boolean; mutedText: string }) {
  const Icon = actionIcon(entry);
  const category = auditCategory(entry);
  const surface = isDark ? 'border-[#7b6237]/40 bg-[#21190f]' : 'border-[#9b7339]/30 bg-[#fff9e8]';
  const inset = isDark ? 'border-[#7b6237]/30 bg-black/20' : 'border-[#9b7339]/20 bg-white/40';
  const divider = isDark ? 'border-[#7b6237]/30' : 'border-[#9b7339]/25';
  const lines = view.lines.slice(0, 4), moreLines = view.lines.slice(4);
  return <article aria-label={`${view.title} · ${entry.actorName || 'Unbekannt'}`} className={`min-w-0 rounded-2xl border p-3.5 sm:p-4 ${surface}`}>
    <header className="flex min-w-0 items-start gap-3">
      <div aria-hidden="true" className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${categoryColor(category, isDark)}`}><Icon className="h-5 w-5" /></div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h3 className="text-base font-black leading-snug">{view.title}</h3>
          <time dateTime={auditIsoTime(entry.createdAt)} title={auditDateTime(entry.createdAt)} className={`shrink-0 text-xs tabular-nums ${mutedText}`}>{auditTime(entry.createdAt)}</time>
        </div>
        <div className={`mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs ${mutedText}`}>
          <span className="inline-flex min-w-0 items-center gap-1.5 break-words"><UserRound aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />{entry.actorName || 'Unbekannt'}</span>
          <span aria-hidden="true">·</span><span>{auditCategoryLabel(category)}</span>
        </div>
      </div>
    </header>

    {view.summary && <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]"><QuotedText text={view.summary} /></p>}

    {view.facts.length > 0 && <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
      {view.facts.map(fact => <div key={fact.label} className={`min-w-0 rounded-xl border px-3 py-2 ${inset}`}>
        <dt className={`text-xs ${mutedText}`}>{fact.label}</dt>
        <dd className="mt-1 text-sm font-bold tabular-nums [overflow-wrap:anywhere]">{fact.value}</dd>
      </div>)}
    </dl>}

    {view.changes.length > 0 && <div className={`mt-3 overflow-hidden rounded-xl border ${inset}`}>
      <table className="w-full table-fixed text-left text-sm">
        <caption className="sr-only">Änderungen</caption>
        <thead className={`text-xs ${mutedText}`}><tr><th className="w-[34%] px-3 py-2 font-semibold">Feld</th><th className="w-[30%] px-2 py-2 font-semibold">Vorher</th><th className="px-2 py-2 font-semibold">Nachher</th></tr></thead>
        <tbody>{view.changes.map((change, index) => <tr key={index} className={`border-t align-top ${divider}`}>
          <th scope="row" className="px-3 py-2 font-medium [overflow-wrap:anywhere]">{fieldNames[change.label] ?? change.label}</th>
          <td className={`px-2 py-2 tabular-nums [overflow-wrap:anywhere] ${mutedText}`}>{change.before}</td>
          <td className="px-2 py-2 font-bold tabular-nums [overflow-wrap:anywhere]">{change.after}{change.delta && <span className={`mt-1 block w-fit rounded-md px-1.5 py-0.5 text-xs ${change.delta.startsWith('+') ? isDark ? 'bg-emerald-950 text-emerald-200' : 'bg-emerald-100 text-emerald-900' : isDark ? 'bg-amber-950 text-amber-200' : 'bg-amber-100 text-amber-900'}`}>{change.delta}</span>}</td>
        </tr>)}</tbody>
      </table>
    </div>}

    {view.lines.length > 0 && <div className="mt-3 text-sm leading-relaxed [overflow-wrap:anywhere]">
      <ul className="space-y-1.5">{lines.map((line, index) => <li key={index} className="flex items-start gap-2"><span aria-hidden="true" className={`mt-2 h-1 w-1 shrink-0 rounded-full bg-current ${mutedText}`} /><span><QuotedText text={line} /></span></li>)}</ul>
      {moreLines.length > 0 && <details className="mt-2"><summary className="cursor-pointer py-1 text-sm font-semibold">Weitere {moreLines.length} Einträge anzeigen</summary><ul className="mt-2 space-y-1.5">{moreLines.map((line, index) => <li key={index}><QuotedText text={line} /></li>)}</ul></details>}
    </div>}

    {view.wallets.length > 0 && <div className={`mt-3 grid gap-2 ${view.wallets.length > 1 ? 'sm:grid-cols-2' : ''}`}>
      {view.wallets.map((wallet, index) => <div key={index} className={`min-w-0 rounded-xl border px-3 py-2.5 ${inset}`}>
        <div className={`mb-1.5 flex items-center gap-1.5 text-xs font-semibold ${mutedText}`}><Coins aria-hidden="true" className="h-3.5 w-3.5" />{wallet.label}</div>
        <div className="flex flex-wrap gap-1.5">{wallet.change.split(' · ').map((change, i) => <span key={i} className={`rounded-md px-2 py-1 text-sm font-bold tabular-nums ${change.startsWith('+') ? isDark ? 'bg-emerald-950/75 text-emerald-200' : 'bg-emerald-100 text-emerald-950' : change.startsWith('-') ? isDark ? 'bg-amber-950/75 text-amber-200' : 'bg-amber-100 text-amber-950' : ''}`}>{change}</span>)}</div>
        <details className="mt-2 text-sm"><summary className={`cursor-pointer py-1 ${mutedText}`}>Bestand vorher / nachher</summary>
          <dl className="mt-2 space-y-2 [overflow-wrap:anywhere]"><div><dt className={`text-xs ${mutedText}`}>Vorher</dt><dd className="mt-0.5 tabular-nums">{wallet.before}</dd></div><div><dt className={`text-xs ${mutedText}`}>Nachher</dt><dd className="mt-0.5 font-semibold tabular-nums">{wallet.after}</dd></div></dl>
        </details>
      </div>)}
    </div>}

    <details className={`group/original mt-3 border-t pt-2 text-xs ${divider} ${mutedText}`}>
      <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 py-1.5 font-semibold"><ChevronRight aria-hidden="true" className="h-3.5 w-3.5 transition-transform group-open/original:rotate-90" />Originaleintrag</summary>
      <div className="mt-2 space-y-3 pb-1">
        <p className="whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">{entry.message}</p>
        <dl className="grid gap-1.5 [overflow-wrap:anywhere]">
          <div><dt className="inline font-semibold">Zeitpunkt: </dt><dd className="inline">{auditDateTime(entry.createdAt)}</dd></div>
          <div><dt className="inline font-semibold">Technischer Typ: </dt><dd className="inline font-mono">{entry.type}</dd></div>
          {entry.targetId && <div><dt className="inline font-semibold">Ziel-ID: </dt><dd className="inline font-mono">{entry.targetId}</dd></div>}
          <div><dt className="inline font-semibold">Eintrag-ID: </dt><dd className="inline font-mono">{entry.id}</dd></div>
        </dl>
      </div>
    </details>
  </article>;
}

export default function AuditLogDialog({ entries, limit, fullyLoaded, loading, error, filters, onFiltersChange, onLoadMore, onClose, isDark, panelClass, inputClass, secondaryButton, mutedText }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    function keydown(event: KeyboardEvent) {
      if (event.key === 'Escape') { event.preventDefault(); close.current(); }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), summary, [tabindex="0"]') ?? []).filter(element => element.getClientRects().length > 0);
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (!first) return;
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || document.activeElement === panel.current)) { event.preventDefault(); first.focus(); }
    }
    document.addEventListener('keydown', keydown);
    return () => { document.removeEventListener('keydown', keydown); if (previousFocus?.isConnected) previousFocus.focus(); };
  }, []);
  useEffect(() => { list.current?.scrollTo({ top: 0 }); }, [filters.category, filters.actorUid, filters.search]);

  const prepared = useMemo(() => entries.map(entry => {
    const view = presentAuditEntry(entry);
    return { entry, view, createdAt: entry.createdAt, search: normalizeAuditSearch(`${entry.message} ${entry.actorName} ${entry.type} ${view.title} ${auditCategoryLabel(auditCategory(entry))}`) };
  }), [entries]);
  const actors = useMemo(() => {
    const names = new Map<string, string>();
    for (const { entry } of prepared) if (!names.has(entry.actorUid)) names.set(entry.actorUid, entry.actorName || 'Unbekannt');
    return [...names].sort((a, b) => a[1].localeCompare(b[1], 'de', { sensitivity: 'base' }));
  }, [prepared]);
  const filtered = useMemo(() => {
    const search = normalizeAuditSearch(filters.search);
    return prepared.filter(({ entry, search: text }) => (filters.category === 'all' || auditCategory(entry) === filters.category)
      && (filters.actorUid === 'all' || entry.actorUid === filters.actorUid) && (!search || text.includes(search)));
  }, [prepared, filters.category, filters.actorUid, filters.search]);
  const groups = useMemo(() => groupAuditEntries(filtered), [filtered]);
  const hasFilters = filters.category !== 'all' || filters.actorUid !== 'all' || Boolean(filters.search.trim());
  const inset = isDark ? 'border-[#7b6237]/35 bg-[#1d150e]/60' : 'border-[#9b7339]/25 bg-[#fff8df]/65';
  const divider = isDark ? 'border-[#7b6237]/30' : 'border-[#9b7339]/25';

  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2.5 backdrop-blur-sm sm:p-4">
    <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="activity-log-title" className={`flex max-h-[calc(100dvh-1.25rem)] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border p-4 shadow-2xl outline-none sm:max-h-[92dvh] sm:p-5 ${panelClass}`}>
      <header className="mb-4 flex shrink-0 items-start justify-between gap-3">
        <div className="min-w-0"><h2 id="activity-log-title" className="flex items-center gap-2 text-xl font-black sm:text-2xl"><History aria-hidden="true" className="h-5 w-5 shrink-0 sm:h-6 sm:w-6" />Aktivitätslog</h2>
          <p role="status" className={`mt-1 text-sm ${mutedText}`}>{hasFilters ? `${filtered.length} Treffer · ` : ''}{entries.length} Einträge geladen · neueste zuerst</p>
        </div>
        <button type="button" className={`${secondaryButton} shrink-0 px-3 py-2`} onClick={onClose} aria-label="Aktivitätslog schließen"><X aria-hidden="true" className="h-4 w-4" /><span className="hidden sm:inline">Schließen</span></button>
      </header>

      <div className={`mb-3 grid shrink-0 grid-cols-2 gap-2.5 rounded-2xl border p-3 sm:grid-cols-[1fr_1fr_1.7fr_auto] ${inset}`}>
        <label className="min-w-0 space-y-1 text-xs"><span className={mutedText}>Kategorie</span>
          <select aria-label="Kategorie" className={`w-full rounded-xl border px-2 py-2 text-sm ${inputClass}`} value={filters.category} onChange={event => onFiltersChange({ ...filters, category: event.target.value as AuditLogCategory })}>{auditCategoryOptions.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}</select>
        </label>
        <label className="min-w-0 space-y-1 text-xs"><span className={mutedText}>Person</span>
          <select aria-label="Person" className={`w-full rounded-xl border px-2 py-2 text-sm ${inputClass}`} value={filters.actorUid} onChange={event => onFiltersChange({ ...filters, actorUid: event.target.value })}><option value="all">Alle Personen</option>{actors.map(([uid, name]) => <option key={uid} value={uid}>{name}</option>)}{filters.actorUid !== 'all' && !actors.some(([uid]) => uid === filters.actorUid) && <option value={filters.actorUid}>Zuvor ausgewählte Person</option>}</select>
        </label>
        <label className="col-span-2 min-w-0 space-y-1 text-xs sm:col-span-1"><span className={mutedText}>Suche</span>
          <div className="relative"><Search aria-hidden="true" className={`pointer-events-none absolute left-3 top-2.5 h-4 w-4 ${mutedText}`} /><input type="search" aria-label="Suche" className={`w-full rounded-xl border py-2 pl-9 pr-3 text-sm ${inputClass}`} value={filters.search} onChange={event => onFiltersChange({ ...filters, search: event.target.value })} placeholder="Item, Tasche, Person oder Aktion …" /></div>
        </label>
        <button type="button" className={`${secondaryButton} col-span-2 self-end px-3 py-2 sm:col-span-1`} disabled={!hasFilters} onClick={() => onFiltersChange({ category: 'all', actorUid: 'all', search: '' })}><RotateCcw aria-hidden="true" className="h-4 w-4" />Filter zurücksetzen</button>
      </div>

      <div ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
        {error && <div role="alert" className={`mb-3 rounded-xl border p-3 text-sm ${isDark ? 'border-red-500/40 bg-red-950/40 text-red-100' : 'border-red-700/30 bg-red-50 text-red-950'}`}><p className="font-bold">Das Aktivitätslog konnte nicht geladen werden.</p><p className="mt-1">Schließe das Fenster und öffne es erneut, um es noch einmal zu versuchen.</p><details className="mt-2 text-xs"><summary className="cursor-pointer">Fehlermeldung</summary><p className="mt-1 [overflow-wrap:anywhere]">{error}</p></details></div>}
        {groups.map(group => <section key={group.key} aria-label={group.label} className="mb-4">
          <div className={`sticky top-0 z-10 mb-2 flex items-center justify-between gap-2 px-1 py-2 text-xs font-bold backdrop-blur-md ${isDark ? 'bg-[#241a12]/95 text-[#d9c99f]' : 'bg-[#f6edce]/95 text-[#684e2d]'}`}><h3>{group.label}</h3><span className="shrink-0 font-normal">{group.entries.length} {group.entries.length === 1 ? 'Aktion' : 'Aktionen'}</span></div>
          <div className="space-y-2.5">{group.entries.map(({ entry, view }) => <LogCard key={entry.id} entry={entry} view={view} isDark={isDark} mutedText={mutedText} />)}</div>
        </section>)}
        {!filtered.length && !error && <div className={`rounded-2xl border px-4 py-10 text-center ${divider} ${mutedText}`}>
          {loading ? <><LoaderCircle aria-hidden="true" className="mx-auto mb-3 h-7 w-7 animate-spin" /><p className="font-bold">Einträge werden geladen …</p></> : <><Search aria-hidden="true" className="mx-auto mb-3 h-7 w-7 opacity-60" /><p className="font-bold">{hasFilters ? 'Keine passenden Einträge' : 'Noch keine Einträge'}</p><p className="mt-2 text-sm">{hasFilters ? 'Ändere die Filter oder lade ältere Einträge.' : 'Neue Aktionen erscheinen hier, sobald sie protokolliert wurden.'}</p></>}
        </div>}
      </div>

      <footer className={`mt-3 flex shrink-0 flex-wrap items-center justify-between gap-2 border-t pt-3 ${divider}`}>
        <p className={`max-w-lg text-xs leading-relaxed ${mutedText}`}>Suche und Filter gelten für die geladenen Einträge.{limit >= 500 ? ' Angezeigt werden die höchstens 500 neuesten Einträge.' : fullyLoaded && entries.length ? ' Alle verfügbaren Einträge sind geladen.' : ''}</p>
        <button type="button" className={`${secondaryButton} w-full px-3 py-2 sm:w-auto`} onClick={onLoadMore} disabled={loading || fullyLoaded || limit >= 500}>{loading ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Plus aria-hidden="true" className="h-4 w-4" />}{loading ? 'Wird geladen …' : 'Ältere Einträge laden'}</button>
      </footer>
    </div>
  </div>;
}
