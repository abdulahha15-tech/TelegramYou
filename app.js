/* ===== Telegram You — клиентская логика (онлайн-режим) ===== */
(function () {
  'use strict';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var STORAGE_KEY = 'telegramyou.state.v1';
  var APP_VERSION = '2.15';
  var APP_UPDATE_URL = 'https://abdulahha15-tech.github.io/TelegramYou/version.json';
  /* Галочка и знак разработчика — только у @bluedibless. */
  var OWNER_USERNAMES = ['bluedibless'];

  /* ---------- Утилиты ---------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtTime(ts) { var d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function dayKey(ts) { var d = new Date(ts); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }
  function fmtDay(ts) {
    var d = new Date(ts), now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var that = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    var diff = Math.round((today - that) / 86400000);
    if (diff === 0) return 'Сегодня';
    if (diff === 1) return 'Вчера';
    if (diff > 1 && diff < 7) return ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'][d.getDay()];
    var months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
    return d.getDate() + ' ' + months[d.getMonth()] + (d.getFullYear() !== now.getFullYear() ? ' ' + d.getFullYear() : '');
  }
  function fmtListTime(ts) {
    var d = new Date(ts), now = new Date();
    if (dayKey(ts) === dayKey(now.getTime())) return fmtTime(ts);
    var y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();
    if (dayKey(ts) === dayKey(y)) return 'вчера';
    return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + String(d.getFullYear()).slice(2);
  }
  function fmtSize(n) {
    if (n < 1024) return n + ' Б';
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' КБ';
    return (n / 1024 / 1024).toFixed(1) + ' МБ';
  }
  function fmtDur(sec) { var s = Math.max(0, Math.round(sec)); return Math.floor(s / 60) + ':' + pad(s % 60); }
  function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }
  function plural(n, a, b, c) { var m = n % 10, h = n % 100; return n + ' ' + (h > 10 && h < 20 ? c : m === 1 ? a : m > 1 && m < 5 ? b : c); }
  function rand(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  /* ---------- Версия и обновления ---------- */
  function isAndroidApp() { return /Android/i.test((typeof navigator !== 'undefined' && navigator.userAgent) || ''); }
  function isIOS() { var ua = (typeof navigator !== 'undefined' && navigator.userAgent) || ''; return /iP(hone|ad|od)/.test(ua) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
  /* Мост «страница → Android-приложение»: фоновая служба уведомлений о звонках/сообщениях. */
  function androidBridge() {
    try { return (isAndroidApp() && typeof window !== 'undefined' && window.TYAndroid) ? window.TYAndroid : null; } catch (e) { return null; }
  }
  function syncAndroidBg() {
    var b = androidBridge(); if (!b) return;
    try {
      if (state.profile && state.profile.loggedIn && myDigits()) b.setAccount(myDigits(), state.profile.name || '');
      else b.setAccount('', '');
    } catch (e) {}
  }
  function versionNewer(a, b) {
    var pa = String(a || '').replace(/^v/i, '').split('.').map(function (x) { return parseInt(x, 10) || 0; });
    var pb = String(b || '').replace(/^v/i, '').split('.').map(function (x) { return parseInt(x, 10) || 0; });
    for (var i = 0; i < Math.max(pa.length, pb.length, 3); i++) { var x = pa[i] || 0, y = pb[i] || 0; if (x > y) return true; if (x < y) return false; }
    return false;
  }
  var appUpdate = { latest: '', apk: '', page: '', checked: false };
  function updateDownloadUrl() {
    if (isAndroidApp() && appUpdate.apk) return appUpdate.apk;
    return appUpdate.page || 'https://github.com/abdulahha15-tech/TelegramYou/releases/latest';
  }
  function updateAvailable() { return !!(appUpdate.latest && versionNewer(appUpdate.latest, APP_VERSION)); }
  function renderUpdateBanner() {
    var b = $('#updateBanner'); if (!b) return;
    if (!updateAvailable() || (WIN && WIN.bridge)) { b.hidden = true; return; }
    var t = $('#updateBannerText');
    if (t) t.textContent = 'Доступна версия ' + appUpdate.latest + ' — у вас ' + APP_VERSION;
    var btn = $('#updateBannerBtn');
    if (btn) btn.textContent = isAndroidApp() ? 'Скачать APK' : 'Обновить';
    b.hidden = false;
  }
  function openAppUpdate() {
    if (isAndroidApp()) {
      var u = updateDownloadUrl();
      toast('Скачайте APK и установите его поверх старой версии — данные и аккаунт сохранятся');
      try { window.location.href = u; } catch (e) {}
      return;
    }
    /* Браузер/PWA (в т.ч. iPhone): перезагружаем страницу — service worker подтянет свежие файлы. */
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
        navigator.serviceWorker.getRegistrations().then(function (rs) { rs.forEach(function (r) { try { r.update(); } catch (e) {} }); location.reload(); }).catch(function () { location.reload(); });
        return;
      }
    } catch (e) {}
    try { location.reload(); } catch (e) {}
  }
  function checkAppUpdate(showResult) {
    if (typeof fetch === 'undefined') { if (showResult) toast('Проверка обновлений недоступна'); return; }
    fetch(APP_UPDATE_URL + '?ts=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.version) { if (showResult) toast('Не удалось проверить обновления'); return; }
      appUpdate.latest = String(j.version || '').replace(/^v/i, '');
      appUpdate.apk = j.apk || '';
      appUpdate.page = j.page || '';
      appUpdate.checked = true;
      renderUpdateBanner();
      var note = $('#aboutUpdateNote');
      if (note) note.textContent = updateAvailable() ? ('Доступна новая версия ' + appUpdate.latest) : ('Установлена последняя версия ' + APP_VERSION);
      if (showResult) toast(updateAvailable() ? ('Доступна версия ' + appUpdate.latest + ' — нажмите «' + (isAndroidApp() ? 'Скачать APK' : 'Обновить') + '»') : ('У вас последняя версия ' + APP_VERSION));
    }).catch(function () { if (showResult) toast('Нет связи с сервером обновлений'); });
  }


  /* ---------- Хранилище ---------- */
  var store = null;
  try { store = window.localStorage; } catch (e) { store = null; }

  function save() {
    if (!store) return;
    try {
      var copy = JSON.parse(JSON.stringify(state));
      copy.previews = {};
      copy.playing = null;
      copy.session = Object.assign({}, state.session);
      store.setItem(STORAGE_KEY, JSON.stringify(copy));
    } catch (e) { /* хранилище недоступно или переполнено — работаем в памяти */ }
  }

  /* ---------- Глобальное хранилище: контакты и блокировки (общие для всех аккаунтов на этом ПК) ---------- */
  var GLOBAL_KEY = 'telegramyou.global.v1';
  var GLOBAL = { contacts: [], blocked: [] };
  (function loadGlobal() {
    try {
      if (!store) return;
      var raw = store.getItem(GLOBAL_KEY);
      if (!raw) return;
      var g = JSON.parse(raw);
      if (g && Array.isArray(g.contacts)) GLOBAL.contacts = g.contacts.filter(function (x) { return x && x.digits; });
      if (g && Array.isArray(g.blocked)) GLOBAL.blocked = g.blocked.filter(function (x) { return x && x.digits; });
      // Бейджей у контактов по умолчанию нет: их получит только @bluedibless, когда появится в сети и придёт его запись с verified/dev.
      GLOBAL.contacts.forEach(function (c) { c.verified = false; c.dev = false; });
    } catch (e) {}
  })();
  function saveGlobal() { try { if (store) store.setItem(GLOBAL_KEY, JSON.stringify(GLOBAL)); } catch (e) {} }

  /* ---------- Несколько аккаунтов на одном устройстве ---------- */
  var ACCOUNTS_KEY = 'telegramyou.accounts.v1';
  var addAccReturnKey = ''; // аккаунт, к которому можно вернуться, отменив добавление нового
  function accLoad() {
    try { if (!store) return {}; var raw = store.getItem(ACCOUNTS_KEY); var o = raw ? JSON.parse(raw) : {}; return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; }
  }
  function accStore(o) { try { if (store) store.setItem(ACCOUNTS_KEY, JSON.stringify(o || {})); } catch (e) {} }
  function accKey() { return (state.profile && state.profile.loggedIn) ? normalizePhone(state.profile.phone) : ''; }
  function accSaveCurrent() {
    var k = accKey(); if (!k) return;
    var accs = accLoad();
    var copy = JSON.parse(JSON.stringify(state)); copy.previews = {}; copy.playing = null;
    accs[k] = { state: JSON.stringify(copy), global: JSON.stringify(GLOBAL), savedAt: Date.now() };
    accStore(accs);
  }
  function accFind(k) { if (!k) return null; var accs = accLoad(); return accs[k] || null; }
  function accList() {
    var accs = accLoad(); var cur = accKey(); var out = [];
    Object.keys(accs).forEach(function (k) {
      if (k === cur) return;
      try {
        var st = JSON.parse(accs[k].state);
        if (st && st.profile && st.profile.loggedIn) out.push({ key: k, name: st.profile.name || ('+' + k), username: st.profile.username || '', savedAt: accs[k].savedAt || 0 });
      } catch (e) {}
    });
    out.sort(function (a, b) { return (b.savedAt || 0) - (a.savedAt || 0); });
    return out;
  }
  function accApplySnapshot(snap) {
    var st = JSON.parse(snap.state);
    var gl = { contacts: [], blocked: [] };
    try { var g = JSON.parse(snap.global); if (g && typeof g === 'object') gl = g; } catch (e) {}
    if (!Array.isArray(gl.contacts)) gl.contacts = [];
    if (!Array.isArray(gl.blocked)) gl.blocked = [];
    state = st; GLOBAL = gl;
    state.previews = {}; state.playing = null;
    state.profile.loggedIn = true;
    state.profile.settings = Object.assign(defaultSettings(), state.profile.settings || {});
    saveGlobal(); save();
    applyProfile();
    renderList(true); renderHeader(); renderMessages();
    subscribeOwn();
    publishDir();
    bgReportState();
    try { LOCK.locked = false; var lk = document.getElementById('lockScreen'); if (lk) lk.hidden = true; } catch (e) {}
    var sel = (state.session.selectedId && getChat(state.session.selectedId)) ? state.session.selectedId : 'saved';
    selectChat(sel, { keepFocus: true });
  }
  /* Восстановление сохранённого аккаунта при входе по тому же номеру. */
  function accRestoreIfSaved(digits) {
    try {
      var snap = accFind(digits); if (!snap || !snap.state) return false;
      var st = JSON.parse(snap.state);
      if (!st || !st.profile || !st.profile.loggedIn) return false;
      var gl = { contacts: [], blocked: [] };
      try { var g = JSON.parse(snap.global); if (g && typeof g === 'object') gl = g; } catch (e) {}
      if (!Array.isArray(gl.contacts)) gl.contacts = [];
      if (!Array.isArray(gl.blocked)) gl.blocked = [];
      state = st; GLOBAL = gl; saveGlobal();
      return true;
    } catch (e) { return false; }
  }
  function switchAccount(key) {
    if (!key || key === accKey()) return;
    accSaveCurrent();
    var snap = accFind(key);
    if (!snap) { toast('Аккаунт не найден'); return; }
    closeCtxMenu();
    try { ui.infoOpen = false; $('#infoPanel').hidden = true; $('#appFrame').classList.remove('with-info'); } catch (e) {}
    try { stopVoice(); } catch (e) {}
    accApplySnapshot(snap);
    toast('Аккаунт переключён: ' + (state.profile.name || '') + (state.profile.username ? ' (@' + state.profile.username + ')' : ''));
  }
  function addAccount() {
    accSaveCurrent();
    addAccReturnKey = accKey();
    closeCtxMenu();
    try { ui.infoOpen = false; $('#infoPanel').hidden = true; $('#appFrame').classList.remove('with-info'); } catch (e) {}
    try { stopVoice(); } catch (e) {}
    state = seedState();
    state.previews = {}; state.playing = null;
    GLOBAL = { contacts: [], blocked: [] }; saveGlobal();
    save();
    applyProfile(); renderList(true); renderHeader(); renderMessages();
    subscribeOwn();
    bgReportState();
    showAuth('phone');
  }
  function removeAccount(key) {
    var accs = accLoad(); if (!accs[key]) return;
    delete accs[key]; accStore(accs);
    renderSettingsPage('main', 'left');
    toast('Аккаунт убран с устройства');
  }
  /* Отмена добавления аккаунта / быстрый возврат к сохранённому аккаунту с экрана входа. */
  function restoreSavedAccount(key) {
    var k = key || addAccReturnKey;
    var snap = k ? accFind(k) : null;
    if (!snap) { var lst = accList(); if (lst.length) snap = accFind(lst[0].key); }
    if (!snap) { authSetError('Сохранённый аккаунт не найден'); return; }
    addAccReturnKey = '';
    authState.error = '';
    var scr = $('#authScreen'); if (scr) scr.hidden = true;
    if ($('#smsPop')) $('#smsPop').hidden = true;
    accApplySnapshot(snap);
    toast('С возвращением, ' + (state.profile.name || '') + '!');
  }
  function contactFind(digits) { digits = normalizePhone(digits || ''); var f = null; GLOBAL.contacts.forEach(function (x) { if (x.digits === digits) f = x; }); return f; }
  function isContact(digits) { return !!contactFind(digits); }
  function isBlocked(digits) { digits = normalizePhone(digits || ''); return GLOBAL.blocked.some(function (x) { return x.digits === digits; }); }
  function addContact(rec) {
    if (!rec) return null;
    var d = normalizePhone(rec.digits || rec.phone || '');
    if (!d) return null;
    var nm = rec.name || ('+' + d);
    var ra = rec.avatar;
    var ava = (ra && (ra.base || ra.letter)) ? { letter: ra.letter || '', color: ra.color || 'berry', photo: '', base: !!ra.base } : makePeerAvatar(nm);
    var entry = { digits: d, phone: '+' + d, name: nm, username: sanitizeUsername(rec.username || ''), about: rec.about || '', verified: !!rec.verified && isOwnerUsername(rec.username || ''), dev: !!rec.dev && !!rec.verified && isOwnerUsername(rec.username || ''), avatar: ava, addedAt: Date.now() };
    var existing = contactFind(d);
    if (existing) { Object.assign(existing, entry); } else { GLOBAL.contacts.push(entry); }
    saveGlobal();
    return entry;
  }
  function removeContact(digits) { digits = normalizePhone(digits || ''); GLOBAL.contacts = GLOBAL.contacts.filter(function (x) { return x.digits !== digits; }); saveGlobal(); }
  function blockUser(digits, rec) {
    digits = normalizePhone(digits || '');
    if (!digits) return;
    if (!isBlocked(digits)) {
      var ce = contactFind(digits);
      GLOBAL.blocked.push({ digits: digits, name: (rec && rec.name) || (ce && ce.name) || ('+' + digits), at: Date.now() });
    }
    removeContact(digits);
    var chat = findOnlineChat(digits);
    if (chat) deleteChat(chat.id);
    saveGlobal();
  }
  function unblockUser(digits) { digits = normalizePhone(digits || ''); GLOBAL.blocked = GLOBAL.blocked.filter(function (x) { return x.digits !== digits; }); saveGlobal(); }
  function deleteChat(id) {
    var chat = getChat(id);
    if (!chat) return;
    /* Удалённый свой канал/группа убираются из публичного индекса @username. */
    if ((chat.type === 'channel' || chat.type === 'group') && chat.username) {
      var unDel = sanitizeUsername(chat.username);
      if (NET.ownChans && NET.ownChans[unDel]) { delete NET.ownChans[unDel]; clearRetained(NET_NS + 'ch/' + unDel); }
    }
    closeCtxMenu();
    ui.editingMsgId = null;
    ui.replyTo = null;
    delete state.chats[id];
    state.order = state.order.filter(function (x) { return x !== id; });
    delete state.previews[id];
    var wasActive = state.session.selectedId === id || state.session.selectedId === 'saved' && false;
    if (wasActive) {
      ui.infoOpen = false;
      renderInfo();
    }
    renderList();
    if (wasActive) selectChat('saved', { keepFocus: true });
    save();
  }


  /* ---------- Сид-данные ---------- */
  var NOW = Date.now();
  var MIN = 60000, HOUR = 3600000, DAY = 86400000;

  function av(letter, color, photo) {
    return { letter: letter, color: color, photo: photo || '' };
  }
  var GRADS = {
    sky: '#7B3FB8',
    sun: '#FF8FC4',
    leaf: '#5E2A93',
    berry: '#B99BFA',
    coral: '#FFB8D8',
    aqua: '#D2B5FD',
    grape: '#3B1351',
    ocean: '#A23B7B'
  };

  var PALETTE_MAP = {
    '#6C8FE6': '#7B3FB8', '#E5A040': '#FF8FC4', '#57B274': '#5E2A93', '#D977B2': '#B99BFA',
    '#F07F70': '#FFB8D8', '#3FAEAE': '#D2B5FD', '#8E72DC': '#3B1351', '#5B8FE0': '#A23B7B',
    '#4C8FE0': '#7B3FB8', '#EF7E6E': '#FFB8D8', '#E8A53C': '#FF8FC4', '#4CAE6B': '#5E2A93',
    '#D76AA8': '#B99BFA', '#2FA8A0': '#D2B5FD', '#7B62D8': '#3B1351', '#3A6FD0': '#A23B7B',
    '#B98CFA': '#B99BFA', '#FF8FC4': '#FF8FC4', '#FF7065': '#FF8FC4', '#5B2A92': '#5E2A93'
  };
  var PALETTE = ['#7B3FB8', '#5E2A93', '#A23B7B', '#3B1351', '#B99BFA', '#D2B5FD', '#FF8FC4', '#FFB8D8'];
  var LIGHT_AVATARS = { '#B99BFA': 1, '#D2B5FD': 1, '#FFB8D8': 1 };

  function flatColor(color) {
    if (!color) return GRADS.sky;
    if (GRADS[color]) return GRADS[color];
    var c = String(color);
    if (c.indexOf('gradient') !== -1) {
      var gm = c.match(/#[0-9a-fA-F]{6}/);
      c = gm ? gm[0] : '';
    }
    c = c.toUpperCase();
    if (PALETTE_MAP[c]) return PALETTE_MAP[c];
    if (PALETTE.indexOf(c) !== -1) return c;
    var h = 0; for (var i = 0; i < c.length; i++) h = (h * 31 + c.charCodeAt(i)) >>> 0;
    return PALETTE[h % 4];
  }
  var DARK_BLOB = { '#7B3FB8': '#B99BFA', '#5E2A93': '#B99BFA', '#3B1351': '#B99BFA', '#A23B7B': '#FFC7E2', '#FF8FC4': '#FFC7E2' };
  var LIGHT_BLOB = { '#B99BFA': '#3B1351', '#D2B5FD': '#3B1351', '#FFB8D8': '#A23B7B' };

  var BLOB_D = (function () {
    var pts = [], N = 72, R = 25.2, A = 1.5, K = 9;
    for (var i = 0; i < N; i++) {
      var t = (i / N) * Math.PI * 2 - Math.PI / 2;
      var r = R + A * Math.cos(K * t);
      pts.push((32 + r * Math.cos(t)).toFixed(2) + ' ' + (32 + r * Math.sin(t)).toFixed(2));
    }
    return 'M' + pts.join(' L') + ' Z';
  })();

  function badgeColors(color) {
    var c = flatColor(color);
    if (DARK_BLOB[c]) return { outer: DARK_BLOB[c], inner: c };
    return { outer: c, inner: LIGHT_BLOB[c] || '#3B1351' };
  }

  function badgeSvg(letter, color) {
    var bc = badgeColors(color);
    return '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">' +
      '<circle cx="32" cy="32" r="32" fill="' + bc.outer + '"/>' +
      '<path d="' + BLOB_D + '" fill="' + bc.inner + '"/>' +
      '<text x="32" y="31" text-anchor="middle" dominant-baseline="central" font-family="Product Sans, Onest, Segoe UI, Arial, sans-serif" font-size="30" font-weight="700" fill="#FFFFFF">' + esc(letter) + '</text>' +
      '</svg>';
  }

  function baseAvatarSvg(color) {
    var bc = badgeColors(color || 'berry');
    return '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">' +
      '<circle cx="32" cy="32" r="32" fill="' + bc.outer + '"/>' +
      '<path d="' + BLOB_D + '" fill="' + bc.inner + '"/>' +
      '<circle cx="32" cy="24.5" r="7.6" fill="#FFFFFF" fill-opacity="0.92"/>' +
      '<path d="M17.8 48.5c1.5-7.6 6.8-11.4 14.2-11.4s12.7 3.8 14.2 11.4z" fill="#FFFFFF" fill-opacity="0.92"/>' +
      '</svg>';
  }

  function defaultSettings() {
    return {
      profileVisible: 'all',
      lastSeen: 'all',
      writeMe: 'all',
      onlineStatus: true,
      readReceipts: true,
      twoFactor: false,
      passcode: false,
      autoLock: '5',
      autoDelete: 'off',
      mediaKeep: 'month',
      enterSend: true,
      interfaceLang: 'ru',
      visPhone: 'all',
      visUsername: 'all',
      visAvatar: 'all',
      visAbout: 'all',
      desktopNotify: true,
      quickReplies: ['Привет! 👋', 'Как дела?', 'Скоро буду', 'Спасибо!', 'Хорошо, договорились 👍', 'Позвоню позже']
    };
  }

  function seedState() {
    var state = {
      version: 1,
      profile: { name: 'Алексей', username: 'alexey', phone: '', loggedIn: false, createdAt: 0, pin: '', about: '', verified: false, dev: false, status: 'В сети — Telegram You 24/7', theme: 'dark', accent: 'sky', sound: true, settings: defaultSettings() },
      chats: {},
      order: [],
      session: { selectedId: 'saved', nav: 'chats', folder: 'all' },
      previews: {},
      playing: null,
      counters: { msg: 0 }
    };

    function chat(id, data) {
      state.chats[id] = Object.assign({ id: id, pinned: false, muted: false, unread: 0, draft: '', typing: false, messages: [] }, data);
      state.order.push(id);
    }
    function m(chatId, from, time, type, payload) {
      state.counters.msg++;
      state.chats[chatId].messages.push(Object.assign({ id: 'm' + state.counters.msg, from: from, time: time, type: type, read: true }, payload || {}));
    }

    chat('saved', { type: 'saved', name: 'Избранное', avatar: av('З', GRADS.sun), status: 'Ваши заметки, ссылки и файлы' });
    m('saved', 'me', NOW - 2 * DAY - 3 * HOUR, 'text', { text: 'Добро пожаловать в **Telegram You**! Здесь можно хранить заметки, ссылки и файлы.' });
    m('saved', 'me', NOW - 2 * DAY - 3 * HOUR + 2000, 'text', { text: 'Прогноз погоды загружается онлайн через интернет, а переписка хранится на этом компьютере.' });

    chat('service', { type: 'service', name: 'Telegram You · Безопасность', username: 'telegram_you_security', avatar: av('T', GRADS.berry), status: 'Официальные уведомления', about: 'Коды входа и важные уведомления. Никому не сообщайте коды.' });
    m('service', 'service', NOW - 30 * DAY, 'text', { text: 'Здесь появляются коды входа и важные уведомления Telegram You.\n\nНикому не сообщайте коды — даже если собеседник представляется сотрудником Telegram You.' });

    state.order = state.order.filter(function (id) { return id !== 'saved'; });
    state.order.unshift('saved');
    return state;
  }

  function load() {
    if (store) {
      try {
        var raw = store.getItem(STORAGE_KEY);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && parsed.version === 1 && parsed.chats && parsed.order) {
            parsed.previews = {}; parsed.playing = null;
            Object.keys(parsed.chats).forEach(function (cid) {
              var mc = parsed.chats[cid];
              if (mc && mc.avatar && mc.avatar.color) mc.avatar.color = flatColor(mc.avatar.color);
              if (mc) { if (mc.online || mc.status === 'в сети') { mc.online = false; mc.status = 'был(а) недавно'; } mc.typing = false; }
            });
            parsed.profile = parsed.profile || {};
            if (!parsed.profile.theme || parsed.profile.theme === 'meadow') parsed.profile.theme = 'dark';
            parsed.profile.accent = parsed.profile.accent || 'sky';
            if (parsed.profile.sound === undefined) parsed.profile.sound = true;
            var oldSet = parsed.profile.settings || {};
            parsed.profile.settings = Object.assign(defaultSettings(), oldSet);
            ['Phone', 'Username', 'Avatar', 'About'].forEach(function (kk) {
              if (oldSet['hide' + kk] && !oldSet['vis' + kk]) parsed.profile.settings['vis' + kk] = 'nobody';
            });
            if (!parsed.profile.username) parsed.profile.username = 'alexey';
            if (parsed.profile.loggedIn === undefined) parsed.profile.loggedIn = false;
            if (!parsed.profile.phone) parsed.profile.phone = '';
            if (!parsed.profile.createdAt) parsed.profile.createdAt = 0;
            // Галочка и знак разработчика больше не выдаются всем по умолчанию
            parsed.profile.verified = false; parsed.profile.dev = false;
            /* Бейджи только для владельца @bluedibless: у остальных профилей флаги сбрасываются. */
            var ownerNow = isOwnerUsername(parsed.profile.username || '');
            if (ownerNow) { parsed.profile.verified = true; parsed.profile.dev = true; }
            if (parsed.profile.about === undefined) parsed.profile.about = '';
            if (parsed.profile.about === 'Разработчик Telegram You') parsed.profile.about = '';
            if (parsed.profile.pin === undefined) parsed.profile.pin = '';
            var REMOVED_SEED = { anya: 1, flora: 1, misha: 1, music: 1, dima: 1, mama: 1, denis: 1, zyablik: 1, aero: 1 };
            /* Удаляем только старые локальные чаты-боты. Онлайн-чаты с людьми (type 'user', есть phone и id ol_...) сохраняются. */
            function isRemovedSeed(cid, bc) { return !bc || bc.type === 'bot' || !!REMOVED_SEED[cid] || (bc.type === 'user' && !bc.phone && String(cid).indexOf('ol_') !== 0); }
            parsed.order = (parsed.order || []).filter(function (cid) {
              if (isRemovedSeed(cid, parsed.chats[cid])) { delete parsed.chats[cid]; return false; }
              return true;
            });
            Object.keys(parsed.chats).forEach(function (cid) {
              if (isRemovedSeed(cid, parsed.chats[cid])) delete parsed.chats[cid];
            });
            if (parsed.chats && parsed.chats.saved && parsed.chats.saved.messages) {
              parsed.chats.saved.messages.forEach(function (mm) {
                if (mm && typeof mm.text === 'string' && mm.text.indexOf('Это всё работает локально') === 0) mm.text = 'Прогноз погоды загружается онлайн через интернет, а переписка хранится на этом компьютере.';
              });
            }
            (function purgeOldMessages() {
              var stOld = parsed.profile.settings;
              var nowT = Date.now();
              var delDays = stOld.autoDelete && stOld.autoDelete !== 'off' ? parseInt(stOld.autoDelete, 10) : 0;
              var mediaMs = stOld.mediaKeep === 'week' ? 7 * 86400000 : (stOld.mediaKeep === 'month' ? 30 * 86400000 : 0);
              if (!delDays && !mediaMs) return;
              Object.keys(parsed.chats).forEach(function (cid) {
                var ch = parsed.chats[cid];
                if (!ch || !Array.isArray(ch.messages)) return;
                ch.messages = ch.messages.filter(function (mm) {
                  if (delDays && mm.time && nowT - mm.time > delDays * 86400000) return false;
                  if (mediaMs && mm.time && nowT - mm.time > mediaMs && (mm.type === 'photo' || mm.type === 'file' || mm.type === 'voice')) return false;
                  return true;
                });
              });
            })();
            var knownUsers = { anya: 'anya_sokolova', flora: 'flora_i_fauna', misha: 'misha_gromov', music: 'you_radio', dima: 'dmitry_orlov', mama: 'mama_elena', denis: 'denis_kovalev', zyablik: 'zyablik_77' };
            Object.keys(parsed.chats).forEach(function (cid) {
              var mc = parsed.chats[cid];
              if (mc && mc.type !== 'saved' && !mc.username) {
                mc.username = knownUsers[cid] || ((translit(mc.name || '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20) || 'user') + Math.floor(10 + Math.random() * 90));
              }
              /* Оставляем бейджи только у @bluedibless; у всех остальных сбрасываем. */
              if (mc && mc.type !== 'saved') {
                var trustMc = isOwnerUsername(mc.username) && (!!mc.wasVerified || (!!mc.verified && !!mc.dev));
                mc.verified = trustMc; mc.dev = trustMc && (!!mc.wasDev || !!mc.dev);
                mc.wasVerified = trustMc; mc.wasDev = mc.dev;
              }
              var knownAbout = {
                aero: 'Официальный бот Telegram You: время, кубик, идеи, калькулятор.',
                anya: 'Люблю море, кофе и комнатные растения 🌿',
                flora: 'Сообщество любителей растений и животных.',
                misha: 'Ищу мессенджер без VPN 😄',
                music: 'Музыкальный канал Telegram You. Без VPN и подписок.',
                dima: 'Backend-разработчик. Кофе, гитара, велопрогулки.',
                mama: 'Мама ❤️',
                denis: 'Переехал в Telegram You. Пиши сюда.',
                zyablik: 'Загадочная личность. Люблю птиц.'
              };
              if (mc && !mc.about && knownAbout[cid]) mc.about = knownAbout[cid];
            });
            return parsed;
          }
        }
      } catch (e) { /* повреждённые данные — начинаем заново */ }
    }
    return seedState();
  }

  var state = load();
  var ui = { editingMsgId: null, infoOpen: false, replyTo: null };
  ensureServiceChat();

  /* ---------- Юзернеймы и глобальный поиск ---------- */
  var PUBLIC_DIR = [
    { type: 'channel', name: 'Красноярск Сегодня', username: 'krsk_news', about: 'Новости города', status: 'Канал · 24 тыс. подписчиков' },
    { type: 'channel', name: 'Погода Красноярск', username: 'weather_krsk', about: 'Прогноз и аномалии', status: 'Канал · 8 тыс. подписчиков' },
    { type: 'channel', name: 'Автобусы Красноярска', username: 'bus_krsk', about: 'Маршруты и расписание', status: 'Канал · 12 тыс. подписчиков' },
    { type: 'channel', name: 'Технологии и гаджеты', username: 'tech_news', about: 'Новости технологий', status: 'Канал · 35 тыс. подписчиков' },
    { type: 'group', name: 'Красноярск Чат', username: 'krsk_chat', about: 'Общение горожан', status: 'Группа · 1 240 участников' },
    { type: 'group', name: 'Книжный клуб', username: 'books_club', about: 'Книги и обсуждения', status: 'Группа · 386 участников' },
    { type: 'group', name: 'Любители музыки', username: 'music_lovers', about: 'Плейлисты и находки', status: 'Группа · 512 участников' },
    { type: 'group', name: 'Путешествия по России', username: 'travel_ru', about: 'Маршруты и советы', status: 'Группа · 2 100 участников' },
    { type: 'group', name: 'Фотографы Красноярска', username: 'photo_krsk', about: 'Съёмки и маршруты', status: 'Группа · 740 участников' }
  ];
  function sanitizeUsername(v) {
    return String(v || '').toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_]/g, '').slice(0, 32);
  }
  function translit(s) {
    var map = { 'а':'a', 'б':'b', 'в':'v', 'г':'g', 'д':'d', 'е':'e', 'ё':'e', 'ж':'zh', 'з':'z', 'и':'i', 'й':'y', 'к':'k', 'л':'l', 'м':'m', 'н':'n', 'о':'o', 'п':'p', 'р':'r', 'с':'s', 'т':'t', 'у':'u', 'ф':'f', 'х':'h', 'ц':'ts', 'ч':'ch', 'ш':'sh', 'щ':'sch', 'ъ':'', 'ы':'y', 'ь':'', 'э':'e', 'ю':'yu', 'я':'ya' };
    return String(s || '').toLowerCase().split('').map(function (ch) { return map[ch] !== undefined ? map[ch] : ch; }).join('');
  }
  function baseUsername(name) {
    return translit(name).toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 22) || 'user';
  }
  function makeUsername(name) {
    var base = baseUsername(name);
    var taken = {};
    Object.keys(state.chats || {}).forEach(function (id) { var c = state.chats[id]; if (c && c.username) taken[c.username.toLowerCase()] = true; });
    PUBLIC_DIR.forEach(function (p) { taken[p.username.toLowerCase()] = true; });
    var u = base, i = 2;
    while (taken[u.toLowerCase()]) { u = base + (i++); }
    return u;
  }
  function findPublic(username) {
    username = String(username || '').toLowerCase().replace(/^@+/, '');
    for (var i = 0; i < PUBLIC_DIR.length; i++) if (PUBLIC_DIR[i].username.toLowerCase() === username) return PUBLIC_DIR[i];
    return null;
  }
  function openPublicChat(username) {
    username = String(username || '').toLowerCase().replace(/^@+/, '');
    var existing = null;
    state.order.forEach(function (id) { var c = getChat(id); if (c && c.username && c.username.toLowerCase() === username) existing = c; });
    if (existing) { $('#searchInput').value = ''; selectChat(existing.id); return; }
    var p = findPublic(username) || (NET.ch && NET.ch[sanitizeUsername(username)]) || null;
    if (p && !p.status) p.status = (p.type === 'channel' ? 'Канал' : 'Группа') + (p.about ? ' · ' + p.about : '');
    if (!p) { toast('Пользователь @' + username + ' не найден'); return; }
    var id = 'pub_' + p.username;
    var c = { id: id, type: p.type, name: p.name, username: p.username, about: p.about || '', status: p.status || '', avatar: makePeerAvatar(p.name), pinned: false, muted: false, unread: 0, draft: '', messages: [] };
    if (p.online) c.online = true;
    state.chats[id] = c;
    var savedIdx = state.order.indexOf('saved');
    state.order.splice(savedIdx === -1 ? 0 : savedIdx + 1, 0, id);
    var welcome = p.type === 'channel' ? 'Добро пожаловать в канал «' + p.name + '»! @' + p.username
      : (p.type === 'group' ? 'Вы вступили в группу «' + p.name + '». Участники уже здесь — напишите первое сообщение!'
      : (p.type === 'bot' ? 'Привет! Я ' + p.name + ' (@' + p.username + '). Напишите сообщение, чтобы начать.' : 'Привет! Это ' + p.name + ' (@' + p.username + ').'));
    pushMessage(id, { from: id, type: 'text', text: welcome, read: true });
    $('#searchInput').value = '';
    selectChat(id);
    renderList();
    save();
    toast('Чат @' + p.username + ' добавлен');
  }


  /* ---------- Аватары ---------- */
  function avatarHtml(item, cls) {
    var a = item.avatar || av('?', GRADS.sky);
    var inner = a.photo
      ? '<img src="' + esc(a.photo) + '" alt="">'
      : (a.base ? baseAvatarSvg(a.color) : badgeSvg(a.letter, a.color));
    var dot = (item.type === 'user' && item.online) ? '<i class="online-dot"></i>' : '';
    return '<div class="avatar ' + (cls || '') + '">' + inner + dot + '</div>';
  }
  function gradFor(name) {
    var keys = Object.keys(GRADS);
    var h = 0; for (var i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return keys[h % keys.length];
  }
  function makePeerAvatar(name) {
    return av((name || '?').trim().charAt(0).toUpperCase() || '?', gradFor(name || '?'));
  }
  function memberAvatar(name) {
    var low = String(name || '').toLowerCase();
    var found = state.order.map(getChat).filter(function (x) { return x && x.type === 'user' && x.name.toLowerCase() === low; })[0];
    if (found) return found;
    var pub = PUBLIC_DIR.filter(function (p) { return p.name.toLowerCase() === low; })[0];
    if (pub) return { avatar: makePeerAvatar(pub.name), type: pub.type, online: !!pub.online };
    return { avatar: makePeerAvatar(name) };
  }

  /* ---------- Доступ к данным ---------- */
  function getChat(id) { return state.chats[id] || null; }
  function lastMsg(chat) { return chat && chat.messages.length ? chat.messages[chat.messages.length - 1] : null; }
  function previewFor(chat) {
    if (state.previews[chat.id]) return state.previews[chat.id];
    var m = lastMsg(chat);
    if (!m) return 'Нет сообщений';
    if (m.type === 'sticker') return 'Стикер ' + m.emoji;
    if (m.type === 'photo') return 'Фото' + (m.caption ? '. ' + m.caption : '');
    if (m.type === 'file') return 'Файл · ' + (m.file || 'вложение');
    if (m.type === 'voice') return 'Голосовое сообщение · ' + fmtDur(m.dur || 0);
    if (m.type === 'poll') return 'Опрос: ' + (m.poll ? m.poll.q : '');
    return m.text || '';
  }
  function timeOf(chat) { var m = lastMsg(chat); return m ? m.time : 0; }
  function isActive(id) { return state.session.selectedId === id; }
  function totalUnread() { return state.order.reduce(function (s, id) { var c = state.chats[id]; return s + (c && !c.archived ? (c.unread || 0) : 0); }, 0); }
  function activeChat() { return getChat(state.session.selectedId); }

  /* ---------- Рендер: сайдбар ---------- */
  var listEl = $('#chatList');

  function folderMatch(chat, folder) {
    if (folder === 'unread') return chat.unread > 0;
    if (folder === 'groups') return chat.type === 'group' || chat.type === 'channel';
    if (folder === 'bots') return chat.type === 'bot';
    return true;
  }
  function sortedChats() {
    return state.order.slice().map(getChat).sort(function (a, b) {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return timeOf(b) - timeOf(a);
    });
  }
  function setPreview(id, text) { state.previews[id] = text; }

  /* ---------- Онлайн-режим: подключение к онлайн-сети (MQTT) ---------- */
  var NET_BROKERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt'];
  var NET_NS = 'tyou/2/';
  var PRES_TTL = 65000; // присутствие считается живым, пока приходят heartbeat-ы
  var NET = { client: null, connected: false, connecting: false, idx: 0, fails: 0, retryTimer: null, dirQuery: '', dirSub: null, dir: {}, usersSub: false, users: {}, ownUser: '', seen: {}, ownDigits: '', pres: {}, presSub: false, typSent: 0, typTimers: {}, ch: {}, ownChans: {}, lastRx: 0, hiddenAt: 0, outbox: [] };
  var dirPubTimer = null;
  function myDigits() { return normalizePhone(state.profile.phone); }
  function onlineModeLabel() { return NET.connected ? 'онлайн' : (navigator.onLine === false ? 'ожидание сети' : 'подключение…'); }
  function netDirAvatar() { var p = state.profile; return { letter: ((p.name || 'T').trim().charAt(0) || 'T').toUpperCase(), color: 'sky' }; }
  function renderSideFoot() {
    var foot = $('#sideFoot');
    var label = NET.connected ? 'в сети' : (navigator.onLine === false ? 'ожидание сети' : 'подключение…');
    if (foot) foot.innerHTML = '<span><span class="dot' + (NET.connected ? ' on' : '') + '"></span><b>' + label + '</b> · Telegram You</span><span>' + plural(state.order.length, 'чат', 'чата', 'чатов') + '</span>';
    var am = $('#aboutNetMode'); if (am) am.textContent = onlineModeLabel();
    var im = $('#infoNetMode'); if (im) im.textContent = onlineModeLabel();
  }
  function renderNetUi() {
    var off = (typeof navigator !== 'undefined' && navigator.onLine === false);
    var gate = $('#netGate'), gtext = $('#netGateText'), gsub = $('#netGateSub');
    var brand = $('#brandText');
    var title = NET.connected ? 'TG You' : (off ? 'Ожидание сети…' : 'TG You');
    if (brand) brand.textContent = title;
    if (gate) {
      gate.hidden = !!NET.connected;
      if (gtext) gtext.textContent = off ? 'Ожидание сети…' : 'TG You';
      if (gsub) gsub.textContent = off ? 'Telegram You работает только через интернет. Подключите компьютер к сети — приложение откроется автоматически.' : 'Подключение к онлайн-сети…';
    }
    renderSideFoot();
  }
  function netConnect() {
    if (NET.connecting || NET.connected) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { renderNetUi(); return; }
    if (typeof mqtt === 'undefined') { if (NET.retryTimer) clearTimeout(NET.retryTimer); NET.retryTimer = setTimeout(netConnect, 2000); return; }
    NET.connecting = true;
    renderNetUi();
    var url = NET_BROKERS[NET.idx % NET_BROKERS.length];
    var cid = 'ty_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    var client;
    var connOpts = { clientId: cid, clean: true, keepalive: 30, reconnectPeriod: 0, connectTimeout: 9000, protocolVersion: 4 };
    var willD = state.profile.loggedIn ? myDigits() : '';
    if (willD) connOpts.will = { topic: NET_NS + 'pres/' + willD, payload: JSON.stringify({ online: false, ts: Date.now() }), retain: true, qos: 0 };
    try { client = mqtt.connect(url, connOpts); }
    catch (e) { NET.connecting = false; netRetry(); return; }
    NET.client = client;
    var settled = false;
    var guard = setTimeout(function () { if (!settled) fail(); }, 10000);
    function fail() {
      if (settled) return; settled = true; clearTimeout(guard);
      NET.connecting = false; NET.connected = false;
      try { client.end(true); } catch (e) {}
      if (NET.client === client) NET.client = null;
      NET.ownDigits = ''; NET.presSub = false; NET.dirSub = null; NET.usersSub = false;
      netRetry();
    }
    client.on('connect', function () {
      if (settled) return; settled = true; clearTimeout(guard);
      NET.connecting = false; NET.connected = true;
      NET.fails = 0;
      NET.lastRx = Date.now();
      renderNetUi();
      onNetConnected();
    });
    client.on('error', function () { fail(); });
    client.on('close', function () {
      if (!settled) { fail(); return; }
      if (NET.client === client && NET.connected) {
        NET.connected = false;
        NET.ownDigits = ''; NET.presSub = false; NET.dirSub = null; NET.usersSub = false;
        renderNetUi();
        toast('Соединение с сетью потеряно');
        netRetry();
      }
    });
    client.on('message', onNetMessage);
    /* Любой входящий пакет (сообщение, ответ на ping и т.п.) — признак живого соединения. */
    client.on('packetreceive', function () { NET.lastRx = Date.now(); });
  }
  function netSocketAlive() {
    if (!NET.connected || !NET.client) return false;
    try { if (NET.client.connected === false) return false; } catch (e) {}
    try { var st = NET.client.stream && NET.client.stream.readyState; if (typeof st === 'number' && st !== 1) return false; } catch (e) {}
    return true;
  }
  /* Соединение считается живым, если сокет открыт и пакеты приходили недавно (keepalive 30 с → ping/pong не реже ~30 с). */
  function netHealthy() {
    if (!netSocketAlive()) return false;
    if (NET.lastRx && (Date.now() - NET.lastRx) > 75000) return false;
    return true;
  }
  function netReconnectNow() {
    try { if (NET.retryTimer) { clearTimeout(NET.retryTimer); NET.retryTimer = null; } } catch (e) {}
    netDisconnect();
    netConnect();
  }
  /* Возврат на экран (iOS сворачивает PWA и обрывает WebSocket): проверяем живость соединения,
     при необходимости переподключаемся (тогда же приходят пропущенные retained-сообщения). */
  function netResumeCheck(force) {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { renderNetUi(); return; }
    if (NET.connecting) return;
    if (force || !netHealthy()) { netReconnectNow(); return; }
    if (state.profile.loggedIn) publishPresence(true);
  }
  function netRetry() {
    if (NET.retryTimer) clearTimeout(NET.retryTimer);
    /* После короткого обрыва возвращаемся на тот же брокер (чтобы устройства были в одной сети),
       на запасной переходим только после нескольких неудач подряд. */
    NET.fails = (NET.fails || 0) + 1;
    if (NET.fails >= 3) { NET.idx++; NET.fails = 0; }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { renderNetUi(); return; }
    NET.retryTimer = setTimeout(netConnect, 2500);
  }
  /* Если устройство сидит на запасном брокере, раз в 2 минуты проверяем основной и возвращаемся на него,
     как только он доступен: так ПК и телефон снова оказываются в одной сети. */
  function probePrimaryBroker() {
    if (!NET.connected || !NET.client || !NET.idx || (NET.idx % NET_BROKERS.length) === 0) return;
    if (typeof mqtt === 'undefined') return;
    try {
      var t = mqtt.connect(NET_BROKERS[0], { clientId: 'ty_p_' + Math.random().toString(36).slice(2, 10), clean: true, keepalive: 20, reconnectPeriod: 0, connectTimeout: 7000, protocolVersion: 4 });
      var done = false;
      var tm = setTimeout(function () { if (!done) { done = true; try { t.end(true); } catch (e) {} } }, 8000);
      t.on('connect', function () {
        if (done) return; done = true; clearTimeout(tm);
        try { t.end(true); } catch (e) {}
        if (NET.connected && NET.idx && (NET.idx % NET_BROKERS.length) !== 0) {
          NET.idx = 0; NET.fails = 0;
          try { NET.client.end(false); } catch (e) {}
        }
      });
      t.on('error', function () { if (!done) { done = true; clearTimeout(tm); try { t.end(true); } catch (e) {} } });
    } catch (e) {}
  }
  if (typeof setInterval !== 'undefined') { setInterval(probePrimaryBroker, 120000); }
  function netDisconnect() {
    if (NET.retryTimer) { clearTimeout(NET.retryTimer); NET.retryTimer = null; }
    var c = NET.client; NET.client = null; NET.connected = false; NET.connecting = false;
    NET.ownDigits = ''; NET.presSub = false; NET.dirSub = null; NET.usersSub = false;
    try { if (c) c.end(true); } catch (e) {}
  }
  function publishPresenceRaw(digits, online) {
    if (!NET.connected || !NET.client || !digits) return;
    try { NET.client.publish(NET_NS + 'pres/' + digits, JSON.stringify({ online: !!online, ts: Date.now() }), { retain: true, qos: 0 }); } catch (e) {}
  }
  function presenceVisible() {
    var S = state.profile.settings || {};
    if (S.onlineStatus === false) return false;
    if (S.lastSeen === 'nobody') return false;
    return true;
  }
  /* «В сети» — только пока окно Telegram You открыто (не свёрнуто). Состояние окна сообщает лаунчер
     (/winstate: open/min/none); в обычном браузере и на Android ориентируемся на видимость страницы. */
  var WIN = { bridge: false, minimized: false };
  function pageWindowOpen() {
    if (typeof document === 'undefined') return true;
    if (WIN.bridge) return !WIN.minimized;
    return !document.hidden;
  }
  function publishPresence(online) {
    /* В окне-приложении присутствие публикует лаунчер (по реальному состоянию окна: открыто/свёрнуто),
       его нативные таймеры не тормозят, поэтому статус не залипает в «был(а) недавно». */
    if (WIN.bridge) return;
    publishPresenceRaw(myDigits(), !!online && pageWindowOpen() && presenceVisible());
  }
  function refreshWinState() {
    if (typeof fetch === 'undefined') return;
    try {
      fetch('http://127.0.0.1:47821/winstate', { cache: 'no-store' }).then(function (r) { return r.text(); }).then(function (t) {
        var was = pageWindowOpen();
        var s = String(t || '').trim();
        WIN.bridge = true;
        if (s === 'open') WIN.minimized = false;
        else if (s === 'min') WIN.minimized = true;
        var now = pageWindowOpen();
        if (was !== now && NET.connected && state.profile.loggedIn) publishPresence(true);
      }).catch(function () { WIN.bridge = false; });
    } catch (e) {}
  }
  function subscribeOwn() {
    if (!NET.connected || !NET.client) return;
    var d = state.profile.loggedIn ? myDigits() : '';
    if (NET.ownDigits === d) return;
    var prev = NET.ownDigits;
    if (prev) {
      try { NET.client.unsubscribe(NET_NS + 'in/' + prev + '/#'); NET.client.unsubscribe(NET_NS + 'ack/' + prev + '/#'); NET.client.unsubscribe(NET_NS + 'typ/' + prev); NET.client.unsubscribe(NET_NS + 'login/' + prev + '/#'); NET.client.unsubscribe(NET_NS + 'loginv/' + prev + '/#'); } catch (e) {}
      publishPresenceRaw(prev, false);
    }
    NET.ownDigits = d;
    syncAndroidBg();
    if (!d) return;
    try {
      NET.client.subscribe(NET_NS + 'in/' + d + '/#', { qos: 0 });
      NET.client.subscribe(NET_NS + 'ack/' + d + '/#', { qos: 0 });
      NET.client.subscribe(NET_NS + 'typ/' + d, { qos: 0 });
      NET.client.subscribe(NET_NS + 'login/' + d + '/#', { qos: 0 });
      NET.client.subscribe(NET_NS + 'loginv/' + d + '/#', { qos: 0 });
    } catch (e) {}
    if (!NET.presSub) { NET.presSub = true; try { NET.client.subscribe(NET_NS + 'pres/+', { qos: 0 }); } catch (e) {} }
    publishPresence(true);
  }
  function onNetConnected() {
    if (!NET.client) return;
    subscribeOwn();
    if (state.profile.loggedIn) { publishDir(); ensureNotifyPermission(); bgReportState(); }
    if (NET.dirQuery) subscribeDir(NET.dirQuery);
    ensureUsersSub();
    flushNetOutbox();
  }
  function unpublishDir() {
    var d = NET.ownDigits || '';
    if (d && NET.connected && NET.client) clearRetained(NET_NS + 'dir/' + d);
    var un = state.profile && state.profile.loggedIn ? sanitizeUsername(state.profile.username || '') : '';
    if (un && NET.connected && NET.client) clearRetained(NET_NS + 'users/' + un);
    if (NET.ownUser) { if (NET.connected && NET.client && NET.ownUser !== un) clearRetained(NET_NS + 'users/' + NET.ownUser); NET.ownUser = ''; }
  }
  function phoneHash(owner, viewer) {
    var str = String(owner) + ':' + String(viewer) + ':tyou';
    var h1 = 0x811c9dc5, h2 = 0x01000193;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      h1 = (((h1 ^ c) * 16777619) >>> 0);
      h2 = (((h2 + c) * 2654435761) >>> 0);
    }
    return ('00000000' + h1.toString(16)).slice(-8) + ('00000000' + h2.toString(16)).slice(-8);
  }
  var VIS_LABELS = { all: 'Все', contacts: 'Только контакты', nobody: 'Никто' };
  function visAud(S, key) {
    if (!S) return 'all';
    var k = 'vis' + key.charAt(0).toUpperCase() + key.slice(1);
    if (S[k]) return S[k];
    var hk = 'hide' + key.charAt(0).toUpperCase() + key.slice(1);
    return S[hk] ? 'nobody' : 'all';
  }
  function myContactDigits() {
    var out = [], me = myDigits();
    state.order.forEach(function (id) {
      var c = getChat(id);
      if (c && c.type === 'user' && c.phone) { var d = normalizePhone(c.phone); if (d && d !== me && out.indexOf(d) === -1) out.push(d); }
    });
    GLOBAL.contacts.forEach(function (c) { if (c.digits && c.digits !== me && out.indexOf(c.digits) === -1) out.push(c.digits); });
    return out;
  }
  function fieldVisible(key, viewerDigits) {
    var S = state.profile.settings || (state.profile.settings = defaultSettings());
    var aud = visAud(S, key);
    if (aud === 'all') return true;
    if (aud === 'contacts') return myContactDigits().indexOf(viewerDigits) !== -1;
    return false;
  }
  function recVisible(rec, key, viewerDigits) {
    if (!rec) return true;
    if (rec.vis) {
      var aud = rec.vis[key] || 'all';
      if (aud === 'all') return true;
      if (aud === 'contacts') return !!(rec.contacts && rec.contacts.indexOf(phoneHash(rec.digits, viewerDigits)) !== -1);
      return false;
    }
    var k = 'hide' + key.charAt(0).toUpperCase() + key.slice(1);
    return !rec[k];
  }
  function recProfileVisible(rec, viewerDigits) {
    if (!rec) return false;
    var pv = rec.profileVis || (rec.vis && rec.vis.profile) || 'all';
    if (pv === 'all') return true;
    if (pv === 'contacts') return !!(rec.contacts && rec.contacts.indexOf(phoneHash(rec.digits, viewerDigits)) !== -1);
    return false;
  }
  function publishDir() {
    if (!NET.connected || !NET.client || !state.profile.loggedIn) return;
    var d = myDigits();
    if (!d) return;
    var P = state.profile, PS = P.settings || (P.settings = defaultSettings());
    var un = sanitizeUsername(P.username || '');
    P.verified = isOwnerUsername(un);
    P.dev = isOwnerUsername(un);
    var hiddenAll = (PS.profileVisible || 'all') === 'nobody';
    if (hiddenAll) {
      clearRetained(NET_NS + 'dir/' + d);
      if (un) clearRetained(NET_NS + 'users/' + un);
      return;
    }
    // если юзернейм изменился — убираем старую запись
    if (NET.ownUser && NET.ownUser !== un) clearRetained(NET_NS + 'users/' + NET.ownUser);
    NET.ownUser = un;
    var vis = { phone: visAud(PS, 'phone'), username: visAud(PS, 'username'), avatar: visAud(PS, 'avatar'), about: visAud(PS, 'about') };
    var contacts = [];
    myContactDigits().forEach(function (cd) { contacts.push(phoneHash(d, cd)); });
    var rec = {
    digits: d, name: P.name || 'Пользователь', verified: isOwnerUsername(un) && !!P.verified, dev: isOwnerUsername(un) && !!P.dev,
    vis: vis, contacts: contacts, profileVis: (PS.profileVisible || 'all'),
    phone: vis.phone === 'nobody' ? '' : (P.phone || ('+' + d)),
      username: vis.username === 'nobody' ? '' : un,
      about: vis.about === 'nobody' ? '' : (P.about || ''),
      avatar: vis.avatar === 'nobody' ? null : netDirAvatar(),
      ts: Date.now()
    };
    try { NET.client.publish(NET_NS + 'dir/' + d, JSON.stringify(rec), { retain: true, qos: 0 }); } catch (e) {}
    var urec = buildUserRec();
    if (urec && urec.username) { try { NET.client.publish(NET_NS + 'users/' + urec.username, JSON.stringify(urec), { retain: true, qos: 0 }); } catch (e) {} }
    publishChannelsIndex();
  }
  /* Публикуем созданные нами каналы и группы в общий индекс, чтобы их можно было найти по @username с других устройств. */
  function publishChannelsIndex() {
    if (!NET.connected || !NET.client || !state.profile.loggedIn) return;
    var want = {};
    state.order.forEach(function (id) {
      var c = getChat(id);
      if (!c || (c.type !== 'channel' && c.type !== 'group')) return;
      var un = sanitizeUsername(c.username || '');
      if (!un) return;
      want[un] = JSON.stringify({ username: un, name: String(c.name || '').slice(0, 80), about: String(c.about || '').slice(0, 160), type: c.type, ts: Date.now() });
    });
    Object.keys(NET.ownChans).forEach(function (un) {
      if (!want[un]) { clearRetained(NET_NS + 'ch/' + un); delete NET.ownChans[un]; }
    });
    Object.keys(want).forEach(function (un) {
      var prev = NET.ownChans[un];
      if (prev && prev.v === want[un]) return;
      NET.ownChans[un] = { v: want[un] };
      try { NET.client.publish(NET_NS + 'ch/' + un, want[un], { retain: true, qos: 0 }); } catch (e) {}
    });
  }
  function buildUserRec() {
    var P = state.profile;
    if (!state.profile.loggedIn) return null;
    var d = myDigits();
    if (!d) return null;
    var un = sanitizeUsername(P.username || '');
    if (!un) return null;
    var PS = P.settings || (P.settings = defaultSettings());
    if (visAud(PS, 'username') !== 'all') return null;
    var vis = { phone: visAud(PS, 'phone'), username: visAud(PS, 'username'), avatar: visAud(PS, 'avatar'), about: visAud(PS, 'about') };
    var contacts = [];
    myContactDigits().forEach(function (cd) { contacts.push(phoneHash(d, cd)); });
    return {
      digits: d, name: P.name || 'Пользователь', username: un, verified: isOwnerUsername(un) && !!P.verified, dev: isOwnerUsername(un) && !!P.dev,
      vis: vis, contacts: contacts, profileVis: (PS.profileVisible || 'all'),
      about: vis.about === 'nobody' ? '' : (P.about || ''),
      avatar: vis.avatar === 'nobody' ? null : netDirAvatar(),
      ts: Date.now()
    };
  }
  function ensureUsersSub() {
    if (NET.usersSub || !NET.connected || !NET.client) return;
    NET.usersSub = true;
    try {
      NET.client.subscribe(NET_NS + 'users/#', { qos: 0 });
      NET.client.subscribe(NET_NS + 'ch/#', { qos: 0 }); // индекс публичных каналов и групп по @username
    } catch (e) { NET.usersSub = false; }
  }
  function schedulePublishDir() { if (dirPubTimer) clearTimeout(dirPubTimer); dirPubTimer = setTimeout(function () { dirPubTimer = null; publishDir(); }, 700); }
  function subscribeDir(digits) {
    digits = digits || '';
    if (digits === NET.dirQuery && NET.dirSub === (digits ? NET_NS + 'dir/' + digits : null)) return;
    NET.dirQuery = digits;
    if (NET.dirSub && NET.client) { var oldTopic = NET.dirSub; NET.dirSub = null; try { NET.client.unsubscribe(oldTopic, function () {}); } catch (e) {} }
    if (!NET.dirQuery || !NET.connected || !NET.client) return;
    var topic = NET_NS + 'dir/' + NET.dirQuery;
    NET.dirSub = topic;
    try { NET.client.subscribe(topic, { qos: 0 }); } catch (e) {}
  }
  function clearRetained(topic) { if (NET.client && NET.connected) { try { NET.client.publish(topic, '', { retain: true, qos: 0 }); } catch (e) {} } }
  function onNetMessage(topic, buf) {
    var text = '';
    try { text = buf ? buf.toString() : ''; } catch (e) { text = ''; }
    var p = null;
    if (text) { try { p = JSON.parse(text); } catch (e) { p = null; } }
    var parts = String(topic || '').split('/');
    if (parts.length < 4 || parts[0] !== 'tyou') return;
    var kind = parts[2];
    if (kind === 'dir') {
      var dg = parts[3];
      if (p && p.digits) {
        NET.dir[dg] = p;
        if (authLookup && authLookup.digits === dg) { var alCb = authLookup.cb; authLookup = null; try { alCb(p); } catch (e) {} }
        var ceC = contactFind(dg);
        if (ceC) {
          var viewerC = myDigits();
          if (p.name) ceC.name = p.name;
          ceC.username = recVisible(p, 'username', viewerC) ? sanitizeUsername(p.username || '') : '';
          ceC.verified = isOwnerUsername(p.username || ceC.username || '') && !!p.verified && !!p.dev;
          ceC.dev = ceC.verified;
          ceC.about = recVisible(p, 'about', viewerC) ? (p.about || '') : '';
          ceC.avatar = recVisible(p, 'avatar', viewerC) ? ((p.avatar && p.avatar.letter) ? { letter: p.avatar.letter, color: p.avatar.color || 'sky', photo: '' } : makePeerAvatar(ceC.name)) : anonAvatar();
          saveGlobal();
          renderList();
        }
        var dgChat = findOnlineChat(dg);
        if (dgChat) { applyRecToChat(dgChat, p); if (isActive(dgChat.id)) { renderHeader(); renderMessages(false); } renderList(); }
      } else delete NET.dir[dg];
      if (NET.dirQuery && dg.indexOf(NET.dirQuery) === 0) renderList();
      return;
    }
    if (kind === 'users') {
      var uname = sanitizeUsername(parts[3] || '');
      if (!uname) return;
      var changedU = false;
      if (p && p.username && p.digits && String(p.username).toLowerCase() === uname) {
        if (!NET.users[uname] || JSON.stringify(NET.users[uname]) !== JSON.stringify(p)) { NET.users[uname] = p; changedU = true; }
        NET.dir[p.digits] = p;
      } else if (NET.users[uname]) { delete NET.users[uname]; changedU = true; }
      if (changedU) {
        var scQ = sanitizeUsername(($('#searchInput').value) || '');
        if (scQ && uname.indexOf(scQ) === 0) renderList();
      }
      return;
    }
    if (kind === 'ch') {
      /* Публичный индекс каналов и групп: tyou/2/ch/<username> → { username, name, about, type } */
      var chUname = sanitizeUsername(parts[3] || '');
      if (!chUname) return;
      var changedCh = false;
      if (p && p.username && p.name && (p.type === 'channel' || p.type === 'group')) {
        var recCh = { username: chUname, name: String(p.name).slice(0, 80), about: String(p.about || '').slice(0, 160), type: p.type, ts: p.ts || 0 };
        if (!NET.ch[chUname] || JSON.stringify(NET.ch[chUname]) !== JSON.stringify(recCh)) { NET.ch[chUname] = recCh; changedCh = true; }
      } else if (NET.ch[chUname]) { delete NET.ch[chUname]; changedCh = true; }
      if (changedCh) {
        var rawQ = ($('#searchInput').value || '').trim();
        if (rawQ) renderList();
      }
      return;
    }
    if (kind === 'login') {
      /* Новое устройство просит код входа для этого номера: показываем код в чате «Безопасность» здесь, где аккаунт уже открыт. */
      if (!state.profile.loggedIn) return;
      if (parts[3] !== myDigits()) return;
      if (!p || !p.reqId) return;
      if (p.time && Date.now() - p.time > 300000) return;
      var lcode = String(Math.floor(10000 + Math.random() * 90000));
      loginReq[p.reqId] = { code: lcode, time: Date.now() };
      deliverSecurityCode('+' + myDigits(), lcode);
      try { nativeNotifyWin('Код входа в Telegram You', lcode + ' — никому не сообщайте'); } catch (e) {}
      return;
    }
    if (kind === 'loginv') {
      /* Новое устройство ввело код — проверяем и отвечаем подтверждением. */
      if (!state.profile.loggedIn) return;
      if (parts[3] !== myDigits()) return;
      if (!p || !p.reqId) return;
      var lrq = loginReq[p.reqId];
      var lok = !!(lrq && String(p.code) === String(lrq.code) && Date.now() - lrq.time < 300000);
      var lresp = { reqId: p.reqId, ok: lok, time: Date.now() };
      if (lok) { lresp.name = state.profile.name || 'Пользователь'; lresp.username = state.profile.username || ''; delete loginReq[p.reqId]; }
      try { NET.client.publish(NET_NS + 'loginok/' + myDigits() + '/' + p.reqId, JSON.stringify(lresp), { retain: true, qos: 0 }); } catch (e) {}
      return;
    }
    if (kind === 'loginok') {
      var lokId = parts[4];
      clearRetained(String(topic));
      if (!authState.remote || authState.reqId !== lokId) return;
      if (!p || p.ok !== true || (!p.username && !p.name)) {
        authSetError('Неверный код. Проверьте код в чате «Безопасность» на своём устройстве.');
        if ($('#authCode')) $('#authCode').value = '';
        return;
      }
      authCompleteRemoteLogin(p);
      return;
    }
    if (kind === 'in') {
      var to = parts[3], mid = parts[4];
      var fullTopic = String(topic);
      if (!p || !p.id) { clearRetained(fullTopic); return; }
      if (NET.seen[p.id]) { clearRetained(fullTopic); return; }
      NET.seen[p.id] = 1;
      clearRetained(fullTopic);
      receiveOnlineMessage(p);
      return;
    }
    if (kind === 'pres') {
      var pg = parts[3];
      if (pg && pg !== myDigits()) {
        NET.pres[pg] = (p && typeof p.online !== 'undefined') ? { online: !!p.online, ts: p.ts || Date.now(), rx: Date.now() } : { online: false, ts: Date.now(), rx: Date.now() };
        applyPresence(pg);
      }
      return;
    }
    if (kind === 'typ') {
      var tf = p && p.from ? normalizePhone(p.from) : '';
      if (!tf) return;
      var tc = findOnlineChat(tf);
      if (!tc) return;
      if (p.on) {
        tc.typing = true;
        if (NET.typTimers[tc.id]) clearTimeout(NET.typTimers[tc.id]);
        NET.typTimers[tc.id] = setTimeout(function () { tc.typing = false; if (isActive(tc.id)) renderHeader(); }, 3500);
      } else {
        tc.typing = false;
        if (NET.typTimers[tc.id]) { clearTimeout(NET.typTimers[tc.id]); NET.typTimers[tc.id] = null; }
      }
      if (isActive(tc.id)) renderHeader();
      return;
    }
    if (kind === 'ack') {
      clearRetained(String(topic));
      if (!p || !p.id) return;
      markOnlineRead(p.id);
    }
  }
  function presFresh(pv) { return !!(pv && pv.online && (Date.now() - (pv.rx || pv.ts || 0)) < PRES_TTL); }
  function isPresOnline(digits, defOnline) {
    digits = normalizePhone(digits || '');
    var pv = NET.pres[digits];
    if (!pv) return defOnline === true;
    return presFresh(pv);
  }
  function presLabel(digits) { return isPresOnline(digits) ? 'в сети' : 'был(а) недавно'; }
  function applyPresence(pg) {
    var on = isPresOnline(pg);
    var pc = findOnlineChat(pg);
    var changed = false;
    if (pc) {
      var st = on ? 'в сети' : 'был(а) недавно';
      if (!!pc.online !== on || pc.status !== st) { pc.online = on; pc.status = st; changed = true; if (isActive(pc.id)) renderHeader(); }
    }
    var sq = '';
    try { sq = ($('#searchInput').value || '').trim(); } catch (e) {}
    if (changed || sq) renderList();
  }
  function refreshPresenceUi() {
    var changed = false;
    state.order.forEach(function (id) {
      var c = getChat(id);
      if (!c || c.type !== 'user' || !c.phone) return;
      var on = isPresOnline(c.phone);
      var st = on ? 'в сети' : 'был(а) недавно';
      if (!!c.online !== on || c.status !== st) { c.online = on; c.status = st; changed = true; if (isActive(id)) renderHeader(); }
    });
    var sq = '';
    try { sq = ($('#searchInput').value || '').trim(); } catch (e) {}
    if (changed || sq) renderList();
  }
  function sendTyping(chat, on) {
    if (!chat || chat.type !== 'user' || !chat.phone || !NET.connected || !NET.client) return;
    var to = normalizePhone(chat.phone);
    if (!to) return;
    try { NET.client.publish(NET_NS + 'typ/' + to, JSON.stringify({ from: myDigits(), name: state.profile.name || '', on: !!on, ts: Date.now() }), { qos: 0 }); } catch (e) {}
  }
  function notifyTyping() {
    var chat = activeChat();
    if (!chat || chat.type !== 'user' || !chat.phone || !NET.connected) return;
    var now = Date.now();
    if (now - NET.typSent < 2200) return;
    NET.typSent = now;
    sendTyping(chat, true);
  }
  function publishOnlineEvent(chat, obj) {
    if (!chat || !chat.phone || !NET.connected || !NET.client) return '';
    var to = normalizePhone(chat.phone);
    if (!to) return '';
    var id = obj.id || ('n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
    obj.id = id; obj.from = '+' + myDigits(); obj.fromDigits = myDigits();
    try { NET.client.publish(NET_NS + 'in/' + to + '/' + id, JSON.stringify(obj), { retain: true, qos: 0 }); return id; } catch (e) { return ''; }
  }
  function sendOnlineEdit(chat, m, text) {
    if (!m || !m.online || !m.netId) return;
    publishOnlineEvent(chat, { action: 'edit', target: m.netId, text: String(text || '').slice(0, 4000), time: Date.now() });
  }
  function sendOnlineDelete(chat, m) {
    if (!m || !m.online || !m.netId) return;
    publishOnlineEvent(chat, { action: 'delete', target: m.netId, time: Date.now() });
  }
  function applyOnlineEdit(fromDigits, p) {
    var chat = findOnlineChat(fromDigits);
    if (!chat || !p.target) return;
    var m = chat.messages.filter(function (x) { return x.netId === p.target; })[0];
    if (!m) return;
    m.text = String(p.text || '') + ' (изменено)';
    m.edited = true;
    setPreview(chat.id, m.text);
    renderList();
    if (isActive(chat.id)) renderMessages(false);
    save();
  }
  function applyOnlineDelete(fromDigits, p) {
    var chat = findOnlineChat(fromDigits);
    if (!chat || !p.target) return;
    var idx = -1;
    chat.messages.forEach(function (x, i) { if (x.netId === p.target) idx = i; });
    if (idx === -1) return;
    chat.messages.splice(idx, 1);
    if (chat.pinMsgId === p.target) chat.pinMsgId = null;
    try { delete state.previews[chat.id]; } catch (e) {}
    renderList();
    if (isActive(chat.id)) { renderMessages(); renderHeader(); }
    save();
  }
  function findOnlineChat(digits) {
    var found = null;
    state.order.forEach(function (id) { var c = getChat(id); if (c && c.type === 'user' && normalizePhone(c.phone) === digits) found = c; });
    return found;
  }
  function applyRecToChat(chat, rec) {
    if (!chat || !rec) return;
    var viewer = myDigits();
    if (rec.name) chat.name = rec.name;
    var hf;
    if (rec.vis || rec.contacts) {
      hf = { phone: !recVisible(rec, 'phone', viewer), username: !recVisible(rec, 'username', viewer), avatar: !recVisible(rec, 'avatar', viewer), about: !recVisible(rec, 'about', viewer) };
    } else {
      hf = { phone: !!rec.hidePhone, username: !!rec.hideUsername, avatar: !!rec.hideAvatar, about: !!rec.hideAbout };
    }
    chat.hideFlags = hf;
    chat.username = hf.username ? '' : sanitizeUsername(rec.username || '');
    chat.about = hf.about ? '' : (rec.about || '');
    chat.avatar = hf.avatar ? anonAvatar() : ((rec.avatar && rec.avatar.letter) ? { letter: rec.avatar.letter, color: rec.avatar.color || 'sky', photo: rec.avatar.photo || '' } : makePeerAvatar(chat.name));
    if (('verified' in rec) || ('dev' in rec)) {
      /* Бейджи принимаем только от владельца @bluedibless; у всех остальных флаги снимаются. */
      var ownerRec = isOwnerUsername(rec.username || '') && !!rec.verified;
      chat.verified = ownerRec;
      chat.dev = ownerRec && !!rec.dev;
      chat.wasVerified = ownerRec;
      chat.wasDev = ownerRec && !!rec.dev;
    }
    var cDigits = normalizePhone(chat.phone || '');
    var cEntry = cDigits ? contactFind(cDigits) : null;
    if (cEntry) {
      cEntry.name = chat.name;
      cEntry.username = chat.username || '';
      cEntry.about = chat.about || '';
      cEntry.verified = !!chat.verified && isOwnerUsername(cEntry.username);
      cEntry.dev = !!chat.dev && cEntry.verified;
      cEntry.avatar = (chat.avatar && (chat.avatar.base || chat.avatar.letter)) ? { letter: chat.avatar.letter || '', color: chat.avatar.color || 'berry', photo: '', base: !!chat.avatar.base } : makePeerAvatar(chat.name);
      saveGlobal();
    }
  }
  function ensureOnlineChat(rec) {
    var d = normalizePhone(rec.digits || rec.phone || '');
    if (!d) return null;
    var chat = findOnlineChat(d);
    if (chat) { applyRecToChat(chat, rec); return chat; }
    var nm = rec.name || ('+' + d);
    var onNow = isPresOnline(d);
    chat = { id: 'ol_' + d, type: 'user', name: nm, username: '', phone: ('+' + d), about: '', avatar: makePeerAvatar(nm), verified: false, dev: false, hideFlags: { phone: false, username: false, avatar: false, about: false }, status: onNow ? 'в сети' : 'был(а) недавно', online: onNow, pinned: false, muted: false, unread: 0, draft: '', messages: [] };
    state.chats[chat.id] = chat;
    var pos = state.order.indexOf('service');
    state.order.splice(pos === -1 ? 0 : pos + 1, 0, chat.id);
    applyRecToChat(chat, rec);
    schedulePublishDir();
    return chat;
  }
  function isAppFocused() {
    if (typeof document === 'undefined') return true;
    if (document.hidden) return false;
    if (typeof document.hasFocus === 'function' && !document.hasFocus()) return false;
    return true;
  }
  function receiveOnlineMessage(p) {
    if (!state.profile.loggedIn) return;
    var fromDigits = normalizePhone(p.from || p.fromDigits || '');
    if (!fromDigits) return;
    /* Заметка «Избранного» с другого устройства этого же аккаунта. */
    if (fromDigits === myDigits()) { if (p.action === 'note') receiveSelfNote(p); return; }
    if (isBlocked(fromDigits)) return;
    if (p.action === 'edit') { applyOnlineEdit(fromDigits, p); return; }
    if (p.action === 'delete') { applyOnlineDelete(fromDigits, p); return; }
    if (p.action === 'pollvote') { applyOnlinePollVote(fromDigits, p); return; }
    if (p.action && ['call', 'accept', 'decline', 'end', 'sdp', 'candidate', 'missed'].indexOf(p.action) !== -1) { callPeerEvent(p, fromDigits); return; }
    var stW = state.profile.settings || {};
    if (stW.writeMe === 'nobody') return;
    if (stW.writeMe === 'contacts' || stW.writeMe === 'favorites') { if (myContactDigits().indexOf(fromDigits) === -1) return; }
    var chat = ensureOnlineChat({ digits: fromDigits, phone: '+' + fromDigits, name: p.fromName, username: p.fromUsername, about: p.fromAbout || '', verified: !!p.fromVerified, dev: !!p.fromDev, hidePhone: !!p.fromHidePhone, hideUsername: !!p.fromHideUsername, hideAvatar: !!p.fromHideAvatar, hideAbout: !!p.fromHideAbout });
    if (!chat) return;
    /* Получение сообщения не означает, что человек сейчас в сети: присутствие — только по pres и свежести heartbeat. */
    chat.typing = false;
    if (NET.typTimers[chat.id]) { clearTimeout(NET.typTimers[chat.id]); NET.typTimers[chat.id] = null; }
    var active = isActive(chat.id) && isAppFocused() && !$('#chatView').hidden;
    if (p.type === 'sticker' && p.emoji) {
      var smsg = pushMessage(chat.id, { from: chat.id, type: 'sticker', emoji: p.emoji, time: p.time || Date.now(), read: active, online: true, netId: p.id });
      setPreview(chat.id, 'Стикер ' + p.emoji);
      if (!active) { chat.unread = (chat.unread || 0) + 1; playNotifySound(); notifyDesktop(chat, 'Стикер ' + p.emoji); }
      renderList();
      if (isActive(chat.id)) { renderHeader(); renderMessages(); if (active) sendAck(chat, smsg); }
      save();
      return;
    }
    if (p.type === 'poll' && p.poll) {
      var pl = { q: String(p.poll.q || 'Опрос'), options: (p.poll.options || []).map(function (t) { return { t: String(t || ''), votes: [] }; }) };
      var pmsg = pushMessage(chat.id, { from: chat.id, type: 'poll', poll: pl, time: p.time || Date.now(), read: active, online: true, netId: p.id });
      setPreview(chat.id, 'Опрос: ' + pl.q);
      if (!active) { chat.unread = (chat.unread || 0) + 1; playNotifySound(); notifyDesktop(chat, 'Опрос: ' + pl.q); }
      renderList();
      if (isActive(chat.id)) { renderHeader(); renderMessages(); if (active) sendAck(chat, pmsg); }
      save();
      return;
    }
    if (p.type === 'photo' || p.type === 'file' || p.type === 'voice') {
      var mmsg = pushMessage(chat.id, { from: chat.id, type: p.type, time: p.time || Date.now(), read: active, online: true, netId: p.id, file: p.file || '', caption: p.caption || '', size: p.size || 0, dur: p.dur || 0, text: p.caption || '' });
      var mprev = p.type === 'photo' ? ('Фото' + (p.caption ? '. ' + p.caption : '')) : (p.type === 'file' ? ('Файл · ' + (p.file || 'вложение')) : ('Голосовое сообщение · ' + fmtDur(p.dur || 0)));
      setPreview(chat.id, mprev);
      if (!active) { chat.unread = (chat.unread || 0) + 1; playNotifySound(); notifyDesktop(chat, mprev); }
      renderList();
      if (isActive(chat.id)) { renderHeader(); renderMessages(); if (active) sendAck(chat, mmsg); }
      save();
      return;
    }
    var body = p.type === 'text' ? String(p.text || '') : String(p.text || ('[' + (p.type || 'сообщение') + ']'));
    if (!body) return;
    var msg = pushMessage(chat.id, { from: chat.id, type: p.type === 'text' ? 'text' : (p.type || 'text'), text: body, time: p.time || Date.now(), read: active, online: true, netId: p.id });
    setPreview(chat.id, body);
    if (!active) { chat.unread = (chat.unread || 0) + 1; playNotifySound(); notifyDesktop(chat, body); }
    renderList();
    if (isActive(chat.id)) { renderHeader(); renderMessages(); if (active) sendAck(chat, msg); }
    save();
  }
  function sendAck(chat, msg) {
    if (!NET.connected || !NET.client || !msg || !msg.netId || !msg.online) return;
    var Sr = state.profile.settings || {};
    if (Sr.readReceipts === false) return;
    var d = normalizePhone(chat.phone);
    if (!d) return;
    var payload = { id: msg.netId, from: myDigits(), read: true, ts: Date.now() };
    try { NET.client.publish(NET_NS + 'ack/' + d + '/' + msg.netId, JSON.stringify(payload), { retain: true, qos: 0 }); } catch (e) {}
  }
  function markOnlineRead(netId) {
    var changed = false, act = null;
    state.order.forEach(function (id) {
      var c = getChat(id);
      if (!c) return;
      c.messages.forEach(function (mm) { if (mm.online && mm.netId === netId && mm.from === 'me' && !mm.read) { mm.read = true; changed = true; if (isActive(id)) act = id; } });
    });
    if (changed) { save(); if (act) renderMessages(); }
  }
  /* Надёжная отправка онлайн-событий: если соединение умерло (iOS свернул PWA и оборвал WebSocket),
     сообщение не теряется — оно встаёт в очередь и уходит сразу после переподключения. */
  function netSendJob(job) {
    if (!netHealthy()) {
      if (!job.queued) { job.queued = true; if (!NET.outbox) NET.outbox = []; NET.outbox.push(job); }
      if (!NET.connecting) netReconnectNow();
      return;
    }
    job.queued = false;
    try {
      NET.client.publish(NET_NS + job.topic, job.json, { retain: true, qos: 0 }, function (err) {
        if (err) { if (job.onFail) job.onFail(err); }
        else if (job.onOk) job.onOk();
      });
    } catch (e) { if (job.onFail) job.onFail(e); }
  }
  function flushNetOutbox() {
    if (!NET.outbox || !NET.outbox.length) return;
    var jobs = NET.outbox.splice(0, NET.outbox.length);
    for (var i = 0; i < jobs.length; i++) { jobs[i].queued = false; netSendJob(jobs[i]); }
  }
  function sendOnlineMessage(chat, m) {
    if (!chat || chat.type !== 'user' || !chat.phone || !m) return;
    var to = normalizePhone(chat.phone);
    if (!to) return;
    if (isBlocked(to)) { m.failed = true; toast('Пользователь заблокирован — сообщение не отправлено'); return; }
    var netId = 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    m.netId = netId; m.online = true; m.failed = false;
    var SP = state.profile;
    var visPhoneTo = fieldVisible('phone', to), visUserTo = fieldVisible('username', to), visAvaTo = fieldVisible('avatar', to), visAboutTo = fieldVisible('about', to);
    var payload = { id: netId, from: '+' + myDigits(), fromDigits: myDigits(), fromName: SP.name || 'Пользователь', fromUsername: visUserTo ? (SP.username || '') : '', fromAbout: visAboutTo ? (SP.about || '') : '', fromVerified: !!SP.verified, fromDev: !!SP.dev, fromHidePhone: !visPhoneTo, fromHideUsername: !visUserTo, fromHideAvatar: !visAvaTo, fromHideAbout: !visAboutTo, to: '+' + to, type: m.type || 'text', text: m.text || m.caption || '', time: m.time || Date.now() };
    if (m.type === 'photo') { payload.caption = m.caption || ''; payload.file = m.file || ''; }
    else if (m.type === 'file') { payload.file = m.file || ''; payload.size = m.size || 0; payload.caption = m.caption || ''; }
    else if (m.type === 'voice') { payload.file = m.file || ''; payload.dur = m.dur || 0; payload.size = m.size || 0; }
    var msgJson = JSON.stringify(payload);
    netSendJob({
      topic: 'in/' + to + '/' + netId,
      json: msgJson,
      onOk: function () { if (m.failed) { m.failed = false; try { renderList(); if (isActive(chat.id)) renderMessages(); } catch (e) {} } },
      onFail: function (err) {
        m.failed = true;
        try { console.error('[msg] publish failed:', err && err.message, 'size=' + msgJson.length); } catch (e) {}
        toast('Сообщение не отправилось' + (m.type === 'photo' ? ' — фото слишком большое для сети' : '') + ' — проверьте интернет');
        try { renderList(); if (isActive(chat.id)) renderMessages(); } catch (e) {}
      }
    });
  }
  /* «Избранное» синхронизируется между устройствами одного аккаунта: заметка уходит в собственный inbox и приходит на другие устройства. */
  function sendSelfNote(m) {
    if (!m) return;
    var my = myDigits();
    if (!my) return;
    var netId = m.netId || ('n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
    m.netId = netId; m.online = true;
    var payload = { id: netId, action: 'note', from: '+' + my, fromDigits: my, fromName: state.profile.name || 'Пользователь', type: m.type || 'text', text: m.text || m.caption || '', time: m.time || Date.now() };
    if (m.type === 'photo') { payload.caption = m.caption || ''; payload.file = m.file || ''; }
    else if (m.type === 'file') { payload.file = m.file || ''; payload.size = m.size || 0; payload.caption = m.caption || ''; }
    else if (m.type === 'voice') { payload.file = m.file || ''; payload.dur = m.dur || 0; payload.size = m.size || 0; }
    var noteJson = JSON.stringify(payload);
    netSendJob({
      topic: 'in/' + my + '/' + netId,
      json: noteJson,
      onFail: function (err) {
        try { console.error('[note] publish failed:', err && err.message, 'size=' + noteJson.length); } catch (e) {}
        toast('Заметка не отправилась на другие устройства' + (m.type === 'photo' ? ' — фото слишком большое для сети' : ''));
      }
    });
  }
  function receiveSelfNote(p) {
    var saved = getChat('saved');
    if (!saved || !p || !p.id) return;
    /* Своё же эхо (заметка уже добавлена при отправке) — пропускаем, дубликатов нет. */
    if (saved.messages.some(function (x) { return x.netId === p.id; })) return;
    var nm = { from: 'me', type: p.type || 'text', time: p.time || Date.now(), read: true, netId: p.id, selfNote: true, text: p.text || '' };
    if (p.type === 'photo') { nm.file = p.file || ''; nm.caption = p.caption || ''; }
    else if (p.type === 'file') { nm.file = p.file || ''; nm.size = p.size || 0; nm.caption = p.caption || ''; }
    else if (p.type === 'voice') { nm.file = p.file || ''; nm.dur = p.dur || 0; nm.size = p.size || 0; }
    pushMessage('saved', nm);
    var prev = p.type === 'photo' ? ('Фото' + (p.caption ? '. ' + p.caption : '')) : (p.type === 'voice' ? ('Голосовое сообщение · ' + fmtDur(p.dur || 0)) : (p.type === 'file' ? ('Файл · ' + (p.file || 'вложение')) : (p.text || '')));
    setPreview('saved', 'Вы: ' + prev);
    renderList();
    if (isActive('saved')) { renderMessages(); renderHeader(); }
    save();
  }
  function openPhoneChat(rec) {
    var d = normalizePhone(rec.digits || rec.phone || '');
    if (!d) return;
    if (d === myDigits()) { toast('Это ваш собственный номер'); return; }
    if (isBlocked(d)) { toast('Пользователь заблокирован. Разблокировать можно в «Настройки → Конфиденциальность».'); return; }
    var chat = ensureOnlineChat(rec);
    $('#searchInput').value = '';
    subscribeDir('');
    renderList();
    selectChat(chat.id);
    save();
  }
  function openContactChat(digits) {
    digits = normalizePhone(digits || '');
    var c = contactFind(digits);
    if (!c) return;
    if (isBlocked(digits)) { toast('Пользователь заблокирован'); return; }
    var chat = ensureOnlineChat({ digits: digits, phone: '+' + digits, name: c.name, username: c.username || '', about: c.about || '', verified: c.verified, dev: c.dev, avatar: c.avatar || makePeerAvatar(c.name), hidePhone: false, hideUsername: !c.username, hideAvatar: !!(c.avatar && c.avatar.base), hideAbout: !c.about });
    selectChat(chat.id);
  }
  function phoneQueryDigits(raw) {
    var t = String(raw || '').trim();
    if (!t || !/^[+\d][\d\s()\-]{4,}$/.test(t)) return '';
    var d = normalizePhone(t);
    return (d.length >= 5 && d.length <= 15) ? d : '';
  }
    function renderList(animate) {
    var rawQuery = ($('#searchInput').value || '').trim();
    var query = rawQuery.toLowerCase();
    var qUser = query.replace(/^@+/, '');
    var folder = state.session.folder || 'all';
    var phoneQuery = phoneQueryDigits(rawQuery);
    if (phoneQuery !== NET.dirQuery) subscribeDir(phoneQuery);
    var html = '';
    var visible = 0;
    sortedChats().forEach(function (c) {
      if (!folderMatch(c, folder)) return;
      if (c.archived) return;
      var m = lastMsg(c);
      var preview = previewFor(c);
      if (query) {
        var inName = c.name.toLowerCase().indexOf(query) !== -1;
        var inUsername = qUser && c.username && c.username.toLowerCase().indexOf(qUser) !== -1;
        var inMessages = c.messages.some(function (x) {
          return (x.text || '').toLowerCase().indexOf(query) !== -1 || (x.caption || '').toLowerCase().indexOf(query) !== -1;
        });
        if (!inName && !inUsername && !inMessages) {
          // заодно проверим кэш превью от бота
          if (preview.toLowerCase().indexOf(query) === -1) return;
        }
      }
      var idx = visible; visible++;
      var isGroupChat = c.type === 'group';
      var sender = (m && m.from === 'me' && preview.indexOf('Вы: ') !== 0) ? 'Вы: ' : '';
      var previewHtml = sender ? '<b>' + esc(sender) + '</b>' : '';
      if (c.draft) {
        previewHtml += '<span class="draft">Черновик:</span> ' + esc(c.draft);
      } else {
        previewHtml += esc(preview);
      }
      if (query && preview.length > 0) {
        previewHtml = highlightEsc(preview, query, sender ? '<b>' + esc(sender) + '</b>' : '');
      }
      var flags = '';
      if (c.muted) flags += '<svg viewBox="0 0 24 24"><path d="M5 9v6h4l5 4V5L9 9H5z"/><path d="m18 9 3 6M21 9l-3 6"/></svg>';
      if (c.pinned) flags += '<svg viewBox="0 0 24 24"><path d="M9 3h6l1 6 3 3-5 1-2 8-2-8-5-1 3-3z"/></svg>';
      html += '<button class="chat-item' + (isActive(c.id) ? ' active' : '') + '" data-chat="' + esc(c.id) + '" style="--i:' + idx + '">' +
        avatarHtml(c, 'ci-avatar') +
        '<span class="ci-main">' +
          '<span class="ci-top"><span class="ci-name">' + esc(c.name) + '</span>' + nameBadgesHtml(c) + (c.type === 'channel' ? '<span class="ci-verified" title="Канал">✓</span>' : '') + '</span>' +
          '<span class="ci-bottom"><span class="ci-preview">' + previewHtml + '</span></span>' +
        '</span>' +
        '<span class="ci-col"><span class="ci-time">' + (m ? fmtListTime(m.time) : '') + '</span>' +
          '<span class="ci-flags">' + flags + (c.unread > 0 ? '<span class="ci-unread">' + c.unread + '</span>' : '') + '</span>' +
        '</span>' +
      '</button>';
    });
    var pubHtml = '';
    if (query && qUser) {
      var existingUsernames = {};
      state.order.forEach(function (id) { var c = getChat(id); if (c && c.username) existingUsernames[c.username.toLowerCase()] = true; });
      var nameQ = query.replace(/^@+/, '');
      var matches = PUBLIC_DIR.filter(function (p) {
        if (existingUsernames[p.username.toLowerCase()]) return false;
        return p.username.toLowerCase().indexOf(qUser) !== -1 || p.name.toLowerCase().indexOf(nameQ) !== -1;
      }).slice(0, 8);
      if (matches.length) {
        var typeShort = { channel: 'канал', group: 'группа', user: 'пользователь', bot: 'бот' };
        pubHtml = '<div class="pub-sec-title">Глобальный поиск · @username</div>' + matches.map(function (p, i) {
          return '<button class="chat-item pub-item" data-pub="' + esc(p.username) + '" style="--i:' + i + '">' +
            avatarHtml({ avatar: makePeerAvatar(p.name), type: p.type, online: p.online }, 'ci-avatar') +
            '<span class="ci-main"><span class="ci-top"><span class="ci-name">' + esc(p.name) + '</span>' + (p.type === 'channel' ? '<span class="ci-verified" title="Канал">✓</span>' : '') + '</span>' +
            '<span class="ci-bottom"><span class="ci-preview">@' + esc(p.username) + ' · ' + esc(p.about || p.status || '') + '</span></span></span>' +
            '<span class="ci-col"><span class="ci-time"></span><span class="ci-flags"><span class="pub-type">' + typeShort[p.type] + '</span></span></span></button>';
        }).join('');
      }
      // Онлайн-поиск по @username: записи из индекса users/<username> в онлайн-сети
      var selfU = myDigits();
      var onlineUsers = [];
      Object.keys(NET.users).forEach(function (uk) {
        var r = NET.users[uk];
        if (!r || !r.digits || !r.username) return;
        if (existingUsernames[uk]) return;
        if (r.digits === selfU || isBlocked(r.digits)) return;
        if (!recProfileVisible(r, selfU)) return;
        if (uk.indexOf(qUser) !== 0 && String(r.name || '').toLowerCase().indexOf(nameQ) === -1) return;
        onlineUsers.push(r);
      });
      onlineUsers.sort(function (a, b) { return (b.dev ? 1 : 0) - (a.dev ? 1 : 0) || String(a.name || '').localeCompare(String(b.name || ''), 'ru'); });
      var usersHtml = '<div class="pub-sec-title">Поиск по @username</div>';
      if (onlineUsers.length) {
        usersHtml += onlineUsers.slice(0, 8).map(function (r, i) {
          var visA = recVisible(r, 'avatar', selfU), visAb = recVisible(r, 'about', selfU);
          var ava = visA ? ((r.avatar && r.avatar.letter) ? r.avatar : makePeerAvatar(r.name || ('@' + r.username))) : anonAvatar();
          return '<button class="chat-item pub-item" data-phone="' + esc(r.digits) + '" style="--i:' + i + '">' +
            avatarHtml({ avatar: ava, type: 'user', online: isPresOnline(r.digits) }, 'ci-avatar') +
            '<span class="ci-main"><span class="ci-top"><span class="ci-name">' + esc(r.name || ('@' + r.username)) + nameBadgesHtml(r) + '</span></span>' +
            '<span class="ci-bottom"><span class="ci-preview">@' + esc(r.username) + ((visAb && r.about) ? ' · ' + esc(r.about) : '') + ' · ' + esc(presLabel(r.digits)) + '</span></span></span>' +
            '<span class="ci-col"><span class="ci-time"></span><span class="ci-flags"><span class="pub-type">' + (isPresOnline(r.digits) ? 'в сети' : 'пользователь') + '</span></span></span></button>';
        }).join('');
      } else {
        usersHtml += '<div class="phone-wait">' + (NET.connected ? 'Ищем пользователя с @' + esc(qUser) + '… Если он зарегистрирован в Telegram You и открыл свой @username для всех — он появится здесь.' : 'Нужен интернет, чтобы искать людей по @username.') + '</div>';
      }
      pubHtml = usersHtml + pubHtml;
      // Онлайн-поиск каналов и групп по @username: индекс tyou/2/ch/# (созданные в Telegram You)
      var onlineChans = [];
      Object.keys(NET.ch || {}).forEach(function (ck) {
        var rc = NET.ch[ck];
        if (!rc || !rc.username || !rc.name) return;
        if (existingUsernames[ck]) return;
        if (ck.indexOf(qUser) === -1 && String(rc.name).toLowerCase().indexOf(nameQ) === -1) return;
        onlineChans.push(rc);
      });
      if (onlineChans.length) {
        onlineChans.sort(function (a, b) { return String(a.name).localeCompare(String(b.name), 'ru'); });
        var chHtml = '<div class="pub-sec-title">Каналы и группы · @username</div>' + onlineChans.slice(0, 8).map(function (rc, i) {
          return '<button class="chat-item pub-item" data-pub="' + esc(rc.username) + '" style="--i:' + i + '">' +
            avatarHtml({ avatar: makePeerAvatar(rc.name), type: rc.type, online: false }, 'ci-avatar') +
            '<span class="ci-main"><span class="ci-top"><span class="ci-name">' + esc(rc.name) + '</span>' + (rc.type === 'channel' ? '<span class="ci-verified" title="Канал">✓</span>' : '') + '</span>' +
            '<span class="ci-bottom"><span class="ci-preview">@' + esc(rc.username) + (rc.about ? ' · ' + esc(rc.about) : '') + '</span></span></span>' +
            '<span class="ci-col"><span class="ci-time"></span><span class="ci-flags"><span class="pub-type">' + (rc.type === 'channel' ? 'канал' : 'группа') + '</span></span></span></button>';
        }).join('');
        pubHtml = chHtml + pubHtml;
      }
    }
    if (phoneQuery) {
      var selfD = myDigits();
      var recs = [];
      Object.keys(NET.dir).forEach(function (dg) { var r = NET.dir[dg]; if (r && r.digits && r.digits.indexOf(phoneQuery) === 0 && dg !== selfD && !isBlocked(dg) && recProfileVisible(r, selfD)) recs.push(r); });
      var phHtml = '<div class="pub-sec-title">Поиск по номеру телефона</div>';
      if (recs.length) {
        phHtml += recs.slice(0, 8).map(function (r, i) {
          return '<button class="chat-item pub-item" data-phone="' + esc(r.digits) + '" style="--i:' + i + '">' +
            avatarHtml({ avatar: (recVisible(r, 'avatar', selfD) ? ((r.avatar && r.avatar.letter) ? r.avatar : makePeerAvatar(r.name || ('+' + r.digits))) : anonAvatar()), type: 'user', online: isPresOnline(r.digits) }, 'ci-avatar') +
            '<span class="ci-main"><span class="ci-top"><span class="ci-name">' + esc(r.name || ('+' + r.digits)) + nameBadgesHtml(r) + '</span></span>' +
            '<span class="ci-bottom"><span class="ci-preview">' + (recVisible(r, 'phone', selfD) ? esc(r.phone || ('+' + r.digits)) : 'номер скрыт') + ((recVisible(r, 'username', selfD) && r.username) ? ' · @' + esc(r.username) : '') + '</span></span></span>' +
            '<span class="ci-col"><span class="ci-time"></span><span class="ci-flags"><span class="pub-type">' + presLabel(r.digits) + '</span></span></span></button>';
        }).join('');
      } else {
        phHtml += '<div class="phone-wait">' + (NET.connected ? 'Ищем пользователя с номером +' + esc(phoneQuery) + '… Если он зарегистрирован в Telegram You и сейчас онлайн — он появится здесь.' : 'Нужен интернет, чтобы искать по номеру телефона.') + '</div>';
      }
      pubHtml = phHtml + pubHtml;
    }
    var contactsHtml = '';
    if (!query && folder === 'all' && state.profile.loggedIn && GLOBAL.contacts.length) {
      var haveChat = {};
      state.order.forEach(function (id) { var c = getChat(id); if (c && c.type === 'user' && c.phone) haveChat[normalizePhone(c.phone)] = true; });
      var listC = GLOBAL.contacts.filter(function (c) { return c.digits && !haveChat[c.digits] && !isBlocked(c.digits); });
      if (listC.length) {
        contactsHtml = '<div class="pub-sec-title">Контакты</div>' + listC.map(function (c, i) {
          return '<button class="chat-item contact-item" data-contact="' + esc(c.digits) + '" style="--i:' + i + '">' +
            avatarHtml({ avatar: c.avatar || makePeerAvatar(c.name), type: 'user', online: false }, 'ci-avatar') +
            '<span class="ci-main"><span class="ci-top"><span class="ci-name">' + esc(c.name) + nameBadgesHtml(c) + '</span></span>' +
            '<span class="ci-bottom"><span class="ci-preview">' + (c.username ? '@' + esc(c.username) + ' · ' : '') + '+' + esc(c.digits) + ' · нажмите, чтобы написать</span></span></span>' +
            '<span class="ci-col"><span class="ci-time"></span><span class="ci-flags"><span class="pub-type">контакт</span></span></span></button>';
        }).join('');
      }
    }
    var archivedHtml = '';
    if (!query && folder === 'all') {
      var archList = state.order.map(getChat).filter(function (c) { return c && c.archived; });
      if (archList.length) {
        archivedHtml = '<div class="pub-sec-title">Архив</div>' + archList.map(function (c, i) {
          var lm = lastMsg(c);
          return '<button class="chat-item" data-chat="' + esc(c.id) + '" style="--i:' + i + '">' +
            avatarHtml(c, 'ci-avatar') +
            '<span class="ci-main"><span class="ci-top"><span class="ci-name">' + esc(c.name) + '</span></span>' +
            '<span class="ci-bottom"><span class="ci-preview">' + esc(previewFor(c)) + '</span></span></span>' +
            '<span class="ci-col"><span class="ci-time">' + (lm ? fmtListTime(lm.time) : '') + '</span><span class="ci-flags">' + (c.unread > 0 ? '<span class="ci-unread">' + c.unread + '</span>' : '') + '</span></span></button>';
        }).join('');
      }
    }
    var msgHitsHtml = '';
    if (query.length >= 2) {
      var hits = [];
      state.order.forEach(function (id) {
        var hc = getChat(id);
        if (!hc || !hc.messages) return;
        hc.messages.forEach(function (hm) {
          if (hits.length >= 12) return;
          var htxt = hm.type === 'text' ? (hm.text || '') : (hm.caption || '');
          if (!htxt || htxt.toLowerCase().indexOf(query) === -1) return;
          hits.push({ chat: hc, m: hm, txt: htxt });
        });
      });
      if (hits.length) {
        msgHitsHtml = '<div class="pub-sec-title">Сообщения</div>' + hits.map(function (h, i) {
          var who = h.m.from === 'me' ? 'Вы' : ((h.chat.type === 'group' || h.chat.type === 'channel') ? senderOf(h.m.from, h.chat) : h.chat.name);
          return '<button class="chat-item msg-hit" data-chat="' + esc(h.chat.id) + '" data-msg-id="' + esc(h.m.id) + '" style="--i:' + i + '">' +
            avatarHtml(h.chat, 'ci-avatar') +
            '<span class="ci-main"><span class="ci-top"><span class="ci-name">' + esc(h.chat.name) + '</span></span>' +
            '<span class="ci-bottom"><span class="ci-preview">' + esc(who) + ': ' + highlightEsc(h.txt.slice(0, 120), query, '') + '</span></span></span>' +
            '<span class="ci-col"><span class="ci-time">' + fmtListTime(h.m.time) + '</span></span></button>';
        }).join('');
      }
    }
    if (!visible && !pubHtml && !contactsHtml && !archivedHtml && !msgHitsHtml) {
      html = '<div style="padding:26px 14px;text-align:center;color:var(--plum-2);font-size:13.5px;line-height:1.5">' +
        (query ? 'Ничего не найдено. Попробуйте другой запрос.' : 'В этой папке пока пусто.') + '</div>';
    }
    html += contactsHtml + pubHtml + archivedHtml + msgHitsHtml;
    var prevScroll = listEl.scrollTop;
    listEl.classList.toggle('no-anim', !animate);
    listEl.innerHTML = html;
    listEl.scrollTop = prevScroll;

    var total = totalUnread();
    var b = $('#badgeChats');
    b.hidden = total === 0;
    b.textContent = total > 99 ? '99+' : total;
    document.title = total ? 'Telegram You (' + total + ') — твой мессенджер' : 'Telegram You — твой мессенджер';

    renderSideFoot();
  }

  function highlightEsc(text, query, prefix) {
    var idx = text.toLowerCase().indexOf(query);
    if (idx === -1) return (prefix || '') + esc(text);
    return (prefix || '') + esc(text.slice(0, idx)) + '<b>' + esc(text.slice(idx, idx + query.length)) + '</b>' + esc(text.slice(idx + query.length));
  }

  /* ---------- Рендер: сообщения ---------- */
  var msgEl = $('#messages');

  function fmtText(raw) {
    var s = esc(raw || '');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    s = s.replace(/~~([^~]+)~~/g, '<s>$1</s>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<i>$2</i>');
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
    return s;
  }
  /* Одна галочка — сообщение отправлено, собеседник его ещё не прочитал.
     Две галочки — собеседник действительно открыл чат, и пришло подтверждение прочтения. */
  function checkSvg(read) {
    if (read) return '<svg viewBox="0 0 24 24" class="read" role="img" aria-label="Прочитано"><title>Прочитано</title><path d="M3 12.5 7 16.5 13 9.5"/><path d="M11 12.5 15 16.5 21 9.5"/></svg>';
    return '<svg viewBox="0 0 24 24" class="sent" role="img" aria-label="Отправлено"><title>Отправлено</title><path d="M4 12.5 8.5 17 19.5 7.5"/></svg>';
  }
  function senderOf(from, chat) {
    if (from === 'anya') return 'Аня Соколова';
    if (from === 'dmitry') return 'Дмитрий Орлов';
    if (from === 'marina') return 'Марина Ким';
    if (from === 'aero') return 'YouBot';
    return chat.name;
  }
  function visiblePeerOf(from, chat) {
    if (from === 'anya') return { letter: 'А', color: 'berry', photo: 'assets/avatar-anya.svg' };
    if (from === 'dmitry') return { letter: 'Д', color: 'aqua' };
    if (from === 'marina') return { letter: 'М', color: 'grape' };
    if (from === 'aero') return { letter: 'A', color: 'sky' };
    return chat.avatar || av('?', 'sky');
  }
  function voiceBarsHtml(seed) {
    var html = '';
    for (var i = 0; i < 26; i++) {
      var h = 5 + Math.abs(Math.sin(seed * 1.7 + i * 0.62) * Math.cos(i * 0.31 + seed)) * 18;
      html += '<i style="height:' + h.toFixed(1) + 'px"></i>';
    }
    return html;
  }

  function messageHtml(chat, m, prev, isFirstInGroup) {
    /* Системные отметки звонков (отклонён, завершён, пропущен) — полупрозрачный текст по центру, без облака сообщения. */
    if (m.systemCall) {
      var callHtml = '';
      if (dayKey(m.time) !== (prev ? dayKey(prev.time) : -1)) callHtml += '<div class="day-sep">' + fmtDay(m.time) + '</div>';
      callHtml += '<div class="call-log">' + esc(m.text || '') + '</div>';
      return callHtml;
    }
    var mine = m.from === 'me';
    var peer = mine ? state.profile : (chat.avatar || av('?', GRADS.sky));
    var name = mine ? state.profile.name : chat.name;
    var grouped = prev && prev.from === m.from && m.time - prev.time < 240000 && dayKey(prev.time) === dayKey(m.time);
    var html = '';
    if (dayKey(m.time) !== (prev ? dayKey(prev.time) : -1)) {
      html += '<div class="day-sep">' + fmtDay(m.time) + '</div>';
    }
    html += '<div class="msg ' + (mine ? 'out' : 'in') + (grouped ? ' grouped' : '') + '" data-msg="' + esc(m.id) + '">';
    if (!mine) {
      var groupSender = chat.type === 'group' || chat.type === 'channel' ? senderOf(m.from, chat) : null;
      var avPeer = groupSender ? visiblePeerOf(m.from, chat) : peer;
      html += '<div class="avatar">' + (avPeer.photo ? '<img src="' + esc(avPeer.photo) + '" alt="">'
        : badgeSvg(avPeer.letter, avPeer.color)) + '</div>';
    }
    html += '<div class="bubble">';
    if (m.fwd) {
      var f = m.fwd;
      if (f.hidden) {
        html += '<div class="fwd-head hidden">↪ Переслано · отправитель скрыт</div>';
      } else {
        var fkey = f.self ? '__self__' : (f.chatId || f.name || '');
        html += '<button type="button" class="fwd-head fwd-link" data-fwd-profile="' + esc(fkey) + '">↪ Переслано от <b>' + esc(f.name || 'Пользователь') + '</b></button>';
      }
    }
    if (!mine && !grouped && (chat.type === 'group' || chat.type === 'channel')) {
      html += '<div class="b-name">' + esc(senderOf(m.from, chat)) + '</div>';
    }
    if (m.replyTo) {
      var ref = chat.messages.filter(function (x) { return x.id === m.replyTo; })[0];
      if (ref) {
        var refAuthor = ref.from === 'me' ? (state.profile.name || 'Вы') : ((chat.type === 'group' || chat.type === 'channel') ? senderOf(ref.from, chat) : chat.name);
        var refText = ref.text || ref.caption || (ref.type === 'sticker' ? 'Стикер ' + ref.emoji : ref.type === 'photo' ? 'Фото' : ref.type === 'voice' ? 'Голосовое сообщение' : ref.type === 'file' ? 'Файл · ' + ref.file : 'Сообщение');
        html += '<div class="b-reply"><b>' + esc(refAuthor) + '</b><span>' + esc(String(refText).slice(0, 140)) + '</span></div>';
      } else {
        html += '<div class="b-reply"><span>Сообщение удалено</span></div>';
      }
    }
    if (m.type === 'photo') {
      if (m.file) html += '<div class="b-photo"><img src="' + esc(m.file) + '" alt="Фото"></div>';
      else html += '<div class="b-photo-missing">Фото не передалось на это устройство — файл не дошёл с другого устройства</div>';
      if (m.caption) html += '<div class="b-text">' + fmtText(m.caption) + '</div>';
    } else if (m.type === 'file') {
      var ext = (m.file || '').split('.').pop().toUpperCase().slice(0, 4) || 'FILE';
      html += '<div class="b-file"><div class="b-file-ico">' + esc(ext) + '</div><div><div class="b-file-name">' + esc(m.file) + '</div><div class="b-file-size">' + fmtSize(m.size || 0) + ' · нажмите, чтобы скачать</div></div></div>';
      if (m.caption) html += '<div class="b-text">' + fmtText(m.caption) + '</div>';
    } else if (m.type === 'poll' && m.poll) {
      var poll = m.poll, totalVotes = 0;
      poll.options.forEach(function (o) { totalVotes += (o.votes || []).length; });
      var myVoter = state.profile.loggedIn ? myDigits() : 'me';
      html += '<div class="b-text"><b>' + esc(poll.q) + '</b></div><div class="poll-box">' + poll.options.map(function (o, pi) {
        var cnt = (o.votes || []).length;
        var pct = totalVotes ? Math.round(cnt * 100 / totalVotes) : 0;
        var voted = (o.votes || []).indexOf(myVoter) !== -1;
        return '<button type="button" class="poll-opt' + (voted ? ' voted' : '') + '" data-poll-msg="' + esc(m.id) + '" data-poll-opt="' + pi + '">' + esc(o.t) + ' — ' + pct + '% (' + cnt + ')</button>';
      }).join('') + '<div class="poll-total">' + (totalVotes ? 'Голосов: ' + totalVotes : 'Голосов пока нет') + '</div></div>';
    } else if (m.type === 'sticker') {
      html += '<div class="b-sticker">' + esc(m.emoji) + '</div>';
    } else if (m.type === 'voice') {
      var playing = state.playing === m.id;
      html += '<div class="voice' + (playing ? ' big' : '') + '" data-voice="' + esc(m.id) + '">' +
        '<button class="voice-play" aria-label="' + (playing ? 'Пауза' : 'Воспроизвести') + '">' + (playing ? '<svg viewBox="0 0 24 24"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>') + '</button>' +
        '<div class="voice-bars">' + voiceBarsHtml(m.dur || 3) + '</div>' +
        '<div class="voice-progress"><i style="width:' + (playing ? '100%' : '0%') + '"></i></div>' +
        '<span class="voice-dur">' + fmtDur(m.dur || 0) + '</span></div>';
    } else {
      html += '<div class="b-text">' + fmtText(m.text || '') + '</div>';
    }
    if (m.reactions && Object.keys(m.reactions).length) {
      var rHtml = '';
      Object.keys(m.reactions).forEach(function (emo) {
        var arr = m.reactions[emo] || [];
        if (!arr.length) return;
        rHtml += '<button type="button" class="react-chip' + (arr.indexOf('me') !== -1 ? ' mine' : '') + '" data-react-msg="' + esc(m.id) + '" data-emoji="' + esc(emo) + '">' + emo + '<span>' + arr.length + '</span></button>';
      });
      if (rHtml) html += '<div class="b-reacts">' + rHtml + '</div>';
    }
    if (m.type !== 'sticker') {
      var onlineUserChat = chat.type === 'user' && !!chat.phone && !m.failed;
      html += '<div class="b-meta"><span>' + fmtTime(m.time) + '</span>' + (mine && onlineUserChat ? checkSvg(m.read) : '') + '</div>';
    }
    html += '</div></div>';
    return html;
  }

  function renderMessages(scrollToEnd) {
    var chat = activeChat();
    if (!chat) return;
    var swim = $('#messages');
    var prev = null, html = '';
    chat.messages.forEach(function (m) {
      html += messageHtml(chat, m, prev, false);
      prev = m;
    });
    if (!chat.messages.length) {
      html = '<div class="sys-msg">Здесь пока пусто. Напишите первое сообщение — оно сохранится на этом компьютере.</div>';
    }
    var keepScroll = swim.scrollTop;
    swim.innerHTML = html;
    applyChatSearch();
    if (scrollToEnd !== false) swim.scrollTop = swim.scrollHeight; else swim.scrollTop = keepScroll;
    renderPinBanner();
  }

  function applyChatSearch() {
    var box = $('#chatSearch');
    if (box.hidden) { $('#chatSearchCount').textContent = ''; return; }
    var q = ($('#chatSearchInput').value || '').trim().toLowerCase();
    var nodes = msgEl.querySelectorAll('.msg');
    var found = 0;
    Array.prototype.forEach.call(nodes, function (n) {
      var hit = q && n.textContent.toLowerCase().indexOf(q) !== -1;
      n.style.opacity = q ? (hit ? '1' : '0.25') : '1';
      if (hit) found++;
    });
    $('#chatSearchCount').textContent = q ? (found ? 'Найдено: ' + found : 'Нет совпадений') : '';
  }

  /* ---------- Рендер: заголовок чата ---------- */
  function verifiedSvg() {
    return '<svg class="v-badge" viewBox="0 0 24 24" aria-label="Подтверждённый аккаунт"><path d="M12 1.8l2.6 2 3.3-.2 1 3.1 2.8 1.8-1 3.2 1 3.2-2.8 1.8-1 3.1-3.3-.2-2.6 2-2.6-2-3.3.2-1-3.1L2.3 15l1-3.2-1-3.2 2.8-1.8 1-3.1 3.3.2z" fill="#7B3FB8"/><path d="M8 12.4l2.6 2.6L16 9.6" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  function devBadgeHtml() {
    return '<span class="dev-badge" title="Разработчик Telegram You" aria-label="Разработчик Telegram You"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 6 3.5 12l5 6M15.5 6l5 6-5 6M13.5 4l-3 16"/></svg></span>';
  }
  /* Галочка и знак разработчика выдаются только владельцу @bluedibless. */
  function isOwnerUsername(uname) {
    var u = sanitizeUsername(uname || '');
    if (!u) return false;
    return OWNER_USERNAMES.indexOf(u) !== -1;
  }
  function isOwnerRecord(o) {
    if (!o) return false;
    return isOwnerUsername(o.username);
  }
  function nameBadgesHtml(o) {
    o = o || {};
    if (!isOwnerRecord(o)) return '';
    var h = '';
    if (o.verified) h += verifiedSvg();
    if (o.dev) h += devBadgeHtml();
    return h ? '<span class="name-badges">' + h + '</span>' : '';
  }
  function anonAvatar() { return { letter: '', color: 'berry', photo: '', base: true }; }

  function renderHeader() {
    var chat = activeChat();
    if (!chat) return;
    $('#headAvatar').outerHTML = avatarHtml(chat, 'avatar-44').replace('class="avatar avatar-44"', 'class="avatar avatar-44" id="headAvatar"');
    $('#headName').innerHTML = esc(chat.name) + nameBadgesHtml(chat);
    var st = $('#headStatus');
    st.textContent = chat.typing ? 'печатает…' : (chat.type === 'user' && chat.online ? 'в сети' : chat.status || '');
    st.className = 'chat-status' + ((chat.type === 'user' && chat.online) ? ' online' : '');
    var bcall = $('#btnCall');
    if (bcall) bcall.style.display = (chat.type === 'user' && chat.phone) ? '' : 'none';
    $('#btnPinned').classList.toggle('on', !!chat.pinned);
    $('#btnMute').classList.toggle('on', !!chat.muted);
    $('#composer').hidden = false;
    $('#msgInput').placeholder = chat.type === 'saved' ? 'Заметка для себя…' : (chat.type === 'bot' ? 'Спросите бота…' : (chat.type === 'service' ? 'Уведомления Telegram You…' : 'Написать сообщение…'));
  }

  /* ---------- Рендер: панель информации ---------- */
  /* Удалить чат или канал может только тот, кто его создал (создатель помечается при создании). */
  function isChatOwner(chat) {
    if (!chat || (chat.type !== 'group' && chat.type !== 'channel')) return false;
    if (!chat.createdBy) return true; // старые локальные чаты созданы этим же аккаунтом
    return chat.createdBy === (myDigits() || 'me');
  }
  function renderInfo() {
    var chat = activeChat();
    var panel = $('#infoPanel');
    var frame = $('#appFrame');
    if (!ui.infoOpen || !chat) {
      panel.hidden = true;
      frame.classList.remove('with-info');
      return;
    }
    panel.hidden = false;
    frame.classList.add('with-info');
    var typeLabel = { user: 'Личный чат', group: 'Групповой чат', channel: 'Канал', bot: 'Официальный бот', service: 'Официальный сервис', saved: 'Избранное' }[chat.type] || 'Чат';
    var html = '<div class="info-head">' + avatarHtml(chat, 'avatar-96') +
      '<div class="info-name">' + esc(chat.name) + nameBadgesHtml(chat) + '</div>' +
      '<div class="info-sub">' + esc(chat.status || '') + '</div>' +
      (chat.type === 'user' && chat.online ? '<div class="info-status">● в сети</div>' : '') +
      '</div>';
    html += '<div class="info-sec"><h4>О чате</h4>' +
      '<div class="info-row"><span>Тип</span><span>' + esc(typeLabel) + '</span></div>' +
      (chat.username ? '<div class="info-row"><span>Имя пользователя</span><span>@' + esc(chat.username) + '</span></div>' : '') +
      '<div class="info-row"><span>Сообщений</span><span>' + chat.messages.length + '</span></div>' +
      '<div class="info-row"><span>Уведомления</span><span>' + (chat.muted ? 'выключены' : 'включены') + '</span></div>' +
      '<div class="info-row"><span>Закреплён</span><span>' + (chat.pinned ? 'да' : 'нет') + '</span></div>' +
      '</div>';
    if (chat.members && chat.members.length) {
      html += '<div class="info-sec"><h4>Участники</h4><div class="info-members">' + chat.members.map(function (n) {
        return '<div class="info-member" data-member="' + esc(n) + '" role="button" tabindex="0">' + avatarHtml(memberAvatar(n), '') + '<span>' + esc(n) + '</span></div>';
      }).join('') + '</div></div>';
    }
    html += '<div class="info-sec"><h4>Действия</h4><div class="info-actions">' +
      '<button class="btn sm block ghost" data-info-act="mute">' + (chat.muted ? 'Включить уведомления' : 'Отключить уведомления') + '</button>' +
      '<button class="btn sm block ghost" data-info-act="pin">' + (chat.pinned ? 'Открепить чат' : 'Закрепить чат') + '</button>' +
      ((chat.type === 'user' && chat.phone) ? '<button class="btn sm block green" data-info-act="call">Аудиозвонок</button>' : '') +
      '<button class="btn sm block ghost" data-info-act="archive">' + (chat.archived ? 'Вернуть из архива' : 'Архивировать чат') + '</button>' +
      '<button class="btn sm block ghost" data-info-act="export">Экспорт переписки</button>' +
      '<button class="btn sm block danger" data-info-act="clear">Очистить историю</button>' +
      (isChatOwner(chat) ? '<button class="btn sm block danger" data-info-act="delete">' + (chat.type === 'channel' ? 'Удалить канал' : 'Удалить чат') + '</button>' : '') +
      '</div></div>';
    panel.innerHTML = html;
  }

  /* ---------- Переходы между вкладками и чатами ---------- */
  var NAV_ORDER = { chats: 0, saved: 1, weather: 2, settings: 3 };
  function navDir(from, to) {
    var a = NAV_ORDER[from], b = NAV_ORDER[to];
    if (a == null || b == null || a === b) return 'right';
    return b > a ? 'right' : 'left';
  }
  function playView(el, dir) {
    if (!el) return;
    el.classList.remove('view-anim');
    el.setAttribute('data-dir', dir || 'right');
    void el.offsetWidth;
    el.classList.add('view-anim');
  }

  /* ---------- Выбор чата ---------- */
  function markIncomingRead(chat) {
    if (!chat || chat.type !== 'user' || !chat.phone) return false;
    var changed = false;
    chat.messages.forEach(function (mm) { if (mm.online && mm.from === chat.id && !mm.read) { mm.read = true; sendAck(chat, mm); changed = true; } });
    return changed;
  }
  function ackActiveChatIfFocused() {
    if (!isAppFocused()) return;
    var chat = activeChat();
    if (!chat || chat.type !== 'user' || !chat.phone || $('#chatView').hidden) return;
    var changed = markIncomingRead(chat);
    if (chat.unread) { chat.unread = 0; changed = true; }
    if (changed) { save(); renderMessages(false); renderList(); }
  }
  function selectChat(id, opts) {
    if (!getChat(id)) return;
    var prevId = state.session.selectedId;
    state.session.selectedId = id;
    state.session.nav = (id === 'saved') ? 'saved' : 'chats';
    var chat = getChat(id);
    if (prevId !== id) { stopVoice(); if (recState && recState.recorder) finishVoiceRecording(true); clearPendingAttach(); }
    ui.editingMsgId = null;
    ui.replyTo = null;
    renderReplyBar();
    $('#noChat').hidden = true;
    $('#chatView').hidden = false;
    $('#appFrame').classList.add('chat-open');
    $('#chatSearch').hidden = true;
    $('#cityView').hidden = true;
    $('#settingsView').hidden = true;
    $('#composer').hidden = false;
    var input = $('#msgInput');
    input.value = chat.draft || '';
    autosize();
    setActiveNav(id === 'saved' ? 'saved' : 'chats');
    /* Отчёт о прочтении отправляем только если окно реально в фокусе (пользователь видит чат),
       а не при фоновом восстановлении чата или в свёрнутом окне. */
    var viewing = isAppFocused();
    if (viewing) {
      chat.unread = 0;
      markIncomingRead(chat);
    }
    renderList();
    renderHeader();
    renderMessages();
    renderInfo();
    var view = $('#chatView');
    var order = sortedChats().map(function (c) { return c.id; });
    var dir = 'right';
    if (prevId && prevId !== id) {
      var a = order.indexOf(prevId), b = order.indexOf(id);
      if (a !== -1 && b !== -1 && b < a) dir = 'left';
    }
    playView(view, dir);
    save();
    if (!opts || !opts.keepFocus) setTimeout(function () { input.focus(); }, 0);
  }

  function closeChatView() {
    $('#appFrame').classList.remove('chat-open');
  }

  function setActiveNav(nav) {
    Array.prototype.forEach.call(document.querySelectorAll('.rail-btn[data-nav]'), function (b) {
      b.classList.toggle('active', b.getAttribute('data-nav') === nav);
    });
  }

  /* ---------- Отправка и боты ---------- */
  function pushMessage(chatId, m) {
    var chat = getChat(chatId);
    if (!chat) return null;
    if (!m.time) m.time = Date.now();
    m.id = m.id || ('m' + (++state.counters.msg));
    if (m.from === 'me' && m.read === undefined) m.read = false;
    chat.messages.push(m);
    return m;
  }

  function sendText(rawText) {
    var chat = activeChat();
    if (!chat) return;
    var text = (rawText != null ? rawText : $('#msgInput').value).replace(/\s+$/, '');
    if (pendingAttach && !ui.editingMsgId) { sendPendingAttach(chat, text); return; }
    if (!text) return;
    var pollMatch = /^\/(?:poll|опрос)\s+(.+)$/i.exec(text);
    if (pollMatch && chat.type !== 'service') { createPollMessage(chat, pollMatch[1]); return; }
    if (ui.editingMsgId) {
      var edit = chat.messages.filter(function (x) { return x.id === ui.editingMsgId; })[0];
      if (edit) { edit.text = text + ' (изменено)'; edit.edited = true; sendOnlineEdit(chat, edit, text); }
      ui.editingMsgId = null;
      $('#msgInput').value = '';
      autosize();
      renderMessages();
      renderList();
      save();
      return;
    }
    var replyId = ui.replyTo;
    var outMsg = pushMessage(chat.id, { from: 'me', type: 'text', text: text, replyTo: replyId || undefined });
    chat.draft = '';
    ui.replyTo = null;
    renderReplyBar();
    $('#msgInput').value = '';
    autosize();
    hideQuickPopup();
    setPreview(chat.id, 'Вы: ' + text);
    renderList();
    renderMessages();
    renderHeader();
    save();
    if (chat.type === 'user' && chat.phone) { sendOnlineMessage(chat, outMsg); sendTyping(chat, false); }
    else if (chat.id === 'saved') sendSelfNote(outMsg);
    else if (chat.type === 'bot') botRespond(chat, text);
    else if (chat.type === 'user' && chat.id !== 'saved') maybeReply(chat, text);
  }

  /* ---------- Живые, неоднотипные ответы YouBot и собеседников ---------- */
  var answerDecks = {};
  function pickAnswer(key, list) {
    if (!list || !list.length) return '';
    var deck = answerDecks[key];
    if (!deck || !deck.length) {
      deck = list.slice();
      for (var i = deck.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var tmp = deck[i]; deck[i] = deck[j]; deck[j] = tmp;
      }
      var last = answerDecks[key + ':last'];
      if (deck.length > 1 && deck[deck.length - 1] === last) {
        var sw = deck[0]; deck[0] = deck[deck.length - 1]; deck[deck.length - 1] = sw;
      }
      answerDecks[key] = deck;
    }
    var out = deck.pop();
    answerDecks[key + ':last'] = out;
    return out;
  }
  function greetingWord() {
    var h = new Date().getHours();
    if (h < 5) return 'Доброй ночи';
    if (h < 12) return 'Доброе утро';
    if (h < 18) return 'Добрый день';
    return 'Добрый вечер';
  }
  function youName() {
    return (state.profile && state.profile.name) ? state.profile.name : '';
  }
  function matchAny(t, words) {
    for (var i = 0; i < words.length; i++) if (t.indexOf(words[i]) !== -1) return true;
    return false;
  }

  var BOT_FOLLOWUPS = {
    greet: ['Чем займёмся?', 'Как прошёл день?', 'Есть вопрос? Спрашивай 🙂', 'Могу подсказать время или бросить кубик 😉'],
    fallback: ['Расскажи ещё 🙂', 'А что дальше?', 'Продолжай, мне интересно.', 'Кстати, могу посчитать пример или бросить кубик.', 'А ты как к этому относишься?'],
    idea: ['Можно взять на заметку ✨', 'Подошло?', 'Если нет — попроси ещё, у меня есть запас 🙂'],
    calc: ['Проверить ещё что-нибудь?', 'Нужен ещё расчёт?', 'Если что — я быстро считаю 🙂'],
    weather: ['Загляни в вкладку с облачком слева 🙂']
  };

  function botRespond(chat, text) {
    var raw = text.trim();
    var t = raw.toLowerCase();
    var name = youName();
    var reply = '';
    var key = '';
    var calc = t.replace(',', '.');
    var m2 = calc.match(/^(-?\d+(?:\.\d+)?)\s*([+\-*/])\s*(-?\d+(?:\.\d+)?)$/);
    var pct = calc.match(/^(\d+(?:\.\d+)?)\s*%\s*от\s*(\d+(?:\.\d+)?)$/);

    if (!t) {
      key = 'empty';
      reply = pickAnswer(key, [
        'Ты прислал пустое сообщение 🙂 Напиши что-нибудь — я отвечу.',
        'Молчание — тоже ответ, но давай поговорим 🙂'
      ]);
    } else if (t === '/start' || t === 'hi' || t === 'hello' || matchAny(t, ['привет', 'здравств', 'добрый день', 'доброе утро', 'добрый вечер', 'добрая ночь', 'хай', 'салют'])) {
      key = 'greet';
      reply = pickAnswer(key, [
        greetingWord() + (name ? ', ' + name : '') + '! Я **YouBot**, на связи 24/7. Что обсудим?',
        'Привет' + (name ? ', ' + name : '') + '! Рад тебя видеть 👋 Напиши «/help», если хочешь список моих умений.',
        'Салют! YouBot на проводе. Могу посчитать, подсказать время или просто поболтать.',
        greetingWord() + '! Как настроение? Жми «/help» или просто пиши, что на душе.',
        'О, привет! Я уже здесь 🙂 Чем помочь?'
      ]);
    } else if (t === '/help' || t === 'help' || matchAny(t, ['помощь', 'что ты умеешь', 'команды', 'что умеешь'])) {
      key = 'help';
      reply = pickAnswer(key, [
        'Вот что я умею:\n• «/time» — точное время\n• «/echo текст» — повторить за тобой\n• «/roll» — бросить кубик (можно «/roll 20»)\n• «/idea» — идея дня\n• считаю примеры: «2+2», «15% от 200»\nИ да, я умею просто болтать 🙂',
        'Мои команды: /time, /echo, /roll, /idea. Плюс калькулятор: напиши «12*8» или «20% от 500». Ещё спрашивай что угодно — отвечу как смогу!',
        'Я небольшой, но полезный: показываю время (/time), бросаю кубик (/roll), придумываю идею дня (/idea), повторяю текст (/echo) и считаю примеры. Что попробуем?'
      ]);
    } else if (t === '/time' || matchAny(t, ['который час', 'сколько времени', 'время'])) {
      var d = new Date();
      key = 'time';
      reply = pickAnswer(key, [
        'Сейчас ' + fmtTime(d.getTime()) + ', ' + fmtDay(d.getTime()).toLowerCase() + '.',
        'На часах **' + fmtTime(d.getTime()) + '** (' + fmtDay(d.getTime()).toLowerCase() + '). ' + rand(['Самое время для короткого перерыва ☕', 'Не забудь размяться 🙂', 'Как быстро летит время!']),
        'Точное время: **' + fmtTime(d.getTime()) + '**, ' + fmtDay(d.getTime()).toLowerCase() + '.'
      ]);
    } else if (t.indexOf('/echo ') === 0) {
      var echo = raw.slice(6).trim();
      key = 'echo';
      reply = pickAnswer(key, echo ? [
        echo,
        'Ты сказал: «' + echo + '»',
        echo + ' 🫡',
        'Повторяю: ' + echo
      ] : ['Напиши: /echo текст']);
    } else if (t === '/echo') {
      reply = pickAnswer('echoempty', ['Формат: /echo любой текст', 'Напиши: /echo текст — и я повторю его за тобой.']);
    } else if (t === '/roll' || matchAny(t, ['кубик', 'кость', 'брось'])) {
      var sides = 6, mm = t.match(/(\d+)/);
      if (mm) { var sidesN = parseInt(mm[1], 10); if (sidesN >= 2 && sidesN <= 1000) sides = sidesN; }
      var r = Math.floor(Math.random() * sides) + 1;
      key = 'roll';
      reply = pickAnswer(key, [
        '🎲 Выпало **' + r + '** из ' + sides + '.',
        'Кубик брошен: **' + r + '** (из ' + sides + ').',
        'Результат: **' + r + '**. ' + (r === sides ? 'Максимум! 🔥' : (r === 1 ? 'Минимум, но редкий — сойдёт 😄' : 'Неплохо!')),
        '🎲 **' + r + '** из ' + sides + '. Что дальше?'
      ]);
    } else if (t === '/idea' || matchAny(t, ['идея', 'придумай', 'вдохнови'])) {
      key = 'idea';
      reply = pickAnswer(key, [
        'Идея дня: выключи уведомления на час и почитай книгу 📖',
        'А что если сегодня сделать фото неба — оно сегодня красивое 📸',
        'Идея: напиши старому другу, который «давно не заходил» ✍️',
        'Попробуй выучить 5 новых слов на другом языке — это быстро 🗣️',
        'Идея дня: проверь, не забыл ли ты попить воды 💧',
        'Может, устроить короткую прогулку без телефона? 15 минут хватит 🚶',
        'Идея: разбери одну полку или папку с файлами — и сразу станет легче ✨',
        'Придумай одну маленькую задачу, которую закроешь за 10 минут. Начни с неё ✅',
        'А давай сегодня без соцсетей хотя бы час — интересно, что всплывёт в голове 🙂'
      ]);
    } else if (m2) {
      var a = parseFloat(m2[1]), b = parseFloat(m2[3]), res;
      if (m2[2] === '+') res = a + b;
      if (m2[2] === '-') res = a - b;
      if (m2[2] === '*') res = a * b;
      if (m2[2] === '/') {
        if (b === 0) reply = pickAnswer('div0', ['На ноль делить нельзя — даже мне 🙂', 'Ой, на ноль делить не получится 🙂', 'Деление на ноль: вселенная говорит «нет» 😄']);
        else res = a / b;
      }
      if (res !== undefined && !isNaN(res)) {
        key = 'calc';
        var val = +res.toFixed(6);
        reply = pickAnswer(key, [
          'Получается **' + val + '**.',
          'Итого: **' + val + '**.',
          '**' + val + '** — если считать точно.',
          'Легко: **' + val + '** 🙂'
        ]);
      }
    } else if (pct) {
      key = 'calc';
      var pv = +((parseFloat(pct[1]) / 100) * parseFloat(pct[2])).toFixed(4);
      reply = pickAnswer(key, [
        'Это **' + pv + '**.',
        'Посчитал: **' + pv + '**.',
        pct[1] + '% от ' + pct[2] + ' — это **' + pv + '**.'
      ]);
    } else if (matchAny(t, ['спасибо', 'благодар', 'спс', 'thank'])) {
      key = 'thanks';
      reply = pickAnswer(key, ['Да не за что! 🙌', 'Пожалуйста! Обращайся ещё.', 'Всегда рад помочь 😊', 'Не за что — для этого я и есть.']);
    } else if (matchAny(t, ['пока', 'до свидан', 'прощай', 'увидимся', 'спокойной ночи'])) {
      key = 'bye';
      reply = pickAnswer(key, ['До связи! Возвращайся 👋', 'Пока! Если понадоблюсь — просто напиши.', 'До встречи! Буду тут, если что.', 'Спокойной ночи 🌙', 'Хорошего отдыха 🙂']);
    } else if (matchAny(t, ['как дела', 'как ты', 'как жизнь', 'как настроение', 'как сам'])) {
      key = 'how';
      reply = pickAnswer(key, ['У меня всё отлично: сообщения доставлены, часы идут 😄 А у тебя?', 'На позитиве! А ты как?', 'Всё хорошо — я же не устаю 🙂 Как сам?', 'Да нормально, работаю в местном режиме 🙂 А у тебя что нового?']);
    } else if (matchAny(t, ['кто ты', 'как тебя зовут', 'твое имя', 'твоё имя', 'ты бот', 'ты кто'])) {
      key = 'who';
      reply = pickAnswer(key, [
        'Я YouBot — официальный бот Telegram You. Помогаю с временем, кубиком, идеями и считаю примеры.',
        'Меня зовут YouBot, я работаю прямо в этом приложении 🙂',
        'YouBot, к вашим услугам. Пиши «/help» — покажу, что умею.'
      ]);
    } else if (matchAny(t, ['погода', 'дождь', 'снег', 'холодно', 'мороз', 'тепло', 'солнц'])) {
      key = 'weather';
      reply = pickAnswer(key, [
        'Кстати, в приложении есть вкладка «Погода и автобусы» — там прогноз по улицам Красноярска и других городов 🌤️',
        'Погоду я не измеряю, но загляни во вкладку с облаком слева — там прогноз и расписание автобусов.',
        'На улице погода всегда за окном 🙂 А точный прогноз по твоей улице — в соседней вкладке.'
      ]);
    } else if (matchAny(t, ['люблю', 'скучаю', 'ты лучший', 'ты лучше всех', 'обнимаю', 'ты классный', 'ты классная'])) {
      key = 'warm';
      reply = pickAnswer(key, ['Ой, приятно 🥰 Я тоже по-своему привязан к тебе!', 'Спасибо! Ты делаешь мой день лучше ✨', 'Взаимно 🤗', 'Ты тоже классный! Не забывай это 🙂']);
    } else if (matchAny(t, ['грустно', 'плохо', 'устал', 'печаль', 'тяжело', 'не могу', 'депресс', 'одиноко'])) {
      key = 'sad';
      reply = pickAnswer(key, [
        'Понимаю. Иногда помогает выдохнуть и сделать маленький перерыв. Я рядом 🙂',
        'Сочувствую… Расскажи, что случилось? Иногда проговорить — уже легче.',
        'Обними себя за плечо — серьёзно, работает. И напиши, если хочется выговориться.',
        'Держись! Сложные дни тоже заканчиваются. Что-то конкретное случилось?'
      ]);
    } else if (matchAny(t, ['ура', 'круто', 'отлично', 'супер', 'класс', 'здорово', 'получилось', 'победа'])) {
      key = 'happy';
      reply = pickAnswer(key, ['Класс! 🎉', 'Супер, рад за тебя!', 'Отлично! Так держать ✨', 'Здорово! Что дальше?']);
    } else if (t.indexOf('?') !== -1 || matchAny(t, ['почему', 'зачем', 'как ', 'когда', 'где '])) {
      key = 'question';
      reply = pickAnswer(key, [
        'Хороший вопрос. Если коротко — я бы сказал так: всё зависит от деталей 🙂',
        'Хм, давай порассуждаем: что для тебя здесь главное?',
        'Не уверен на 100%, но звучит логично. А что ты сам думаешь?',
        'Сложно сказать однозначно. Расскажи чуть подробнее?',
        'Интересно! Мой ответ: да, но с оговорками 😄',
        'Я бы начал с простого шага — попробуй проверить на практике. Что уже пробовал?'
      ]);
    } else if (/^(ок|окей|хорошо|ладно|да|нет|ага|угу|понял|понятно|ясно)[.!]?$/.test(t)) {
      key = 'ack';
      reply = pickAnswer(key, ['👍', 'Понял!', 'Договорились.', 'Хорошо 🙂', 'Ок!', 'Так и запишем ✍️']);
    } else {
      key = 'fallback';
      reply = pickAnswer(key, [
        'Расскажи подробнее — я всё запоминаю в этом чате.',
        'Звучит интересно! А что дальше?',
        'Понял. Могу ещё посчитать что-нибудь, напиши «/help».',
        'Хорошо! Если нужна помощь, жми «/help».',
        'Интересно! А если подробнее?',
        'Записал. Расскажи ещё 😊',
        'Понял тебя. Чем могу помочь? «/help»',
        'Хм, об этом я ещё не думал. Напиши «/help» — покажу, что умею.',
        'Любопытно 🙂 А что тебя в этом зацепило?',
        'Ничего себе! Такого поворота я не ожидал.',
        'Ого, вот это история. Продолжай!',
        'Понимаю, о чём ты. Сам часто об этом думаю.',
        'Согласен с тобой. Что планируешь делать?',
        'Ага, ясно. Могу ещё время подсказать — «/time».'
      ]);
    }

    var followup = '';
    if (Math.random() < 0.38 && BOT_FOLLOWUPS[key]) {
      followup = pickAnswer(key + ':fu', BOT_FOLLOWUPS[key]);
    }

    function deliver(txt) {
      if (!getChat(chat.id)) return;
      chat.typing = false;
      pushMessage(chat.id, { from: 'aero', type: 'text', text: txt, read: true });
      setPreview(chat.id, txt);
      if (!isActive(chat.id)) chat.unread = (chat.unread || 0) + 1;
      renderList();
      if (isActive(chat.id)) { renderHeader(); renderMessages(); }
      save();
    }

    var think = 450 + Math.random() * 450;
    var typingDelay = 650 + Math.min(1600, reply.length * 16) + Math.random() * 350;
    setTimeout(function () {
      if (!getChat(chat.id)) return;
      chat.typing = true;
      renderHeader();
      renderList();
    }, think);
    setTimeout(function () {
      deliver(reply);
      if (followup) {
        setTimeout(function () {
          if (!getChat(chat.id)) return;
          chat.typing = true;
          renderHeader();
          renderList();
          setTimeout(function () { deliver(followup); }, 650 + Math.random() * 500);
        }, 500 + Math.random() * 400);
      }
    }, think + typingDelay);
  }

  function maybeReply(chat, text) {
    var t = (text || '').trim().toLowerCase();
    var ctx = '';
    if (t.indexOf('?') !== -1 || matchAny(t, ['как ', 'что ', 'почему', 'зачем', 'где ', 'когда '])) ctx = 'question';
    else if (matchAny(t, ['спасибо', 'благодар', 'спс'])) ctx = 'thanks';
    else if (matchAny(t, ['привет', 'здравств', 'доброе утро', 'добрый день', 'добрый вечер', 'хай'])) ctx = 'greet';
    else if (matchAny(t, ['пока', 'до встречи', 'спокойной ночи', 'увидимся'])) ctx = 'bye';
    else if (matchAny(t, ['люблю', 'скучаю', 'ты лучший', 'молодец', 'умница', 'обнимаю', 'ты классн'])) ctx = 'warm';
    else if (matchAny(t, ['хаха', 'ахах', '😂', '🤣', 'смешно', 'ржу'])) ctx = 'laugh';
    else if (matchAny(t, ['ура', 'круто', 'супер', 'класс', 'отлично', 'получилось', 'победа', 'здорово'])) ctx = 'happy';
    else if (matchAny(t, ['грустно', 'плохо', 'устал', 'печаль', 'тяжело'])) ctx = 'sad';

    var pool = {
      question: ['Хм, хороший вопрос. Думаю, да 🙂', 'Не уверен(а), но давай обсудим 😊', 'Интересно… а ты как думаешь?', 'Скорее всего так, но не уверен на сто процентов.', 'Ой, сложно ответить сходу. Расскажи подробнее?', 'Давай разберёмся вместе 🙂'],
      thanks: ['Пожалуйста! 😊', 'Да не за что 🙌', 'Всегда рада помочь!', 'Обращайся 🙂'],
      greet: ['Привет! 👋', 'Привет-привет!', 'О, привет 🙂', 'Привет! Как ты?'],
      bye: ['Пока! 👋', 'До встречи!', 'Спокойной ночи 🌙', 'Увидимся 🙂'],
      warm: ['Ой, приятно 🥰', 'Я тоже 🙂', 'Ты тоже классный!', 'Обнимаю 🤗'],
      laugh: ['Ахах 😂', 'Ха-ха, точно!', 'Смешно, да 😄', 'Ой не могу 🤣'],
      happy: ['Ура! 🎉', 'Как здорово!', 'Я рада за тебя ✨', 'Круто!'],
      sad: ['Держись… я рядом 🤗', 'Обнимаю. Всё наладится.', 'Сочувствую… хочешь поговорить?', 'Не грусти, ты справишься.'],
      quick: ['Ага 😄', 'Хорошо!', 'Интересно 🙂', 'Понял тебя', 'Давай!', 'Согласен 👍', 'Ок 🙂', 'Звучит хорошо!', 'Точно!', 'Ну да 🙂']
    };
    var replyText = null;
    var always = chat.id === 'anya' || chat.id === 'mama';
    if (ctx === 'question') {
      if (Math.random() < 0.88) replyText = pickAnswer(chat.id + ':' + ctx, pool[ctx]);
    } else if (ctx === 'sad') {
      replyText = pickAnswer(chat.id + ':' + ctx, pool[ctx]);
    } else if (ctx && Math.random() < 0.85) {
      replyText = pickAnswer(chat.id + ':' + ctx, pool[ctx]);
    } else if (always) {
      replyText = pickAnswer(chat.id + ':quick', pool.quick);
    } else if (Math.random() < 0.3) {
      replyText = pickAnswer(chat.id + ':quick', pool.quick);
    }

    var think = 450 + Math.random() * 500;
    var answerDelay = 800 + Math.min(1300, (text || '').length * 18) + Math.random() * 500;
    setTimeout(function () {
      if (!chat.typing && replyText) {
        chat.typing = true;
        renderHeader();
        if (!isActive(chat.id)) renderList();
      }
    }, think);
    setTimeout(function () {
      chat.typing = false;
      if (replyText && getChat(chat.id)) {
        pushMessage(chat.id, { from: chat.id, type: 'text', text: replyText, read: true });
        setPreview(chat.id, replyText);
        if (!isActive(chat.id)) chat.unread = (chat.unread || 0) + 1;
      }
      renderList();
      if (isActive(chat.id)) { renderHeader(); renderMessages(); }
      save();
    }, think + answerDelay);
  }

  /* ---------- Вложения ---------- */
  var pendingAttach = null; // { kind: 'photo' | 'file', name, size, dataUrl }
  function clearPendingAttach() {
    pendingAttach = null;
    var bar = $('#attachBar'); if (bar) bar.hidden = true;
    var th = $('#attachThumb'); if (th) th.innerHTML = '';
    var inp = $('#msgInput'); if (inp) inp.setAttribute('placeholder', 'Сообщение…');
  }
  /* Предел размера data-URL фото для отправки по сети: публичные MQTT-брокеры режут сообщения больше ~256 КБ,
     поэтому подгоняем сжатие так, чтобы JSON-сообщение с фото доходило и до телефона. */
  var MAX_NET_PHOTO = 170000;
  function compressPhotoForNet(img, raw) {
    try {
      var w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height;
      if (!w0 || !h0) return raw;
      var c = document.createElement('canvas'), g = c.getContext('2d');
      if (!g) return raw;
      var base = Math.min(1, 1600 / Math.max(w0, h0));
      var scales = [1, 0.8, 0.64, 0.5, 0.4, 0.32, 0.26, 0.2];
      var quals = [0.82, 0.7, 0.58, 0.46];
      var smallest = '';
      for (var si = 0; si < scales.length; si++) {
        var k = base * scales[si];
        var cw = Math.max(1, Math.round(w0 * k)), chh = Math.max(1, Math.round(h0 * k));
        c.width = cw; c.height = chh;
        g.fillStyle = '#ffffff'; g.fillRect(0, 0, cw, chh);
        g.drawImage(img, 0, 0, cw, chh);
        for (var qi = 0; qi < quals.length; qi++) {
          var d = c.toDataURL('image/jpeg', quals[qi]);
          if (!smallest || d.length < smallest.length) smallest = d;
          if (d.length <= MAX_NET_PHOTO) return d;
        }
      }
      return smallest || raw;
    } catch (e) { return raw; }
  }
  function setPendingAttach(file) {
    var chat = activeChat();
    if (!chat || !file) return;
    if (file.size > 8 * 1024 * 1024) { toast('Файл слишком большой: максимум 8 МБ'); return; }
    var isImage = /^image\/(png|jpe?g|gif|webp|svg\+xml)$/.test(file.type);
    var show = function (dataUrl) {
      if (dataUrl && String(dataUrl).length > MAX_NET_PHOTO) toast('Фото большое — сжали для отправки на телефон');
      pendingAttach = { kind: isImage ? 'photo' : 'file', name: file.name || 'photo', size: file.size || 0, dataUrl: dataUrl || '' };
      var bar = $('#attachBar'), th = $('#attachThumb'), nm = $('#attachName'), sb = $('#attachSub');
      if (th) th.innerHTML = isImage ? '<img src="' + dataUrl + '" alt="">' : '<span>' + esc((String(file.name || 'FILE').split('.').pop() || 'FILE').toUpperCase().slice(0, 4)) + '</span>';
      if (nm) nm.textContent = file.name || (isImage ? 'Фото' : 'Файл');
      if (sb) sb.textContent = (isImage ? 'Фото' : 'Файл') + ' · ' + fmtSize(file.size || 0) + ' — добавьте подпись и нажмите «Отправить»';
      if (bar) bar.hidden = false;
      var inp = $('#msgInput');
      if (inp) { inp.setAttribute('placeholder', isImage ? 'Подпись к фото…' : 'Подпись к файлу…'); inp.focus(); }
    };
    if (isImage) {
      var r = new FileReader();
      r.onload = function () {
        var raw = r.result;
        /* Фото с телефона могут быть по 3–8 МБ: уменьшаем до 1600 px, сжимаем в JPEG и подгоняем под лимит сети,
           чтобы вложение дошло до других устройств и не раздувало хранилище. Маленькие картинки оставляем как есть. */
        try {
          var img = new Image();
          img.onload = function () {
            try {
              var out = compressPhotoForNet(img, raw);
              if (String(raw).length <= MAX_NET_PHOTO && String(raw).length <= String(out).length) out = raw;
              show(out);
            } catch (e) { show(raw); }
          };
          img.onerror = function () { show(raw); };
          img.src = raw;
        } catch (e) { show(raw); }
      };
      r.readAsDataURL(file);
    } else show('');
  }
  function sendPendingAttach(chat, caption) {
    var a = pendingAttach;
    if (!chat || !a) return;
    var cap = String(caption || '').trim();
    var m;
    if (a.kind === 'photo') {
      m = pushMessage(chat.id, { from: 'me', type: 'photo', file: a.dataUrl, caption: cap });
      setPreview(chat.id, 'Вы: Фото' + (cap ? '. ' + cap : ''));
    } else {
      m = pushMessage(chat.id, { from: 'me', type: 'file', file: a.name, size: a.size, caption: cap });
      setPreview(chat.id, 'Вы: Файл · ' + a.name + (cap ? '. ' + cap : ''));
    }
    clearPendingAttach();
    $('#msgInput').value = '';
    autosize();
    hideQuickPopup();
    renderList(); renderMessages(); renderHeader(); save();
    if (chat.type === 'user' && chat.phone) { sendOnlineMessage(chat, m); sendTyping(chat, false); }
    else if (chat.id === 'saved') sendSelfNote(m);
  }
  function openPollModal() {
    if (!activeChat()) return;
    openModal(
      '<h3>Новый опрос</h3>' +
      '<p class="sub">Вопрос и варианты ответа — участники смогут проголосовать прямо в чате.</p>' +
      '<div class="field"><label for="pollQ">Вопрос</label><input class="input" id="pollQ" placeholder="Например: Куда пойдём в выходные?" maxlength="140" autocomplete="off"></div>' +
      '<div class="field"><label for="pollOpts">Варианты ответа — по одному в строке</label><textarea class="input" id="pollOpts" rows="4" maxlength="600">Да\nНет</textarea></div>' +
      '<div class="modal-actions"><button type="button" class="btn ghost" data-modal-close>Отмена</button><button type="button" class="btn" id="pollGo">Отправить опрос</button></div>', 'wide');
    $('#pollGo').addEventListener('click', submitPollModal);
    setTimeout(function () { try { $('#pollQ').focus(); } catch (e) {} }, 60);
  }
  function submitPollModal() {
    var chat = activeChat(); if (!chat) return;
    var q = ($('#pollQ').value || '').trim();
    var opts = ($('#pollOpts').value || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 10);
    if (!q) { toast('Введите вопрос опроса'); return; }
    if (opts.length < 2) { toast('Добавьте хотя бы два варианта ответа'); return; }
    closeModal();
    createPollMessage(chat, q + ' | ' + opts.join(' | '));
  }

  function downloadFile(m) {
    if (m.type === 'photo' && m.file) {
      var a0 = document.createElement('a');
      a0.href = m.file; a0.download = 'telegram-you-photo.svg';
      document.body.appendChild(a0); a0.click(); a0.remove();
      return;
    }
    var blob = new Blob(['Telegram You — демонстрационный файл\nФайл: ' + m.file + '\nРазмер: ' + fmtSize(m.size || 24) + '\nСоздан: ' + new Date().toLocaleString('ru-RU') + '\n'],
      { type: 'application/octet-stream' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = m.file || 'file.bin';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 800);
  }

  /* ---------- Голосовые сообщения: запись и воспроизведение ---------- */
  var voiceTimer = null;
  var voiceAudio = null;
  function stopVoice() {
    if (voiceAudio) {
      try { voiceAudio.pause(); } catch (e) {}
      voiceAudio.onended = null; voiceAudio.ontimeupdate = null; voiceAudio.onerror = null;
      voiceAudio.src = '';
      voiceAudio = null;
    }
    if (voiceTimer) { clearInterval(voiceTimer); voiceTimer = null; }
    state.playing = null;
  }
  function updateVoiceProgress(id, p) {
    var el = msgEl.querySelector('[data-voice="' + id + '"] .voice-progress i');
    if (el) el.style.width = (Math.max(0, Math.min(1, p)) * 100) + '%';
  }
  function playVoice(id) {
    var chat = activeChat();
    if (!chat) return;
    var m = chat.messages.filter(function (x) { return x.id === id; })[0];
    if (!m) return;
    var wasPlaying = state.playing === id;
    stopVoice();
    if (wasPlaying) { renderMessages(false); return; }
    state.playing = id;
    renderMessages(false);
    if (m.file) {
      try {
        voiceAudio = new Audio(m.file);
        voiceAudio.onended = function () { if (state.playing === id) { stopVoice(); renderMessages(false); } };
        voiceAudio.onerror = function () {
          if (state.playing === id) { stopVoice(); renderMessages(false); toast('Не удалось воспроизвести запись'); }
        };
        voiceAudio.ontimeupdate = function () {
          if (!voiceAudio) return;
          var d = isFinite(voiceAudio.duration) && voiceAudio.duration > 0 ? voiceAudio.duration : (m.dur || 1);
          updateVoiceProgress(id, voiceAudio.currentTime / d);
        };
        var pr = voiceAudio.play();
        if (pr && pr.catch) pr.catch(function () {
          if (state.playing === id) { stopVoice(); renderMessages(false); toast('Нажмите ещё раз, чтобы воспроизвести'); }
        });
      } catch (e) { stopVoice(); renderMessages(false); toast('Не удалось воспроизвести запись'); }
      return;
    }
    var dur = (m.dur || 3) * 1000;
    var started = Date.now();
    voiceTimer = setInterval(function () {
      var el = msgEl.querySelector('[data-voice="' + id + '"] .voice-progress i');
      if (!el) { clearInterval(voiceTimer); voiceTimer = null; return; }
      var p = Math.min(1, (Date.now() - started) / dur);
      el.style.width = (p * 100) + '%';
      if (p >= 1) {
        clearInterval(voiceTimer); voiceTimer = null;
        state.playing = null;
        renderMessages(false);
      }
    }, 80);
  }

  /* Запись голосового сообщения с микрофона */
  var recState = { recorder: null, stream: null, chunks: [], startTs: 0, timer: null, cancelled: false };
  var REC_MAX_SEC = 60;
  function recSupported() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  }
  function setRecUi(on) {
    var bar = $('#recBar'); if (bar) bar.hidden = !on;
    var btn = $('#btnVoice'); if (btn) btn.classList.toggle('recording', !!on);
    var ta = $('#msgInput'); if (ta) ta.disabled = !!on;
    if (on) { var tEl = $('#recTime'); if (tEl) tEl.textContent = '0:00'; }
  }
  function cleanupRec() {
    if (recState.timer) { clearInterval(recState.timer); recState.timer = null; }
    if (recState.stream) {
      try { recState.stream.getTracks().forEach(function (tr) { tr.stop(); }); } catch (e) {}
      recState.stream = null;
    }
    recState.recorder = null;
    recState.chunks = [];
    setIOSAudioSession('auto');
    setRecUi(false);
  }
  function micErrorText(err) {
    var n = (err && err.name) || '';
    var and = isAndroidApp();
    var ios = isIOS();
    if (n === 'NotAllowedError' || n === 'PermissionDeniedError' || n === 'SecurityError') {
      if (and) return 'Нет доступа к микрофону — разрешите микрофон для Telegram You в настройках телефона (Приложения → Telegram You → Разрешения → Микрофон)';
      if (ios) return 'Нет доступа к микрофону — разрешите микрофон в настройках Safari или в Настройках → Telegram You → Микрофон';
      return 'Нет доступа к микрофону — разрешите микрофон для Telegram You в параметрах браузера и Windows (Конфиденциальность → Микрофон)';
    }
    if (n === 'NotFoundError' || n === 'DevicesNotFoundError') return 'Микрофон не найден — подключите микрофон и повторите';
    if (n === 'NotReadableError' || n === 'TrackStartError') {
      if (and) return 'Не удалось включить микрофон: проверьте, что у Telegram You есть разрешение «Микрофон» в настройках телефона, и закройте приложения, которые могут его занимать (камера, диктофон, другие звонки). Если не помогло — перезапустите Telegram You';
      if (ios) return 'Не удалось включить микрофон — закройте приложения, которые могут его занимать (камера, диктофон, другие звонки), и повторите';
      return 'Не удалось включить микрофон. Проверьте: Параметры → Конфиденциальность → Микрофон → включите «Доступ к микрофону» и «Разрешить классическим приложениям»; закройте программы, которые могут занимать микрофон (камера, диктофон, другие звонки), и повторите';
    }
    if (n === 'NotSupportedError') return 'Микрофон недоступен в этом окружении';
    if (n === 'OverconstrainedError') return 'Микрофон не поддерживает нужные параметры';
    return 'Нет доступа к микрофону' + (n ? ' (' + n + ')' : '');
  }
  function setIOSAudioSession(mode) {
    try { if (navigator.audioSession) navigator.audioSession.type = mode; } catch (e) {}
  }
  /* Захват микрофона с перебором вариантов: на Windows/Android стандартные параметры (эхоподавление и т.п.)
     иногда не дают открыть устройство — пробуем другие наборы ограничений и явный deviceId каждого микрофона. */
  function requestMicStream() {
    var md = navigator.mediaDevices;
    if (!md || !md.getUserMedia) return Promise.reject({ name: 'NotSupportedError' });
    if (isIOS()) setIOSAudioSession('play-and-record');
    var fatal = function (err) {
      var n = (err && err.name) || '';
      return n === 'NotAllowedError' || n === 'PermissionDeniedError' || n === 'SecurityError' || n === 'NotFoundError' || n === 'DevicesNotFoundError';
    };
    var variants = [
      { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } },
      { audio: true },
      { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }
    ];
    var lastErr = null;
    var runVariants = function (i) {
      if (i >= variants.length) return Promise.reject(lastErr || { name: 'NotReadableError' });
      return md.getUserMedia(variants[i]).catch(function (err) {
        lastErr = err;
        if (fatal(err)) throw err;
        return runVariants(i + 1);
      });
    };
    return runVariants(0).catch(function (err) {
      if (fatal(err) || typeof md.enumerateDevices !== 'function') throw err;
      return md.enumerateDevices().then(function (list) {
        var ins = (list || []).filter(function (d) { return d.kind === 'audioinput' && d.deviceId; });
        var idx = 0;
        var next = function () {
          if (idx >= ins.length) throw err;
          var d = ins[idx++];
          return md.getUserMedia({ audio: { deviceId: { exact: d.deviceId } } }).catch(function (e2) { lastErr = e2; return next(); });
        };
        return next();
      });
    });
  }
  /* Повтор захвата с небольшой паузой: после завершения звонка Android WebView и некоторые драйверы Windows
     не сразу освобождают микрофон, поэтому первый запрос может упасть с NotReadableError. */
  function requestMicStreamRetry(attempts) {
    return requestMicStream().catch(function (err) {
      var n = (err && err.name) || '';
      var transient = n === 'NotReadableError' || n === 'TrackStartError' || n === 'AbortError';
      if (!transient || attempts <= 0) throw err;
      return new Promise(function (res) { setTimeout(res, 350); }).then(function () { return requestMicStreamRetry(attempts - 1); });
    });
  }
  function startVoiceRecording() {
    var chat = activeChat();
    if (!chat) return;
    if (!recSupported()) { toast('Запись голоса недоступна в этом окружении'); return; }
    if (recState.recorder) return;
    recState.cancelled = false;
    setRecUi(true);
    var hint = $('#recHint'); if (hint) hint.textContent = 'Разрешите доступ к микрофону…';
    requestMicStreamRetry(2).then(function (stream) {
      if (recState.cancelled || !$('#recBar') || $('#recBar').hidden) {
        try { stream.getTracks().forEach(function (tr) { tr.stop(); }); } catch (e) {}
        cleanupRec();
        return;
      }
      recState.stream = stream;
      var mime = '';
      var candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
      for (var i = 0; i < candidates.length; i++) {
        if (window.MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(candidates[i])) { mime = candidates[i]; break; }
      }
      var opts = { audioBitsPerSecond: 32000 };
      if (mime) opts.mimeType = mime;
      var rec;
      try { rec = new MediaRecorder(stream, opts); } catch (e) { rec = new MediaRecorder(stream); }
      recState.recorder = rec;
      recState.chunks = [];
      rec.ondataavailable = function (ev) { if (ev.data && ev.data.size) recState.chunks.push(ev.data); };
      rec.onstop = function () { onRecordStop(chat.id); };
      rec.start(1000);
      recState.startTs = Date.now();
      if (hint) hint.textContent = 'Идёт запись… нажмите микрофон, чтобы отправить';
      recState.timer = setInterval(function () {
        var sec = Math.floor((Date.now() - recState.startTs) / 1000);
        var tEl = $('#recTime'); if (tEl) tEl.textContent = fmtDur(sec);
        if (sec >= REC_MAX_SEC) finishVoiceRecording(false);
      }, 200);
    }).catch(function (err) {
      cleanupRec();
      try { console.error('[mic] getUserMedia failed:', err && err.name, err && err.message); } catch (e) {}
      toast(micErrorText(err));
    });
  }
  function finishVoiceRecording(cancel) {
    if (!recState.recorder) { setRecUi(false); return; }
    recState.cancelled = !!cancel;
    if (recState.timer) { clearInterval(recState.timer); recState.timer = null; }
    try { recState.recorder.stop(); } catch (e) { cleanupRec(); }
  }
  function onRecordStop(chatId) {
    var cancelled = recState.cancelled;
    var chunks = recState.chunks.slice();
    var mime = (recState.recorder && recState.recorder.mimeType) || 'audio/webm';
    var durSec = Math.max(1, Math.round((Date.now() - recState.startTs) / 1000));
    cleanupRec();
    if (cancelled || !chunks.length) return;
    var chat = getChat(chatId);
    if (!chat) return;
    var blob = new Blob(chunks, { type: mime });
    if (blob.size < 200) { toast('Слишком короткая запись'); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var dataUrl = reader.result;
      var vm = pushMessage(chatId, { from: 'me', type: 'voice', dur: durSec, file: dataUrl, size: blob.size, text: '' });
      setPreview(chatId, 'Вы: Голосовое сообщение · ' + fmtDur(durSec));
      renderList();
      if (isActive(chatId)) { renderMessages(); renderHeader(); }
      save();
      if (chat.type === 'user' && chat.phone) sendOnlineMessage(chat, vm);
      else if (chat.id === 'saved') sendSelfNote(vm);
      toast('Голосовое отправлено · ' + fmtDur(durSec));
    };
    reader.onerror = function () { toast('Не удалось сохранить запись'); };
    reader.readAsDataURL(blob);
  }

  /* ---------- Звонки (онлайн, WebRTC-голос через MQTT-сигналинг) ---------- */
  var callState = { active: false, dir: '', chatId: null, started: 0, timer: null, raf: null, ringTimer: null, ringCtx: null, ringGain: null, pc: null, local: null, remote: null, remoteStream: null, audio: null, peer: '', to: '', callId: '', pendingCandidates: [], mute: false, speaker: false, connected: false, ended: false, callEventId: '', ntObj: null, peerOffline: false, micError: '', primePromise: null, micGen: 0 };
  var CALL_ICE = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:relay1.expressturn.com:3478' }
  ];
  function setCallNote(text) {
    var n = $('#callNote');
    if (n && callState.active) n.textContent = text || '';
  }

  /* ---------- Аудио-контекст: на iOS/Android звук разрешён только после касания экрана ---------- */
  var sharedAC = null;
  function ensureAudioUnlocked() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!sharedAC) sharedAC = new AC();
      if (sharedAC.state === 'suspended' && sharedAC.resume) { try { sharedAC.resume(); } catch (e) {} }
      /* тихий короткий щелчок, чтобы система «разрешила» контекст для будущих звонков */
      var o = sharedAC.createOscillator(), g = sharedAC.createGain();
      g.gain.value = 0.0001;
      o.connect(g); g.connect(sharedAC.destination);
      o.start(); o.stop(sharedAC.currentTime + 0.03);
    } catch (e) {}
  }
  function ringContext() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ensureAudioUnlocked();
    if (sharedAC) {
      if (sharedAC.state === 'suspended' && sharedAC.resume) { try { sharedAC.resume(); } catch (e) {} }
      callState.ringOwn = false;
      return sharedAC;
    }
    callState.ringOwn = true;
    return new AC();
  }
  function stopRingTone() {
    if (callState.ringTimer) { clearInterval(callState.ringTimer); callState.ringTimer = null; }
    if (callState.ringGain) { try { callState.ringGain.gain.value = 0; callState.ringGain.disconnect(); } catch (e) {} callState.ringGain = null; }
    if (callState.ringCtx && callState.ringOwn) { try { callState.ringCtx.close(); } catch (e) {} }
    callState.ringCtx = null; callState.ringOwn = false;
  }
  function startRingTone() {
    stopRingTone();
    try {
      var ctx = ringContext();
      if (!ctx) return;
      callState.ringCtx = ctx;
      callState.ringGain = ctx.createGain();
      callState.ringGain.gain.value = 0.9;
      callState.ringGain.connect(ctx.destination);
      var playChime = function () {
        if (!callState.ringCtx) return;
        try { if (navigator.vibrate) navigator.vibrate([300, 200, 300]); } catch (e) {}
        var t0 = ctx.currentTime;
        [523.25, 659.25, 783.99, 1046.5].forEach(function (freq, i) {
          var o = ctx.createOscillator(), g = ctx.createGain();
          o.type = 'sine'; o.frequency.value = freq;
          g.gain.setValueAtTime(0.0001, t0 + i * 0.18);
          g.gain.exponentialRampToValueAtTime(0.2, t0 + i * 0.18 + 0.03);
          g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.18 + 0.5);
          o.connect(g); g.connect(callState.ringGain);
          o.start(t0 + i * 0.18); o.stop(t0 + i * 0.18 + 0.55);
        });
        var t1 = t0 + 1.1;
        [880, 880].forEach(function (freq, i) {
          var o = ctx.createOscillator(), g = ctx.createGain();
          o.type = 'triangle'; o.frequency.value = freq;
          g.gain.setValueAtTime(0.0001, t1 + i * 0.32);
          g.gain.exponentialRampToValueAtTime(0.16, t1 + i * 0.32 + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, t1 + i * 0.32 + 0.26);
          o.connect(g); g.connect(callState.ringGain);
          o.start(t1 + i * 0.32); o.stop(t1 + i * 0.32 + 0.3);
        });
      };
      playChime();
      callState.ringTimer = setInterval(playChime, 2600);
    } catch (e) { stopRingTone(); }
  }
  function callUi(chat, name, status, incoming, isCaller) {
    $('#call').hidden = false;
    $('#callAvatar').innerHTML = chat ? avatarHtml(chat, 'avatar-96') : '';
    $('#callName').textContent = name || (chat && chat.name) || 'Звонок';
    $('#callStatus').textContent = status || '';
    $('#callMute').classList.toggle('off', callState.mute);
    var actions = $('#callActions'), inc = $('#callIncoming');
    if (actions) actions.style.display = incoming ? 'none' : '';
    if (inc) inc.style.display = incoming ? '' : 'none';
    var note = $('#callNote');
    if (note) note.textContent = incoming ? 'Входящий звонок — нажмите «Принять», чтобы ответить' : (isCaller ? 'Вызываем… Если собеседник не в сети, он получит уведомление о звонке, как только откроет Telegram You.' : 'Соединение…');
    $('#call').classList.toggle('incoming', !!incoming);
  }
  function playRemoteAudio() {
    if (!callState.audio) return;
    try {
      var pr = callState.audio.play();
      if (pr && pr.catch) pr.catch(function () {
        /* Автовоспроизведение заблокировано (чаще всего на Android WebView): включаем звук по нажатию на экран звонка. */
        setCallNote('Звук выключен системой — нажмите на экран звонка, чтобы включить');
      });
    } catch (e) {}
  }
  function makePeerConnection(peerDigits) {
    if (typeof RTCPeerConnection === 'undefined') return null;
    if (callState.pc) { try { callState.pc.close(); } catch (e) {} }
    var pc = new RTCPeerConnection({ iceServers: CALL_ICE });
    callState.pc = pc;
    pc.onicecandidate = function (ev) { if (ev.candidate) callSignal('candidate', { candidate: ev.candidate.toJSON ? ev.candidate.toJSON() : ev.candidate }); };
    pc.ontrack = function (ev) {
      var stream = (ev.streams && ev.streams[0]) || null;
      if (!stream) {
        if (!callState.remoteStream) { try { callState.remoteStream = new MediaStream(); } catch (e) { callState.remoteStream = null; } }
        if (callState.remoteStream) { try { callState.remoteStream.addTrack(ev.track); } catch (e) {} }
        stream = callState.remoteStream;
      } else {
        callState.remoteStream = stream;
      }
      if (!stream) return;
      if (!callState.audio) {
        var a = new Audio();
        a.autoplay = true;
        try { a.playsInline = true; a.setAttribute('playsinline', ''); a.setAttribute('webkit-playsinline', ''); } catch (e) {}
        a.style.display = 'none';
        /* Элемент держим в DOM: часть мобильных WebView иначе не проигрывает поток. */
        try { document.body.appendChild(a); } catch (e) {}
        callState.audio = a;
      }
      try { callState.audio.srcObject = stream; } catch (e) {}
      callState.audio.muted = false;
      callState.audio.volume = callState.speaker ? 1 : 0.75;
      playRemoteAudio();
    };
    pc.onconnectionstatechange = function () {
      var st = pc.connectionState || pc.iceConnectionState;
      if (st === 'connected' || st === 'completed') {
        callState.connected = true;
        if (callState.active) {
          callState.started = callState.started || Date.now();
          $('#callStatus').textContent = fmtDur(Math.floor((Date.now() - callState.started) / 1000));
          if (callState.dir === 'out') {
            setCallNote(callState.micError ? 'Соединение есть, но микрофон недоступен: ' + callState.micError + '. Собеседник вас не слышит.' : (callState.local ? 'Голосовое соединение установлено' : 'Собеседник вас не слышит — микрофон не захвачен'));
          } else {
            setCallNote(callState.micError ? 'Микрофон недоступен: ' + callState.micError + '. Вас не слышно.' : (callState.local ? 'Голосовое соединение установлено' : 'Вас не слышно — микрофон не захвачен'));
          }
          playRemoteAudio();
        }
      } else if (st === 'connecting') {
        if (callState.active && callState.connected) setCallNote('Восстанавливаем голосовое соединение…');
      } else if (st === 'disconnected') {
        if (callState.active) setCallNote('Связь прервалась — пытаемся восстановить…');
      } else if (st === 'failed') {
        try { if (callState.dir === 'out' && pc.restartIce) pc.restartIce(); } catch (e) {}
        toast('Не удалось установить голосовое соединение');
        if (callState.active) setCallNote('Не удалось установить голосовое соединение — проверьте интернет у обоих участников');
      }
    };
    return pc;
  }
  function attachLocalTracksToPc() {
    if (!callState.pc || !callState.local) return;
    try { callState.local.getTracks().forEach(function (tr) { if (tr.readyState === 'live') callState.pc.addTrack(tr, callState.local); }); } catch (e) {}
  }
  function attachLocalAudio() {
    if (!callState.pc) return Promise.resolve();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      callState.micError = 'нет доступа к микрофону в этом окружении';
      toast('Микрофон недоступен в этом окружении — звонок без звука');
      setCallNote('Микрофон недоступен — собеседник вас не слышит');
      return Promise.resolve();
    }
    if (callState.local) {
      /* Микрофон уже захвачен (например, после повторного создания соединения) — переиспользуем дорожки. */
      attachLocalTracksToPc();
      return Promise.resolve();
    }
    var gen = callState.micGen;
    /* Если захват уже запущен в момент нажатия на кнопку звонка (primeCallMic), ждём его результат,
       а не открываем микрофон вторым параллельным запросом: на Android WebView и части драйверов Windows
       второй запрос к тому же микрофону падает с NotReadableError («микрофон занят»). */
    var pre = callState.primePromise ? callState.primePromise.catch(function () {}) : Promise.resolve();
    return pre.then(function () {
      if (callState.micGen !== gen || !callState.active || !callState.pc) return;
      if (callState.local) {
        attachLocalTracksToPc();
        if (callState.connected) setCallNote('Голосовое соединение установлено');
        return;
      }
      return requestMicStreamRetry(2).then(function (stream) {
        if (callState.micGen !== gen || !callState.active || !callState.pc) { try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} return; }
        callState.local = stream;
        callState.micError = '';
        attachLocalTracksToPc();
        if (callState.connected) setCallNote('Голосовое соединение установлено');
      }).catch(function (err) {
        try { console.error('[mic] call getUserMedia failed:', err && err.name, err && err.message); } catch (e) {}
        callState.micError = micErrorText(err);
        toast(callState.micError + ' — звонок без звука');
        setCallNote('Микрофон недоступен: ' + callState.micError + '. Собеседник вас не слышит.');
      });
    });
  }
  /* Захват микрофона сразу в момент нажатия «Позвонить»: на iOS Safari доступ к микрофону выдаётся только
     по жесту пользователя, а WebRTC стартует позже (когда собеседник принял вызов). */
  function primeCallMic() {
    if (callState.local || callState.priming) return callState.primePromise || Promise.resolve();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.resolve();
    callState.priming = true;
    var gen = callState.micGen;
    var p = requestMicStream().then(function (stream) {
      if (callState.primePromise !== p || callState.micGen !== gen) { try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} return; }
      callState.priming = false;
      if (!callState.active || callState.local) { try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} return; }
      callState.local = stream;
      callState.micError = '';
      attachLocalTracksToPc();
    }).catch(function (err) {
      if (callState.primePromise === p) { callState.priming = false; callState.primePromise = null; }
      try { console.error('[mic] prime failed:', err && err.name, err && err.message); } catch (e) {}
      /* Ошибку покажет attachLocalAudio при ответе собеседника — там же будет повторная попытка захвата. */
    });
    callState.primePromise = p;
    return p;
  }
    function callSignal(action, extra, retain) {
    if (!NET.connected || !NET.client || !callState.to || !callState.callId) return '';
    var obj = { action: action, callId: callState.callId, from: '+' + myDigits(), fromDigits: myDigits(), fromName: state.profile.name || 'Пользователь', fromUsername: fieldVisible('username', callState.to) ? (state.profile.username || '') : '', fromVerified: isOwnerUsername(state.profile.username), fromDev: isOwnerUsername(state.profile.username), fromHideUsername: !fieldVisible('username', callState.to), fromHideAvatar: !fieldVisible('avatar', callState.to), to: '+' + callState.to, time: Date.now() };
    if (extra) Object.keys(extra).forEach(function (k) { obj[k] = extra[k]; });
    var id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    obj.id = id;
    try { NET.client.publish(NET_NS + 'in/' + callState.to + '/' + id, JSON.stringify(obj), { retain: !!retain, qos: 0 }); } catch (e) {}
    return id;
  }
  function clearRetainedCallEvent() {
    if (!callState.callEventId || !callState.to) return;
    var topic = NET_NS + 'in/' + callState.to + '/' + callState.callEventId;
    callState.callEventId = '';
    if (!NET.connected || !NET.client) return;
    try { NET.client.publish(topic, '', { retain: true, qos: 0 }); } catch (e) {}
  }
  function ensureNotifyPermission() {
    try {
      if (isIOS()) return; /* в iOS-браузере/ PWA без web-push системные веб-уведомления не работают */
      if (state.profile.settings && state.profile.settings.desktopNotify === false) return;
      if (typeof Notification === 'undefined' || Notification.permission !== 'default' || !Notification.requestPermission) return;
      var pr = Notification.requestPermission();
      if (pr && pr.catch) pr.catch(function () {});
    } catch (e) {}
  }
  function startCall(chatId) {
    var chat = getChat(chatId);
    if (!chat) { toast('Чат не найден'); return; }
    if (callState.active) { toast('Вы уже в звонке'); return; }
    var peerDigits = (chat.type === 'user' && chat.phone) ? normalizePhone(chat.phone) : '';
    if (!peerDigits) { toast('Звонки доступны только в личном онлайн-чате с пользователем'); return; }
    if (!NET.connected || !NET.client) { toast('Нужен интернет, чтобы позвонить'); return; }
    if (isBlocked(peerDigits)) { toast('Пользователь заблокирован — звонок невозможен'); return; }
    var peerOffline = !isPresOnline(peerDigits);
    callState = Object.assign({}, callState, { active: true, dir: 'out', chatId: chatId, started: 0, connected: false, peer: peerDigits, to: peerDigits, callId: 'call_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), pendingCandidates: [], mute: false, speaker: false, local: null, priming: false, primePromise: null, micGen: (callState.micGen || 0) + 1, micError: '', audio: null, callEventId: '', peerOffline: peerOffline });
    if (callState.pc) { try { callState.pc.close(); } catch (e) {} callState.pc = null; }
    callUi(chat, chat.name, 'Вызов…', false, true);
    var cnote = $('#callNote');
    if (cnote) cnote.textContent = peerOffline ? 'Собеседник не в сети. Он получит уведомление о звонке, как только откроет Telegram You.' : 'Вызываем… Если собеседник не в сети, он получит уведомление о звонке, как только откроет Telegram You.';
    callState.timer = setInterval(function () {
      if (!callState.active) return;
      if (!callState.connected) { $('#callStatus').textContent = callState.dir === 'in' ? 'Входящий звонок…' : 'Вызов…'; return; }
      var sec = Math.floor((Date.now() - callState.started) / 1000);
      $('#callStatus').textContent = fmtDur(sec);
    }, 500);
    drawWave();
    stopRingTone();
    startOutgoingTone();
    /* Вызов публикуем retained: если собеседник офлайн, брокер доставит его, когда тот откроет приложение (в пределах 45 с — можно успеть принять). */
    callState.callEventId = callSignal('call', null, true);
    /* Захватываем микрофон прямо в обработчике нажатия: это нужно iOS Safari (доступ к микрофону — только по жесту). */
    primeCallMic();
    if (callState.answerTimer) clearTimeout(callState.answerTimer);
    callState.answerTimer = setTimeout(function () {
      if (callState.active && callState.dir === 'out' && !callState.connected) {
        clearRetainedCallEvent();
        callSignal('end');
        callSignal('missed', null, true); // retained: придёт офлайн-собеседнику как «Пропущенный звонок» + уведомление Windows
        stopRingTone();
        toast(callState.peerOffline ? 'Собеседник не в сети — уведомление о звонке доставим, когда он появится' : 'Нет ответа');
        finishCall('Нет ответа', 'Нет ответа');
      }
    }, 45000);
  }
  function startOutgoingTone() {
    // гудки вызова (425 Гц с паузами)
    try {
      var ctx = ringContext();
      if (!ctx) return;
      callState.ringCtx = ctx;
      callState.ringGain = ctx.createGain(); callState.ringGain.gain.value = 0.9; callState.ringGain.connect(ctx.destination);
      var beep = function () {
        if (!callState.ringCtx) return;
        var t0 = ctx.currentTime;
        var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 425;
        var g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.14, t0 + 0.05); g.gain.setValueAtTime(0.14, t0 + 0.8); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.95);
        o.connect(g); g.connect(callState.ringGain); o.start(t0); o.stop(t0 + 1.0);
      };
      beep();
      callState.ringTimer = setInterval(beep, 3200);
    } catch (e) { stopRingTone(); }
  }
  function startCallerWebRTC() {
    if (typeof RTCPeerConnection === 'undefined') return;
    makePeerConnection(callState.peer);
    if (!callState.pc) return;
    attachLocalAudio().then(function () {
      if (!callState.pc || !callState.active) return;
      return callState.pc.createOffer().then(function (off) { return callState.pc.setLocalDescription(off); }).then(function () {
        callSignal('sdp', { sdp: { type: callState.pc.localDescription.type, sdp: callState.pc.localDescription.sdp } });
      });
    }).catch(function () {});
  }
  function incomingCall(p) {
    if (!state.profile.loggedIn) return;
    var fromD = normalizePhone(p.from || p.fromDigits || '');
    if (!fromD || fromD === myDigits() || isBlocked(fromD)) return;
    var stW = state.profile.settings || {};
    if (stW.writeMe === 'nobody') return;
    var chat = ensureOnlineChat({ digits: fromD, phone: '+' + fromD, name: p.fromName, username: p.fromUsername || '', verified: !!p.fromVerified, dev: !!p.fromDev, hideUsername: !!p.fromHideUsername, hideAvatar: !!p.fromHideAvatar });
    if (!chat) return;
    if (callState.active) { if (callState.dir === 'in' && callState.peer === fromD && callState.callId === p.callId) { callRingAgain(); } return; }
    callState = Object.assign({}, callState, { active: true, dir: 'in', chatId: chat.id, started: 0, connected: false, peer: fromD, to: fromD, callId: p.callId || ('call_' + Date.now().toString(36)), pendingCandidates: [], mute: false, speaker: false, local: null, priming: false, primePromise: null, micGen: (callState.micGen || 0) + 1, micError: '', audio: null });
    if (callState.pc) { try { callState.pc.close(); } catch (e) {} callState.pc = null; }
    callUi(chat, chat.name, 'Входящий звонок…', true, false);
    startRingTone();
    callState.timer = setInterval(function () { if (!callState.active) return; if (!callState.connected) $('#callStatus').textContent = callState.dir === 'in' ? 'Входящий звонок…' : 'Соединение…'; else $('#callStatus').textContent = fmtDur(Math.floor((Date.now() - callState.started) / 1000)); }, 500);
    drawWave();
    try { if (state.profile.sound !== false) playNotifySound(); } catch (e) {}
    ensureNotifyPermission();
    /* Нативное уведомление Windows через лаунчер + браузерное как дублирующее (чтобы уведомление пришло и тому, кому звонят). */
    try { nativeNotifyWin(chat.name + ' звонит вам', 'Telegram You · входящий звонок — откройте приложение, чтобы ответить'); } catch (e) {}
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && stW.desktopNotify !== false) {
        var nt = new Notification(chat.name + ' звонит вам', { body: 'Telegram You · входящий звонок — откройте приложение, чтобы ответить', icon: 'assets/icon.png', tag: 'ty-call-' + callState.callId, requireInteraction: true });
        callState.ntObj = nt;
        nt.onclick = function () { try { window.focus(); selectChat(chat.id); } catch (e) {} try { nt.close(); } catch (e) {} };
      }
    } catch (e) {}
    toast(chat.name + ' звонит вам');
    if (callState.answerTimer) clearTimeout(callState.answerTimer);
    callState.answerTimer = setTimeout(function () {
      if (callState.active && callState.dir === 'in' && !callState.connected) {
        callSignal('decline');
        stopRingTone();
        toast('Пропущенный звонок');
        if (chat) { chat.unread = (chat.unread || 0) + 1; renderList(); save(); }
        finishCall('Пропущенный звонок', 'Пропущенный звонок');
      }
    }, 45000);
  }
  function callRingAgain() { startRingTone(); }
  function acceptCall() {
    if (!callState.active || callState.dir !== 'in') return;
    stopRingTone();
    if (callState.ntObj) { try { callState.ntObj.close(); } catch (e) {} callState.ntObj = null; }
    if (callState.answerTimer) { clearTimeout(callState.answerTimer); callState.answerTimer = null; }
    callState.connected = true; callState.started = Date.now();
    var chat = getChat(callState.chatId);
    callUi(chat, chat && chat.name, '00:00', false, false);
    if (typeof RTCPeerConnection !== 'undefined') {
      makePeerConnection(callState.peer);
      attachLocalAudio().then(function () { callSignal('accept'); }).catch(function () { callSignal('accept'); });
    } else { callSignal('accept'); }
  }
  function declineCall() {
    if (!callState.active) return;
    callSignal('decline');
    stopRingTone();
    finishCall('Звонок отклонён', 'Звонок отклонён');
  }
  function endCall() {
    if (!callState.active) return;
    var wasIn = callState.dir === 'in';
    var durSec = callState.connected && callState.started ? Math.floor((Date.now() - callState.started) / 1000) : 0;
    if (callState.dir === 'out' && !callState.connected) clearRetainedCallEvent();
    callSignal(wasIn && !callState.connected ? 'decline' : 'end', callState.connected ? { dur: durSec } : null);
    stopRingTone();
    /* Отметка в чате одна и та же по смыслу для обоих участников: завершён (со временем), отклонён или отменён. */
    var label;
    if (callState.connected) label = 'Звонок завершён · ' + fmtDur(durSec);
    else if (wasIn) label = 'Звонок отклонён';
    else label = 'Звонок отменён';
    finishCall(label, label);
    toast(label);
  }
  function finishCall(statusText, logText) {
    var wasDir = callState.dir;
    if (wasDir === 'out') clearRetainedCallEvent();
    if (callState.answerTimer) { clearTimeout(callState.answerTimer); callState.answerTimer = null; }
    if (callState.timer) { clearInterval(callState.timer); callState.timer = null; }
    if (callState.raf) { cancelAnimationFrame(callState.raf); callState.raf = null; }
    if (callState.ntObj) { try { callState.ntObj.close(); } catch (e) {} callState.ntObj = null; }
    stopRingTone();
    if (callState.pc) { try { callState.pc.close(); } catch (e) {} callState.pc = null; }
    if (callState.local) { try { callState.local.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {} callState.local = null; }
    if (callState.audio) { try { callState.audio.pause(); callState.audio.srcObject = null; callState.audio.remove(); } catch (e) {} callState.audio = null; }
    callState.remoteStream = null;
    callState.micError = '';
    callState.priming = false;
    callState.primePromise = null;
    callState.micGen = (callState.micGen || 0) + 1;
    setIOSAudioSession('auto');
    var chat = getChat(callState.chatId);
    callState.callEventId = ''; callState.peerOffline = false;
    callState.active = false; callState.connected = false; callState.dir = ''; callState.callId = ''; callState.pendingCandidates = [];
    $('#call').hidden = true;
    $('#call').classList.remove('incoming');
    if (logText && chat) {
      try {
        var m = pushMessage(chat.id, { from: wasDir === 'in' ? chat.id : 'me', type: 'text', text: logText, read: true, systemCall: true });
        setPreview(chat.id, logText);
        renderList(); if (isActive(chat.id)) { renderMessages(); }
        save();
      } catch (e) {}
    }
  }
  function missedCallEvent(p, fromDigits) {
    if (!state.profile.loggedIn) return;
    if (isBlocked(fromDigits)) return;
    var stW = state.profile.settings || {};
    if (stW.writeMe === 'nobody') return;
    if (stW.writeMe === 'contacts' || stW.writeMe === 'favorites') { if (myContactDigits().indexOf(fromDigits) === -1) return; }
    var chat = ensureOnlineChat({ digits: fromDigits, phone: '+' + fromDigits, name: p.fromName, username: p.fromUsername, about: p.fromAbout || '', verified: !!p.fromVerified, dev: !!p.fromDev, hidePhone: !!p.fromHidePhone, hideUsername: !!p.fromHideUsername, hideAvatar: !!p.fromHideAvatar, hideAbout: !!p.fromHideAbout });
    if (!chat) return;
    var active = isActive(chat.id) && isAppFocused() && !$('#chatView').hidden;
    var text = 'Пропущенный звонок';
    var evtTime = p.time || Date.now();
    /* Один и тот же пропущенный звонок не должен задваиваться (например, если retained-событие пришло повторно). */
    var already = chat.messages.some(function (x) { return x.systemCall && x.text === text && Math.abs((x.time || 0) - evtTime) < 120000; });
    if (already) return;
    pushMessage(chat.id, { from: chat.id, type: 'text', text: text, time: evtTime, read: active, systemCall: true });
    setPreview(chat.id, text);
    if (!active) chat.unread = (chat.unread || 0) + 1;
    renderList();
    if (isActive(chat.id)) { renderHeader(); renderMessages(); }
    save();
    if (!active) {
      try { if (state.profile.sound !== false) playNotifySound(); } catch (e) {}
      notifyDesktop(chat, 'Пропущенный звонок · Telegram You');
      toast(chat.name + ': пропущенный звонок');
    }
  }
  function callPeerEvent(p, fromDigits) {
    var action = p.action || '';
    if (action === 'call') {
      /* Звонок, который звонил больше минуты назад (retained с брокера), уже не актуален — не звоним, а пишем «Пропущенный звонок». */
      if (p.time && Date.now() - p.time > 60000) { missedCallEvent(p, fromDigits); return; }
      incomingCall(p); return;
    }
    if (action === 'missed') { missedCallEvent(p, fromDigits); return; }
    if (!callState.active) return;
    if (p.callId && p.callId !== callState.callId) return;
    if (callState.peer && fromDigits !== callState.peer) return;
    if (action === 'accept') {
      if (callState.dir === 'out' && !callState.connected) {
        if (callState.answerTimer) { clearTimeout(callState.answerTimer); callState.answerTimer = null; }
        stopRingTone();
        callState.connected = true; callState.started = Date.now();
        $('#callStatus').textContent = '00:00';
        startCallerWebRTC();
      }
      return;
    }
    if (action === 'decline') {
      if (callState.dir === 'out') { stopRingTone(); toast('Собеседник отклонил звонок'); finishCall('Звонок отклонён', 'Звонок отклонён'); }
      else { stopRingTone(); finishCall('Звонок отклонён', 'Звонок отклонён'); }
      return;
    }
    if (action === 'end') {
      stopRingTone();
      var wasConnected = callState.connected;
      var sec = callState.started ? Math.floor((Date.now() - callState.started) / 1000) : 0;
      if (typeof p.dur === 'number' && p.dur >= 0) sec = p.dur;
      var lbl = wasConnected ? 'Звонок завершён · ' + fmtDur(sec) : 'Звонок отменён';
      toast(lbl);
      finishCall('end', lbl);
      return;
    }
    if (action === 'sdp' && p.sdp && callState.pc) {
      try {
        if (p.sdp.type === 'offer') {
          callState.pc.setRemoteDescription(new RTCSessionDescription(p.sdp)).then(function () {
            /* Кандидаты звонящего могли прийти раньше offer — применяем их сразу после установки удалённого описания. */
            (callState.pendingCandidates || []).forEach(function (c) { try { callState.pc.addIceCandidate(new RTCIceCandidate(c)); } catch (e) {} });
            callState.pendingCandidates = [];
            return callState.pc.createAnswer();
          }).then(function (ans) { return callState.pc.setLocalDescription(ans); }).then(function () {
            callSignal('sdp', { sdp: { type: callState.pc.localDescription.type, sdp: callState.pc.localDescription.sdp } });
          }).catch(function (e) {});
        } else if (p.sdp.type === 'answer') {
          callState.pc.setRemoteDescription(new RTCSessionDescription(p.sdp)).then(function () {
            (callState.pendingCandidates || []).forEach(function (c) { try { callState.pc.addIceCandidate(new RTCIceCandidate(c)); } catch (e) {} });
            callState.pendingCandidates = [];
          }).catch(function (e) {});
        }
      } catch (e) {}
      return;
    }
    if (action === 'candidate' && p.candidate) {
      if (callState.pc && callState.pc.remoteDescription && callState.pc.remoteDescription.type) { try { callState.pc.addIceCandidate(new RTCIceCandidate(p.candidate)); } catch (e) {} }
      else { callState.pendingCandidates = callState.pendingCandidates || []; callState.pendingCandidates.push(p.candidate); }
      return;
    }
  }
  function drawWave() {
    var cv = $('#callWave');
    var ctx = cv.getContext('2d');
    if (!ctx) return;
    var t = 0;
    (function frame() {
      if (!callState.active) return;
      t += 0.06;
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.strokeStyle = '#7B3FB8'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath();
      for (var x = 0; x <= cv.width; x += 4) {
        var y = cv.height / 2 + Math.sin(x * 0.035 + t) * 9 * Math.sin(x * 0.012 + t * 0.7) + Math.sin(x * 0.11 + t * 1.6) * 3;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      callState.raf = requestAnimationFrame(frame);
    })();
  }

  /* ---------- Модальные окна ---------- */
  var modal = $('#modal');
  function openModal(html, cls) {
    $('#modalBody').innerHTML = html;
    $('#modalCard').className = 'modal-card' + (cls ? ' ' + cls : '');
    modal.hidden = false;
    setTimeout(function () {
      var first = modal.querySelector('input, button:not(.modal-x)');
      if (first) first.focus();
    }, 30);
  }
  function closeModal() { modal.hidden = true; $('#modalBody').innerHTML = ''; }
  /* Просмотр фото на весь экран (по нажатию на фото в чате). */
  function openPhotoView(m) {
    if (!m || !m.file) return;
    openModal('<div class="photo-view"><img src="' + esc(m.file) + '" alt="Фото">' +
      (m.caption ? '<div class="photo-caption">' + fmtText(m.caption) + '</div>' : '') +
      '<div class="photo-view-hint">Нажмите на фото, чтобы скачать</div></div>', 'wide');
    var imgEl = $('#modalBody .photo-view img');
    if (imgEl) imgEl.addEventListener('click', function (ev) { ev.stopPropagation(); downloadFile(m); });
  }

  var newChatState = { type: 'group' };
  function usernameOwner(uname) {
    uname = sanitizeUsername(uname);
    if (!uname) return null;
    var found = null;
    state.order.forEach(function (id) { var c = getChat(id); if (c && c.username && c.username.toLowerCase() === uname) found = c; });
    if (found) return { kind: 'chat', chat: found };
    var pub = PUBLIC_DIR.filter(function (p) { return p.username.toLowerCase() === uname; })[0];
    if (pub) return { kind: 'public', pub: pub };
    return null;
  }
  function newChatTypeUi(type) {
    if (type !== 'group' && type !== 'channel') type = 'group';
    newChatState.type = type;
    Array.prototype.forEach.call(document.querySelectorAll('#newTypeRow .new-type'), function (b) {
      var on = b.getAttribute('data-newtype') === type;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    var nameLbl = $('#newNameLbl'), go = $('#newNameGo');
    if (nameLbl) nameLbl.textContent = type === 'group' ? 'Название группы' : 'Название канала';
    if (go) go.textContent = type === 'group' ? 'Создать группу' : 'Создать канал';
    var nameInput = $('#newNameInput');
    if (nameInput) nameInput.placeholder = type === 'group' ? 'Например, Книжный клуб' : 'Например, Новости двора';
  }
  function createNewChatEntity() {
    var type = newChatState.type === 'channel' ? 'channel' : 'group';
    var raw = ($('#newNameInput').value || '').trim();
    if (!raw) { toast('Введите название'); return; }
    var un = sanitizeUsername($('#newUsernameInput') ? $('#newUsernameInput').value : '');
    var about = ($('#newAboutInput') ? $('#newAboutInput').value : '').trim();
    if (type === 'user') { toast('Личные чаты отключены — создайте группу или канал'); return; }
    if (un) {
      var owner = usernameOwner(un);
      if (owner) { toast('Юзернейм @' + un + ' уже занят'); return; }
    }
    var id = (type === 'group' ? 'g_' : 'ch_') + uid();
    var chat = {
      id: id, type: type, name: raw,
      username: un || makeUsername(raw),
      about: about,
      avatar: makePeerAvatar(raw),
      status: type === 'group' ? 'Группа · 1 участник' : 'Канал · 0 подписчиков',
      pinned: false, muted: false, unread: 0, draft: '', messages: [],
      createdBy: myDigits() || 'me'
    };
    if (type === 'group') chat.members = [state.profile.name || 'Вы'];
    state.chats[id] = chat;
    var savedIdx = state.order.indexOf('saved');
    state.order.splice(savedIdx === -1 ? 0 : savedIdx + 1, 0, id);
    closeModal();
    selectChat(id);
    save();
    publishChannelsIndex();
    toast(type === 'group' ? 'Группа «' + raw + '» создана' : 'Канал «' + raw + '» создан');
  }
  function openNewChat() {
    newChatState.type = 'group';
    openModal(
      '<h3>Новый чат</h3><p class="sub">Создайте группу или канал. Личные чаты отключены. Всё хранится только на этом компьютере.</p>' +
      '<div class="new-type-row" id="newTypeRow" role="tablist" aria-label="Тип чата">' +
        '<button type="button" class="new-type active" data-newtype="group" role="tab" aria-selected="true">Группа</button>' +
        '<button type="button" class="new-type" data-newtype="channel" role="tab" aria-selected="false">Канал</button>' +
      '</div>' +
      '<div class="field"><label for="newNameInput" id="newNameLbl">Название группы</label><input class="input" id="newNameInput" placeholder="Например, Книжный клуб" autocomplete="off" maxlength="64"></div>' +
      '<div class="field"><label for="newUsernameInput">Имя пользователя (@username) — необязательно</label><input class="input" id="newUsernameInput" placeholder="@username" autocomplete="off" maxlength="33"></div>' +
      '<div class="field"><label for="newAboutInput">Описание — необязательно</label><input class="input" id="newAboutInput" placeholder="О чём чат или канал" autocomplete="off" maxlength="120"></div>' +
      '<div class="modal-actions"><button type="button" class="btn ghost" data-modal-close>Отмена</button><button type="button" class="btn" id="newNameGo">Создать группу</button></div>', 'wide');
    $('#newTypeRow').addEventListener('click', function (e) {
      var b = e.target.closest('.new-type');
      if (b) newChatTypeUi(b.getAttribute('data-newtype'));
    });
    $('#newNameGo').addEventListener('click', createNewChatEntity);
    $('#newNameInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') createNewChatEntity(); });
    $('#newUsernameInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') createNewChatEntity(); });
    setTimeout(function () { try { $('#newNameInput').focus(); } catch (e) {} }, 60);
  }
  function startChatWith(name, presetUsername, presetAbout) {
    var raw = (name || '').trim();
    var unameQ = raw.replace(/^@+/, '').toLowerCase();
    name = raw.replace(/^@/, '').trim();
    if (!name) { toast('Введите имя или @username'); return; }
    var found = state.order.map(getChat).filter(function (c) { return c.name.toLowerCase() === name.toLowerCase() || (unameQ && c.username && c.username.toLowerCase() === unameQ); })[0];
    if (found) { closeModal(); selectChat(found.id); return; }
    if (raw.charAt(0) === '@' && findPublic(unameQ)) { closeModal(); openPublicChat(unameQ); return; }
    var id = 'u' + uid();
    var uname = sanitizeUsername(presetUsername || '');
    if (uname) {
      var busy = state.order.some(function (cid) { var x = getChat(cid); return x && x.username && x.username.toLowerCase() === uname; });
      if (busy) uname = '';
    }
    state.chats[id] = { id: id, type: 'user', name: name, username: uname || makeUsername(name), about: presetAbout || '', avatar: makePeerAvatar(name), status: 'был(а) давно', pinned: false, muted: false, unread: 0, draft: '', messages: [] };
    state.order.unshift(id);
    closeModal();
    selectChat(id);
    save();
    toast('Чат с «' + name + '» создан');
  }

  /* ---------- Настройки как вкладка со страницами ---------- */
  var settingsState = { page: 'main' };
  var SET_TITLES = { main: 'Настройки', profile: 'Профиль', appearance: 'Оформление', notifications: 'Уведомления и ввод', privacy: 'Конфиденциальность', security: 'Безопасность', data: 'Данные и память', about: 'О программе' };
  var SET_ACCENTS = [['sky', '#7B3FB8'], ['leaf', '#5E2A93'], ['sun', '#FF8FC4'], ['berry', '#A23B7B']];
  var SET_THEMES = [['dark', 'Тёмная'], ['light', 'Светлая'], ['ocean', 'Океан'], ['sunset', 'Закат']];

  function settingsOpts(S, key, list) {
    return list.map(function (o) { return '<option value="' + o[0] + '"' + (S[key] === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('');
  }
  function settingsSw(S, key, id, label) {
    return '<div class="set-row"><span class="set-label" id="' + id + 'Lbl">' + label + '</span><button type="button" class="switch" id="' + id + '" data-setting="' + key + '" role="switch" aria-labelledby="' + id + 'Lbl" aria-checked="' + (S[key] ? 'true' : 'false') + '"></button></div>';
  }
  function settingsSel(S, key, label, list, id) {
    return '<div class="set-row"><label for="' + id + '">' + label + '</label><select class="set-select" id="' + id + '" data-setting="' + key + '">' + settingsOpts(S, key, list) + '</select></div>';
  }

  function settingsPageHtml(page) {
    var S = state.profile.settings || (state.profile.settings = defaultSettings());
    if (page === 'profile') {
      return '<div class="set-card"><h4>Профиль</h4>' +
        '<div class="avatar-edit"><div class="avatar avatar-96" id="setAvatarPreview">' + (state.profile.avatarPhoto ? '<img src="' + esc(state.profile.avatarPhoto) + '" alt="">' : badgeSvg((state.profile.name || 'Г').charAt(0).toUpperCase(), 'sky')) + '</div>' +
          '<div class="avatar-edit-btns"><button type="button" class="btn sm" id="setAvatarPick">Загрузить фото</button>' +
          (state.profile.avatarPhoto ? '<button type="button" class="btn ghost sm" id="setAvatarRemove">Убрать фото</button>' : '') +
          '</div><input type="file" id="setAvatarFile" accept="image/*" hidden></div>' +
        '<div class="field"><label for="setUsername">Имя пользователя (@username)</label><input class="input" id="setUsername" maxlength="33" value="@' + esc(state.profile.username || 'alexey') + '"></div>' +
        '<div class="field"><label for="setName">Ваше имя</label><input class="input" id="setName" maxlength="32" value="' + esc(state.profile.name) + '"></div>' +
        '<div class="field"><label for="setStatus">Статус</label><input class="input" id="setStatus" maxlength="64" value="' + esc(state.profile.status) + '"></div>' +
        '<div class="field"><label for="setAbout">О себе</label><textarea class="input" id="setAbout" rows="3" maxlength="200" placeholder="Расскажите о себе">' + esc(state.profile.about || '') + '</textarea></div>' +
        '<p class="set-note">Изменения сохраняются автоматически. Имя, @username, описание и аватарку видят другие пользователи в онлайн-профиле — скрыть их можно в «Конфиденциальности».</p></div>';
    }
    if (page === 'appearance') {
      return '<div class="set-card"><h4>Тема</h4><div class="wall-grid">' + SET_THEMES.map(function (t) {
          return '<button type="button" class="wall-opt wp-' + t[0] + (state.profile.theme === t[0] ? ' sel' : '') + '" data-theme="' + t[0] + '"><span>' + t[1] + '</span></button>';
        }).join('') + '</div></div>' +
        '<div class="set-card"><h4>Цвет акцента</h4><div class="acc-grid">' + SET_ACCENTS.map(function (a) {
          return '<button type="button" class="acc-opt' + (state.profile.accent === a[0] ? ' sel' : '') + '" data-accent="' + a[0] + '" style="background:' + a[1] + '" aria-label="' + a[0] + '"></button>';
        }).join('') + '</div></div>';
    }
    if (page === 'notifications') {
      return '<div class="set-card"><h4>Уведомления и ввод</h4>' +
        '<div class="set-row"><span class="set-label" id="setSoundLbl">Звуки уведомлений</span><button type="button" class="switch" id="setSound" role="switch" aria-labelledby="setSoundLbl" aria-checked="' + (state.profile.sound ? 'true' : 'false') + '"></button></div>' +
        settingsSw(S, 'enterSend', 'setEnterSend', 'Отправлять сообщение по Enter') +
        '<p class="set-note">Если выключить — отправка будет по Ctrl+Enter, а Enter станет переносить строку.</p></div>' +
        '<div class="set-card"><h4>Уведомления на компьютере</h4>' +
        settingsSw(S, 'desktopNotify', 'setDeskNotify', 'Показывать уведомления Windows') +
        '<div class="field" style="margin:8px 0 0"><button type="button" class="btn ghost sm" id="setNotifyPerm">Разрешить уведомления в системе</button></div>' +
        '<p class="set-note" id="notifyPermNote">' + notifyPermText() + '</p></div>' +
        '<div class="set-card"><h4>Быстрые ответы</h4>' +
        '<p class="set-note">Наберите «/» в поле сообщения — появятся быстрые ответы. Один ответ — одна строка.</p>' +
        '<div class="field"><textarea class="input" id="setQuickReplies" rows="5" maxlength="600">' + esc((S.quickReplies || []).join('\n')) + '</textarea></div></div>';
    }
    if (page === 'privacy') {
      return '<div class="set-card"><h4>Конфиденциальность</h4>' +
        settingsSel(S, 'profileVisible', 'Кто видит мой профиль', [['all', 'Все'], ['contacts', 'Только контакты'], ['nobody', 'Никто']], 'setProfileVisible') +
        settingsSel(S, 'lastSeen', 'Последняя активность', [['all', 'Все'], ['contacts', 'Только контакты'], ['nobody', 'Никто']], 'setLastSeen') +
        settingsSel(S, 'writeMe', 'Кто может мне писать', [['all', 'Все'], ['contacts', 'Только контакты'], ['favorites', 'Только избранные']], 'setWriteMe') +
        settingsSw(S, 'onlineStatus', 'setOnline', 'Показывать, что я в сети') +
        settingsSw(S, 'readReceipts', 'setReceipts', 'Отправлять отчёт о прочтении') +
        '</div>' +
        '<div class="set-card"><h4>Кто видит данные профиля</h4>' +
        settingsSel(S, 'visPhone', 'Номер телефона', [['all', 'Все'], ['contacts', 'Только контакты'], ['nobody', 'Никто']], 'setVisPhone') +
        settingsSel(S, 'visUsername', '@username', [['all', 'Все'], ['contacts', 'Только контакты'], ['nobody', 'Никто']], 'setVisUsername') +
        settingsSel(S, 'visAvatar', 'Аватарка', [['all', 'Все'], ['contacts', 'Только контакты'], ['nobody', 'Никто']], 'setVisAvatar') +
        settingsSel(S, 'visAbout', 'Описание «О себе»', [['all', 'Все'], ['contacts', 'Только контакты'], ['nobody', 'Никто']], 'setVisAbout') +
        '<p class="set-note">«Только контакты» — данные видят те, с кем у вас уже есть личный чат в Telegram You или кто добавлен в контакты; остальные увидят «скрыто», а вместо аватарки — базовую картинку. «Никто» — скрыто от всех. Самому себе данные всегда видны. Номер по-прежнему используется для входа и для того, чтобы вас могли найти по номеру.</p></div>' +
        '<div class="set-card"><h4>Заблокированные</h4>' + (GLOBAL.blocked.length ? GLOBAL.blocked.map(function (b) { return '<div class="set-row"><span class="set-label">' + esc(b.name || ('+' + b.digits)) + ' <span class="sub">+' + esc(b.digits) + '</span></span><button type="button" class="btn ghost sm" data-unblock="' + esc(b.digits) + '">Разблокировать</button></div>'; }).join('') : '<p class="set-note" style="margin:0">Никого нет. Заблокировать человека можно в его профиле (кнопка «Заблокировать»).</p>') + '</div>';
    }
    if (page === 'security') {
      return '<div class="set-card"><h4>Безопасность</h4>' +
        settingsSw(S, 'twoFactor', 'set2FA', 'Двухэтапная аутентификация') +
        settingsSw(S, 'passcode', 'setPasscode', 'Код-пароль при входе') +
        settingsSel(S, 'autoLock', 'Автоблокировка', [['never', 'Никогда'], ['1', 'Через 1 минуту'], ['5', 'Через 5 минут'], ['15', 'Через 15 минут']], 'setAutoLock') +
        settingsSel(S, 'autoDelete', 'Автоудаление сообщений', [['off', 'Выкл.'], ['1', 'За 1 день'], ['7', 'За 7 дней'], ['30', 'За 30 дней']], 'setAutoDelete') +
        '</div>' +
        '<div class="set-card"><h4>Активные сеансы</h4>' +
        '<div class="session-row"><span>Это устройство</span><span>Windows · Microsoft Edge · сейчас</span></div>' +
        '<div class="field" style="margin:8px 0 0"><button type="button" class="btn ghost sm" id="setEndSessions">Завершить другие сеансы</button></div></div>';
    }
    if (page === 'data') {
      return '<div class="set-card"><h4>Данные и память</h4>' +
        '<div class="info-row"><span>Номер телефона</span><span>' + esc(state.profile.phone || '—') + '</span></div>' +
        settingsSel(S, 'mediaKeep', 'Хранить медиа', [['week', '1 неделя'], ['month', '1 месяц'], ['forever', 'Бессрочно']], 'setMediaKeep') +
        settingsSel(S, 'interfaceLang', 'Язык интерфейса', [['ru', 'Русский']], 'setLang') +
        '<div class="field" style="margin:8px 0 0"><button type="button" class="btn ghost sm" id="setClearCache">Очистить кэш погоды и автобусов</button></div>' +
        '<div class="field" style="margin:8px 0 0"><button type="button" class="btn ghost sm" id="setBackupExport">Скачать резервную копию</button></div>' +
        '<div class="field" style="margin:8px 0 0"><button type="button" class="btn ghost sm" id="setBackupImport">Восстановить из копии</button></div><input type="file" id="setBackupFile" accept=".json,application/json" hidden>' +
        '<p class="set-note">Сообщения и настройки хранятся на этом компьютере.</p></div>' +
        '<div class="set-card"><h4>Сброс</h4>' +
        '<p class="set-note">Удалит все чаты, сообщения и настройки на этом компьютере и вернёт исходные данные.</p>' +
        '<div class="field" style="margin:6px 0 0"><button type="button" class="btn ghost sm danger" id="setReset">Сбросить всё</button></div></div>' +
        '<div class="set-card"><h4>Аккаунт</h4>' +
        '<p class="set-note">Вход выполнен по номеру ' + esc(state.profile.phone || '—') + '.</p>' +
        '<div class="field" style="margin:6px 0 0"><button type="button" class="btn ghost sm" id="setLogout">Выйти из аккаунта</button></div></div>';
    }
    if (page === 'about') {
      return '<div class="set-card"><h4>О программе</h4>' +
        '<div class="info-row"><span>Приложение</span><span>Telegram You</span></div>' +
        '<div class="info-row"><span>Версия</span><span>' + APP_VERSION + (isAndroidApp() ? ' · Android' : (isIOS() ? ' · iOS' : '')) + '</span></div>' +
        '<div class="info-row"><span>Режим</span><span id="aboutNetMode">' + onlineModeLabel() + '</span></div>' +
        '<div class="info-row"><span>Погода</span><span>Open-Meteo</span></div>' +
        '<div class="field" style="margin:10px 0 0"><button type="button" class="btn ghost sm" id="setCheckUpdate">Проверить обновления</button></div>' +
        '<p class="set-note" id="aboutUpdateNote" style="margin-top:6px"></p>' +
        '<p class="set-note" style="margin-top:8px">Онлайн-мессенджер в стиле Material 3 Expressive. Работает только через интернет: сообщения, поиск людей по номеру телефона и прогноз погоды идут в реальном времени.</p></div>';
    }
    var initial = (state.profile.name || 'Г').charAt(0).toUpperCase();
      var accOthers = accList();
      var accHtml = '<div class="settings-group"><h4>Аккаунты</h4>' +
        '<div class="set-card" style="margin-bottom:8px"><div class="set-row"><span class="set-label"><b>' + esc(state.profile.name || 'Аккаунт') + '</b>' + (state.profile.username ? ' · @' + esc(state.profile.username) : '') + ' · ' + esc(state.profile.phone || '') + ' — текущий</span></div></div>' +
        accOthers.map(function (a) {
          return '<div class="set-row acc-row" style="display:flex;align-items:center;gap:8px;padding:6px 2px"><span class="set-label" style="flex:1;min-width:0"><b>' + esc(a.name) + '</b>' + (a.username ? ' · @' + esc(a.username) : '') + '</span>' +
            '<button type="button" class="btn sm" data-acc-switch="' + esc(a.key) + '">Переключиться</button>' +
            '<button type="button" class="btn ghost sm" data-acc-remove="' + esc(a.key) + '" title="Убрать аккаунт с устройства" aria-label="Убрать аккаунт">×</button></div>';
        }).join('') +
        '<div class="field" style="margin:8px 0 0"><button type="button" class="btn ghost sm" data-acc-add="1">Добавить аккаунт</button></div>' +
        '<p class="set-note">Аккаунты хранятся только на этом устройстве. Переписка и настройки каждого аккаунта сохраняются отдельно — переключение мгновенное.</p></div>';
      return '<div class="set-card set-hero">' + avatarHtml({ avatar: profileAvatar() }, 'set-avatar') +
        '<div class="set-hero-text"><b>' + esc(state.profile.name) + nameBadgesHtml(state.profile) + '</b><span>' + esc(state.profile.status || '') + '</span></div></div>' +
      accHtml +
      '<div class="settings-group">' +
        '<button type="button" class="set-link" data-set-page="profile"><span class="ico"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg></span><span class="txt"><b>Профиль</b><span class="sub">Имя и статус</span></span><span class="chev">›</span></button>' +
        '<button type="button" class="set-link" data-set-page="appearance"><span class="ico"><svg viewBox="0 0 24 24"><path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 2.3-1 2.3-2.2 0-1-.6-1.5-.6-2.4 0-1 .8-1.6 1.9-1.6h1.7A3.7 3.7 0 0 0 21 10.6C21 6.5 17 3.5 12 3.5z"/><circle cx="7.8" cy="11" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15" cy="7.5" r="1"/></svg></span><span class="txt"><b>Оформление</b><span class="sub">Тёмная или светлая тема, акцент</span></span><span class="chev">›</span></button>' +
        '<button type="button" class="set-link" data-set-page="notifications"><span class="ico"><svg viewBox="0 0 24 24"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg></span><span class="txt"><b>Уведомления и ввод</b><span class="sub">Звуки, отправка по Enter</span></span><span class="chev">›</span></button>' +
      '</div>' +
      '<div class="settings-group"><h4>Приватность и безопасность</h4>' +
        '<button type="button" class="set-link" data-set-page="privacy"><span class="ico"><svg viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="10" rx="3"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></svg></span><span class="txt"><b>Конфиденциальность</b><span class="sub">Профиль, активность, отчёты о прочтении</span></span><span class="chev">›</span></button>' +
        '<button type="button" class="set-link" data-set-page="security"><span class="ico"><svg viewBox="0 0 24 24"><path d="M12 3.5 19 6v5.5c0 4.2-2.9 7.4-7 8.5-4.1-1.1-7-4.3-7-8.5V6l7-2.5z"/><path d="m9 12 2.2 2.2L15.5 10"/></svg></span><span class="txt"><b>Безопасность</b><span class="sub">Двухэтапная аутентификация, код-пароль, сеансы</span></span><span class="chev">›</span></button>' +
      '</div>' +
      '<div class="settings-group">' +
        '<button type="button" class="set-link" data-set-page="data"><span class="ico"><svg viewBox="0 0 24 24"><ellipse cx="12" cy="6.5" rx="6.5" ry="2.8"/><path d="M5.5 6.5v11c0 1.6 2.9 2.8 6.5 2.8s6.5-1.2 6.5-2.8v-11"/><path d="M5.5 12c0 1.6 2.9 2.8 6.5 2.8s6.5-1.2 6.5-2.8"/></svg></span><span class="txt"><b>Данные и память</b><span class="sub">Медиа, кэш, сброс</span></span><span class="chev">›</span></button>' +
        '<button type="button" class="set-link" data-set-page="about"><span class="ico"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 7.6v.2"/></svg></span><span class="txt"><b>О программе</b><span class="sub">Версия и режим работы</span></span><span class="chev">›</span></button>' +
      '</div>';
  }

  function renderSettingsPage(page, dir) {
    var body = $('#settingsBody');
    var view = $('#settingsView');
    if (!body || !view) return;
    settingsState.page = page || 'main';
    $('#settingsTitle').textContent = SET_TITLES[settingsState.page] || 'Настройки';
    view.classList.toggle('subpage', settingsState.page !== 'main');
    body.innerHTML = settingsPageHtml(settingsState.page);
    body.scrollTop = 0;
    body.classList.remove('page-right', 'page-left');
    void body.offsetWidth;
    body.classList.add(dir === 'left' ? 'page-left' : 'page-right');
  }

  function settingsNavigate(page) {
    if (!SET_TITLES[page]) page = 'main';
    if (page === settingsState.page) return;
    var dir = settingsState.page === 'main' ? 'right' : (page === 'main' ? 'left' : 'right');
    renderSettingsPage(page, dir);
  }

  function openSettingsTab(page) {
    var prevNav = state.session.nav;
    state.session.nav = 'settings';
    setActiveNav('settings');
    $('#noChat').hidden = true;
    $('#chatView').hidden = true;
    $('#cityView').hidden = true;
    $('#settingsView').hidden = false;
    // На телефоне колонка .main видна только с классом chat-open — иначе настройки не открываются.
    $('#appFrame').classList.add('chat-open');
    playView($('#settingsView'), navDir(prevNav, 'settings'));
    settingsState.page = '';
    renderSettingsPage(page || 'main', 'right');
    save();
  }

  function bindSettingsTab() {
    var view = $('#settingsView');
    if (!view) return;
    view.addEventListener('click', function (e) {
      var ub = e.target.closest('[data-unblock]');
      if (ub) { unblockUser(ub.getAttribute('data-unblock')); renderSettingsPage('privacy', 'left'); toast('Пользователь разблокирован'); return; }
      var accSw = e.target.closest('[data-acc-switch]');
      if (accSw) { switchAccount(accSw.getAttribute('data-acc-switch')); return; }
      var accRm = e.target.closest('[data-acc-remove]');
      if (accRm) { removeAccount(accRm.getAttribute('data-acc-remove')); return; }
      if (e.target.closest('[data-acc-add]')) { addAccount(); return; }
      var link = e.target.closest('[data-set-page]');
      if (link) { settingsNavigate(link.getAttribute('data-set-page')); return; }
      if (e.target.closest('#settingsBack')) { settingsNavigate('main'); return; }
      if (e.target.closest('#setPasscode')) {
        var SPc = state.profile.settings || (state.profile.settings = defaultSettings());
        if (SPc.passcode && state.profile.pin) {
          if (!window.confirm('Отключить код-пароль при входе?')) return;
          SPc.passcode = false; state.profile.pin = '';
          toast('Код-пароль отключён');
        } else {
          var np = window.prompt('Придумайте код-пароль из 4 цифр', '');
          if (np === null) return;
          np = String(np).replace(/\D/g, '').slice(0, 4);
          if (np.length !== 4) { toast('Нужно ровно 4 цифры'); return; }
          SPc.passcode = true; state.profile.pin = np;
          toast('Код-пароль установлен');
        }
        save();
        renderSettingsPage('security', 'left');
        return;
      }
      if (e.target.closest('#setAvatarPick')) { var fi = $('#setAvatarFile'); if (fi) fi.click(); return; }
      if (e.target.closest('#setAvatarRemove')) {
        state.profile.avatarPhoto = '';
        applyProfile(); save();
        renderSettingsPage('profile', 'right');
        toast('Фото профиля удалено');
        return;
      }
      var w = e.target.closest('[data-theme]');
      if (w) {
        state.profile.theme = w.getAttribute('data-theme');
        Array.prototype.forEach.call(document.querySelectorAll('#settingsView [data-theme]'), function (x) { x.classList.toggle('sel', x === w); });
        applyTheme();
        save();
        return;
      }
      var a = e.target.closest('[data-accent]');
      if (a) {
        state.profile.accent = a.getAttribute('data-accent');
        Array.prototype.forEach.call(document.querySelectorAll('#settingsView [data-accent]'), function (x) { x.classList.toggle('sel', x === a); });
        applyAccent();
        save();
        return;
      }
      var swEl = e.target.closest('.switch[data-setting]');
      if (swEl) {
        var S = state.profile.settings || (state.profile.settings = defaultSettings());
        var sk = swEl.getAttribute('data-setting');
        S[sk] = !S[sk];
        swEl.setAttribute('aria-checked', S[sk] ? 'true' : 'false');
        if (sk.indexOf('hide') === 0) publishDir();
        if (sk === 'onlineStatus' || sk === 'lastSeen' || sk === 'readReceipts') { publishPresence(true); bgReportState(); }
        save();
        return;
      }
      if (e.target.closest('#setSound')) {
        state.profile.sound = !state.profile.sound;
        var snd = $('#setSound');
        if (snd) snd.setAttribute('aria-checked', String(state.profile.sound));
        save();
        return;
      }
      if (e.target.closest('#setEndSessions')) {
        toast('Других активных сеансов нет — вы входите только на этом устройстве');
        return;
      }
      if (e.target.closest('#setClearCache')) {
        try {
          store && store.removeItem('telegramyou.weather.v1');
          store && store.removeItem('telegramyou.weather.v2');
          store && store.removeItem(CITY_KEY);
        } catch (err) {}
        cityState.map = {};
        cityState.loading = {};
        toast('Кэш погоды и автобусов очищен');
        return;
      }
      if (e.target.closest('#setNotifyPerm')) {
        if (typeof Notification === 'undefined') { toast('Уведомления не поддерживаются'); return; }
        try {
          Notification.requestPermission().then(function (perm) {
            renderSettingsPage('notifications', 'left');
            toast(perm === 'granted' ? 'Уведомления разрешены' : 'Уведомления не разрешены');
          }).catch(function () {});
        } catch (e) { toast('Не удалось запросить разрешение'); }
        return;
      }
      if (e.target.closest('#setBackupExport')) { exportBackup(); return; }
      if (e.target.closest('#setBackupImport')) { var bf = $('#setBackupFile'); if (bf) bf.click(); return; }
      if (e.target.closest('#setCheckUpdate')) { checkAppUpdate(true); return; }
      if (e.target.closest('#setLogout')) {
        if (!window.confirm('Выйти из аккаунта? Потребуется снова войти по номеру телефона.')) return;
        accSaveCurrent();
        unpublishDir();
        state.profile.loggedIn = false;
        state.session.nav = 'chats';
        save();
        subscribeOwn();
        showAuth('phone');
        return;
      }
      if (e.target.closest('#setReset')) {
        if (!window.confirm('Сбросить все чаты и настройки к исходным? Это действие нельзя отменить.')) return;
        unpublishDir();
        state = seedState();
        NET.ownDigits = '';
        state.session.selectedId = 'saved';
        state.session.nav = 'settings';
        applyTheme(); applyAccent(); applyProfile(); renderList(); renderHeader(); renderMessages(); renderInfo();
        settingsState.page = '';
        renderSettingsPage('main', 'left');
        save();
        toast('Всё сброшено');
      }
    });
    view.addEventListener('change', function (e) {
      if (e.target.id === 'setAvatarFile') {
        var f = e.target.files && e.target.files[0];
        if (f) handleProfileAvatarFile(f);
        e.target.value = '';
        return;
      }
      if (e.target.id === 'setBackupFile') {
        var bfile = e.target.files && e.target.files[0];
        if (bfile) importBackupFile(bfile);
        e.target.value = '';
        return;
      }
      var selEl = e.target.closest('select[data-setting]');
      if (selEl) {
        var S = state.profile.settings || (state.profile.settings = defaultSettings());
        var skey = selEl.getAttribute('data-setting');
        S[skey] = selEl.value;
        if (skey.indexOf('vis') === 0) publishDir();
        if (skey === 'onlineStatus' || skey === 'lastSeen' || skey === 'readReceipts') { publishPresence(true); bgReportState(); }
        save();
        return;
      }
      if (e.target.id === 'setUsername') {
        var un = sanitizeUsername(e.target.value) || 'user';
        state.profile.username = un;
        state.profile.verified = isOwnerUsername(un);
        state.profile.dev = isOwnerUsername(un);
        applyProfile(); renderList(); renderHeader(); renderMessages();
        e.target.value = '@' + un;
        schedulePublishDir();
        save();
      } else if (e.target.id === 'setName') {
        state.profile.name = e.target.value.trim() || 'Гость';
        applyProfile(); renderList(); renderMessages(); save();
      } else if (e.target.id === 'setStatus') {
        state.profile.status = e.target.value.trim();
        renderList(); renderMessages(); save();
      } else if (e.target.id === 'setAbout') {
        state.profile.about = e.target.value.slice(0, 200);
        schedulePublishDir();
        save();
      } else if (e.target.id === 'setQuickReplies') {
        var Sq = state.profile.settings || (state.profile.settings = defaultSettings());
        Sq.quickReplies = e.target.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 30);
        save();
      }
    });
  }

  /* ---------- Профиль другого пользователя (как в Telegram) ---------- */
  function accountProfileData(target) {
    var c = getChat(target);
    if (c) {
      var hf = c.hideFlags || {};
      return { chatId: c.id, digits: normalizePhone(c.phone || ''), name: c.name, username: hf.username ? '' : (c.username || ''), usernameHidden: !!hf.username, about: hf.about ? '' : (c.about || ''), aboutHidden: !!hf.about, phone: hf.phone ? '' : (c.phone || ''), phoneHidden: !!hf.phone, status: c.status || '', type: c.type, online: !!c.online, avatar: c.avatar, verified: !!c.verified, dev: !!c.dev, isMember: false };
    }
    var name = String(target || '');
    var found = state.order.map(getChat).filter(function (x) { return x.type === 'user' && x.name.toLowerCase() === name.toLowerCase(); })[0];
    if (found) {
      return { chatId: found.id, name: found.name, username: found.username || '', about: found.about || '', status: found.status || '', type: 'user', online: !!found.online, avatar: found.avatar, isMember: false };
    }
    var pub = PUBLIC_DIR.filter(function (p) { return p.name.toLowerCase() === name.toLowerCase(); })[0];
    if (pub) {
      return { chatId: null, name: pub.name, username: pub.username, about: pub.about || '', status: pub.status || '', type: pub.type, online: !!pub.online, avatar: makePeerAvatar(pub.name), isMember: true };
    }
    return { chatId: null, name: name, username: baseUsername(name), about: '', status: 'был(а) недавно', type: 'user', online: false, avatar: makePeerAvatar(name), isMember: true };
  }

  function openAccountProfile(target) {
    var p = accountProfileData(target);
    var typeLabel = { user: 'Пользователь', group: 'Групповая группа', channel: 'Канал', bot: 'Бот', service: 'Официальный сервис', saved: 'Избранное' }[p.type] || 'Пользователь';
    if (p.type === 'group') typeLabel = 'Группа';
    var common = [];
    state.order.forEach(function (id) {
      var g = getChat(id);
      if (g && g.type === 'group' && g.id !== p.chatId) {
        if ((g.members && g.members.indexOf(p.name) !== -1) || (p.type === 'user' && g.id === 'flora')) {
          if (common.indexOf(g) === -1 && ((g.members && g.members.indexOf(p.name) !== -1))) common.push(g);
        }
      }
    });
    var avatar = p.chatId ? avatarHtml({ avatar: p.avatar, type: p.type, online: p.online }, 'avatar-96 prof-avatar') : avatarHtml({ avatar: p.avatar, type: p.type, online: p.online }, 'avatar-96 prof-avatar');
    var pDigits = p.type === 'user' ? normalizePhone(p.digits || p.phone || (p.chatId && p.chatId.indexOf('ol_') === 0 ? p.chatId.slice(3) : '')) : '';
    var inContacts = pDigits ? isContact(pDigits) : false;
    var blockedNow = pDigits ? isBlocked(pDigits) : false;
    var actions = '';
    if (p.type === 'user' && p.chatId) {
      actions += '<button type="button" class="btn sm" id="profWrite">Написать сообщение</button>';
      actions += '<button type="button" class="btn sm green" id="profCall">Аудиозвонок</button>';
    } else if (p.type === 'group' || p.type === 'channel' || p.type === 'bot') {
      actions += '<button type="button" class="btn sm" id="profOpen">' + (p.chatId ? 'Открыть чат' : 'Открыть') + '</button>';
    }
    if (p.type === 'user' && pDigits) {
      if (blockedNow) {
        actions += '<button type="button" class="btn sm ghost" id="profUnblock">Разблокировать</button>';
      } else {
        actions += inContacts ? '<button type="button" class="btn sm ghost" id="profContactOff">Убрать из контактов</button>' : '<button type="button" class="btn sm green" id="profContactAdd">Добавить в контакты</button>';
        actions += '<button type="button" class="btn sm danger ghost" id="profBlock">Заблокировать</button>';
      }
      if (p.chatId) actions += '<button type="button" class="btn sm danger ghost" id="profDelete">Удалить чат</button>';
    }
    if (p.username) actions += '<button type="button" class="btn ghost sm" id="profCopy">@' + esc(p.username) + '</button>';
    var html = '<div class="prof-view">' +
      '<div class="prof-hero">' + avatar +
        '<h3 class="prof-name">' + esc(p.name) + nameBadgesHtml(p) + '</h3>' +
        (p.username ? '<div class="prof-username">@' + esc(p.username) + '</div>' : '') +
        (p.status ? '<div class="prof-status' + (p.online ? ' online' : '') + '">' + esc(p.status) + '</div>' : '') +
      '</div>' +
      '<div class="prof-actions">' + actions + '</div>' +
      '<div class="set-card prof-card"><h4>О себе</h4>' +
        '<div class="prof-about">' + (p.about ? esc(p.about) : (p.aboutHidden ? 'Пользователь скрыл описание.' : 'Пользователь пока ничего не рассказал о себе.')) + '</div>' +
      '</div>' +
      (common.length ? '<div class="set-card prof-card"><h4>Общие группы</h4><div class="prof-groups">' + common.map(function (g) {
        return '<button type="button" class="prof-group" data-open-chat="' + esc(g.id) + '">' + avatarHtml(g, '') + '<span><b>' + esc(g.name) + '</b><span>' + esc(g.status || 'Группа') + '</span></span></button>';
      }).join('') + '</div></div>' : '') +
      '<div class="modal-actions"><button type="button" class="btn ghost" data-modal-close>Закрыть</button></div>' +
    '</div>';
    openModal(html);
    var writeBtn = $('#profWrite');
    if (writeBtn) writeBtn.addEventListener('click', function () {
      closeModal();
      if (p.chatId) selectChat(p.chatId); else startChatWith(p.name, p.username);
    });
    var callBtn = $('#profCall');
    if (callBtn) callBtn.addEventListener('click', function () {
      closeModal();
      if (p.chatId) startCall(p.chatId);
    });
    var openBtn = $('#profOpen');
    if (openBtn) openBtn.addEventListener('click', function () {
      closeModal();
      if (p.chatId) selectChat(p.chatId);
      else if (p.username) openPublicChat(p.username);
      else startChatWith(p.name);
    });
    var copyBtn = $('#profCopy');
    if (copyBtn) copyBtn.addEventListener('click', function () {
      var txt = '@' + p.username;
      try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt); } catch (e) {}
      toast(txt + ' скопирован');
    });
    var addCBtn = $('#profContactAdd');
    if (addCBtn) addCBtn.addEventListener('click', function () {
      addContact({ digits: pDigits, name: p.name, username: p.username, about: p.about, verified: p.verified, dev: p.dev, avatar: p.avatar });
      publishDir();
      renderList();
      closeModal();
      toast(p.name + ' добавлен в контакты');
    });
    var offCBtn = $('#profContactOff');
    if (offCBtn) offCBtn.addEventListener('click', function () {
      removeContact(pDigits);
      publishDir();
      renderList();
      closeModal();
      toast(p.name + ' удалён из контактов');
    });
    var blockBtn = $('#profBlock');
    if (blockBtn) blockBtn.addEventListener('click', function () {
      if (!window.confirm('Заблокировать ' + p.name + '? Чат с ним будет удалён, сообщения от него перестанут приходить.')) return;
      blockUser(pDigits, { name: p.name });
      closeModal();
      toast(p.name + ' заблокирован');
    });
    var unblockBtn = $('#profUnblock');
    if (unblockBtn) unblockBtn.addEventListener('click', function () {
      unblockUser(pDigits);
      closeModal();
      renderList();
      toast(p.name + ' разблокирован');
    });
    var delBtn = $('#profDelete');
    if (delBtn) delBtn.addEventListener('click', function () {
      if (!window.confirm('Удалить чат с ' + p.name + '? История переписки будет удалена.' + (inContacts ? ' Контакт останется в списке.' : ''))) return;
      closeModal();
      deleteChat(p.chatId);
      toast('Чат удалён');
    });
    Array.prototype.forEach.call(document.querySelectorAll('.prof-group[data-open-chat]'), function (b) {
      b.addEventListener('click', function () { closeModal(); selectChat(b.getAttribute('data-open-chat')); });
    });
  }

  function openProfile() {
    var openChats = state.order.length;
    var msgs = state.order.reduce(function (s, id) { return s + getChat(id).messages.length; }, 0);
    var S = state.profile.settings || (state.profile.settings = defaultSettings());
    var vPhone = VIS_LABELS[visAud(S, 'phone')] || 'Все', vUser = VIS_LABELS[visAud(S, 'username')] || 'Все', vAva = VIS_LABELS[visAud(S, 'avatar')] || 'Все', vAbout = VIS_LABELS[visAud(S, 'about')] || 'Все';
    openModal(
      '<div style="text-align:center">' + avatarHtml({ avatar: profileAvatar() }, 'avatar-96') + '</div>' +
      '<h3 style="text-align:center;padding-right:0;margin-top:12px">' + esc(state.profile.name) + nameBadgesHtml(state.profile) + '</h3>' +
      '<p class="sub" style="text-align:center;margin-top:-8px">@' + esc(state.profile.username || 'alexey') + '</p>' +
      '<p class="sub" style="text-align:center">' + esc(state.profile.status || '') + '</p>' +
      '<div class="info-sec"><h4>Статистика</h4>' +
      '<div class="info-row"><span>Чатов</span><span>' + openChats + '</span></div>' +
      '<div class="info-row"><span>Сообщений</span><span>' + msgs + '</span></div>' +
      '<div class="info-row"><span>Телефон</span><span>' + esc(state.profile.phone || 'не указан') + '</span></div>' +
      '<div class="info-row"><span>О себе</span><span>' + (state.profile.about ? esc(state.profile.about) : '<i>не заполнено</i>') + '</span></div>' +
      '<div class="info-row"><span>Режим</span><span id="infoNetMode">' + onlineModeLabel() + '</span></div></div>' +
      '<div class="info-sec"><h4>Кто это видит</h4>' +
      '<div class="info-row"><span>Аватарка</span><span>' + vAva + '</span></div>' +
      '<div class="info-row"><span>Номер телефона</span><span>' + vPhone + '</span></div>' +
      '<div class="info-row"><span>@username</span><span>' + vUser + '</span></div>' +
      '<div class="info-row"><span>«О себе»</span><span>' + vAbout + '</span></div></div>' +
      '<div class="modal-actions"><button class="btn ghost" data-modal-close>Закрыть</button><button class="btn" id="profSettings">Настройки</button></div>'
    );
    $('#profSettings').addEventListener('click', function () { closeModal(); openSettingsTab('main'); });
  }

  /* ---------- Темы и профиль ---------- */
  function applyTheme() {
    var theme = state.profile.theme || 'dark';
    document.body.className = 'theme-' + theme;
    var logo = document.querySelector('.brand-logo');
    if (logo) logo.src = theme === 'dark' ? 'assets/logo-dark.svg' : 'assets/logo.svg';
  }
  function applyAccent() {
    var map = {
      sky: ['#7B3FB8', '#C9A6FF', '#5E2A93'],
      leaf: ['#5E2A93', '#C9A6FF', '#3B1351'],
      sun: ['#C2467E', '#FFC7E2', '#8E2C6B'],
      berry: ['#A23B7B', '#EBB0D0', '#6E2452']
    };
    var a = map[state.profile.accent] || map.sky;
    document.documentElement.style.setProperty('--sky', a[0]);
    document.documentElement.style.setProperty('--sky-2', a[1]);
    document.documentElement.style.setProperty('--sky-deep', a[2]);
  }
  function applyProfile() {
    applyTheme(); applyAccent();
    schedulePublishDir();
    var me = state.profile;
    var railImg = $('#railAvatar');
    if (railImg) {
      if (me.avatarPhoto) {
        railImg.src = me.avatarPhoto;
      } else {
        var a = av((me.name || 'Г').charAt(0).toUpperCase(), 'sky');
        var bc = badgeColors('#7B3FB8');
        var svg = encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="32" fill="' + bc.outer + '"/><path d="' + BLOB_D + '" fill="' + bc.inner + '"/><text x="32" y="31" text-anchor="middle" dominant-baseline="central" font-family="Product Sans, Onest, Segoe UI, Arial" font-size="30" font-weight="700" fill="#FFFFFF">' + a.letter.replace(/[<>&]/g, '') + '</text></svg>');
        railImg.src = 'data:image/svg+xml;charset=utf-8,' + svg;
      }
    }
  }

  /* ---------- Всплывающие уведомления ---------- */
  var toastTimer = null;
  function toast(text) {
    var t = $('#toast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  /* ---------- Композер ---------- */
  function autosize() {
    var ta = $('#msgInput');
    ta.style.height = 'auto';
    ta.style.height = Math.min(120, Math.max(22, ta.scrollHeight)) + 'px';
  }

  var EMOJIS = ['😀','😃','😄','😁','😆','😅','😂','🤣','😊','😇','🙂','🙃','😉','😌','😍','🥰','😘','😗','😙','😚','😋','😛','😜','🤪','🤨','🧐','🤓','😎','🥳','😏','😒','😞','😔','😟','😕','🙁','☹️','😣','😖','😫','😩','🥺','😢','😭','😤','😠','😡','🤬','🤯','😳','🥵','🥶','😱','😨','😰','😥','😓','🤗','🤔','🤭','🤫','🤥','😶','😐','😑','😬','🙄','😯','😦','😧','😮','😲','🥱','😴','🤤','😪','😵','🤐','🥴','🤢','🤮','🤧','😷','🤒','🤕','🤑','🤠','😈','👿','👹','👺','🤡','💩','👻','💀','👽','👾','🤖','🎃','😺','😸','😹','😻','😼','😽','🙀','😿','😾','🙈','🙉','🙊','👋','🤚','🖐️','✋','🖖','👌','🤌','🤏','✌️','🤞','🤟','🤘','🤙','👈','👉','👆','🖕','👇','☝️','👍','👎','✊','👊','🤛','🤜','👏','🙌','👐','🤲','🤝','🙏','✍️','💅','🤳','💪','🦾','🦿','🦵','🦶','👂','🦻','👃','🧠','🦷','🦴','👀','👁️','👅','👄','💋','🩸','❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔','❣️','💕','💞','💓','💗','💖','💘','💝','💟','☮️','✨','🌟','⭐','💫','🌈','☀️','🌤️','⛅','🌥️','☁️','🌦️','🌧️','⛈️','🌩️','🌨️','❄️','☃️','⛄','🌬️','💨','🌪️','🌫️','🌊','💧','💦','☔','⚡','🔥','🌟','🌸','🌺','🌻','🌷','🌹','🥀','🌼','🌿','🍀','🍁','🍂','🍃','🌴','🌵','🌾','🌱','🌲','🌳','🌰','🍄','🐚','🪨','🌞','🌝','🌚','💐','🎉','🎊','🎈','🎁','🎀','🪄','✨','🏆','🥇','🎯','🎮','🎲','🎵','🎶','🎧','📱','💻','⌨️','🖥️','🖨️','🖱️','💾','💿','📀','📷','📸','📹','🎥','📞','☎️','📟','📠','📺','📻','🧭','⏰','⌛','⏳','📡','🔋','🔌','💡','🔦','🕯️','🪔','🧯','🛢️','💸','💵','💴','💶','💷','💰','💳','💎','⚖️','🧰','🔧','🔨','⚒️','🛠️','⛏️','🔩','⚙️','🧱','⛓️','🧲','🔫','💣','🧨','🪓','🔪','🗡️','⚔️','🛡️','🚬','⚰️','🏺','🔮','📿','🧿','💈','⚗️','🔭','🔬','🕳️','🩹','🩺','💊','💉','🩸','🧬','🦠','🧫','🧪','🌡️','🧹','🧺','🧻','🚽','🚰','🚿','🛁','🛀','🧼','🪥','🪒','🧽','🪣','🧴','🛎️','🔑','🗝️','🚪','🪑','🛋️','🛏️','🛌','🧸','🪆','🖼️','🪞','🪟','🛍️','🛒','🎁','🎈','🎏','🎀','🪄','🪅','🎊','🎉','🪩','🎎','🏮','🎐','🧧','✉️','📩','📨','📧','💌','📥','📤','📦','🏷️','🪧','📪','📫','📬','📭','📮','📯','📜','📃','📄','📑','🧾','📊','📈','📉','🗒️','🗓️','📆','📅','🗑️','📇','🗃️','🗳️','🗄️','📋','📁','📂','🗂️','🗞️','📰','📓','📔','📒','📕','📗','📘','📙','📚','📖','🔖','🧷','🔗','📎','🖇️','📐','📏','🧮','📌','📍','✂️','🖊️','🖋️','✒️','🖌️','🖍️','📝','✏️','🔍','🔎','🔏','🔐','🔒','🔓','🌐','🌍','🌎','🌏','🗺️','🗾','🧭','🏔️','⛰️','🌋','🗻','🏕️','🏖️','🏜️','🏝️','🏞️','🏟️','🏛️','🏗️','🧱','🏘️','🏚️','🏠','🏡','🏢','🏣','🏤','🏥','🏦','🏨','🏩','🏪','🏫','🏬','🏭','🏯','🏰','💒','🗼','🗽','⛪','🕌','🛕','🕍','⛩️','🕋','⛲','⛺','🌁','🌃','🏙️','🌄','🌅','🌆','🌇','🌉','🎠','🎡','🎢','💈','🎪','🚂','🚃','🚄','🚅','🚆','🚇','🚈','🚉','🚊','🚝','🚞','🚋','🚌','🚍','🚎','🚐','🚑','🚒','🚓','🚔','🚕','🚖','🚗','🚘','🚚','🚛','🚜','🏎️','🏍️','🛵','🦯','🦽','🦼','🛺','🚲','🛴','🛹','🛼','🚏','🛣️','🛤️','🛢️','⛽','🚨','🚥','🚦','🛑','🚧','⚓','⛵','🛶','🚤','🛳️','⛴️','🛥️','🚢','✈️','🛩️','🛫','🛬','🪂','💺','🚁','🚟','🚠','🚡','🛰️','🚀','🛸','🛎️','🧳','⌛','⏳','⌚','⏰','⏱️','⏲️','🕰️','🌡️','☀️','🌝','🌞','🪐','🌑','🌒','🌓','🌔','🌕','🌖','🌗','🌘','🌙','🌚','🌛','🌜','🌡️','⭐','🌟','💫','✨','☄️','💥','🔥','🌪️','🌈','☁️','⛅','⛈️','🌤️','🌥️','🌦️','🌧️','🌨️','🌩️','🌬️','💨','🌊','💧','💦','☔'];

  function toggleEmoji() {
    var p = $('#emojiPanel');
    p.hidden = !p.hidden;
    if (p.hidden) { p.removeAttribute('data-mode'); }
    if (!p.hidden && (p.getAttribute('data-mode') === 'quick' || !p.childNodes.length)) {
      p.removeAttribute('data-mode');
      p.innerHTML = EMOJIS.map(function (e) { return '<button type="button" data-emoji="' + e + '" aria-label="Эмодзи ' + e + '">' + e + '</button>'; }).join('');
      p.setAttribute('data-mode', 'emoji');
    }
    $('#btnEmoji').classList.toggle('on', !p.hidden);
  }

  /* ---------- Закреплённые сообщения и реакции ---------- */
  function renderPinBanner() {
    var chat = activeChat();
    var el = $('#pinBanner');
    if (!el) return;
    var m = chat && chat.pinMsgId ? chat.messages.filter(function (x) { return x.id === chat.pinMsgId; })[0] : null;
    if (!m) { el.hidden = true; el.innerHTML = ''; return; }
    var author = m.from === 'me' ? (state.profile.name || 'Вы') : ((chat.type === 'group' || chat.type === 'channel') ? senderOf(m.from, chat) : chat.name);
    el.innerHTML = '<button type="button" class="pin-jump" id="pinJump"><span class="pin-label">Закреплённое сообщение · ' + esc(author) + '</span><span class="pin-text">' + esc(String(replyPreviewText(m)).replace(/\n/g, ' ').slice(0, 110)) + '</span></button>' +
      '<button type="button" class="icon-btn pin-unpin" id="pinUnpin" title="Открепить" aria-label="Открепить"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>';
    el.hidden = false;
    var jump = $('#pinJump');
    if (jump) jump.addEventListener('click', function () {
      var node = msgEl.querySelector('.msg[data-msg="' + chat.pinMsgId + '"]');
      if (node) {
        node.scrollIntoView({ behavior: 'smooth', block: 'center' });
        node.classList.remove('flash'); void node.offsetWidth; node.classList.add('flash');
      }
    });
    var unpin = $('#pinUnpin');
    if (unpin) unpin.addEventListener('click', function () {
      chat.pinMsgId = null; renderPinBanner(); save(); toast('Сообщение откреплено');
    });
  }
  function toggleReaction(chat, msgId, emoji) {
    if (!chat || !msgId || !emoji) return;
    var m = chat.messages.filter(function (x) { return x.id === msgId; })[0];
    if (!m) return;
    m.reactions = m.reactions || {};
    var arr = m.reactions[emoji] || [];
    var i = arr.indexOf('me');
    if (i === -1) arr.push('me'); else arr.splice(i, 1);
    if (arr.length) m.reactions[emoji] = arr; else delete m.reactions[emoji];
    renderMessages(false);
    save();
  }

  /* ---------- Пересылка сообщений ---------- */
  var fwdFlow = null;
  function forwardAuthorInfo(chat, m) {
    if (m.from === 'me') return { name: state.profile.name || 'Вы', username: state.profile.username || '', chatId: null, self: true };
    if (chat.type === 'group' || chat.type === 'channel') {
      var nm = senderOf(m.from, chat);
      var found = state.order.map(getChat).filter(function (x) { return x && x.type === 'user' && x.name.toLowerCase() === nm.toLowerCase(); })[0];
      var pub = PUBLIC_DIR.filter(function (p) { return p.name.toLowerCase() === nm.toLowerCase(); })[0];
      return { name: nm, username: found ? (found.username || '') : (pub ? pub.username : ''), chatId: found ? found.id : null, self: false };
    }
    return { name: chat.name, username: chat.username || '', chatId: chat.id, self: false };
  }
  function modalStepAnim(dir) {
    var body = $('#modalBody');
    if (!body) return;
    body.classList.remove('step-right', 'step-left');
    void body.offsetWidth;
    body.classList.add(dir === 'left' ? 'step-left' : 'step-right');
  }
  function openForwardPicker(chat, m) {
    if (!chat || !m) return;
    fwdFlow = { chatId: chat.id, msgId: m.id, query: '', lastDir: 'right' };
    renderForwardPicker('right');
  }
  function renderForwardPicker(dir) {
    if (!fwdFlow) return;
    var src = getChat(fwdFlow.chatId);
    var m = src ? src.messages.filter(function (x) { return x.id === fwdFlow.msgId; })[0] : null;
    if (!m) { closeModal(); return; }
    var typeLabel = { user: 'Пользователь', group: 'Группа', channel: 'Канал', bot: 'Бот', service: 'Сервис', saved: 'Избранное' };
    var recipients = state.order.map(getChat).filter(function (c) { return c && c.id !== fwdFlow.chatId; });
    recipients.sort(function (a, b) { if (a.id === 'saved') return -1; if (b.id === 'saved') return 1; return 0; });
    var listHtml = recipients.map(function (c, i) {
      return '<button type="button" class="fwd-item" data-fwd-target="' + esc(c.id) + '" style="--i:' + i + '">' + avatarHtml(c, '') +
        '<span class="fwd-item-txt"><b>' + esc(c.name) + '</b><span>' + (c.username ? '@' + esc(c.username) + ' · ' : '') + (typeLabel[c.type] || 'Чат') + '</span></span></button>';
    }).join('');
    openModal(
      '<h3>Переслать сообщение</h3><p class="sub">Кому переслать? Найдите чат по имени или @username.</p>' +
      '<div class="fwd-preview">' + esc(String(replyPreviewText(m)).replace(/\n/g, ' ').slice(0, 120)) + '</div>' +
      '<div class="field"><input class="input" id="fwdSearch" placeholder="Поиск по имени или @username" autocomplete="off" value="' + esc(fwdFlow.query || '') + '"></div>' +
      '<div class="fwd-list" id="fwdList">' + listHtml + '</div>' +
      '<div class="modal-actions"><button type="button" class="btn ghost" data-modal-close>Отмена</button></div>', 'wide');
    modalStepAnim(dir || 'right');
    var applyFilter = function () {
      var q = ($('#fwdSearch').value || '').trim().toLowerCase().replace(/^@+/, '');
      var items = document.querySelectorAll('#fwdList .fwd-item');
      var shown = 0;
      Array.prototype.forEach.call(items, function (b) {
        var txt = b.textContent.toLowerCase();
        var ok = !q || txt.indexOf(q) !== -1;
        b.style.display = ok ? '' : 'none';
        if (ok) shown++;
      });
      var listEl = $('#fwdList');
      var empty = $('#fwdEmpty');
      if (!shown) {
        if (!empty) { empty = document.createElement('div'); empty.id = 'fwdEmpty'; empty.className = 'set-note'; empty.textContent = 'Ничего не найдено'; listEl.appendChild(empty); }
      } else if (empty) empty.remove();
    };
    $('#fwdSearch').addEventListener('input', applyFilter);
    $('#fwdList').addEventListener('click', function (e) {
      var b = e.target.closest('.fwd-item');
      if (!b) return;
      var target = getChat(b.getAttribute('data-fwd-target'));
      if (target) renderForwardConfirm(target);
    });
  }
  function renderForwardConfirm(target) {
    if (!fwdFlow) return;
    var src = getChat(fwdFlow.chatId);
    var m = src ? src.messages.filter(function (x) { return x.id === fwdFlow.msgId; })[0] : null;
    if (!m) { closeModal(); return; }
    var author = forwardAuthorInfo(src, m);
    openModal(
      '<h3>Скрыть отправителя?</h3>' +
      '<p class="sub">Пересылаем в «' + esc(target.name) + '». Автор сообщения: <b>' + esc(author.name) + '</b>.</p>' +
      '<div class="fwd-preview">' + esc(String(replyPreviewText(m)).replace(/\n/g, ' ').slice(0, 120)) + '</div>' +
      '<div class="set-card"><div class="fwd-choice"><b>Да — скрыть отправителя</b><span>Получатель не увидит, кто написал это пересланное сообщение, и не сможет открыть его профиль.</span></div>' +
      '<div class="fwd-choice"><b>Нет — показать отправителя</b><span>В сообщении будет указано имя автора, и получатель сможет открыть его профиль.</span></div></div>' +
      '<div class="modal-actions"><button type="button" class="btn ghost" id="fwdBack">Назад</button><button type="button" class="btn ghost" id="fwdHideYes">Да, скрыть</button><button type="button" class="btn green" id="fwdHideNo">Нет, показать</button></div>');
    modalStepAnim('right');
    $('#fwdBack').addEventListener('click', function () { renderForwardPicker('left'); });
    $('#fwdHideYes').addEventListener('click', function () { doForward(target, true); });
    $('#fwdHideNo').addEventListener('click', function () { doForward(target, false); });
  }
  function doForward(targetChat, hidden) {
    if (!fwdFlow || !targetChat) return;
    var chat = getChat(fwdFlow.chatId);
    var m = chat ? chat.messages.filter(function (x) { return x.id === fwdFlow.msgId; })[0] : null;
    if (!m) { closeModal(); return; }
    var author = forwardAuthorInfo(chat, m);
    var copy = { from: 'me', type: m.type, read: true, fwd: { name: author.name, username: author.username || '', chatId: author.chatId || null, self: !!author.self, hidden: !!hidden } };
    if (m.type === 'text') copy.text = m.text || '';
    else if (m.type === 'photo') { copy.file = m.file; copy.caption = m.caption || ''; }
    else if (m.type === 'file') { copy.file = m.file; copy.size = m.size; copy.text = ''; }
    else if (m.type === 'sticker') copy.emoji = m.emoji;
    else if (m.type === 'voice') { copy.dur = m.dur; copy.text = m.text || ''; copy.file = m.file || ''; copy.size = m.size || 0; }
    else copy.text = m.text || '';
    pushMessage(targetChat.id, copy);
    setPreview(targetChat.id, 'Переслано · ' + replyPreviewText(copy));
    renderList();
    if (isActive(targetChat.id)) { renderMessages(); renderHeader(); }
    save();
    closeModal();
    fwdFlow = null;
    toast('Переслано в «' + targetChat.name + '»' + (hidden ? ' · отправитель скрыт' : ''));
  }

  /* ---------- Своя аватарка профиля ---------- */
  function profileAvatar() {
    var nm = state.profile.name || 'Г';
    return av(nm.charAt(0).toUpperCase(), 'sky', state.profile.avatarPhoto || '');
  }
  function handleProfileAvatarFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type || '')) { toast('Нужно изображение'); return; }
    if (file.size > 8 * 1024 * 1024) { toast('Фото слишком большое: максимум 8 МБ'); return; }
    var r = new FileReader();
    r.onload = function () {
      var img = new Image();
      img.onload = function () {
        try {
          var S = 256, c = document.createElement('canvas');
          c.width = S; c.height = S;
          var g = c.getContext('2d');
          var min = Math.min(img.width, img.height);
          var sx = (img.width - min) / 2, sy = (img.height - min) / 2;
          g.drawImage(img, sx, sy, min, min, 0, 0, S, S);
          state.profile.avatarPhoto = c.toDataURL('image/jpeg', 0.86);
          applyProfile();
          save();
          if ($('#settingsView') && !$('#settingsView').hidden && settingsState.page === 'profile') renderSettingsPage('profile', 'right');
          toast('Аватар обновлён');
        } catch (err) { toast('Не удалось обработать фото'); }
      };
      img.onerror = function () { toast('Не удалось открыть изображение'); };
      img.src = r.result;
    };
    r.onerror = function () { toast('Не удалось прочитать файл'); };
    r.readAsDataURL(file);
  }

  /* ---------- Контекстное меню сообщений ---------- */
  var ctxState = { kind: null };
  var FMT_PAIRS = { bold: ['**', '**'], italic: ['*', '*'], strike: ['~~', '~~'], code: ['`', '`'] };
  var FMT_LABELS = { bold: 'жирный', italic: 'курсив', strike: 'зачёркнутый', code: 'код' };

  function closeCtxMenu() {
    var m = $('#ctxMenu');
    if (m) m.hidden = true;
    ctxState = { kind: null };
  }
  function openCtxMenu(x, y, items) {
    var menu = $('#ctxMenu');
    if (!menu) return;
    var html = '';
    items.forEach(function (it) {
      if (it === '-') { html += '<div class="ctx-sep"></div>'; return; }
      if (it.title) { html += '<div class="ctx-title">' + esc(it.title) + '</div>'; return; }
      if (it.html) { html += it.html; return; }
      html += '<button type="button" class="ctx-item' + (it.danger ? ' danger' : '') + '" data-act="' + it.act + '">' + esc(it.label) + '</button>';
    });
    menu.innerHTML = html;
    menu.hidden = false;
    var w = menu.offsetWidth, h = menu.offsetHeight;
    var left = Math.max(8, Math.min(x, window.innerWidth - w - 10));
    var top = Math.max(8, Math.min(y, window.innerHeight - h - 10));
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
  }
  function legacyCopyText(txt) {
    try {
      var ta = document.createElement('textarea');
      ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      document.execCommand('copy');
      ta.remove();
      toast('Скопировано');
    } catch (e) { toast('Не удалось скопировать'); }
  }
  function copyTextToClipboard(txt) {
    txt = String(txt || '');
    if (!txt) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(function () { toast('Скопировано'); }).catch(function () { legacyCopyText(txt); });
    } else legacyCopyText(txt);
  }
  function wrapTextPart(text, sel, open, close) {
    text = String(text || '');
    if (!sel) {
      if (text.indexOf(open) === 0 && text.length >= open.length + close.length && text.slice(text.length - close.length) === close) {
        return text.slice(open.length, text.length - close.length);
      }
      return open + text + close;
    }
    var i = text.indexOf(sel);
    if (i === -1) return text;
    if (i >= open.length && text.slice(i - open.length, i) === open && text.slice(i + sel.length, i + sel.length + close.length) === close) {
      return text.slice(0, i - open.length) + sel + text.slice(i + sel.length + close.length);
    }
    return text.slice(0, i) + open + sel + close + text.slice(i + sel.length);
  }
  function deleteMessage(chat, m, forAll) {
    var idx = chat.messages.indexOf(m);
    if (idx === -1) return;
    if (forAll && m.online && m.netId && chat.phone) sendOnlineDelete(chat, m);
    chat.messages.splice(idx, 1);
    if (chat.pinMsgId === m.id) chat.pinMsgId = null;
    if (state.playing === m.id) stopVoice();
    try { delete state.previews[chat.id]; } catch (e) { state.previews[chat.id] = null; }
    renderList();
    if (isActive(chat.id)) { renderMessages(); renderHeader(); }
    save();
    toast(forAll ? 'Сообщение удалено у всех' : 'Сообщение удалено у вас');
  }
  function forwardToSaved(chat, m) {
    var saved = getChat('saved');
    if (!saved) return;
    var fromName = m.from === 'me' ? (state.profile.name || 'Вы') : ((chat.type === 'group' || chat.type === 'channel') ? senderOf(m.from, chat) : chat.name);
    var header = '**Переслано от ' + fromName + '**';
    var copy = { from: 'me', type: m.type, read: true };
    if (m.type === 'text') { copy.text = header + '\n' + (m.text || ''); }
    else if (m.type === 'photo') { copy.file = m.file; copy.caption = header + '\n' + (m.caption || ''); }
    else if (m.type === 'file') { copy.file = m.file; copy.size = m.size; copy.text = ''; }
    else if (m.type === 'sticker') { copy.emoji = m.emoji; }
    else if (m.type === 'voice') { copy.dur = m.dur; copy.text = m.text || ''; }
    else { copy.text = m.text || ''; }
    pushMessage('saved', copy);
    setPreview('saved', 'Вы: ' + replyPreviewText(copy));
    renderList();
    if (isActive('saved')) { renderMessages(); renderHeader(); }
    save();
    toast('Переслано в «Избранное»');
  }
  function formatStoredMessage(chat, m, kind, sel) {
    var pair = FMT_PAIRS[kind];
    if (!pair) return;
    m.text = wrapTextPart(m.text || '', sel || '', pair[0], pair[1]);
    renderMessages();
    renderList();
    save();
    toast('Форматирование: ' + (FMT_LABELS[kind] || kind));
  }
  function onMessageContextMenu(e) {
    var node = e.target.closest('.msg');
    if (!node) return;
    var chat = activeChat();
    if (!chat) return;
    var m = chat.messages.filter(function (x) { return x.id === node.getAttribute('data-msg'); })[0];
    if (!m) return;
    e.preventDefault();
    var selText = '';
    try {
      var sel = window.getSelection ? window.getSelection() : null;
      var bubble = node.querySelector('.bubble');
      if (sel && !sel.isCollapsed && bubble && sel.anchorNode && bubble.contains(sel.anchorNode)) {
        var ss = sel.toString().trim();
        if (ss) selText = ss;
      }
    } catch (err) {}
    ctxState = { kind: 'msg', chatId: chat.id, msgId: m.id, sel: selText };
    var isMine = m.from === 'me';
    var hasText = m.type === 'text' && !!m.text;
    var items = [];
    if (isMine && hasText) {
      items.push({ title: selText ? 'Выделенное: «' + (selText.length > 20 ? selText.slice(0, 20) + '…' : selText) + '»' : 'Всё сообщение' });
      items.push({ title: 'Реакция' });
      items.push({ html: '<div class="ctx-fmt ctx-reacts">' + ['👍','❤️','😂','🔥','😮'].map(function (em) { return '<button type="button" data-act="react:' + em + '" aria-label="Реакция ' + em + '">' + em + '</button>'; }).join('') + '</div>' });
      items.push({ html: '<div class="ctx-title">Форматирование</div>' });
      items.push({ html: '<div class="ctx-fmt">' +
        '<button type="button" data-act="fmt-bold" title="Жирный" aria-label="Жирный"><b>B</b></button>' +
        '<button type="button" data-act="fmt-italic" title="Курсив" aria-label="Курсив"><i>I</i></button>' +
        '<button type="button" data-act="fmt-strike" title="Зачёркнутый" aria-label="Зачёркнутый"><s>S</s></button>' +
        '<button type="button" data-act="fmt-code" title="Моноширинный" aria-label="Код">&lt;/&gt;</button>' +
        '</div>' });
      items.push('-');
    } else if (isMine && !hasText) {
      items.push({ title: 'Сообщение' });
    } else if (selText) {
      items.push({ title: 'Выделенное: «' + (selText.length > 20 ? selText.slice(0, 20) + '…' : selText) + '»' });
    }
    if (!(isMine && hasText)) {
      items.push({ title: 'Реакция' });
      items.push({ html: '<div class="ctx-fmt ctx-reacts">' + ['👍','❤️','😂','🔥','😮'].map(function (em) { return '<button type="button" data-act="react:' + em + '" aria-label="Реакция ' + em + '">' + em + '</button>'; }).join('') + '</div>' });
    }
    items.push({ act: 'reply', label: 'Ответить' });
    if (isMine && m.type === 'text') items.push({ act: 'edit', label: 'Редактировать' });
    if (hasText || m.caption) items.push({ act: 'copy', label: 'Копировать текст' });
    items.push({ act: 'forward', label: 'Переслать…' });
    items.push(chat.pinMsgId === m.id ? { act: 'unpinmsg', label: 'Открепить сообщение' } : { act: 'pinmsg', label: 'Закрепить сообщение' });
    items.push('-');
    if (isMine && chat.type !== 'saved') items.push({ act: 'delall', label: 'Удалить у всех', danger: true });
    items.push({ act: 'delme', label: isMine ? 'Удалить у себя' : 'Удалить', danger: true });
    openCtxMenu(e.clientX, e.clientY, items);
  }
  function onDraftContextMenu(e) {
    var ta = e.target;
    if (!ta || ta.id !== 'msgInput') return;
    e.preventDefault();
    var start = ta.selectionStart, end = ta.selectionEnd;
    var sel = ta.value.slice(start, end);
    ctxState = { kind: 'draft', start: start, end: end, sel: sel };
    var items = [];
    if (sel) {
      items.push({ title: 'Выделенное: «' + (sel.length > 20 ? sel.slice(0, 20) + '…' : sel) + '»' });
      items.push({ html: '<div class="ctx-fmt">' +
        '<button type="button" data-act="d-fmt-bold" title="Жирный" aria-label="Жирный"><b>B</b></button>' +
        '<button type="button" data-act="d-fmt-italic" title="Курсив" aria-label="Курсив"><i>I</i></button>' +
        '<button type="button" data-act="d-fmt-strike" title="Зачёркнутый" aria-label="Зачёркнутый"><s>S</s></button>' +
        '<button type="button" data-act="d-fmt-code" title="Моноширинный" aria-label="Код">&lt;/&gt;</button>' +
        '</div>' });
      items.push('-');
      items.push({ act: 'd-cut', label: 'Вырезать' });
      items.push({ act: 'd-copy', label: 'Копировать' });
    }
    items.push({ act: 'd-paste', label: 'Вставить' });
    if (ta.value) items.push({ act: 'd-clear', label: 'Очистить поле', danger: true });
    openCtxMenu(e.clientX, e.clientY, items);
  }
  function handleCtxAction(act, st) {
    if (st.kind === 'msg') {
      var chat = getChat(st.chatId); if (!chat) return;
      var m = chat.messages.filter(function (x) { return x.id === st.msgId; })[0];
      if (!m) return;
      if (act === 'reply') { startReply(chat, m); return; }
      if (act === 'edit') { editMessage(chat, m); return; }
      if (act === 'copy') { copyTextToClipboard(replyPreviewText(m)); return; }
      if (act === 'forward') { openForwardPicker(chat, m); return; }
      if (act.indexOf('react:') === 0) { toggleReaction(chat, m.id, act.slice(6)); return; }
      if (act === 'pinmsg' || act === 'unpinmsg') {
        chat.pinMsgId = act === 'pinmsg' ? m.id : null;
        renderPinBanner(); save();
        toast(act === 'pinmsg' ? 'Сообщение закреплено' : 'Сообщение откреплено');
        return;
      }
      if (act === 'delme') { deleteMessage(chat, m, false); return; }
      if (act === 'delall') { deleteMessage(chat, m, true); return; }
      if (act.indexOf('fmt-') === 0) { formatStoredMessage(chat, m, act.slice(4), st.sel); return; }
    } else if (st.kind === 'draft') {
      var ta = $('#msgInput'); if (!ta) return;
      var s = st.start, e = st.end;
      function replaceRange(a, b, text) {
        var val = ta.value;
        ta.value = val.slice(0, a) + text + val.slice(b);
        ta.focus();
        ta.setSelectionRange(a + text.length, a + text.length);
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (act === 'd-copy') { copyTextToClipboard(ta.value.slice(s, e)); return; }
      if (act === 'd-cut') {
        var cut = ta.value.slice(s, e);
        replaceRange(s, e, '');
        copyTextToClipboard(cut);
        return;
      }
      if (act === 'd-paste') {
        if (navigator.clipboard && navigator.clipboard.readText) {
          navigator.clipboard.readText().then(function (txt) {
            if (txt) { var cur = ta.selectionStart, curE = ta.selectionEnd; var v = ta.value; ta.value = v.slice(0, cur) + txt + v.slice(curE); ta.focus(); ta.setSelectionRange(cur + txt.length, cur + txt.length); ta.dispatchEvent(new Event('input', { bubbles: true })); }
          }).catch(function () { toast('Не получилось вставить — нажмите Ctrl+V'); });
        } else toast('Нажмите Ctrl+V');
        return;
      }
      if (act === 'd-clear') { ta.value = ''; ta.focus(); ta.dispatchEvent(new Event('input', { bubbles: true })); return; }
      if (act.indexOf('d-fmt-') === 0) {
        var kind = act.slice(6);
        var pair = FMT_PAIRS[kind];
        var selTxt = ta.value.slice(s, e);
        if (!pair || !selTxt) return;
        var v = ta.value;
        ta.value = v.slice(0, s) + pair[0] + selTxt + pair[1] + v.slice(e);
        ta.focus();
        ta.setSelectionRange(s + pair[0].length, s + pair[0].length + selTxt.length);
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
  }

  /* ---------- v2.0: экспорт, резервные копии, уведомления, быстрые ответы, опросы, код-пароль ---------- */
  function downloadTextFile(name, text, mime) {
    try {
      var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { try { URL.revokeObjectURL(a.href); } catch (e) {} a.remove(); }, 600);
    } catch (e) { toast('Не удалось сохранить файл'); }
  }
  function exportChatTxt(chat) {
    if (!chat) return;
    var lines = ['Telegram You — переписка «' + chat.name + '»', 'Экспорт: ' + new Date().toLocaleString('ru-RU'), ''];
    chat.messages.forEach(function (m) {
      var when = new Date(m.time || Date.now()).toLocaleString('ru-RU');
      var who = m.from === 'me' ? (state.profile.name || 'Вы') : ((chat.type === 'group' || chat.type === 'channel') ? senderOf(m.from, chat) : chat.name);
      var bodyTxt = m.type === 'text' ? (m.text || '') : (m.type === 'photo' ? '[Фото] ' + (m.caption || '') : m.type === 'sticker' ? '[Стикер ' + m.emoji + ']' : m.type === 'voice' ? '[Голосовое ' + fmtDur(m.dur || 0) + '] ' + (m.text || '') : m.type === 'file' ? '[Файл] ' + (m.file || '') : m.type === 'poll' ? '[Опрос] ' + (m.poll ? m.poll.q + ' — ' + (m.poll.options || []).map(function (o) { return o.t + ' (' + (o.votes || []).length + ')'; }).join(', ') : '') : (m.text || ''));
      lines.push('[' + when + '] ' + who + ': ' + bodyTxt);
    });
    var safeName = String(chat.name || 'chat').replace(/[^a-zA-Zа-яА-ЯёЁ0-9 _-]+/g, '').trim().replace(/\s+/g, '_') || 'chat';
    downloadTextFile('TelegramYou-' + safeName + '.txt', lines.join('\r\n'));
    toast('Переписка экспортирована в TXT');
  }
  function exportBackup() {
    var data = { app: 'TelegramYou', version: 2, exportedAt: Date.now(), state: state, global: GLOBAL };
    downloadTextFile('TelegramYou-backup-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(data), 'application/json;charset=utf-8');
    toast('Резервная копия сохранена');
  }
  function importBackupFile(file) {
    if (!file) return;
    var r = new FileReader();
    r.onload = function () {
      try {
        var d = JSON.parse(String(r.result || ''));
        if (!d || d.app !== 'TelegramYou' || !d.state || !d.state.chats) { toast('Это не файл резервной копии Telegram You'); return; }
        if (!window.confirm('Восстановить данные из копии? Текущие чаты и настройки будут заменены.')) return;
        unpublishDir();
        state = d.state;
        NET.ownDigits = ''; NET.dirSub = null; NET.presSub = false; NET.usersSub = false;
        if (d.global && Array.isArray(d.global.contacts)) { GLOBAL.contacts = d.global.contacts; GLOBAL.blocked = Array.isArray(d.global.blocked) ? d.global.blocked : []; saveGlobal(); }
        state.profile.settings = Object.assign(defaultSettings(), state.profile.settings || {});
        if (state.profile.pin === undefined) state.profile.pin = '';
        save();
        closeModal();
        applyTheme(); applyAccent(); applyProfile(); ui.infoOpen = false; renderInfo(); renderList(true);
        if (state.profile.loggedIn) { subscribeOwn(); publishDir(); selectChat(state.session.selectedId && getChat(state.session.selectedId) ? state.session.selectedId : 'saved', { keepFocus: true }); openSettingsTab('main'); }
        else { showAuth('phone'); }
        toast('Данные восстановлены из копии');
      } catch (e) { toast('Не удалось прочитать файл копии'); }
    };
    r.readAsText(file);
  }
  var audioCtx = null;
  function playNotifySound() {
    if (state.profile.sound === false) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      var t0 = audioCtx.currentTime;
      [880, 1175].forEach(function (freq, i) {
        var o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.type = 'sine'; o.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, t0 + i * 0.13);
        g.gain.exponentialRampToValueAtTime(0.08, t0 + i * 0.13 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.13 + 0.16);
        o.connect(g); g.connect(audioCtx.destination);
        o.start(t0 + i * 0.13); o.stop(t0 + i * 0.13 + 0.2);
      });
    } catch (e) {}
  }
  /* Сообщаем лаунчеру, кто вошёл в аккаунт: пока окно закрыто, лаунчер сам слушает звонки на этот номер
     и показывает уведомление Windows о входящем звонке. */
  var _bgTimer = null;
  function bgReportState() {
    try {
      if (!_bgTimer) _bgTimer = setInterval(function () { bgReportState(); }, 60000);
      var p = state.profile || {};
      var d = p.loggedIn ? myDigits() : '';
      var nm = p.name || '';
      var en = (d && !(p.settings && p.settings.desktopNotify === false)) ? '1' : '0';
      var pv = presenceVisible() ? '1' : '0';
      var u = 'http://127.0.0.1:47821/state?digits=' + encodeURIComponent(en === '1' ? d : '') + '&name=' + encodeURIComponent(nm) + '&enabled=' + en + '&pres=' + pv + '&t=' + Date.now();
      try { fetch(u, { mode: 'no-cors', cache: 'no-store' }).catch(function () {}); } catch (e) {}
    } catch (e) {}
  }
  /* Нативное уведомление Windows: шлём событие в лаунчер (он показывает системное уведомление в области уведомлений). */
  function nativeNotifyWin(title, text) {
    try {
      if (state.profile.settings && state.profile.settings.desktopNotify === false) return;
      var t = encodeURIComponent(String(title || 'Telegram You').slice(0, 120));
      var b = encodeURIComponent(String(text || '').slice(0, 240));
      var u = 'http://127.0.0.1:47821/notify?title=' + t + '&text=' + b;
      try { fetch(u, { mode: 'no-cors', cache: 'no-store' }).catch(function () {}); } catch (e) {}
      try { if (window.parent && window.parent !== window) window.parent.postMessage({ tyNotify: { title: title, text: text } }, '*'); } catch (e) {}
    } catch (e) {}
  }
  function notifyDesktop(chat, text) {
    try {
      if (state.profile.settings && state.profile.settings.desktopNotify === false) return;
      var nm = (chat && chat.name) || 'Telegram You';
      /* Нативное Windows-уведомление приходит даже без разрешения браузера (через лаунчер). */
      nativeNotifyWin(nm, text);
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      var nt = new Notification(nm, { body: String(text || '').slice(0, 140), icon: 'assets/icon.png', tag: 'ty-' + (chat && chat.id) });
      nt.onclick = function () { try { window.focus(); selectChat(chat.id); } catch (e) {} try { nt.close(); } catch (e) {} };
    } catch (e) {}
  }
  function notifyPermText() {
    if (typeof Notification === 'undefined') return 'Ваш браузер не поддерживает системные уведомления.';
    if (Notification.permission === 'granted') return 'Уведомления разрешены — они появятся, когда окно свёрнуто или не в фокусе.';
    if (Notification.permission === 'denied') return 'Уведомления запрещены в настройках браузера.';
    return 'Уведомления ещё не разрешены — нажмите кнопку выше.';
  }
  function quickRepliesList() {
    var S = state.profile.settings || {};
    return Array.isArray(S.quickReplies) ? S.quickReplies : [];
  }
  function hideQuickPopup() {
    var p = $('#emojiPanel');
    if (p && p.getAttribute('data-mode') === 'quick') { p.hidden = true; p.removeAttribute('data-mode'); var b = $('#btnEmoji'); if (b) b.classList.remove('on'); }
  }
  function updateQuickPopup() {
    var p = $('#emojiPanel'); if (!p) return;
    var ta = $('#msgInput'); var v = ta ? ta.value : '';
    if (v.charAt(0) !== '/' || v.length > 24 || /\n/.test(v)) { hideQuickPopup(); return; }
    var q = v.slice(1).toLowerCase().trim();
    var list = quickRepliesList().filter(function (t) { return !q || String(t).toLowerCase().indexOf(q) !== -1; }).slice(0, 8);
    if (!list.length) { hideQuickPopup(); return; }
    p.setAttribute('data-mode', 'quick');
    p.innerHTML = '<div class="pub-sec-title" style="grid-column:1/-1;padding:8px 12px 2px">Быстрые ответы</div>' + list.map(function (t) { return '<button type="button" data-quick="' + esc(t) + '" style="grid-column:1/-1;justify-content:flex-start;font-size:13px;padding:8px 12px;border-radius:12px">' + esc(t) + '</button>'; }).join('');
    p.hidden = false; var eb = $('#btnEmoji'); if (eb) eb.classList.add('on');
  }
  function createPollMessage(chat, spec) {
    if (!chat) return;
    var parts = String(spec || '').split('|').map(function (x) { return x.trim(); }).filter(Boolean);
    var q = parts[0] || 'Опрос';
    var opts = parts.slice(1).slice(0, 10);
    if (!opts.length) opts = ['За', 'Против'];
    if (opts.length < 2) opts.push('Против');
    var m = pushMessage(chat.id, { from: 'me', type: 'poll', poll: { q: q, options: opts.map(function (t) { return { t: t, votes: [] }; }) } });
    setPreview(chat.id, 'Вы: Опрос: ' + q);
    $('#msgInput').value = ''; autosize(); hideQuickPopup();
    renderList(); renderMessages(); renderHeader(); save();
    if (chat.type === 'user' && chat.phone) {
      var evId = publishOnlineEvent(chat, { type: 'poll', poll: { q: q, options: opts }, fromName: state.profile.name || 'Пользователь', fromUsername: fieldVisible('username', normalizePhone(chat.phone)) ? (state.profile.username || '') : '', fromHideUsername: !fieldVisible('username', normalizePhone(chat.phone)), fromVerified: isOwnerUsername(state.profile.username), fromDev: isOwnerUsername(state.profile.username), time: m.time || Date.now() });
      if (evId) { m.netId = evId; m.online = true; save(); }
    }
    toast('Опрос создан: ' + q);
  }
  function votePoll(chat, msgId, optIdx) {
    if (!chat) return;
    var m = chat.messages.filter(function (x) { return x.id === msgId; })[0];
    if (!m || !m.poll) return;
    var myVoter = state.profile.loggedIn ? myDigits() : 'me';
    var wasSame = false;
    m.poll.options.forEach(function (o) {
      o.votes = o.votes || [];
      var idx = o.votes.indexOf(myVoter);
      if (idx !== -1) { o.votes.splice(idx, 1); if (o === m.poll.options[optIdx]) wasSame = true; }
    });
    var on = false;
    if (!wasSame && m.poll.options[optIdx]) { m.poll.options[optIdx].votes.push(myVoter); on = true; }
    renderMessages(false); save();
    if (m.online && m.netId && chat.type === 'user' && chat.phone) {
      publishOnlineEvent(chat, { action: 'pollvote', target: m.netId, option: optIdx, on: on, voter: myVoter, time: Date.now() });
    }
  }
  function applyOnlinePollVote(fromDigits, p) {
    var chat = findOnlineChat(fromDigits);
    if (!chat || !p.target) return;
    var m = chat.messages.filter(function (x) { return x.netId === p.target; })[0];
    if (!m || !m.poll) return;
    var voter = String(p.voter || fromDigits);
    m.poll.options.forEach(function (o) { o.votes = o.votes || []; var i = o.votes.indexOf(voter); if (i !== -1) o.votes.splice(i, 1); });
    if (p.on && m.poll.options[p.option]) m.poll.options[p.option].votes.push(voter);
    if (isActive(chat.id)) renderMessages(false);
    save();
  }
  function sendOnlineSticker(chat, m) {
    if (!chat || !chat.phone || !m || !NET.connected || !NET.client) return;
    var SP = state.profile;
    var evId = publishOnlineEvent(chat, { type: 'sticker', emoji: m.emoji, fromName: SP.name || 'Пользователь', fromUsername: fieldVisible('username', normalizePhone(chat.phone)) ? (SP.username || '') : '', fromHideUsername: !fieldVisible('username', normalizePhone(chat.phone)), fromVerified: isOwnerUsername(SP.username), fromDev: isOwnerUsername(SP.username), fromHideAvatar: !fieldVisible('avatar', normalizePhone(chat.phone)), time: m.time || Date.now() });
    if (evId) { m.netId = evId; m.online = true; save(); }
  }
  var LOCK = { locked: false, last: Date.now() };
  function passcodeOn() { var S = state.profile.settings || {}; return !!(S.passcode && state.profile.pin); }
  function showLock() {
    if (!passcodeOn() || LOCK.locked || !state.profile.loggedIn) return;
    var scr = $('#authScreen'), body = $('#authBody');
    if (!scr || !body) return;
    LOCK.locked = true;
    scr.hidden = false;
    body.innerHTML = '<h1 class="auth-title">Введите код-пароль</h1><p class="auth-sub">Telegram You заблокирован. Введите 4 цифры, чтобы продолжить.</p>' +
      '<input class="auth-code" id="lockPin" inputmode="numeric" maxlength="4" placeholder="••••" autocomplete="off" aria-label="Код-пароль">' +
      '<div class="auth-error" id="lockError"></div>' +
      '<button type="button" class="auth-btn" id="lockGo">Разблокировать</button>' +
      '<div><button type="button" class="auth-link" id="lockLogout">Выйти из аккаунта</button></div>';
    var inp = $('#lockPin');
    function tryUnlock() {
      var v = String(inp.value || '').replace(/\D/g, '').slice(0, 4);
      if (v.length !== 4) { $('#lockError').textContent = 'Введите 4 цифры'; return; }
      if (v !== String(state.profile.pin || '')) { $('#lockError').textContent = 'Неверный код-пароль'; inp.value = ''; return; }
      LOCK.locked = false; LOCK.last = Date.now(); scr.hidden = true; body.innerHTML = '';
    }
    $('#lockGo').addEventListener('click', tryUnlock);
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') tryUnlock(); });
    $('#lockLogout').addEventListener('click', function () {
      if (!window.confirm('Выйти из аккаунта?')) return;
      LOCK.locked = false; scr.hidden = true; body.innerHTML = '';
      unpublishDir(); state.profile.loggedIn = false; state.session.nav = 'chats'; save(); subscribeOwn(); bgReportState(); showAuth('phone');
    });
    setTimeout(function () { try { inp.focus(); } catch (e) {} }, 80);
  }

  /* ---------- События ---------- */
  function bind() {
    bindSettingsTab();
    var ub = $('#updateBannerBtn');
    if (ub) ub.addEventListener('click', openAppUpdate);
    listEl.addEventListener('click', function (e) {
      var mhit = e.target.closest('.msg-hit');
      if (mhit) {
        var hcid = mhit.getAttribute('data-chat');
        var hmid = mhit.getAttribute('data-msg-id');
        selectChat(hcid);
        setTimeout(function () {
          var hnode = msgEl.querySelector('.msg[data-msg="' + hmid + '"]');
          if (hnode) { hnode.scrollIntoView({ behavior: 'smooth', block: 'center' }); hnode.classList.remove('flash'); void hnode.offsetWidth; hnode.classList.add('flash'); }
        }, 140);
        return;
      }
      var cbtn = e.target.closest('.contact-item[data-contact]');
      if (cbtn) { openContactChat(cbtn.getAttribute('data-contact')); return; }
      var ph = e.target.closest('.pub-item[data-phone]');
      if (ph) { var rec = NET.dir[ph.getAttribute('data-phone')]; if (rec) openPhoneChat(rec); return; }
      var pub = e.target.closest('.pub-item');
      if (pub) { openPublicChat(pub.getAttribute('data-pub')); return; }
      var item = e.target.closest('.chat-item');
      if (item) selectChat(item.getAttribute('data-chat'));
    });

    $('#searchInput').addEventListener('input', renderList);

    $('#folders').addEventListener('click', function (e) {
      var f = e.target.closest('.folder');
      if (!f) return;
      state.session.folder = f.getAttribute('data-folder');
      Array.prototype.forEach.call(document.querySelectorAll('.folder'), function (x) {
        x.classList.toggle('active', x === f);
        x.setAttribute('aria-selected', x === f ? 'true' : 'false');
      });
      renderList(true);
    });

    $('#ctxMenu').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-act]');
      if (!btn) return;
      var st = ctxState;
      closeCtxMenu();
      handleCtxAction(btn.getAttribute('data-act'), st);
    });
    document.addEventListener('mousedown', function (e) {
      var menu = $('#ctxMenu');
      if (menu && !menu.hidden && !e.target.closest('#ctxMenu')) closeCtxMenu();
    }, true);
    msgEl.addEventListener('contextmenu', onMessageContextMenu);
    msgEl.addEventListener('scroll', function () { if (!$('#ctxMenu').hidden) closeCtxMenu(); }, { passive: true });
    window.addEventListener('resize', closeCtxMenu);
    $('#newChatBtn').addEventListener('click', openNewChat);
    $('#streetSearch').addEventListener('input', function () { renderStreetList(this.value); });
    $('#streetList').addEventListener('click', function (e) {
      var b = e.target.closest('.street-item');
      if (b) selectStreet(b.getAttribute('data-street'), false);
    });
    $('#streetDetail').addEventListener('click', function (e) {
      var row = e.target.closest('.bus-row');
      if (!row) return;
      var open = row.classList.toggle('open');
      row.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    $('#citySelect').addEventListener('change', function () { selectCity(this.value); });
    $('#cityRefresh').addEventListener('click', function () {
      var s = getStreet(cityState.streetId);
      if (s) selectStreet(s.id, true);
      refreshBusTimes();
    });

    Array.prototype.forEach.call(document.querySelectorAll('.rail-btn[data-nav]'), function (b) {
      b.addEventListener('click', function () {
        var nav = b.getAttribute('data-nav');
        if (nav === 'chats') {
          var prevNav = state.session.nav;
          state.session.nav = 'chats';
          setActiveNav('chats');
          closeChatView();
          $('#appFrame').classList.remove('chat-open');
          $('#cityView').hidden = true;
          $('#settingsView').hidden = true;
          var target;
          if (state.session.selectedId && getChat(state.session.selectedId)) { $('#chatView').hidden = false; $('#noChat').hidden = true; target = $('#chatView'); }
          else { $('#chatView').hidden = true; $('#noChat').hidden = false; target = $('#noChat'); }
          renderList();
          playView(target, navDir(prevNav, 'chats'));
          save();
        } else if (nav === 'weather') {
          openCityTab();
        } else if (nav === 'saved') {
          selectChat('saved');
        } else if (nav === 'settings') {
          openSettingsTab('main');
        }
      });
    });
    $('#railMe').addEventListener('click', openProfile);

    $('#noChatBtn').addEventListener('click', function () { selectChat('saved'); });

    $('#backBtn').addEventListener('click', function () { closeChatView(); $('#appFrame').classList.remove('chat-open'); });

    $('#chatPeer').addEventListener('click', function () {
      var c = activeChat(); if (!c) return;
      openAccountProfile(c.id);
    });
    $('#btnCall').addEventListener('click', function () {
      var c = activeChat(); if (c) startCall(c.id);
    });
    $('#btnPinned').addEventListener('click', function () {
      var c = activeChat(); if (!c) return;
      c.pinned = !c.pinned; renderHeader(); renderList(); save();
      toast(c.pinned ? 'Чат закреплён' : 'Чат откреплён');
    });
    $('#btnMute').addEventListener('click', function () {
      var c = activeChat(); if (!c) return;
      c.muted = !c.muted; renderHeader(); renderInfo(); renderList(); save();
      toast(c.muted ? 'Уведомления выключены' : 'Уведомления включены');
    });
    $('#btnInfo').addEventListener('click', function () {
      ui.infoOpen = !ui.infoOpen; renderInfo();
    });
    $('#btnSearchInChat').addEventListener('click', function () {
      var box = $('#chatSearch');
      box.hidden = !box.hidden;
      if (!box.hidden) { $('#chatSearchInput').focus(); applyChatSearch(); } else applyChatSearch();
    });
    $('#chatSearchClose').addEventListener('click', function () { $('#chatSearch').hidden = true; $('#chatSearchInput').value = ''; applyChatSearch(); });
    $('#chatSearchInput').addEventListener('input', applyChatSearch);

    var ta = $('#msgInput');
    ta.addEventListener('input', function () {
      autosize();
      notifyTyping();
      updateQuickPopup();
      var c = activeChat();
      if (!c) return;
      var hadDraft = !!c.draft;
      c.draft = ta.value;
      var previewEl = listEl.querySelector('.chat-item[data-chat="' + c.id + '"] .ci-preview');
      if (previewEl && (hadDraft || ta.value)) {
        previewEl.innerHTML = ta.value
          ? '<span class="draft">Черновик:</span> ' + esc(ta.value)
          : esc(previewFor(c));
      } else if (hadDraft !== !!ta.value) {
        renderList();
      }
      save();
    });
    ta.addEventListener('contextmenu', onDraftContextMenu);
    ta.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) {
        var enterSend = !state.profile.settings || state.profile.settings.enterSend !== false;
        if (enterSend || e.ctrlKey || e.metaKey) { e.preventDefault(); sendText(); }
      }
      if (e.key === 'Escape') { if (ui.editingMsgId) cancelEdit(); else if (ui.replyTo) cancelReply(); }
    });
    $('#btnSend').addEventListener('click', function () { sendText(); });
    $('#replyCancel').addEventListener('click', function () { cancelReply(); $('#msgInput').focus(); });
    $('#btnVoice').addEventListener('click', function () {
      if (recState.recorder) finishVoiceRecording(false); else startVoiceRecording();
    });
    $('#recSend').addEventListener('click', function () { finishVoiceRecording(false); });
    $('#recCancel').addEventListener('click', function () { finishVoiceRecording(true); });
    $('#btnEmoji').addEventListener('click', toggleEmoji);

    $('#emojiPanel').addEventListener('click', function (e) {
      var qb = e.target.closest('[data-quick]');
      if (qb) {
        var taQ = $('#msgInput');
        taQ.value = qb.getAttribute('data-quick');
        taQ.dispatchEvent(new Event('input', { bubbles: true }));
        $('#emojiPanel').hidden = true; $('#emojiPanel').removeAttribute('data-mode'); $('#btnEmoji').classList.remove('on');
        taQ.focus(); try { taQ.setSelectionRange(taQ.value.length, taQ.value.length); } catch (err) {}
        return;
      }
      var b = e.target.closest('[data-emoji]');
      if (!b) return;
      var c = activeChat();
      if (!c) return;
      var smsg = pushMessage(c.id, { from: 'me', type: 'sticker', emoji: b.getAttribute('data-emoji') });
      setPreview(c.id, 'Вы: Стикер ' + b.getAttribute('data-emoji'));
      $('#emojiPanel').hidden = true; $('#emojiPanel').removeAttribute('data-mode'); $('#btnEmoji').classList.remove('on');
      renderList(); renderMessages(); save();
      if (c.type === 'user' && c.phone) sendOnlineSticker(c, smsg);
    });
    document.addEventListener('click', function (e) {
      var p = $('#emojiPanel');
      if (!p || p.hidden) return;
      if (!e.target.closest('#emojiPanel') && !e.target.closest('#btnEmoji')) { p.hidden = true; $('#btnEmoji').classList.remove('on'); }
    });

    $('#btnAttach').addEventListener('click', function (e) {
      e.stopPropagation();
      var menu = $('#attachMenu'); if (!menu) return;
      var willOpen = menu.hidden;
      menu.hidden = !willOpen;
      $('#btnAttach').classList.toggle('on', willOpen);
      if (willOpen) { var ep = $('#emojiPanel'); if (ep) { ep.hidden = true; $('#btnEmoji').classList.remove('on'); } }
    });
    $('#attachMenu').addEventListener('click', function (e) {
      var b = e.target.closest('[data-attach]'); if (!b) return;
      var kind = b.getAttribute('data-attach');
      $('#attachMenu').hidden = true; $('#btnAttach').classList.remove('on');
      if (!activeChat()) return;
      if (kind === 'poll') { openPollModal(); return; }
      var fi = $('#fileInput'); if (!fi) return;
      if (kind === 'photo') fi.setAttribute('accept', 'image/*'); else fi.removeAttribute('accept');
      fi.click();
    });
    $('#attachCancel').addEventListener('click', function () { clearPendingAttach(); });
    $('#fileInput').addEventListener('change', function () {
      var f = this.files && this.files[0];
      if (f) setPendingAttach(f);
      this.value = '';
    });
    document.addEventListener('click', function (e) {
      var m = $('#attachMenu'); if (!m || m.hidden) return;
      if (!e.target.closest('#attachMenu') && !e.target.closest('#btnAttach')) { m.hidden = true; $('#btnAttach').classList.remove('on'); }
    });

    msgEl.addEventListener('click', function (e) {
      var fwdBtn = e.target.closest('[data-fwd-profile]');
      if (fwdBtn) {
        var fk = fwdBtn.getAttribute('data-fwd-profile');
        if (fk === '__self__') openProfile(); else openAccountProfile(fk || '');
        return;
      }
      var pollBtn = e.target.closest('.poll-opt');
      if (pollBtn) { votePoll(activeChat(), pollBtn.getAttribute('data-poll-msg'), parseInt(pollBtn.getAttribute('data-poll-opt'), 10)); return; }
      var reactBtn = e.target.closest('.react-chip');
      if (reactBtn) { toggleReaction(activeChat(), reactBtn.getAttribute('data-react-msg'), reactBtn.getAttribute('data-emoji')); return; }
      var voice = e.target.closest('[data-voice]');
      if (voice) { playVoice(voice.getAttribute('data-voice')); return; }
      var photoBox = e.target.closest('.b-photo');
      if (photoBox) {
        var pNode = photoBox.closest('.msg');
        var pChat = activeChat();
        if (pNode && pChat) {
          var pm = pChat.messages.filter(function (x) { return x.id === pNode.getAttribute('data-msg'); })[0];
          if (pm && pm.file) { openPhotoView(pm); return; }
        }
      }
      var fileBox = e.target.closest('.b-file');
      if (fileBox) {
        var msgNode = fileBox.closest('.msg');
        var chat = activeChat();
        if (msgNode && chat) {
          var m = chat.messages.filter(function (x) { return x.id === msgNode.getAttribute('data-msg'); })[0];
          if (m) downloadFile(m);
        }
      }
    });

    /* Если картинка фото не загрузилась (файл не дошёл или повреждён) — показываем текстовую заглушку вместо «Фото». */
    msgEl.addEventListener('error', function (e) {
      var img = e.target;
      if (!img || img.tagName !== 'IMG' || !img.closest) return;
      var box = img.closest('.b-photo');
      if (!box || !box.parentNode) return;
      var ph = document.createElement('div');
      ph.className = 'b-photo-missing';
      ph.textContent = 'Фото не отобразилось — файл не дошёл с другого устройства';
      box.parentNode.replaceChild(ph, box);
    }, true);

    msgEl.addEventListener('dblclick', function (e) {
      var node = e.target.closest('.msg');
      if (!node) return;
      var chat = activeChat(); if (!chat) return;
      var id = node.getAttribute('data-msg');
      var m = chat.messages.filter(function (x) { return x.id === id; })[0];
      if (!m) return;
      if (m.from === 'me') editMessage(chat, m);
      else startReply(chat, m);
    });

    // Панель информации
    $('#infoPanel').addEventListener('click', function (e) {
      var mem = e.target.closest('.info-member');
      if (mem) { openAccountProfile(mem.getAttribute('data-member')); return; }
      var act = e.target.closest('[data-info-act]');
      if (!act) return;
      var c = activeChat(); if (!c) return;
      var a = act.getAttribute('data-info-act');
      if (a === 'mute') { c.muted = !c.muted; }
      if (a === 'pin') { c.pinned = !c.pinned; }
      if (a === 'archive') { c.archived = !c.archived; renderHeader(); renderList(); renderInfo(); save(); toast(c.archived ? 'Чат в архиве' : 'Чат возвращён из архива'); return; }
      if (a === 'export') { exportChatTxt(c); return; }
      if (a === 'call') { startCall(c.id); return; }
      if (a === 'delete') {
        if (!isChatOwner(c)) { toast('Удалить может только создатель чата'); return; }
        var what = c.type === 'channel' ? 'канал' : 'чат';
        if (!window.confirm('Удалить ' + what + ' «' + c.name + '»? Это действие нельзя отменить.')) return;
        deleteChat(c.id);
        renderList(); renderHeader(); renderInfo(); save();
        toast(c.type === 'channel' ? 'Канал удалён' : 'Чат удалён');
        return;
      }
      if (a === 'clear') {
        if (!window.confirm('Очистить историю чата «' + c.name + '»?')) return;
        c.messages = [];
      }
      renderHeader(); renderList(); renderInfo(); renderMessages(); save();
    });

    // Модальные окна
    modal.addEventListener('click', function (e) {
      if (e.target.closest('[data-modal-close]') || e.target.getAttribute('data-close')) { closeModal(); }
    });
    $('#modalClose').addEventListener('click', closeModal);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (!$('#ctxMenu').hidden) { closeCtxMenu(); return; }
        if (!modal.hidden) closeModal();
        else if (callState.active) endCall();
        else if (!$('#emojiPanel').hidden) { $('#emojiPanel').hidden = true; $('#btnEmoji').classList.remove('on'); }
      }
    });

    // Звонок
    $('#callEnd').addEventListener('click', endCall);
    /* Касание экрана звонка разблокирует звук (iOS/Android) и возобновляет воспроизведение, если система его приостановила. */
    $('#call').addEventListener('click', function () { ensureAudioUnlocked(); if (callState.audio) playRemoteAudio(); });
    var callAcceptEl = $('#callAccept');
    if (callAcceptEl) callAcceptEl.addEventListener('click', acceptCall);
    var callDeclineEl = $('#callDecline');
    if (callDeclineEl) callDeclineEl.addEventListener('click', declineCall);
    $('#callMute').addEventListener('click', function () { callState.mute = !callState.mute; this.classList.toggle('off', callState.mute); if (callState.local) callState.local.getAudioTracks().forEach(function (t) { t.enabled = !callState.mute; }); });
    $('#callSpeaker').addEventListener('click', function () { callState.speaker = !callState.speaker; this.classList.toggle('active', callState.speaker); if (callState.audio) { callState.audio.volume = callState.speaker ? 1 : 0.75; } });

    // Клавиатурные сокращения
    document.addEventListener('keydown', function (e) {
      var mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (window.innerWidth < 961) { closeChatView(); $('#appFrame').classList.remove('chat-open'); }
        $('#searchInput').focus();
      }
      if (e.key.toLowerCase() === 'n') {
        e.preventDefault(); openNewChat();
      }
    });
  }

  /* ---------- Редактирование / ответ ---------- */
  function replyPreviewText(m) {
    return m.text || m.caption || (m.type === 'sticker' ? 'Стикер ' + m.emoji : m.type === 'photo' ? 'Фото' : m.type === 'voice' ? 'Голосовое сообщение' : m.type === 'file' ? 'Файл · ' + m.file : 'Сообщение');
  }
  function renderReplyBar() {
    var bar = $('#replyBar');
    if (!bar) return;
    var chat = activeChat();
    var m = null;
    if (chat && ui.replyTo) m = chat.messages.filter(function (x) { return x.id === ui.replyTo; })[0];
    if (!m) { ui.replyTo = null; bar.hidden = true; return; }
    var author = m.from === 'me' ? (state.profile.name || 'Вы') : ((chat.type === 'group' || chat.type === 'channel') ? senderOf(m.from, chat) : chat.name);
    $('#replyAuthor').textContent = 'Ответ · ' + author;
    $('#replyPreview').textContent = String(replyPreviewText(m)).replace(/\n/g, ' ').slice(0, 140);
    bar.hidden = false;
  }
  function startReply(chat, m) {
    if (!m) return;
    ui.replyTo = m.id;
    ui.editingMsgId = null;
    renderReplyBar();
    var ta = $('#msgInput'); if (ta) ta.focus();
  }
  function cancelReply() {
    ui.replyTo = null;
    renderReplyBar();
  }
  function editMessage(chat, m) {
    if (m.from !== 'me' || m.type !== 'text') return;
    ui.replyTo = null;
    renderReplyBar();
    ui.editingMsgId = m.id;
    $('#msgInput').value = m.text;
    autosize();
    $('#msgInput').focus();
    toast('Редактирование: Enter — сохранить, Esc — отмена');
  }
  function cancelEdit() {
    ui.editingMsgId = null;
    var c = activeChat();
    $('#msgInput').value = c ? (c.draft || '') : '';
    autosize();
  }

  /* ---------- Погода и автобусы: города и улицы ---------- */
  var CITIES = [
    {
      id: 'krasnoyarsk', name: 'Красноярск',
      landmarks: ['Площадь Революции', 'Железнодорожный вокзал', 'Красная площадь', 'СФУ', 'Аэропорт Емельяново', 'Автовокзал'],
      streets: [
        { id: 'mira', name: 'ул. Мира', district: 'Центральный район', lat: 56.0100, lon: 92.8700, stops: ['Театр оперы и балета', 'Улица Мира'], routes: [2, 26, 31, 38, 43, 45, 49, 50, 53, 60, 63, 71, 77, 80, 83, 85, 87, 94, 99] },
        { id: 'lenina', name: 'ул. Ленина', district: 'Центральный район', lat: 56.0090, lon: 92.8580, stops: ['Краевая администрация', 'Улица Ленина'], routes: [3, 7, 11, 27, 32, 37, 45, 52, 55, 61, 68, 72, 81, 88, 91, 95, 104] },
        { id: 'karl-marksa', name: 'пр. Карла Маркса', district: 'Центральный район', lat: 56.0106, lon: 92.8752, stops: ['Площадь Революции', 'Театр Пушкина'], routes: [7, 26, 31, 43, 49, 52, 55, 60, 63, 71, 77, 80, 83, 85, 87, 94, 98, 99] },
        { id: 'svobodny', name: 'пр. Свободный', district: 'Октябрьский район', lat: 56.0100, lon: 92.9200, stops: ['ТЮЗ', 'СФУ'], routes: [2, 3, 12, 26, 30, 34, 36, 40, 43, 45, 52, 53, 54, 56, 58, 60, 63, 64, 65, 68, 71, 72, 75, 77, 80, 83, 86, 87, 89, 94, 96, 98, 99] },
        { id: 'zheleznyaka', name: 'ул. Партизана Железняка', district: 'Октябрьский район', lat: 56.0150, lon: 92.9450, stops: ['Медицинская академия', 'Партизана Железняка'], routes: [2, 12, 30, 36, 40, 49, 52, 53, 56, 60, 63, 64, 65, 68, 71, 80, 81, 83, 86, 87, 89, 93, 94, 96, 98] },
        { id: 'rabochiy', name: 'ул. Красноярский рабочий', district: 'Ленинский район', lat: 56.0000, lon: 92.9350, stops: ['Предмостная площадь', 'КрасТЭЦ'], routes: [2, 5, 8, 10, 14, 18, 20, 26, 31, 38, 40, 43, 45, 49, 50, 53, 60, 63, 65, 71, 77, 80, 83, 85, 87, 94, 99] },
        { id: '78-dobrovolcheskoy', name: 'ул. 78 Добровольческой бригады', district: 'Советский район', lat: 56.0450, lon: 92.9450, stops: ['78 Добровольческой бригады', 'Универсам'], routes: [12, 18, 26, 30, 31, 33, 34, 36, 37, 40, 43, 49, 52, 53, 56, 60, 63, 71, 77, 80, 83, 85, 87, 94, 99] },
        { id: 'shahtyorov', name: 'ул. Шахтёров', district: 'Советский район', lat: 56.0300, lon: 92.9100, stops: ['Шахтёров', 'Водопьянова'], routes: [2, 18, 26, 31, 43, 49, 50, 53, 60, 63, 71, 77, 80, 83, 85, 87, 94, 99] },
        { id: 'vzlyotnaya', name: 'ул. Взлётная', district: 'Советский район', lat: 56.0450, lon: 92.8850, stops: ['Взлётная', 'Аэропорт'], routes: [2, 7, 11, 18, 26, 31, 38, 43, 49, 52, 53, 60, 63, 68, 71, 77, 80, 83, 85, 87, 94, 98, 99] },
        { id: 'molokova', name: 'ул. Молокова', district: 'Советский район', lat: 56.0500, lon: 92.8950, stops: ['Молокова', 'Водопьянова'], routes: [2, 7, 11, 18, 26, 31, 38, 43, 49, 52, 53, 56, 60, 63, 68, 71, 77, 80, 83, 85, 87, 94, 98] },
        { id: 'respubliki', name: 'ул. Республики', district: 'Центральный район', lat: 56.0100, lon: 92.8850, stops: ['Республики', 'Дом быта'], routes: [3, 7, 11, 27, 32, 37, 45, 52, 61, 68, 72, 81, 88, 91, 95] },
        { id: 'maerchaka', name: 'ул. Маерчака', district: 'Железнодорожный район', lat: 56.0150, lon: 92.8650, stops: ['Маерчака', 'Железнодорожный вокзал'], routes: [3, 7, 12, 14, 18, 27, 32, 37, 43, 45, 52, 55, 61, 68, 71, 72, 77, 81, 88, 91, 95] },
        { id: 'kopylova', name: 'ул. Копылова', district: 'Железнодорожный район', lat: 56.0200, lon: 92.8550, stops: ['Копылова', 'ГорДК'], routes: [2, 3, 7, 26, 31, 37, 43, 45, 49, 52, 55, 60, 63, 68, 71, 72, 77, 80, 83, 85, 87, 94, 99] },
        { id: 'kalinina', name: 'ул. Калинина', district: 'Железнодорожный район', lat: 56.0050, lon: 92.9050, stops: ['Калинина', 'Красный Яр'], routes: [3, 7, 11, 26, 31, 37, 43, 45, 49, 52, 55, 60, 63, 68, 71, 72, 77, 80, 83, 85, 87, 94, 99] },
        { id: 'aviatorov', name: 'ул. Авиаторов', district: 'Советский район', lat: 56.0600, lon: 92.9100, stops: ['Авиаторов', 'Солнечный'], routes: [2, 7, 11, 18, 26, 31, 38, 43, 49, 52, 53, 60, 63, 68, 71, 77, 80, 83, 85, 87, 94, 98, 99] },
        { id: 'kirenskogo', name: 'ул. Киренского', district: 'Октябрьский район', lat: 56.0260, lon: 92.7900, stops: ['Улица Киренского', 'Академгородок'], routes: [2, 12, 30, 43, 49, 53, 60, 63, 71, 77, 80, 83, 87, 94, 99] }
      ]
    },
    {
      id: 'moscow', name: 'Москва',
      landmarks: ['Красная площадь', 'Курский вокзал', 'Парк Горького', 'Белорусский вокзал', 'ВДНХ', 'Лубянка'],
      streets: [
        { id: 'tverskaya', name: 'ул. Тверская', district: 'ЦАО', lat: 55.7650, lon: 37.6050, stops: ['Тверская площадь', 'Пушкинская площадь'], routes: [1, 12, 15, 101, 144, 904] },
        { id: 'arbat', name: 'ул. Новый Арбат', district: 'ЦАО', lat: 55.7520, lon: 37.5880, stops: ['Новый Арбат', 'Смоленская площадь'], routes: [2, 15, 39, 116, 144] },
        { id: 'leninskiy', name: 'Ленинский проспект', district: 'ЮАО', lat: 55.7080, lon: 37.5820, stops: ['Ленинский проспект', 'Площадь Гагарина'], routes: [4, 33, 62, 84, 111, 196] },
        { id: 'kutuzovskiy', name: 'Кутузовский проспект', district: 'ЗАО', lat: 55.7420, lon: 37.5650, stops: ['Кутузовский проспект', 'Парк Победы'], routes: [7, 58, 77, 91, 116, 157] }
      ]
    },
    {
      id: 'spb', name: 'Санкт-Петербург',
      landmarks: ['Дворцовая площадь', 'Московский вокзал', 'Площадь Восстания', 'Балтийский вокзал', 'Петроградская', 'Автовокзал'],
      streets: [
        { id: 'nevskiy', name: 'Невский проспект', district: 'Центральный район', lat: 59.9355, lon: 30.3350, stops: ['Гостиный двор', 'Площадь Восстания'], routes: [3, 7, 22, 24, 27, 130, 191] },
        { id: 'ligovskiy', name: 'Лиговский проспект', district: 'Центральный район', lat: 59.9260, lon: 30.3550, stops: ['Лиговский проспект', 'Московские ворота'], routes: [3, 11, 26, 54, 74, 86, 141] },
        { id: 'moskovskiy', name: 'Московский проспект', district: 'Московский район', lat: 59.9070, lon: 30.3200, stops: ['Московский проспект', 'Электросила'], routes: [3, 26, 39, 50, 59, 70, 90] },
        { id: 'sadovaya', name: 'ул. Садовая', district: 'Адмиралтейский район', lat: 59.9370, lon: 30.3250, stops: ['Садовая улица', 'Сенная площадь'], routes: [3, 22, 27, 50, 71] }
      ]
    },
    {
      id: 'novosibirsk', name: 'Новосибирск',
      landmarks: ['Площадь Ленина', 'Вокзал Новосибирск-Главный', 'Академгородок', 'Речной вокзал', 'Аэропорт Толмачёво', 'Автовокзал'],
      streets: [
        { id: 'krasny', name: 'Красный проспект', district: 'Центральный округ', lat: 55.0300, lon: 82.9200, stops: ['Площадь Ленина', 'Красный проспект'], routes: [1, 5, 7, 13, 21, 36, 45, 54] },
        { id: 'lenina', name: 'ул. Ленина', district: 'Центральный округ', lat: 55.0285, lon: 82.9210, stops: ['Улица Ленина', 'Дом Ленина'], routes: [2, 6, 8, 14, 22, 34, 48] },
        { id: 'gogolya', name: 'ул. Гоголя', district: 'Центральный округ', lat: 55.0260, lon: 82.9250, stops: ['Улица Гоголя', 'Парк культуры'], routes: [3, 9, 15, 23, 31, 44] },
        { id: 'kirova', name: 'ул. Кирова', district: 'Октябрьский район', lat: 55.0320, lon: 82.9180, stops: ['Улица Кирова', 'Центральный рынок'], routes: [4, 10, 16, 24, 32, 46] }
      ]
    },
    {
      id: 'ekaterinburg', name: 'Екатеринбург',
      landmarks: ['Площадь 1905 года', 'Вокзал Екатеринбург-Пассажирский', 'Колизей', 'Уралмаш', 'Аэропорт Кольцово', 'Автовокзал'],
      streets: [
        { id: 'lenina', name: 'ул. Ленина', district: 'Ленинский район', lat: 56.8380, lon: 60.6000, stops: ['Площадь 1905 года', 'Улица Ленина'], routes: [1, 3, 7, 12, 19, 27, 36, 42] },
        { id: 'malysheva', name: 'ул. Малышева', district: 'Ленинский район', lat: 56.8360, lon: 60.6100, stops: ['Улица Малышева', 'Дом Кино'], routes: [2, 5, 9, 14, 21, 30, 38] },
        { id: 'kosmonavtov', name: 'пр. Космонавтов', district: 'Орджоникидзевский район', lat: 56.8500, lon: 60.6350, stops: ['Проспект Космонавтов', 'Уралмаш'], routes: [4, 8, 13, 25, 33, 41] },
        { id: '8-marta', name: 'ул. 8 Марта', district: 'Ленинский район', lat: 56.8380, lon: 60.5950, stops: ['Улица 8 Марта', 'Южный автовокзал'], routes: [6, 11, 17, 23, 29, 40] }
      ]
    },
    {
      id: 'nnovgorod', name: 'Нижний Новгород',
      landmarks: ['Площадь Минина', 'Московский вокзал', 'Автовокзал', 'Парк Швейцария', 'Красное Сормово', 'Канавинский рынок'],
      streets: [
        { id: 'pokrovskaya', name: 'ул. Большая Покровская', district: 'Нижегородский район', lat: 56.3200, lon: 44.0000, stops: ['Большая Покровская', 'Площадь Горького'], routes: [1, 4, 9, 17, 22, 40, 64] },
        { id: 'lenina', name: 'пр. Ленина', district: 'Автозаводский район', lat: 56.3100, lon: 43.9500, stops: ['Проспект Ленина', 'Моторный завод'], routes: [2, 7, 11, 15, 26, 48] },
        { id: 'rozhdestvenskaya', name: 'ул. Рождественская', district: 'Нижегородский район', lat: 56.3300, lon: 44.0100, stops: ['Рождественская', 'Площадь Благовещенская'], routes: [3, 8, 19, 25, 34] },
        { id: 'moskovskoe', name: 'Московское шоссе', district: 'Сормовский район', lat: 56.3200, lon: 43.9000, stops: ['Московское шоссе', 'Сормовский поворот'], routes: [5, 12, 21, 33, 47, 56] }
      ]
    },
    {
      id: 'kazan', name: 'Казань',
      landmarks: ['Кремль', 'Вокзал Казань-Пассажирская', 'Площадь Тукая', 'Автовокзал', 'Аэропорт Казань', 'ТЦ Мега'],
      streets: [
        { id: 'bauman', name: 'ул. Баумана', district: 'Вахитовский район', lat: 55.7900, lon: 49.1200, stops: ['Улица Баумана', 'Площадь Тукая'], routes: [1, 5, 10, 22, 37, 54] },
        { id: 'pushkina', name: 'ул. Пушкина', district: 'Вахитовский район', lat: 55.7830, lon: 49.1200, stops: ['Улица Пушкина', 'Театр оперы и балета'], routes: [3, 9, 14, 28, 43, 61] },
        { id: 'pobedy', name: 'пр. Победы', district: 'Советский район', lat: 55.7700, lon: 49.2000, stops: ['Проспект Победы', 'Горки'], routes: [2, 7, 12, 31, 46, 68] },
        { id: 'dekabristov', name: 'ул. Декабристов', district: 'Ново-Савиновский район', lat: 55.7950, lon: 49.1000, stops: ['Улица Декабристов', 'Ветеринарная академия'], routes: [4, 8, 18, 26, 39] }
      ]
    },
    {
      id: 'omsk', name: 'Омск',
      landmarks: ['Соборная площадь', 'Железнодорожный вокзал', 'Автовокзал', 'ПКиО', 'Ленинградская площадь', 'Аэропорт Омск'],
      streets: [
        { id: 'mira', name: 'пр. Мира', district: 'Центральный округ', lat: 54.9800, lon: 73.3650, stops: ['Проспект Мира', 'ПКиО'], routes: [1, 7, 12, 21, 45, 61] },
        { id: 'lenina', name: 'ул. Ленина', district: 'Центральный округ', lat: 54.9900, lon: 73.3700, stops: ['Улица Ленина', 'Соборная площадь'], routes: [3, 8, 17, 25, 33, 64] },
        { id: 'krasny-put', name: 'ул. Красный Путь', district: 'Центральный округ', lat: 54.9750, lon: 73.3550, stops: ['Красный Путь', 'Ленинградская площадь'], routes: [4, 11, 15, 26, 42, 59] },
        { id: '10-let', name: 'ул. 10 лет Октября', district: 'Центральный округ', lat: 54.9850, lon: 73.3900, stops: ['10 лет Октября', 'Улица Куйбышева'], routes: [2, 6, 14, 19, 31, 52] }
      ]
    },
    {
      id: 'samara', name: 'Самара',
      landmarks: ['Площадь Куйбышева', 'Железнодорожный вокзал', 'Автовокзал', 'Набережная', 'Парк Гагарина', 'Аэропорт Курумоч'],
      streets: [
        { id: 'novo-sadovaya', name: 'ул. Ново-Садовая', district: 'Октябрьский район', lat: 53.2350, lon: 50.2000, stops: ['Ново-Садовая', 'Загородный парк'], routes: [1, 8, 12, 24, 45, 67] },
        { id: 'moskovskoe', name: 'Московское шоссе', district: 'Промышленный район', lat: 53.2400, lon: 50.2400, stops: ['Московское шоссе', 'Метро Московская'], routes: [2, 6, 11, 17, 39, 58] },
        { id: 'samarskaya', name: 'ул. Самарская', district: 'Ленинский район', lat: 53.1900, lon: 50.1000, stops: ['Улица Самарская', 'Площадь Куйбышева'], routes: [3, 9, 14, 23, 37] },
        { id: 'lenina', name: 'пр. Ленина', district: 'Октябрьский район', lat: 53.2050, lon: 50.1600, stops: ['Проспект Ленина', 'Юнгородок'], routes: [4, 10, 19, 27, 34, 51] }
      ]
    },
    {
      id: 'chelyabinsk', name: 'Челябинск',
      landmarks: ['Площадь Революции', 'Железнодорожный вокзал', 'Автовокзал', 'Парк Гагарина', 'ЧГРЭС', 'Аэропорт Баландино'],
      streets: [
        { id: 'lenina', name: 'пр. Ленина', district: 'Октябрьский район', lat: 55.1650, lon: 61.3900, stops: ['Проспект Ленина', 'Площадь Революции'], routes: [1, 5, 14, 22, 34, 51] },
        { id: 'kirova', name: 'ул. Кирова', district: 'Центральный район', lat: 55.1650, lon: 61.4100, stops: ['Улица Кирова', 'ЮУрГУ'], routes: [2, 7, 11, 18, 31, 47] },
        { id: 'kashirinyh', name: 'ул. Братьев Кашириных', district: 'Калининский район', lat: 55.1800, lon: 61.3800, stops: ['Братьев Кашириных', 'Парк Гагарина'], routes: [3, 8, 16, 26, 41, 60] },
        { id: 'sverdlovskiy', name: 'Свердловский пр.', district: 'Курчатовский район', lat: 55.1700, lon: 61.4200, stops: ['Свердловский проспект', 'Теплотехнический институт'], routes: [4, 9, 15, 23, 38, 54] }
      ]
    },
    {
      id: 'ufa', name: 'Уфа',
      landmarks: ['Гостиный двор', 'Железнодорожный вокзал', 'Автовокзал', 'Парк Победы', 'Сипайлово', 'Аэропорт Уфа'],
      streets: [
        { id: 'oktyabrya', name: 'пр. Октября', district: 'Октябрьский район', lat: 54.7300, lon: 56.0300, stops: ['Проспект Октября', 'Парк Победы'], routes: [1, 6, 12, 20, 34, 56] },
        { id: 'lenina', name: 'ул. Ленина', district: 'Октябрьский район', lat: 54.7350, lon: 55.9800, stops: ['Улица Ленина', 'Гостиный двор'], routes: [2, 8, 14, 22, 39] },
        { id: '50-let', name: 'ул. 50 лет СССР', district: 'Октябрьский район', lat: 54.7600, lon: 56.0100, stops: ['50 лет СССР', 'Сипайлово'], routes: [3, 9, 17, 25, 43, 61] },
        { id: 'mendeleeva', name: 'ул. Менделеева', district: 'Советский район', lat: 54.7200, lon: 55.9900, stops: ['Улица Менделеева', 'ТРК Июнь'], routes: [4, 10, 18, 27, 47] }
      ]
    },
    {
      id: 'perm', name: 'Пермь',
      landmarks: ['Театр оперы и балета', 'Железнодорожный вокзал Пермь-2', 'Автовокзал', 'Завод им. Шпагина', 'Медгородок', 'Аэропорт Большое Савино'],
      streets: [
        { id: 'lenina', name: 'ул. Ленина', district: 'Октябрьский район', lat: 58.0100, lon: 56.2450, stops: ['Улица Ленина', 'Театр оперы и балета'], routes: [1, 4, 10, 18, 33, 55] },
        { id: 'komsomolskiy', name: 'Комсомольский проспект', district: 'Свердловский район', lat: 58.0100, lon: 56.2700, stops: ['Комсомольский проспект', 'Медгородок'], routes: [2, 7, 13, 21, 38, 61] },
        { id: 'mira', name: 'ул. Мира', district: 'Свердловский район', lat: 57.9950, lon: 56.2200, stops: ['Улица Мира', 'Завод им. Шпагина'], routes: [3, 8, 15, 24, 40] },
        { id: 'kosmonavtov', name: 'шоссе Космонавтов', district: 'Дзержинский район', lat: 57.9950, lon: 56.1800, stops: ['Шоссе Космонавтов', 'Спорткомплекс'], routes: [5, 11, 17, 26, 44, 58] }
      ]
    },
    {
      id: 'voronezh', name: 'Воронеж',
      landmarks: ['Площадь Ленина', 'Вокзал Воронеж-1', 'Автовокзал', 'Парк Орлёнок', 'Северный мост', 'Аэропорт Воронеж'],
      streets: [
        { id: 'revolutsii', name: 'пр. Революции', district: 'Центральный район', lat: 51.6700, lon: 39.2000, stops: ['Проспект Революции', 'Площадь Ленина'], routes: [1, 4, 8, 15, 26, 47] },
        { id: 'moskovskiy', name: 'Московский проспект', district: 'Коминтерновский район', lat: 51.6900, lon: 39.1700, stops: ['Московский проспект', 'Памятник Славы'], routes: [2, 7, 12, 21, 35, 59] },
        { id: 'koltsovskaya', name: 'ул. Кольцовская', district: 'Ленинский район', lat: 51.6650, lon: 39.1900, stops: ['Улица Кольцовская', 'Железнодорожный вокзал'], routes: [3, 9, 16, 23, 38] },
        { id: 'lenina', name: 'ул. Ленина', district: 'Октябрьский район', lat: 51.6700, lon: 39.2100, stops: ['Улица Ленина', 'Парк Орлёнок'], routes: [5, 10, 18, 27, 41] }
      ]
    },
    {
      id: 'rostov', name: 'Ростов-на-Дону',
      landmarks: ['Площадь Советов', 'Главный железнодорожный вокзал', 'Автовокзал', 'Центральный рынок', 'Нахичевань', 'Аэропорт Платов'],
      streets: [
        { id: 'bolshaya-sadovaya', name: 'ул. Большая Садовая', district: 'Ленинский район', lat: 47.2250, lon: 39.7100, stops: ['Большая Садовая', 'Парк Горького'], routes: [1, 5, 12, 19, 33, 51] },
        { id: 'voroshilovskiy', name: 'пр. Ворошиловский', district: 'Ленинский район', lat: 47.2350, lon: 39.7200, stops: ['Проспект Ворошиловский', 'Площадь Советов'], routes: [2, 7, 14, 22, 39, 58] },
        { id: 'budyonnovskiy', name: 'пр. Будённовский', district: 'Октябрьский район', lat: 47.2300, lon: 39.7000, stops: ['Проспект Будённовский', 'Центральный рынок'], routes: [3, 8, 16, 24, 42] },
        { id: 'stanislavskogo', name: 'ул. Станиславского', district: 'Октябрьский район', lat: 47.2200, lon: 39.7000, stops: ['Улица Станиславского', 'Нахичевань'], routes: [4, 9, 17, 26, 45] }
      ]
    },
    {
      id: 'volgograd', name: 'Волгоград',
      landmarks: ['Площадь Павших Борцов', 'Вокзал Волгоград-1', 'Автовокзал', 'Мамаев курган', 'Спартановка', 'Аэропорт Гумрак'],
      streets: [
        { id: 'lenina', name: 'пр. Ленина', district: 'Октябрьский район', lat: 48.7100, lon: 44.5100, stops: ['Проспект Ленина', 'Площадь Павших Борцов'], routes: [1, 6, 10, 17, 35, 52] },
        { id: 'mira', name: 'ул. Мира', district: 'Свердловский район', lat: 48.7000, lon: 44.5200, stops: ['Улица Мира', 'ЦПКиО'], routes: [2, 7, 12, 22, 38] },
        { id: 'geroev', name: 'пр. Героев Сталинграда', district: 'Тракторозаводский район', lat: 48.7350, lon: 44.4900, stops: ['Проспект Героев Сталинграда', 'Спартановка'], routes: [3, 8, 15, 24, 44, 58] },
        { id: 'rk', name: 'ул. Рабоче-Крестьянская', district: 'Центральный район', lat: 48.7200, lon: 44.5200, stops: ['Рабоче-Крестьянская', 'Мамаев курган'], routes: [4, 9, 16, 27, 41] }
      ]
    },
    {
      id: 'krasnodar', name: 'Краснодар',
      landmarks: ['Театральная площадь', 'Железнодорожный вокзал Краснодар-1', 'Автовокзал', 'Парк Галицкого', 'КубГУ', 'Аэропорт Пашковский'],
      streets: [
        { id: 'krasnaya', name: 'ул. Красная', district: 'Центральный округ', lat: 45.0400, lon: 38.9750, stops: ['Улица Красная', 'Театральная площадь'], routes: [1, 2, 6, 12, 21, 47] },
        { id: 'severnaya', name: 'ул. Северная', district: 'Центральный округ', lat: 45.0450, lon: 38.9700, stops: ['Улица Северная', 'Кооперативный рынок'], routes: [3, 8, 14, 22, 36] },
        { id: 'stavropolskaya', name: 'ул. Ставропольская', district: 'Карасунский округ', lat: 45.0200, lon: 39.0400, stops: ['Улица Ставропольская', 'КубГУ'], routes: [4, 9, 15, 27, 42, 58] },
        { id: 'turgeneva', name: 'ул. Тургенева', district: 'Центральный округ', lat: 45.0300, lon: 38.9900, stops: ['Улица Тургенева', 'Парк Галицкого'], routes: [5, 10, 18, 29, 45] }
      ]
    }
  ];
  /* ---------- Красноярск: все 7 районов и улицы каждого ---------- */
  var KRSK_DISTRICTS = [
    { key: 'zheleznodorozhny', name: 'Железнодорожный район', lat: 56.0150, lon: 92.8650,
      pool: [3, 7, 12, 14, 18, 27, 32, 37, 43, 45, 52, 55, 61, 68, 71, 72, 77, 81, 88, 91, 95],
      streets: ['ул. Маерчака', 'ул. Копылова', 'ул. Калинина', 'ул. Железнодорожников', 'ул. Карла Либкнехта', 'ул. Деповская', 'ул. Профсоюзов', 'ул. Транспортная', 'ул. Мечникова', 'ул. Товарная', 'ул. Объездная', 'ул. Новосибирская', 'ул. Путейская', 'ул. Вокзальная', 'ул. Привокзальная', 'ул. Подгорная', 'ул. Соревнования', 'ул. Красномосковская', 'ул. Песочная', 'ул. Брянская', 'ул. Охраны Труда', 'ул. Железнодорожная'] },
    { key: 'kirovsky', name: 'Кировский район', lat: 55.9900, lon: 92.9100,
      pool: [1, 2, 5, 6, 8, 10, 13, 14, 15, 17, 18, 20, 23, 24, 26, 31, 35, 38, 41, 43, 45, 49, 50, 53, 56, 60, 61, 63, 71, 72, 75, 77, 80, 83, 85, 87, 94, 99],
      streets: ['ул. Мичурина', 'ул. Щорса', 'ул. Кутузова', 'ул. Семафорная', 'ул. Затонская', 'ул. Набережная', 'ул. Кировская', 'ул. Партизанская', 'ул. Чкалова', 'ул. Чапаева', 'ул. Можайского', 'ул. Павлова', 'ул. Судостроительная', 'ул. Ремесленная', 'ул. Базайская', 'ул. Островская', 'ул. Заводская', 'ул. Куйбышева', 'ул. Матросова', 'ул. Ленинградская'] },
    { key: 'leninsky', name: 'Ленинский район', lat: 56.0000, lon: 92.9600,
      pool: [1, 2, 5, 6, 8, 10, 13, 14, 15, 17, 18, 20, 23, 24, 26, 31, 38, 40, 43, 45, 49, 50, 53, 60, 63, 65, 71, 77, 80, 83, 85, 87, 94, 99],
      streets: ['ул. Красноярский рабочий', 'ул. Мичурина', 'ул. Амурская', 'ул. Тамбовская', 'ул. Щорса', 'ул. Чайкиной', 'ул. Юности', 'ул. Зои Космодемьянской', 'ул. Коломенская', 'ул. Шевченко', 'ул. Говорова', 'ул. Тимирязева', 'ул. Рейдовая', 'ул. Аральская', 'ул. Волжская', 'ул. Донбасская', 'ул. Луговая', 'ул. Омская', 'ул. Сеченова', 'ул. Крупской'] },
    { key: 'oktyabrsky', name: 'Октябрьский район', lat: 56.0200, lon: 92.9300,
      pool: [2, 3, 12, 26, 30, 36, 40, 43, 45, 49, 52, 53, 56, 60, 63, 64, 65, 68, 71, 80, 81, 83, 86, 87, 89, 93, 94, 96, 98],
      streets: ['пр. Свободный', 'ул. Партизана Железняка', 'ул. Киренского', 'ул. Высотная', 'ул. Курчатова', 'ул. Урванцева', 'ул. Тотмина', 'ул. Светлогорская', 'ул. Кольцевая', 'ул. Вильского', 'ул. Гусарова', 'ул. Смоленская', 'ул. Лесопарковая', 'ул. Заболотько', 'ул. Микуцкого', 'ул. Спандаряна', 'ул. Вавилова', 'ул. Баумана', 'ул. Толстого', 'ул. Одесская', 'ул. Академгородок', 'ул. Макаревского', 'ул. Годенко', 'ул. Светлогорская'] },
    { key: 'sverdlovsky', name: 'Свердловский район', lat: 55.9950, lon: 92.9850,
      pool: [1, 2, 5, 6, 8, 10, 13, 14, 15, 17, 18, 20, 23, 24, 26, 27, 28, 30, 31, 32, 33, 34, 35, 36, 37, 38, 40, 41, 43, 45, 49, 50, 51, 52, 53, 54, 55, 56, 58, 60, 61, 63, 64, 65, 68, 70, 71, 72, 73, 75, 77, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 98, 99],
      streets: ['ул. Свердловская', 'ул. 60 лет Октября', 'ул. Матросова', 'ул. Парашютная', 'ул. Ломоносова', 'ул. Вавилова', 'ул. Гладкова', 'ул. Королёва', 'ул. Бажова', 'ул. Кольцевая', 'ул. Павлова', 'ул. Затонская', 'ул. Пастеровская', 'ул. Грунтовая', 'ул. Трактовая', 'ул. Кубанская', 'ул. Игарская', 'ул. Семафорная', 'ул. Днепровская', 'ул. 2-я Брянская'] },
    { key: 'sovetsky', name: 'Советский район', lat: 56.0450, lon: 92.9200,
      pool: [2, 7, 11, 12, 18, 26, 30, 31, 36, 38, 40, 43, 49, 50, 52, 53, 56, 60, 63, 68, 71, 77, 80, 83, 85, 87, 94, 98, 99],
      streets: ['ул. Взлётная', 'ул. Молокова', 'ул. Авиаторов', 'ул. Шахтёров', 'ул. 78 Добровольческой бригады', 'ул. Весны', 'ул. Словцова', 'ул. Октябрьская', 'ул. Тельмана', 'ул. Ястынская', 'ул. Водопьянова', 'ул. Терешковой', 'ул. Аэровокзальная', 'ул. Полярная', 'ул. Шумяцкого', 'ул. Малиновского', 'ул. Быковского', 'ул. Славы', 'ул. 9 Мая', 'ул. Березина', 'ул. Батумская'] },
    { key: 'tsentralny', name: 'Центральный район', lat: 56.0100, lon: 92.8700,
      pool: [2, 3, 7, 11, 26, 27, 31, 32, 37, 38, 43, 45, 49, 50, 52, 53, 55, 60, 61, 63, 68, 71, 72, 77, 80, 81, 83, 85, 87, 88, 91, 94, 95, 98, 99],
      streets: ['ул. Мира', 'ул. Ленина', 'пр. Карла Маркса', 'ул. Республики', 'ул. Дубровинского', 'ул. Перенсона', 'ул. Вейнбаума', 'ул. Диктатуры Пролетариата', 'ул. Кирова', 'ул. Горького', 'ул. Парижской Коммуны', 'ул. Урицкого', 'ул. Сурикова', 'ул. Декабристов', 'ул. Каратанова', 'ул. Бограда', 'ул. Робеспьера', 'ул. Андреева', 'ул. Ладо Кецховели', 'ул. Лебедевой', 'ул. Дзержинского', 'ул. Лиды Прушинской', 'ул. Марковского', 'ул. Батурина', 'ул. Свердлова'] }
  ];
  var DISTRICT_ORDER = ['Железнодорожный район', 'Кировский район', 'Ленинский район', 'Октябрьский район', 'Свердловский район', 'Советский район', 'Центральный район'];

  (function expandKrasnoyarsk() {
    var city = null;
    for (var ci = 0; ci < CITIES.length; ci++) if (CITIES[ci].id === 'krasnoyarsk') city = CITIES[ci];
    if (!city) return;
    var have = {};
    city.streets.forEach(function (s) { have[s.name] = true; });
    KRSK_DISTRICTS.forEach(function (d, di) {
      d.streets.forEach(function (name, si) {
        if (have[name]) return;
        have[name] = true;
        var cnt = 6 + (si % 7);
        var routes = [];
        for (var k = 0; k < cnt; k++) {
          var r = d.pool[(si * 7 + k * 3 + di) % d.pool.length];
          if (routes.indexOf(r) === -1) routes.push(r);
        }
        routes.sort(function (a, b) { return a - b; });
        var lat = d.lat + (((si * 37 + di * 11) % 21) - 10) * 0.0014;
        var lon = d.lon + (((si * 53 + di * 17) % 21) - 10) * 0.0020;
        var short = name.replace(/^(ул\.|пр\.)\s*/, '');
        city.streets.push({
          id: 'kr-' + d.key + '-' + si,
          name: name,
          district: d.name,
          lat: Math.round(lat * 10000) / 10000,
          lon: Math.round(lon * 10000) / 10000,
          stops: [short + ' · в центр', short + ' · из центра'],
          routes: routes
        });
      });
    });
  })();

  var CITY_KEY = 'telegramyou.weather.v3';
  var DAY_LABELS = ['Сегодня', 'Завтра', 'Послезавтра'];
  var WMO = {
    0: ['Ясно', '☀️'], 1: ['Малооблачно', '🌤️'], 2: ['Облачно', '⛅'], 3: ['Пасмурно', '☁️'],
    45: ['Туман', '🌫️'], 48: ['Изморозь', '🌫️'],
    51: ['Морось', '🌦️'], 53: ['Морось', '🌦️'], 55: ['Морось', '🌦️'], 56: ['Ледяная морось', '🌧️'], 57: ['Ледяная морось', '🌧️'],
    61: ['Небольшой дождь', '🌧️'], 63: ['Дождь', '🌧️'], 65: ['Сильный дождь', '🌧️'],
    66: ['Ледяной дождь', '🌧️'], 67: ['Ледяной дождь', '🌧️'],
    71: ['Небольшой снег', '🌨️'], 73: ['Снег', '❄️'], 75: ['Сильный снег', '❄️'], 77: ['Снежная крупа', '🌨️'],
    80: ['Ливень', '🌦️'], 81: ['Ливень', '🌦️'], 82: ['Сильный ливень', '⛈️'],
    85: ['Снегопад', '🌨️'], 86: ['Сильный снегопад', '🌨️'],
    95: ['Гроза', '⛈️'], 96: ['Гроза с градом', '⛈️'], 99: ['Гроза с градом', '⛈️']
  };
  var cityState = { cityId: null, streetId: null, loading: {}, map: null };
  try { cityState.map = JSON.parse(localStorage.getItem(CITY_KEY) || '{}') || {}; } catch (e) { cityState.map = {}; }

  function cityCacheWrite() {
    try { localStorage.setItem(CITY_KEY, JSON.stringify(cityState.map)); } catch (e) {}
  }
  function getCity(id) {
    for (var i = 0; i < CITIES.length; i++) if (CITIES[i].id === id) return CITIES[i];
    return null;
  }
  function getStreetIn(city, id) {
    if (!city) return null;
    for (var i = 0; i < city.streets.length; i++) if (city.streets[i].id === id) return city.streets[i];
    return null;
  }
  function wmoInfo(code) { return WMO[code] || ['—', '🌡️']; }
  function fmtT(t) {
    var n = Math.round(t);
    return (n > 0 ? '+' : '') + n + '°';
  }
  function weatherClock(ts) {
    var d = new Date(ts);
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function fmtMin(m) {
    var h = Math.floor(m / 60), mm = m % 60;
    return (h < 10 ? '0' : '') + h + ':' + (mm < 10 ? '0' : '') + mm;
  }
  function busInfo(num, nowMin) {
    var inv = 5 + (num * 7) % 12;
    var first = 6 * 60 + 30, last = 22 * 60 + 30;
    var offset = (num * 13) % inv;
    var list = [];
    if (nowMin <= last) {
      var start = nowMin < first ? first : nowMin;
      var k = Math.max(0, Math.ceil((start - first - offset) / inv));
      var t = first + offset + k * inv;
      while (list.length < 3 && t <= last) { list.push(t); t += inv; }
    }
    return { inv: inv, first: first, last: last, list: list, wait: list.length ? list[0] - nowMin : -1 };
  }
  function busNextHtml(num) {
    var now = new Date();
    var b = busInfo(num, now.getHours() * 60 + now.getMinutes());
    if (!b.list.length) return '<b>до ' + fmtMin(b.last) + '</b><br>рейсов больше нет';
    var wait = b.wait <= 0 ? 'сейчас' : (b.wait === 1 ? 'через 1 мин' : 'через ' + b.wait + ' мин');
    return '<b>' + wait + '</b><br>' + b.list.map(fmtMin).join(' · ');
  }
  function routeStops(street, city, num) {
    var lm = city.landmarks || [];
    var arr = [];
    function add(x) { if (x && arr.indexOf(x) === -1) arr.push(x); }
    if (lm.length) add(lm[num % lm.length]);
    add(street.stops[0]);
    add(street.stops[1]);
    if (lm.length) {
      add(lm[(num + 2) % lm.length]);
      add(lm[(num + 4) % lm.length]);
    }
    return arr;
  }
  function busRowHtml(num, street, city) {
    var inv = 5 + (num * 7) % 12;
    var stops = routeStops(street, city, num);
    var dest = stops[stops.length - 1] || '';
    return '<button class="bus-row" type="button" data-route="' + num + '" aria-expanded="false">' +
      '<span class="bus-num">' + num + '</span>' +
      '<span class="bus-mid"><b>Автобус № ' + num + '</b><br>каждые ' + inv + ' мин · 06:30–22:30' +
        '<br><span class="bus-dest">в сторону «' + esc(dest) + '» · остановки ▾</span></span>' +
      '<span class="bus-next">' + busNextHtml(num) + '</span>' +
      '<span class="bus-route-wrap"><span class="bus-route">' +
        '<span class="bus-route-title">Остановки маршрута № ' + num + '</span>' +
        '<span class="bus-route-list">' + stops.map(function (s, i) {
          return '<span class="bus-stop' + (i === 0 || i === stops.length - 1 ? ' edge' : '') + '">' + esc(s) + '</span>';
        }).join('<span class="bus-arrow">→</span>') + '</span>' +
      '</span></span></button>';
  }
  function refreshBusTimes() {
    Array.prototype.forEach.call(document.querySelectorAll('#streetDetail .bus-row'), function (row) {
      var n = parseInt(row.getAttribute('data-route'), 10);
      var el = row.querySelector('.bus-next');
      if (el && n) el.innerHTML = busNextHtml(n);
    });
  }
  function renderCitySelect() {
    var sel = $('#citySelect');
    if (!sel) return;
    sel.innerHTML = CITIES.map(function (c) {
      return '<option value="' + c.id + '">' + esc(c.name) + '</option>';
    }).join('');
    sel.value = cityState.cityId;
  }
  function renderStreetList(filter) {
    var el = $('#streetList');
    var city = getCity(cityState.cityId);
    if (!el || !city) return;
    var q = (filter || '').trim().toLowerCase();
    var list = city.streets.filter(function (s) { return !q || s.name.toLowerCase().indexOf(q) !== -1; });
    if (!list.length) { el.innerHTML = '<div class="city-loading">Улица не найдена</div>'; return; }
    var groups = [], map = {};
    list.forEach(function (s) {
      var d = s.district || 'Другие улицы';
      if (!map[d]) { map[d] = []; groups.push(d); }
      map[d].push(s);
    });
    function groupRank(d) { var i = DISTRICT_ORDER.indexOf(d); return i === -1 ? 99 : i; }
    groups.sort(function (a, b) { return groupRank(a) - groupRank(b) || a.localeCompare(b, 'ru'); });
    groups.forEach(function (d) { map[d].sort(function (a, b) { return a.name.localeCompare(b.name, 'ru'); }); });
    var idx = 0, html = '';
    groups.forEach(function (d) {
      html += '<div class="street-district"><span>' + esc(d) + '</span><span class="street-count">' + map[d].length + '</span></div>';
      html += map[d].map(function (s) {
        var i = idx++;
        return '<button class="street-item' + (s.id === cityState.streetId ? ' active' : '') + '" data-street="' + s.id + '" style="--i:' + i + '">' + esc(s.name) + '</button>';
      }).join('');
    });
    el.innerHTML = html;
  }
  function renderStreetDetail(street) {
    var el = $('#streetDetail');
    var city = getCity(cityState.cityId);
    if (!el || !street || !city) return;
    var key = city.id + ':' + street.id;
    var w = cityState.map[key];
    var html = '';
    if (w) {
      var info = wmoInfo(w.code);
      html += '<div class="wx-card">' +
        '<div class="wx-top">' +
          '<div class="wx-ico">' + info[1] + '</div>' +
          '<div><div class="wx-now">' + fmtT(w.temp) + '</div>' +
          '<div class="wx-desc">' + esc(info[0]) + (w.feels != null ? ' · ощущается как ' + fmtT(w.feels) : '') + '</div></div>' +
          '<div class="wx-meta"><b>' + esc(city.name) + ' · ' + esc(street.name) + '</b><br>обновлено ' + weatherClock(w.ts) + '<br>Open-Meteo</div>' +
        '</div>' +
        '<div class="wx-days">' + (w.days || []).slice(0, 3).map(function (d, i) {
          var di = wmoInfo(d.code);
          return '<div class="wx-day"><b>' + DAY_LABELS[i] + '</b><span class="ic">' + di[1] + '</span><span class="t">' + fmtT(d.max) + ' <span>/ ' + fmtT(d.min) + '</span></span></div>';
        }).join('') + '</div>' +
      '</div>';
    } else if (cityState.loading[key]) {
      html += '<div class="wx-card city-loading">Загружаю прогноз для «' + esc(street.name) + '»…</div>';
    } else {
      html += '<div class="wx-card city-loading">Прогноз пока недоступен — проверьте подключение и нажмите «Обновить».</div>';
    }
    street.stops.forEach(function (stop) {
      html += '<div class="stop-card">' +
        '<div class="stop-title">' + esc(stop) + '</div>' +
        '<div class="stop-note">Автобусы · справочное расписание, интервалы могут меняться</div>' +
        '<div class="bus-list">' + street.routes.map(function (n) { return busRowHtml(n, street, city); }).join('') + '</div>' +
      '</div>';
    });
    el.innerHTML = html;
  }
  function fetchStreetWeather(street, force) {
    var city = getCity(cityState.cityId);
    if (!street || !city) return;
    var key = city.id + ':' + street.id;
    var cached = cityState.map[key];
    if (cityState.loading[key]) return;
    if (!force && cached && (Date.now() - cached.ts) < 10 * 60 * 1000) { renderStreetDetail(street); return; }
    cityState.loading[key] = true;
    if (cityState.streetId === street.id && !cached) renderStreetDetail(street);
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + street.lat + '&longitude=' + street.lon +
      '&current=temperature_2m,apparent_temperature,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=3';
    fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      cityState.loading[key] = false;
      var cur = j.current || {}, d = j.daily || {};
      var payload = {
        ts: Date.now(),
        temp: Math.round(cur.temperature_2m),
        feels: cur.apparent_temperature != null ? Math.round(cur.apparent_temperature) : null,
        code: cur.weather_code,
        days: (d.time || []).slice(0, 3).map(function (t, i) {
          return { date: t, code: d.weather_code[i], max: Math.round(d.temperature_2m_max[i]), min: Math.round(d.temperature_2m_min[i]) };
        })
      };
      cityState.map[key] = payload;
      cityCacheWrite();
      if (getCity(cityState.cityId).id === city.id && cityState.streetId === street.id) renderStreetDetail(street);
    }).catch(function () {
      cityState.loading[key] = false;
      if (cityState.streetId === street.id) renderStreetDetail(street);
    });
  }
  function selectStreet(id, force) {
    var city = getCity(cityState.cityId);
    var street = getStreetIn(city, id);
    if (!street) return;
    cityState.streetId = id;
    state.session.city = city.id;
    state.session.street = id;
    save();
    Array.prototype.forEach.call(document.querySelectorAll('.street-item'), function (b) {
      b.classList.toggle('active', b.getAttribute('data-street') === id);
    });
    renderStreetDetail(street);
    fetchStreetWeather(street, force);
  }
  function selectCity(id) {
    var city = getCity(id) || CITIES[0];
    cityState.cityId = city.id;
    cityState.streetId = null;
    state.session.city = city.id;
    var sel = $('#citySelect');
    if (sel) sel.value = city.id;
    var saved = state.session.street && getStreetIn(city, state.session.street) ? state.session.street : city.streets[0].id;
    renderStreetList($('#streetSearch').value || '');
    selectStreet(saved, false);
  }
  function openCityTab() {
    var prevNav = state.session.nav;
    state.session.nav = 'weather';
    setActiveNav('weather');
    $('#noChat').hidden = true;
    $('#chatView').hidden = true;
    $('#settingsView').hidden = true;
    $('#cityView').hidden = false;
    // На телефоне колонка .main видна только с классом chat-open — иначе погода не открывается.
    $('#appFrame').classList.add('chat-open');
    playView($('#cityView'), navDir(prevNav, 'weather'));
    var savedCity = state.session.city && getCity(state.session.city) ? state.session.city : 'krasnoyarsk';
    if (cityState.cityId !== savedCity) {
      cityState.cityId = savedCity;
      renderCitySelect();
      renderStreetList('');
    } else if (!$('#streetList').childNodes.length) {
      renderCitySelect();
      renderStreetList($('#streetSearch').value || '');
    }
    var city = getCity(cityState.cityId);
    var savedStreet = state.session.street && getStreetIn(city, state.session.street) ? state.session.street : city.streets[0].id;
    selectStreet(savedStreet, false);
  }

  /* ---------- Официальный чат «Безопасность» ---------- */
  function ensureServiceChat() {
    var sc = getChat('service');
    if (!sc) {
      sc = { id: 'service', type: 'service', name: 'Telegram You · Безопасность', username: 'telegram_you_security', avatar: av('T', GRADS.berry), status: 'Официальные уведомления', about: 'Коды входа и важные уведомления. Никому не сообщайте коды.', pinned: false, muted: false, unread: 0, draft: '', messages: [] };
      state.chats.service = sc;
      if (sc.messages.length === 0) {
        sc.messages.push({ id: 'm' + (++state.counters.msg), from: 'service', time: Date.now(), type: 'text', read: true, text: 'Здесь появляются коды входа и важные уведомления Telegram You.\n\nНикому не сообщайте коды — даже если собеседник представляется сотрудником Telegram You.' });
      }
    }
    if (state.order.indexOf('service') === -1) {
      var si = state.order.indexOf('saved');
      state.order.splice(si === -1 ? 0 : si + 1, 0, 'service');
    }
    return sc;
  }
  function normalizePhone(p) { return String(p || '').replace(/\D/g, ''); }
  function isRegisteredPhone(full) {
    var n = normalizePhone(full);
    if (!n || n.length < 5) return false;
    return normalizePhone(state.profile.phone) === n && !!state.profile.createdAt;
  }
  function deliverSecurityCode(full, code) {
    var sc = ensureServiceChat();
    var text = '🔐 **Код входа в Telegram You**\n\nВаш код для номера ' + full + ': **' + code + '**\n\n⚠️ **Никому не сообщайте этот код.** Сотрудники Telegram You никогда не спрашивают коды подтверждения.\n\nЕсли вы не пытались войти — смените код-пароль в настройках.';
    pushMessage('service', { from: 'service', type: 'text', text: text, read: false });
    sc.unread = (sc.unread || 0) + 1;
    setPreview('service', 'Код входа в Telegram You — никому не сообщайте');
    state.order = state.order.filter(function (x) { return x !== 'service'; });
    var si = state.order.indexOf('saved');
    state.order.splice(si === -1 ? 0 : si + 1, 0, 'service');
    renderList();
    if (isActive('service')) { renderMessages(); renderHeader(); }
    save();
  }

  /* ---------- Вход по номеру телефона и создание аккаунта ---------- */
  var AUTH_COUNTRIES = [
    { c: 'RU', d: '+7', n: 'Россия', f: '🇷🇺' }, { c: 'KZ', d: '+7', n: 'Казахстан', f: '🇰🇿' }, { c: 'BY', d: '+375', n: 'Беларусь', f: '🇧🇾' },
    { c: 'UA', d: '+380', n: 'Украина', f: '🇺🇦' }, { c: 'UZ', d: '+998', n: 'Узбекистан', f: '🇺🇿' }, { c: 'KG', d: '+996', n: 'Кыргызстан', f: '🇰🇬' },
    { c: 'TJ', d: '+992', n: 'Таджикистан', f: '🇹🇯' }, { c: 'TM', d: '+993', n: 'Туркменистан', f: '🇹🇲' }, { c: 'AM', d: '+374', n: 'Армения', f: '🇦🇲' },
    { c: 'GE', d: '+995', n: 'Грузия', f: '🇬🇪' }, { c: 'AZ', d: '+994', n: 'Азербайджан', f: '🇦🇿' }, { c: 'MD', d: '+373', n: 'Молдова', f: '🇲🇩' },
    { c: 'LV', d: '+371', n: 'Латвия', f: '🇱🇻' }, { c: 'LT', d: '+370', n: 'Литва', f: '🇱🇹' }, { c: 'EE', d: '+372', n: 'Эстония', f: '🇪🇪' },
    { c: 'US', d: '+1', n: 'США', f: '🇺🇸' }, { c: 'CA', d: '+1', n: 'Канада', f: '🇨🇦' }, { c: 'GB', d: '+44', n: 'Великобритания', f: '🇬🇧' },
    { c: 'DE', d: '+49', n: 'Германия', f: '🇩🇪' }, { c: 'FR', d: '+33', n: 'Франция', f: '🇫🇷' }, { c: 'IT', d: '+39', n: 'Италия', f: '🇮🇹' },
    { c: 'ES', d: '+34', n: 'Испания', f: '🇪🇸' }, { c: 'PL', d: '+48', n: 'Польша', f: '🇵🇱' }, { c: 'TR', d: '+90', n: 'Турция', f: '🇹🇷' },
    { c: 'AE', d: '+971', n: 'ОАЭ', f: '🇦🇪' }, { c: 'IL', d: '+972', n: 'Израиль', f: '🇮🇱' }, { c: 'IN', d: '+91', n: 'Индия', f: '🇮🇳' },
    { c: 'CN', d: '+86', n: 'Китай', f: '🇨🇳' }, { c: 'JP', d: '+81', n: 'Япония', f: '🇯🇵' }, { c: 'KR', d: '+82', n: 'Южная Корея', f: '🇰🇷' },
    { c: 'BR', d: '+55', n: 'Бразилия', f: '🇧🇷' }, { c: 'MX', d: '+52', n: 'Мексика', f: '🇲🇽' }, { c: 'AU', d: '+61', n: 'Австралия', f: '🇦🇺' },
    { c: 'RS', d: '+381', n: 'Сербия', f: '🇷🇸' }, { c: 'CZ', d: '+420', n: 'Чехия', f: '🇨🇿' }, { c: 'FI', d: '+358', n: 'Финляндия', f: '🇫🇮' },
    { c: 'NO', d: '+47', n: 'Норвегия', f: '🇳🇴' }, { c: 'SE', d: '+46', n: 'Швеция', f: '🇸🇪' }, { c: 'NL', d: '+31', n: 'Нидерланды', f: '🇳🇱' },
    { c: 'CH', d: '+41', n: 'Швейцария', f: '🇨🇭' }, { c: 'PT', d: '+351', n: 'Португалия', f: '🇵🇹' }, { c: 'GR', d: '+30', n: 'Греция', f: '🇬🇷' },
    { c: 'EG', d: '+20', n: 'Египет', f: '🇪🇬' }, { c: 'ZA', d: '+27', n: 'ЮАР', f: '🇿🇦' }, { c: 'AR', d: '+54', n: 'Аргентина', f: '🇦🇷' },
    { c: 'ID', d: '+62', n: 'Индонезия', f: '🇮🇩' }, { c: 'VN', d: '+84', n: 'Вьетнам', f: '🇻🇳' }, { c: 'TH', d: '+66', n: 'Таиланд', f: '🇹🇭' },
    { c: 'SG', d: '+65', n: 'Сингапур', f: '🇸🇬' }, { c: 'MY', d: '+60', n: 'Малайзия', f: '🇲🇾' }, { c: 'SA', d: '+966', n: 'Саудовская Аравия', f: '🇸🇦' },
    { c: 'IR', d: '+98', n: 'Иран', f: '🇮🇷' }, { c: 'PK', d: '+92', n: 'Пакистан', f: '🇵🇰' }, { c: 'NG', d: '+234', n: 'Нигерия', f: '🇳🇬' }, { c: 'KE', d: '+254', n: 'Кения', f: '🇰🇪' }
  ];
  var authState = { step: 'phone', country: 'RU', rawPhone: '', fullPhone: '', code: '', error: '', name: '', username: '', existing: false, remote: false, reqId: '', remoteName: '', remoteUsername: '' };
  var loginReq = {};      // на устройстве, где аккаунт уже открыт: ожидающие коды входа с других устройств
  var authLookup = null;  // поиск существующего аккаунта по номеру в онлайн-каталоге при входе

  function authCountry(code) {
    for (var i = 0; i < AUTH_COUNTRIES.length; i++) if (AUTH_COUNTRIES[i].c === code) return AUTH_COUNTRIES[i];
    return AUTH_COUNTRIES[0];
  }
  function authSetError(msg) {
    authState.error = msg || '';
    var el = $('#authError');
    if (el) el.textContent = authState.error;
    if (msg) {
      var card = $('#authCard');
      if (card) { card.classList.remove('auth-shake'); void card.offsetWidth; card.classList.add('auth-shake'); }
    }
  }
  function authShowSms() {
    var pop = $('#smsPop');
    if (!pop) return;
    $('#smsText').textContent = 'Код подтверждения: ' + authState.code + '. Никому его не сообщайте.';
    pop.hidden = false;
    pop.style.animation = 'none'; void pop.offsetWidth; pop.style.animation = '';
  }
  function renderAuthStep() {
    var body = $('#authBody');
    if (!body) return;
    var html = '';
    if (authState.step === 'phone') {
      var cur = authCountry(authState.country);
      html = '<h1 class="auth-title">Вход в Telegram You</h1>' +
        '<p class="auth-sub">Введите номер телефона — подойдёт номер любой страны. Новому номеру код не нужен: аккаунт создаётся сразу. Если номер уже зарегистрирован, код придёт в официальный чат «Telegram You · Безопасность».</p>' +
        '<div class="auth-row"><select class="auth-select" id="authCountry" aria-label="Страна">' +
          AUTH_COUNTRIES.map(function (cc) { return '<option value="' + cc.c + '"' + (cc.c === cur.c ? ' selected' : '') + '>' + cc.n + ' (' + cc.d + ')</option>'; }).join('') +
        '</select><input class="auth-input" id="authPhone" type="tel" inputmode="tel" placeholder="999 123-45-67" autocomplete="tel" value="' + esc(authState.rawPhone) + '"></div>' +
        '<div class="auth-error" id="authError">' + esc(authState.error) + '</div>' +
        '<button type="button" class="auth-btn" id="authNext">Продолжить</button>' +
        '<p class="auth-note">Можно ввести номер с кодом страны вручную, например +44 7700 900123.</p>';
      var savedAccs = accList();
      var retSnap = addAccReturnKey ? accFind(addAccReturnKey) : null;
      if (savedAccs.length || retSnap) {
        var retName = '';
        if (retSnap) { try { retName = (JSON.parse(retSnap.state).profile.name || ('+' + addAccReturnKey)); } catch (e) { retName = '+' + addAccReturnKey; } }
        html += '<div class="auth-saved">' +
          (retSnap ? '<button type="button" class="auth-btn" id="authAccCancel" style="margin-top:10px">← Отмена: вернуться к «' + esc(retName) + '»</button>' : '') +
          (savedAccs.length ? '<p class="auth-note" style="margin-top:12px">Сохранённые аккаунты на этом устройстве:</p>' + savedAccs.map(function (a) {
            return '<button type="button" class="auth-link auth-saved-item" data-acc-restore="' + esc(a.key) + '">' + esc(a.name) + (a.username ? ' · @' + esc(a.username) : '') + '</button>';
          }).join('') : '') +
          '</div>';
      }
    } else if (authState.step === 'code') {
      html = '<button type="button" class="auth-back" id="authBack">← Изменить номер</button>' +
        '<h1 class="auth-title">Введите код</h1>' +
        '<p class="auth-sub">Номер <b>' + esc(authState.fullPhone) + '</b> уже зарегистрирован. ' + (authState.remote ? 'Код входа отправлен в чат <b>Telegram You · Безопасность</b> на устройстве, где вы уже вошли. Откройте там Telegram You — код появится в этом чате.' : 'Код входа отправлен в официальный чат <b>Telegram You · Безопасность</b> вашего аккаунта.') + '</p>' +
        '<input class="auth-code" id="authCode" inputmode="numeric" maxlength="5" placeholder="•••••" autocomplete="one-time-code" aria-label="Код из чата Безопасность">' +
        '<div class="auth-error" id="authError">' + esc(authState.error) + '</div>' +
        '<button type="button" class="auth-btn" id="authVerify">Войти</button>' +
        '<div>' + (authState.remote ? '' : '<button type="button" class="auth-link" id="authOpenChat">Открыть чат «Безопасность»</button>') + '<button type="button" class="auth-link" id="authResend" style="margin-left:14px">' + (authState.remote ? 'Отправить запрос ещё раз' : 'Отправить ещё раз') + '</button></div>' +
        '<p class="auth-note">' + (authState.remote ? 'Аккаунт с этим номером уже существует — создавать новый не нужно. Код подтверждает вход на этом устройстве.' : 'Никому не сообщайте код — сотрудники Telegram You никогда его не спрашивают.') + '</p>';
    } else if (authState.step === 'viewchat') {
      var scm = getChat('service');
      var sm = scm ? scm.messages.slice(-20) : [];
      html = '<button type="button" class="auth-back" id="authBackChat">← К вводу кода</button>' +
        '<h1 class="auth-title">Telegram You · Безопасность</h1>' +
        '<p class="auth-sub">Официальные уведомления. Никому не сообщайте коды.</p>' +
        '<div class="auth-msgs" id="authMsgs">' + sm.map(function (m) {
          return '<div class="auth-msg">' + fmtText(m.text || '') + '<span>' + fmtTime(m.time) + '</span></div>';
        }).join('') + '</div>' +
        '<button type="button" class="auth-btn" id="authBackChat2">К вводу кода</button>';
    } else {
      var initial = (authState.name.trim().charAt(0) || 'A').toUpperCase();
      html = '<button type="button" class="auth-back" id="authBack2">← Назад</button>' +
        '<div class="avatar avatar-96 auth-ava" id="authAvaPreview">' + badgeSvg(initial, 'sky') + '</div>' +
        '<h1 class="auth-title">Создание аккаунта</h1>' +
        '<p class="auth-sub">Номер <b>' + esc(authState.fullPhone) + '</b> ещё не зарегистрирован — код подтверждения не требуется. Укажите имя и @username.</p>' +
        '<input class="auth-input auth-field" id="authName" placeholder="Ваше имя" maxlength="32" value="' + esc(authState.name) + '">' +
        '<input class="auth-input auth-field" id="authUsername" placeholder="@username" maxlength="33" value="@' + esc(authState.username) + '">' +
        '<div class="auth-error" id="authError">' + esc(authState.error) + '</div>' +
        '<button type="button" class="auth-btn" id="authCreate">Создать аккаунт</button>' +
        '<p class="auth-note">Данные аккаунта и переписка хранятся только на этом компьютере.</p>';
    }
    body.innerHTML = html;
    body.classList.remove('auth-step');
    void body.offsetWidth;
    body.classList.add('auth-step');

    if (authState.step === 'phone') {
      var sel = $('#authCountry'), inp = $('#authPhone');
      sel.addEventListener('change', function () { authState.country = this.value; authState.error = ''; });
      inp.addEventListener('input', function () { authState.rawPhone = this.value; });
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') authSubmitPhone(); });
      $('#authNext').addEventListener('click', authSubmitPhone);
      var accCancelBtn = $('#authAccCancel');
      if (accCancelBtn) accCancelBtn.addEventListener('click', function () { restoreSavedAccount(addAccReturnKey); });
      Array.prototype.forEach.call(body.querySelectorAll('[data-acc-restore]'), function (b) {
        b.addEventListener('click', function () { restoreSavedAccount(b.getAttribute('data-acc-restore')); });
      });
      setTimeout(function () { try { inp.focus(); } catch (e) {} }, 60);
    } else if (authState.step === 'code') {
      var codeInp = $('#authCode');
      codeInp.addEventListener('input', function () { this.value = this.value.replace(/\D/g, '').slice(0, 5); });
      codeInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') authVerifyCode(); });
      $('#authVerify').addEventListener('click', authVerifyCode);
      $('#authBack').addEventListener('click', function () { authState.step = 'phone'; authState.error = ''; authState.remote = false; renderAuthStep(); });
      var ocBtn = $('#authOpenChat');
      if (ocBtn) ocBtn.addEventListener('click', function () { authState.step = 'viewchat'; authState.error = ''; renderAuthStep(); });
      $('#authResend').addEventListener('click', function () {
        authState.error = '';
        if ($('#authError')) $('#authError').textContent = '';
        if (authState.remote) { authSendLoginRequest(); toast('Запрос на код отправлен на устройство, где вы уже вошли'); return; }
        authState.code = String(Math.floor(10000 + Math.random() * 90000));
        deliverSecurityCode(authState.fullPhone, authState.code);
        toast('Новый код отправлен в чат «Безопасность»');
      });
      setTimeout(function () { try { codeInp.focus(); } catch (e) {} }, 60);
    } else if (authState.step === 'viewchat') {
      $('#authBackChat').addEventListener('click', function () { authState.step = 'code'; renderAuthStep(); });
      $('#authBackChat2').addEventListener('click', function () { authState.step = 'code'; renderAuthStep(); });
      setTimeout(function () { var box = $('#authMsgs'); if (box) box.scrollTop = box.scrollHeight; }, 60);
    } else {
      var nmInp = $('#authName'), unInp = $('#authUsername');
      nmInp.addEventListener('input', function () {
        authState.name = this.value;
        var av = $('#authAvaPreview');
        if (av) av.innerHTML = badgeSvg((this.value.trim().charAt(0) || 'A').toUpperCase(), 'sky');
      });
      unInp.addEventListener('input', function () { authState.username = this.value; });
      nmInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') authCreateAccount(); });
      unInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') authCreateAccount(); });
      $('#authCreate').addEventListener('click', authCreateAccount);
      $('#authBack2').addEventListener('click', function () { authState.step = 'phone'; authState.error = ''; renderAuthStep(); });
      setTimeout(function () { try { nmInp.focus(); } catch (e) {} }, 60);
    }
  }
  function authSubmitPhone() {
    var raw = ($('#authPhone') ? $('#authPhone').value : authState.rawPhone || '').trim();
    var digits = raw.replace(/\D/g, '');
    if (!digits) { authSetError('Введите номер телефона'); return; }
    var full;
    if (raw.charAt(0) === '+') {
      if (digits.length < 7 || digits.length > 15) { authSetError('Проверьте номер: от 7 до 15 цифр с кодом страны'); return; }
      full = '+' + digits;
    } else {
      var cc = authCountry(authState.country);
      full = cc.d + digits.replace(/^0+/, '');
      var total = full.replace(/\D/g, '').length;
      if (digits.length < 5 || total > 15) { authSetError('Проверьте номер телефона'); return; }
    }
    authState.rawPhone = raw;
    authState.fullPhone = full;
    authState.error = '';
    authState.remote = false; authState.reqId = '';
    var last4 = full.replace(/\D/g, '').slice(-4);
    if (isRegisteredPhone(full)) {
      authBeginExisting(full, last4, true, null);
      return;
    }
    /* Аккаунт мог быть создан на другом устройстве: ищем его запись в онлайн-каталоге по номеру. */
    var btn0 = document.getElementById('authNext');
    if (btn0) { btn0.disabled = true; btn0.textContent = 'Проверяем номер…'; }
    authLookupAccount(normalizePhone(full), function (rec) {
      if (authState.step !== 'phone' || authState.fullPhone !== full) return;
      var btn1 = document.getElementById('authNext');
      if (btn1) { btn1.disabled = false; btn1.textContent = 'Продолжить'; }
      if (rec) {
        authBeginExisting(full, last4, false, rec);
      } else {
        authState.existing = false;
        authState.code = '';
        authState.step = 'name';
        if (!authState.name) authState.name = state.profile.name || '';
        if (!authState.username) authState.username = 'user' + last4;
        renderAuthStep();
      }
    });
  }
  function authLookupAccount(digits, cb) {
    if (!digits) { cb(null); return; }
    if (NET.dir[digits]) { cb(NET.dir[digits]); return; }
    if (!NET.connected || !NET.client) { cb(null); return; }
    var topic = NET_NS + 'dir/' + digits;
    var done = false, timer = null;
    function finish(rec) {
      if (done) return; done = true;
      if (timer) clearTimeout(timer);
      try { NET.client.unsubscribe(topic); } catch (e) {}
      if (authLookup && authLookup.cb === finish) authLookup = null;
      cb(rec || null);
    }
    authLookup = { digits: digits, cb: finish };
    timer = setTimeout(function () { finish(null); }, 3000);
    try { NET.client.subscribe(topic, { qos: 0 }); } catch (e) { finish(null); }
  }
  function authBeginExisting(full, last4, localExisting, rec) {
    authState.existing = true;
    authState.remote = !localExisting;
    authState.code = '';
    authState.error = '';
    authState.step = 'code';
    if (localExisting) {
      authState.code = String(Math.floor(10000 + Math.random() * 90000));
      renderAuthStep();
      deliverSecurityCode(full, authState.code);
    } else {
      /* Вход с другого устройства: код показывается в чате «Безопасность» на устройстве, где аккаунт уже открыт. */
      authState.reqId = 'lr' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      authState.remoteName = (rec && rec.name) || '';
      authState.remoteUsername = (rec && rec.username) || '';
      renderAuthStep();
      authSendLoginRequest();
    }
  }
  function authSendLoginRequest() {
    if (!NET.connected || !NET.client || !authState.remote || !authState.reqId) { authSetError('Нет соединения с сетью — повторите позже'); return; }
    var d = normalizePhone(authState.fullPhone);
    try { NET.client.subscribe(NET_NS + 'loginok/' + d + '/' + authState.reqId, { qos: 0 }); } catch (e) {}
    try { NET.client.publish(NET_NS + 'login/' + d + '/' + authState.reqId, JSON.stringify({ reqId: authState.reqId, time: Date.now() }), { qos: 0 }); } catch (e) {}
  }
  function authSubmitRemoteCode(val) {
    if (!NET.connected || !NET.client) { authSetError('Нет соединения с сетью'); return; }
    authSetError('');
    var d = normalizePhone(authState.fullPhone);
    try { NET.client.publish(NET_NS + 'loginv/' + d + '/' + authState.reqId, JSON.stringify({ reqId: authState.reqId, code: val, time: Date.now() }), { qos: 0 }); } catch (e) {}
    toast('Проверяем код…');
  }
  function authCompleteRemoteLogin(p) {
    state.profile.name = String(p.name || 'Пользователь').slice(0, 40);
    state.profile.username = sanitizeUsername(p.username || '') || ('user' + normalizePhone(authState.fullPhone).slice(-4));
    state.profile.phone = authState.fullPhone;
    state.profile.loggedIn = true;
    state.profile.verified = isOwnerUsername(state.profile.username);
    state.profile.dev = isOwnerUsername(state.profile.username);
    state.profile.createdAt = state.profile.createdAt || Date.now();
    authState.remote = false; authState.reqId = '';
    var sc = ensureServiceChat();
    if (sc) sc.unread = 0;
    applyProfile();
    save();
    finishAuth();
  }
  function authVerifyCode() {
    var val = ($('#authCode') ? $('#authCode').value : '').trim();
    if (val.length !== 5) { authSetError('Введите 5 цифр из чата «Безопасность»'); return; }
    if (authState.remote) { authSubmitRemoteCode(val); return; }
    if (val !== authState.code) {
      authSetError('Неверный код. Попробуйте ещё раз');
      if ($('#authCode')) $('#authCode').value = '';
      return;
    }
    authState.error = '';
    if (authState.existing) {
      state.profile.loggedIn = true;
      var sc = ensureServiceChat();
      sc.unread = 0;
      save();
      finishAuth();
      return;
    }
    authState.step = 'name';
    if (!authState.name) authState.name = state.profile.name || '';
    var last4 = authState.fullPhone.replace(/\D/g, '').slice(-4);
    if (!authState.username) authState.username = 'user' + last4;
    renderAuthStep();
  }
  function authCreateAccount() {
    var nm = ($('#authName') ? $('#authName').value : authState.name || '').trim() || 'Пользователь';
    var un = sanitizeUsername($('#authUsername') ? $('#authUsername').value : authState.username) || ('user' + authState.fullPhone.replace(/\D/g, '').slice(-4));
    if (usernameOwner(un)) {
      var base = un; var n = 2;
      while (usernameOwner(un)) { un = base + (n++); }
    }
    state.profile.name = nm;
    state.profile.username = un;
    state.profile.phone = authState.fullPhone;
    state.profile.loggedIn = true;
    /* Галочка и знак разработчика — только у @bluedibless. */
    state.profile.verified = isOwnerUsername(un);
    state.profile.dev = isOwnerUsername(un);
    state.profile.createdAt = state.profile.createdAt || Date.now();
    applyProfile();
    save();
    finishAuth();
  }
  function finishAuth() {
    addAccReturnKey = '';
    var scr = $('#authScreen');
    if (scr) scr.hidden = true;
    if ($('#smsPop')) $('#smsPop').hidden = true;
    /* Если этот аккаунт уже сохранялся на устройстве — поднимаем его переписку и настройки. */
    accRestoreIfSaved(myDigits());
    bgReportState();
    applyProfile();
    renderList(true);
    if (state.session.nav === 'settings') { renderHeader(); openSettingsTab('main'); }
    else if (state.session.nav === 'weather') { renderHeader(); openCityTab(); }
    else if (state.session.selectedId && getChat(state.session.selectedId)) selectChat(state.session.selectedId, { keepFocus: true });
    else selectChat('saved', { keepFocus: true });
    save();
    toast('Добро пожаловать, ' + (state.profile.name || '') + '!');
    subscribeOwn();
    publishDir();
    ensureNotifyPermission();
  }
  function showAuth(step) {
    closeCtxMenu();
    if (!$('#modal').hidden) closeModal();
    authState = { step: step || 'phone', country: 'RU', rawPhone: '', fullPhone: '', code: '', error: '', name: '', username: '', existing: false, remote: false, reqId: '', remoteName: '', remoteUsername: '' };
    if ($('#smsPop')) $('#smsPop').hidden = true;
    var scr = $('#authScreen');
    if (scr) scr.hidden = false;
    renderAuthStep();
  }

  /* ---------- Старт ---------- */
  applyProfile();
  bind();
  renderList(true);
  syncAndroidBg();

  // Восстанавливаем активный чат, вкладку погоды или настроек
  if (!state.profile.loggedIn) {
    showAuth('phone');
  } else if (state.session.nav === 'settings') {
    renderHeader();
    openSettingsTab('main');
  } else if (state.session.nav === 'weather') {
    renderHeader();
    openCityTab();
  } else if (state.session.selectedId && getChat(state.session.selectedId)) {
    var id0 = state.session.selectedId;
    if (id0 !== 'saved' || window.innerWidth > 960) selectChat(id0, { keepFocus: true });
    else { renderHeader(); }
  }

  // мобильная адаптация при ресайзе
  window.addEventListener('resize', function () {
    if (window.innerWidth > 960) $('#appFrame').classList.remove('chat-open');
  });

  window.addEventListener('pointerdown', function () { LOCK.last = Date.now(); }, true);
  window.addEventListener('pointerdown', ensureNotifyPermission, { once: true });
  /* iOS/Android: первый жест разблокирует звук для будущих звонков и уведомлений. */
  window.addEventListener('pointerdown', function () { ensureAudioUnlocked(); }, { capture: true, passive: true });
  window.addEventListener('touchstart', function () { ensureAudioUnlocked(); }, { capture: true, passive: true });
  window.addEventListener('click', function () { ensureAudioUnlocked(); }, { capture: true, passive: true });
  /* PWA (iOS/Android/браузер): service worker кэширует оболочку, чтобы приложение открывалось из «Домой» как обычное. */
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
  } catch (e) {}
  window.addEventListener('keydown', function () { LOCK.last = Date.now(); }, true);
  if (state.profile.loggedIn) ensureNotifyPermission();
  setTimeout(function () { checkAppUpdate(false); }, 4000);
  setInterval(function () { if (state.profile.loggedIn && document.visibilityState !== 'hidden') checkAppUpdate(false); }, 3600000);
  setInterval(function () {
    if (!state.profile.loggedIn || LOCK.locked || !passcodeOn()) return;
    var Sl = state.profile.settings || {};
    var mins = Sl.autoLock === 'never' ? 0 : parseInt(Sl.autoLock || '5', 10);
    if (mins && Date.now() - LOCK.last > mins * 60000) showLock();
  }, 15000);
  if (state.profile.loggedIn && passcodeOn()) showLock();
  window.addEventListener('pagehide', function () { if (NET.connected && state.profile.loggedIn) publishPresence(false); });
  window.addEventListener('pageshow', function (e) { if (e && e.persisted) netResumeCheck(true); });
  window.addEventListener('focus', function () { refreshWinState(); ackActiveChatIfFocused(); netResumeCheck(false); });
  window.addEventListener('blur', function () { setTimeout(refreshWinState, 300); });
  document.addEventListener('visibilitychange', function () {
    refreshWinState();
    if (document.hidden) { NET.hiddenAt = Date.now(); return; }
    ackActiveChatIfFocused();
    var away = NET.hiddenAt ? (Date.now() - NET.hiddenAt) : 0;
    NET.hiddenAt = 0;
    /* iOS замораживает PWA и обрывает WebSocket, не всегда присылая 'close'. После возврата на экран
       принудительно переподключаемся (если приложение было скрыто дольше 5 секунд) — тогда же приходят
       пропущенные retained-сообщения и снова работает отправка. */
    netResumeCheck(away > 5000);
  });
  window.addEventListener('online', function () { renderNetUi(); if (!NET.connecting && !netHealthy()) netReconnectNow(); });
  window.addEventListener('offline', function () { netDisconnect(); renderNetUi(); });
  renderNetUi();
  netConnect();
  setInterval(function () { publishDir(); refreshWinState(); if (NET.connected && state.profile.loggedIn) publishPresence(true); }, 10000);
  setInterval(function () { if (NET.connected && state.profile.loggedIn) publishPresence(true); }, 5000);
  setInterval(refreshWinState, 4000);
  setInterval(function () {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (navigator.onLine === false) return;
    if (!NET.connected && !NET.connecting) { netConnect(); return; }
    if (NET.connected && !netHealthy()) { netReconnectNow(); return; }
    flushNetOutbox();
  }, 5000);
  setInterval(refreshPresenceUi, 10000);

  setInterval(function () { if (!$('#cityView').hidden) refreshBusTimes(); }, 30000);
  setInterval(function () {
    if ($('#cityView').hidden || !cityState.streetId) return;
    var sw = getStreet(cityState.streetId);
    if (sw) fetchStreetWeather(sw, true);
  }, 10 * 60 * 1000);

  // Экспорт для отладки/тестов
  window.TelegramYou = {
    getState: function () { return state; },
    getCall: function () { var ra = null, rt = 0; try { if (callState.audio && callState.audio.srcObject) { rt = callState.audio.srcObject.getAudioTracks().length; ra = callState.audio.paused ? 'paused' : 'playing'; } } catch (e) {} return { active: callState.active, dir: callState.dir, connected: callState.connected, peer: callState.peer, callId: callState.callId, ringing: !!callState.ringTimer, audio: !!(callState.ringCtx), pc: callState.pc ? (callState.pc.connectionState || callState.pc.iceConnectionState) : '', ice: callState.pc ? callState.pc.iceConnectionState : '', mic: callState.local ? callState.local.getAudioTracks().filter(function (t) { return t.readyState === 'live'; }).length : 0, remoteTracks: rt, remoteAudio: ra, mute: !!callState.mute, chatId: callState.chatId }; },
    openCityTab: openCityTab,
    selectCity: selectCity,
    selectStreet: selectStreet,
    selectChat: selectChat,
    sendText: function (t) { sendText(t); },
    net: NET,
    openPhoneChat: openPhoneChat,
    searchPhone: function (q) { var i = $('#searchInput'); i.value = q; renderList(); },
    reset: function () {
      try { store && store.removeItem(STORAGE_KEY); } catch (e) {}
      state = seedState();
      var cv = $('#cityView'), sv = $('#settingsView');
      if (cv) cv.hidden = true;
      if (sv) sv.hidden = true;
      applyProfile(); applyTheme(); applyAccent(); renderList(true); selectChat('saved'); save();
    }
  };
})();



