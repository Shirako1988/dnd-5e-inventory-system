import { sameStoredValue } from './itemEditGuard';
import type { Bag, InventoryItem } from './App';
import type { InventoryPlan, InventoryReader } from './inventoryStore';

// One entry per directly attached inventory. The parent never needs the child's items.
export const MAX_LINK_DEPTH = 4;
const round = (n: number) => Number(n.toFixed(4));
const cycle = 'Diese Verknüpfung würde einen Kreis bilden.';
const tooDeep = 'Es sind höchstens vier Verknüpfungen ineinander möglich.';
const invalid = 'Die Inventarverknüpfung ist unvollständig. Bitte den DM die Daten prüfen lassen.';
const depth = (b: Bag) => Math.max(0, ...Object.values(b.linkedDepths ?? {}));
export const hasLinks = (b: Bag) => !!b.parentLink || Object.keys(b.linkedWeights ?? {}).length > 0;
const isContainer = (b: Bag) => b.kind === 'container' || (!b.kind && b.type === 'dm');
function weight(b: Bag) {
  if (typeof b.currentWeight !== 'number' || !Number.isFinite(b.currentWeight) || b.currentWeight < 0)
    throw new Error('Bei „' + b.name + '“ fehlt ein gültiges Gewicht. Bitte den DM das Inventar öffnen und prüfen lassen.');
  return b.currentWeight;
}
export function cargoWeight(item: InventoryItem, parent?: Bag) {
  const base = item.quantity * (item.weightPerUnit ?? 0);
  return item.linkedBagId ? round(base + (parent?.linkedWeights?.[item.linkedBagId] ?? 0)) : base;
}
export function linkReason(parent: Bag, target: Bag, bags: Bag[], current?: string) {
  if (target.id === current) return '';
  if (target.id === parent.id) return 'Eigenes Inventar';
  if (target.parentLink) return 'Bereits verknüpft';
  if (typeof target.currentWeight !== 'number' || typeof parent.currentWeight !== 'number') return 'Gewicht fehlt';
  let cursor: Bag | undefined = parent;
  let length = 1 + depth(target);
  while (cursor?.parentLink) {
    const id: string = cursor.parentLink.bagId;
    if (id === target.id) return 'Kreisverknüpfung';
    if (++length > MAX_LINK_DEPTH) return 'Maximale Tiefe';
    cursor = bags.find(b => b.id === id);
    if (!cursor) return 'Übergeordnetes Inventar fehlt';
  }
  return length > MAX_LINK_DEPTH ? 'Maximale Tiefe' : '';
}

export function limitingParent(bag: Bag, bags: Bag[]) {
  let current = bag;
  let result: {name: string; free: number} | null = null;
  let free = isContainer(bag) && typeof bag.maxWeight === 'number' ? round(bag.maxWeight - (bag.currentWeight ?? 0)) : Infinity;
  for (let n = 0; current.parentLink && n < MAX_LINK_DEPTH; n++) {
    const parent = bags.find(b => b.id === current.parentLink!.bagId);
    if (!parent || typeof parent.currentWeight !== 'number') break;
    if (isContainer(parent) && typeof parent.maxWeight === 'number') {
      const remaining = round(parent.maxWeight - parent.currentWeight);
      if (remaining < free) {
        free = remaining;
        result = {name:parent.name, free:Math.max(0, free)};
      }
    }
    current = parent;
  }
  return result;
}

export function checkCapacity(before: Bag, after: Bag) {
  if (!isContainer(after)) return;
  for (const [field, limit, unit] of [['currentWeight','maxWeight',' lb'],['currentVolume','maxVolume',' Volumen']] as const) {
    const next = after[field] ?? 0, max = after[limit];
    if (typeof max === 'number' && next > max + 0.00001 && (next > (before[field] ?? 0) || before[limit] !== max || !isContainer(before))) {
      throw new Error('Der Behälter „' + after.name + '“ hat nicht genügend Kapazität (' + round(next) + ' / ' + max + unit + '). Es wurde nichts geändert.');
    }
  }
}

