/* East Renaissance Technology — mobile left/right swipe tab navigation (Soft Pop / Scale)
 *
 * 탭 순서 : 홈(index.html) ↔ 종목분석(chart.html) ↔ 13F(13f.html) ↔ 스터디(study.html)
 * 사용법  : 4개 메인 페이지에 <script src="swipe-nav.js?v=1" defer></script> 한 줄.
 *           detail/*.html 등 다른 페이지에서는 아무 동작도 하지 않는다.
 *
 * - 모바일 touch 전용 · 의존성 0 · 외부 요청 0 · 개인정보 수집/저장 0
 * - 표·차트(svg/canvas)·가로 스크롤 영역·버튼/링크/입력칸 위에서는 스와이프를 무시한다.
 * - 왼쪽으로 쓸기(dx < 0) → 다음 탭, 오른쪽으로 쓸기(dx > 0) → 이전 탭. 끝단에서는 무시.
 * - 전환 효과 "살짝 팝 (Scale)" — 떠나는 화면은 살짝 작아지며 사라지고(1 → 0.96), 새 화면은 살짝 작은 상태에서 톡 커지며 등장(0.94 → 1)
 *     · ::view-transition-old(root): scale(1) → scale(0.96), opacity 1 → 0 (240ms cubic-bezier(0.22, 1, 0.36, 1), mix-blend-mode: normal)
 *     · ::view-transition-new(root): scale(0.94) → scale(1), opacity 0 → 1 (280ms cubic-bezier(0.22, 1, 0.36, 1), mix-blend-mode: normal)
 *     · transform-origin: center center
 *   Cross-document View Transitions(@view-transition { navigation: auto; } + CSS keyframes)로 처리하고,
 *   미지원 브라우저는 이전 화면 exit(scale 1 → 0.96 + opacity 1 → 0, 130ms) → 이동 → 새 화면 enter(scale 0.94 → 1 + opacity 0 → 1, 260ms)
 *   폴백으로 처리한다. prefers-reduced-motion이면 모두 끈다.
 * - 스와이프 사실만 sessionStorage['er_swipe_dir'] = 'left'|'right' 로 1회성 전달한다(즉시 삭제).
 */
