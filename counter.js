/* East Renaissance Technology — lightweight visit counter (Abacus, no signup / no cookies / no PII)
 *
 * Namespace : east-renaissance-gh-stats   (public stats only — never put personal data here)
 * Keys      : total · d_YYYYMMDD (KST) · p_home | p_chart | p_13f
 *             dev_mobile | dev_desktop · ref_direct | ref_search | ref_social | ref_other
 *
 * Usage: <body data-page="home|chart|13f"> and optional elements
 *        <b id="visit-today">–</b> · <b id="visit-total">–</b>
 *        <script src="counter.js" defer></script>
 *
 * - Same-tab session dedupe via sessionStorage: each page key once, site-wide keys once per session.
 * - localhost / 127.0.0.1 / file: only GET (never counts).
 * - 4s timeout, localStorage fallback for the last good values, quiet "–" on failure.
 */
(function () {
  'use strict';

  var API = 'https://abacus.jasoncameron.dev';
  var NS = 'east-renaissance-gh-stats';
  var TIMEOUT = 4000;

  var K_SITE = 'ri_hit_site_v1';   // sessionStorage: { total:1, d_20261228:1, dev_mobile:1, ref_direct:1 }
  var K_PAGE = 'ri_hit_page_v1';   // sessionStorage: { home:1, chart:1, 13f:1 }
  var K_CACHE_TOTAL = 'ri_cache_total_v1'; // localStorage: { v, t }
  var K_CACHE_DAY = 'ri_cache_day_v1';     // localStorage: { d, v, t }

  function store(name) {
    try { return window[name] || null; } catch (e) { return null; }
  }
  function readJSON(s, key) {
    if (!s) return {};
    try { var raw = s.getItem(key); return raw ? JSON.parse(raw) : {}; } catch (e) { return {}; }
  }
  function writeJSON(s, key, val) {
    if (!s) return;
    try { s.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  function todayKST() {
    try {
      var parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'
      }).formatToParts(new Date());
      var o = {};
      for (var i = 0; i < parts.length; i++) o[parts[i].type] = parts[i].value;
      if (o.year && o.month && o.day) return o.year + '-' + o.month + '-' + o.day;
    } catch (e) {}
    var d = new Date(Date.now() + 9 * 3600000);
    var mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    var dd = String(d.getUTCDate()).padStart(2, '0');
    return d.getUTCFullYear() + '-' + mm + '-' + dd;
  }

  function request(kind, key) {
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, TIMEOUT) : null;
    var url = API + '/' + kind + '/' + NS + '/' + encodeURIComponent(key);
    var opts = { method: 'GET', mode: 'cors', credentials: 'omit', cache: 'no-store' };
    if (ctrl) opts.signal = ctrl.signal;
    return fetch(url, opts).then(function (res) {
      if (timer) clearTimeout(timer);
      if (res.status === 404) return { ok: true, value: 0 }; // key not created yet = 0
      if (!res.ok) return { ok: false, value: null };
      return res.json().then(function (data) {
        var n = data && typeof data.value === 'number' ? data.value : Number(data && data.value);
        var good = typeof n === 'number' && isFinite(n);
        return { ok: good, value: good ? n : null };
      });
    }).catch(function () {
      if (timer) clearTimeout(timer);
      return { ok: false, value: null };
    });
  }

  function deviceKey() {
    var ua = navigator.userAgent || '';
    var mobileUA = /Android|iPhone|iPad|iPod|Mobile|Windows Phone|Opera Mini/i.test(ua);
    var w = window.innerWidth || document.documentElement.clientWidth || 9999;
    return (mobileUA || w <= 768) ? 'dev_mobile' : 'dev_desktop';
  }

  function refKey() {
    var host = '';
    if (document.referrer) {
      try { host = new URL(document.referrer).hostname.toLowerCase(); } catch (e) { host = ''; }
    }
    if (!host) return 'ref_direct';
    var self = (location.hostname || '').toLowerCase();
    if (host === self || host === 'east-renaissance.github.io' || host === 'localhost' || host === '127.0.0.1') {
      return 'ref_direct';
    }
    if (/(^|\.)google\.[a-z.]+$/.test(host) ||
        /(^|\.)(bing\.com|yahoo\.[a-z.]+|duckduckgo\.com|yandex\.[a-z.]+|baidu\.com|ecosia\.org|search\.naver\.com|search\.daum\.net)$/.test(host)) {
      return 'ref_search';
    }
    if (/(^|\.)(x\.com|twitter\.com|t\.co|facebook\.com|fb\.com|instagram\.com|threads\.net|threads\.com|linkedin\.com|lnkd\.in|youtube\.com|youtu\.be|tiktok\.com|reddit\.com|pinterest\.[a-z.]+|band\.us|kakao\.com|telegram\.org|t\.me|discord\.com|discord\.gg|bsky\.app|blog\.naver\.com|cafe\.naver\.com|post\.naver\.com|brunch\.co\.kr)$/.test(host)) {
      return 'ref_social';
    }
    return 'ref_other';
  }

  function fmt(n) {
    if (n === null || n === undefined || !isFinite(n)) return '–';
    try { return Number(n).toLocaleString('ko-KR'); } catch (e) { return String(n); }
  }

  function paint(todayVal, totalVal) {
    var i, els;
    els = document.querySelectorAll('#visit-today, [data-visit="today"]');
    for (i = 0; i < els.length; i++) els[i].textContent = fmt(todayVal);
    els = document.querySelectorAll('#visit-total, [data-visit="total"]');
    for (i = 0; i < els.length; i++) els[i].textContent = fmt(totalVal);
  }

  function run() {
    var ss = store('sessionStorage');
    var ls = store('localStorage');
    var page = (document.body && document.body.getAttribute('data-page')) || '';
    var today = todayKST();
    var dayKey = 'd_' + today.replace(/-/g, '');
    var local = location.protocol === 'file:' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname || '');

    var siteHits = readJSON(ss, K_SITE);
    var pageHits = readJSON(ss, K_PAGE);

    function site(key) {
      if (siteHits[key]) return request('get', key);
      return request('hit', key).then(function (r) {
        if (r.ok) { siteHits[key] = 1; writeJSON(ss, K_SITE, siteHits); }
        return r;
      });
    }
    function countPage() {
      if (!page || pageHits[page]) return;
      request('hit', 'p_' + page).then(function (r) {
        if (r.ok) { pageHits[page] = 1; writeJSON(ss, K_PAGE, pageHits); }
      });
    }

    var pTotal, pToday;
    if (local) {
      pTotal = request('get', 'total');
      pToday = request('get', dayKey);
    } else {
      pTotal = site('total');
      pToday = site(dayKey);
      site(deviceKey());
      site(refKey());
      countPage();
    }

    Promise.all([pTotal, pToday]).then(function (rs) {
      var total = rs[0] && rs[0].ok ? rs[0].value : null;
      var todayVal = rs[1] && rs[1].ok ? rs[1].value : null;

      if (total !== null) {
        writeJSON(ls, K_CACHE_TOTAL, { v: total, t: Date.now() });
      } else {
        var ct = readJSON(ls, K_CACHE_TOTAL);
        if (typeof ct.v === 'number') total = ct.v;
      }
      if (todayVal !== null) {
        writeJSON(ls, K_CACHE_DAY, { d: today, v: todayVal, t: Date.now() });
      } else {
        var cd = readJSON(ls, K_CACHE_DAY);
        if (cd.d === today && typeof cd.v === 'number') todayVal = cd.v;
      }
      paint(todayVal, total);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
})();
