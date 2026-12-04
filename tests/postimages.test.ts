import { test } from 'node:test';
import assert from 'node:assert/strict';
import { postimagesMessageImage, postimagesUploadUrl, postimagesRedirectData, POSTIMAGES_ORIGIN } from '../src/postimages';

const popup = {} as Window;
const session = { id: 'inventory_test_123', popup };
const image = 'https://i.postimg.cc/AbCd1234/Inventar-Test.png';
const bbcode = `[url=https://postimg.cc/Test1234][img]${image}[/img][/url]`;
const event = (message: unknown, changes = {}) => ({ origin: POSTIMAGES_ORIGIN, source: popup, data: { id: session.id, message }, ...changes });

test('official popup URL uses a named session, large image code, and no private query or fragment', () => {
  const url = new URL(postimagesUploadUrl(session.id, 'https://example.test/inventory/?campaign=private#token'));
  assert.equal(url.origin, POSTIMAGES_ORIGIN);
  assert.equal(url.pathname, '/upload');
  assert.equal(url.searchParams.get('areaid'), session.id);
  assert.equal(url.searchParams.get('pm'), '1');
  assert.equal(url.searchParams.get('code'), 'hotlink');
  assert.equal(decodeURIComponent(url.searchParams.get('forumurl')!), 'https://example.test/inventory/');
});

test('accepts encoded and unencoded official BBCode without inserting markup', () => {
  assert.equal(postimagesMessageImage(event(encodeURIComponent(bbcode)), session), image);
  assert.equal(postimagesMessageImage(event(bbcode), session), image);
  assert.equal(postimagesMessageImage(event(image), session), image);
  const escaped = 'https://i.postimg.cc/AbCd1234/Mein%20Bild%2B1.png';
  assert.equal(postimagesMessageImage(event(`[img]${escaped}[/img]`), session), escaped);
});

test('ignores forged origins, other windows, expired sessions, and unrelated messages', () => {
  for (const changes of [
    { origin: 'https://postimages.org.attacker.test' }, { origin: 'http://postimages.org' },
    { source: {} as Window }, { source: null }, { data: { id: 'old_session', message: bbcode } },
    { data: null }, { data: 'unrelated' }, { data: {} },
  ]) assert.equal(postimagesMessageImage(event(bbcode, changes), session), null);
});

test('refuses scripts, other hosts, credentials, malformed data, and multiple images', () => {
  for (const payload of [
    'javascript:alert(1)', 'data:image/png;base64,abc', 'http://i.postimg.cc/Test/bild.png',
    'https://i.postimg.cc.attacker.test/bild.png', 'https://i.postimg.cc@attacker.test/bild.png',
    'https://user:pass@i.postimg.cc/Test/bild.png', 'https://i.postimg.cc:8443/Test/bild.png',
    'https://postimg.cc/gallery/Test', '<img src=x onerror=alert(1)>', `${bbcode}\n${bbcode}`,
    '%zz', 123, null, {}, 'x'.repeat(16385),
  ]) assert.throws(() => postimagesMessageImage(event(payload), session));
});

test('legacy redirect remains bound to the exact popup, app origin, and random session', () => {
  const id = 'inventory_image_176a86ee-4234-4068-bf6b-68738a4d4ade';
  const hash = '#' + new URLSearchParams({ postimage_id: id, postimage_text: bbcode });
  const data = postimagesRedirectData(hash)!;
  assert.deepEqual(data, { id, message: bbcode });
  const redirected = { id, popup, returnOrigin: 'https://inventory.test' };
  assert.equal(postimagesMessageImage({ origin: redirected.returnOrigin, source: popup, data }, redirected), image);
  assert.equal(postimagesMessageImage({ origin: 'https://another.test', source: popup, data }, redirected), null);
  assert.equal(postimagesMessageImage({ origin: redirected.returnOrigin, source: {} as Window, data }, redirected), null);
  for (const hash of ['', '#campaign=private', '#postimage_id=wrong&postimage_text=x', '#postimage_id=' + id]) {
    assert.equal(postimagesRedirectData(hash), null);
  }
});
