import {test, before, after, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails,assertSucceeds,type RulesTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,setDoc,getDoc,updateDoc,writeBatch,deleteDoc,onSnapshot,type Firestore} from 'firebase/firestore';
import {assertUnchangedItemFields} from '../src/itemEditGuard';
import {readInventoryBackup,verifyBackupLinks} from '../src/inventoryBackup';
import {commitInventoryOperation} from '../src/inventoryStore';
import {purchasePaymentOptions, settlePurchaseQuote, type PurchaseQuote} from '../src/purchase';
import {joinCampaignMembership,openCampaignMembership,recoverOwnedCampaigns,setCampaignHidden} from '../src/campaignMembership';
import {deleteCampaignData} from '../src/campaignDeletion';
import type {Bag,InventoryItem} from '../src/App';
let env:RulesTestEnvironment;
const base='campaigns/c';const pouch=(gp:number)=>({pp:0,gp,ep:0,sp:0,cp:0});
const access={targetMode:'all',targetUserIds:[],readMode:'all',readUserIds:[],writeMode:'all',writeUserIds:[],depositMode:'all',depositUserIds:[]};
const bag=(id:string):Bag=>({id,name:id,ownerUid:'player',kind:'inventory',maxWeight:null,maxVolume:null,sortIndex:0,createdAt:1,updatedAt:1,updatedBy:'dm',currentWeight:3,currentVolume:3,currentValue:30,itemCount:3,currency:pouch(0),access:access as any});
const item=(id='goods'):InventoryItem=>({id,bagId:'a',name:'Ware',quantity:3,weightPerUnit:1,volumePerUnit:1,valuePerUnit:10,description:'',notes:'',category:'sale',createdBy:'dm',updatedBy:'dm',createdAt:1,updatedAt:1});
const db=(user='player')=>env.authenticatedContext(user).firestore() as unknown as Firestore;
before(async()=>{env=await initializeTestEnvironment({projectId:'demo-inventory',firestore:{rules:readFileSync('firestore-secure.rules','utf8')}});});
after(async()=>{await env.cleanup();});
beforeEach(async()=>{await env.clearFirestore();await env.withSecurityRulesDisabled(async ctx=>{const d=ctx.firestore();await d.doc(base).set({id:'c',name:'Testkampagne',dmUid:'dm',joinCode:'TEST',joinCodeSearch:'TEST'});for(const uid of ['dm','player','player2'])await d.doc(`${base}/members/${uid}`).set({uid,role:uid==='dm'?'dm':'player',displayName:uid,joinedAt:1,campaignName:'Testkampagne'});for(const id of ['a','b'])await d.doc(`${base}/bags/${id}`).set(bag(id));await d.doc(`${base}/items/goods`).set(item());});});
test('player sale changes updatedBy after DM edit, including legacy summaries',async()=>{
 await env.withSecurityRulesDisabled(async ctx=>{await ctx.firestore().doc(`${base}/bags/a`).set({id:'a',name:'a',access,kind:'inventory'});});
 const d=db();const batch=writeBatch(d);batch.delete(doc(d,base,'items','goods'));batch.update(doc(d,base,'bags','a'),{currency:pouch(30),currentWeight:0.6,currentVolume:0,currentValue:0,itemCount:0,updatedAt:2,updatedBy:'player'});await assertSucceeds(batch.commit());assert.equal((await getDoc(doc(d,base,'bags','a'))).data()?.currency.gp,30);
});
test('read-only player cannot sell, edit, or withdraw; write batch fully rolls back',async()=>{
 await env.withSecurityRulesDisabled(async ctx=>{await ctx.firestore().doc(`${base}/bags/a`).update({'access.writeMode':'dm','access.depositMode':'dm'});});
 const d=db(),batch=writeBatch(d);batch.delete(doc(d,base,'items','goods'));batch.update(doc(d,base,'bags','a'),{currency:pouch(30),currentValue:0,itemCount:0,currentVolume:0,updatedBy:'player'});await assertFails(batch.commit());assert.equal((await getDoc(doc(d,base,'items','goods'))).data()?.quantity,3);await assertFails(updateDoc(doc(d,base,'bags','a'),{currency:pouch(5)}));
});
const platinumQuote: PurchaseQuote = { rate: 1, price: 100, wallet: { ...pouch(0), pp: 10 } };

function buyWithPlatinum(d: Firestore, actor: string, id: string, resources: InventoryItem["resources"] = []) {
  const [payment] = purchasePaymentOptions(platinumQuote.wallet, platinumQuote.price);
  return commitInventoryOperation(d, 'c', actor, async (read) => {
    const bag = await read.bag('a');
    const campaign = await read.campaign();
    const before = await read.item(id);
    const { after } = settlePurchaseQuote(platinumQuote, payment, campaign?.tradeBuyMultiplier ?? 1, bag.currency);
    const purchased = before
      ? { ...before, quantity: before.quantity + 1 }
      : { ...item(id), quantity: 1, resources };
    return {
      items: new Map([[id, purchased]]),
      bags: new Map([[bag.id, {
        currency: after, currentWeight: (bag.currentWeight ?? 0.2) + 1.16,
        currentVolume: (bag.currentVolume ?? 0) + 1, currentValue: (bag.currentValue ?? 0) + 10,
        itemCount: (bag.itemCount ?? 0) + 1,
      }]]),
      audit: { id: `buy-${id}-${actor}`, actorUid: actor, actorName: actor, type: 'item_purchased', targetId: id, message: 'Fixture purchase', createdAt: 2 },
    };
  });
}

test('a writable legacy bag can buy with change, restore its previous coins and remove the purchased resource item', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const ref = ctx.firestore().doc(`${base}/bags/a`);
    await ref.set({ id: 'a', name: 'a', kind: 'inventory', access, currency: { pp: 10 }, description: 'keep' });
  });
  const d = db();
  const bagRef = doc(d, base, 'bags', 'a');
  const itemRef = doc(d, base, 'items', 'purchase');
  const resources: InventoryItem["resources"] = [{ id: 'uses', name: 'Uses', current: 3, maximum: 3, reset: 'none', recovery: 'all' }];
  await assertSucceeds(buyWithPlatinum(d, 'player', 'purchase', resources));
  const bought = (await getDoc(itemRef)).data()!;
  const bagAfter = (await getDoc(bagRef)).data()!;
  assert.equal(bought.quantity, 1);
  assert.deepEqual(bought.resources, resources);
  assert.equal(bought.resourceRevision, 1);
  assert.deepEqual(bagAfter.currency, { ...pouch(9), pp: 9 });
  assert.equal(bagAfter.itemCount, 1);
  assert.equal(bagAfter.description, 'keep');
  assert.equal((await getDoc(doc(d, base, 'auditLog', 'buy-purchase-player'))).exists(), true);

  await assertSucceeds(commitInventoryOperation(d, 'c', 'player', async (read) => {
    const bag = await read.bag('a');
    await read.item('purchase');
    return { items: new Map([['purchase', null]]), bags: new Map([[bag.id, {
      currency: platinumQuote.wallet, itemCount: 0, currentWeight: 0.2, currentVolume: 0, currentValue: 0,
    }]]) };
  }));
  assert.equal((await getDoc(itemRef)).exists(), false);
  const restored = (await getDoc(bagRef)).data()!;
  assert.deepEqual(restored.currency, platinumQuote.wallet);
  assert.equal(restored.resourceRevision, 2);
  assert.equal(restored.description, 'keep');
});

