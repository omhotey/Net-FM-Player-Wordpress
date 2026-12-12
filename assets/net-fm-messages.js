(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else api.start(root);
}(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  var CACHE = 'net-fm-radio-messages-v1', READ = 'net-fm-radio-read-v1', MARKER = 'net-fm-radio-cache-marker-v1';
  function active(message, station, now) {
    var start = Date.parse(message.starts_at), end = message.ends_at === null ? Infinity : Date.parse(message.ends_at);
    return Number.isFinite(start) && (end === Infinity || Number.isFinite(end)) && start <= now && now < end &&
      (message.stations.length === 0 || (station && message.stations.indexOf(station) !== -1));
  }
  function parseFeed(feed) {
    if (!feed || feed.schema_version !== 1 || !Array.isArray(feed.messages) || feed.messages.length > 50) return null;
    var messages = feed.messages.filter(function (m) {
      return m && typeof m.id === 'string' && /^\d+$/.test(m.id) && Number.isSafeInteger(m.version) && m.version > 0 &&
        typeof m.title === 'string' && !!m.title.trim() && m.title.length <= 320 && typeof m.summary === 'string' && m.summary.length <= 600 &&
        typeof m.body === 'string' && m.body.length <= 10000 && typeof m.link_url === 'string' && typeof m.link_label === 'string' &&
        typeof m.pinned === 'boolean' && typeof m.starts_at === 'string' && Number.isFinite(Date.parse(m.starts_at)) &&
        (m.ends_at === null || (typeof m.ends_at === 'string' && Number.isFinite(Date.parse(m.ends_at)))) &&
        Array.isArray(m.stations) && m.stations.length <= 50 && m.stations.every(function (id) { return typeof id === 'string' && /^[a-z0-9_-]+$/.test(id); });
    });
    return feed.messages.length && !messages.length ? null : { schema_version: 1, messages: messages };
  }
  function validFeed(feed) { return parseFeed(feed) !== null; }
  function safeLink(url) {
    try { var parsed = new URL(url); return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.href : ''; }
    catch (_) { return ''; }
  }
  function start(win) {
    var doc = win.document, players = [], feed = { schema_version: 1, messages: [] }, read = {}, url = '', fetching = false;
    function load(key, fallback) { try { return JSON.parse(win.localStorage.getItem(key)) || fallback; } catch (_) { return fallback; } }
    function save(key, value) { try { win.localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* Private browsing still works for this page. */ } }
    var stored = parseFeed(load(CACHE, null)); if (stored) feed = stored;
    var savedRead = load(READ, {}); if (savedRead && typeof savedRead === 'object' && !Array.isArray(savedRead)) read = savedRead;
    // A changed private cache marker means the browser fetched the marker anew.
    // Missing storage or marker leaves existing read state untouched.
    if (typeof win.netFmCacheMarker === 'string' && /^[a-f0-9]{32}$/.test(win.netFmCacheMarker)) {
      try {
        var oldMarker = win.localStorage.getItem(MARKER);
        if (oldMarker && oldMarker !== win.netFmCacheMarker) { read = {}; save(READ, read); }
        win.localStorage.setItem(MARKER, win.netFmCacheMarker);
      } catch (_) { /* Storage is optional; do not alter another browser's state. */ }
    }
    function key(m) { return m.id + ':' + m.version; }
    function safeImage(url) {
      if (typeof url !== 'string' || !url.trim()) return '';
      try { var u = new URL(url, win.location.href); var local = ['localhost', '127.0.0.1']; return !u.username && !u.password && (u.protocol === 'https:' || (u.protocol === 'http:' && local.indexOf(u.hostname) !== -1 && local.indexOf(win.location.hostname) !== -1)) ? u.href : ''; } catch (_) { return ''; }
    }
    function richBody(container, html) {
      if (!win.DOMParser || typeof html !== 'string' || html.length > 20000) return false;
      var source = new win.DOMParser().parseFromString(html, 'text/html');
      function copy(node, dest) {
        if (node.nodeType === 3) { dest.appendChild(doc.createTextNode(node.nodeValue)); return; }
        if (node.nodeType !== 1) return;
        var tag = node.tagName.toLowerCase();
        if (['p','br','strong','b','em','i','ul','ol','li','a','img'].indexOf(tag) === -1) return;
        var el = doc.createElement(tag);
        if (tag === 'a') { var href = safeLink(node.getAttribute('href') || ''); if (!href) { Array.from(node.childNodes).forEach(function (c) { copy(c, dest); }); return; } el.href = href; el.target = '_blank'; el.rel = 'noopener noreferrer'; }
        if (tag === 'img') { var src = safeImage(node.getAttribute('src') || ''); if (!src) return; el.src = src; el.alt = (node.getAttribute('alt') || '').slice(0, 300); el.loading = 'lazy'; }
        Array.from(node.childNodes).forEach(function (c) { copy(c, el); }); dest.appendChild(el);
      }
      Array.from(source.body.childNodes).forEach(function (node) { copy(node, container); }); return true;
    }
    function updateUnread(p) {
      var unread = feed.messages.some(function (m) { return active(m, p.station, Date.now()) && !read[key(m)]; });
      if (p.menuMessages) { p.menuMessages.classList.toggle('has-unread', unread); p.menuMessages.setAttribute('aria-label', unread ? 'Новости, есть непрочитанные' : 'Новости'); }
      if (p.menuToggle) { p.menuToggle.classList.toggle('has-unread', unread); p.menuToggle.setAttribute('aria-label', unread ? 'Меню, есть новые сообщения' : 'Меню'); }
    }
    function visible(p) {
      var items = feed.messages.filter(function (m) { return active(m, p.station, Date.now()) && (p.view === 'read' ? !m.pinned && !!read[key(m)] : (m.pinned || !read[key(m)] || p.opened[key(m)])); });
      return items.filter(function (m) { return m.pinned; }).concat(items.filter(function (m) { return !m.pinned; }));
    }
    function render(p) {
      var items = visible(p);
      updateUnread(p);
      p.newTab.setAttribute('aria-pressed', String(p.view === 'new')); p.readTab.setAttribute('aria-pressed', String(p.view === 'read'));
      if (p.menuMessages) p.menuMessages.hidden = false;
      var scrollTop = p.list.scrollTop;
      p.list.replaceChildren();
      if (!items.length) { var empty = doc.createElement('p'); empty.className = 'nfp__messages-empty'; empty.textContent = p.view === 'read' ? 'Пока нет прочитанных сообщений' : 'Новых сообщений нет'; p.list.appendChild(empty); }
      items.forEach(function (m) {
        var card = doc.createElement('details'), summary = doc.createElement('summary'); card.className = 'nfp__message-card'; card.open = !!p.expanded[key(m)];
        var title = doc.createElement('strong'); title.textContent = m.title; summary.appendChild(title);
        if (m.pinned) { var pin = doc.createElement('span'); pin.className = 'nfp__message-pin'; pin.setAttribute('aria-label', 'Закреплено'); pin.setAttribute('title', 'Закреплено'); summary.appendChild(pin); }
        if (m.summary.trim()) { var preview = doc.createElement('span'); preview.className = 'nfp__message-summary'; preview.textContent = m.summary; summary.appendChild(preview); } card.appendChild(summary);
        var status = doc.createElement('span'); status.className = 'nfp__sr-only'; summary.appendChild(status);
        var body = doc.createElement('div'); body.className = 'nfp__message-body'; if (!richBody(body, m.body_html) || !body.childNodes.length) body.textContent = m.body; card.appendChild(body);
        if (typeof m.image_url === 'string' && m.image_url.length <= 2048) {
          var imgUrl = safeImage(m.image_url); if (imgUrl) { var image = doc.createElement('img'); image.className = 'nfp__message-image'; image.src = imgUrl; image.alt = ''; image.loading = 'lazy'; card.appendChild(image); }
        }
        var href = safeLink(m.link_url); if (href && m.link_label) { var link = doc.createElement('a'); link.href = href; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = m.link_label; card.appendChild(link); }
        function updateStatus() { var wasRead = !!read[key(m)]; card.setAttribute('data-unread', wasRead ? 'false' : 'true'); status.textContent = wasRead ? ' Прочитано' : ' Непрочитанное'; }
        updateStatus();
        card.addEventListener('toggle', function () {
          if (!card.open) { delete p.expanded[key(m)]; return; }
          p.expanded[key(m)] = true;
          if (!read[key(m)]) { read[key(m)] = true; p.opened[key(m)] = true; var keys = Object.keys(read); if (keys.length > 500) keys.slice(0, keys.length - 500).forEach(function (k) { delete read[k]; }); save(READ, read); updateStatus(); players.forEach(updateUnread); }
        });
        p.list.appendChild(card);
      });
      p.list.scrollTop = scrollTop;
    }
    function redraw() { players = players.filter(function (p) { return p.root.isConnected; }); players.forEach(render); }
    function init(player) {
      if (!player || player.hasAttribute('data-nfp-messages-ready')) return;
      var box = player.querySelector('[data-nfp-messages]'); if (!box) return;
      var p = { root: player, station: player.getAttribute('data-nfp-station-id') || '', panel: box.querySelector('[data-nfp-messages-panel]'), list: box.querySelector('[data-nfp-messages-list]'), newTab: box.querySelector('[data-nfp-messages-new]'), readTab: box.querySelector('[data-nfp-messages-read]'), view: 'new', opened: {}, expanded: {} };
      p.menuToggle = player.querySelector('[data-nfp-menu-toggle]'); p.menuMessages = player.querySelector('[data-nfp-menu-messages]');
      player.setAttribute('data-nfp-messages-ready', '1'); players.push(p); if (!url) url = player.getAttribute('data-nfp-messages-url') || '';
      function selectView(view) { p.view = view; p.opened = {}; p.expanded = {}; p.list.scrollTop = 0; render(p); }
      p.newTab.addEventListener('click', function () { selectView('new'); });
      p.readTab.addEventListener('click', function () { selectView('read'); });
      if (p.menuMessages) p.menuMessages.addEventListener('click', function () {
        var menu = player.querySelector('[data-nfp-station-list]'); if (menu) menu.hidden = true;
        if (p.menuToggle) p.menuToggle.setAttribute('aria-expanded', 'false');
        player.classList.remove('is-station-menu-open');
        if (p.panel.hidden) { p.panel.hidden = false; player.classList.add('is-messages-open'); selectView('new'); box.querySelector('[data-nfp-messages-close]').focus(); refresh(); }
      });
      var about = player.querySelector('[data-nfp-menu-about]');
      if (about) about.addEventListener('click', function () {
        var menu = player.querySelector('[data-nfp-station-list]'); if (menu) menu.hidden = true;
        if (p.menuToggle) p.menuToggle.setAttribute('aria-expanded', 'false');
        player.classList.remove('is-station-menu-open');
        var dialog = doc.createElement('dialog'); dialog.className = 'nfp__about-dialog'; dialog.setAttribute('aria-label', 'О приложении');
        var heading = doc.createElement('div'); heading.className = 'nfp__about-heading';
        var title = doc.createElement('h2'); title.textContent = 'NET-FM RADIO';
        var close = doc.createElement('button'); close.type = 'button'; close.className = 'nfp__about-close'; close.setAttribute('aria-label', 'Закрыть'); close.textContent = '×';
        heading.appendChild(title); heading.appendChild(close);
        var version = doc.createElement('p'); version.className = 'nfp__about-version'; version.textContent = 'Версия: ' + (player.getAttribute('data-nfp-version') || '');
        var website = doc.createElement('p'); website.className = 'nfp__about-website'; var siteLink = doc.createElement('a'); siteLink.href = 'https://net-fm.ru'; siteLink.textContent = 'https://net-fm.ru'; website.appendChild(siteLink);
        var copy = doc.createElement('p'); copy.className = 'nfp__about-copy'; copy.textContent = 'Интернет-радио NET-FM — это несколько станций, собранных для вашего наслаждения качественной музыкой. Мы отбираем лучшие треки и создаём уникальный вайб в эфире.';
        var thanks = doc.createElement('p'); thanks.className = 'nfp__about-copy'; thanks.textContent = 'Радио существует благодаря нашему личному вкладу и вашему участию. Благодарим всех, кто поддерживает нас донатами!';
        var actions = doc.createElement('div'); actions.className = 'nfp__about-actions'; var donate = doc.createElement('a'); donate.className = 'nfp__about-donate'; donate.href = 'https://donate.stream/radiodonate'; donate.target = '_blank'; donate.rel = 'noopener noreferrer'; var heart = doc.createElement('span'); heart.className = 'nfp__about-heart'; heart.setAttribute('aria-hidden', 'true'); heart.textContent = '♥'; var donateLabel = doc.createElement('span'); donateLabel.textContent = 'Отправить донат'; donate.appendChild(heart); donate.appendChild(donateLabel); actions.appendChild(donate);
        dialog.appendChild(heading); dialog.appendChild(version); dialog.appendChild(website); dialog.appendChild(copy); dialog.appendChild(thanks); dialog.appendChild(actions); player.appendChild(dialog);
        close.addEventListener('click', function () { dialog.close(); });
        function positionDialog() {
          var rect = player.getBoundingClientRect();
          var left = Math.max(0, rect.left), right = Math.min(win.innerWidth, rect.right);
          var top = Math.max(0, rect.top), bottom = Math.min(win.innerHeight, rect.bottom);
          dialog.style.setProperty('--nfp-about-x', ((left + right) / 2) + 'px');
          dialog.style.setProperty('--nfp-about-y', ((top + bottom) / 2) + 'px');
          dialog.style.setProperty('--nfp-about-width', Math.max(0, right - left - 24) + 'px');
          dialog.style.setProperty('--nfp-about-height', Math.max(0, bottom - top - 24) + 'px');
        }
        dialog.addEventListener('close', function () { win.removeEventListener('resize', positionDialog); win.removeEventListener('scroll', positionDialog, true); dialog.remove(); if (p.menuToggle) p.menuToggle.focus(); });
        positionDialog(); win.addEventListener('resize', positionDialog); win.addEventListener('scroll', positionDialog, true);
        dialog.showModal(); close.focus();
      });
      var stationList = player.querySelector('[data-nfp-station-list]');
      if (stationList) { var menuScrollTimer; stationList.addEventListener('scroll', function () { stationList.classList.add('is-scrolling'); win.clearTimeout(menuScrollTimer); menuScrollTimer = win.setTimeout(function () { stationList.classList.remove('is-scrolling'); }, 900); }, { passive: true }); }
      var singleMenu = player.querySelector('[data-nfp-message-only-menu]');
      if (singleMenu && p.menuToggle) p.menuToggle.addEventListener('click', function () {
        var menu = player.querySelector('[data-nfp-station-list]'); if (!menu) return;
        menu.hidden = !menu.hidden; p.menuToggle.setAttribute('aria-expanded', String(!menu.hidden)); player.classList.toggle('is-station-menu-open', !menu.hidden);
      });
      if (singleMenu && p.menuToggle) singleMenu.addEventListener('keydown', function (e) {
        var menu = player.querySelector('[data-nfp-station-list]');
        if (e.key === 'Escape' && menu && !menu.hidden) { e.preventDefault(); menu.hidden = true; p.menuToggle.setAttribute('aria-expanded', 'false'); player.classList.remove('is-station-menu-open'); p.menuToggle.focus(); }
      });
      var scrollTimer;
      p.list.addEventListener('scroll', function () {
        p.list.classList.add('is-scrolling');
        win.clearTimeout(scrollTimer);
        scrollTimer = win.setTimeout(function () { p.list.classList.remove('is-scrolling'); }, 900);
      }, { passive: true });
      box.querySelector('[data-nfp-messages-close]').addEventListener('click', function () { p.panel.hidden = true; player.classList.remove('is-messages-open'); p.opened = {}; p.expanded = {}; render(p); var next = p.menuToggle || player.querySelector('[data-nfp-toggle]'); if (next) next.focus(); });
      box.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !p.panel.hidden) { e.preventDefault(); box.querySelector('[data-nfp-messages-close]').click(); } });
      render(p);
    }
    function discover(scope) { if (scope.matches && scope.matches('[data-nfp]')) init(scope); if (scope.querySelectorAll) scope.querySelectorAll('[data-nfp]').forEach(init); }
    function refresh() {
      if (!url || fetching) return; fetching = true;
      var controller = typeof AbortController === 'function' ? new AbortController() : null;
      var timeout = controller ? win.setTimeout(function () { controller.abort(); }, 8000) : null;
      fetch(url, { credentials: 'omit', cache: 'no-store', signal: controller ? controller.signal : undefined })
        .then(function (response) { if (!response.ok) throw new Error('feed unavailable'); return response.json(); })
        .then(function (data) { var parsed = parseFeed(data); if (!parsed) return; var changed = JSON.stringify(feed.messages) !== JSON.stringify(parsed.messages); feed = parsed; save(CACHE, feed); if (changed) redraw(); })
        .catch(function () { redraw(); }).finally(function () { if (timeout) win.clearTimeout(timeout); fetching = false; });
    }
    function boot() {
      discover(doc); refresh();
      if (typeof MutationObserver === 'function') new MutationObserver(function (mutations) {
        mutations.forEach(function (m) { m.addedNodes.forEach(function (node) { if (node.nodeType === 1) discover(node); }); });
        players = players.filter(function (p) { return p.root.isConnected; });
      }).observe(doc.documentElement, { childList: true, subtree: true });
      win.setInterval(function () { redraw(); if (!doc.hidden) refresh(); }, 300000);
      doc.addEventListener('visibilitychange', function () { if (!doc.hidden) { redraw(); refresh(); } });
    }
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot, { once: true }); else boot();
  }
  return { active: active, validFeed: validFeed, parseFeed: parseFeed, safeLink: safeLink, start: start };
}));