// Never collapse distinct notes, artwork, charges or additional item fields.
export function canRejoin(a: InventoryItem, b: InventoryItem) {
  function comparable(i: InventoryItem) {
    const { id, quantity, stackKey, orderIndex, resourceVersion, resourceRevision, createdAt, updatedAt, createdBy, updatedBy, ...rest } = i;
    return { ...rest, resources: i.resources ?? [] };
  }
  return !a.linkedBagId && !b.linkedBagId && a.id !== b.id && sameStoredValue(comparable(a), comparable(b));
}

export function splitForLink(current: InventoryItem, edited: InventoryItem, splitId: string) {
  if (current.linkedBagId || !edited.linkedBagId || current.quantity < 2 || edited.quantity !== current.quantity)
    throw new Error('Bitte die Menge vor dem Verknüpfen separat speichern.');
  return { rest: { ...current, quantity: current.quantity - 1 }, single: { ...edited, id: splitId, quantity: 1 } };
}

// Called inside the retryable transaction, before any write. Plans contain only
// the direct (empty item + coins) delta. Reconcile all affected branches once,
// bottom-up, so moving within a full ancestor is a zero net change there.
export async function resolveLinks(plan: InventoryPlan, read: InventoryReader, oldItems: Map<string, InventoryItem | null>) {
  const before = new Map<string, Bag>(), after = new Map<string, Bag>();
  const touched = new Map<string, Set<string>>();
  const load = async (id: string) => {
    if (!after.has(id)) {
      const bag = await read.bag(id);
      before.set(id, bag);
      after.set(id, { ...bag, ...plan.bags.get(id) });
    }
    return after.get(id)!;
  };
  const change = (parent: Bag, child: string) => {
    if (!touched.has(parent.id)) touched.set(parent.id, new Set());
    touched.get(parent.id)!.add(child);
  };
  for (const id of plan.bags.keys()) await load(id);
  for (const [id, next] of plan.items ?? []) {
    const old = oldItems.get(id);
    if (next?.linkedBagId && next.quantity !== 1) throw new Error('Ein verknüpfter Gegenstand hat immer die Menge 1.');
    if (next && (next.weightPerUnit ?? 0) !== (old?.weightPerUnit ?? 0) && (!Number.isFinite(next.weightPerUnit ?? 0) || (next.weightPerUnit ?? 0) < 0))
      throw new Error('Das Eigengewicht darf nicht negativ sein.');
    if (old?.linkedBagId === next?.linkedBagId && old?.bagId === next?.bagId) continue;
    if (old?.linkedBagId) {
      const child = await load(old.linkedBagId), parent = await load(old.bagId);
      if (child.parentLink?.itemId !== id || child.parentLink.bagId !== parent.id || parent.linkedWeights?.[child.id] !== weight(child)) throw new Error(invalid);
      child.parentLink = null;
      change(parent, child.id);
    }
    if (next?.linkedBagId) {
      const child = await load(next.linkedBagId), parent = await load(next.bagId);
      if (child.parentLink) throw new Error('Dieses Inventar ist bereits verknüpft. Bitte ein anderes auswählen.');
      if (parent.id === child.id) throw new Error(cycle);
      weight(child);
      child.parentLink = { bagId: parent.id, itemId: id };
      change(parent, child.id);
    }
  }

  // Load only ancestors of changed weight or structure, never descendants.
  for (const start of [...after.values()]) {
    if (!touched.has(start.id) && start.currentWeight === before.get(start.id)!.currentWeight) continue;
    let child = start;
    const visited = new Set([child.id]);
    while (child.parentLink) {
      const parent = await load(child.parentLink.bagId);
      if (visited.has(parent.id)) throw new Error(cycle);
      if (visited.size > MAX_LINK_DEPTH) throw new Error(tooDeep);
      visited.add(parent.id);
      if (before.get(child.id)!.parentLink?.bagId === parent.id && parent.linkedWeights?.[child.id] !== weight(before.get(child.id)!))
        throw new Error(invalid);
      change(parent, child.id);
      child = parent;
    }
  }
  const done = new Set<string>(), active = new Set<string>();
  function finish(bag: Bag) {
    if (done.has(bag.id)) return;
    if (active.has(bag.id)) throw new Error(cycle);
    active.add(bag.id);
    const old = before.get(bag.id)!;
    const patch = plan.bags.get(bag.id) ?? {};
    const changed: string[] = [];
    if (bag.parentLink !== old.parentLink) patch.parentLink = bag.parentLink;
    if (touched.has(bag.id)) {
      const weights = { ...old.linkedWeights }, depths = { ...old.linkedDepths };
      for (const id of touched.get(bag.id)!) {
        const child = after.get(id)!;
        if (child.parentLink?.bagId === bag.id) {
          finish(child);
          if (weight(child) === weights[id] && depth(child) + 1 === depths[id]) continue;
          weights[id] = weight(child);
          depths[id] = depth(child) + 1;
        } else {
          delete weights[id]; delete depths[id];
        }
        changed.push(id);
      }
      if (changed.length) {
        if (changed.length > 2) throw new Error('Bitte die Inventare einzeln verknüpfen.');
        bag.linkedDepths = patch.linkedDepths = depths;
        if (depth(bag) > MAX_LINK_DEPTH) throw new Error(tooDeep);
        bag.linkedWeights = patch.linkedWeights = weights;
        bag.linkedTotal = patch.linkedTotal = round(Object.values(weights).reduce((a,b) => a+b, 0));
        bag.currentWeight = patch.currentWeight = round(weight(bag) - (old.linkedTotal ?? 0) + bag.linkedTotal);
      }
    }
    if (hasLinks(bag) || hasLinks(old)) {
      if (weight(bag) < (bag.linkedTotal ?? 0) - 0.00001) throw new Error(invalid);
      if ((plan.items?.size && plan.bags.has(bag.id)) || patch.currency || changed.length || patch.currentWeight !== undefined || patch.parentLink !== undefined) {
        patch.linkRevision = (old.linkRevision ?? 0) + 1;
        patch.linkChanges = changed;
      }
    }
    checkCapacity(old, bag);
    if (Object.keys(patch).length) plan.bags.set(bag.id, patch);
    active.delete(bag.id); done.add(bag.id);
  }
  for (const bag of after.values()) finish(bag);
  return plan;
}