test('a deposit-only player purchase fails atomically, including item and audit writes', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`${base}/bags/a`).update({ 'access.writeMode': 'dm', currency: platinumQuote.wallet });
  });
  const d = db();
  await assertFails(buyWithPlatinum(d, 'player', 'purchase'));
  assert.equal((await getDoc(doc(d, base, 'items', 'purchase'))).exists(), false);
  assert.equal((await getDoc(doc(d, base, 'auditLog', 'buy-purchase-player'))).exists(), false);
  assert.deepEqual((await getDoc(doc(d, base, 'bags', 'a'))).data()?.currency, platinumQuote.wallet);
});

test('two confirmations of the same balance charge once and retain the existing stack data', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`${base}/bags/a`).update({ currency: platinumQuote.wallet, currentWeight: 3.2 });
    await ctx.firestore().doc(`${base}/items/goods`).update({ description: 'Text mit\nZeilenumbruch' });
  });
  const outcomes = await Promise.allSettled([
    buyWithPlatinum(db(), 'player', 'goods'), buyWithPlatinum(db('player2'), 'player2', 'goods'),
  ]);
  assert.equal(outcomes.filter((result) => result.status === 'fulfilled').length, 1);
  const conflict = outcomes.find((result) => result.status === 'rejected');
  assert.match(String(conflict?.reason), /geändert/);
  const stored = (await getDoc(doc(db(), base, 'items', 'goods'))).data()!;
  assert.equal(stored.quantity, 4);
  assert.equal(stored.description, 'Text mit\nZeilenumbruch');
  assert.deepEqual((await getDoc(doc(db(), base, 'bags', 'a'))).data()?.currency, { ...pouch(9), pp: 9 });
});

test('a market rate change rejects a previously quoted purchase with no writes', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`${base}/bags/a`).update({ currency: platinumQuote.wallet });
    await ctx.firestore().doc(base).update({ tradeBuyMultiplier: 1.5 });
  });
  const d = db();
  await assert.rejects(buyWithPlatinum(d, 'player', 'purchase'), /geändert/);
  assert.equal((await getDoc(doc(d, base, 'items', 'purchase'))).exists(), false);
  assert.deepEqual((await getDoc(doc(d, base, 'bags', 'a'))).data()?.currency, platinumQuote.wallet);
});

