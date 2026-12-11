export type AuditLogCategory = 'all' | 'items' | 'currency' | 'bags' | 'members' | 'campaign' | 'system';
export type AuditLogEntry = {
  id: string; actorUid: string; actorName: string; type: string;
  category?: AuditLogCategory; targetId: string | null; message: string; createdAt: number;
};

export const auditCategoryOptions: { key: AuditLogCategory; label: string }[] = [
  { key: 'all', label: 'Alle Kategorien' }, { key: 'items', label: 'Items' },
  { key: 'currency', label: 'Münzen' }, { key: 'bags', label: 'Taschen' },
  { key: 'members', label: 'Mitglieder' }, { key: 'campaign', label: 'Kampagne' },
  { key: 'system', label: 'System' },
];

// Keep the existing categorization used when writing logs and importing backups.
export function auditCategoryFromType(type: string): AuditLogCategory {
  if (type.startsWith('item_')) return 'items';
  if (type.startsWith('currency_')) return 'currency';
  if (type.startsWith('bag_')) return 'bags';
  if (type.startsWith('member_')) return 'members';
  if (type.startsWith('campaign_')) return 'campaign';
  return 'system';
}

export function auditCategory(entry: AuditLogEntry): AuditLogCategory {
  return entry.category && entry.category !== 'all' && auditCategoryOptions.some(option => option.key === entry.category)
    ? entry.category : auditCategoryFromType(entry.type);
}

export function auditCategoryLabel(category: AuditLogCategory) {
  return auditCategoryOptions.find(option => option.key === category)?.label ?? 'System';
}

const typeLabels: Record<string, string> = {
  campaign_created: 'Kampagne erstellt', campaign_repaired: 'Daten repariert', campaign_deleted: 'Kampagne gelöscht',
  campaign_backup_exported: 'Backup exportiert', campaign_backup_mirror_connected: 'Backup-Mirror verbunden',
  campaign_backup_mirror_disconnected: 'Backup-Mirror getrennt', campaign_backup_import_selected: 'Backup-Import vorbereitet',
  campaign_backup_imported: 'Backup wiederhergestellt', campaign_trade_rates_updated: 'Handelskurs geändert',
  member_join_requested: 'Beitritt angefragt', member_approved: 'Spieler bestätigt', member_removed: 'Spieler entfernt',
  join_code_rotated: 'Beitrittscode erneuert', bag_created: 'Tasche erstellt', bag_updated: 'Tasche geändert', bag_deleted: 'Tasche gelöscht',
  item_linked: 'Inventar verknüpft', item_unlinked: 'Verknüpfung gelöst',
  item_created: 'Item hinzugefügt', item_purchased: 'Item gekauft', item_undo: 'Item-Aktion rückgängig',
  item_updated: 'Item geändert', item_deleted: 'Item gelöscht', item_moved: 'Item übertragen', item_stacked: 'Items zusammengeführt',
  item_quantity_changed: 'Menge geändert', item_resource_used: 'Ressource verbraucht', item_resource_restored: 'Ressource wiederhergestellt',
  item_resources_recovered: 'Ressourcen regeneriert', item_reordered: 'Item sortiert', item_sold: 'Verkaufsgut verkauft',
  item_image_updated: 'Item-Bild geändert', item_image_removed: 'Item-Bild entfernt',
  bag_image_updated: 'Taschenbild geändert', bag_image_removed: 'Taschenbild entfernt', image_undo: 'Bild wiederhergestellt',
  currency_added: 'Münzen hinzugefügt', currency_removed: 'Münzen entnommen', currency_converted: 'Münzen gewechselt',
  currency_transferred: 'Münzen übertragen', currency_undo: 'Münzen zurückgesetzt', currency_updated: 'Münzen geändert',
};

