const assert = require('node:assert/strict');
const { start } = require('../assets/net-fm-messages.js');

class Element {
  constructor(tag = 'div') { this.tag = tag; this.children = []; this.events = {}; this.hidden = false; this.attributes = {}; this.isConnected = true; this.nodeType = 1; const classes = new Set(); this.classList = { toggle(k, on) { if (on) classes.add(k); else classes.delete(k); }, add(k) { classes.add(k); }, remove(k) { classes.delete(k); }, contains(k) { return classes.has(k); } }; }
  appendChild(child) { this.children.push(child); return child; }
  replaceChildren(...children) { this.children = children; this.scrollTop = 0; }
  setAttribute(key, value) { this.attributes[key] = value; }
  getAttribute(key) { return this.attributes[key] || ''; }
  hasAttribute(key) { return Object.hasOwn(this.attributes, key); }
  addEventListener(type, cb) { this.events[type] = cb; }
  emit(type, e = {}) { if (this.events[type]) this.events[type](e); }
  click() { this.emit('click'); }
  focus() { this.focused = true; }
}
function makeWindow(storage) {
  const player = new Element(), box = new Element(), toggle = new Element('button'), panel = new Element('section'), list = new Element(), close = new Element('button'), play = new Element('button'), newTab = new Element('button'), readTab = new Element('button');
  const menuToggle = new Element('button'), menuMessages = new Element('button'), menuList = new Element(), singleMenu = new Element(); menuList.hidden = true;
  panel.hidden = true; toggle.hidden = true;
  box.querySelector = s => ({'[data-nfp-messages-toggle]':toggle, '[data-nfp-messages-panel]':panel, '[data-nfp-messages-list]':list, '[data-nfp-messages-close]':close, '[data-nfp-messages-new]':newTab, '[data-nfp-messages-read]':readTab})[s];
  player.querySelector = s => ({'[data-nfp-messages]':box, '[data-nfp-toggle]':play, '[data-nfp-menu-toggle]':menuToggle, '[data-nfp-menu-messages]':menuMessages, '[data-nfp-station-list]':menuList, '[data-nfp-message-only-menu]':singleMenu})[s];
  player.attributes['data-nfp-messages-url'] = 'https://example.test/messages'; player.attributes['data-nfp-station-id'] = 'upwave';
  const document = { readyState:'complete', hidden:false, documentElement:{}, querySelectorAll: () => [player], createElement: tag => new Element(tag), addEventListener() {} };
  return { document, localStorage:storage, setInterval(fn) { this.interval = fn; }, setTimeout, clearTimeout, player, toggle, panel, list, close, play, newTab, readTab, menuToggle, menuMessages, menuList };
}
const saved = new Map(), storage = {getItem:k => saved.get(k) || null, setItem:(k,v) => saved.set(k,v)};
const base = {version:1, summary:'Кратко', body:'Текст', starts_at:'2026-01-01T00:00:00Z', ends_at:null, stations:[], link_url:'', link_label:''};
const feed = {schema_version:1, messages:[{...base,id:'2',title:'Новая',pinned:false},{...base,id:'1',title:'Закреплённая',pinned:true}]};
const originalFetch = global.fetch; global.fetch = async () => ({ok:true, json:async () => feed});
(async () => {
  try {
    const w = makeWindow(storage); start(w); await new Promise(resolve => setImmediate(resolve));
    assert.equal(w.toggle.hidden, false); assert.equal(w.panel.hidden, true, 'New messages must not open the panel');
    assert.equal(w.toggle.classList.contains('has-unread'), true, 'Unread messages animate the icon');
    assert.equal(w.menuToggle.classList.contains('has-unread'), true, 'Unread messages mark the menu');
    assert.equal(w.menuMessages.classList.contains('has-unread'), true, 'Unread messages mark the news item');
    w.menuToggle.click(); assert.equal(w.menuList.hidden, false, 'Single-station menu opens');
    w.menuMessages.click(); assert.equal(w.menuList.hidden, true, 'Opening messages closes the menu'); assert.equal(w.panel.hidden, false);
    w.list.scrollTop = 75; w.interval();
    assert.equal(w.list.scrollTop, 75, 'Refreshing messages preserves the scroll position');
    assert.equal(w.list.children[0].children[0].children[0].textContent, 'Закреплённая');
    const card = w.list.children[1]; card.open = true; card.emit('toggle');
    assert.equal(JSON.parse(saved.get('net-fm-radio-read-v1'))['2:1'], true, 'Opening marks message read');
    assert.equal(w.list.children.length, 2, 'Read message remains in opened panel');
    w.readTab.click(); assert.equal(w.list.children[0].children[0].children[0].textContent, 'Новая', 'Read tab includes opened message');
    w.newTab.click(); assert.equal(w.list.children.length, 1, 'Read message leaves new tab');
    w.close.click(); assert.equal(w.panel.hidden, true); assert.equal(w.list.children.length, 1, 'Pinned unread message remains new');
    assert.equal(w.list.children[0].children[0].children[0].textContent, 'Закреплённая');
    const reloaded = makeWindow(storage); start(reloaded); await new Promise(resolve => setImmediate(resolve));
    assert.equal(reloaded.list.children.length, 1, 'Read state persists across page instances');
    global.fetch = async () => { throw new Error('offline'); };
    const offline = makeWindow(storage); start(offline); await new Promise(resolve => setImmediate(resolve));
    assert.equal(offline.toggle.hidden, false, 'A cached pinned message stays available offline');
    assert.equal(offline.list.children.length, 1, 'Offline view preserves unread state');
    assert.equal(offline.toggle.classList.contains('has-unread'), true, 'Unread pinned messages animate');
    offline.list.children[0].open = true; offline.list.children[0].emit('toggle');
    assert.equal(offline.toggle.classList.contains('has-unread'), false, 'A read pinned message does not animate');
    assert.equal(offline.menuToggle.classList.contains('has-unread'), false, 'A read pinned message does not mark the menu');
    assert.equal(offline.menuMessages.classList.contains('has-unread'), false, 'A read pinned message does not mark the news item');
    offline.readTab.click(); assert.equal(offline.list.children.length, 1, 'Read tab excludes pinned messages');
    offline.newTab.click(); assert.equal(offline.list.children.length, 1, 'Read pinned message remains in new tab');
    assert.equal(offline.list.children[0].children[0].children[0].textContent, 'Закреплённая');
    const cached = JSON.parse(saved.get('net-fm-radio-messages-v1'));
    cached.messages[1].ends_at = '2026-01-02T00:00:00Z';
    saved.set('net-fm-radio-messages-v1', JSON.stringify(cached));
    const expired = makeWindow(storage); start(expired); await new Promise(resolve => setImmediate(resolve));
    assert.equal(expired.toggle.hidden, false, 'Read messages remain accessible even without unread or pinned messages');
    expired.readTab.click(); assert.equal(expired.list.children.length, 1, 'Expired pinned message is absent from read tab');
    const markerData = new Map(), markerStorage = {getItem:k => markerData.get(k) || null, setItem:(k,v) => markerData.set(k,v)};
    global.fetch = async () => ({ok:true, json:async () => feed});
    const first = makeWindow(markerStorage); first.netFmCacheMarker = 'a'.repeat(32); start(first); await new Promise(resolve => setImmediate(resolve));
    first.list.children[1].open = true; first.list.children[1].emit('toggle');
    const normal = makeWindow(markerStorage); normal.netFmCacheMarker = 'a'.repeat(32); start(normal); await new Promise(resolve => setImmediate(resolve));
    assert.equal(normal.list.children.length, 1, 'Same cache marker preserves read state');
    const missing = makeWindow(markerStorage); start(missing); await new Promise(resolve => setImmediate(resolve));
    assert.equal(missing.list.children.length, 1, 'Unavailable cache marker preserves read state');
    const hard = makeWindow(markerStorage); hard.netFmCacheMarker = 'b'.repeat(32); start(hard); await new Promise(resolve => setImmediate(resolve));
    assert.equal(hard.list.children.length, 2, 'Changed cache marker resets read state');
    assert.deepEqual(JSON.parse(markerData.get('net-fm-radio-read-v1')), {}, 'Reset is stored only in this browser');
    assert.equal(JSON.parse(saved.get('net-fm-radio-read-v1'))['2:1'], true, 'Reset does not affect a separate browser storage');
    console.log('Message badge, ordering, read state and pinned persistence passed');
  } finally { global.fetch = originalFetch; }
})().catch(error => { console.error(error); process.exitCode = 1; });