test('old client writes to resource items fail for player AND DM; legacy items still work',async()=>{
 await env.withSecurityRulesDisabled(async ctx=>{await ctx.firestore().doc(`${base}/items/goods`).update({resourceVersion:1,resourceRevision:1,resources:[{id:'uses',name:'Uses',current:10,maximum:10,reset:'none',recovery:'all'}]});await ctx.firestore().doc(`${base}/items/legacy`).set(item('legacy'));});
 for(const uid of ['player','dm']){const d=db(uid);await assertFails(updateDoc(doc(d,base,'items','goods'),{quantity:2,updatedBy:uid}));await assertFails(deleteDoc(doc(d,base,'items','goods')));await assertSucceeds(updateDoc(doc(d,base,'items','legacy'),{quantity:2,updatedBy:uid}));}
});
test('resource split is atomic and fresh target document is readable',async()=>{
 const d=db();await commitInventoryOperation(d,'c','player',async read=>{const b=await read.bag('a');const original=(await read.item('goods'))!;await read.item('split');return {items:new Map([['goods',{...original,quantity:2,resources:[{id:'uses',name:'Uses',current:10,maximum:10,reset:'none',recovery:'all'}]}],['split',{...original,id:'split',quantity:1,resources:[{id:'uses',name:'Uses',current:9,maximum:10,reset:'none',recovery:'all'}]}]]),bags:new Map([[b.id,{}]])};});
 assert.equal((await getDoc(doc(d,base,'items','goods'))).data()?.quantity,2);assert.equal((await getDoc(doc(d,base,'items','split'))).data()?.resources[0].current,9);
});
test('concurrent transactional updates preserve all increments',async()=>{
 const incrementOnce=async(user:string)=>commitInventoryOperation(db(user),'c',user,async read=>{const b=await read.bag('a');return {bags:new Map([[b.id,{currency:pouch(b.currency!.gp+1)}]])};});
 await Promise.all([incrementOnce('player'),incrementOnce('player2')]);assert.equal((await getDoc(doc(db(),base,'bags','a'))).data()?.currency.gp,2);
});
test('deposit-only target accepts currency transfer but prevents source withdrawal',async()=>{
 await env.withSecurityRulesDisabled(async ctx=>{await ctx.firestore().doc(`${base}/bags/b`).update({'access.writeMode':'dm',currency:pouch(0)});await ctx.firestore().doc(`${base}/bags/a`).update({currency:pouch(5)});});
 const d=db();await commitInventoryOperation(d,'c','player',async read=>{const a=await read.bag('a'),b=await read.bag('b');return {bags:new Map([[a.id,{currency:pouch(0)}],[b.id,{currency:pouch(b.currency!.gp+a.currency!.gp)}]])};});
 await assertFails(updateDoc(doc(d,base,'bags','b'),{currency:pouch(0)}));assert.equal((await getDoc(doc(d,base,'bags','b'))).data()?.currency.gp,5);
});
test('unknown users have no access to data or missing item probes',async()=>{await assertFails(getDoc(doc(db('outsider'),base,'items','missing')));await assertFails(getDoc(doc(db('outsider'),base,'items','goods')));});
test('resource sale deletion requires the matching bag revision and stays atomic',async()=>{
 await env.withSecurityRulesDisabled(async ctx=>{await ctx.firestore().doc(`${base}/items/goods`).update({resourceVersion:1,resourceRevision:1,resources:[{id:'uses',name:'Uses',current:7,maximum:10,reset:'none',recovery:'all'}]});});
 const d=db();await assertSucceeds(commitInventoryOperation(d,'c','player',async read=>{const b=await read.bag('a');await read.item('goods');return {items:new Map([['goods',null]]),bags:new Map([[b.id,{currency:pouch(15),currentWeight:0.3,currentVolume:0,currentValue:0,itemCount:0}]])};}));
 assert.equal((await getDoc(doc(d,base,'items','goods'))).exists(),false);assert.equal((await getDoc(doc(d,base,'bags','a'))).data()?.resourceRevision,1);
});
test('thirty resource stacks can recover in one player transaction',async()=>{
 await env.withSecurityRulesDisabled(async ctx=>{for(let i=0;i<30;i++)await ctx.firestore().doc(`${base}/items/r${i}`).set({...item(`r${i}`),resourceVersion:1,resourceRevision:1,resources:[{id:'uses',name:'Uses',current:0,maximum:10,reset:'longRest',recovery:'all'}]});});
 await assertSucceeds(commitInventoryOperation(db(),'c','player',async read=>{const b=await read.bag('a');const writes=new Map<string,InventoryItem|null>();for(let i=0;i<30;i++){const value=(await read.item(`r${i}`))!;writes.set(value.id,{...value,resources:value.resources!.map(r=>({...r,current:r.maximum}))});}return {items:writes,bags:new Map([[b.id,{}]])};}));
 assert.equal((await getDoc(doc(db(),base,'items','r29'))).data()?.resources[0].current,10);
});
test('DM backup maintenance can restore a guarded item; player cannot invoke it',async()=>{
 await env.withSecurityRulesDisabled(async ctx=>{await ctx.firestore().doc(`${base}/items/goods`).update({resourceVersion:1,resourceRevision:1,resources:[{id:'uses',name:'Uses',current:7,maximum:10,reset:'none',recovery:'all'}]});});
 for(const user of ['player','dm']){const d=db(user),batch=writeBatch(d);batch.update(doc(d,base),{maintenanceRevision:1});batch.set(doc(d,base,'items','goods'),item());if(user==='player')await assertFails(batch.commit());else await assertSucceeds(batch.commit());}
 assert.equal((await getDoc(doc(db(),base,'items','goods'))).data()?.resources,undefined);
});
test('resource definitions reject invalid counters and accept all eight valid resources',async()=>{
 const r={id:'x',name:'Uses',current:1,maximum:1,reset:'longRest',recovery:'all'};
 const d=db();await assertFails(setDoc(doc(d,base,'items','bad'),{...item('bad'),updatedBy:'player',resourceVersion:1,resourceRevision:1,resources:[{...r,current:2}]}));
 await assertSucceeds(setDoc(doc(d,base,'items','valid'),{...item('valid'),updatedBy:'player',resourceVersion:1,resourceRevision:1,resources:Array.from({length:8},(_,i)=>({...r,id:`r${i}`}))}));
 await assertSucceeds(updateDoc(doc(d,base,'items','valid'),{resourceRevision:2,quantity:4}));
});
test('eight-resource stack transfers and merges into a deposit-only inventory',async()=>{
 const resources=Array.from({length:8},(_,i)=>({id:`r${i}`,name:`Use ${i}`,current:1,maximum:1,reset:'dawn',recovery:'all'}));
 await env.withSecurityRulesDisabled(async ctx=>{await ctx.firestore().doc(`${base}/bags/b`).update({'access.writeMode':'dm','access.readMode':'dm'});await ctx.firestore().doc(`${base}/items/goods`).update({resourceVersion:1,resourceRevision:1,resources});await ctx.firestore().doc(`${base}/items/target`).set({...item('target'),bagId:'b',quantity:1,resourceVersion:1,resourceRevision:1,resources});});
 const d=db();await assertSucceeds(commitInventoryOperation(d,'c','player',async read=>{const a=await read.bag('a'),b=await read.bag('b'),source=(await read.item('goods'))!,target=(await read.item('target'))!;return {items:new Map([['goods',null],['target',{...target,quantity:target.quantity+source.quantity,lastTransferSourceBagId:'a',lastTransferSourceItemId:'goods'} as InventoryItem]]),bags:new Map([[a.id,{currentWeight:0,currentVolume:0,currentValue:0,itemCount:0}],[b.id,{currentWeight:4,currentVolume:4,currentValue:40,itemCount:4}]])};}));
 assert.equal((await getDoc(doc(d,base,'items','target'))).data()?.quantity,4);assert.equal((await getDoc(doc(d,base,'items','target'))).data()?.resources.length,8);
});

