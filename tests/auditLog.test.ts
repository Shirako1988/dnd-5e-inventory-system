import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditCategory, auditCategoryFromType, auditDateTime, auditIsoTime, auditTypeLabel, groupAuditEntries, normalizeAuditSearch, presentAuditEntry, type AuditLogEntry } from '../src/auditLog';

const entry = (type: string, message: string, extra = {}): AuditLogEntry => ({ id: 'legacy-log', actorUid: 'mira', actorName: 'Mira', type, targetId: 'old-item', message, createdAt: 123, ...extra });
const before = '10 PP · Wert 100 gp · Gewicht 0,2 lb';
const after = '9 PP · 9 GP · Wert 99 gp · Gewicht 0,36 lb';
const wallet = `Änderung: -1 PP · +9 GP. Vorher: ${before}. Nachher: ${after}.`;

test('quantity changes show exact old/new values and a safe difference without changing the saved entry', () => {
  const saved = Object.freeze(entry('item_quantity_changed', '„Pfeile“ geändert. Menge: 140 → 170; Stack-Gewicht: 14 lb → 17 lb; Stack-Wert: 1,4 gp → 1,7 gp'));
  const original = JSON.stringify(saved);
  const view = presentAuditEntry(saved);
  assert.equal(view.title, 'Menge geändert');
  assert.equal(view.summary, '„Pfeile“');
  assert.deepEqual(view.changes[0], { label: 'Menge', before: '140', after: '170', delta: '+30' });
  assert.deepEqual(view.changes[1], { label: 'Stack-Gewicht', before: '14 lb', after: '17 lb' });
  assert.equal(JSON.stringify(saved), original);
  assert.equal(presentAuditEntry(entry('item_quantity_changed', '„Pfeile“ geändert. Menge: 170 → 0')).changes[0].delta, '−170');
});

test('multi-field legacy edits retain decimals, punctuation, text changes and resource definitions', () => {
  const view = presentAuditEntry(entry('item_updated', '„Dr. Fausts Kit“ geändert. Name: Dr. Fausts Kit → Kit; mit Zusatz; Gewicht/Stück: — → 0,5 lb; Beschreibung geändert Ressourcen: Verbände 7/12, shortRest, 2'));
  assert.deepEqual(view.changes, [{ label: 'Name', before: 'Dr. Fausts Kit', after: 'Kit; mit Zusatz' }, { label: 'Gewicht/Stück', before: '—', after: '0,5 lb' }]);
  assert.deepEqual(view.lines, ['Beschreibung geändert', 'Ressourcen: Verbände 7/12, shortRest, 2']);
});

test('ambiguous and unsupported old edit formats retain their complete wording', () => {
  for (const message of ['„Name“ geändert. Name: alt → neu → anders', '„Item“ geändert. Neuartiges Feld: a → b', '„Ein „Zitat“ im Namen“ geändert. Menge: 1 → 2']) {
    const view = presentAuditEntry(entry('item_updated', message));
    assert.equal(view.summary, message);
    assert.deepEqual(view.changes, []);
  }
});

test('purchase presentation separates price, payment, change and full wallet history', () => {
  const view = presentAuditEntry(entry('item_purchased', `1x „Heiltrank“ in „Gruppenwagen“ gekauft. Preis 1.234,56 GP. Bezahlt 124 PP. Rückgeld 5 GP · 4 SP · 4 CP. ${wallet}`));
  assert.equal(view.summary, '1x „Heiltrank“ in „Gruppenwagen“');
  assert.deepEqual(view.facts, [{ label: 'Preis', value: '1.234,56 GP' }, { label: 'Bezahlt', value: '124 PP' }, { label: 'Rückgeld', value: '5 GP · 4 SP · 4 CP' }]);
  assert.deepEqual(view.wallets, [{ label: 'Münzbestand', change: '-1 PP · +9 GP', before, after }]);
});

test('currency transfers keep source and destination balances distinct', () => {
  const source = '3 GP von „Miras Tasche“ nach „Gruppenwagen“ übertragen.';
  const other = 'Änderung: +3 GP. Vorher: 1 GP · Wert 1 gp · Gewicht 0,02 lb. Nachher: 4 GP · Wert 4 gp · Gewicht 0,08 lb.';
  const view = presentAuditEntry(entry('currency_transferred', `${source} Quelle: ${wallet} Ziel: ${other}`));
  assert.equal(view.summary, source);
  assert.equal(view.wallets.length, 2);
  assert.equal(view.wallets[0].label, 'Quelle');
  assert.equal(view.wallets[0].before, before);
  assert.equal(view.wallets[1].label, 'Ziel');
  assert.equal(view.wallets[1].change, '+3 GP');
  assert.equal(view.wallets[1].after, '4 GP · Wert 4 gp · Gewicht 0,08 lb');
});

