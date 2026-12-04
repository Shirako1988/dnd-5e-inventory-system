import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {testAuditLogs} from './auditBrowser.mjs';
const vite=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','4173','--strictPort'],{stdio:'pipe'});
let output='';vite.stdout.on('data',d=>output+=d);vite.stderr.on('data',d=>output+=d);
const origin='http://127.0.0.1:4173/dnd-5e-inventory-system/';let browser;
try{
 for(let i=0;i<200;i++){try{if((await fetch(origin)).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH || chromium.executablePath(),args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1440,height:1050}});const errors=[];
 const thumbnail=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=1024;const ctx=c.getContext('2d');ctx.fillStyle='#94672f';ctx.fillRect(0,0,1024,1024);return c.toDataURL('image/png').split(',')[1];});
 const imageRequests=[];
 await page.route('https://images.test/**',async route=>{imageRequests.push(route.request().url());await route.fulfill({status:200,headers:{'access-control-allow-origin':'*','content-type':'image/png'},body:Buffer.from(thumbnail,'base64')});});
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.addInitScript(()=>{
  if(localStorage.getItem('test-seeded'))return;
  const access={targetMode:'all',targetUserIds:[],depositMode:'all',depositUserIds:[],readMode:'all',readUserIds:[],writeMode:'all',writeUserIds:[]};
  const bag=id=>({id,name:id==='a'?'Testinventar':'Zielinventar',ownerUid:null,type:'party',kind:'inventory',sortIndex:id==='a'?0:1,maxWeight:null,maxVolume:null,currentWeight:20,currentVolume:0,currentValue:30,itemCount:7,currency:id==='a'?{pp:1,gp:2,ep:3,sp:4,cp:5}:{pp:0,gp:0,ep:0,sp:0,cp:0},access,targetAccessKeys:['__all__'],createdAt:1,updatedAt:1});
  const item=(id,name,quantity)=>({id,bagId:'a',name,quantity,weightPerUnit:1,volumePerUnit:0,valuePerUnit:10,description:'',notes:'',category:'tool',createdBy:'local',updatedBy:'local',createdAt:1,updatedAt:1});
  localStorage.setItem('dnd-inventory-bags',JSON.stringify([bag('a'),bag('b')]));
  localStorage.setItem('dnd-inventory-items',JSON.stringify([
   {...item('kit','Test-Kit',3),imageUrl:'https://images.test/kit.png',resources:[{id:'uses',name:'Anwendungen',current:10,maximum:10,reset:'none',recovery:'all'}]},
   {...item('rest','Test-Stab',2),resources:[{id:'short',name:'Kurze Rast',current:0,maximum:3,reset:'shortRest',recovery:'all'},{id:'dawn',name:'Morgen',current:0,maximum:4,reset:'dawn',recovery:'all'}]},
   {...item('goods','Schwert zum Verkauf',3),category:'sale'},
   {...item('rations','Rationen',2),category:'sale'},
  ]));localStorage.setItem('test-seeded','1');
 });
 await page.goto(origin);await page.getByRole('heading',{name:'Items in dieser Tasche'}).waitFor();
 const records=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('dnd-inventory-items')));
 const bags=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('dnd-inventory-bags')));
 await page.locator('[data-item-id="kit"]').getByRole('button',{name:/ verbrauchen$/}).click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dnd-inventory-items')).some(i=>i.name==='Test-Kit'&&i.resources[0].current===9));
 let kits=(await records()).filter(i=>i.name==='Test-Kit');assert.deepEqual(kits.map(i=>[i.quantity,i.resources[0].current]).sort(),[[1,9],[2,10]]);
 let partial=kits.find(i=>i.quantity===1);await page.locator(`[data-item-id="${partial.id}"]`).getByRole('spinbutton').fill('2');await page.locator(`[data-item-id="${partial.id}"]`).getByRole('button',{name:/ verbrauchen$/}).click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dnd-inventory-items')).some(i=>i.name==='Test-Kit'&&i.resources[0].current===7));
 await page.waitForFunction(()=>Array.from(document.images).some(i=>i.src.startsWith('blob:')&&i.complete&&i.naturalWidth===384));
 assert.equal(imageRequests.length,1);
 console.log('PASS: visible image downloads once and is resized to a 384px cached preview');
 console.log('PASS: per-exemplar consumption and stack splitting');
 partial=(await records()).find(i=>i.name==='Test-Kit'&&i.resources[0].current===7);
 const partialRow=page.locator(`[data-item-id="${partial.id}"]`);
 await partialRow.getByRole('spinbutton').fill('4');assert.ok(await partialRow.getByRole('button',{name:/ wiederherstellen$/}).isDisabled());
 await partialRow.getByRole('spinbutton').fill('3');await partialRow.getByRole('button',{name:/ wiederherstellen$/}).click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dnd-inventory-items')).some(i=>i.name==='Test-Kit'&&i.quantity===3&&i.resources[0].current===10));
 assert.equal((await records()).filter(i=>i.name==='Test-Kit').length,1);
 const fullKit=(await records()).find(i=>i.name==='Test-Kit');const fullRow=page.locator(`[data-item-id="${fullKit.id}"]`);
 assert.ok(await fullRow.getByRole('button',{name:/ wiederherstellen$/}).isDisabled());
 await fullRow.getByRole('spinbutton').fill('0');assert.ok(await fullRow.getByRole('button',{name:/ verbrauchen$/}).isDisabled());
 await fullRow.getByRole('spinbutton').fill('3');await fullRow.getByRole('button',{name:/ verbrauchen$/}).click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dnd-inventory-items')).some(i=>i.name==='Test-Kit'&&i.resources[0].current===7));
 console.log('PASS: plus restores exactly one specimen, merges full kits and prevents overflow/zero amounts');
 const emptyStaff=page.locator('[data-item-id="rest"]');
 assert.ok(await emptyStaff.getByRole('button',{name:'Kurze Rast verbrauchen'}).isDisabled());
 await emptyStaff.getByRole('button',{name:'Kurze Rast wiederherstellen'}).click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dnd-inventory-items')).filter(i=>i.name==='Test-Stab').length===2);
 let restoredStaff=(await records()).find(i=>i.name==='Test-Stab'&&i.resources[0].current===1);
 assert.equal(restoredStaff.quantity,1);
 await page.locator(`[data-item-id="${restoredStaff.id}"]`).getByRole('button',{name:'Kurze Rast verbrauchen'}).click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dnd-inventory-items')).some(i=>i.name==='Test-Stab'&&i.quantity===2&&i.resources[0].current===0));
 console.log('PASS: manual restoration splits only one specimen from a depleted stack');
 await page.getByRole('button',{name:'Long Rest',exact:true}).click();await page.getByRole('button',{name:'Regenerieren',exact:true}).click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dnd-inventory-items')).some(i=>i.name==='Test-Stab'&&i.resources[0].current===3));
 let staff=(await records()).find(i=>i.name==='Test-Stab');assert.equal(staff.resources[1].current,0);
 await page.locator(`[data-item-id="${staff.id}"]`).getByRole('button',{name:/ verbrauchen$/}).first().click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dnd-inventory-items')).filter(i=>i.name==='Test-Stab').length===2);
 await page.getByRole('button',{name:'Long Rest',exact:true}).click();await page.getByRole('button',{name:'Regenerieren',exact:true}).click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dnd-inventory-items')).filter(i=>i.name==='Test-Stab').length===1);
 assert.equal((await records()).find(i=>i.name==='Test-Stab').quantity,2);
 console.log('PASS: rest merges matching recovered specimens without quantity loss');
 await page.getByRole('button',{name:'Dawn',exact:true}).click();await page.getByRole('button',{name:'Regenerieren',exact:true}).click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dnd-inventory-items')).some(i=>i.name==='Test-Stab'&&i.resources[1].current===4));
 assert.equal((await records()).find(i=>i.name==='Test-Kit'&&i.quantity===1).resources[0].current,7);
 console.log('PASS: Long Rest includes Short Rest; Dawn and non-regenerating kits remain independent');
 await page.locator('[data-item-id="goods"]').getByRole('button',{name:'Verkaufen',exact:true}).click();await page.getByRole('spinbutton',{name:'Verkaufsmenge'}).fill('2');await page.getByRole('button',{name:'Verkaufen und löschen'}).click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dnd-inventory-items')).find(i=>i.id==='goods')?.quantity===1);
 assert.equal((await records()).find(i=>i.id==='rations').quantity,2);
 console.log('PASS: partial single-item sale leaves rations and remaining sword intact');
 await page.getByRole('button',{name:'Alle Münzen übertragen',exact:true}).click();
 await page.waitForFunction(()=>Object.values(JSON.parse(localStorage.getItem('dnd-inventory-bags'))[0].currency).every(n=>n===0));
 const money=await bags();assert.ok(Object.values(money.find(b=>b.id==='b').currency).some(n=>n>0));assert.ok(await page.getByRole('button',{name:'Rückgängig',exact:true}).isDisabled());
 console.log('PASS: all denominations transferred together; no unsafe single-sided undo');
 await page.getByRole('button',{name:'Inventar Zielinventar einklappen'}).click();await page.reload();await page.getByRole('button',{name:'Inventar Zielinventar ausklappen'}).waitFor();
 assert.equal((await records()).filter(i=>i.name==='Test-Kit').reduce((n,i)=>n+i.quantity,0),3);
 await page.locator('[data-item-id="kit"]').scrollIntoViewIfNeeded();
 await page.waitForFunction(()=>Array.from(document.images).some(i=>i.src.startsWith('blob:')&&i.complete&&i.naturalWidth===384));
 assert.equal(imageRequests.length,1);
 console.log('PASS: thumbnail survives reload without another original download');
 console.log('PASS: collapsed inventories and resource states survive reload');
 await page.getByPlaceholder('z. B. Heiltrank, rope, longsword...').fill("Healer's Kit");
 await page.getByRole('button').filter({hasText:/Healer's Kit/}).first().click();
 await page.getByLabel('Maximale Anwendungen 1').waitFor();assert.equal(await page.getByLabel('Maximale Anwendungen 1').inputValue(),'10');assert.equal(await page.getByLabel('Regeneration 1').inputValue(),'none');
 console.log('PASS: catalog loads on demand with configured kit resources');
 await page.locator('[data-item-id="kit"]').getByRole('button',{name:'Bearbeiten',exact:true}).click();
 const editor=page.locator('[data-item-id="kit"]');
 await editor.getByLabel('Ressourcenname 1').fill('Verbände');await editor.getByLabel('Maximale Anwendungen 1').fill('12');await editor.getByLabel('Regeneration 1').selectOption('shortRest');await editor.getByLabel('Regenerationsmenge 1').fill('2');await editor.getByRole('button',{name:'Speichern',exact:true}).click();
 await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dnd-inventory-items')).find(i=>i.id==='kit')?.resources[0].name==='Verbände');
 const edited=(await records()).find(i=>i.id==='kit');assert.equal(edited.resources[0].maximum,12);assert.equal(edited.resources[0].reset,'shortRest');assert.equal(edited.resources[0].recovery,'2');
 console.log('PASS: resource name, maximum, reset and recovery are editable');
 const staffId=(await records()).find(i=>i.name==='Test-Stab').id;
 await page.locator(`[data-item-id="${staffId}"]`).getByRole('button',{name:'Bearbeiten',exact:true}).click();
 let resourceEditor=page.locator(`[data-item-id="${staffId}"]`);
 await resourceEditor.getByRole('button',{name:'Ressource entfernen',exact:true}).first().click();
 await resourceEditor.getByRole('button',{name:'Speichern',exact:true}).click();
 await page.waitForFunction(id=>JSON.parse(localStorage.getItem('dnd-inventory-items')).find(i=>i.id===id)?.resources.length===1,staffId);
 assert.equal((await records()).find(i=>i.id===staffId).resources[0].id,'dawn');
 await resourceEditor.getByRole('button',{name:'Bearbeiten',exact:true}).click();
 await resourceEditor.getByRole('button',{name:'Ressource entfernen',exact:true}).click();
 await resourceEditor.getByRole('button',{name:'Speichern',exact:true}).click();
 await page.waitForFunction(id=>JSON.parse(localStorage.getItem('dnd-inventory-items')).find(i=>i.id===id)?.resources.length===0,staffId);
 assert.equal((await records()).find(i=>i.id===staffId).quantity,2);
 assert.equal((await records()).find(i=>i.id===staffId).resourceVersion,1);
 await page.reload();await page.getByRole('heading',{name:'Items in dieser Tasche'}).waitFor();
 assert.equal((await records()).find(i=>i.id===staffId).resources.length,0);
 assert.equal(await page.getByRole('alert').count(),0);
 console.log('PASS: editor removes one resource and the last resource; quantity and removal survive reload');
 await mkdir('test-results',{recursive:true});await page.screenshot({path:'test-results/inventory-desktop.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'test-results/inventory-mobile.png',fullPage:true});
 const cachePage=await browser.newPage({viewport:{width:1600,height:1750}});
 cachePage.on('pageerror',error=>errors.push(error.message));
 const cacheUrl='https://images.test/local-thumbnail.png';
 const expiredUrl='https://images.test/expired-thumbnail.png';
 const legacyUrl='https://images.test/legacy-thumbnail.png';
 const setupUrl=origin+'thumbnail-cache-fixture';
 await cachePage.route(setupUrl,route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
 await cachePage.goto(setupUrl);
 const cacheSeedTime=await cachePage.evaluate(async ({thumbnail,cacheUrl,expiredUrl,legacyUrl})=>{
  const access={targetMode:'all',targetUserIds:[],depositMode:'all',depositUserIds:[],readMode:'all',readUserIds:[],writeMode:'all',writeUserIds:[]};
  const bag=(index,imageUrl)=>({id:`thumb-${index}`,name:`Bildtest ${index}`,sortIndex:index,imageUrl,ownerUid:null,type:'party',kind:'inventory',maxWeight:null,maxVolume:null,currentWeight:0,currentVolume:0,currentValue:0,itemCount:0,access,targetAccessKeys:['__all__'],createdAt:1,updatedAt:1});
  localStorage.setItem('dnd-inventory-bags',JSON.stringify([
   ...Array.from({length:4},(_,i)=>bag(i,`https://images.test/slow-${i}.png`)),bag(4,cacheUrl),
  ]));
  localStorage.setItem('dnd-inventory-items','[]');
  const db=await new Promise((resolve,reject)=>{
   const request=indexedDB.open('inventory-thumbnails-v1',1);
   request.onupgradeneeded=()=>request.result.createObjectStore('images',{keyPath:'url'});
   request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  });
  const now=Date.now(),day=86400000;
  const blob=new Blob([Uint8Array.from(atob(thumbnail),char=>char.charCodeAt(0))],{type:'image/png'});
  const recent={blob,createdAt:now-90*day,lastUsedAt:now-59*day};
  await new Promise((resolve,reject)=>{
   const tx=db.transaction('images','readwrite'),store=tx.objectStore('images');
   store.put({url:cacheUrl,...recent});
   store.put({url:expiredUrl,...recent,lastUsedAt:now-61*day});
   store.put({url:legacyUrl,blob,createdAt:now-90*day});
   for(let i=0;i<203;i++)store.put({url:`https://images.test/stored-${i}.png`,...recent});
   tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
  });
  db.close();
  return now;
 },{thumbnail,cacheUrl,expiredUrl,legacyUrl});

 const requests=[];
 let finishSlowDownloads;
 const slowDownloads=new Promise(resolve=>{finishSlowDownloads=resolve;});
 await cachePage.route('https://images.test/**',async route=>{
  const url=route.request().url();
  requests.push(url);
  if(url.includes('/slow-'))await slowDownloads;
  try {
   await route.fulfill({status:200,headers:{'access-control-allow-origin':'*','content-type':'image/png'},body:Buffer.from(thumbnail,'base64')});
  } catch(error) {
   if(!cachePage.isClosed())throw error;
  }
 });
 try {
  await cachePage.goto(origin);
  await cachePage.getByRole('heading',{name:'Bildtest 4',exact:true}).waitFor();
  await cachePage.waitForFunction(()=>{
   const image=document.querySelector('button[title="Bild für Tasche Bildtest 4 ändern"] img');
   return image?.src.startsWith('blob:')&&image.complete&&image.naturalWidth>0;
  },null,{timeout:8000});
  assert.equal(requests.filter(url=>url.includes('/slow-')).length,4);
  assert.ok(!requests.includes(cacheUrl));
  console.log('PASS: cached previews appear while four original downloads are waiting');

  finishSlowDownloads();
  const cacheState=await cachePage.evaluate(async ({cacheUrl,expiredUrl,legacyUrl,cacheSeedTime})=>{
   const db=await new Promise((resolve,reject)=>{
    const request=indexedDB.open('inventory-thumbnails-v1',1);
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
   });
   const read=request=>new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
   const deadline=Date.now()+8000;
   try {
    while(true){
     const store=db.transaction('images').objectStore('images');
     const [cached,expired,legacy,count]=await Promise.all([read(store.get(cacheUrl)),read(store.get(expiredUrl)),read(store.get(legacyUrl)),read(store.count())]);
     const checked={version:db.version,lastUsedAt:cached?.lastUsedAt,createdAt:cached?.createdAt,hasExpired:Boolean(expired),legacyLastUsedAt:legacy?.lastUsedAt,count};
     if(cached?.lastUsedAt>=cacheSeedTime && !expired && legacy?.lastUsedAt>=cacheSeedTime && count===209 || Date.now()>deadline)return checked;
     await new Promise(resolve=>setTimeout(resolve,50));
    }
   } finally {db.close();}
  },{cacheUrl,expiredUrl,legacyUrl,cacheSeedTime});
  assert.equal(cacheState.version,1);
  assert.equal(cacheState.createdAt,cacheSeedTime-90*86400000);
  assert.ok(cacheState.lastUsedAt>=cacheSeedTime);
  assert.ok(cacheState.legacyLastUsedAt>=cacheSeedTime);
  assert.equal(cacheState.hasExpired,false);
  assert.equal(cacheState.count,209);
  assert.ok(!requests.includes(cacheUrl));
  console.log('PASS: cache hits renew 60-day inactivity, old records are retained, and more than 200 previews survive');
 } finally {
  finishSlowDownloads();
  await cachePage.close();
 }

 const uploadPage=await browser.newPage({viewport:{width:1440,height:1050}});
 uploadPage.on('pageerror',error=>errors.push(error.message));
 await uploadPage.addInitScript(()=>{
  if(localStorage.getItem('upload-seeded'))return;
  const access={targetMode:'all',targetUserIds:[],depositMode:'all',depositUserIds:[],readMode:'all',readUserIds:[],writeMode:'all',writeUserIds:[]};
  localStorage.setItem('dnd-inventory-bags',JSON.stringify([{id:'legacy-bag',name:'Altinventar',kind:'inventory',type:'party',ownerUid:null,sortIndex:0,maxWeight:null,maxVolume:null,currentWeight:3,currentVolume:0,currentValue:0,itemCount:3,currency:{pp:1,gp:2,ep:0,sp:0,cp:5},access,targetAccessKeys:['__all__'],imageUrl:'https://images.test/legacy-bag.png',imageZoom:1.3,imagePositionX:15,imagePositionY:81,createdAt:1,updatedAt:1}]));
  localStorage.setItem('dnd-inventory-items',JSON.stringify([{id:'legacy-item',bagId:'legacy-bag',name:'Altbestand',quantity:3,weightPerUnit:1,volumePerUnit:0,valuePerUnit:0,description:'Vorhandene Beschreibung',notes:'Vorhandene Notizen',category:'tool',imageUrl:'https://images.test/legacy.png',imageZoom:1.6,imagePositionX:21,imagePositionY:71,resources:[{id:'uses',name:'Anwendungen',current:7,maximum:10,reset:'none',recovery:'all'}],createdBy:'local',updatedBy:'local',createdAt:1,updatedAt:1}]));
  localStorage.setItem('upload-seeded','1');
 });
 const uploadContext=uploadPage.context();
 for(const pattern of ['https://images.test/**','https://i.postimg.cc/**'])await uploadContext.route(pattern,route=>route.fulfill({status:200,headers:{'access-control-allow-origin':'*','content-type':'image/png'},body:Buffer.from(thumbnail,'base64')}));
 const uploadedImage='https://i.postimg.cc/Test1234/Neues-Bild.png';
 let popupMode='message';
 let popupMessage=encodeURIComponent(`[url=https://postimg.cc/Test1234][img]${uploadedImage}[/img][/url]`);
 await uploadContext.route(/^https:\/\/postimages\.org\/upload\?/,route=>{
  const params=new URL(route.request().url()).searchParams;
  const id=params.get('areaid');
  const returnTo=decodeURIComponent(params.get('forumurl'));
  const action=popupMode==='redirect'
   ? `location.href=${JSON.stringify(returnTo)}+'#'+new URLSearchParams({postimage_id:${JSON.stringify(id)},postimage_text:decodeURIComponent(${JSON.stringify(popupMessage)})})`
   : `opener.postMessage({id:${JSON.stringify(id)},message:${JSON.stringify(popupMessage)}},'*');window.close()`;
  return route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><meta charset="utf-8"><button onclick="${action.replaceAll('&','&amp;').replaceAll('"','&quot;')}">Testbild übernehmen</button>`});
 });
 await uploadPage.goto(origin);
 await uploadPage.getByRole('heading',{name:'Items in dieser Tasche'}).waitFor();
 const uploadItems=()=>uploadPage.evaluate(()=>JSON.parse(localStorage.getItem('dnd-inventory-items')));
 const uploadBags=()=>uploadPage.evaluate(()=>JSON.parse(localStorage.getItem('dnd-inventory-bags')));
 const originalImageItem=(await uploadItems())[0],originalImageBag=(await uploadBags())[0];
 const imageFields=value=>[value.imageUrl,value.imageZoom,value.imagePositionX,value.imagePositionY];
 const openImage=async()=>{await uploadPage.getByTitle('Bild für Altbestand ändern',{exact:true}).click();return uploadPage.getByRole('dialog',{name:'Bild für Item',exact:true});};
 let imageDialog=await openImage();
 assert.equal(await imageDialog.getByLabel('Direkte Bild-URL').inputValue(),originalImageItem.imageUrl);
 assert.equal(await imageDialog.getByRole('slider').first().inputValue(),'1.6');
 await imageDialog.getByRole('button',{name:'Abbrechen',exact:true}).click();
 assert.deepEqual((await uploadItems())[0],originalImageItem);
 console.log('PASS: existing external images and crop settings open without migration or data changes');

 async function receiveImage(dialog){
  const popupPromise=uploadPage.waitForEvent('popup');
  await dialog.getByRole('button',{name:'Bild hochladen',exact:true}).click();
  const popup=await popupPromise;
  await popup.getByRole('button',{name:'Testbild übernehmen'}).click();
  await dialog.getByRole('status').filter({hasText:'Bild übernommen'}).waitFor();
 }
 imageDialog=await openImage();
 await receiveImage(imageDialog);
 assert.equal(await imageDialog.getByLabel('Direkte Bild-URL').inputValue(),uploadedImage);
 assert.equal(await imageDialog.getByRole('slider').first().inputValue(),'1');
 assert.deepEqual((await uploadItems())[0],originalImageItem);
 assert.deepEqual((await uploadBags())[0],originalImageBag);
 await imageDialog.getByRole('button',{name:'Abbrechen',exact:true}).click();
 assert.deepEqual((await uploadItems())[0],originalImageItem);
 console.log('PASS: official popup response updates preview only; cancelling retains old image and all inventory data');

 imageDialog=await openImage();
 await uploadPage.evaluate(()=>{window.originalTestOpen=window.open;window.open=()=>null;});
 await imageDialog.getByRole('button',{name:'Bild hochladen',exact:true}).click();
 await imageDialog.getByRole('alert').filter({hasText:'blockiert'}).waitFor();
 assert.equal(await imageDialog.getByLabel('Direkte Bild-URL').inputValue(),originalImageItem.imageUrl);
 await uploadPage.evaluate(()=>{window.open=window.originalTestOpen;delete window.originalTestOpen;});
 const closedPopupPromise=uploadPage.waitForEvent('popup');
 await imageDialog.getByRole('button',{name:'Bild hochladen',exact:true}).click();
 const closedPopup=await closedPopupPromise;
 await imageDialog.getByRole('button',{name:'Upload abbrechen',exact:true}).click();
 assert.ok(closedPopup.isClosed());
 await imageDialog.getByRole('button',{name:'Abbrechen',exact:true}).click();
 assert.deepEqual((await uploadItems())[0],originalImageItem);
 console.log('PASS: blocked popups and cancelled uploads preserve existing images');

 imageDialog=await openImage();
 popupMode='redirect';
 await receiveImage(imageDialog);
 assert.equal(await imageDialog.getByLabel('Direkte Bild-URL').inputValue(),uploadedImage);
 await imageDialog.getByRole('button',{name:'Speichern',exact:true}).click();
 await imageDialog.waitFor({state:'hidden'});
 let savedImageItem=(await uploadItems())[0];
 assert.equal(savedImageItem.imageUrl,uploadedImage);
 for(const key of ['quantity','resources','description','notes','weightPerUnit','valuePerUnit','bagId'])assert.deepEqual(savedImageItem[key],originalImageItem[key]);
 assert.deepEqual((await uploadBags())[0].currency,originalImageBag.currency);
 imageDialog=await openImage();
 await imageDialog.getByRole('button',{name:'Bildänderung rückgängig',exact:true}).click();
 await imageDialog.waitFor({state:'hidden'});
 assert.deepEqual(imageFields((await uploadItems())[0]),imageFields(originalImageItem));
 console.log('PASS: legacy redirect, explicit save and atomic image undo retain quantity, resources, coins and the original crop');

 imageDialog=await openImage();
 await imageDialog.getByLabel('Direkte Bild-URL').fill('https://images.test/manueller-link.png');
 await imageDialog.getByRole('button',{name:'Speichern',exact:true}).click();
 await imageDialog.waitFor({state:'hidden'});
 await uploadPage.reload();
 await uploadPage.getByRole('heading',{name:'Items in dieser Tasche'}).waitFor();
 assert.equal((await uploadItems())[0].imageUrl,'https://images.test/manueller-link.png');
 assert.deepEqual((await uploadItems())[0].resources,originalImageItem.resources);
 console.log('PASS: manually entered image links from other hosts still save and survive reload');

 popupMode='message';
 await uploadPage.getByTitle('Bild für Tasche Altinventar ändern',{exact:true}).click();
 const bagImageDialog=uploadPage.getByRole('dialog',{name:'Bild für Tasche',exact:true});
 await receiveImage(bagImageDialog);
 await uploadPage.setViewportSize({width:390,height:844});
 assert.ok(await uploadPage.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
 await bagImageDialog.getByRole('button',{name:'Speichern',exact:true}).scrollIntoViewIfNeeded();
 await uploadPage.screenshot({path:'test-results/postimages-mobile.png'});
 await bagImageDialog.getByRole('button',{name:'Speichern',exact:true}).click();
 await bagImageDialog.waitFor({state:'hidden'});
 assert.equal((await uploadBags())[0].imageUrl,uploadedImage);
 await uploadPage.getByTitle('Bild für Tasche Altinventar ändern',{exact:true}).click();
 await bagImageDialog.getByRole('button',{name:'Bildänderung rückgängig',exact:true}).click();
 await bagImageDialog.waitFor({state:'hidden'});
 assert.deepEqual(imageFields((await uploadBags())[0]),imageFields(originalImageBag));
 assert.deepEqual((await uploadBags())[0].currency,originalImageBag.currency);
 await uploadPage.setViewportSize({width:1440,height:1050});
 await uploadPage.getByTitle('Bild für Tasche Altinventar ändern',{exact:true}).click();
 await uploadPage.screenshot({path:'test-results/postimages-desktop.png'});
 await bagImageDialog.getByRole('button',{name:'Abbrechen',exact:true}).click();
 console.log('PASS: bag images support the same upload, mobile layout and safe undo');
 await uploadPage.goto(origin+'tests/postimages.html?readonly');
 assert.ok(await uploadPage.getByRole('button',{name:'Bild hochladen',exact:true}).isDisabled());
 await uploadPage.close();
 console.log('PASS: read-only image controls cannot start uploads');

 const buying=await browser.newPage({viewport:{width:1440,height:1000}});buying.on('pageerror',e=>errors.push(e.message));
 await buying.addInitScript(()=>{
  if(localStorage.getItem('purchase-seeded'))return;
  const access={targetMode:'all',targetUserIds:[],depositMode:'all',depositUserIds:[],readMode:'all',readUserIds:[],writeMode:'all',writeUserIds:[]};
  const bag=(id,name,sortIndex,currency,meta={})=>({id,name,ownerUid:null,type:'party',kind:'inventory',sortIndex,maxWeight:null,maxVolume:null,currentWeight:0.02*Object.values(currency).reduce((a,b)=>a+b,0),currentVolume:0,currentValue:0,itemCount:0,currency,access,targetAccessKeys:['__all__'],createdAt:1,updatedAt:1,...meta});
  const coins={pp:0,gp:0,ep:0,sp:0,cp:0};
  localStorage.setItem('dnd-inventory-bags',JSON.stringify([
   bag('platinum','Platintasche',0,{...coins,pp:10},{itemCount:140}),
   bag('mixed','Münzmischung',1,{...coins,pp:1,gp:2,cp:10000}),
   bag('small','Kleiner Behälter',2,{...coins,pp:1},{kind:'container',maxWeight:0.05}),
  ]));
  localStorage.setItem('dnd-inventory-items',JSON.stringify([
   {id:'chalk',bagId:'platinum',name:'Testkreide',quantity:140,weightPerUnit:null,volumePerUnit:null,valuePerUnit:null,description:'Altbestand',notes:'',category:'gear',createdBy:'local',updatedBy:'local',createdAt:1,updatedAt:1},
  ]));
  localStorage.setItem('purchase-seeded','1');
 });
 await buying.goto(origin);
 await buying.getByRole('heading',{name:'Items in dieser Tasche'}).waitFor();
 const purchaseItems=()=>buying.evaluate(()=>JSON.parse(localStorage.getItem('dnd-inventory-items')));
 const purchaseBags=()=>buying.evaluate(()=>JSON.parse(localStorage.getItem('dnd-inventory-bags')));
 const storedQuantity=quantity=>buying.waitForFunction(quantity=>JSON.parse(localStorage.getItem('dnd-inventory-items')).find(i=>i.id==='chalk').quantity===quantity,quantity);
 const originalBag=(await purchaseBags())[0];
 const qty=buying.getByRole('textbox',{name:'Menge für Testkreide',exact:true});
 await qty.fill('');
 assert.equal(await qty.inputValue(),'');
 assert.equal((await purchaseItems())[0].quantity,140);
 await qty.pressSequentially('17');
 assert.equal((await purchaseItems())[0].quantity,140);
 await qty.pressSequentially('0');
 assert.equal((await purchaseItems())[0].quantity,140);
 assert.deepEqual((await purchaseBags())[0],originalBag);
 await buying.getByRole('heading',{name:'Items in dieser Tasche'}).click();
 await storedQuantity(170);
 assert.equal((await purchaseBags())[0].mutationVersion,1);
 await qty.fill('0');await qty.press('Escape');await qty.press('Tab');
 await qty.fill('');await qty.press('Tab');assert.equal(await qty.inputValue(),'170');
 assert.equal((await purchaseBags())[0].mutationVersion,1);
 await buying.getByRole('button',{name:'Mengenänderung rückgängig'}).click();
 await storedQuantity(140);
 console.log('PASS: quantity drafts write on blur only and support cancel, empty values and undo');

 const itemName=buying.getByPlaceholder('z. B. Heiltrank, rope, longsword...');
 const description=buying.getByLabel('Beschreibung',{exact:true});
 const multiLine='Erste Zeile\nZweite Zeile mit **Details**';
 await itemName.fill('Neuer Prüfgegenstand');
 await description.fill(multiLine);
 assert.equal(await description.evaluate(field=>field.tagName),'TEXTAREA');
 assert.ok((await description.boundingBox()).width>(await itemName.boundingBox()).width);
 await buying.getByRole('button',{name:'Item hinzufügen',exact:true}).click();
 await buying.waitForFunction(()=>JSON.parse(localStorage.getItem('dnd-inventory-items')).some(i=>i.name==='Neuer Prüfgegenstand'));
 assert.equal((await purchaseItems()).find(i=>i.name==='Neuer Prüfgegenstand').description,multiLine);
 assert.deepEqual((await purchaseBags())[0].currency,originalBag.currency);
 await buying.getByRole('button',{name:'Hinzufügen rückgängig'}).click();
 await buying.waitForFunction(()=>JSON.parse(localStorage.getItem('dnd-inventory-items')).length===1);
 console.log('PASS: multiline description, ordinary addition and undo without spending coins');

 await buying.getByRole('button',{name:'Kaufen',exact:true}).click();
 await itemName.fill('Neuer Prüfgegenstand');
 await description.fill(multiLine);
 const price=buying.getByLabel('Stückwert (GP)',{exact:true});
 const preview=buying.getByRole('button',{name:'Zahlung ansehen'});
 const dialogBuy=buying.getByRole('dialog',{name:'Kauf prüfen'});
 const confirm=dialogBuy.getByRole('button',{name:'Kauf bestätigen'});
 await preview.click();
 await buying.getByRole('alert').filter({hasText:'Stückwert'}).waitFor();
 await price.fill('1');
 await preview.click();
 await dialogBuy.getByText('Abzug 1 PP',{exact:true}).waitFor();
 await dialogBuy.getByText('Rückgeld 9 GP',{exact:true}).waitFor();
 assert.equal((await purchaseItems()).length,1);
 assert.deepEqual((await purchaseBags())[0].currency,originalBag.currency);
 await dialogBuy.getByRole('button',{name:'Abbrechen'}).click();
 assert.equal(await description.inputValue(),multiLine);
 await preview.click();await confirm.click();
 await buying.getByRole('button',{name:'Kauf rückgängig'}).waitFor();
 assert.deepEqual((await purchaseBags())[0].currency,{pp:9,gp:9,ep:0,sp:0,cp:0});
 assert.equal((await purchaseItems()).find(i=>i.name==='Neuer Prüfgegenstand').description,multiLine);
 const purchasedQty=buying.getByRole('textbox',{name:'Menge für Neuer Prüfgegenstand'});
 await purchasedQty.fill('2');await purchasedQty.press('Enter');
 await buying.waitForFunction(()=>JSON.parse(localStorage.getItem('dnd-inventory-items')).find(i=>i.name==='Neuer Prüfgegenstand')?.quantity===2);
 await buying.getByRole('button',{name:'Mengenänderung rückgängig'}).click();
 await buying.waitForFunction(()=>JSON.parse(localStorage.getItem('dnd-inventory-items')).find(i=>i.name==='Neuer Prüfgegenstand')?.quantity===1);
 await buying.getByRole('button',{name:'Kauf rückgängig'}).click();
 await buying.waitForFunction(()=>JSON.parse(localStorage.getItem('dnd-inventory-items')).length===1);
 assert.deepEqual((await purchaseBags())[0].currency,originalBag.currency);
 console.log('PASS: purchase preview, cancel and sequential atomic undo with platinum change');

 await buying.getByRole('button',{name:/^Münzmischung\b/}).click();
 await itemName.fill('Kleingeld-Prüfgegenstand');
 await price.fill('1');await preview.click();
 assert.equal(await dialogBuy.getByRole('radio').count(),3);
 await dialogBuy.getByRole('radio',{name:/Kleingeld zuerst/}).check();
 await dialogBuy.getByText('Abzug 100 CP',{exact:true}).waitFor();
 await buying.setViewportSize({width:390,height:844});
 const dialogBox=await dialogBuy.boundingBox();
 assert.ok(dialogBox.x>=0&&dialogBox.x+dialogBox.width<=390);
 await buying.screenshot({path:'test-results/purchase-mobile.png'});
 await buying.setViewportSize({width:1440,height:1000});
 await buying.screenshot({path:'test-results/purchase-desktop.png'});
 await confirm.click();
 await buying.getByRole('button',{name:'Kauf rückgängig'}).waitFor();
 assert.deepEqual((await purchaseBags())[1].currency,{pp:1,gp:2,ep:0,sp:0,cp:9900});
 await itemName.fill('Zu teurer Prüfgegenstand');
 await price.fill('10000');await preview.click();
 assert.ok(await confirm.isDisabled());
 await dialogBuy.getByText(/Zu wenig Münzen/).waitFor();
 await dialogBuy.getByRole('button',{name:'Abbrechen'}).click();
 console.log('PASS: selectable mixed-wallet payments and insufficient funds');

 await buying.getByRole('button',{name:/^Kleiner Behälter\b/}).click();
 await itemName.fill('Prüfgegenstand für vollen Behälter');
 await price.fill('1');await preview.click();await confirm.click();
 await dialogBuy.getByRole('alert').filter({hasText:'genügend Kapazität'}).waitFor();
 assert.deepEqual((await purchaseBags())[2].currency,{pp:1,gp:0,ep:0,sp:0,cp:0});
 assert.ok(!(await purchaseItems()).some(i=>i.bagId==='small'));
 await buying.close();
 console.log('PASS: refunded coin weight respects capacity; failed purchase leaves no changes');

 const lobby=await browser.newPage({viewport:{width:1280,height:1000}});lobby.on('pageerror',e=>errors.push(e.message));
 await lobby.goto(origin+'tests/lobby.html');
 await lobby.getByRole('heading',{name:'Meine Kampagnen',exact:true}).waitFor();
 assert.equal(await lobby.getByText('Verborgene Runde',{exact:true}).count(),0);
 await lobby.getByRole('button',{name:'Ausgeblendete anzeigen (1)'}).click();
 await lobby.getByRole('button',{name:'Wieder anzeigen',exact:true}).click();
 await lobby.getByRole('button',{name:'Aus Liste ausblenden',exact:true}).first().click();
 await lobby.getByRole('button',{name:'Ausblenden',exact:true}).click();
 await lobby.getByRole('button',{name:'Ausgeblendete verbergen',exact:true}).click();
 assert.equal(await lobby.getByText('Testkampagne',{exact:true}).count(),0);
 await lobby.getByRole('button',{name:'Eigene Kampagnen wiederfinden'}).click();
 await lobby.getByRole('status').filter({hasText:'DM-Zugang'}).waitFor();
 await lobby.getByRole('button',{name:'Kampagne löschen',exact:true}).click();
 let dialog=lobby.getByRole('dialog',{name:'Kampagne endgültig löschen'});
 const destroy=dialog.getByRole('button',{name:'Endgültig löschen',exact:true});
 assert.ok(await destroy.isDisabled());
 await dialog.getByRole('textbox').fill('Falscher Name');await dialog.getByRole('checkbox').check();assert.ok(await destroy.isDisabled());
 await dialog.getByRole('textbox').fill('Testkampagne');await dialog.getByRole('checkbox').uncheck();assert.ok(await destroy.isDisabled());
 await dialog.getByRole('checkbox').check();assert.ok(await destroy.isEnabled());
 await dialog.getByRole('button',{name:'Abbrechen'}).click();assert.deepEqual(await lobby.evaluate(()=>window.lobbyEvents),['recover']);
 await lobby.getByRole('button',{name:'Kampagne löschen',exact:true}).click();
 assert.equal(await dialog.getByRole('textbox').inputValue(),'');assert.ok(await destroy.isDisabled());
 await dialog.getByRole('textbox').fill('Testkampagne');await dialog.getByRole('checkbox').check();
 await lobby.evaluate(()=>window.failDeletion=true);await destroy.click();
 await dialog.getByRole('alert').filter({hasText:'Server lehnt'}).waitFor();
 assert.deepEqual(await lobby.evaluate(()=>window.lobbyEvents),['recover']);
 await lobby.screenshot({path:'test-results/campaign-delete-desktop.png',fullPage:true});
 await lobby.setViewportSize({width:390,height:844});
 assert.ok(await lobby.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
 await lobby.screenshot({path:'test-results/campaign-delete-mobile.png',fullPage:true});
 await lobby.evaluate(()=>window.failDeletion=false);await destroy.click();
 await dialog.waitFor({state:'hidden'});
 assert.deepEqual(await lobby.evaluate(()=>window.lobbyEvents),['recover','delete:c:Testkampagne']);
 console.log('PASS: lobby hide/restore/recover and deletion guards, cancellation and visible server errors');
 await lobby.close();
 await page.setViewportSize({width:1440,height:1050});
 const logQuantity=page.locator('[data-item-id="kit"]').getByRole('textbox',{name:/Menge für/});
 const logNextQuantity=Number(await logQuantity.inputValue())+1;
 await logQuantity.fill(String(logNextQuantity));await logQuantity.press('Enter');
 await page.waitForFunction(quantity=>JSON.parse(localStorage.getItem('dnd-inventory-items')).find(item=>item.id==='kit')?.quantity===quantity,logNextQuantity);
 const inventoryBeforeLog=await page.evaluate(()=>[localStorage.getItem('dnd-inventory-items'),localStorage.getItem('dnd-inventory-bags')]);
 await page.getByRole('button',{name:'Aktivitätslog öffnen',exact:true}).click();
 const realLog=page.getByRole('dialog',{name:'Aktivitätslog',exact:true});
 await realLog.waitFor();
 const realLogCount=await realLog.getByRole('article').count();
 assert.ok(realLogCount>0);
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Aktivitätslog öffnen',exact:true}).click();
 assert.equal(await realLog.getByRole('article').count(),realLogCount);
 await realLog.getByRole('button',{name:'Aktivitätslog schließen',exact:true}).click();
 assert.deepEqual(await page.evaluate(()=>[localStorage.getItem('dnd-inventory-items'),localStorage.getItem('dnd-inventory-bags')]),inventoryBeforeLog);
 console.log('PASS: real inventory log opens with existing actions and retains local history across close/reopen without changing inventory data');
 await testAuditLogs(browser,origin,errors);
 assert.equal(errors.length,0,errors.join('\n'));
 console.log('PASS: no browser runtime exceptions');
}finally{await browser?.close();vite.kill('SIGTERM');if(!browser)console.log(output);}