test('rejoining preserves existing DM, player and applicant memberships exactly',async()=>{
 await env.withSecurityRulesDisabled(async ctx=>{await ctx.firestore().doc(`${base}/members/pending`).set({uid:'pending',role:'applicant',displayName:'Original',joinedAt:7});});
 for(const uid of ['dm','player','pending']) {
  const d=db(uid),ref=doc(d,base,'members',uid),original=(await getDoc(ref)).data();
  const result=await joinCampaignMembership(d,'c',uid,'Wrong replacement','Testkampagne');
  assert.equal(result.created,false);assert.deepEqual((await getDoc(ref)).data(),original);
  assert.equal((await getDoc(doc(d,'users',uid,'campaigns','c'))).data()?.role,original?.role);
 }
});
test('two simultaneous first joins create one applicant; no last-write role or name overwrite',async()=>{
 const [a,b]=await Promise.all([joinCampaignMembership(db('new'),'c','new','First','Testkampagne'),joinCampaignMembership(db('new'),'c','new','Second','Testkampagne')]);
 assert.equal(Number(a.created)+Number(b.created),1);assert.equal(a.member.role,'applicant');assert.deepEqual(a.member,b.member);
 await assertFails(getDoc(doc(db('new'),base,'items','goods')));
});
test('new membership checks the current code; own missing membership is readable, others are private',async()=>{
 const d=db('new');await assertSucceeds(getDoc(doc(d,base,'members','new')));
 await assertFails(getDoc(doc(d,base,'members','player')));await assertFails(getDoc(doc(d,base)));
 await assert.rejects(()=>joinCampaignMembership(d,'c','new','New','Testkampagne','REVOKED'));
 assert.equal((await getDoc(doc(d,base,'members','new'))).exists(),false);
 await env.withSecurityRulesDisabled(async ctx=>{await ctx.firestore().doc('joinCodes/TEST').set({campaignId:'c'});});
 const result=await joinCampaignMembership(d,'c','new','New','Testkampagne','TEST');assert.equal(result.created,true);
});
test('rules stop the old client from demoting the owner; display-name updates remain allowed',async()=>{
 const d=db('dm'),ref=doc(d,base,'members','dm');
 await assertFails(setDoc(ref,{uid:'dm',role:'applicant',displayName:'Oops',joinedAt:8}));
 await assertFails(updateDoc(ref,{role:'player'}));await assertFails(deleteDoc(ref));
 await assertSucceeds(updateDoc(ref,{displayName:'New name'}));
 assert.equal((await getDoc(ref)).data()?.role,'dm');
});
test('neither a player nor another DM can steal ownership or demote/remove the owner',async()=>{
 await env.withSecurityRulesDisabled(async ctx=>{await ctx.firestore().doc(`${base}/members/player2`).update({role:'dm'});});
 for(const uid of ['player','player2','dm']) {
  const d=db(uid);await assertFails(updateDoc(doc(d,base),{dmUid:'player'}));
  await assertFails(updateDoc(doc(d,base,'members','dm'),{role:'applicant'}));
  await assertFails(deleteDoc(doc(d,base,'members','dm')));
 }
 await assertFails(updateDoc(doc(db(),base,'members','player'),{role:'dm'}));
});
test('recorded owner repairs legacy demotion or missing membership; players cannot claim recovery',async()=>{
 for(const damage of ['demoted','missing']) {
  await env.withSecurityRulesDisabled(async ctx=>{const ref=ctx.firestore().doc(`${base}/members/dm`);if(damage==='demoted')await ref.update({role:'applicant'});else await ref.delete();});
  const result=await joinCampaignMembership(db('dm'),'c','dm','Recovered','Testkampagne');
  assert.equal(result.member.role,'dm');assert.equal((await getDoc(doc(db('dm'),base,'members','dm'))).data()?.role,'dm');
 }
 await assert.rejects(()=>openCampaignMembership(db(),'c','player','Claimed',true));
 await assertFails(setDoc(doc(db('outsider'),base,'members','outsider'),{uid:'outsider',role:'dm'}));
});
test('hidden campaigns keep membership and data; old removed owner references can be recovered without a code',async()=>{
 const d=db('dm');await openCampaignMembership(d,'c','dm','DM');
 const original=(await getDoc(doc(d,base,'members','dm'))).data();
 await setCampaignHidden(d,'dm','c',true);
 assert.equal((await getDoc(doc(d,'users','dm','campaigns','c'))).data()?.hidden,true);
 assert.deepEqual((await getDoc(doc(d,base,'members','dm'))).data(),original);
 assert.equal((await getDoc(doc(d,base,'items','goods'))).data()?.quantity,3);
 await setCampaignHidden(d,'dm','c',false);assert.equal((await getDoc(doc(d,'users','dm','campaigns','c'))).data()?.hidden,false);
 await deleteDoc(doc(d,'users','dm','campaigns','c'));
 await env.withSecurityRulesDisabled(async ctx=>{await ctx.firestore().doc(`${base}/members/dm`).update({role:'applicant'});await ctx.firestore().doc('campaigns/other').set({id:'other',dmUid:'other'});});
 assert.equal(await recoverOwnedCampaigns(d,'dm','DM'),1);
 assert.equal((await getDoc(doc(d,'users','dm','campaigns','c'))).data()?.role,'dm');
 assert.equal(await recoverOwnedCampaigns(db(),'player','Player'),0);
});
test('campaign creation and DM bootstrap still succeed together',async()=>{
 const d=db('creator'),batch=writeBatch(d);
 batch.set(doc(d,'campaigns','fresh'),{id:'fresh',dmUid:'creator',name:'Fresh'});
 batch.set(doc(d,'campaigns','fresh','members','creator'),{uid:'creator',role:'dm',displayName:'DM',joinedAt:1});
 await assertSucceeds(batch.commit());
});
test('campaign deletion requires a matching name and membership in that particular campaign',async()=>{
 await assert.rejects(()=>deleteCampaignData(db('dm'),'c','dm','Wrong'));
 await assert.rejects(()=>deleteCampaignData(db(),'c','player','Testkampagne'));
 await env.withSecurityRulesDisabled(async ctx=>{await ctx.firestore().doc(`${base}/members/player2`).update({role:'dm'});});
 await assert.rejects(()=>deleteCampaignData(db('player2'),'c','player2','Testkampagne'));
 assert.equal((await getDoc(doc(db('dm'),base,'items','goods'))).exists(),true);
});
test('large campaign deletion retains DM authority until its final batch and handles resource items',async()=>{
 await env.withSecurityRulesDisabled(async ctx=>{
  const d=ctx.firestore(),batch=d.batch();
  for(let i=0;i<405;i++)batch.set(d.doc(`${base}/auditLog/log${i}`),{message:'Test'});
  batch.update(d.doc(`${base}/items/goods`),{resourceVersion:1,resourceRevision:1,resources:[{id:'r',name:'Uses',current:1,maximum:1,reset:'none',recovery:'all'}]});
  batch.set(d.doc('joinCodes/TEST'),{campaignId:'c'});await batch.commit();
 });
 await assertSucceeds(deleteCampaignData(db('dm'),'c','dm','Testkampagne'));
 await env.withSecurityRulesDisabled(async ctx=>{
  const d=ctx.firestore();assert.equal((await d.doc(base).get()).exists,false);
  for(const name of ['items','bags','members','auditLog'])assert.equal((await d.collection(`${base}/${name}`).get()).size,0,name);
  assert.equal((await d.doc('joinCodes/TEST').get()).exists,false);
 });
});

test('player can remove a resource using a locally cached editor snapshot', {timeout:20000}, async()=>{
 const d=db(),ref=doc(d,base,'items','goods');
 let baseline:InventoryItem|undefined;
 const unsubscribe=onSnapshot(ref,{includeMetadataChanges:true},snapshot=>{
  if(snapshot.metadata.hasPendingWrites && snapshot.data()?.resources?.length)baseline=structuredClone(snapshot.data()) as InventoryItem;
 });
 try {
  await setDoc(ref,{...item(),updatedBy:'player',resourceVersion:1,resourceRevision:1,resources:[{id:'uses',name:'Anwendungen',current:7,maximum:10,reset:'none',recovery:'all'}]});
  assert.ok(baseline,'the live listener must capture the locally cached editor baseline');
  const expected=baseline;
  await commitInventoryOperation(d,'c','player',async read=>{
   const current=(await read.item('goods'))!,b=await read.bag('a');
   assert.deepEqual(current.resources,expected.resources,'no values changed on the server');
   assertUnchangedItemFields(current,expected,{resources:[]});
   return {items:new Map([['goods',{...current,resources:[]}]]),bags:new Map([[b.id,{}]])};
  });
  const saved=(await getDoc(ref)).data()!;
  assert.deepEqual(saved.resources,[]);assert.equal(saved.quantity,3);assert.equal(saved.resourceVersion,1);assert.equal(saved.resourceRevision,2);
 } finally {unsubscribe();}
});