test('wallet-like free text and unrecognized currency formats are not silently removed', () => {
  const text = 'Alter Import. Änderung: frei. Vorher: unbekannt. Nachher: unbekannt.';
  const view = presentAuditEntry(entry('currency_updated', text));
  assert.equal(view.summary, text);
  assert.deepEqual(view.wallets, []);
});

test('sales retain every specimen, proceeds and coin changes', () => {
  const view = presentAuditEntry(entry('item_sold', `Verkauft aus „Beute“: 2x Dr. Fausts Buch; 1x Seil; mit Haken; 3x Leder. Erlös: 12 GP · 5 SP. ${wallet}`));
  assert.equal(view.summary, 'Verkauft aus „Beute“');
  assert.deepEqual(view.lines, ['2x Dr. Fausts Buch', '1x Seil; mit Haken', '3x Leder']);
  assert.deepEqual(view.facts, [{ label: 'Erlös', value: '12 GP · 5 SP' }]);
  assert.equal(view.wallets.length, 1);
});

test('bag rights and names retain the exact before/after permissions', () => {
  const view = presentAuditEntry(entry('bag_updated', 'Mira hat die Tasche „Reisebeutel“ geändert. Details: Name: Reisebeutel → Miras Beutel; Öffnen: Alle → Ausgewählte: Mira, Jonas; Bearbeiten: Alle → Nur DM. Aktueller Name: „Miras Beutel“.'));
  assert.equal(view.summary, 'die Tasche „Reisebeutel“ geändert');
  assert.equal(view.facts[0].value, 'Miras Beutel');
  assert.deepEqual(view.changes[2], { label: 'Bearbeiten', before: 'Alle', after: 'Nur DM' });
});

test('rest reports keep all resource stacks, including names with punctuation', () => {
  const view = presentAuditEntry(entry('item_resources_recovered', 'Long Rest: 3 Exemplar(e) regeneriert. 2x Stab; mit Runen: Ladungen 3/3; 1x Healer\'s Kit: Anwendungen 7/10'));
  assert.equal(view.summary, 'Long Rest: 3 Exemplar(e) regeneriert.');
  assert.deepEqual(view.lines, ['2x Stab; mit Runen: Ladungen 3/3', "1x Healer's Kit: Anwendungen 7/10"]);
});

test('missing categories, image events, and future log types have readable fallbacks', () => {
  assert.equal(auditCategory(entry('item_resource_used', 'alt')), 'items');
  assert.equal(auditCategory(entry('currency_updated', 'alt')), 'currency');
  assert.equal(auditCategoryFromType('join_code_rotated'), 'system');
  assert.equal(auditTypeLabel('item_image_updated'), 'Item-Bild geändert');
  assert.equal(auditTypeLabel('image_undo'), 'Bild wiederhergestellt');
  const text = '<img src="https://attacker.test/x" onerror="alert(1)">\nUnbekannter Originaltext.';
  assert.equal(presentAuditEntry(entry('future_import_event', text)).summary, text);
  assert.equal(auditTypeLabel('future_import_event'), 'Future import event');
  assert.equal(auditTypeLabel('constructor'), 'Constructor');
  assert.equal(auditTypeLabel('__proto__'), 'Proto');
});

test('day groups sort a copy, respect local calendar boundaries, and retain unknown dates', () => {
  const now = new Date(2026, 2, 30, 0, 10).getTime();
  const data = Object.freeze([
    { id: 'old', createdAt: new Date(2026, 2, 28, 23, 59).getTime() },
    { id: 'invalid', createdAt: NaN },
    { id: 'today', createdAt: now - 60_000 },
    { id: 'yesterday', createdAt: new Date(2026, 2, 29, 0, 15).getTime() },
  ]);
  const groups = groupAuditEntries([...data], now);
  assert.ok(groups[0].label.startsWith('Heute'));
  assert.ok(groups[1].label.startsWith('Gestern'));
  assert.equal(groups[2].entries[0].id, 'old');
  assert.equal(groups[3].label, 'Ohne Datum');
  assert.equal(data[0].id, 'old');
  assert.equal(groups.flatMap(group => group.entries).length, data.length);
  assert.equal(auditDateTime(NaN), 'Zeit unbekannt');
  assert.equal(auditIsoTime(1e16), undefined);
  assert.equal(auditIsoTime(0), '1970-01-01T00:00:00.000Z');
});

test('search tolerates German accents and case while preserving the original data', () => {
  assert.equal(normalizeAuditSearch('  MÜNZEN Straße  '), 'munzen strasse');
});