// Restore/repair works on a complete snapshot. Never trust cached totals or
// turn a dangling link into a weightless object.
export function rebuildLinks(baseBags: Bag[], items: InventoryItem[]) {
  const byId = new Map<string, Bag>();
  for (const source of baseBags) {
    if (byId.has(source.id)) throw new Error('Doppelte Inventarkennung.');
    const bag = { ...source };
    delete bag.parentLink; delete bag.linkedWeights; delete bag.linkedDepths;
    delete bag.linkedTotal; delete bag.linkChanges;
    byId.set(source.id, bag);
  }
  const children = new Map<string, Bag[]>();
  const ids = new Set<string>();
  for (const item of items) {
    if (ids.has(item.id)) throw new Error('Doppelte Gegenstandskennung.');
    ids.add(item.id);
    if (!item.linkedBagId) continue;
    const target = byId.get(item.linkedBagId);
    if (!target || target.parentLink || !byId.has(item.bagId) || item.quantity !== 1) throw new Error(invalid);
    target.parentLink = { bagId: item.bagId, itemId: item.id };
    if (!children.has(item.bagId)) children.set(item.bagId, []);
    children.get(item.bagId)!.push(target);
  }
  const done = new Set<string>(), active = new Set<string>();
  function visit(bag: Bag) {
    if (done.has(bag.id)) return;
    if (active.has(bag.id)) throw new Error(cycle);
    if (active.size > MAX_LINK_DEPTH) throw new Error(tooDeep);
    active.add(bag.id);
    const nested = children.get(bag.id);
    if (nested) {
      for (const child of nested) visit(child);
      bag.linkedWeights = Object.fromEntries(nested.map(child => [child.id, weight(child)]));
      bag.linkedDepths = Object.fromEntries(nested.map(child => [child.id, depth(child) + 1]));
      if (depth(bag) > MAX_LINK_DEPTH) throw new Error(tooDeep);
      bag.linkedTotal = round(nested.reduce((n, child) => n + weight(child), 0));
      bag.currentWeight = round(weight(bag) + bag.linkedTotal);
    }
    done.add(bag.id); active.delete(bag.id);
  }
  for (const bag of byId.values()) visit(bag);
  return [...byId.values()];
}