export function auditTypeLabel(type: string) {
  const label = typeLabels[type];
  if (typeof label === 'string') return label;
  const words = type.replace(/_/g, ' ').trim();
  return words ? words[0].toLocaleUpperCase('de-DE') + words.slice(1) : 'Aktion';
}

export type AuditFieldChange = { label: string; before: string; after: string; delta?: string };
export type AuditWalletChange = { label: string; change: string; before: string; after: string };
export type AuditPresentation = {
  title: string; summary: string; facts: { label: string; value: string }[];
  changes: AuditFieldChange[]; wallets: AuditWalletChange[]; lines: string[];
};

function withoutActor(message: string, actor: string) {
  const prefix = `${actor} hat `;
  return actor && message.startsWith(prefix) ? message.slice(prefix.length) : message;
}

const fieldLabels = 'Tasche|Name|Menge|Kategorie|Gewicht/Stück|Volumen/Stück|Wert/Stück|Stack-Gewicht|Stack-Wert|Beschreibung|Art|Max Gewicht|Max Volumen|Sichtbar|Hineinlegen|Öffnen|Bearbeiten';
const fieldBoundary = new RegExp(`; (?=(?:${fieldLabels}): |Beschreibung geändert|Notizen geändert)`);
const fieldPattern = new RegExp(`^(${fieldLabels}): (.+) → (.+)$`, 's');

function readFieldChanges(text: string): Pick<AuditPresentation, 'changes' | 'lines'> | null {
  const changes: AuditFieldChange[] = [];
  const lines: string[] = [];
  for (const part of text.split(fieldBoundary)) {
    if (['Beschreibung geändert', 'Notizen geändert', 'keine sichtbaren Feldänderungen'].includes(part)) {
      lines.push(part === 'keine sichtbaren Feldänderungen' ? 'Keine sichtbaren Feldänderungen.' : part);
      continue;
    }
    const match = part.match(fieldPattern);
    // Ambiguous or older formats keep their complete original wording instead.
    if (!match || match[2].includes(' → ') || match[3].includes(' → ')) return null;
    const row: AuditFieldChange = { label: match[1], before: match[2], after: match[3] };
    if (row.label === 'Menge' && /^\d+$/.test(row.before) && /^\d+$/.test(row.after)) {
      const before = Number(row.before), after = Number(row.after), delta = after - before;
      if (Number.isSafeInteger(before) && Number.isSafeInteger(after) && delta) row.delta = `${delta > 0 ? '+' : '−'}${Math.abs(delta).toLocaleString('de-DE')}`;
    }
    changes.push(row);
  }
  return { changes, lines };
}

