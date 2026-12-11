import { collection, doc, getDocFromServer, getDocsFromServer, query, where, orderBy, limit, type Firestore } from 'firebase/firestore';
import type { Bag, CampaignMember, InventoryItem, AuditLogEntry } from './App';
import { hasLinks, rebuildLinks } from './inventoryLinks';
import { sameStoredValue } from './itemEditGuard';

type InventorySnapshot = {
  bags: Bag[];
  items: InventoryItem[];
  members: CampaignMember[];
  auditLog: AuditLogEntry[];
};

export function verifyBackupLinks(backup: Pick<InventorySnapshot,'bags'|'items'>, linkedFormat: boolean) {
  if (backup.bags.some(hasLinks) || backup.items.some(i => i.linkedBagId) || linkedFormat) {
    const rebuilt = rebuildLinks(backup.bags.map(b=>({...b,currentWeight:0})), backup.items);
    for (const [index,bag] of backup.bags.entries()) {
      if (!sameStoredValue(bag.parentLink ?? null, rebuilt[index].parentLink ?? null)
        || !sameStoredValue(Object.keys(bag.linkedWeights ?? {}).sort(), Object.keys(rebuilt[index].linkedWeights ?? {}).sort())
        || (typeof bag.itemCount === "number" && bag.itemCount !== backup.items.filter(i=>i.bagId===bag.id).reduce((n,i)=>n+i.quantity,0)))
        throw new Error("Unvollständige Inventardaten bei „" + bag.name + "“. Sicherung abgebrochen.");
    }
  }
}

// Only used on explicit export or when a DM has enabled a local mirror.
// Never persist the UI's single-bag item list as the campaign inventory.
export async function readInventoryBackup(db: Firestore, id: string, result: InventorySnapshot, cached: InventorySnapshot | null) {
  const rows = collection(db, "campaigns", id, "items");
  // Do not mistake a cleared/loading listener for an empty campaign.
  if (!cached || cached.bags.length !== result.bags.length || cached.bags.some(b=>!result.bags.some(n=>n.id===b.id))) {
    const first = await getDocsFromServer(collection(db, "campaigns", id, "bags"));
    const [all, players, logs] = await Promise.all([
      getDocsFromServer(rows), getDocsFromServer(collection(db,"campaigns",id,"members")),
      getDocsFromServer(query(collection(db,"campaigns",id,"auditLog"),orderBy("createdAt","desc"),limit(500))),
    ]);
    const last = await getDocsFromServer(collection(db, "campaigns", id, "bags"));
    if (!sameStoredValue(first.docs.map(d=>d.data()), last.docs.map(d=>d.data()))) throw new Error("Die Inventare wurden während der Sicherung geändert. Bitte erneut sichern.");
    result.bags = last.docs.map(d=>({...d.data(),id:d.id} as Bag));
    result.items = all.docs.map(d=>({...d.data(),id:d.id} as InventoryItem));
    result.members = players.docs.map(d=>d.data() as CampaignMember);
    result.auditLog = logs.docs.map(d=>d.data() as AuditLogEntry).reverse();
  } else {
    const old = new Map(cached.bags.map(b=>[b.id,b]));
    const changed = result.bags.filter(b => !sameStoredValue(old.get(b.id),b));
    const keep = new Set(result.bags.filter(b => !changed.includes(b)).map(b=>b.id));
    result.items = cached.items.filter(i=>keep.has(i.bagId) || !old.has(i.bagId));
    for (const bag of changed) {
      const updated = await getDocsFromServer(query(rows,where("bagId","==",bag.id)));
      const current = await getDocFromServer(doc(db,"campaigns",id,"bags",bag.id));
      if (!sameStoredValue(current.data(),bag)) throw new Error("Die Inventare haben sich geändert. Bitte das Mirror-Backup erneut verbinden.");
      result.items.push(...updated.docs.map(d=>({...d.data(),id:d.id} as InventoryItem)));
    }
    const history = new Map([...cached.auditLog,...result.auditLog].map(e=>[e.id,e]));
    result.auditLog = [...history.values()].sort((a,b)=>a.createdAt-b.createdAt).slice(-500);
  }
}