test('player and DM remove one or all resources despite equivalent reordered editor fields',async()=>{
 const r={id:'uses',name:'Anwendungen',current:7,maximum:10,reset:'none',recovery:'all'};
 for(const actor of ['player','dm'])for(const remaining of [0,1]) {
  await env.withSecurityRulesDisabled(async ctx=>{await ctx.firestore().doc(`${base}/items/goods`).set({...item(),resourceVersion:1,resourceRevision:1,resources:[r,{...r,id:'other',name:'Zauber'}]});});
  const d=db(actor),ref=doc(d,base,'items','goods'),baseline=(await getDoc(ref)).data() as InventoryItem;
  // Simulate equivalent map serialization without modifying any resource values.
  baseline.resources=baseline.resources!.map(r=>Object.fromEntries(Object.entries(r).reverse()) as typeof r);
  await commitInventoryOperation(d,'c',actor,async read=>{
   const current=(await read.item('goods'))!,b=await read.bag('a'),patch={resources:baseline.resources!.slice(0,remaining)};
   assertUnchangedItemFields(current,baseline,patch);
   return {items:new Map([['goods',{...current,...patch}]]),bags:new Map([[b.id,{}]])};
  });
  const saved=(await getDoc(ref)).data()!;assert.equal(saved.resources.length,remaining);assert.equal(saved.quantity,3);assert.equal(saved.resourceVersion,1);assert.equal(saved.resourceRevision,2);
  // Removing the last resource must not drop the existing old-client safeguards.
  await assertFails(updateDoc(ref,{quantity:2}));
 }
});
test('resource deletion refuses a real concurrent use and leaves the new charge state intact',async()=>{
 await env.withSecurityRulesDisabled(async ctx=>{await ctx.firestore().doc(`${base}/items/goods`).update({resourceVersion:1,resourceRevision:1,resources:[{id:'uses',name:'Uses',current:7,maximum:10,reset:'none',recovery:'all'}]});});
 const d=db(),ref=doc(d,base,'items','goods'),baseline=(await getDoc(ref)).data() as InventoryItem;
 await commitInventoryOperation(db('player2'),'c','player2',async read=>{const current=(await read.item('goods'))!,b=await read.bag('a');return {items:new Map([['goods',{...current,resources:current.resources!.map(r=>({...r,current:6}))}]]),bags:new Map([[b.id,{}]])};});
 const beforeBag=(await getDoc(doc(d,base,'bags','a'))).data();
 await assert.rejects(()=>commitInventoryOperation(d,'c','player',async read=>{const current=(await read.item('goods'))!,b=await read.bag('a');assertUnchangedItemFields(current,baseline,{resources:[]});return {items:new Map([['goods',{...current,resources:[]}]]),bags:new Map([[b.id,{}]])};}),/Ressourcen/);
 assert.equal((await getDoc(ref)).data()?.resources[0].current,6);
 assert.deepEqual((await getDoc(doc(d,base,'bags','a'))).data(),beforeBag);
});
test('read-only player still cannot remove resources',async()=>{
 await env.withSecurityRulesDisabled(async ctx=>{await ctx.firestore().doc(`${base}/bags/a`).update({'access.writeMode':'dm'});await ctx.firestore().doc(`${base}/items/goods`).update({resourceVersion:1,resourceRevision:1,resources:[{id:'uses',name:'Uses',current:7,maximum:10,reset:'none',recovery:'all'}]});});
 const d=db();await assertFails(commitInventoryOperation(d,'c','player',async read=>{const current=(await read.item('goods'))!,b=await read.bag('a');return {items:new Map([['goods',{...current,resources:[]}]]),bags:new Map([[b.id,{}]])};}));
 assert.equal((await getDoc(doc(d,base,'items','goods'))).data()?.resources[0].current,7);
});

test('image replacement and restoration work with existing rules and preserve legacy inventory data',async()=>{
 const oldImage={imageUrl:'https://existing-host.test/old.png',imageZoom:1.6,imagePositionX:21,imagePositionY:71};
 await env.withSecurityRulesDisabled(async ctx=>{
  await ctx.firestore().doc(`${base}/bags/a`).update(oldImage);
  await ctx.firestore().doc(`${base}/items/goods`).update({...oldImage,resourceVersion:1,resourceRevision:1,resources:[{id:'uses',name:'Uses',current:7,maximum:10,reset:'none',recovery:'all'}]});
 });
 const d=db(),itemRef=doc(d,base,'items','goods'),bagRef=doc(d,base,'bags','a');
 const beforeItem=(await getDoc(itemRef)).data()!,beforeBag=(await getDoc(bagRef)).data()!;
 for(const picture of [{imageUrl:'https://i.postimg.cc/Test1234/new.png',imageZoom:1,imagePositionX:50,imagePositionY:50},oldImage]){
  await assertSucceeds(commitInventoryOperation(d,'c','player',async read=>{
   const current=(await read.item('goods'))!,b=await read.bag('a');
   return {items:new Map([['goods',{...current,...picture,imageUpdatedAt:Date.now(),imageUpdatedBy:'player'}]]),bags:new Map([[b.id,{}]])};
  }));
  await assertSucceeds(commitInventoryOperation(d,'c','player',async read=>{
   const b=await read.bag('a');return {bags:new Map([[b.id,{...picture,imageUpdatedAt:Date.now(),imageUpdatedBy:'player'}]])};
  }));
 }
 const afterItem=(await getDoc(itemRef)).data()!,afterBag=(await getDoc(bagRef)).data()!;
 for(const key of ['quantity','resources','description','notes','weightPerUnit','valuePerUnit','bagId'])assert.deepEqual(afterItem[key],beforeItem[key]);
 for(const key of ['currency','currentWeight','currentVolume','currentValue','itemCount','access'])assert.deepEqual(afterBag[key],beforeBag[key]);
 for(const [key,value] of Object.entries(oldImage)){assert.deepEqual(afterItem[key],value);assert.deepEqual(afterBag[key],value);}
});

test('read-only membership cannot replace either item or bag images',async()=>{
 await env.withSecurityRulesDisabled(async ctx=>{await ctx.firestore().doc(`${base}/bags/a`).update({'access.writeMode':'dm','access.depositMode':'dm'});});
 const d=db(),itemRef=doc(d,base,'items','goods'),bagRef=doc(d,base,'bags','a');
 const beforeItem=(await getDoc(itemRef)).data(),beforeBag=(await getDoc(bagRef)).data();
 await assertFails(commitInventoryOperation(d,'c','player',async read=>{
  const current=(await read.item('goods'))!,b=await read.bag('a');
  return {items:new Map([['goods',{...current,imageUrl:'https://i.postimg.cc/Test/new.png'}]]),bags:new Map([[b.id,{}]])};
 }));
 await assertFails(commitInventoryOperation(d,'c','player',async read=>{
  const b=await read.bag('a');return {bags:new Map([[b.id,{imageUrl:'https://i.postimg.cc/Test/new.png'}]])};
 }));
 assert.deepEqual((await getDoc(itemRef)).data(),beforeItem);assert.deepEqual((await getDoc(bagRef)).data(),beforeBag);
});

