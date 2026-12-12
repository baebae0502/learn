/*
 * Mockup kit core: query parameters, icons, window shell, milestone overlay.
 *   ?theme=light|dark   (default: follow the OS)
 *   ?layout=A|B         (default B — the owner's choice; A is kept for comparison)
 *   ?font=system|pretendard
 *   ?density=compact|regular|comfortable
 *   ?ms=1               milestone overlay: every element tagged data-ms gets a dashed outline
 *                       and a badge; untagged interactive elements are counted as missing
 * Page-specific parameters (state, scene, page, menu, nav, part) are read by views.js.
 */
window.Mockup = (() => {
  const params = new URLSearchParams(location.search);
  const root = document.documentElement;
  const param = (name, allowed, fallback) => {
    const v = params.get(name);
    return v && allowed.includes(v) ? v : fallback;
  };
  const theme = param('theme', ['light', 'dark'], null);
  if (theme) root.dataset.theme = theme;
  root.dataset.layout = param('layout', ['A', 'B'], 'B');
  root.dataset.font = param('font', ['system', 'pretendard'], 'system');
  root.dataset.density = param('density', ['compact', 'regular', 'comfortable'], 'regular');
  const showMilestones = params.get('ms') === '1';
  if (showMilestones) root.dataset.msMode = '1';

  const isDark = () =>
    root.dataset.theme === 'dark' || (!root.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);

  function icon(name, cls = '') {
    const body = window.MockupIcons && window.MockupIcons[name];
    if (!body) throw new Error(`Unknown icon: ${name} (run scripts/build-mockup-icons.mjs)`);
    return `<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
  }

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const tagHex = (n) => `var(--tag-${n})`;
  const kbd = (...keys) => `<span class="kbd-group">${keys.map((k) => `<span class="kbd">${k}</span>`).join('')}</span>`;
  /** `data-ms` attribute; the label is what the screen catalogue (design-spec 10) calls the element. */
  const ms = (milestone, label) => `data-ms="${milestone}" data-ms-label="${esc(label)}"`;

  /** Palette launcher: a field-shaped button. A: title bar right; B: sidebar y 52–80 (title bar right when collapsed). */
  const launcher = () => `
    <div class="field launcher" role="button" aria-label="검색 및 명령" ${ms('M3', '⌘K 실행기')}>
      ${icon('search', 'sm')}<span class="placeholder ellipsis">검색 및 명령</span><span class="spacer"></span>${kbd('⌘', 'K')}
    </div>`;

  function tab(t) {
    const cls = ['tab', t.active ? 'is-active' : '', t.home ? 'home' : '', t.hover ? 'is-hover' : '', t.dragging ? 'is-dragging' : ''].join(' ');
    const close = t.home ? '' : `<span class="close" title="탭 닫기 ⌘W">${icon('x', 'sm')}</span>`;
    const idAttr = t.id ? `id="tab-${t.id}"` : '';
    const drag = t.style ? `style="${t.style}"` : '';
    return `<div ${idAttr} ${drag} class="${cls}" role="tab" aria-selected="${!!t.active}" title="${esc(t.title)}">${icon(t.icon)}<span class="title ellipsis">${esc(t.title)}</span>${close}</div>`;
  }

  const toggle = (cls, hidden = false) =>
    `<div class="icon-btn ${cls}" title="${hidden ? '사이드바 보기' : '사이드바 가리기'} ⌃⌘S" ${ms('M3', '사이드바 토글')}>${icon('panel-left')}</div>`;

  /**
   * Window shell. Same DOM for both layouts; CSS grid areas place the sidebar under the
   * title bar (A) or beside it at full height (B). With a single tab (the library alone,
   * M3–M6) there is no tab strip: the title bar becomes a unified toolbar (`unified`).
   */
  function windowShell({ tabs, unified = null, sidebar = '', main, inspector = null, overlays = '', above = '', inactive = false, cls: extra = '', style = '', tabsCls = '' }) {
    const single = tabs.length <= 1;
    const cls = ['window', inspector ? 'has-inspector' : '', sidebar ? '' : 'no-sidebar', inactive ? 'is-inactive' : '', single ? 'single-tab' : '', extra].join(' ');
    const middle =
      single && unified
        ? `${unified.lead || ''}<div class="tb-title" ${ms(unified.ms || 'M3', unified.msLabel || '통합 도구 막대 제목')}><span class="title ellipsis">${esc(unified.title)}</span>${unified.count ? `<span class="count num">${unified.count}</span>` : ''}</div>
           <div class="tb-actions">${unified.actions || ''}</div>`
        : tabsCls.includes('m7b')
          ? // M7b: the library tab stays at the start; the reader tabs scroll in their own box (spec 3.2).
            `<div class="tabs ${tabsCls}" role="tablist" ${ms('M7b', '탭 줄')}>${tabs.filter((t) => t.home).map(tab).join('')}<span class="tabs-sep" aria-hidden="true"></span><div class="tabs-scroll">${tabs.filter((t) => !t.home).map(tab).join('')}</div></div>`
          : `<div class="tabs ${tabsCls}" role="tablist" ${ms('M7', '탭 줄')}>${tabs.map(tab).join('')}</div>`;
    return `
    <div class="${cls}" ${style ? `style="${style}"` : ''}>
      <div class="traffic-lights" aria-hidden="true"><i class="close"></i><i class="min"></i><i class="zoom"></i></div>
      <header class="titlebar">
        ${toggle('tb-toggle', !sidebar)}
        ${middle}
        <div class="tb-launcher">${launcher()}</div>
      </header>
      <nav class="sidebar">
        <div class="sidebar-top">${toggle('')}</div>
        <div class="launcher-wrap">${launcher()}</div>
        ${sidebar}
      </nav>
      <main class="main">${main}</main>
      ${inspector ? `<aside class="inspector">${inspector}</aside>` : ''}
      ${overlays}
      <div class="sim-badge" title="macOS 창 크롬(신호등·비브런시)은 시뮬레이션입니다">SIMULATED</div>
    </div>${above}`;
  }

  /** Standard tab set; `active` is the id of the selected tab. */
  function standardTabs(active, extra = {}) {
    return [
      { id: 'library', title: '라이브러리', icon: 'library-big', home: true },
      { id: 'pdf', title: '분자생물학 6장 · 신호 전달', icon: 'file-text' },
      { id: 'video', title: '강의 04 · 세포 신호', icon: 'clapperboard' },
      { id: 'paper', title: 'G Protein–Coupled Receptor Dynamics in Live Cells', icon: 'file-text' },
      ...(extra.more || []),
    ].map((t) => ({ ...t, active: t.id === active }));
  }

  /**
   * Pop-up menus open 4 px below their button, left-aligned (or right-aligned with data-align="end").
   * Tooltips open 6 px below their target, centred on it and kept inside their container (design-spec 6).
   */
  function placeMenus() {
    // T1b: a passage's question panel stands 6 px over its chip (kept inside the panel's 16 gutters); the @ picker takes the composer's
    // width and stands 4 px over the text area (`data-above`, the field's id).
    for (const f of document.querySelectorAll('.passage-q[data-anchor], .at-picker[data-anchor]')) {
      const anchor = document.getElementById(f.dataset.anchor);
      if (!anchor) continue;
      const r = anchor.getBoundingClientRect();
      const host = f.offsetParent.getBoundingClientRect();
      if (f.classList.contains('at-picker')) {
        const above = document.getElementById(f.dataset.above).getBoundingClientRect();
        f.style.left = `${Math.round(r.left - host.left)}px`;
        f.style.width = `${Math.round(r.width)}px`;
        f.style.top = `${Math.round(above.top - host.top - f.offsetHeight - 4)}px`;
      } else {
        const w = f.offsetWidth;
        f.style.left = `${Math.round(Math.max(16, Math.min(r.left - host.left, host.width - w - 16)))}px`;
        f.style.top = `${Math.round(r.top - host.top - f.offsetHeight - 6)}px`;
      }
    }
    for (const tip of document.querySelectorAll('.tooltip[data-anchor]')) {
      const anchor = document.getElementById(tip.dataset.anchor);
      if (!anchor) {
        if (['t1b', '9b'].includes(params.get('m'))) tip.remove(); // a tooltip whose target is not drawn is not drawn either
        continue;
      }
      const r = anchor.getBoundingClientRect();
      const hostEl = tip.offsetParent;
      const host = hostEl.getBoundingClientRect();
      const w = tip.offsetWidth;
      // T1b: inside the tutor panel a tooltip keeps the panel's 16 px margin; elsewhere 8 px from the window's edge.
      // design-spec 6: a wrapping tooltip stays inside the panel's 16 gutter; M9b — 4 px inside the right panel's edge (M8b), 8 from the window's.
      const gut = tip.classList.contains('is-wrap') ? 16 : params.get('m') === '9b' ? (hostEl.classList.contains('inspector') ? 4 : 8) : params.get('m') === 't1b' ? (hostEl.classList.contains('inspector') ? 16 : 8) : 4;
      const left = Math.max(gut, Math.min(r.left + r.width / 2 - w / 2 - host.left, host.width - w - gut));
      // data-place="above": a target at the window's bottom (the composer's chip) — open 6 px over it instead.
      tip.style.top = `${Math.round(tip.dataset.place === 'above' ? r.top - host.top - tip.offsetHeight - 6 : r.bottom - host.top + 6)}px`;
      tip.style.left = `${Math.round(left)}px`;
    }
    // M7a selection pop-up: 8 px under the end of the selection (above it when there is no room), centred on that end
    // and kept inside the stage; it never takes the focus, so it is only placed here.
    for (const pop of document.querySelectorAll('.sel-popup[data-anchor]')) {
      const anchor = document.getElementById(pop.dataset.anchor);
      if (!anchor) continue;
      const rects = anchor.getClientRects();
      const r = rects[rects.length - 1];
      const host = pop.offsetParent.getBoundingClientRect();
      const w = pop.offsetWidth;
      const h = pop.offsetHeight;
      const below = r.bottom - host.top + 8;
      const above = rects[rects.length - 1].top - host.top - 8 - h;
      const fits = below + h <= host.height - 8;
      pop.dataset.placed = fits ? 'below' : 'above';
      pop.style.top = `${Math.round(fits ? below : above)}px`;
      pop.style.left = `${Math.round(Math.max(8, Math.min(r.right - host.left - w / 2, host.width - w - 8)))}px`;
    }
    // M9a annotation pop-over (spec 6.5): 8 px under the annotation's box, centred on it, kept inside the stage; it turns over
    // (above the box) when there is no room below. It takes no focus, so it is only placed here. The save panel (7.7) hangs under
    // the chip, its right edge on the chip's.
    for (const pop of document.querySelectorAll('.annot-pop[data-anchor], .save-pop[data-anchor]')) {
      const anchor = document.getElementById(pop.dataset.anchor);
      if (!anchor) continue;
      const rects = [...anchor.getClientRects()];
      const box = rects.length
        ? { left: Math.min(...rects.map((r) => r.left)), right: Math.max(...rects.map((r) => r.right)), top: Math.min(...rects.map((r) => r.top)), bottom: Math.max(...rects.map((r) => r.bottom)) }
        : anchor.getBoundingClientRect();
      const host = pop.offsetParent.getBoundingClientRect();
      const w = pop.offsetWidth;
      const h = pop.offsetHeight;
      if (pop.classList.contains('save-pop')) {
        pop.style.top = `${Math.round(box.bottom - host.top + 6)}px`;
        pop.style.left = `${Math.round(Math.max(8, Math.min(box.right - host.left - w, host.width - w - 8)))}px`;
        continue;
      }
      const gap = 8 + (pop.dataset.gap ? Number(pop.dataset.gap) : 0);
      const below = box.bottom - host.top + gap;
      const fits = below + h <= host.height - 8 && pop.dataset.place !== 'above';
      pop.dataset.placed = fits ? 'below' : 'above';
      pop.style.top = `${Math.round(fits ? below : box.top - host.top - gap - h)}px`;
      pop.style.left = `${Math.round(Math.max(8, Math.min((box.left + box.right) / 2 - host.left - w / 2, host.width - w - 8)))}px`;
    }
    // M7b: a strip that overflows scrolls the active tab to the middle of the visible part (spec 3.2: it is always seen);
    // the edge with more tabs behind it fades (the strip has no scroll bar).
    for (const strip of document.querySelectorAll('.tabs-scroll')) {
      const a = strip.querySelector('.tab.is-active');
      if (strip.scrollWidth <= strip.clientWidth) continue;
      if (a) {
        const sr = strip.getBoundingClientRect();
        const r = a.getBoundingClientRect();
        strip.scrollLeft += r.left + r.width / 2 - (sr.left + sr.width / 2);
      }
      strip.dataset.fadeStart = strip.scrollLeft > 1 ? '1' : '0';
      strip.dataset.fadeEnd = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1 ? '1' : '0';
    }
    // M7b: a native context menu opens with its top-left corner at the pointer, which sits inside the tab.
    for (const menu of document.querySelectorAll('.menu[data-pointer-in]')) {
      const tab = document.getElementById(menu.dataset.pointerIn);
      const host = menu.offsetParent.getBoundingClientRect();
      const r = tab.getBoundingClientRect();
      const x = Math.round(r.left - host.left + 72);
      const y = Math.round(r.top - host.top + 20);
      menu.style.left = `${x}px`;
      menu.style.top = `${y}px`;
      for (const ptr of document.querySelectorAll('.pointer')) {
        ptr.style.left = `${x}px`;
        ptr.style.top = `${y}px`;
      }
      for (const note of document.querySelectorAll('.native-note')) {
        note.style.left = `${x}px`;
        note.style.top = `${y + menu.offsetHeight + 8}px`;
      }
    }
    for (const menu of document.querySelectorAll('.menu[data-anchor]')) {
      const anchor = document.getElementById(menu.dataset.anchor);
      if (!anchor) continue;
      const r = anchor.getBoundingClientRect();
      const host = menu.offsetParent.getBoundingClientRect();
      // data-place="above": no room below (a button at the window's bottom edge) — open 4 px above it instead.
      menu.style.top = menu.dataset.place === 'above' ? `${r.top - host.top - 4 - menu.offsetHeight}px` : `${r.bottom - host.top + 4}px`;
      if (menu.dataset.align === 'end') menu.style.right = `${host.right - r.right}px`;
      else menu.style.left = `${r.left - host.left}px`;
    }
    // M7b: a submenu opens beside the row of its parent menu, level with the row.
    for (const sub of document.querySelectorAll('.menu[data-sub-of]')) {
      const row = document.getElementById(sub.dataset.subOf);
      if (!row) continue;
      const r = row.getBoundingClientRect();
      const parent = row.closest('.menu').getBoundingClientRect();
      const host = sub.offsetParent.getBoundingClientRect();
      sub.style.top = `${Math.round(r.top - host.top - 5)}px`;
      sub.style.left = `${Math.round(parent.right - host.left - 2)}px`;
    }
  }

  const visible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };

  /** Interactive elements that must resolve to a milestone (own or ancestor `data-ms`). */
  const INTERACTIVE = [
    '.btn', '.icon-btn', '.field', '.seg', '.tab', '.chip', '.nav-row', '.table-row', '.th', '.thumb', '.cue',
    '.zoom-btn', '.speed-btn', '.mi', '.p-item', '.switch', '.checkbox', '.theme-tile', '.scrubber', '.drop-mode',
    '.collection-path', '.volume', '.toast', '.scope-btn',
    // Tutor (tutor.html)
    '.annot-note', '.annot-tail', '.cdot', '.save-chip', '.notes-row', '.memo-row', '.pop-note', '.frame-fail',
    '.cite', '.tool', '.tu-scope', '.tu-composer', '.attach', '.agent-row', '.radio', '.proposal', '.mat-chip', '.at-row',
  ].join(',');

  /**
   * Milestone overlay and coverage. Writes `window.__milestones` = { tagged: [{ms,label}], missing: [...] }
   * so the render report can be checked against the screen catalogue.
   */
  function milestones() {
    const scope = document.querySelector('.window');
    const tagged = [];
    const missing = [];
    if (scope) {
      for (const el of document.querySelectorAll('[data-ms]')) {
        if (visible(el)) tagged.push({ ms: el.dataset.ms, label: el.dataset.msLabel || el.textContent.trim().slice(0, 24) });
      }
      for (const el of document.querySelectorAll(INTERACTIVE)) {
        if (!visible(el) || el.closest('[data-ms]')) continue;
        missing.push(`${el.className} “${(el.getAttribute('title') || el.textContent).trim().slice(0, 24)}”`);
      }
    }
    window.__milestones = { tagged, missing };
    if (missing.length) console.warn(`milestone coverage: ${missing.length} untagged`, missing);
    if (!showMilestones) return;
    for (const el of document.querySelectorAll('[data-ms]')) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      const badge = document.createElement('span');
      badge.className = 'ms-badge';
      badge.textContent = el.dataset.ms;
      document.body.appendChild(badge);
      const w = badge.offsetWidth;
      const h = badge.offsetHeight;
      // A tag on the outline: straddles the element's top edge at its right end, so it never
      // covers the element's own glyphs, counts or dots.
      badge.style.left = `${Math.round(Math.max(2, Math.min(r.right - w - 4, innerWidth - w - 2)))}px`;
      // Small targets (dots, short rows of glyphs) get the tag fully above them.
      badge.style.top = `${Math.round(Math.max(1, r.height < 20 ? r.top - h - 2 : r.top - h / 2))}px`;
    }
  }

  /**
   * Copy lint for Korean UI text we write: a determiner (이·그·저·새·다른·각·모든·어느) and its noun,
   * and listed short compounds, must be bound with U+00A0 so a line never splits them.
   * User/document text (titles, subtitles, PDF pages) is out of scope.
   */
  const COPY = '.pe-text, .pe-title, .d-text, .ci-text, .ci-title, .notice p, .notice h2, .empty-state p, .empty-state h1, .hint, .sidebar-empty-hint, .dm-text, .t-body, .codec-notice p, .files, ' +
    '.tu-text, .tu-notice .nt, .tu-notice .nt-text, .tu-facts .f-title, .tu-facts .f-text, .tu-consent h2, .agent-row .a-text, .tu-banner, .sim-note, .tu-scope-list dd, .tu-learn-note, .tu-line .l-text, .tu-wait .w-text, ' +
    // M6
    '.trash-note, .ec-head, .restore-issues, ' +
    // M7a
    '.sp-body, .sp-note, .sp-status, .tr-consent p, .tr-note, .pw-error, ' +
    // M7b
    '.reading-line, .native-note, ' +
    // M7c
    '.match-status, .match-more, ' +
    // T1b
    '.pq-head, .region-bar, .at-picker .at-note, .tu-attach-fail span, .tooltip .why, ' +
    // M9a
    '.save-pop p, .frame-fail, .frame-bar .fb-title, .d-sub, .notes-pane .pe-text, .memo-list .pe-text, ' +
    // M9b
    '.proposal .p-kind, .proposal .ps-text, .notes-count, .cr-tail';
  const COMPOUNDS = ['쪽 번호', '디스크 공간', '필기와 태그', '지운 것', '새 위치', 'G 단백질', '새 컬렉션', '어느 쪽', '원본 파일', '자막 파일', '현재 위치', '본문 일치', '끌어 놓', '지금 화면', '읽은 대본', '필기 색', '필기 도구', '필기 칸', '시간 메모', '정지 화면', '확인 문제', '임시 내보내기', '필기 내보내기', '펜 필기', '노트 제안'];
  function copyLint() {
    const issues = [];
    for (const el of document.querySelectorAll(COPY)) {
      const t = el.textContent;
      for (const m of t.matchAll(/(?:^|[\s(‘“])(이|그|저|새|다른|각|모든|어느) (?=[가-힣])/g)) issues.push(`“${m[0].trim()} …” in ${el.className}`);
      for (const c of COMPOUNDS) if (t.includes(c)) issues.push(`“${c}” in ${el.className}`);
    }
    window.__copyLint = issues;
    if (issues.length) console.warn(`copy lint: ${issues.length}`, issues);
  }

  /** A conversation is scrolled to its newest message only when it overflows (`.to-end`); a short one starts at the top. */
  function scrollToEnd() {
    for (const el of document.querySelectorAll('.to-end')) {
      el.classList.remove('to-end');
      const overflow = el.scrollHeight - el.clientHeight;
      if (overflow > 1) {
        el.classList.add('to-end');
        // Scrolled past the session's title (or the title is far above): the title line under the panel head appears.
        const title = el.querySelector(':scope > .tu-title');
        const sticky = el.previousElementSibling;
        if (sticky && sticky.classList.contains('tu-sticky') && (!title || overflow > title.offsetHeight + 16)) sticky.hidden = false;
      }
    }
  }

  /**
   * A list drawn mid-scroll (`data-scroll="last-half"`, the capped library check): scrolled so its last row is half in
   * view, which is how a list that scrolls looks (overlay scroll bars are not drawn).
   */
  function scrollLists() {
    for (const el of document.querySelectorAll('[data-scroll="last-half"]')) {
      const last = el.lastElementChild;
      if (!last || el.scrollHeight <= el.clientHeight + 1) continue;
      el.scrollTop = Math.max(0, last.offsetTop - el.offsetTop + last.offsetHeight / 2 - el.clientHeight);
    }
  }

  /** A panel scrolled so that one of its elements ends near the bottom (`data-scroll-to` = a selector inside it). */
  function scrollInto() {
    for (const el of document.querySelectorAll('[data-scroll-to]')) {
      const t = el.querySelector(el.dataset.scrollTo);
      if (t) el.scrollTop = Math.max(0, t.offsetTop - el.offsetTop + t.offsetHeight - el.clientHeight + 24);
    }
  }


  /**
   * T1b paragraph highlight (spec 7.7): the fill follows each line rect; the 2 px bar is one per contiguous block per column, in the
   * margin 6 px left of the column's text start (the attach mark's grammar, design-spec 2.6) — never one bar per line.
   */
  function paraBars() {
    for (const hl of document.querySelectorAll('.cite-para')) {
      const page = hl.closest('.pdf-page');
      if (!page) continue;
      const pr = page.getBoundingClientRect();
      const k = pr.width / page.offsetWidth || 1;
      const rects = [...hl.getClientRects()].filter((r) => r.width > 2);
      const cols = [];
      for (const r of rects) {
        const c = cols.find((g) => Math.abs(g.mid - (r.left + r.right) / 2) < (pr.width * 0.18));
        if (c) { c.left = Math.min(c.left, r.left); c.top = Math.min(c.top, r.top); c.bottom = Math.max(c.bottom, r.bottom); }
        else cols.push({ mid: (r.left + r.right) / 2, left: r.left, top: r.top, bottom: r.bottom });
      }
      for (const c of cols) {
        const bar = document.createElement('span');
        bar.className = `para-bar ${hl.classList.contains('is-fading') ? 'is-fading' : ''}`;
        bar.style.left = `${(c.left - pr.left) / k - 16}px`; // the attach bar's own offset (`.attach-bar { left: -16px }`)
        bar.style.top = `${(c.top - pr.top) / k + 2}px`;
        bar.style.height = `${(c.bottom - c.top) / k - 4}px`;
        page.appendChild(bar);
      }
    }
  }

  /**
   * "답하는 중…" (design-spec 6, 튜터 입력창): one unbreakable unit beside 중지; when the composer's foot row cannot hold it whole next to its
   * buttons it steps aside whole — the placeholder "답을 받는 중입니다", 중지 and the caret say the same (M9b critique round 1).
   */
  function fitAnswering() {
    for (const label of document.querySelectorAll('.tu-composer .foot .tu-answering')) {
      const foot = label.parentElement;
      if (foot.scrollWidth > foot.clientWidth + 0.5) label.remove();
    }
  }

  async function mount(html) {
    document.body.innerHTML = html;
    await document.fonts.ready;
    fitAnswering();
    scrollToEnd();
    scrollLists();
    scrollInto();
    placeMenus();
    paraBars();
    milestones();
    copyLint();
    root.dataset.ready = '1';
  }

  return { params, icon, esc, tagHex, kbd, ms, launcher, windowShell, standardTabs, mount, isDark, showMilestones };
})();
