import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';

export async function testAuditLogs(browser, origin, errors) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  page.on('pageerror', error => errors.push(error.message));
  const externalRequests = [];
  page.on('request', request => { if (!request.url().startsWith(new URL(origin).origin) && !request.url().startsWith('data:')) externalRequests.push(request.url()); });
  const open = async () => {
    await page.getByRole('button', { name: 'Aktivitätslog öffnen', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Aktivitätslog', exact: true });
    await dialog.waitFor();
    return dialog;
  };
  await page.goto(origin + 'tests/audit-log.html');
  const original = await page.evaluate(() => JSON.stringify(window.auditRecords));
  let dialog = await open();
  assert.equal(await dialog.getByRole('article').count(), 8);
  assert.equal(await dialog.getByRole('region', { name: /^Heute/ }).count(), 1);
  assert.equal(await dialog.getByRole('region', { name: /^Gestern/ }).count(), 1);
  const quantity = dialog.getByRole('article', { name: 'Menge geändert · Mira', exact: true });
  await quantity.getByRole('columnheader', { name: 'Vorher', exact: true }).waitFor();
  await quantity.getByRole('columnheader', { name: 'Nachher', exact: true }).waitFor();
  await quantity.getByText('+30', { exact: true }).waitFor();
  const purchase = dialog.getByRole('article', { name: 'Item gekauft · Jonas', exact: true });
  for (const text of ['Preis', 'Bezahlt', 'Rückgeld', '1 GP', '1 PP', '9 GP']) await purchase.getByText(text, { exact: true }).waitFor();
  assert.ok(!await quantity.getByText('item_quantity_changed', { exact: true }).isVisible());
  await quantity.getByText('Originaleintrag', { exact: true }).click();
  await quantity.getByText('item_quantity_changed', { exact: true }).waitFor();
  await quantity.getByText('legacy-target-quantity', { exact: true }).waitFor();
  const message = await page.evaluate(() => window.auditRecords.find(entry => entry.id === 'quantity').message);
  await quantity.getByText(message, { exact: true }).waitFor();
  await quantity.getByText('Originaleintrag', { exact: true }).click();
  const transfer = dialog.getByRole('article', { name: 'Münzen übertragen · Mira', exact: true });
  await transfer.getByText('Quelle', { exact: true }).waitFor();
  await transfer.getByText('Ziel', { exact: true }).waitFor();
  await transfer.getByText('Bestand vorher / nachher', { exact: true }).first().click();
  await transfer.getByText('8 GP · Wert 8 gp · Gewicht 0,16 lb', { exact: true }).waitFor();
  await transfer.getByText('Bestand vorher / nachher', { exact: true }).first().click();
  console.log('PASS: log timeline groups days and presents action icons, exact quantity changes, purchase amounts and distinct transfer wallets');

  await dialog.getByLabel('Kategorie', { exact: true }).selectOption('currency');
  assert.equal(await dialog.getByRole('article').count(), 1);
  await dialog.getByLabel('Person', { exact: true }).selectOption('jonas');
  await dialog.getByText('Keine passenden Einträge', { exact: true }).waitFor();
  await dialog.getByRole('button', { name: 'Filter zurücksetzen', exact: true }).click();
  await dialog.getByLabel('Suche', { exact: true }).fill('RUCKGELD');
  assert.equal(await dialog.getByRole('article').count(), 1);
  await purchase.waitFor();
  await dialog.getByLabel('Suche', { exact: true }).fill('nora');
  assert.equal(await dialog.getByRole('article').count(), 2);
  await dialog.getByLabel('Suche', { exact: true }).fill('old_import_event');
  const legacy = dialog.getByRole('article', { name: 'Old import event · Nora', exact: true });
  await legacy.waitFor();
  assert.equal(await dialog.locator('img').count(), 0);
  assert.equal(await page.evaluate(() => window.auditInjected), undefined);
  await legacy.getByText('Originaleintrag', { exact: true }).click();
  assert.equal(await page.evaluate(() => JSON.stringify(window.auditRecords)), original);
  assert.deepEqual(await page.evaluate(() => window.auditEvents), []);
  assert.deepEqual(externalRequests, []);
  console.log('PASS: filters, accent-insensitive search and original details use only loaded entries; saved data and HTML-like text remain inert');

  await dialog.getByRole('button', { name: 'Filter zurücksetzen', exact: true }).click();
  await quantity.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/logs-desktop-dark.png' });
  await dialog.getByRole('button', { name: 'Ältere Einträge laden', exact: true }).click();
  assert.equal(await dialog.getByRole('article').count(), 9);
  assert.deepEqual(await page.evaluate(() => window.auditEvents), ['load-more']);
  assert.ok(await dialog.getByRole('button', { name: 'Ältere Einträge laden', exact: true }).isDisabled());
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.ok(await page.getByRole('button', { name: 'Aktivitätslog öffnen', exact: true }).evaluate(button => button === document.activeElement));
  dialog = await open();
  await page.keyboard.press('Tab');
  assert.ok(await dialog.getByRole('button', { name: 'Aktivitätslog schließen', exact: true }).evaluate(button => button === document.activeElement));
  await page.keyboard.press('Shift+Tab');
  assert.ok(await dialog.evaluate(element => element.contains(document.activeElement)));
  await page.keyboard.press('Escape');
  assert.deepEqual(await page.evaluate(() => window.auditEvents), ['load-more', 'close', 'close']);
  console.log('PASS: older logs load only after an explicit click; keyboard focus stays in the dialog and returns to its opener');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin + 'tests/audit-log.html?theme=light');
  dialog = await open();
  assert.notEqual(await dialog.evaluate(element => getComputedStyle(element).backgroundColor), 'rgba(0, 0, 0, 0)');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  const box = await dialog.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 844);
  await page.screenshot({ path: 'test-results/logs-mobile-light.png' });
  await dialog.getByLabel('Suche', { exact: true }).fill('old_import_event');
  await dialog.getByText('Originaleintrag', { exact: true }).click();
  assert.ok(await dialog.getByRole('article').evaluate(element => element.scrollWidth <= element.clientWidth));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.setViewportSize({ width: 320, height: 568 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  assert.ok(await dialog.getByRole('article').evaluate(element => element.scrollWidth <= element.clientWidth));
  console.log('PASS: light and dark logs, expanded long original text and mobile layouts fit without horizontal overflow');

  await page.goto(origin + 'tests/audit-log.html?loading');
  dialog = await open();
  await dialog.getByText('Einträge werden geladen …', { exact: true }).waitFor();
  assert.ok(await dialog.getByRole('button', { name: 'Wird geladen …', exact: true }).isDisabled());
  await page.goto(origin + 'tests/audit-log.html?error');
  dialog = await open();
  await dialog.getByRole('alert').waitFor();
  assert.equal(await dialog.getByText('Noch keine Einträge', { exact: true }).count(), 0);
  await page.goto(origin + 'tests/audit-log.html?many');
  dialog = await open();
  assert.equal(await dialog.getByRole('article').count(), 500);
  assert.ok(await dialog.getByRole('button', { name: 'Ältere Einträge laden', exact: true }).isDisabled());
  await dialog.getByLabel('Suche', { exact: true }).fill('Prüfgegenstand #499');
  assert.equal(await dialog.getByRole('article').count(), 1);
  assert.deepEqual(await page.evaluate(() => window.auditEvents), []);
  assert.deepEqual(externalRequests, []);
  await page.close();
  console.log('PASS: loading/error states and the existing 500-entry ceiling remain clear; filtering 500 entries makes no requests');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {chromium} = await import('playwright');
  const {spawn} = await import('node:child_process');
  const {mkdir} = await import('node:fs/promises');
  const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], {stdio:'pipe'});
  let browser;
  try {
    const origin='http://127.0.0.1:4173/dnd-5e-inventory-system/';
    for(let i=0;i<200;i++){try{if((await fetch(origin)).ok)break;}catch{}await new Promise(resolve=>setTimeout(resolve,100));}
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH || chromium.executablePath(),args:['--no-sandbox']});
    await mkdir('test-results',{recursive:true});
    const errors=[];
    await testAuditLogs(browser,origin,errors);
    assert.deepEqual(errors,[]);
    console.log('PASS: no log browser runtime exceptions');
  } finally {await browser?.close();vite.kill('SIGTERM');}
}