async function linkBag(parent:string,child:string,id='holder-'+child,user='player') {
  return commitInventoryOperation(db(user),'c',user, async read=>{
    const b=await read.bag(parent);
    await read.item(id);
    return {items:new Map([[id,{...item(id),bagId:parent,quantity:1,linkedBagId:child}]]),
      bags:new Map([[parent,{currentWeight:b.currentWeight!+1,itemCount:b.itemCount!+1}]])};
  });
}
async function seedBags(...ids:string[]){
  await env.withSecurityRulesDisabled(async ctx=>{
    for(const id of ids) await ctx.firestore().doc(base+'/bags/'+id).set(bag(id));
  });
}
const loadBag=async(id:string)=>(await getDoc(doc(db('dm'),base,'bags',id))).data() as Bag;
const adjustLoad=(id:string,n:number,user='player')=>commitInventoryOperation(db(user),'c',user,async read=>{
  const b=await read.bag(id);
  return {bags:new Map([[id,{currentWeight:b.currentWeight!+n}]])};
});

test('links: split, guard and detach preserve the whole child and the other copies', async()=>{
  const d=db();
  await commitInventoryOperation(d,'c','player',async read=>{
    await read.bag('a'); const original=(await read.item('goods'))!; await read.item('single');
    return {items:new Map([['goods',{...original,quantity:2}],['single',{...original,id:'single',quantity:1,linkedBagId:'b'}]]),
      bags:new Map([['a',{currentWeight:3}]])};
  });
  assert.equal((await loadBag('a')).currentWeight,6);
  assert.deepEqual((await loadBag('b')).parentLink,{bagId:'a',itemId:'single'});
  await assertFails(updateDoc(doc(d,base,'items','single'),{quantity:2,updatedBy:'player'}));
  await assertFails(deleteDoc(doc(d,base,'items','single')));
  await assertFails(deleteDoc(doc(db('dm'),base,'bags','b')));
  await assertFails(updateDoc(doc(d,base,'bags','b'),{currentWeight:7,updatedBy:'player',linkRevision:2,linkChanges:[]}));
  await assertFails(updateDoc(doc(d,base,'bags','a'),{currentWeight:3,updatedBy:'player'}));
  await assertFails(updateDoc(doc(d,base,'items','goods'),{quantity:40,updatedBy:'player'}));
  await assertFails(setDoc(doc(d,base,'items','duplicate'),{...item('duplicate'),quantity:1,linkedBagId:'b',updatedBy:'player'}));
  await commitInventoryOperation(d,'c','player',async read=>{
    await read.bag('a');const holder=(await read.item('single'))!;
    return {items:new Map([['single',{...holder,linkedBagId:undefined}]]),bags:new Map([['a',{}]])};
  });
  assert.equal((await loadBag('a')).currentWeight,3);
  assert.equal((await loadBag('b')).parentLink,null);
  assert.equal((await loadBag('b')).currentWeight,3);
  assert.equal((await getDoc(doc(d,base,'items','goods'))).data()?.quantity,2);
});
test('links: competing users reserve exactly one holder for an inventory',async()=>{
  await seedBags('c');
  const results=await Promise.allSettled([linkBag('a','b','one'),linkBag('c','b','two','player2')]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1,JSON.stringify(results));
  assert.equal((await loadBag('a')).currentWeight!+(await loadBag('c')).currentWeight!,10);
});
test('links: a four-level chain propagates weight, protects the outer hard limit and rejects cycles',async()=>{
  await seedBags('c','d','e','f');
  await linkBag('a','b'); await linkBag('b','c'); await linkBag('c','d'); await linkBag('d','e');
  assert.equal((await loadBag('a')).currentWeight,19);
  await assert.rejects(linkBag('e','f'),/vier/);
  await assert.rejects(linkBag('e','a'),/Kreis/);
  await updateDoc(doc(db('dm'),base,'bags','a'),{kind:'container', maxWeight:20});
  await adjustLoad('e',1);
  assert.equal((await loadBag('a')).currentWeight,20);
  await assert.rejects(adjustLoad('e',0.02),/Kapazität/);
  assert.equal((await loadBag('e')).currentWeight,4);
  await assertFails(updateDoc(doc(db('dm'),base,'bags','a'),{currentWeight:21,updatedBy:'dm',linkChanges:[],linkRevision:(await loadBag('a')).linkRevision!+1}));
  await adjustLoad('e',-1);
  assert.equal((await loadBag('a')).currentWeight,19);
});
test('links: child writer can propagate exact weight to a locked parent only',async()=>{
  await linkBag('a','b');
  await updateDoc(doc(db('dm'),base,'bags','a'),{'access.writeMode':'dm','access.depositMode':'dm','access.readMode':'dm'});
  await adjustLoad('b',2);
  assert.equal((await loadBag('a')).currentWeight,9);
  await assertFails(updateDoc(doc(db(),base,'bags','a'),{currentWeight:8,linkRevision:3,updatedBy:'player',linkChanges:['b']}));
  await assertFails(updateDoc(doc(db(),base,'bags','a'),{currency:pouch(8)}));
  await assertFails(getDoc(doc(db(),base,'items','goods')));
});
test('links: player cannot attach a read-only inventory or forge a reverse pointer',async()=>{
  await updateDoc(doc(db('dm'),base,'bags','b'),{'access.writeMode':'dm'});
  await assertFails(linkBag('a','b'));
  await assertFails(updateDoc(doc(db(),base,'bags','a'),{parentLink:{itemId:'ghost',bagId:'b'},linkRevision:1,updatedBy:'player',linkChanges:[]}));
  assert.equal((await loadBag('a')).currentWeight,3);
});
test('links: shifting between siblings and moving a linked holder preserve the common ancestor',async()=>{
  await seedBags('c','d');
  await linkBag('a','b');await linkBag('a','c');await linkBag('b','d');
  await updateDoc(doc(db('dm'),base,'bags','a'),{kind:'container',maxWeight:15});
  await commitInventoryOperation(db(),'c','player',async read=>{
    const b=await read.bag('b'),c=await read.bag('c');
    return {bags:new Map([['b',{currentWeight:b.currentWeight!-1}],['c',{currentWeight:c.currentWeight!+1}]])};
  });
  await commitInventoryOperation(db(),'c','player',async read=>{
    const b=await read.bag('b'),c=await read.bag('c'),i=(await read.item('holder-d'))!;
    return {items:new Map([[i.id,{...i,bagId:'c'}]]),bags:new Map([['b',{currentWeight:b.currentWeight!-1}],['c',{currentWeight:c.currentWeight!+1}]])};
  });
  assert.equal((await loadBag('a')).currentWeight,15);
  assert.equal((await loadBag('d')).parentLink?.bagId,'c');
});