/** Display-only adaptation of existing log text. The stored entry is never changed. */
export function presentAuditEntry(entry: AuditLogEntry): AuditPresentation {
  const raw = typeof entry.message === 'string' ? entry.message : '';
  const result: AuditPresentation = { title: auditTypeLabel(entry.type), summary: withoutActor(raw, entry.actorName), facts: [], changes: [], wallets: [], lines: [] };
  let body = raw.trim();

  if (entry.type.startsWith('currency_') || ['item_purchased', 'item_sold', 'item_undo'].includes(entry.type)) {
    body = body.replace(/(?:^|\s)(?:(Quelle|Ziel):\s*)?Änderung: ([^\r\n]*?)\. Vorher: ([^\r\n]*?)\. Nachher: ([^\r\n]*?)\.(?=\s*(?:Ziel:|$))/g,
      (original, label: string | undefined, change: string, before: string, after: string) => {
        if (!before.includes(' · Wert ') || !after.includes(' · Wert ')) return original;
        result.wallets.push({ label: label ?? 'Münzbestand', change, before, after });
        return '';
      }).trim();
    result.summary = withoutActor(body, entry.actorName);
  }

  if (entry.type === 'item_purchased') {
    const purchase = body.match(/^(.*) gekauft\. Preis ([\d.,]+) GP\. Bezahlt (.*)\. Rückgeld (.*)\.$/s);
    if (purchase) {
      result.summary = purchase[1];
      result.facts = [{ label: 'Preis', value: `${purchase[2]} GP` }, { label: 'Bezahlt', value: purchase[3] }, { label: 'Rückgeld', value: purchase[4] }];
    }
  } else if (entry.type === 'item_sold') {
    const sale = body.match(/^(.*)\. Erlös: (.*)\.$/s);
    if (sale) {
      result.summary = sale[1]; result.facts = [{ label: 'Erlös', value: sale[2] }];
      const sold = sale[1].match(/^(Verkauft aus „[^„“]*“): (.+)$/s);
      if (sold) { result.summary = sold[1]; result.lines = sold[2].split(/; (?=\d+x )/); }
    }
  } else if (entry.type === 'item_updated' || entry.type === 'item_quantity_changed') {
    const item = body.match(/^„([^„“]*)“ geändert\. ([\s\S]+)$/);
    if (item) {
      const resourceStart = item[2].indexOf(' Ressourcen: ');
      const fields = readFieldChanges(resourceStart < 0 ? item[2] : item[2].slice(0, resourceStart));
      if (fields) {
        result.summary = `„${item[1]}“`;
        Object.assign(result, fields);
        if (resourceStart >= 0) result.lines.push(`Ressourcen: ${item[2].slice(resourceStart + 13)}`);
      }
    }
  } else if (entry.type === 'bag_updated') {
    const bag = body.match(/^(.*)\. Details: ([\s\S]*)\. Aktueller Name: „([^„“]*)“\.$/);
    const fields = bag && readFieldChanges(bag[2]);
    if (bag && fields) {
      result.summary = withoutActor(bag[1], entry.actorName);
      result.facts = [{ label: 'Tasche', value: bag[3] }];
      Object.assign(result, fields);
    }
  } else if (entry.type === 'item_resources_recovered') {
    const rest = body.match(/^((?:Short Rest|Long Rest|Dawn): \d+ Exemplar\(e\) regeneriert\.) ([\s\S]+)$/);
    if (rest) {
      result.summary = rest[1];
      result.lines = rest[2].split(/; (?=\d+x )/);
    }
  }
  return result;
}

export function normalizeAuditSearch(value: string) {
  return value.toLocaleLowerCase('de-DE').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').trim();
}

const timeFormatter = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const dateFormatter = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
function validDate(value: number) { if (typeof value !== 'number') return null; const date = new Date(value); return Number.isFinite(date.getTime()) ? date : null; }
function dayKey(date: Date) { return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`; }
export function auditTime(value: number) { const date = validDate(value); return date ? timeFormatter.format(date) : 'Zeit unbekannt'; }
export function auditDateTime(value: number) { const date = validDate(value); return date ? `${dateFormatter.format(date)}, ${timeFormatter.format(date)}` : 'Zeit unbekannt'; }
export function auditIsoTime(value: number) { return validDate(value)?.toISOString(); }

export function groupAuditEntries<T extends { createdAt: number }>(entries: T[], now = Date.now()): { key: string; label: string; entries: T[] }[] {
  const today = new Date(now), yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const groups = new Map<string, { key: string; label: string; entries: T[] }>();
  const sorted = [...entries].sort((a, b) => (validDate(b.createdAt)?.getTime() ?? -Infinity) - (validDate(a.createdAt)?.getTime() ?? -Infinity));
  for (const entry of sorted) {
    const date = validDate(entry.createdAt), key = date ? dayKey(date) : 'unknown';
    if (!groups.has(key)) {
      const relative = key === dayKey(today) ? 'Heute' : key === dayKey(yesterday) ? 'Gestern' : '';
      groups.set(key, { key, label: date ? `${relative ? relative + ' · ' : ''}${dateFormatter.format(date)}` : 'Ohne Datum', entries: [] });
    }
    groups.get(key)!.entries.push(entry);
  }
  return [...groups.values()];
}
