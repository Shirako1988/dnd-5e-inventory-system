import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Bag, InventoryItem } from '../src/App';
import { canRejoin, cargoWeight, checkCapacity, limitingParent, linkReason, rebuildLinks, resolveLinks, splitForLink } from '../src/inventoryLinks';
import type { InventoryPlan } from '../src/inventoryStore';

const bag = (id: string, currentWeight = 0, maxWeight: number | null = null) =>
  ({id,name:id,kind:'container',currentWeight, maxWeight, maxVolume:null} as Bag);
const item = (id: string, bagId: string, linkedBagId?: string) =>
  ({id,bagId,linkedBagId,weightPerUnit:5,quantity:1} as InventoryItem);
const nested = () => rebuildLinks([bag('Wagen',10,40),bag('Truhe',20,30),bag('Box',10,20)],
  [item('eins','Wagen','Truhe'), item('zwei','Truhe','Box')]);
async function apply(bags: Bag[], plan: InventoryPlan, items: InventoryItem[] = []) {
  const reads = new Set<string>();
  const result = await resolveLinks(plan, {
    bag: async id => { reads.add(id); const b=bags.find(b=>b.id===id); if(!b)throw Error('missing');return b; },
    item: async()=>{throw Error('unexpected item read');}, campaign:async()=>null,
  }, new Map(items.map(i=>[i.id,i])));
  return { bags:bags.map(b=>({...b,...result.bags.get(b.id)})),reads };
}
test('real weight of an empty, then filled, chest is independent of its limit',()=>{
  const chest=item('eins','Wagen','Truhe');
  for(const n of [0,87.5,300]){
    const [wagon] = rebuildLinks([bag('Wagen',5),bag('Truhe',n,300)],[chest]);
    assert.equal(cargoWeight(chest,wagon),n+5);
    assert.equal(wagon.currentWeight,n+5);
    assert.equal(chest.weightPerUnit,5);
  }
});
test('rebuilding an unordered snapshot ignores stale cached loads',()=>{
  const [a,b,c]=nested();
  const restored = rebuildLinks([{...c,currentWeight:10},{...a,currentWeight:10,linkedWeights:{ghost:200}},{...b,currentWeight:20}],
    [item('zwei','Truhe','Box'),item('eins','Wagen','Truhe')]);
  assert.deepEqual(restored,[c,a,b]);
});
test('dropdown rejects self, double links and a cycle through another item',()=>{
  const bags=nested(),[a,b,c]=bags;
  assert.match(linkReason(a,a,bags),/Eigenes/);
  assert.match(linkReason(a,b,bags),/Bereits/);
  assert.match(linkReason(c,a,bags),/Kreis/);
  assert.equal(linkReason(a,b,bags,b.id),'');
});
test('no extra load, including one coin, can enter a full ancestor',async()=>{
  await assert.rejects(apply(nested(),{bags:new Map([['Box',{currentWeight:10.02}]])}),/Truhe/);
  const bags=nested(); bags[1].maxWeight=null;
  await assert.rejects(apply(bags,{bags:new Map([['Box',{currentWeight:10.02}]])}),/Wagen/);
});
test('rearranging from child to full parent and back uses net weight',async()=>{
  const moved = await apply(nested(),{bags:new Map([['Box',{currentWeight:8}],['Truhe',{currentWeight:32}]])});
  assert.deepEqual(moved.bags.map(b=>b.currentWeight),[40,30,8]);
  const returned = await apply(moved.bags,{bags:new Map([['Box',{currentWeight:10}],['Truhe',{currentWeight:28}]])});
  assert.deepEqual(returned.bags.map(b=>b.currentWeight),[40,30,10]);
});
test('unlinked writes and resource-only edits do not read other bags',async()=>{
  const only=await apply(nested(),{bags:new Map([['Box',{}]])});
  assert.deepEqual([...only.reads],['Box']);
  const plain=await apply([bag('x')],{bags:new Map([['x',{currentWeight:2}]])});
  assert.deepEqual(plain.bags,[bag('x',2)]);
});
test('inventory remains a soft limit, volume stays local, strict reductions allowed',()=>{
  const b={...bag('x',50,1),kind:'inventory' as const};
  checkCapacity(b,{...b,currentWeight:90});
  const full={...bag('y',8,7),maxVolume:1,currentVolume:1};
  checkCapacity(full,{...full,currentWeight:7.5});
  assert.throws(()=>checkCapacity(full,{...full,currentVolume:2}),/Volumen/);
});
test('split keeps all charges, notes, image and the remaining stack intact',()=>{
  const source={...item('t','Wagen'),quantity:3,imageUrl:'https://example.test/1',notes:'abc',resources:[{id:'r',name:'Uses',current:9,maximum:10,recovery:'all',reset:'none' as const}]};
  const {single,rest}=splitForLink(source,{...source,linkedBagId:'Truhe',weightPerUnit:6},'linked');
  assert.deepEqual(rest,{...source,quantity:2});
  assert.deepEqual(single,{...source,quantity:1,id:'linked',weightPerUnit:6,linkedBagId:'Truhe'});
  assert.equal(source.quantity,3);
});
test('missing targets, cycles, duplicate links and linked stacks fail closed',()=>{
  const base=[bag('a'),bag('b')];
  for(const items of [[item('h','a','c')],[item('h','a','b'),item('j','b','a')],[item('h','a','b'),item('j','a','b')],[{...item('h','a','b'),quantity:2}]])
    assert.throws(()=>rebuildLinks(base,items));
});
test('detaching leaves every item and the whole inner subtree in place',async()=>{
  const old=item('eins','Wagen','Truhe');
  const {bags}=await apply(nested(),{bags:new Map([['Wagen',{}]]),items:new Map([['eins',{...old,linkedBagId:undefined}]])},[old]);
  assert.deepEqual(bags.map(b=>b.currentWeight),[10,30,10]);
  assert.equal(bags[1].parentLink,null);
  assert.deepEqual(bags[2].parentLink,{bagId:'Truhe',itemId:'zwei'});
});

test('only identical detached copies rejoin, including their notes, images and charges',()=>{
  const free = {...item('stack','a'),quantity:2,notes:'mine',imageUrl:'https://example.test/1'};
  const single={...free,quantity:1,id:'separate',resources:[]};
  assert.ok(canRejoin(free,single));
  assert.ok(!canRejoin(free,{...single,notes:'else'}));
  assert.ok(!canRejoin(free,{...single,imageUrl:''}));
  assert.ok(!canRejoin(free,{...single,linkedBagId:'z'}));
  assert.ok(!canRejoin(free,{...single,resources:[{id:'x',name:'Uses',current:9,maximum:10,recovery:'all',reset:'none'}]}));
});

test('the tightest hard ancestor controls the headroom warning, ignoring normal inventories',()=>{
  const bags=nested(), [outer,middle,inner]=bags;
  assert.deepEqual(limitingParent(inner,bags),{name:'Truhe',free:0});
  middle.maxWeight=40;
  assert.deepEqual(limitingParent(inner,bags),{name:'Wagen',free:0});
  outer.kind='inventory';
  assert.equal(limitingParent(inner,bags),null);
  middle.maxWeight=34;
  assert.deepEqual(limitingParent(inner,bags),{name:'Truhe',free:4});
});