test('links: all eight resources can be attached, consumed and moved in an existing chain',async()=>{
  await seedBags('c','d');
  await linkBag('a','b');
  const resources=Array.from({length:8},(_,i)=>({id:'r'+i,name:'Use '+i,current:1,maximum:1,reset:'dawn' as const,recovery:'all'}));
  await commitInventoryOperation(db(),'c','player',async read=>{
    const b=await read.bag('b');await read.item('full');
    return {items:new Map([['full',{...item('full'),quantity:1,bagId:'b',linkedBagId:'c',resources}]]),
      bags:new Map([['b',{currentWeight:b.currentWeight!+1,itemCount:4}]])};
  });
  await commitInventoryOperation(db(),'c','player',async read=>{
    await read.bag('b');const i=(await read.item('full'))!;
    return {items:new Map([['full',{...i,resources:resources.map(r=>({...r,current:0}))}]]),bags:new Map([['b',{}]])};
  });
  assert.equal((await getDoc(doc(db(),base,'items','full'))).data()?.resources[7].current,0);
  assert.equal((await loadBag('a')).currentWeight,11);
  await commitInventoryOperation(db(),'c','player',async read=>{
    await read.bag('b');await read.bag('d');const i=(await read.item('full'))!;
    return {items:new Map([['full',{...i,bagId:'d'}]]),bags:new Map([['b',{currentWeight:6}],['d',{currentWeight:4}]])};
  });
  assert.equal((await loadBag('d')).currentWeight,7);
});
test('links: a purchase with change cannot overfill an outer container', async()=>{
  await seedBags('w');
  await env.withSecurityRulesDisabled(async ctx=>{
    await ctx.firestore().doc(base+'/bags/a').update({currency:platinumQuote.wallet,currentWeight:3.2});
  });
  await linkBag('w','a');
  const d=db('dm');
  await updateDoc(doc(d,base,'bags','w'),{kind:'container', maxWeight:8.2});
  await assert.rejects(buyWithPlatinum(db(),'player','linked-purchase'),/Kapazität/);
  assert.equal((await loadBag('a')).currency!.pp,10);
  assert.equal((await getDoc(doc(d,base,'items','linked-purchase'))).exists(),false);
  await updateDoc(doc(d,base,'bags','w'),{maxWeight:8.36});
  await buyWithPlatinum(db(),'player','linked-purchase');
  assert.equal((await loadBag('w')).currentWeight,8.36);
});
test('links: DM restores and removes a linked snapshot through the maintenance gate',async()=>{
  await linkBag('a','b');
  const d=db('dm'),a=await loadBag('a'),b=await loadBag('b');
  const holder=(await getDoc(doc(d,base,'items','holder-b'))).data()!;
  const del=writeBatch(d);
  del.delete(doc(d,base,'items','holder-b'));del.delete(doc(d,base,'bags','a'));del.delete(doc(d,base,'bags','b'));
  del.update(doc(d,base),{maintenanceRevision:1});
  await assertSucceeds(del.commit());
  const restore=writeBatch(d);
  restore.set(doc(d,base,'bags','a'),a);restore.set(doc(d,base,'bags','b'),b);restore.set(doc(d,base,'items','holder-b'),holder);
  restore.update(doc(d,base),{maintenanceRevision:2});
  await assertSucceeds(restore.commit());
  await adjustLoad('b',1);
  assert.equal((await loadBag('a')).currentWeight,8);
});

test('links: two concurrent loads that separately fit cannot overfill an ancestor',async()=>{
  await seedBags('c');
  await linkBag('a','b');await linkBag('a','c');
  await updateDoc(doc(db('dm'),base,'bags','a'),{kind:'container',maxWeight:12});
  const result=await Promise.allSettled([adjustLoad('b',1),adjustLoad('c',1,'player2')]);
  assert.equal(result.filter(r=>r.status==='fulfilled').length,1);
  assert.equal((await loadBag('a')).currentWeight,12);
  assert.equal((await loadBag('b')).currentWeight!+(await loadBag('c')).currentWeight!,7);
});
test('links: image and bag metadata are editable, unverified reverse and weight changes fail',async()=>{
  await linkBag('a','b');
  for (const id of ['a','b']) {
    await commitInventoryOperation(db(),'c','player',async read=>{
      await read.bag(id);
      return {bags:new Map([[id,{imageUrl:'https://example.test/linked.png'}]])};
    });
    const b=await loadBag(id);
    assert.equal(b.imageUrl,'https://example.test/linked.png');
    await assertFails(updateDoc(doc(db(),base,'bags',id),{currentWeight:9,linkRevision:b.linkRevision!+1,mutationVersion:b.mutationVersion!+1,updatedBy:'player',linkChanges:['b'],linkedWeights:{b:9},linkedDepths:{b:1},linkedTotal:9}));
  }
});
test('links: a shared ancestor load is not double counted when moving up from its child',async()=>{
  await linkBag('a','b');
  await updateDoc(doc(db('dm'),base,'bags','a'),{kind:'container',maxWeight:7});
  await commitInventoryOperation(db(),'c','player',async read=>{
    const a=await read.bag('a'),b=await read.bag('b');
    return {bags:new Map([['a',{currentWeight:a.currentWeight!+2}],['b',{currentWeight:b.currentWeight!-2}]])};
  });
  const a=await loadBag('a');
  assert.equal(a.currentWeight,7);
  assert.deepEqual(a.linkedWeights,{b:1});
});
test('links: a child containing a container cannot be hidden behind a DM-only parent',async()=>{
  await updateDoc(doc(db('dm'),base,'bags','a'),{'access.targetMode':'dm'});
  await assertFails(linkBag('a','b','hidden','dm'));
});