(function () {
  'use strict';

  var PAGES = ['index.html', 'chart.html', '13f.html', 'study.html'];
  var LABELS = ['홈', '종목분석', '13F', '스터디'];

  var MIN_DX = 72;        // 최소 수평 이동(px)
  var DOM_RATIO = 1.8;    // 수평 우세: |dx| > |dy| * 1.8
  var MAX_MS = 650;       // 최대 허용 시간(ms)
  var OLD_MS = 240;       // View Transitions: 떠나는 화면 scale down + fade 시간(ms)
  var NEW_MS = 280;       // View Transitions: 새 화면 scale pop in 시간(ms)
  var EXIT_MS = 130;      // 폴백: 떠나는 화면 exit 시간(ms)
  var ENTER_MS = 260;     // 폴백: 도착 화면 enter 시간(ms)
  var EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'; // 살짝 팝 이징
  var STORE_KEY = 'er_swipe_dir';
  var STYLE_ID = 'er-swipe-nav-style';
  var IND_ID = 'er-swipe-indicator';

  var IGNORE_SEL = 'table, .kf-scroll, .kf-tblwrap, .st-tblwrap, .sw-chips, .st-chips, .st-tabs, .chips, .controls, svg, canvas, input, select, textarea, button, a, [data-no-swipe]';

  function pageIndexFromPath(pathname) {
    var p = String(pathname || '').split('?')[0].split('#')[0];
    var seg = p.substring(p.lastIndexOf('/') + 1).toLowerCase();
    if (!seg) seg = 'index.html';
    for (var i = 0; i < PAGES.length; i++) {
      if (PAGES[i] === seg) return i;
    }
    return -1;
  }

  var idx = pageIndexFromPath(location.pathname);
  if (idx < 0) return; // 메인 4개 탭이 아니면 아무것도 하지 않는다 (detail/*.html 포함)

  /* ── 환경 판정 ── */
  function prefersReducedMotion() {
    try {
      return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) { return false; }
  }
  function supportsCrossDocVT() {
    // Cross-document View Transitions 는 pageswap / pagereveal 이벤트를 함께 제공한다.
    try { return ('onpagereveal' in window) || ('onpageswap' in window); } catch (e) { return false; }
  }

  /* ── sessionStorage (실패해도 조용히 무시) ── */
  function storeGet() {
    try { return sessionStorage.getItem(STORE_KEY) || ''; } catch (e) { return ''; }
  }
  function storeSet(v) {
    try { sessionStorage.setItem(STORE_KEY, v); } catch (e) {}
  }
  function storeClear() {
    try { sessionStorage.removeItem(STORE_KEY); } catch (e) {}
  }

  /* ── 스타일 주입: @view-transition + 살짝 팝 keyframes + 폴백 + 인디케이터 ── */
  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var css = ''
      + '@view-transition { navigation: auto; }'
      /* 살짝 팝 (Scale) — old: scale(1) → scale(0.96) + opacity 1 → 0 (240ms), new: scale(0.94) → scale(1) + opacity 0 → 1 (280ms) */
      + '@keyframes erPopOut { from { transform: scale(1); opacity: 1; } to { transform: scale(0.96); opacity: 0; } }'
      + '@keyframes erPopIn { from { transform: scale(0.94); opacity: 0; } to { transform: scale(1); opacity: 1; } }'
      + '::view-transition-old(root) { animation: erPopOut ' + OLD_MS + 'ms ' + EASE + ' both; mix-blend-mode: normal; transform-origin: center center; }'
      + '::view-transition-new(root) { animation: erPopIn ' + NEW_MS + 'ms ' + EASE + ' both; mix-blend-mode: normal; transform-origin: center center; }'
      /* 폴백(View Transitions 미지원): exit(scale 1 → 0.96, opacity 1 → 0, 130ms) → enter(scale 0.94 → 1, opacity 0 → 1, 260ms) */
      + 'html.er-swipe-exit { animation: erPopOut ' + EXIT_MS + 'ms ' + EASE + ' both; transform-origin: center center; }'
      + 'html.er-swipe-enter { animation: erPopIn ' + ENTER_MS + 'ms ' + EASE + ' both; transform-origin: center center; }'
      + '@media (prefers-reduced-motion: reduce) { html.er-swipe-exit, html.er-swipe-enter { animation: none; } ::view-transition-group(*), ::view-transition-old(*), ::view-transition-new(*), ::view-transition-old(root), ::view-transition-new(root) { animation: none !important; } }'
      + '#' + IND_ID + ' { position: fixed; top: 50%; transform: translateY(-50%); z-index: 2147483000; pointer-events: none; padding: 7px 12px; border-radius: 999px; font-size: 13px; font-weight: 700; line-height: 1.1; letter-spacing: 0.01em; color: #e6cf9c; background: rgba(11, 18, 32, 0.88); border: 1px solid rgba(230, 207, 156, 0.45); box-shadow: 0 6px 18px rgba(2, 6, 16, 0.35); opacity: 0; white-space: nowrap; }'
      + '#' + IND_ID + '.er-left { left: 10px; }'
      + '#' + IND_ID + '.er-right { right: 10px; }';
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = css;
    (document.head || document.documentElement).appendChild(st);
  }

  /* ── 도착 페이지 처리 ──
   *  - View Transitions 지원: ::view-transition-old/new(root) 살짝 팝(old 240ms / new 280ms)이 그대로 재생
   *  - 미지원 폴백: enter 팝(scale 0.94 → 1, opacity 0 → 1, 260ms)
   *  - prefers-reduced-motion: 효과 없음
   *  - 저장된 스와이프 표시는 어느 경우든 1회성으로 즉시 삭제 */
  var arrivedDir = '';
  function playEnterFallback() {
    var root = document.documentElement;
    if (!root || !root.classList) return;
    root.classList.add('er-swipe-enter');
    setTimeout(function () {
      try { root.classList.remove('er-swipe-enter'); } catch (e) {}
    }, ENTER_MS + 60);
  }
  function playArrival() {
    var dir = storeGet();
    if (dir !== 'left' && dir !== 'right') return;
    storeClear(); // 새로고침·뒤로가기에서 재생되지 않도록 1회만
    if (!document.documentElement) return;
    if (prefersReducedMotion()) return;

    if (supportsCrossDocVT()) {
      arrivedDir = dir;
      // 안전 정리 타이머(느린 첫 렌더 대비, pagereveal에서 더 일찍 정리한다)
      setTimeout(function () { if (arrivedDir === dir) arrivedDir = ''; }, NEW_MS + 3000);
      return;
    }

    playEnterFallback();
  }

  /* ── pagereveal: View Transition 시작 여부 확인 ── */
  function onPageReveal(ev) {
    if (!arrivedDir) return;
    var dir = arrivedDir;
    arrivedDir = '';
    if (ev && ev.viewTransition) return; // VT 살짝 팝 전환이 처리한다
    // 이 탐색에서 View Transition이 시작되지 않았으면 폴백 enter 재생
    if (!prefersReducedMotion()) playEnterFallback(dir);
  }

  /* ── 가장자리 인디케이터 (문서 흐름 밖 fixed, 레이아웃 영향 0) ── */
  var indEl = null;
  function getIndicator() {
    if (indEl) return indEl;
    if (document.getElementById(IND_ID)) { indEl = document.getElementById(IND_ID); return indEl; }
    var el = document.createElement('div');
    el.id = IND_ID;
    el.className = 'er-swipe-indicator';
    if (el.setAttribute) el.setAttribute('aria-hidden', 'true');
    el.style.opacity = '0';
    (document.body || document.documentElement).appendChild(el);
    indEl = el;
    return indEl;
  }
  function showIndicator(dir, targetIdx, progress) {
    var el = getIndicator();
    var label = LABELS[targetIdx] || '';
    el.textContent = dir === 'left' ? (label + ' →') : ('← ' + label);
    el.className = 'er-swipe-indicator ' + (dir === 'left' ? 'er-right' : 'er-left');
    el.style.opacity = String(Math.min(1, Math.max(0, 0.15 + progress * 0.85)));
  }
  function hideIndicator() {
    if (!indEl) return;
    indEl.style.opacity = '0';
  }

  /* ── 탭 이동 ── */
  function targetIndexFor(dir) {
    if (dir === 'left') return idx < PAGES.length - 1 ? idx + 1 : -1;
    if (dir === 'right') return idx > 0 ? idx - 1 : -1;
    return -1;
  }
  function navigateTo(file) {
    try {
      if (location && typeof location.assign === 'function') location.assign(file);
      else location.href = file;
    } catch (e) {
      try { location.href = file; } catch (e2) {}
    }
  }

  /* ── 전환 시작: 스와이프 표시 저장 + (VT 지원) 즉시 이동 / (폴백) exit 살짝 팝 후 이동 ── */
  var navigating = false;
  function beginSwipeNav(dir, file) {
    if (navigating) return;
    navigating = true;
    storeSet(dir);

    if (prefersReducedMotion()) { navigateTo(file); return; }

    if (supportsCrossDocVT()) {
      navigateTo(file);
      return;
    }

    // 폴백: 떠나는 화면을 130ms 살짝 작아지며 사라지게 한 뒤 이동 (도착 페이지에서 260ms 살짝 팝 등장)
    var root = document.documentElement;
    if (!root || !root.classList) { navigateTo(file); return; }
    root.classList.add('er-swipe-exit');
    setTimeout(function () { navigateTo(file); }, EXIT_MS);
  }

  /* ── bfcache 복원 시 잔여 상태 정리 ── */
  function onPageShow(ev) {
    if (!ev || !ev.persisted) return;
    navigating = false;
    arrivedDir = '';
    storeClear();
    var root = document.documentElement;
    if (root && root.classList) {
      try {
        root.classList.remove('er-swipe-exit');
        root.classList.remove('er-swipe-enter');
      } catch (e) {}
    }
  }

  /* ── 터치 무시 대상 판정 ── */
  function elementOf(node) {
    if (!node) return null;
    if (node.nodeType === 1) return node;
    return node.parentElement || node.parentNode || null;
  }
  function overflowXOf(el) {
    var cs = null;
    try { cs = window.getComputedStyle ? window.getComputedStyle(el) : null; } catch (e) { cs = null; }
    if (!cs) return '';
    var v = cs.overflowX;
    if ((v === undefined || v === null || v === '') && typeof cs.getPropertyValue === 'function') {
      try { v = cs.getPropertyValue('overflow-x'); } catch (e) {}
    }
    return v || '';
  }
  function isIgnoredTarget(target) {
    if (!target) return false;
    if (typeof target.closest === 'function') {
      try { if (target.closest(IGNORE_SEL)) return true; } catch (e) {}
    }
    // 실제로 가로 스크롤 가능한 조상(자신 포함)이면 무시
    var el = target;
    while (el && el.nodeType === 1) {
      var sw = el.scrollWidth, cw = el.clientWidth;
      if (typeof sw === 'number' && typeof cw === 'number' && sw > cw + 4) {
        var ox = overflowXOf(el);
        if (ox === 'auto' || ox === 'scroll') return true;
      }
      el = el.parentElement;
    }
    return false;
  }

  /* ── 터치 추적 상태 ── */
  var tracking = false;
  var startX = 0, startY = 0, startT = 0;
  var curDx = 0, curDy = 0;

  function nowMs() {
    return typeof Date.now === 'function' ? Date.now() : new Date().getTime();
  }

  function resetDrag() {
    tracking = false;
    curDx = 0;
    curDy = 0;
    hideIndicator();
  }

  function onTouchStart(e) {
    resetDrag();
    if (navigating) return;
    if (!e || !e.touches || e.touches.length !== 1) return;
    var target = elementOf(e.target || e.srcElement);
    if (isIgnoredTarget(target)) return;
    var t = e.touches[0];
    if (!t) return;
    startX = t.clientX;
    startY = t.clientY;
    startT = nowMs();
    curDx = 0;
    curDy = 0;
    tracking = true;
  }

  function onTouchMove(e) {
    if (!tracking || !e) return;
    if (!e.touches || e.touches.length !== 1) { resetDrag(); return; } // 핀치 등 멀티터치 취소
    var t = e.touches[0];
    if (!t) return;
    curDx = t.clientX - startX;
    curDy = t.clientY - startY;

    var adx = Math.abs(curDx), ady = Math.abs(curDy);
    var elapsed = nowMs() - startT;
    var dir = curDx < 0 ? 'left' : 'right';
    var j = targetIndexFor(dir);
    if (adx < 14 || adx <= ady * 1.2 || elapsed > MAX_MS || j < 0) {
      hideIndicator();
      return;
    }
    showIndicator(dir, j, adx / MIN_DX);
  }

  function onTouchEnd(e) {
    if (!tracking) return;
    var dx = curDx, dy = curDy;
    if (e) {
      var pt = null;
      if (e.changedTouches && e.changedTouches.length) pt = e.changedTouches[0];
      else if (e.touches && e.touches.length) pt = e.touches[0];
      if (pt) {
        dx = pt.clientX - startX;
        dy = pt.clientY - startY;
      }
    }
    var elapsed = nowMs() - startT;
    tracking = false;
    curDx = 0;
    curDy = 0;
    hideIndicator();

    if (elapsed > MAX_MS) return;
    var adx = Math.abs(dx), ady = Math.abs(dy);
    if (adx < MIN_DX) return;
    if (!(adx > ady * DOM_RATIO)) return;

    var dir = dx < 0 ? 'left' : 'right';
    var j = targetIndexFor(dir);
    if (j < 0) return; // 끝단(홈에서 우측 / 스터디에서 좌측)은 무시

    beginSwipeNav(dir, PAGES[j]);
  }

  function onTouchCancel() {
    if (!tracking) return;
    resetDrag();
  }

  /* ── 리스너 등록 (passive: 네이티브 스크롤·탭 방해 없음) ── */
  var listenerOpts = false;
  try {
    var probe = Object.defineProperty({}, 'passive', { get: function () { listenerOpts = { passive: true }; return true; } });
    window.addEventListener('er-swipe-probe', null, probe);
    window.removeEventListener('er-swipe-probe', null, probe);
  } catch (e) { listenerOpts = false; }

  injectStyle();
  playArrival();
  window.addEventListener('pageshow', onPageShow, false);
  window.addEventListener('pagereveal', onPageReveal, false);
  document.addEventListener('touchstart', onTouchStart, listenerOpts);
  document.addEventListener('touchmove', onTouchMove, listenerOpts);
  document.addEventListener('touchend', onTouchEnd, listenerOpts);
  document.addEventListener('touchcancel', onTouchCancel, listenerOpts);
})();