test('links: full backup includes closed bags and refreshes changed mirror content safely',async()=>{
  const d=db('dm');
  await env.withSecurityRulesDisabled(async ctx=>{
    await ctx.firestore().doc(base+'/items/supply').set({...item('supply'),bagId:'b'});
  });
  await linkBag('a','b');
  const snapshot={bags:[] as Bag[],items:[] as InventoryItem[],members:[],auditLog:[]};
  await readInventoryBackup(d,'c',snapshot,null);
  assert.deepEqual(snapshot.items.map(i=>i.id).sort(),['goods','holder-b','supply']);
  verifyBackupLinks(snapshot,true);
  assert.throws(()=>verifyBackupLinks({...snapshot,items:snapshot.items.filter(i=>i.id!=='supply')},true),/Unvollständige/);
  const emptyUi={...snapshot,items:[],bags:[]};
  await readInventoryBackup(d,'c',emptyUi,snapshot);
  assert.equal(emptyUi.items.length,3);
  await commitInventoryOperation(db(),'c','player',async read=>{
    await read.bag('b');const i=(await read.item('supply'))!;
    return {bags:new Map([['b',{currentWeight:4,itemCount:4}]]),items:new Map([[i.id,{...i,quantity:4}]])};
  });
  const mirror={...snapshot,items:[] as InventoryItem[],bags:[await loadBag('a'),await loadBag('b')]};
  await readInventoryBackup(d,'c',mirror,snapshot);
  assert.equal(mirror.items.find(i=>i.id==='supply')!.quantity,4);
  assert.equal(mirror.bags[0].currentWeight,8);
  assert.equal(snapshot.items.find(i=>i.id==='supply')!.quantity,3);
  verifyBackupLinks(mirror,true);
  await assertFails(readInventoryBackup(db('outsider'),'c',{...mirror},null));
});
test('links: moving inside a full bag does not require writing an unchanged locked ancestor',async()=>{
  await seedBags('c');
  await linkBag('a','b');await linkBag('b','c');
  await updateDoc(doc(db('dm'),base,'bags','a'),{'access.writeMode':'dm','access.depositMode':'dm'});
  await updateDoc(doc(db('dm'),base,'bags','b'),{kind:'container',maxWeight:7});
  const old=await loadBag('a');
  const result=await commitInventoryOperation(db(),'c','player',async read=>{
    await read.bag('b');await read.bag('c');await read.item('transferred');
    return {bags:new Map([['b',{currentWeight:6}],['c',{currentWeight:4}]]),
      items:new Map([['transferred',{...item('transferred'),bagId:'c',quantity:1}]])};
  });
  assert.equal(result.bags.has('a'),false);
  assert.deepEqual(await loadBag('a'),old);
});

test('links: real item transfer across two independent four-link chains fits the rules budget',async()=>{
  await seedBags('c','d','e','f','g','h','i','j');
  for(const [parent,child] of [['a','b'],['b','c'],['c','d'],['d','e'],['f','g'],['g','h'],['h','i'],['i','j']])await linkBag(parent,child);
  await env.withSecurityRulesDisabled(async ctx=>{
    await ctx.firestore().doc(base+'/items/supply').set({...item('supply'),bagId:'e'});
  });
  await commitInventoryOperation(db(),'c','player',async read=>{
    await read.bag('e');await read.bag('j');
    const supply=(await read.item('supply'))!;
    await read.item('moved');
    return {bags:new Map([['e',{currentWeight:0,itemCount:0}],['j',{currentWeight:6,itemCount:6}]]),
      items:new Map<string,InventoryItem|null>([['supply',null],['moved',{...supply,id:'moved',bagId:'j'}]])};
  });
  assert.equal((await loadBag('a')).currentWeight,16);
  assert.equal((await loadBag('f')).currentWeight,22);
});
test('links: eight-charge stack split and rejoin on a container with an existing parent',async()=>{
  await seedBags('outer');
  await linkBag('outer','a');
  const resources=Array.from({length:8},(_,i)=>({id:'r'+i,name:'Use '+i,current:1,maximum:1,reset:'dawn' as const,recovery:'all'}));
  await env.withSecurityRulesDisabled(async ctx=>{
    await ctx.firestore().doc(base+'/items/goods').update({resources,resourceVersion:1,resourceRevision:5});
  });
  await commitInventoryOperation(db(),'c','player',async read=>{
    await read.bag('a');const original=(await read.item('goods'))!;await read.item('single');
    return {items:new Map([['goods',{...original,quantity:2}],['single',{...original,id:'single',quantity:1,linkedBagId:'b'}]]),
      bags:new Map([['a',{currentWeight:3,currentValue:30,currentVolume:3,itemCount:3}]])};
  });
  assert.equal((await loadBag('outer')).currentWeight,10);
  await commitInventoryOperation(db(),'c','player',async read=>{
    await read.bag('a');const original=(await read.item('goods'))!;await read.item('single');
    return {items:new Map<string,InventoryItem|null>([['goods',{...original,quantity:3}],['single',null]]),
      bags:new Map([['a',{currentWeight:6,currentValue:30,currentVolume:3,itemCount:3}]])};
  });
  assert.equal((await loadBag('outer')).currentWeight,7);
  assert.equal((await loadBag('b')).parentLink,null);
  assert.equal((await getDoc(doc(db(),base,'items','goods'))).data()?.resources.length,8);
});

test('links: bulk maintenance restore works across many inventories',async()=>{
  const d=db('dm'), batch=writeBatch(d);
  for(let n=0;n<28;n++){
    const bagId='restored'+n;
    batch.set(doc(d,base,'bags',bagId),{...bag(bagId),...(n%2===1?{parentLink:{bagId:'restored'+(n-1),itemId:'restore'+(n-1)}}:{currentWeight:6,linkedTotal:3,linkedWeights:{['restored'+(n+1)]:3},linkedDepths:{['restored'+(n+1)]:1}})});
    batch.set(doc(d,base,'items','restore'+n),{...item('restore'+n),bagId,quantity:1,weightPerUnit:3,...(n%2===0?{linkedBagId:'restored'+(n+1)}:{})});
  }
  batch.update(doc(d,base),{maintenanceRevision:1});
  await assertSucceeds(batch.commit());
  assert.equal((await loadBag('restored27')).parentLink?.bagId,'restored26');
});

test('links: legacy DM inventories with capacity but no access map can be linked and detached',async()=>{
  await env.withSecurityRulesDisabled(async ctx=>{
    for(const id of ['legacyA','legacyB']) {
      const {access, ...legacy}=bag(id);
      await ctx.firestore().doc(base+'/bags/'+id).set(legacy);
    }
  });
  await linkBag('legacyA','legacyB','legacyHolder','dm');
  assert.equal((await loadBag('legacyA')).currentWeight,7);
  await commitInventoryOperation(db('dm'),'c','dm',async read=>{
    await read.bag('legacyA');
    const i=(await read.item('legacyHolder'))!;
    return {items:new Map([[i.id,{...i,linkedBagId:undefined}]]),bags:new Map([['legacyA',{}]])};
  });
  assert.equal((await loadBag('legacyA')).currentWeight,4);
});
