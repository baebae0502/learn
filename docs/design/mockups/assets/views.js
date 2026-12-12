/*
 * Screen templates. Each `Mockup.render(name)` call composes the window shell with a view.
 * Page parameters (see docs/design/design-spec.md, 부록 A):
 *   library        ?state=none|multi|noresults|loading|empty-collection|trash|duplicates|edited
 *   library-empty  ?state=drop
 *   reader-pdf     ?page=original|sepia|dark &menu=zoom|view &nav=thumbs|outline &state=loading|error|missing|nooutline|trashed
 *                  M7a (with &m=7a — no tab strip, the 44 px toolbar of spec 4.2, an info-mode inspector with the 번역 section):
 *                  &find=open|none &select=consent|translating|translated|error|offline|long|same
 *                  &inspector=empty|translated|concat|consent|off &menu=zoom|view|copy|direction
 *                  &state=loading|error|missing|locked|trashed|nooutline (&pw=wrong) &w=1024|960 (a narrower window; M7b: 1024|1000)
 *                  M7b (with &m=7b — the tab strip of layout B, ‹ › in the reader toolbar, scroll and spread in the view menu):
 *                  &tabs=2|many|drag (one reader tab, 12 tabs that overflow, a tab being dragged)  &history=none|back|both
 *                  &view=menu|menu-scroll|menu-spread  &scroll=horizontal|page  &spread=odd  &menu=tab  &sidebar=hidden  &w=1024
 *   reader-video   ?state=nosubs|nomatch
 *                  M8a (with &m=8a — the M7b tab strip, a toolbar with 자막 ▾ only, the 대본 pane, the controls of spec 6.2):
 *                  &play=paused &hover=1|far &drag=1 &speed=1.25 &muted=1 &sub=two &track=en &tip=play|captions
 *                  &menu=subtitles|speed (&tracks=0) &state=match|nomatch|nosubs|unplayable|opening &follow=off &cursor=1 &cue=long
 *                  &drop=subs &toast=attached|attach-failed|removed &full=1 (&idle=1) &w=1024|960 (&volume=hover)
 *                  M8b (with &m=8b — the audio reader and the tutor beside video and audio): &media=audio &tutor=1 &w=1060|1024|960 &open=tutor &mode=info &nav=sessions
 *                  &step=consent|agents &empty=subs|nosubs &notice=nosubs &state=conv &chip=reading|failed &cite=checking|none (&tip=unread|outside) &unverified=1 &reground=1
 *                  &jumped=1 &refused=1 &frame=button|tip-opening|tip-streaming|chip|chip-tip|failed|bubble|sent|sent-list|sent-unsupported &sent=list &short=1
 *   library        ?m=8b (M8b): &row=audio &matches=time-audio &state=drop &toast=unpaired|unsupported &sidebar=sessions-audio   library-empty ?m=8b (&w=1024)
 *                  tutor ?m=8b&state=2|5 (the consent card's copy; the PDF's sent-scope line)
 *   library        ?m=8a (M8a): &panel=video-subs|video-subs-many &matches=time|time2|time-many (&scroll=end) &search=scope-menu
 *                  &state=noresults&scope=fulltext &state=drop &toast=unpaired
 *   reader-image   ?m=7c (M7c): &bg=light|dark|checker &img=small|transparent|diagram &zoom=width|400 &rotate=90 &menu=zoom|view
 *                  &state=loading|error|missing|trashed &w=1024 &sidebar=nopages
 *   library        ?m=7c (M7c): &search=scope-states|scope-menu (&indexing=1) &scope=fulltext&q=형광 &matches=3|many|loading|indexing|empty|locked
 *                  |truncated|truncated-none (an index cut at 5,000 pages: its line under the rows, or alone)
 *                  (many: &scroll=end) &panel=image|image-large|pdf-indexing|pdf-failed &state=noresults&scope=fulltext (&indexing=1 | &onechar=1)
 *   library-empty  ?m=7c (M7c): the formats line with images (&w=1024) and &state=drop with 파일 3개(PDF 1 · 이미지 2)
 *   palette        ?state=none
 *   settings       ?state=nobackup   ?section=translation (M7a: the 번역 group; &tr=off shows 번역 사용 끔)
 *   library        ?m=7b&tabs=2 (M7b: the library tab active with one reader tab open)  ?reading=pdf|video|legacy (M7b: the 읽기 section)
 *   library        ?columns=progress (M7a: the 진행 column right-aligned, unread items blank, sorted by it)
 *   dialogs        ?scene=duplicate|recovery|recovery-full|recovery-ok|backup|backup-missing|restore|restore-issues|purge|empty-trash|jobs|fatal|codec
 *   components     ?part=1|2|3|4|5 (4–5 = tutor)
 *   tutor          ?state=1…10 and the variants listed at the top of tutor.html
 * Every interactive element carries (or sits inside) a `data-ms` milestone; `?ms=1` shows them.
 */
(() => {
  const M = window.Mockup;
  const D = window.MockupData;
  const { icon, esc, kbd, tagHex, params, ms } = M;
  const state = params.get('state');

  // ── Shared bits ────────────────────────────────────────────────────────────
  const navRow = ({ label, ic, count, indent = 0, selected, focused, cursor, children, open, muted, cls = '', tag }) => {
    const classes = ['nav-row', selected ? 'is-selected' : '', focused ? 'is-focused' : '', cursor ? 'is-cursor' : '', muted ? 'is-muted' : '', cls].join(' ');
    const disclosure = children ? `<span class="disclosure">${icon(open ? 'chevron-down' : 'chevron-right', 'xs')}</span>` : '';
    const c = count === undefined || count === null ? '' : `<span class="count">${count}</span>`;
    return `<div class="${classes}" style="--indent:${indent}" role="treeitem" ${tag ? ms(tag[0], tag[1]) : ''}>${disclosure}${icon(ic)}<span class="label ellipsis">${esc(label)}</span>${c}</div>`;
  };

  const tagChip = (n, extra = '') => {
    const t = Object.values(D.tags).find((x) => x.color === n);
    return `<span class="chip ${extra}"><span class="dot" style="background:${tagHex(n)}"></span>${esc(t.name)}</span>`;
  };

  const kindIcon = (kind) => (kind === 'video' ? 'clapperboard' : kind === 'audio' ? 'audio-lines' : kind === 'image' ? 'image' : 'file-text');

  /** Web-drawn pop-up menu item (only for pop-up buttons inside the content, ADR-0005). */
  const mi = (label, { check, shortcut, active, disabled, title, sub, id } = {}) =>
    `<div ${id ? `id="${id}"` : ''} class="mi ${active ? 'is-active' : ''} ${disabled ? 'is-disabled' : ''}" ${title ? `title="${esc(title)}"` : ''}><span class="check">${check ? icon('check', 'sm') : ''}</span><span>${label}</span>${shortcut ? `<span class="shortcut">${shortcut}</span>` : ''}${sub ? `<span class="sub-mark">${icon('chevron-right', 'sm')}</span>` : ''}</div>`;

  // ── Library: sidebar ───────────────────────────────────────────────────────
  function librarySidebar({ empty = false, selected = 'molbio', focused = false, extra = '', collapsed = false } = {}) {
    const inTrash = selected === 'trash';
    // Special views appear only when they have content (design-spec 6, 트리).
    const specials = empty
      ? [{ id: 'all', label: '내 라이브러리', ic: 'library-big', tag: ['M4', '내 라이브러리'] }]
      : [
          { id: 'all', label: '내 라이브러리', ic: 'library-big', count: 128, tag: ['M4', '내 라이브러리'] },
          { id: 'recent', label: '최근 연 자료', ic: 'clock', tag: ['M5', '최근 연 자료'] },
          { id: 'unfiled', label: '미분류', ic: 'inbox', count: 12, tag: ['M5', '미분류'] },
          // Counts as the M6 views draw them: 중복 항목 = the items of its two groups (3 + 2), 휴지통 = its items +
          // its collection rows (7 + 2, spec 4.3).
          { id: 'dupes', label: '중복 항목', ic: 'copy', count: 5, tag: ['M5', '중복 항목'] },
          { id: 'trash', label: '휴지통', ic: 'trash-2', count: 9, tag: ['M6', '휴지통'] },
        ];
    const lib = specials.map((r) => navRow({ ...r, selected: r.id === selected, focused: r.id === selected && focused })).join('');

    let tree = '';
    if (empty) {
      tree = `<div class="sidebar-empty-hint">컬렉션이 없습니다. 자료를 묶으려면 새&nbsp;컬렉션을 만드세요.</div>`;
    } else {
      for (const c of D.collections) {
        const open = c.open && !collapsed;
        tree += navRow({
          label: c.name, ic: open ? 'folder-open' : 'folder', count: c.count, children: !!c.children, open,
          selected: c.id === selected, focused: c.id === selected && focused,
        });
        if (open) {
          for (const ch of c.children) {
            tree += navRow({ label: ch.name, ic: 'folder', count: ch.count, indent: 1, selected: ch.id === selected, focused: ch.id === selected && focused });
          }
        }
      }
    }

    const tagsHtml = empty
      ? ''
      : `<div class="tag-selector" ${ms('M5', '태그 선택기(표시 메뉴·필터)')}>
          <div class="head">태그<span class="spacer"></span><span class="icon-btn sm" title="태그 표시: 현재 보기의 태그만 · 모든 태그 · 이름순/많이 쓴 순">${icon('ellipsis', 'sm')}</span></div>
          <div class="tag-cloud">${
            // The trash view's "current view" is the items in the trash (시험 범위, 기말); every other tag is dim there.
            inTrash
              ? `${[1, 2, 4, 5].map((n) => tagChip(n, n === 2 ? '' : 'is-dim')).join('')}<span class="chip">기말</span>${[...D.plainTags, ...D.dimTags].map((t) => `<span class="chip is-dim">${esc(t)}</span>`).join('')}`
              : `${[1, 2, 4, 5].map((n) => tagChip(n)).join('')}
            ${D.plainTags.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}
            ${D.dimTags.map((t) => `<span class="chip is-dim">${esc(t)}</span>`).join('')}`
          }</div>
          <div class="field small">${icon('search', 'sm')}<span class="placeholder">태그 필터</span></div>
        </div>`;

    return `
      <div class="sidebar-scroll" role="tree">
        <div class="section-label">라이브러리</div>
        ${lib}
        <div ${ms('M5', '컬렉션 트리·새 컬렉션')}>
          <div class="section-label">컬렉션<span class="spacer"></span><span class="icon-btn sm" title="새 컬렉션 ⇧⌘N">${icon('folder-plus', 'sm')}</span></div>
          ${tree}
        </div>
        ${extra}
      </div>
      ${tagsHtml}`;
  }

  // ── Library: table ─────────────────────────────────────────────────────────
  const COLS = 'minmax(0, 1fr) 156px 52px 104px 120px';
  const COLS_KIND = 'minmax(0, 1fr) 156px 52px 88px 104px 120px'; // M7c: 종류 (88) after 연도, the app's default order
  // The trash adds a last column, 삭제한 날짜 (spec 4.3), the same width as 추가일.
  const TRASH_COLS = `${COLS} 120px`;

  function progressCell(p, { blankUnread = false } = {}) {
    if (p === null) return blankUnread ? '' : `<span class="c-tertiary">—</span>`;
    if (p === 100) return `<span class="inline-flag c-success">${icon('check', 'sm')}완료</span>`;
    return `<span class="progress"><i style="width:${p}%"></i></span><span class="pct">${p}%</span>`;
  }

  function tableRow(it, { selected, focused, hover, cursor, firstDots, progressEnd = false, kindCol = false }) {
    const cls = ['table-row', selected ? 'is-selected' : '', focused ? 'is-focused' : '', hover ? 'is-hover' : '', cursor ? 'is-cursor' : '', it.missing ? 'is-missing' : ''].join(' ');
    const dots = it.tags.length
      ? `<span class="tag-dots" ${firstDots ? ms('M5', '표의 색 점') : ''}>${it.tags.map((n) => `<i style="background:${tagHex(n)}"></i>`).join('')}</span>`
      : '';
    const linked = it.linked ? `<span class="c-tertiary" title="외부 파일 연결">${icon('link', 'sm')}</span>` : '';
    // 중복 항목: the row 모두 정리 keeps (the group's earliest import).
    const kept = it.kept ? `<span class="c-secondary t-footnote kept-mark" title="모두 정리하면 이 자료가 남습니다(가장 먼저 가져온 자료)">남김</span>` : '';
    const flag = it.missing
      ? `<span class="inline-flag c-warning" title="원본&nbsp;파일을 찾을 수 없습니다">${icon('triangle-alert', 'sm')}파일 없음</span>`
      : it.unplayable
        ? `<span class="inline-flag c-warning" title="이 동영상 형식은 재생할 수 없습니다">${icon('video-off', 'sm')}재생 불가</span>`
        : '';
    return `<div class="${cls}" role="row" aria-selected="${!!selected}">
      <div class="td" role="gridcell">${icon(kindIcon(it.kind))}<span class="title ellipsis">${it.mark ? esc(it.title).replace(it.mark, `<mark>${it.mark}</mark>`) : esc(it.title)}</span>${linked}${dots}${flag}${kept}</div>
      <div class="td" role="gridcell"><span class="ellipsis">${esc(it.authors)}</span></div>
      <div class="td num" role="gridcell">${it.year}</div>
      ${kindCol ? `<div class="td" role="gridcell"><span class="ellipsis">${{ pdf: 'PDF', video: '동영상', audio: '오디오', image: '이미지' }[it.kind]}</span></div>` : ''}
      <div class="td ${progressEnd ? 'end' : ''}" role="gridcell">${progressCell(it.progress, { blankUnread: progressEnd })}</div>
      <div class="td num" role="gridcell"><span class="ellipsis">${esc(it.added)}</span></div>
      ${it.deleted ? `<div class="td num" role="gridcell"><span class="ellipsis">${esc(it.deleted)}</span></div>` : ''}
    </div>`;
  }

  /**
   * A trashed collection (spec 4.3), always on top: folder icon and name in the title column, "자료 N개" (the items still
   * in the library) where the author goes, and its deleted date (critique 1-5, a proposal for the owner).
   */
  const trashCollectionRow = (c, first) =>
    `<div class="table-row is-collection" role="row" ${first ? ms('M6', '휴지통의 컬렉션 행') : ''}>
      <div class="td" role="gridcell">${icon('folder')}<span class="title ellipsis">${esc(c.name)}</span></div>
      <div class="td" role="gridcell"><span class="c-tertiary t-footnote num">자료 ${c.count}개</span></div>
      ${'<div class="td" role="gridcell"></div>'.repeat(3)}
      <div class="td num" role="gridcell"><span class="ellipsis">${esc(c.deleted)}</span></div>
    </div>`;

  /** `sorted`: the column that sorts the view (its arrow: `dir`); `extra`: columns after 추가일 (the trash's 삭제한 날짜). */
  function tableHead({ sorted = '추가일', dir = 'desc', extra = [], progressEnd = false, kindCol = false } = {}) {
    return ['제목', '저자', '연도', ...(kindCol ? ['종류'] : []), '진행', '추가일', ...extra]
      .map((l) => {
        const on = l === sorted;
        const tag = l === '진행' ? (progressEnd ? ms('M7a', '진행 열(오른쪽 정렬 · 읽지 않은 자료는 비움 · 정렬)') : ms('M7', '진행 열')) : l === '삭제한 날짜' ? ms('M6', '삭제한 날짜 열(최근순)') : '';
        return `<div class="th ${on ? 'is-sorted' : ''} ${progressEnd && l === '진행' ? 'end' : ''}" role="columnheader" ${tag}>${l}${on ? icon(dir === 'asc' ? 'chevron-up' : 'chevron-down', 'xs') : ''}</div>`;
      })
      .join('');
  }

  function libraryTable({ selectedIds = [1], focused = true, cursorId = null, body = null, items = D.items, cols = COLS, head = {}, top = '', progressEnd = false, kindCol = false } = {}) {
    let firstDotsDone = false;
    const rows =
      body ??
      top +
        items
          .map((it) => {
            const firstDots = !firstDotsDone && it.tags.length > 0;
            if (firstDots) firstDotsDone = true;
            // A group boundary in 중복 항목 (critique 1-6): a 1 px line between groups.
            const sep = it.groupStart ? '<div class="table-group-sep" role="presentation"></div>' : '';
            return sep + tableRow(it, { selected: selectedIds.includes(it.id), focused, cursor: it.id === cursorId, firstDots, progressEnd, kindCol });
          })
          .join('');
    return `<div class="table" role="grid" style="--cols:${cols}" ${ms('M4', '항목 표(정렬·열 구성·선택)')}>
      <div class="table-head" role="row">${tableHead({ ...head, progressEnd, kindCol })}</div>
      <div class="table-body">${rows}</div>
    </div>`;
  }

  const importButton = () =>
    `<div class="btn has-icon has-menu" title="가져오기 — 파일 가져오기… ⌘O · 외부 파일 연결… ⌥⌘O" ${ms('M3', '가져오기 단추·메뉴')}>${icon('plus')}가져오기${icon('chevron-down', 'xs')}</div>`;

  /**
   * `action`: the view's own button, left of 가져오기 (the trash's 휴지통 비우기…, 중복 항목's 모두 정리). `noImport`: the
   * trash view has no 가져오기 (what is imported goes to 내 라이브러리; ⌘O, the menu bar and drops still work).
   */
  /**
   * M7c (spec 5.8): the scope button takes the magnifier's place at the start of the quick-search field. `btn`: the
   * button's state (default | hover | pressed | focus); `scope`: meta | full — the placeholder follows the scope.
   */
  function scopeField({ scope = 'meta', value = '', btn = 'default', id = 'scope-btn', width = 240, focus = true } = {}) {
    const placeholder = scope === 'full' ? '제목, 저자, 태그, 본문 검색' : '제목, 저자, 태그 검색';
    const cls = btn === 'default' ? '' : `is-${btn}`;
    return `<div class="field ${value && focus ? 'is-focus' : ''}" style="width:${width}px" ${ms('M4', '빠른 검색')}>
      <span ${id ? `id="${id}"` : ''} class="scope-btn ${cls}" role="button" aria-haspopup="menu" aria-label="검색 범위" title="검색 범위" ${ms('M7c', '검색 범위 ▾ 단추')}>${icon('search', 'sm')}${icon('chevron-down', 'xs')}</span>
      ${value ? `<span class="value">${esc(value)}</span>${focus ? '<span class="caret"></span>' : ''}<span class="spacer"></span><span title="검색어 지우기">${icon('circle-x', 'sm')}</span>` : `<span class="placeholder ellipsis">${placeholder}</span>`}
    </div>`;
  }

  function libraryHeader({ title = '분자생물학', count = '48개', search = null, inspectorOn = true, toggleTitle = '항목 패널 가리기 ⌥⌘I', toggleMs = ['M4', '항목 패널 토글'], action = '', noImport = false, scope7c = null } = {}) {
    const field = scope7c
      ? scopeField(scope7c)
      : search
      ? `<div class="field is-focus" style="width:240px" ${ms('M4', '빠른 검색')}>${icon('search', 'sm')}<span class="value">${esc(search)}</span><span class="caret"></span><span class="spacer"></span><span title="검색어 지우기">${icon('circle-x', 'sm')}</span></div>`
      : `<div class="field" style="width:240px" ${ms('M4', '빠른 검색')}>${icon('search', 'sm')}<span class="placeholder ellipsis">제목, 저자, 태그 검색</span></div>`;
    return `<div class="pane-header">
      <span class="title ellipsis">${esc(title)}</span>${count ? `<span class="count num">${count}</span>` : ''}
      <span class="spacer"></span>
      ${action}
      ${noImport ? '' : importButton()}
      ${field}
      <div class="icon-btn ${inspectorOn ? 'is-on' : ''}" title="${toggleTitle}" ${ms(toggleMs[0], toggleMs[1])}>${icon('panel-right')}</div>
    </div>`;
  }

  // ── Library: inspector ─────────────────────────────────────────────────────
  const sectionHead = (title, extra = '') =>
    `<div class="section-head">${icon('chevron-down', 'xs')}<span>${title}</span><span class="spacer"></span>${extra}</div>`;

  /**
   * A trashed item's head (M6 proposal, Zotero's "Restore to Library"): the actions row keeps its grammar with 복원 in
   * the place of 열기 (the default, as in the reader's notice), and under it where the item is and since when.
   */
  const trashActions = (deleted) =>
    `<div class="actions"><div class="btn primary" title="복원">복원</div></div>
        <div class="trash-note">${icon('trash-2', 'sm')}<span class="ellipsis">휴지통에 있습니다 · ${esc(deleted)}에 옮김</span></div>`;

  /** Edited copies another app saved next to the read-only copy (spec 6): one line, then each copy with its two buttons. */
  const editedCopies = (copies) =>
    `<div class="card edited-copies" ${ms('M6', '다른 앱에서 고친 수정본 줄(새 자료로 가져오기·Finder에서 보기)')}>
      <div class="ec-head">다른&nbsp;앱에서 고친 수정본 ${copies.length}개</div>
      ${copies
        .map(
          (c) => `<div class="ec-item">
            <div class="ec-name ellipsis" title="${esc(c.name)}">${esc(c.name)}</div>
            <div class="ec-meta num">${esc(c.at)}</div>
            <div class="ec-actions"><div class="btn small">새&nbsp;자료로 가져오기</div><div class="btn small has-icon" title="그 파일을 고른 채 Finder를 엽니다">${icon('folder-search', 'sm')}Finder에서 보기</div></div>
          </div>`,
        )
        .join('')}
    </div>`;

  /**
   * The item panel. `trashed`: read-only (spec 4.3) — no edit or add buttons, and the head's actions give way to the
   * trash note.
   */
  function inspectorItem(it = D.selectedItem, { trashed = false } = {}) {
    const kv = (rows) => `<dl class="kv">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
    const r = it.reading;
    const pages = it.pages ?? r?.pages;
    const tags = it.tags ?? [];
    const head = trashed
      ? `<div class="item-head" ${ms('M6', '휴지통 항목 패널 머리(복원 · ‘휴지통에 있습니다’ 줄)')}>`
      : `<div class="item-head" ${ms('M4', '항목 패널 머리(열기·Finder에서 보기)')}>`;
    return `<div class="inspector-scroll" ${it.scrollTo ? `data-scroll-to="${it.scrollTo}"` : ''} ${trashed ? ms('M6', '휴지통 항목 패널(읽기 전용)') : ''}>
      ${head}
        ${it.preview ?? ''}
        <div class="kind">${icon(it.kindIcon ?? (it.video ? 'clapperboard' : 'file-text'), 'sm')}${it.kindText ? esc(it.kindText) : `${esc(it.kind)} · ${it.video ? it.length : `${pages}쪽`}`}</div>
        <h2>${esc(it.title)}</h2>
        <div class="authors">${esc(it.authors)} · ${it.year ?? 2024}</div>
        ${
          trashed
            ? trashActions(it.deleted)
            : `<div class="actions">
          <div class="btn primary" title="열기 ↩">열기</div>
          <div class="btn has-icon" title="Finder에서 보기 ⇧⌘R">${icon('folder-search')}Finder에서 보기</div>
        </div>`
        }
      </div>
      ${it.matches ?? ''}
      ${
        r?.done
          ? `<section class="section" ${ms('M7c', '읽기 절(이미지: 한 번 보면 ✓ 완료)')}>
        ${sectionHead('읽기')}
        <div class="inline-flag c-success" style="display:flex;min-height:20px">${icon('check', 'sm')}완료</div>
        <div class="t-footnote c-secondary reading-line" style="margin-top:4px">열어\u00a0봄\u00a0· ${esc(r.opened)}</div>
      </section>`
          : r
          ? `<section class="section" ${ms('M7b', '읽기 절')}>
        ${sectionHead('읽기')}
        <div class="row gap-8"><span class="progress wide thick"><i style="width:${r.percent}%"></i></span><span class="pct t-footnote">${r.percent}%</span></div>
        <div class="t-footnote c-secondary reading-line" style="margin-top:4px"><span class="num">${r.time ?? (r.pages ? `${r.page}\u00a0/\u00a0${r.pages}쪽` : `${r.page}쪽`)}</span>에서\u00a0멈춤\u00a0· ${esc(r.opened).replace(/ /g, '\u00a0')}</div>
      </section>`
          : ''
      }
      <section class="section" ${ms('M4', '정보 절·편집')}>
        ${sectionHead('정보', trashed ? '' : `<span class="icon-btn sm" title="정보 편집">${icon('pencil', 'sm')}</span>`)}
        ${kv(it.info)}
      </section>
      <section class="section" ${ms('M5', '태그 절')}>
        ${sectionHead('태그', trashed ? '' : `<span class="icon-btn sm" title="태그 추가">${icon('plus', 'sm')}</span>`)}
        <div class="tag-cloud">${tags.map((n) => tagChip(n)).join('')}${it.plainTags.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</div>
      </section>
      <section class="section" ${ms('M5', '컬렉션 절')}>
        ${sectionHead('컬렉션')}
        ${it.collections
          .map((path) => `<div class="collection-path">${icon('folder', 'sm')}${path.map(esc).join(`<span class="sep">›</span>`)}</div>`)
          .join('')}
      </section>
      <section class="section" ${ms('M4', '파일 절·해시 복사')}>
        ${sectionHead('파일')}
        <dl class="kv">${it.file.map(([k, v]) => `<dt>${k}</dt><dd class="ellipsis">${esc(v)}</dd>`).join('')}
          ${it.fileExtra ?? ''}
          <dt>SHA-256</dt><dd class="row gap-6"><span class="mono c-secondary" title="${it.shaFull}">${it.sha}</span><span class="icon-btn sm" title="전체 SHA-256 복사">${icon('copy', 'sm')}</span></dd>
        </dl>
        ${it.copies ? editedCopies(it.copies) : ''}
      </section>
    </div>`;
  }

  /** The video row's panel: a lecture stopped at 12:34 (M7b 읽기 section). */
  const VIDEO_ITEM = {
    video: true,
    kind: '동영상',
    length: '52:10',
    title: '강의 04 · 세포 신호',
    authors: '윤재하',
    year: 2025,
    info: [['강의자', '윤재하'], ['연도', '2025'], ['길이', '52:10'], ['언어', '한국어'], ['추가일', '어제 오후 8:38']],
    reading: { time: '18:20', percent: 35, opened: '어제' },
    file: [['보관', '복사본 · 라이브러리 안'], ['크기', '312 MB'], ['원래 이름', 'lecture04_cell_signaling.mp4']],
    sha: '4d03be71…',
    shaFull: '4d03be71a96c2e50f8173b4da09e5c6f1827d3a4b05e9f26c7d18a3e04b5f692',
    tags: [2],
    plainTags: [],
    collections: [['분자생물학']],
  };

  /** Several trashed items chosen (the purge sheet's view): the summary, read-only, with the same trash note. */
  function inspectorTrashMulti(ids) {
    const items = ids.map((id) => D.trash.items.find((x) => x.id === id));
    return `<div class="inspector-scroll" ${ms('M6', '휴지통 항목 패널(여러 개, 읽기 전용)')}>
      <div class="item-head">
        <div class="kind">${icon('files', 'sm')}PDF 2개 · 동영상 1개 · 합계 386 MB</div>
        <h2>자료 ${items.length}개 선택</h2>
        <div class="multi-list">${items.map((it) => `<div class="collection-path">${icon(kindIcon(it.kind), 'sm')}<span class="ellipsis">${esc(it.title)}</span></div>`).join('')}</div>
        ${trashActions(items[0].deleted)}
      </div>
    </div>`;
  }

  function inspectorNone({ stats = true } = {}) {
    return `<div class="pane-empty" ${ms('M4', '선택 없음 항목 패널')}>
      ${icon('mouse-pointer-2')}
      <div class="pe-title">선택한 자료 없음</div>
      <div class="pe-text">표에서 자료를 고르면 정보와 읽기 진행이 여기에 보입니다.</div>
      ${stats ? `<div class="pe-text c-tertiary" style="margin-top:12px">${params.get('m') === '7c' ? '분자생물학\u00a0· 자료 48개(PDF\u00a032\u00a0· 동영상\u00a013\u00a0· 이미지\u00a03)\u00a0· 1.9\u00a0GB' : '분자생물학 · 자료 48개(PDF 35 · 동영상 13) · 1.9 GB'}</div>` : ''}
    </div>`;
  }

  function inspectorMulti(ids) {
    const items = ids.map((id) => D.items.find((x) => x.id === id));
    return `<div class="inspector-scroll" ${ms('M4', '다중 선택 항목 패널')}>
      <div class="item-head">
        <div class="kind">${icon('files', 'sm')}PDF ${items.length}개 · 합계 9.8 MB</div>
        <h2>자료 ${items.length}개 선택</h2>
        <div class="multi-list">${items.map((it) => `<div class="collection-path">${icon(kindIcon(it.kind), 'sm')}<span class="ellipsis">${esc(it.title)}</span></div>`).join('')}</div>
        <div class="actions">
          <div class="btn primary" title="선택한 자료를 각각 탭으로 엽니다 ↩" ${ms('M7', '탭 여러 개로 열기')}>탭 ${items.length}개로 열기</div>
          <div class="btn has-menu" title="컬렉션에 추가" ${ms('M5', '컬렉션에 추가 메뉴')}>컬렉션에 추가${icon('chevron-down', 'xs')}</div>
        </div>
      </div>
      <section class="section" ${ms('M5', '공통 태그 절')}>
        ${sectionHead('공통 태그')}
        <div class="t-footnote c-secondary">세 자료에 함께 붙은 태그가 없습니다.</div>
        <div class="tag-cloud" style="margin-top:8px"><span class="chip add">${icon('plus', 'sm')}모두에 태그 추가</span></div>
      </section>
      <section class="section" ${ms('M5', '공통 컬렉션 절')}>
        ${sectionHead('컬렉션')}
        <div class="collection-path">${icon('folder', 'sm')}분자생물학</div>
      </section>
    </div>`;
  }

  // ── M7c: pictures drawn by the mockup itself (no third-party photos) ──────────────────────────────────────────────
  let svgUid = 0;
  /**
   * The "large photo": a 4032 × 3024 test picture made of gradients and shapes, with a fine grid so that 400 % shows
   * detail. `view` crops it (zoomed scenes): [x, y, w, h] in picture pixels.
   */
  function photoSvg({ width, height, view = null }) {
    const u = ++svgUid;
    const box = view ? view.join(' ') : '0 0 4032 3024';
    const bars = ['#f2f2f2', '#e8d825', '#27c9d3', '#2fbf4f', '#c93fc4', '#d63a3a', '#3550d6']
      .map((c, i) => `<rect x="${i * 576}" y="0" width="576" height="170" fill="${c}"/>`)
      .join('');
    return `<svg width="${width}" height="${height}" viewBox="${box}" preserveAspectRatio="none" role="img" aria-label="시험 무늬">
      <defs>
        <linearGradient id="sky${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#16315f"/><stop offset=".42" stop-color="#4f7fb8"/><stop offset=".7" stop-color="#f1b36b"/></linearGradient>
        <radialGradient id="sun${u}"><stop offset="0" stop-color="#fff6d8"/><stop offset=".5" stop-color="#ffd27a" stop-opacity=".85"/><stop offset="1" stop-color="#ffb347" stop-opacity="0"/></radialGradient>
        <linearGradient id="sea${u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f7f8f"/><stop offset="1" stop-color="#0f3a46"/></linearGradient>
        <pattern id="fine${u}" width="84" height="84" patternUnits="userSpaceOnUse"><path d="M84 0H0V84" fill="none" stroke="#fff" stroke-opacity=".16" stroke-width="3"/></pattern>
        <pattern id="coarse${u}" width="336" height="336" patternUnits="userSpaceOnUse"><path d="M336 0H0V336" fill="none" stroke="#fff" stroke-opacity=".34" stroke-width="7"/></pattern>
      </defs>
      <rect width="4032" height="3024" fill="url(#sky${u})"/>
      <circle cx="2900" cy="1500" r="760" fill="url(#sun${u})"/>
      <circle cx="2900" cy="1500" r="250" fill="#fff1c4"/>
      <path d="M0 1980 C 600 1560 1100 1760 1700 1500 S 2900 1760 3400 1450 S 3900 1650 4032 1560 V3024 H0Z" fill="#3a6f78"/>
      <path d="M0 2200 C 700 1900 1300 2080 1900 1860 S 3000 2060 3600 1820 S 3950 1960 4032 1900 V3024 H0Z" fill="#23525b"/>
      <path d="M0 2420 C 800 2200 1500 2330 2200 2200 S 3300 2330 4032 2230 V3024 H0Z" fill="url(#sea${u})"/>
      ${[2520, 2640, 2760, 2880].map((y, i) => `<rect x="${300 + i * 380}" y="${y}" width="${1500 - i * 120}" height="14" rx="7" fill="#fff" fill-opacity=".22"/>`).join('')}
      ${bars}
      <rect width="4032" height="3024" fill="url(#fine${u})"/>
      <rect width="4032" height="3024" fill="url(#coarse${u})"/>
      <circle cx="2016" cy="1512" r="620" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="12"/>
      <path d="M2016 892V2132M1396 1512H2636" stroke="#fff" stroke-opacity=".7" stroke-width="12"/>
      <circle cx="2016" cy="1512" r="90" fill="#fff" fill-opacity=".85"/>
    </svg>`;
  }
  /** A small picture (480 × 320) that must not be enlarged in the 창에 맞춤 mode. */
  function smallSvg({ width, height }) {
    const u = ++svgUid;
    return `<svg width="${width}" height="${height}" viewBox="0 0 480 320" role="img" aria-label="시험 무늬">
      <defs><linearGradient id="sm${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6b5ca5"/><stop offset="1" stop-color="#2a9d8f"/></linearGradient>
      <pattern id="sg${u}" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="#fff" stroke-opacity=".2"/></pattern></defs>
      <rect width="480" height="320" fill="url(#sm${u})"/><rect width="480" height="320" fill="url(#sg${u})"/>
      <circle cx="150" cy="160" r="84" fill="#f6c667"/><rect x="250" y="76" width="150" height="168" rx="14" fill="#fff" fill-opacity=".85"/>
      <path d="M268 220L316 150L350 196L372 168L388 220Z" fill="#2f7fb6"/>
    </svg>`;
  }
  /** A transparent PNG (640 × 640): a mark with holes, so the background shows through. */
  function transparentSvg({ width, height }) {
    return `<svg width="${width}" height="${height}" viewBox="0 0 640 640" role="img" aria-label="투명한 시험 무늬">
      <circle cx="320" cy="320" r="270" fill="none" stroke="#6b5ca5" stroke-width="64"/>
      <circle cx="320" cy="320" r="150" fill="#2a9d8f" fill-opacity=".85"/>
      <path d="M320 70L372 262L570 262L410 380L470 570L320 452L170 570L230 380L70 262L268 262Z" fill="#f6c667" fill-opacity=".92" stroke="#fff" stroke-width="10" transform="translate(0 0) scale(.62) translate(196 196)"/>
      <circle cx="320" cy="320" r="40" fill="none" stroke="#fff" stroke-width="12"/>
    </svg>`;
  }
  /** A diagram on a white ground (1920 × 1080): what most study images look like. */
  function diagramSvg({ width, height }) {
    return `<svg width="${width}" height="${height}" viewBox="0 0 1920 1080" role="img" aria-label="시험 무늬">
      <rect width="1920" height="1080" fill="#fff"/>
      <rect x="0" y="470" width="1920" height="140" fill="#e7edf3"/>
      ${Array.from({ length: 14 }, (_, i) => `<circle cx="${110 + i * 130}" cy="540" r="46" fill="#cbd7e3" stroke="#6b7c93" stroke-width="6"/>`).join('')}
      <rect x="840" y="250" width="240" height="460" rx="60" fill="#6b5ca5" fill-opacity=".85"/>
      <circle cx="960" cy="180" r="70" fill="#f6c667" stroke="#8a6a1f" stroke-width="6"/>
      <path d="M960 250V330M900 150L960 210L1020 150" fill="none" stroke="#3b3b3b" stroke-width="10"/>
      <path d="M1080 420H1400M1330 380L1400 420L1330 460" fill="none" stroke="#2a9d8f" stroke-width="12"/>
      <rect x="1400" y="360" width="300" height="120" rx="16" fill="#fff" stroke="#2a9d8f" stroke-width="8"/>
      <path d="M840 900H1080" stroke="#3b3b3b" stroke-width="8"/>
    </svg>`;
  }
  const IMAGES = {
    photo: { w: 4032, h: 3024, title: '수용체 분포 형광 현미경 사진', draw: photoSvg },
    small: { w: 480, h: 320, title: '실험 장비 아이콘', draw: smallSvg },
    transparent: { w: 640, h: 640, title: '연구실 로고', draw: transparentSvg },
    diagram: { w: 1920, h: 1080, title: '세포막 수용체 모식도', draw: diagramSvg },
  };

  // ── M7c: the library ───────────────────────────────────────────────────────────────────────────────────────────────
  const NBSP_SLASH = ' / ';
  const SEARCHED = '제목⁠·저자⁠·태그⁠·출판사⁠·원래 이름⁠·초록⁠·메모';

  /** A two-line row of the search scope menu: the name and what it searches. */
  const miTwo = (label, desc, check, active = false) =>
    `<div class="mi two ${active ? 'is-active' : ''}"><span class="check">${check ? icon('check', 'sm') : ''}</span><span class="mi-text"><span>${label}</span><span class="mi-desc">${desc}</span></span></div>`;

  function scopeMenu({ full, indexing }) {
    return `<div class="menu" data-anchor="scope-btn" style="width:320px" role="menu" aria-label="검색 범위" ${ms('M7c', '검색 범위 메뉴(정보 · 정보와 본문 · 본문 색인 진행)')}>
      ${miTwo('정보', SEARCHED, !full)}${miTwo('정보와 본문', params.get('m') === '9a' ? 'PDF 본문·자막·필기 포함' : params.get('m') === '8a' ? 'PDF 본문·자막 포함' : 'PDF 본문 포함', full, !full && !indexing)}
      ${indexing ? `<div class="msep"></div><div class="mi info"><span class="check"></span><span>본문 색인 37${NBSP_SLASH}120</span></div>` : ''}
    </div>`;
  }

  /** The four states of the scope button in one picture (spec 12 ④). */
  function scopeStates() {
    const rows = [['기본', 'default'], ['호버', 'hover'], ['눌림', 'pressed'], ['포커스', 'focus']];
    return `<div class="scope-states" aria-label="검색 범위 단추의 상태">${rows
      .map(([label, btn]) => `<span class="lbl">${label}</span>${scopeField({ btn, id: null })}`)
      .join('')}</div>`;
  }

  /** The item panel's 본문 일치 section (spec 5.8). `kind`: 3 | many | loading | indexing | empty | locked. */
  const TEXT_STATUS = {
    indexing: '본문을 색인하는 중입니다.',
    empty: '글자를 찾지 못했습니다. 스캔한 PDF일 수 있습니다.',
    failed: '본문을 색인하지 못했습니다. 파일이 복잡하거나 손상되었을 수 있습니다.',
    locked: '암호로 보호된 PDF라 본문을 색인하지 않았습니다.',
    truncated: '앞 5,000쪽까지 색인했습니다.',
  };
  function matchSection(kind) {
    const rows = (pages, states = []) =>
      pages
        .map((pg, i) => {
          const snip = D.snippets[i % D.snippets.length];
          const st = states[i] ?? '';
          return `<div class="match-row ${st}" role="option" aria-label="${pg}쪽, ${esc(snip.replace(/<[^>]+>/g, ''))}"><span class="pg num">${pg}쪽</span><span class="snip">${snip}</span></div>`;
        })
        .join('');
    const count = (n) => `<span class="c-tertiary t-footnote num">${n}</span>`;
    let head = sectionHead('본문 일치');
    let body;
    if (kind === '3') {
      head = sectionHead('본문 일치', count('쪽\u00a03개'));
      body = `<div class="match-list" role="listbox" aria-label="본문 일치">${rows([12, 31, 44], params.get('matches') === '3' ? ['', 'is-hover', 'is-cursor'] : [])}</div>`;
    } else if (kind === 'many') {
      head = sectionHead('본문 일치', count('쪽\u00a034개'));
      body = `<div class="match-list" role="listbox" aria-label="본문 일치">${rows(D.matchPages)}</div><div class="match-more" id="match-more">외 14쪽</div>`;
    } else if (kind === 'truncated') {
      // R68: a done index cut at a limit says so under its rows (the more line's 4 above it).
      head = sectionHead('본문 일치', count('쪽\u00a03개'));
      body = `<div class="match-list" role="listbox" aria-label="본문 일치">${rows([12, 31, 44])}</div><div class="match-status" role="status">${TEXT_STATUS.truncated}</div>`;
    } else if (kind === 'truncated-none') {
      // R68: no page matched in the pages read, so the cut is said alone — no match must not read as none in the whole file.
      body = `<div class="match-status" role="status">${TEXT_STATUS.truncated}</div>`;
    } else if (kind === 'loading') {
      body = `<div class="loading"><span class="spinner"></span>찾는 중…</div>`;
    } else {
      body = `<div class="match-status" role="status">${TEXT_STATUS[kind]}</div>`;
    }
    return `<section class="section" ${ms('M7c', '본문 일치 절(쪽 + 조각, 최대 20쪽 · 외 N쪽 · 찾는 중 · 색인 중 · 글자 없음 · 암호 · 잘린 색인)')}>${head}${body}</section>`;
  }
  const textRow = (kind) => `<dt>본문 검색</dt><dd class="status">${TEXT_STATUS[kind]}</dd>`;

  const IMG_ROWS = D.imageRows;
  /** The library's rows with the image rows in (they were added a little after the lecture). */
  const withImages = () => {
    const items = [...D.items];
    items.splice(items.findIndex((x) => x.id === 3), 0, ...IMG_ROWS);
    return items;
  };
  /** 형광: an info match is marked in the title; a body-only match is not (spec 5.8, to confirm with the owner). */
  const fulltextRows = () => {
    const by = (id) => D.items.find((x) => x.id === id);
    return [
      by(1),
      { ...IMG_ROWS[0], mark: '형광' },
      { id: 501, kind: 'pdf', title: '형광 단백질 표지 실험 노트', authors: '연구실 공용', year: 2026, progress: 45, added: '2026. 10. 11.', tags: [], mark: '형광' },
      by(11),
      by(12),
      by(15),
      { id: 502, kind: 'pdf', title: 'GFP 형광 이미징 입문', authors: 'Varga', year: 2022, progress: null, added: '2026. 9. 30.', tags: [], mark: '형광' },
    ];
  };

  /** R68: a PDF past the 5,000-page limit, matched by its title (형광), so it is listed even when no page read matched. */
  const BIG_BOOK = {
    ...D.selectedItem,
    title: '형광 현미경 기법 대사전 · 합본',
    authors: '현미경 기법 편찬회',
    year: 2021,
    kindText: 'PDF 문서 · 6,240쪽',
    info: [
      ['저자', '현미경 기법 편찬회'],
      ['연도', '2021'],
      ['쪽수', '6,240쪽'],
      ['언어', '한국어'],
      ['추가일', '2026. 10. 2. 오후 3:12'],
      ['수정일', '2026. 10. 2. 오후 3:12'],
    ],
    reading: { page: 412, pages: 6240, percent: 7, opened: '어제 오후 10:05' },
    file: [
      ['보관', '복사본 · 라이브러리 안'],
      ['크기', '486.3 MB'],
      ['원래 이름', 'fluorescence_microscopy_handbook.pdf'],
    ],
    sha: 'c58e01f7…',
    shaFull: 'c58e01f7a3d92b6e04f1c87d5b2a9e3f6c0d4b18e7a5f2c93d6b0e8a17f4c25d',
    tags: [],
    plainTags: [],
    collections: [['분자생물학']],
  };
  const BIG_BOOK_ROW = { id: 503, kind: 'pdf', title: BIG_BOOK.title, authors: BIG_BOOK.authors, year: 2021, progress: 7, added: '2026. 10. 2.', tags: [], mark: '형광' };

  /** The video's item panel with the 자막 line (M8a, spec 6.8): after 원래 이름, the tracks in their order. */
  const video8aItem = (tracks) => ({ ...VIDEO_ITEM, file: [...VIDEO_ITEM.file, ['자막', tracks]] });
  /** The audio item's panel (M8b, spec 3.5): the kind line "오디오 · 52:10", the 길이 in 정보, and the 자막 line in 파일 (MP3 · M4A · …; this one is an M4A). */
  const audio8bItem = (tracks) => ({
    ...VIDEO_ITEM,
    video: false,
    kindIcon: 'audio-lines',
    kindText: `오디오\u00a0· ${D.audio8b.length}`,
    title: D.audio8b.title,
    info: [['강의자', '윤재하'], ['연도', '2025'], ['길이', D.audio8b.length], ['언어', '한국어'], ['추가일', '어제 오후 8:36']],
    file: [['보관', '복사본 · 라이브러리 안'], ['크기', '48.6 MB'], ['원래 이름', 'membrane_lecture.m4a'], ['자막', tracks]],
    sha: '9a61d4e0…',
    shaFull: '9a61d4e07c35b2f18d90e6a4c7135bf02e8d41a6c93f5b07d2e8a14c60f93b75',
  });

  /**
   * The 본문 일치 section for a video (M8a, spec 8.2): rows are subtitle sentences — "18:20" and a two-line snippet; with two
   * tracks "18:20 · 영어"; the head counts 문장 (a sentence is one match). `kind`: time | time2 | time-many.
   */
  function matchSectionTime(kind, audio = false) {
    const count = (n) => `<span class="c-tertiary t-footnote num">${n}</span>`;
    const row = (t, snip, track = '', cls = '') =>
      `<div class="match-row ${cls}" role="option" aria-label="${t}${track ? `, ${track}` : ''}, ${esc(snip.replace(/<[^>]+>/g, ''))}"><span class="pg num">${t}${track ? ` · ${track}` : ''}</span><span class="snip">${snip}</span></div>`;
    let head;
    let body;
    if (kind === 'time2') {
      head = sectionHead('본문 일치', count('문장\u00a04개'));
      body = `<div class="match-list tracks" role="listbox" aria-label="본문 일치">${D.timeTwoTracks.map(([t, sn, tr], i) => row(t, sn, tr, i === 2 ? 'is-hover' : '')).join('')}</div>`;
    } else if (kind === 'time-many') {
      head = sectionHead('본문 일치', count('문장\u00a034개'));
      body = `<div class="match-list" role="listbox" aria-label="본문 일치">${D.timeMany.map(([t, sn]) => row(t, sn)).join('')}</div><div class="match-more" id="match-more">외 14문장</div>`;
    } else {
      head = sectionHead('본문 일치', count('문장\u00a03개'));
      const three = D.timeMany.filter(([t]) => ['18:20', '18:41', '27:35'].includes(t));
      body = `<div class="match-list" role="listbox" aria-label="본문 일치">${three.map(([t, sn], i) => row(t, sn, '', i === 1 ? 'is-hover' : i === 2 ? 'is-cursor' : '')).join('')}</div>`;
    }
    return `<section class="section" ${audio ? ms('M8b', '본문 일치 절(오디오: 동영상과 같은 시간 행 — 누르면 그 시각에서 열림)') : ms('M8a', '본문 일치 절(동영상: 시작 시각 + 조각, 최대 20행 · 외 N문장)')}>${head}${body}</section>`;
  }

  function libraryWindow7c() {
    const q = (k) => params.get(k);
    const search = q('search');
    const matches = q('matches');
    const panel = q('panel');
    const indexing = q('indexing') === '1';
    const is8b = params.get('m') === '8b';
    const isT1b = params.get('m') === 't1b';
    const is8a = params.get('m') === '8a' || is8b; // M8b builds on M8a's library (the video panel, the scope copy, the drop overlay)
    const timeKind = is8a && ['time', 'time2', 'time-many', 'time-audio'].includes(matches);
    const full = q('scope') === 'fulltext' || !!matches || (search === 'scope-menu' && indexing);
    const scope = full ? 'full' : 'meta';
    let header;
    let table;
    let insp;
    let overlays = '';

    if (timeKind) {
      // M8a: the video's 본문 일치 rows are subtitle sentences — the start time (and the track when there are two) and a snippet.
      const by = (id) => D.items.find((x) => x.id === id);
      const two = matches === 'time2';
      const many = matches === 'time-many';
      const audioMatch = matches === 'time-audio';
      const query = two ? 'cAMP' : '증폭';
      const rowsShown = audioMatch
        ? [by(1), D.audio8b, { ...by(4), mark: query }]
        : many ? [by(1), by(2), { ...by(4), mark: query }, by(5)] : two ? [by(2), by(3), by(6)] : [by(1), by(2), { ...by(4), mark: query }];
      header = libraryHeader({ count: `${rowsShown.length}개 / 48개`, scope7c: { scope: 'full', value: query, focus: false } });
      table = libraryTable({ items: rowsShown, selectedIds: [audioMatch ? D.audio8b.id : 2], focused: false, cols: COLS_KIND, kindCol: true });
      insp = inspectorItem({ ...(audioMatch ? audio8bItem('한국어') : video8aItem(two ? '한국어\u00a0· 영어' : '한국어')), matches: matchSectionTime(audioMatch ? 'time' : matches, audioMatch), scrollTo: q('scroll') === 'end' ? '#match-more' : '' });
    } else if (matches || (q('scope') === 'fulltext' && q('q') && state !== 'noresults')) {
      const kind = matches || '3';
      const cut = kind === 'truncated' || kind === 'truncated-none';
      header = libraryHeader({ count: cut ? '8개 / 48개' : '7개 / 48개', scope7c: { scope: 'full', value: q('q') || '형광', focus: false } });
      // matches=3: the keyboard is in the match list, so the table's selection is the neutral (unfocused) one.
      const rowsShown = cut ? [...fulltextRows().slice(0, 3), BIG_BOOK_ROW, ...fulltextRows().slice(3)] : fulltextRows();
      table = libraryTable({ items: rowsShown, selectedIds: [cut ? 503 : 1], focused: matches !== '3', cols: COLS_KIND, kindCol: true });
      const withStatus = ['indexing', 'empty', 'locked', 'truncated', 'truncated-none'].includes(kind);
      insp = inspectorItem({
        ...(cut ? BIG_BOOK : D.selectedItem),
        matches: matchSection(kind),
        fileExtra: withStatus ? textRow(cut ? 'truncated' : kind) : '',
        scrollTo: q('scroll') === 'end' ? '#match-more' : '',
      });
    } else if (state === 'noresults') {
      // The app's searchEmptyBody (the fields, "‘view’의" first) with "·PDF 본문" only when the body was searched: two letters or more.
      const one = q('onechar') === '1';
      const query = one ? '효' : '효소 억제제';
      header = libraryHeader({ count: '0개 / 48개', scope7c: { scope, value: query } });
      const searched = full && !one;
      const where = `‘분자생물학’\u2060의 ${SEARCHED}${searched ? (is8a ? '\u2060·PDF\u00a0본문·자막' : '\u2060·PDF\u00a0본문') : ''}에서 찾았습니다.`;
      const extra = !full ? '' : one ? '본문은 두\u00a0글자 이상인 낱말로 찾습니다.' : indexing ? `본문 색인이 끝나면 더 찾을 수 있습니다(37${NBSP_SLASH}120).` : '';
      table = libraryTable({
        cols: COLS_KIND,
        kindCol: true,
        body: `<div class="pane-empty top" ${ms('M4', '검색 결과 없음')}>
          ${icon('search-x')}
          <div class="pe-title">‘${query}’\u2060와 일치하는 자료가 없습니다</div>
          <div class="pe-text">${where}${extra ? `<br>${extra}` : ''}</div>
          <div class="row gap-8"><div class="btn">검색어 지우기</div><div class="btn">내 라이브러리 전체에서 찾기</div></div>
        </div>`,
      });
      insp = inspectorNone();
    } else {
      const open = search === 'scope-menu';
      header = libraryHeader({ scope7c: { scope, btn: open ? 'pressed' : 'default' } });
      let selected = [1];
      let items = withImages();
      insp = inspectorItem();
      if (is8b) {
        // M8b: the audio row in the table (between the two lectures it belongs with) and its item panel. `row=audio`: the row selected
        // with the keyboard in the table; `panel=audio`: the panel read to its end (the 파일 절 with the 자막 line), the table unfocused.
        items = [...items];
        items.splice(items.findIndex((x) => x.id === 3), 0, D.audio8b);
        selected = [D.audio8b.id];
        insp = inspectorItem({ ...audio8bItem('한국어'), scrollTo: panel === 'audio' ? '.section:last-of-type' : '' });
      } else if (is8a) {
        // M8a: the video's item panel — the 자막 line of the 파일 section (a lecture with 한국어 · 영어; 외 2개 past three tracks).
        selected = [2];
        insp = inspectorItem(video8aItem(panel === 'video-subs-many' ? '한국어\u00a0· 영어\u00a0외\u00a02개' : '한국어\u00a0· 영어'));
      } else if (panel === 'image') {
        selected = [401];
        const small = photoSvg({ width: 213, height: 160 });
        insp = inspectorItem({ ...D.imageItem, kindIcon: 'image', preview: `<div class="item-preview" ${ms('M7c', '이미지 미리보기(높이 ≤ 160, 바탕 --bg-sunken)')}>${small}</div>` });
      } else if (panel === 'image-large') {
        const big = { id: 404, kind: 'image', title: '조직 단면 전체 스캔', authors: '연구실 공용', year: 2026, progress: null, added: '어제 오후 8:30', tags: [], w: 9000, h: 6000 };
        items = [...items];
        items.splice(items.findIndex((x) => x.id === 3), 0, big);
        selected = [404];
        insp = inspectorItem({
          ...D.imageItem,
          title: big.title,
          kindText: '이미지 · 9000 × 6000',
          reading: null,
          sha: 'b41f09d2…',
          shaFull: 'b41f09d2c7a35e8f1d06b94a72e3c5f80d1b6a4e9c27f35d8a01e6b4c9d2f7a3',
          info: [['저자', '연구실 공용'], ['연도', '2026'], ['추가일', '어제 오후 8:30']],
          file: [['보관', '복사본 · 라이브러리 안'], ['크기', '48.2 MB'], ['원래 이름', 'tissue_section_full.png']],
          preview: `<div class="item-preview icon-only" ${ms('M7c', '이미지 미리보기 자리(5,000만 화소를 넘는 이미지는 아이콘 칸)')}>${icon('image', 'xl')}</div>`,
        });
      } else if (panel === 'pdf-indexing' || panel === 'pdf-failed') {
        insp = inspectorItem({ ...D.selectedItem, fileExtra: textRow(panel === 'pdf-failed' ? 'failed' : 'indexing') });
      }
      table = libraryTable({ items, selectedIds: selected, focused: !open && !(is8b && panel === 'audio'), cols: COLS_KIND, kindCol: true });
      if (open) overlays = scopeMenu({ full, indexing });
      else if (search === 'scope-states') overlays = scopeStates();
    }
    if (is8a && state === 'drop') overlays = dropOverlay();
    else if (is8b && q('toast') === 'unpaired') {
      // M8b (spec 14): the row and the common line name audio too.
      overlays = `<div class="toasts" role="status" ${ms('M8b', '짝 없는 자막의 가져오기 실패 토스트(동영상이나 오디오)')}>${resultToast({
        ic: 'circle-alert',
        tone: 'c-danger',
        title: '파일 1개를 가져오지 못했습니다',
        body: `${failRow('week05.srt', '자막\u00a0파일은 동영상이나\u00a0오디오에 붙입니다', true)}<span class="t-next">동영상이나\u00a0오디오 탭에 끌어\u00a0놓거나 자막 메뉴의 ‘자막\u00a0파일\u00a0추가…’\u2060로 붙이세요.</span>`,
        action: closeBtn,
      })}</div>`;
    } else if (is8b && q('toast') === 'unsupported') {
      overlays = `<div class="toasts" role="status" ${ms('M8b', '지원하지 않는 형식의 가져오기 실패 토스트')}>${resultToast({
        ic: 'circle-alert',
        tone: 'c-danger',
        title: '파일 1개를 가져오지 못했습니다',
        body: `${failRow('interview.wma', '지원하지 않는 형식입니다', true)}<span class="t-next">지금은 PDF, 동영상\u2060(MP4\u00a0·\u00a0MOV\u00a0·\u00a0WebM), 오디오\u2060(MP3\u00a0·\u00a0M4A\u00a0·\u00a0AAC\u00a0·\u00a0WAV\u00a0·\u00a0OGG\u00a0·\u00a0FLAC), 이미지\u2060(PNG\u00a0·\u00a0JPEG\u00a0·\u00a0WebP\u00a0·\u00a0GIF\u00a0·\u00a0AVIF)를 가져올 수 있습니다.</span>`,
        action: closeBtn,
      })}</div>`;
    } else if (is8a && q('toast') === 'unpaired') {
      overlays = `<div class="toasts" role="status" ${ms('M8a', '짝 없는 자막의 가져오기 실패 토스트')}>${resultToast({
        ic: 'circle-alert',
        tone: 'c-danger',
        title: '파일 1개를 가져오지 못했습니다',
        body: `${failRow('week05.srt', '자막\u00a0파일은 동영상에 붙입니다')}<span class="t-next">동영상 탭에 끌어\u00a0놓거나 자막 메뉴의 ‘자막\u00a0파일\u00a0추가…’\u2060로 붙이세요.</span>`,
        action: closeBtn,
      })}</div>`;
    }
    // The approved M7b tab strip: the library tab (active) with an image tab and a PDF tab open.
    const tabs = [
      { id: 'library', title: '라이브러리', icon: 'library-big', home: true, active: true },
      is8b ? { id: 'r-aud', title: D.audio8b.title, icon: 'audio-lines' } : is8a || isT1b ? { id: 'r-vid', title: '강의 04 · 세포 신호', icon: 'clapperboard' } : { id: 'r-img', title: '수용체 분포 형광 현미경 사진', icon: 'image' },
      { id: 'r-pdf', title: '분자생물학 6장 · 신호 전달', icon: 'file-text' },
    ];
    const sessionsAudio = is8b && q('sidebar') === 'sessions-audio';
    const sessionsMulti = isT1b && q('sidebar') === 'sessions-multi';
    return M.windowShell({ tabs, tabsCls: 'm7b', sidebar: sessionsAudio ? librarySidebar({ extra: librarySessions8b(), collapsed: true }) : sessionsMulti ? librarySidebar({ extra: librarySessionsMulti(), collapsed: true }).replace('<div class="sidebar-scroll" role="tree">', '<div class="sidebar-scroll" role="tree" data-scroll-to=".tu-lib-sessions > :last-child">') : librarySidebar(), main: header + table, inspector: insp, overlays });
  }

  function libraryWindow(opts = {}) {
    if (['7c', '8a', '8b'].includes(params.get('m')) || (params.get('m') === 't1b' && params.get('sidebar'))) return libraryWindow7c();
    const st = opts.state ?? state;
    let header = libraryHeader(opts.header);
    let table;
    let insp;
    let sidebar = librarySidebar(opts.sidebar);
    if (st === 'none') {
      table = libraryTable({ selectedIds: [], focused: true });
      insp = inspectorNone();
    } else if (st === 'multi') {
      table = libraryTable({ selectedIds: [1, 3, 6], focused: true, cursorId: 6 });
      insp = inspectorMulti([1, 3, 6]);
    } else if (st === 'noresults') {
      header = libraryHeader({ count: '0개 / 48개', search: '효소 억제제' });
      table = libraryTable({
        body: `<div class="pane-empty top" ${ms('M4', '검색 결과 없음')}>
          ${icon('search-x')}
          <div class="pe-title">‘효소 억제제’와 일치하는 자료가 없습니다</div>
          <div class="pe-text">이&nbsp;컬렉션의 제목·저자·태그에서 찾았습니다.</div>
          <div class="row gap-8"><div class="btn">검색어 지우기</div><div class="btn">내 라이브러리 전체에서 찾기</div></div>
        </div>`,
      });
      insp = inspectorNone();
    } else if (st === 'loading') {
      header = libraryHeader({ count: '' });
      table = libraryTable({
        body: `<div class="pane-empty top" ${ms('M4', '불러오는 중')}><div class="loading"><span class="spinner"></span>불러오는 중…</div></div>`,
      });
      insp = inspectorNone({ stats: false });
    } else if (st === 'empty-collection') {
      header = libraryHeader({ title: '학회 준비', count: '0개' });
      sidebar = librarySidebar({ selected: 'conf', focused: true });
      table = libraryTable({
        body: `<div class="pane-empty top" ${ms('M5', '빈 컬렉션')}>
          ${icon('folder-open')}
          <div class="pe-title">이&nbsp;컬렉션은 비어 있습니다</div>
          <div class="pe-text">다른&nbsp;컬렉션의 자료를 사이드바의 ‘학회 준비’로 끌어&nbsp;놓거나, 파일을 바로 이&nbsp;컬렉션으로 가져오세요.</div>
          <div class="btn" style="margin-top:8px">이&nbsp;컬렉션으로 가져오기…</div>
        </div>`,
      });
      insp = `<div class="pane-empty" ${ms('M5', '빈 컬렉션 항목 패널')}>${icon('folder')}<div class="pe-title">학회 준비</div><div class="pe-text">자료 0개 · 2026. 10. 21. 만듦</div></div>`;
    } else if (st === 'trash') {
      // M6 휴지통 (spec 4.3): collection rows on top, then the items; 삭제한 날짜 last, newest first. `opts.selection`:
      // the ids chosen (the purge sheet's three, unfocused under the sheet).
      const ids = opts.selection ?? [101];
      header = libraryHeader({
        title: '휴지통',
        count: '9개',
        action: `<div class="btn" title="휴지통 비우기… ⇧⌘⌫" ${ms('M6', '휴지통 비우기…')}>휴지통 비우기…</div>`,
        noImport: true,
      });
      sidebar = librarySidebar({ selected: 'trash', focused: false });
      table = libraryTable({
        items: D.trash.items,
        cols: TRASH_COLS,
        head: { sorted: '삭제한 날짜', extra: ['삭제한 날짜'] },
        top: D.trash.collections.map((c, i) => trashCollectionRow(c, i === 0)).join(''),
        selectedIds: ids,
        focused: opts.table?.focused ?? true,
      });
      insp = ids.length > 1 ? inspectorTrashMulti(ids) : inspectorItem(D.trash.selected, { trashed: true });
    } else if (st === 'duplicates') {
      // M5 중복 항목 with M6's view action (spec 5): a group's rows stay together whatever the sort (critique 1-6).
      header = libraryHeader({
        title: '중복 항목',
        count: '5개',
        action: `<div class="btn" title="묶음마다 가장 먼저 가져온 자료를 남기고 나머지를 휴지통으로 옮깁니다" ${ms('M6', '중복 N묶음 모두 정리')}>중복 2묶음 모두 정리</div>`,
      });
      sidebar = librarySidebar({ selected: 'dupes', focused: false });
      table = libraryTable({ items: D.duplicates, selectedIds: [1] });
      insp = inspectorItem();
    } else if (st === 'edited') {
      // M6 외부 수정본 (spec 6): the selected item has one copy another app changed (the 파일 section's last line).
      const items = [...D.items];
      items.splice(items.findIndex((x) => x.id === 9), 0, D.edited.row);
      table = libraryTable({ items, selectedIds: [D.edited.row.id] });
      insp = inspectorItem(D.edited.selected);
    } else if (params.get('columns') === 'progress' && !opts.items) {
      // M7a 진행 열 (spec 5): sorted by it (most read first, unread last); percent right-aligned, unread cells blank.
      const byProgress = [...D.items].sort((a, b) => (b.progress ?? -1) - (a.progress ?? -1));
      table = libraryTable({ ...opts.table, items: byProgress, head: { sorted: '진행', dir: 'desc' }, progressEnd: true });
      insp = inspectorItem();
    } else if (['pdf', 'video', 'legacy'].includes(params.get('reading')) && !opts.items) {
      // M7b 읽기 section (spec 7): a PDF with its page count, a video with the time, a PDF whose old value has no page count.
      const rd = params.get('reading');
      if (rd === 'video') {
        table = libraryTable({ ...opts.table, selectedIds: [2], focused: true });
        insp = inspectorItem(VIDEO_ITEM);
      } else {
        table = libraryTable({ ...opts.table, selectedIds: [1], focused: true });
        insp = inspectorItem(rd === 'legacy' ? { ...D.selectedItem, pages: 68, reading: { page: 42, percent: 62, opened: '오늘 오전 9:24' } } : D.selectedItem);
      }
    } else {
      // `opts.items`: the rows a scene needs under its sheet (the library check's missing files, critique 1-21).
      table = libraryTable({ ...opts.table, ...(opts.items ? { items: opts.items } : {}) });
      insp = inspectorItem();
    }
    const strip7b = params.get('m') === '7b';
    return M.windowShell({
      tabs: strip7b ? tabs7b('G Protein–Coupled Receptor Dynamics in Live Cells', { libraryActive: true }) : M.standardTabs('library'),
      tabsCls: strip7b ? 'm7b' : '',
      sidebar,
      main: header + table,
      inspector: opts.noInspector ? null : insp,
      overlays: opts.overlays || '',
      above: opts.above || '',
      inactive: !!opts.inactive,
    });
  }

  // ── Library: empty + drop overlay ──────────────────────────────────────────
  function emptyLibrary(drop) {
    const m8b = params.get('m') === '8b';
    const m7c = params.get('m') === '7c' || m8b;
    const w = Number(params.get('w')) || 1440;
    const main = `<div class="empty-state" ${ms('M3', '빈 라이브러리 안내')}>
        <div class="glyph">${icon('library-big', 'xl')}</div>
        <h1>아직 자료가 없습니다</h1>
        <p>${m8b ? 'PDF&#8288;·동영상&#8288;·오디오&#8288;·이미지를 이&nbsp;창에 끌어다 놓거나 가져올 파일을 선택하세요.' : m7c ? 'PDF&#8288;·동영상&#8288;·이미지를 이&nbsp;창에 끌어다 놓거나 가져올 파일을 선택하세요.' : 'PDF나 동영상을 이&nbsp;창에 끌어다 놓거나 가져올 파일을 선택하세요.'}<br>원본은 그대로 두고 라이브러리에 사본을 만듭니다.</p>
        <div class="actions">
          <div class="btn primary large" title="⌘O">파일 가져오기…</div>
          <div class="btn large" title="⌥⌘O">외부 파일 연결…</div>
        </div>
        <div class="hints">
          <div class="row"><span>파일 가져오기</span>${kbd('⌘', 'O')}<span style="width:12px"></span><span>명령 팔레트</span>${kbd('⌘', 'K')}</div>
          ${m8b ? `<div class="row formats" ${ms('M8b', '지원 형식 줄(PDF · 동영상 · 오디오 · 이미지)')}>PDF, MP4&nbsp;·&nbsp;MOV&nbsp;·&nbsp;WebM&nbsp;동영상, MP3&nbsp;·&nbsp;M4A&nbsp;·&nbsp;AAC&nbsp;·&nbsp;WAV&nbsp;·&nbsp;OGG&nbsp;·&nbsp;FLAC&nbsp;오디오, PNG&nbsp;·&nbsp;JPEG&nbsp;·&nbsp;WebP&nbsp;·&nbsp;GIF&nbsp;·&nbsp;AVIF&nbsp;이미지를 지원합니다.</div>` : m7c ? `<div class="row formats" ${ms('M7c', '지원 형식 줄(PDF · 동영상 · 이미지)')}>PDF, MP4&nbsp;·&nbsp;MOV&nbsp;·&nbsp;WebM 동영상, PNG&nbsp;·&nbsp;JPEG&nbsp;·&nbsp;WebP&nbsp;·&nbsp;GIF&nbsp;·&nbsp;AVIF 이미지를 지원합니다.</div>` : '<div class="row">PDF와 MP4 · MOV · WebM 동영상을 지원합니다.</div>'}
        </div>
      </div>`;
    const win = M.windowShell({
      tabs: [{ title: '라이브러리', icon: 'library-big', home: true, active: true }],
      unified: { title: '내 라이브러리', actions: importButton() },
      sidebar: `<div ${ms('M5', '컬렉션 없음 안내')}>${librarySidebar({ empty: true, selected: 'all', focused: false })}</div>`,
      main,
      overlays: drop ? dropOverlay() : '',
      style: w < 1440 ? `--win-w:${w}px;--win-h:768px` : '',
    });
    if (w >= 1440) return win;
    return `<div class="desktop">${win}<div class="sim-note">창 ${w} · 사이드바 240 + 안내 ${w - 240} — ${m8b ? `지원 형식 줄은 1024에서도 안내 폭(520) 안에서 줄을 나눕니다` : `지원 형식 줄은 1024에서도 한 줄입니다`}</div></div>`;
  }

  function dropOverlay() {
    const mm = params.get('m');
    return `<div class="drop-overlay ${mm === '8a' || mm === '8b' ? 'after-sidebar' : ''}" role="dialog" aria-label="파일 놓기" ${ms('M3', '드롭 오버레이')}>
      <div class="frame"></div>
      <div class="drop-panel">
        <div class="glyph">${icon('download', 'xl')}</div>
        <h1>놓으면 라이브러리로 가져옵니다</h1>
        <div class="files">${mm === '8b' ? '파일\u00a03개(오디오\u00a01\u00a0·\u00a0자막\u00a02)' : mm === '8a' ? '파일 3개(동영상 1 · 자막 2)' : params.get('m') === '7c' ? '파일 3개(PDF 1 · 이미지 2)' : '파일 3개(PDF 2 · 동영상 1)'}</div>
        <div class="drop-modes">
          <div class="drop-mode is-on">${icon('copy')}<span class="dm-title">사본으로 가져오기</span>
            <span class="dm-text">라이브러리 폴더에 복사합니다.<br>원본은 그대로 둡니다.</span></div>
          <div class="drop-mode is-off">${icon('link')}<span class="dm-title">외부 파일로 연결${kbd('⌥')}</span>
            <span class="dm-text">복사하지 않고 원래 위치의 파일을 그대로 씁니다.${mm === '8a' || mm === '8b' ? '<br>자막은 사본으로 둡니다.' : ''}</span></div>
        </div>
      </div>
    </div>`;
  }

  // ── PDF reader ─────────────────────────────────────────────────────────────
  // Page bodies are written once and reused: full size in the stage, scaled in thumbnails.
  const P = {
    a: '세포는 주변 환경의 변화를 감지하고 그에 맞게 반응해야 살아남을 수 있다. 호르몬, 성장 인자, 신경 전달 물질처럼 세포 밖에서 오는 신호는 대부분 세포막을 직접 통과하지 못하므로, 세포 표면의 수용체가 신호를 받아 세포 안으로 전달한다.',
    b: '수용체에 신호 분자가 결합하면 수용체의 입체 구조가 바뀌고, 이 변화가 세포질 쪽에 있는 단백질을 활성화한다. 활성화된 단백질은 다시 다른 단백질을 활성화하거나 작은 분자를 만들어 신호를 이어 간다.',
    c: '이처럼 신호가 여러 단계를 거쳐 전달되는 과정을 신호 전달 경로라고 한다. 경로의 각 단계는 신호를 키우거나, 다른 경로의 신호와 합치거나, 신호를 세포의 여러 부분으로 나누어 보내는 역할을 한다.',
    d: 'G 단백질 연결 수용체는 일곱 번 세포막을 통과하는 구조를 가진 수용체로, 사람 유전체에서 가장 큰 수용체 무리를 이룬다. 빛, 냄새, 맛을 감지하는 수용체도 대부분 이 무리에 속한다.',
    e: 'cAMP는 아데닐산 고리화효소가 ATP로부터 만드는 작은 분자로, 세포질 안에서 빠르게 퍼져 단백질 인산화효소 A를 활성화한다. 활성화된 인산화효소는 여러 표적 단백질에 인산기를 붙여 그 활성을 바꾼다.',
    f: '칼슘 이온 역시 중요한 2차 전령이다. 평소에는 세포질의 칼슘 농도가 매우 낮게 유지되지만, 신호가 오면 소포체에 저장된 칼슘이 방출되어 농도가 순간적으로 높아진다.',
  };
  const para = (k, cls = '') => `<p class="${cls}">${P[k]}</p>`;
  const running = `<div class="running"><span>6장 신호 전달</span><span>분자생물학 3판</span></div>`;
  const plainFigure = (h, label) =>
    `<figure class="fig"><svg width="520" height="${h}" viewBox="0 0 520 ${h}"><rect x="0" y="0" width="520" height="${h}" rx="8" fill="currentColor" fill-opacity="0.05"/><rect x="40" y="${h / 2 - 22}" width="120" height="44" rx="6" fill="#6b5ca5" fill-opacity="0.7"/><rect x="200" y="${h / 2 - 22}" width="120" height="44" rx="6" fill="#2f7fb6" fill-opacity="0.7"/><rect x="360" y="${h / 2 - 22}" width="120" height="44" rx="6" fill="#2a9d8f" fill-opacity="0.7"/></svg><figcaption><b>${label}</b> ${P.b.slice(0, 46)}</figcaption></figure>`;

  function pageBody(n, { find = true } = {}) {
    const fh = (cls = '', word = '증폭') => (find ? `<span class="find-hit ${cls}">${word}</span>` : word);
    switch (n) {
      case 40:
        return `${running}${para('a', 'no-indent')}${para('b')}${plainFigure(170, '그림 6-2')}${para('c')}${para('d')}${para('f')}<div class="folio">40</div>`;
      case 41:
        return `${running}${para('e', 'no-indent')}<h3>6.4 신호 ${fh()}</h3>${para('c')}${para('a')}${plainFigure(150, '그림 6-3')}${para('b')}<p>이 과정은 짧은 시간 안에 끝나며, 신호 분자가 사라지면 수용체도 원래 상태로 돌아간다.</p><div class="folio">41</div>`;
      case 42:
        return `${running}
        <h4>연쇄 반응과 ${fh('current')} 배율</h4>
        <p>세포 밖의 신호 분자 하나가 수용체에 결합하면 세포 안에서는 여러 단계의 효소 반응이 차례로 일어난다. 각 단계에서 활성화된 분자는 다음 단계의 분자를 여러 개 활성화하므로, 처음의 작은 신호는 단계를 거칠수록 커진다.</p>
        <p><span class="hl" ${find ? ms('M9', '하이라이트·여백 노트') : ''}>하나의 활성 수용체는 결합해 있는 동안 수백 개의 G 단백질을 활성화할 수 있고, 활성화된 아데닐산 고리화효소 하나는 1초에 수천 개의 cAMP를 만든다.</span> 단계마다 곱해지는 이 배율 덕분에 호르몬 분자 몇 개만으로도 세포 전체의 대사가 바뀐다.</p>
        <figure class="fig">${cascadeFigure()}
          <figcaption><b>그림 6-4</b> 신호 ${fh()} 단계. 원의 수는 각 단계에서 활성화되는 분자의 상대적인 양을, 화살표의 굵기는 신호의 세기를 나타낸다.</figcaption>
        </figure>
        <p>전체 ${fh()} 배율은 각 단계 배율의 곱으로 근사할 수 있다. 예를 들어 수용체 하나가 G 단백질 100개를 활성화하고, 고리화효소 하나가 cAMP 100개를 만든다면 이 두 단계만으로 신호는 만 배가 된다. 실제 세포에서는 신호를 끄는 반응이 동시에 일어나므로 배율은 이보다 작다.</p>
        <p>신호의 세기는 ${fh()}뿐 아니라 각 분자가 활성 상태로 머무는 시간에도 달려 있다. G 단백질의 GTP 가수분해 속도가 느릴수록 한 번의 자극이 더 오래 지속된다.</p>
        <div class="box"><b>핵심 정리</b><ul><li>연쇄 반응의 각 단계는 신호를 곱으로 키운다.</li><li>신호를 끄는 반응의 속도가 실제 배율을 결정한다.</li></ul></div>
        <div class="folio">42</div>`;
      case 43:
        return `${running}${para('f', 'no-indent')}${para('e')}${plainFigure(190, '그림 6-5')}${para('a')}${para('c')}${para('b')}<div class="folio">43</div>`;
      default:
        return `${running}<h4>2차 전령의 역할</h4>${para('e', 'no-indent')}${para('f')}${para('d')}${para('a')}${para('c')}${para('b')}<div class="folio">${n}</div>`;
    }
  }

  /** First page of the English paper (no outline in the PDF). Fictional authors and institute. */
  function paperPage() {
    const p = (t) => `<p>${t}</p>`;
    return `<div class="pdf-page paper" aria-label="1쪽">
      <div class="paper-head">
        <div class="paper-kicker">Research Article</div>
        <h3>G Protein–Coupled Receptor Dynamics in Live Cells</h3>
        <div class="paper-authors">Mara Okafor, Henrik Lindqvist</div>
        <div class="paper-aff">Department of Cell Biology, Northfield Institute (fictional)</div>
      </div>
      <div class="paper-abstract"><b>Abstract</b> Receptor activation is usually described as a switch, yet single-cell imaging shows a continuum of short-lived states. We tracked labelled receptors at the plasma membrane and measured how long each state lasts before G protein coupling. Brief activations were common and rarely produced downstream signals, while longer ones were amplified several hundred fold.</div>
      <div class="paper-cols">
        ${p('<b>Introduction.</b> Cells read their environment through receptors that span the plasma membrane. The largest family couples to heterotrimeric G proteins, which in turn regulate enzymes that produce second messengers.')}
        ${p('How a single binding event becomes a measurable response has been studied mostly in bulk. Bulk assays average away the timing of individual activations, which is where amplification begins.')}
        ${p('Here we follow individual receptors in living cells and relate the duration of each active state to the signal it produces. We find that duration, not the number of receptors bound, best predicts the response.')}
        ${p('<b>Results.</b> Labelled receptors were imaged at 20 frames per second. Active states shorter than 200 ms produced no detectable second messenger; states longer than one second produced a response that scaled with duration.')}
        ${p('The relationship held across ligand concentrations, suggesting that cells measure time rather than occupancy. A simple two-step model reproduces the data when G protein coupling is rate limiting.')}
      </div>
      <div class="folio">1</div>
    </div>`;
  }

  function thumbs(current = 42) {
    return `<div class="thumbs" ${ms('M7', '썸네일')}><div class="thumbs-inner" style="transform:translateY(-104px)">${[40, 41, 42, 43, 44]
      .map((n) => `<div class="thumb ${n === current ? 'is-current' : ''}"><div class="thumb-page"><div class="pdf-page">${pageBody(n, { find: false })}</div></div><span class="lbl">${n}</span></div>`)
      .join('')}</div></div>`;
  }

  function outline(list = D.outline, tag = ['M7', '목차']) {
    return `<div class="outline" role="tree" ${ms(tag[0], tag[1])}>${list
      .map((o) => {
        const cls = ['nav-row', o.current ? 'is-selected' : ''].join(' ');
        const disc = o.lvl === 0 && o.open ? `<span class="disclosure">${icon('chevron-down', 'xs')}</span>` : '';
        return `<div class="${cls}" style="--indent:${o.lvl}">${disc}<span class="label ellipsis">${esc(o.t)}</span><span class="page">${o.p}</span></div>`;
      })
      .join('')}</div>`;
  }

  function pdfSidebar(nav, { mode = 'normal', sessions = null, current = 42, notes = true } = {}) {
    const seg = (id, label, tag) => `<span class="seg ${nav === id ? 'is-on' : ''}" ${tag ? ms(tag[0], tag[1]) : ''}>${label}</span>`;
    // `sessions`: the tutor mockup's session segment (this item's sessions, T1a) and its list when nav === 'sessions'. `notes: false`: T1a has no 필기 segment (M9 brings it between 목차 and 세션).
    const head = `<div class="reader-nav-head">
        <div class="segmented fill ${mode === 'loading' ? 'is-disabled' : ''}" ${ms('M7', '썸네일·목차 전환')}>${seg('thumbs', '썸네일')}${seg('outline', '목차')}${notes ? seg('notes', '필기', ['M9', '필기 칸']) : ''}${sessions ? seg('sessions', '세션', ['T1a', '세션 칸(이 자료의 세션)']) : ''}</div>
      </div>`;
    if (nav === 'sessions' && sessions) return `${head}${sessions}`;
    if (mode === 'nooutline') {
      return `${head}<div class="pane-empty top" ${ms('M7', '목차 없음')}>${icon('list-tree')}<div class="pe-title">이&nbsp;PDF에는 목차가 없습니다</div><div class="pe-text">썸네일에서 쪽을 고르거나 ${kbd('⌥', '⌘', 'G')}로 쪽&nbsp;번호를 입력하세요.</div></div>`;
    }
    if (mode === 'loading') {
      // Reading position is being restored to p. 42: placeholders around it, current ring on 42.
      return `${head}<div class="thumbs" ${ms('M7', '썸네일 불러오는 중')}><div class="thumbs-inner" style="transform:translateY(-104px)">${[40, 41, 42, 43, 44]
        .map((n) => `<div class="thumb ${n === 42 ? 'is-current' : ''}"><div class="thumb-page placeholder"></div><span class="lbl">${n}</span></div>`)
        .join('')}</div></div>`;
    }
    const search =
      nav === 'outline'
        ? `<div class="nav-search" ${ms('M7', '목차 검색')}><div class="field small">${icon('search', 'sm')}<span class="placeholder">목차에서 찾기</span></div></div>`
        : '';
    return `${head}${search}${nav === 'outline' ? outline() : thumbs(current)}`;
  }

  function cascadeFigure() {
    const stages = [
      { label: '수용체', n: '1', dots: 1, r: 9 },
      { label: 'G 단백질', n: '~10²', dots: 6, r: 6 },
      { label: '고리화효소', n: '~10²', dots: 6, r: 6 },
      { label: 'cAMP', n: '~10⁴', dots: 15, r: 3.5 },
      { label: '인산화 표적', n: '~10⁶', dots: 28, r: 2.5 },
    ];
    const colW = 112;
    const fills = ['#6b5ca5', '#d9822b', '#2f7fb6', '#2a9d8f', '#58707d'];
    let svg = '';
    stages.forEach((s, i) => {
      const cx = 56 + i * colW;
      const cols = Math.ceil(Math.sqrt(s.dots));
      const gap = s.r * 2 + 4;
      const rows = Math.ceil(s.dots / cols);
      for (let k = 0; k < s.dots; k++) {
        const x = cx - ((cols - 1) * gap) / 2 + (k % cols) * gap;
        const y = 78 - ((rows - 1) * gap) / 2 + Math.floor(k / cols) * gap;
        svg += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${s.r}" fill="${fills[i]}"/>`;
      }
      svg += `<text x="${cx}" y="150" text-anchor="middle" font-size="12" font-weight="600" fill="currentColor">${s.label}</text>`;
      svg += `<text x="${cx}" y="168" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.65">${s.n}</text>`;
      if (i < stages.length - 1) {
        const w = 1 + i * 1.2;
        svg += `<line x1="${cx + 34}" y1="78" x2="${cx + colW - 40}" y2="78" stroke="currentColor" stroke-opacity="0.55" stroke-width="${w}"/>`;
        svg += `<path d="M${cx + colW - 44} ${78 - 3 - w} L${cx + colW - 34} 78 L${cx + colW - 44} ${78 + 3 + w} Z" fill="currentColor" fill-opacity="0.55"/>`;
      }
    });
    return `<svg width="560" height="180" viewBox="0 0 560 180" font-family="inherit" role="img" aria-label="신호 증폭 단계">
      <rect x="4" y="22" width="552" height="112" rx="10" fill="currentColor" fill-opacity="0.035"/>${svg}</svg>`;
  }

  function pdfPages({ find }) {
    return `<div class="pdf-scroll" style="top:-1083px">
      <div class="pdf-page" aria-label="41쪽">${pageBody(41, { find })}</div>
      <div class="pdf-page" aria-label="42쪽">${pageBody(42, { find })}
        <span class="margin-note" style="left:716px;top:186px" title="노트">${icon('sticky-note')}</span>
      </div>
    </div>`;
  }

  function zoomMenu({ m7a = false } = {}) {
    return `<div class="menu" data-anchor="zoom-btn" style="width:232px" role="menu" ${ms(m7a ? 'M7a' : 'M7', '확대·축소·확대 메뉴')}>
      ${mi('자동 맞춤')}${mi('너비에 맞춤')}${mi('한 쪽 전체 보기')}${mi('실제 크기', { shortcut: '⌘0' })}
      <div class="msep"></div>
      ${mi('75%')}${mi('100%', { check: true })}${mi('125%', { active: true })}${mi('150%')}${mi('200%')}
      <div class="msep"></div>
      ${mi('확대', { shortcut: '⌘+' })}${mi('축소', { shortcut: '⌘−' })}
    </div>`;
  }

  function viewMenu() {
    return `<div class="menu" data-anchor="view-btn" data-align="end" style="width:232px" role="menu" ${ms('M7', '보기 메뉴')}>
      <div class="mhead">스크롤</div>${mi('세로로 이어서', { check: true })}${mi('가로로 이어서')}${mi('한 쪽씩')}
      <div class="msep"></div>
      <div class="mhead">펼침</div>${mi('펼치지 않음', { check: true })}${mi('홀수 쪽부터')}${mi('짝수 쪽부터')}
      <div class="msep"></div>
      <div class="mhead">쪽 색</div>${mi('앱 테마 따르기')}${mi('원본')}${mi('세피아', { check: true })}${mi('어둡게', { active: true })}
      <div class="msep"></div>
      ${mi('시계 방향으로 회전', { shortcut: '⌘R' })}${mi('반시계 방향으로 회전', { shortcut: '⌘L' })}
    </div>`;
  }

  function pdfToolbar({ menu = null, find = true, disabled = false, page = '42', pages = '68', zoom = '100%', trailing = '', tools = 'full', pageTotal = true, t9 = null, noSep = false } = {}) {
    const dis = disabled ? 'is-disabled' : '';
    return `<div class="reader-toolbar">
      <div class="group" ${ms('M7', '뒤로·앞으로')}>
        <span class="icon-btn ${dis}" title="뒤로 ⌘[">${icon('arrow-left')}</span>
        <span class="icon-btn is-disabled" title="앞으로 ⌘]">${icon('arrow-right')}</span>
      </div>
      <span class="toolbar-sep"></span>
      <div class="page-field ${dis}" ${ms('M7', '쪽 입력')}><div class="field">${page}</div>${pageTotal ? `<span class="num">/ ${pages}</span>` : ''}</div>
      <span class="spacer"></span>
      <div class="group" ${ms('M7', '확대·축소·확대 메뉴')}>
        ${tools === 'm9a' ? '' : `<span class="icon-btn ${dis}" title="축소 ⌘−">${icon('zoom-out')}</span>`}
        <span class="zoom-btn ${menu === 'zoom' ? 'is-on' : ''} ${dis}" id="zoom-btn" title="확대 비율">${zoom}${icon('chevron-down', 'xs')}</span>
        ${tools === 'm9a' ? '' : `<span class="icon-btn ${dis}" title="확대 ⌘+">${icon('zoom-in')}</span>`}
      </div>
      <span class="spacer"></span>
      ${
        // tools: 'compact' = the tutor mockup's narrow-reader step — the annotation group folds into one menu button.
        tools === 'none'
          ? ''
          : tools === 'm9a'
          ? annotTools9a(t9)
          : tools === 'compact'
          ? `<span class="btn small plain has-icon has-menu ${dis}" title="필기 도구 — 하이라이트 H · 밑줄 U · 노트 N · 펜 P · 지우개 E · 필기 색" ${ms('M9', '필기 도구 묶음(좁은 리더에서 ‘필기 ▾’로 접힘)')}>${icon('highlighter', 'sm')}필기${icon('chevron-down', 'xs')}</span>`
          : `<div class="group tool-group ${dis}" ${ms('M9', '필기 도구 묶음')}>
        <span class="icon-btn" title="하이라이트 H">${icon('highlighter')}</span>
        <span class="icon-btn" title="밑줄 U">${icon('underline')}</span>
        <span class="icon-btn" title="노트 N">${icon('sticky-note')}</span>
        <span class="icon-btn" title="펜 P">${icon('pen-line')}</span>
        <span class="icon-btn" title="지우개 E">${icon('eraser')}</span>
        <span class="icon-btn with-caret" title="필기 색 · 노랑"><span class="color-dot" style="background:var(--tag-1)"></span>${icon('chevron-down', 'xs')}</span>
      </div>`
      }
      ${noSep ? '' : '<span class="toolbar-sep"></span>'}
      <span class="icon-btn ${find && !disabled ? 'is-on' : ''} ${dis}" title="찾기 ⌘F" ${ms('M7', '찾기 단추·찾기 막대')}>${icon('search')}</span>
      <span class="btn small plain has-menu ${menu === 'view' ? 'is-pressed' : ''} ${dis}" id="view-btn" title="보기: 스크롤·펼침·쪽 색·회전" ${ms('M7', '보기 메뉴')}>보기${icon('chevron-down', 'xs')}</span>
      ${trailing}
    </div>`;
  }

  function findBar() {
    return `<div class="find-bar" role="search" ${ms('M7', '찾기 단추·찾기 막대')}>
      <div class="field is-focus">${icon('search', 'sm')}<span class="value">증폭</span><span class="caret"></span><span class="spacer"></span><span class="count">3 / 12</span></div>
      <span class="icon-btn sm" title="이전 ⇧⌘G">${icon('chevron-up', 'sm')}</span>
      <span class="icon-btn sm" title="다음 ⌘G">${icon('chevron-down', 'sm')}</span>
      <span class="icon-btn sm" title="대소문자 구분">${icon('case-sensitive', 'sm')}</span>
      <span class="icon-btn sm" title="닫기 esc">${icon('x', 'sm')}</span>
    </div>`;
  }

  // ── M7a: PDF reader v2 (reader-pdf?m=7a) ───────────────────────────────────
  // The chrome M7a ships: the window toolbar (back button, title, kind · size) with no tab strip, the 44 px reader
  // toolbar of spec 4.2, thumbnails/outline on the left, and the info-mode inspector on the right with the 번역 section
  // first (spec 6.2). Tabs and back/forward history are M7b.
  const PAPER = {
    title: 'G Protein–Coupled Receptor Dynamics in Live Cells',
    meta: 'PDF · 1.6 MB',
    pages: 17,
    page: 3,
    item: {
      kind: 'PDF 문서',
      title: 'G Protein–Coupled Receptor Dynamics in Live Cells',
      authors: 'Okafor, Lindqvist',
      year: 2023,
      pages: 17,
      info: [
        ['저자', 'Okafor, Lindqvist'],
        ['연도', '2023'],
        ['쪽수', '17쪽'],
        ['언어', '영어'],
        ['추가일', '어제 오후 4:41'],
        ['수정일', '어제 오후 4:41'],
      ],
      reading: { page: 3, pages: 17, percent: 18, opened: '어제 오후 4:52' },
      file: [
        ['보관', '복사본 · 라이브러리 안'],
        ['크기', '1.6 MB'],
        ['원래 이름', 'okafor_gpcr_dynamics.pdf'],
      ],
      sha: 'e41b07c9…',
      shaFull: 'e41b07c93a5d1f0286b4c7e9d03a15f8b62c4e7091d3a8f5c6b20e17d94a3b58',
      tags: [4],
      plainTags: ['수용체', '2차 전령'],
      collections: [['분자생물학']],
    },
    outline: [
      { t: 'Abstract', p: 1, lvl: 0 },
      { t: '1 Introduction', p: 1, lvl: 0 },
      { t: '2 Results', p: 3, lvl: 0, open: true },
      { t: '2.1 Single-receptor tracking', p: 3, lvl: 1, current: true },
      { t: '2.2 Dwell time and signal', p: 6, lvl: 1 },
      { t: '2.3 A two-step model', p: 9, lvl: 1 },
      { t: '3 Discussion', p: 11, lvl: 0 },
      { t: '4 Methods', p: 13, lvl: 0 },
      { t: 'References', p: 15, lvl: 0 },
    ],
  };
  const BOOK = { title: '분자생물학 6장 · 신호 전달', meta: 'PDF · 4.2 MB', pages: 68, page: 42, item: D.selectedItem, outline: D.outline };

  // The sentences the translation mockups work on (fictional paper; the Korean is the engine's output).
  const EN1 = 'Active states shorter than 200 ms produced no detectable second messenger, whereas states longer than one second produced a response that scaled with duration.';
  const KO1 = '200ms보다 짧은 활성 상태는 검출할 수 있는 2차 전령을 만들지 않았고, 1초보다 긴 상태는 지속 시간에 비례하는 반응을 만들었다.';
  const EN2 = 'The relationship held across ligand concentrations, suggesting that cells measure time rather than occupancy.';
  const KO2 = '이 관계는 리간드 농도와 관계없이 유지되었으며, 이는 세포가 점유율이 아니라 시간을 측정함을 시사한다.';
  const KO_SAME = '각 단계에서 활성화된 분자는 다음 단계의 분자를 여러 개 활성화하므로, 처음의 작은 신호는 단계를 거칠수록 커진다.';

  /** A page of the paper. Page 3 is the one open; `sel` marks the selected sentence (id sel-0, the pop-up's anchor), `find` the matches of "receptor". */
  /**
   * Marks every match of "receptor" (case ignored, spec 4.5) over the text of `html`; the `current`-th (1-based) is the
   * current match. The mark is drawn without moving the text (pdf.js lays its highlight over the text layer).
   */
  const markFind = (html, current = 0, from = 0) => {
    let i = from;
    return html.replace(/receptor/gi, (m) => `<span class="find-hit ${++i === current ? 'current' : ''}">${m}</span>`);
  };
  const countHits = (html) => (html.match(/receptor/gi) || []).length;
  /** Page 1 of the paper, with its matches marked when the find bar is open (`current`: 1-based index of the current one). */
  const paperFirst = ({ find = false, current = 0 } = {}) => (find ? markFind(paperPage(), current) : paperPage());

  /**
   * A page of the paper. Page 3 is the one open. `sel`: 'one' marks the selected sentence (id sel-0, the pop-up's anchor),
   * 'all' (a selection too long to translate) paints the whole page from the heading to the end of the second column;
   * `find` marks the matches of "receptor", the first of this page being match number `current`.
   */
  function paperPageV2(n, { sel = false, find = false, current = 0 } = {}) {
    if (n === 1) return paperFirst({ find, current });
    const sentence = sel === 'one' ? `<span class="sel" id="sel-0">${EN1}</span>` : EN1;
    const p = (t) => `<p>${t}</p>`;
    const filler = [
      'Cells were plated on glass-bottom dishes and imaged within two hours. Receptors carried a small fluorescent tag at the extracellular end.',
      'Trajectories shorter than five frames were discarded, and the remaining tracks were linked with a nearest-neighbour rule.',
      'Dwell times follow a broad distribution, with most events lasting less than half a second.',
      'Control cells that lacked the tag showed no signal above background in either channel.',
      'Second messenger levels were read out with a genetically encoded sensor in the same cells.',
      'All comparisons use the same exposure and the same field of view.',
    ];
    let body =
      n === 3
        ? [
            `<b>2.1 Single-receptor tracking.</b> Labelled receptors were imaged at 20 frames per second for up to 90 seconds. ${sentence} Between these extremes the response rose steadily.`,
            `${EN2} A simple two-step model reproduces the data when G protein coupling is rate limiting.`,
            `To test whether coupling is rate limiting we tracked receptors and G proteins in the same cells. Receptors that stayed active for more than one second recruited G proteins in 71% of events, compared with 9% for shorter activations.`,
            `<b>2.2 Dwell time and signal.</b> We next asked how the duration of a single active state relates to the amount of second messenger it produces. Cells were stimulated at four ligand concentrations and each receptor’s dwell time was matched to the local cAMP signal.`,
            'Across 2,184 receptors, signal rose with dwell time and was independent of concentration (Figure 2).',
            filler[2],
            'Receptors that never left the first state were counted separately and excluded from the fit. Their number did not change with ligand concentration, which argues against a population of damaged receptors.',
            filler[0],
            filler[1],
            'A model in which activation is a switch predicts a step in signal at a fixed dwell time. We instead observe a smooth rise that starts near 200 ms and saturates near two seconds.',
            filler[4],
            'These measurements were repeated in three independent cell lines, and the dependence on dwell time was the same in each.',
            filler[3],
            'The next section asks which step of the cascade sets this timescale.',
          ]
        : filler.slice(n % 3, (n % 3) + 5);
    if (n === 3 && sel === 'all') body = body.map((t, i) => `<span class="sel" ${i === body.length - 1 ? 'id="sel-0"' : ''}>${t}</span>`);
    let html = body.map(p).join('');
    if (find && n === 3) html = markFind(html, current, current - 1);
    return `<div class="pdf-page paper" aria-label="${n}쪽"><div class="paper-cols">${html}</div><div class="folio">${n}</div></div>`;
  }

  /** Thumbnails (spec 4.7): drawn around the restored page first, the farthest still empty boxes. */
  function thumbsV2(pages, current, { drawn, body }) {
    return `<div class="thumbs" ${ms('M7a', '썸네일 목록(불러오는 중 자리 상자 포함)')}><div class="thumbs-inner">${pages
      .map(
        (n) =>
          `<div class="thumb ${n === current ? 'is-current' : ''}">${
            drawn(n) ? `<div class="thumb-page">${body(n)}</div>` : `<div class="thumb-page placeholder"></div>`
          }<span class="lbl">${n}</span></div>`,
      )
      .join('')}</div></div>`;
  }

  function sidebarV2(doc, nav, { mode = 'normal', thumbPages, thumbBody }) {
    const head = `<div class="reader-nav-head">
        <div class="segmented fill ${mode === 'loading' ? 'is-disabled' : ''}" ${ms('M7a', '썸네일·목차 전환')}><span class="seg ${nav === 'thumbs' ? 'is-on' : ''}" title="썸네일 ⌥⌘2">썸네일</span><span class="seg ${nav === 'outline' ? 'is-on' : ''}" title="목차 ⌥⌘3">목차</span></div>
      </div>`;
    if (mode === 'nooutline') {
      return `${head}<div class="pane-empty top" ${ms('M7a', '목차 없음')}>${icon('list-tree')}<div class="pe-title">이&nbsp;PDF에는 목차가 없습니다</div><div class="pe-text">썸네일에서 쪽을 고르거나 ${kbd('⌥', '⌘', 'G')}로 쪽&nbsp;번호를 입력하세요.</div></div>`;
    }
    if (nav === 'outline') {
      const search = `<div class="nav-search" ${ms('M7a', '목차 검색')}><div class="field small">${icon('search', 'sm')}<span class="placeholder">목차에서 찾기</span></div></div>`;
      return `${head}${search}${outline(doc.outline, ['M7a', '목차'])}`;
    }
    // Thumbnails: while the page loads every box is empty; otherwise the farthest ones are still being drawn.
    const drawn = mode === 'loading' ? () => false : (n) => Math.abs(n - doc.page) <= 1 || n === 2;
    return `${head}${thumbsV2(thumbPages, doc.page, { drawn, body: thumbBody })}`;
  }

  function toolbarV2({ page, pages, zoom, menu = null, find = false, inspectorOn = true, disabled = false, history = null, narrow = false }) {
    const dis = disabled ? 'is-disabled' : '';
    // M7b: back and forward join the page group at its start (arrows, so they do not read as the page chevrons); off while
    // the tab's history has nothing in that direction. A reader narrower than 480 drops the "/ N" of the page field.
    const nav7b = history
      ? `<span class="icon-btn ${history === 'none' || disabled ? 'is-disabled' : ''}" title="뒤로 ⌘[" ${ms('M7b', '뒤로(탭의 이동 기록)')}>${icon('arrow-left')}</span>
        <span class="icon-btn ${history !== 'both' || disabled ? 'is-disabled' : ''}" title="앞으로 ⌘]" ${ms('M7b', '앞으로(탭의 이동 기록)')}>${icon('arrow-right')}</span>`
      : '';
    return `<div class="reader-toolbar">
      <div class="group" ${ms('M7a', '쪽 입력과 이전·다음 쪽')}>
        ${nav7b}
        <div class="page-field v2 ${dis} ${history ? 'after-nav' : ''}"><div class="field" title="쪽 번호 ⌥⌘G">${page}</div>${narrow ? '' : `<span class="num">/ ${pages}</span>`}</div>
        <span class="icon-btn ${dis}" title="이전 쪽 ←">${icon('chevron-up')}</span>
        <span class="icon-btn ${dis}" title="다음 쪽 →">${icon('chevron-down')}</span>
      </div>
      <span class="spacer"></span>
      <div class="zoom-field ${dis}" id="zoom-btn" ${ms('M7a', '확대 필드·확대 메뉴')}>
        <div class="field" title="확대 비율">${zoom}</div>
        <span class="icon-btn sm ${menu === 'zoom' ? 'is-pressed' : ''}" title="확대 메뉴">${icon('chevron-down', 'xs')}</span>
      </div>
      <span class="spacer"></span>
      <span class="icon-btn ${find ? 'is-on' : ''} ${dis}" title="찾기 ⌘F" ${ms('M7a', '찾기 단추·찾기 막대')}>${icon('search')}</span>
      <span class="btn small plain has-menu ${menu === 'view' ? 'is-pressed' : ''} ${dis}" id="view-btn" title="${history ? '보기' : '보기: 쪽 색·회전'}" ${history ? ms('M7b', '보기 메뉴(쪽 색 · 스크롤 · 펼침 · 회전)') : ms('M7a', '보기 메뉴(쪽 색·회전)')}>보기${icon('chevron-down', 'xs')}</span>
      <span class="toolbar-sep"></span>
      <span class="icon-btn ${inspectorOn ? 'is-on' : ''} ${dis}" title="${inspectorOn ? '항목 패널 가리기' : '항목 패널 보기'} ⌥⌘I" ${ms('M7a', '항목 패널 토글')}>${icon('panel-right')}</span>
    </div>`;
  }

  /** Spec 4.5: the field, "3 / 17", previous, next, close. Case is ignored, so there is no case button. */
  function findBarV2(kind, { current = 3, total = 17 } = {}) {
    const none = kind === 'none';
    // Past the last match the bar says once that it went round (spec 4.5); the next move or two seconds later it is "1 / n" again.
    const count = none ? '찾을 수 없음' : kind === 'wrap' ? `처음부터&nbsp;· ${current} / ${total}` : `${current} / ${total}`;
    return `<div class="find-bar" role="search" ${ms('M7a', '찾기 막대')}>
      <div class="field is-focus">${icon('search', 'sm')}<span class="value">${none ? 'kinase' : 'receptor'}</span><span class="caret"></span><span class="spacer"></span><span class="count ${none || kind === 'wrap' ? 'c-secondary' : ''}">${count}</span></div>
      <span class="icon-btn sm ${none ? 'is-disabled' : ''}" title="이전 ⇧⌘G">${icon('chevron-up', 'sm')}</span>
      <span class="icon-btn sm ${none ? 'is-disabled' : ''}" title="다음 ⌘G">${icon('chevron-down', 'sm')}</span>
      <span class="icon-btn sm" title="닫기 esc">${icon('x', 'sm')}</span>
    </div>`;
  }

  function viewMenuV2() {
    return `<div class="menu" data-anchor="view-btn" data-align="end" style="width:232px" role="menu" ${ms('M7a', '보기 메뉴(쪽 색·회전)')}>
      <div class="mhead">쪽 색</div>${mi('앱 테마 따르기', { check: true })}${mi('원본')}${mi('세피아')}${mi('어둡게')}
      <div class="msep"></div>
      ${mi('시계 방향으로 회전', { shortcut: '⌘R' })}${mi('반시계 방향으로 회전', { shortcut: '⌘L' })}
    </div>`;
  }

  /**
   * M7b: 스크롤 ▸ and 펼침 ▸ between the page colours and the rotations (spec 5). `open`: 'scroll' | 'spread' | null shows
   * that submenu beside its row; checks are the current values. Horizontal scroll turns 펼침 ▸ off (dimmed, no text).
   */
  function viewMenu7b({ open = null, scroll = 'vertical', spread = 'none' } = {}) {
    const horizontal = scroll === 'horizontal';
    const scrollSub = `<div class="menu" data-sub-of="mi-scroll" style="width:168px" role="menu" ${ms('M7b', '스크롤 하위 메뉴')}>
      ${mi('세로로 이어서', { check: scroll === 'vertical' })}${mi('가로로 이어서', { check: scroll === 'horizontal' })}${mi('한 쪽씩', { check: scroll === 'page' })}
    </div>`;
    const spreadSub = `<div class="menu" data-sub-of="mi-spread" style="width:168px" role="menu" ${ms('M7b', '펼침 하위 메뉴')}>
      ${mi('펼치지 않음', { check: spread === 'none' })}${mi('홀수 쪽부터', { check: spread === 'odd' })}${mi('짝수 쪽부터', { check: spread === 'even' })}
    </div>`;
    return `<div class="menu" data-anchor="view-btn" data-align="end" style="width:232px" role="menu" ${ms('M7b', '보기 메뉴(쪽 색 · 스크롤 · 펼침 · 회전)')}>
      <div class="mhead">쪽 색</div>${mi('앱 테마 따르기', { check: true })}${mi('원본')}${mi('세피아')}${mi('어둡게')}
      <div class="msep"></div>
      ${mi('스크롤', { sub: true, id: 'mi-scroll', active: open === 'scroll' })}${mi('펼침', { sub: true, id: 'mi-spread', active: open === 'spread', disabled: horizontal })}
      <div class="msep"></div>
      ${mi('시계 방향으로 회전', { shortcut: '⌘R' })}${mi('반시계 방향으로 회전', { shortcut: '⌘L' })}
    </div>${open === 'scroll' ? scrollSub : open === 'spread' ? spreadSub : ''}`;
  }

  // Languages of spec 6.3. The original language can be 자동 (detected); the target cannot.
  const LANGS = ['한국어', '영어', '일본어', '중국어(간체)', '독일어', '프랑스어', '스페인어'];
  function directionMenu() {
    return `<div class="menu" data-anchor="tr-dir" data-align="end" style="width:216px" role="menu" ${ms('M7a', '번역 방향 메뉴')}>
      <div class="mhead">원문 언어</div>${mi('자동', { check: true })}${LANGS.map((l) => mi(l)).join('')}
      <div class="msep"></div>
      <div class="mhead">대상 언어</div>${LANGS.map((l) => mi(l, { check: l === '한국어' })).join('')}
    </div>`;
  }
  const copyMenu = () =>
    `<div class="menu" data-anchor="tr-copy" style="width:168px" role="menu" ${ms('M7a', '복사 메뉴(원문 · 번역 · 둘 다)')}>${mi('원문')}${mi('번역')}${mi('원문과 번역 둘 다')}</div>`;

  /** The selection pop-up (spec 6.1). It sits at the end of the selection (#sel-0) and never takes the focus. */
  function selPopup(kind) {
    const make = (cls, body, foot = '') =>
      `<div class="sel-popup ${cls}" data-anchor="sel-0" role="dialog" aria-label="번역" ${ms('M7a', `선택 번역 팝업 · ${kind}`)}><div class="sp-body">${body}</div>${foot ? `<div class="sp-foot">${foot}</div>` : ''}</div>`;
    const status = (ic, text, note = '', tone = '') =>
      `<div class="sp-status">${icon(ic, tone ? `${tone}` : '')}<div><div>${text}</div>${note ? `<div class="sp-note">${note}</div>` : ''}</div></div>`;
    const retry = `<span class="spacer"></span><span class="btn small">다시 번역</span>`;
    return {
      consent: () =>
        make(
          '',
          `<p>선택한 글을 번역하려면 Google로 보냅니다.</p><div class="sp-note">언제든 설정에서 바꿀&nbsp;수 있습니다.</div>`,
          `<span class="btn small primary">번역 켜기</span><span class="btn small">사용 안 함</span>`,
        ),
      translating: () => make('is-compact', `<div class="sp-status"><span class="spinner" aria-hidden="true"></span><span>번역하는 중…</span></div>`),
      translated: () => make('', `<p>${KO1}</p>`, `<span class="sp-lang">영어 → 한국어</span><span class="spacer"></span><span class="btn small has-icon" title="번역문 복사 ⌘C">${icon('copy', 'sm')}복사</span>`),
      error: () => make('', status('triangle-alert', '번역 서비스가 응답하지 않습니다', '', 'warning'), retry),
      offline: () => make('', status('wifi-off', '번역할 수 없음 — 인터넷에 연결되어 있지 않습니다'), retry),
      long: () => make('is-compact', status('circle-alert', '번역하기에 너무 깁니다', '5,000자까지 번역합니다.')),
      same: () => make('is-compact', status('check', '이미 한국어입니다')),
    }[kind]();
  }

  /** The 번역 section (spec 6.2): head with the direction button, 원문 (editable) and 번역 (read-only) boxes, two toggles, three buttons. */
  function translationSection(kind, { menu = null } = {}) {
    const dir = `<span class="btn small plain has-menu ${menu === 'direction' ? 'is-pressed' : ''}" id="tr-dir" title="번역 방향" ${ms('M7a', '번역 방향 단추')}>자동 → 한국어${icon('chevron-down', 'xs')}</span>`;
    const tag = ms('M7a', `번역 절 · ${kind}`);
    if (kind === 'consent' || kind === 'off') {
      const text =
        kind === 'consent'
          ? `<p>선택한 글을 번역하려면 Google로 보냅니다.</p><p class="t-footnote c-secondary">언제든 설정에서 바꿀&nbsp;수 있습니다.</p>`
          : `<p>번역을 사용하지 않습니다.</p><p class="t-footnote c-secondary">켜면 선택한 글이 Google로 보내집니다.</p>`;
      const actions =
        kind === 'consent'
          ? `<div class="btn primary">번역 켜기</div><div class="btn">사용 안 함</div>`
          : `<div class="btn">번역 켜기</div>`;
      return `<section class="section tr" ${tag}>${sectionHead('번역')}<div class="tr-consent">${text}<div class="actions">${actions}</div></div></section>`;
    }
    const label = (name, lang = '') => `<div class="tr-label"><span>${name}</span><span class="spacer"></span>${lang ? `<span>${lang}</span>` : ''}</div>`;
    const ph = (t) => `<span class="ph">${t}</span>`;
    const note = (ic, text, extra = '', tone = '') => `<div class="tr-note">${icon(ic, `sm ${tone}`.trim())}<span>${text}</span></div>${extra}`;
    const korean = kind === 'same';
    const src = {
      empty: `<div class="tr-box src" ${ms('M7a', '원문 칸(편집)')}>${ph('글을 선택하거나 붙여&nbsp;넣으면 번역합니다.')}</div>`,
      long: `<div class="tr-box src" ${ms('M7a', '원문 칸(편집)')}><p>Receptor activation is usually described as a switch, yet single-cell imaging shows a continuum of short-lived states. We tracked labelled receptors at the plasma membrane and measured how long each state lasts before G protein coupling. Brief activations were common and rarely produced downstream signals, while longer ones were amplified several hundred fold. The full text of the supplementary methods follows, including the calibration of the sensor and the imaging protocol for every cell line used in this study…</p></div>`,
      concat: `<div class="tr-box src" ${ms('M7a', '원문 칸(편집)')}><p>${EN2}</p><p>${EN1}</p></div>`,
      same: `<div class="tr-box src" ${ms('M7a', '원문 칸(편집)')}><p>${KO_SAME}</p></div>`,
    }[kind] ?? `<div class="tr-box src" ${ms('M7a', '원문 칸(편집)')}><p>${EN1}</p></div>`;
    const dst = {
      empty: `<div class="tr-box dst" ${ms('M7a', '번역 칸(읽기 전용)')}>${ph('번역이 여기에 보입니다.')}</div>`,
      translating: `<div class="tr-box dst" ${ms('M7a', '번역 칸(읽기 전용)')}><div class="loading"><span class="spinner"></span>번역하는 중…</div></div>`,
      translated: `<div class="tr-box dst" ${ms('M7a', '번역 칸(읽기 전용)')}><p>${KO1}</p></div>`,
      concat: `<div class="tr-box dst" ${ms('M7a', '번역 칸(읽기 전용)')}><p>${KO2}</p><p>${KO1}</p></div>`,
      error: `<div class="tr-box dst" ${ms('M7a', '번역 칸(읽기 전용)')}>${note('triangle-alert', '번역 서비스가 응답하지 않습니다', '', 'warning')}</div>`,
      offline: `<div class="tr-box dst" ${ms('M7a', '번역 칸(읽기 전용)')}>${note('wifi-off', '번역할 수 없음 — 인터넷에 연결되어 있지 않습니다')}</div>`,
      long: `<div class="tr-box dst" ${ms('M7a', '번역 칸(읽기 전용)')}>${note('circle-alert', '번역하기에 너무 깁니다<br>5,000자까지 번역합니다.')}</div>`,
      same: `<div class="tr-box dst" ${ms('M7a', '번역 칸(읽기 전용)')}>${note('check', '이미 한국어입니다')}</div>`,
    }[kind];
    const retry = kind === 'error' || kind === 'offline';
    const idle = kind === 'empty' || kind === 'translating' || kind === 'long' || kind === 'same';
    const check = (on, text, tg) =>
      `<label class="checkbox t-footnote" ${ms('M7a', tg)}><span class="box ${on ? 'is-on' : ''}">${on ? icon('check') : ''}</span>${text}</label>`;
    return `<section class="section tr" ${tag}>
      ${sectionHead('번역', dir)}
      ${label('원문', kind === 'empty' ? '' : korean ? '한국어' : kind === 'long' ? '영어&nbsp;· 5,832자' : '영어')}${src}
      ${label('번역', ['translated', 'concat', 'same'].includes(kind) ? '한국어' : '')}${dst}
      <div class="tr-toggles">${check(true, '선택하면 번역', '선택하면 번역 토글')}${check(kind === 'concat', '이어 붙이기', '이어 붙이기 토글')}</div>
      <div class="tr-actions">
        <div class="btn small ${kind === 'empty' ? 'is-disabled' : ''}" title="원문과 번역 지우기" ${ms('M7a', '지우기 단추')}>지우기</div>
        <div class="btn small has-menu ${menu === 'copy' ? 'is-pressed' : ''} ${kind === 'empty' || kind === 'translating' ? 'is-disabled' : ''}" id="tr-copy" title="복사 — 원문 · 번역 · 둘 다" ${ms('M7a', '복사 메뉴 단추')}>복사${icon('chevron-down', 'xs')}</div>
        <span class="spacer"></span>
        <div class="btn small ${idle ? 'is-disabled' : ''}" title="번역 ↩" ${ms('M7a', '번역 단추')}>${retry ? '다시 번역' : '번역'}</div>
      </div>
    </section>`;
  }

  /** The inspector in the reader: the 번역 section on top (when a page is open), then the opened item's info (spec 6.2). */
  function inspectorV2(trKind, item, { trashed = false } = {}) {
    // No 읽기 section in M7a (owner 2026-11-03, decision 5): the page field and the progress column already show it.
    let html = inspectorItem({ ...item, pages: item.pages ?? item.reading?.pages, reading: null }, { trashed }).replace(
      '<div class="btn primary" title="열기 ↩">열기</div>',
      '',
    );
    if (trKind) html = html.replace(/^<div class="inspector-scroll"[^>]*>/, (m) => m + translationSection(trKind, { menu: params.get('menu') }));
    return html;
  }

  function stateStageV2(st) {
    const pw = params.get('pw') === 'wrong';
    return {
      error: `<div class="notice" role="status" ${ms('M7a', 'PDF 열기 실패(손상)')}>
            <div class="glyph">${icon('file-x', 'xl')}</div>
            <h2>이&nbsp;PDF를 열 수 없습니다</h2>
            <p>파일 내용이 손상되어 쪽을 읽을 수 없습니다. 원본&nbsp;파일은 그대로 보관됩니다. 다른&nbsp;사본이 있으면 다시 가져오세요.</p>
            <div class="file">ion-channels-excitable.pdf · 2.3 MB</div>
            <div class="actions"><div class="btn has-icon" title="⇧⌘R">${icon('folder-search')}Finder에서 보기</div><div class="btn has-icon">${icon('external-link')}기본 앱으로 열기</div></div>
          </div>`,
      locked: `<div class="notice" role="status" ${ms('M7a', '암호로 보호된 PDF(암호 입력란)')}>
            <div class="glyph">${icon('lock', 'xl')}</div>
            <h2>암호로 보호된 PDF입니다</h2>
            <p>암호를 입력하면 엽니다. 암호는 저장하지 않으므로 다음에 열&nbsp;때 다시 묻습니다.</p>
            <div class="file">receptor-tyrosine-kinases.pdf · 5.6 MB</div>
            <div class="pw-row"><div class="field is-focus" aria-label="암호">${pw ? '<span class="placeholder">암호</span>' : '<span class="value">••••••</span>'}<span class="caret"></span></div><div class="btn primary" title="↩">열기</div></div>
            ${pw ? '<div class="pw-error" role="alert">암호가 맞지 않습니다.</div>' : ''}
          </div>`,
      missing: `<div class="notice" role="status" ${ms('M3', '원본 없음(다시 연결)')}>
            <div class="glyph warning">${icon('link-2-off', 'xl')}</div>
            <h2>원본&nbsp;파일을 찾을 수 없습니다</h2>
            <p>외부 연결 자료입니다. 파일을 옮겼거나 이름을 바꿨다면 새&nbsp;위치를 지정하세요. 필기와&nbsp;태그는 그대로 남아 있습니다.</p>
            <div class="file mono" title="/Users/seojin/Downloads/papers/calcium-signaling.pdf">~/Downloads/papers/calcium-signaling.pdf</div>
            <div class="actions"><div class="btn primary">다시 연결…</div><div class="btn">라이브러리로 돌아가기</div></div>
          </div>`,
      trashed: `<div class="notice" role="status" ${ms('M6', '리더 휴지통 안내(복원·라이브러리로 돌아가기)')}>
            <div class="glyph">${icon('trash-2', 'xl')}</div>
            <h2>이&nbsp;자료는 휴지통에 있습니다</h2>
            <p>복원하면 이&nbsp;자리에서 다시 엽니다.</p>
            <div class="actions"><div class="btn primary" title="↩">복원</div><div class="btn">라이브러리로 돌아가기</div></div>
          </div>`,
    }[st];
  }

  // ── M7b: tabs, scenes and the tab menu ─────────────────────────────────────
  /** Titles and icons of the other reader tabs; `many` takes twelve of them with the open paper as the eighth. */
  const OTHER_TABS = [
    { title: '분자생물학 6장 · 신호 전달', icon: 'file-text' },
    { title: '강의 04 · 세포 신호', icon: 'clapperboard' },
    { title: '신호 증폭의 정량 모델', icon: 'file-text' },
    { title: '강의 05 · 2차 전령', icon: 'clapperboard' },
    { title: 'Kinase Cascades: A Primer', icon: 'file-text' },
    { title: '분자생물학 7장 · 세포 주기', icon: 'file-text' },
    { title: '강의 06 · 세포 주기 조절', icon: 'clapperboard' },
    null,
    { title: 'Phosphorylation Switches in Signal Relay', icon: 'file-text' },
    { title: '세포막 수용체 정리', icon: 'file-text' },
    { title: 'Second Messengers at a Glance', icon: 'file-text' },
    { title: '효소 반응 속도론 요약', icon: 'file-text' },
  ];
  function tabs7b(activeTitle, { libraryActive = false } = {}) {
    const q = params.get('tabs');
    const home = { id: 'library', title: '라이브러리', icon: 'library-big', home: true, active: libraryActive };
    const open = { id: 'r-open', title: activeTitle, icon: 'file-text', active: !libraryActive };
    if (q === 'many') {
      return [home, ...OTHER_TABS.map((t, i) => (t ? { id: `r${i}`, ...t } : open))];
    }
    if (q === 'drag') {
      // The second reader tab is carried to the right over its neighbour, which has stepped aside into the empty place.
      return [
        home,
        { id: 'r0', ...OTHER_TABS[0] },
        { id: 'r1', ...OTHER_TABS[1], dragging: true, style: 'translate:170px -1px;z-index:3' },
        { id: 'r2', ...OTHER_TABS[2], style: 'translate:-244px 0' },
        open,
      ];
    }
    if (params.get('menu') === 'tab') return [home, { id: 'r0', ...OTHER_TABS[0] }, open, { id: 'r1', ...OTHER_TABS[1] }];
    return [home, open];
  }

  /**
   * Tab context menu (design-spec 7.3): native, so it opens with its top-left corner at the pointer and its look is the
   * system's. It is drawn here only to show what it holds. The shortcuts belong to the active tab, on which it is opened.
   */
  function tabMenu7b() {
    return `<span class="pointer" aria-hidden="true">${icon('mouse-pointer-2', 'sm')}</span>
    <div class="menu" data-pointer-in="tab-r-open" style="width:232px" role="menu" ${ms('M7b', '탭 컨텍스트 메뉴(네이티브)')}>
      ${mi('탭 닫기', { shortcut: '⌘W' })}${mi('다른 탭 닫기')}
      <div class="msep"></div>
      ${mi('라이브러리에서 보기')}${mi('Finder에서 보기', { shortcut: '⇧⌘R' })}
    </div>
    <div class="native-note">네이티브 메뉴입니다. 모양은 시스템이 그립니다.</div>`;
  }

  /**
   * The stage of the view-mode scenes (spec 5, 6): horizontal scroll — pages side by side, 24 left of the first and 12
   * between; one page at a time — the page alone; spread (odd) — pages 3 and 4 side by side with 12 between.
   */
  function stage7b(scroll, spread, zoom) {
    const pg = (n) => paperPageV2(n);
    const w = 794 * zoom;
    let inner;
    if (spread === 'odd') inner = `<div class="pdf-scroll" style="top:12px"><div class="srow">${pg(3)}${pg(4)}</div><div class="srow">${pg(5)}${pg(6)}</div></div>`;
    // Page 3 sits 12 from the left edge with the end of page 2 just outside it (the spec 6 counterpart of 12 above).
    else if (scroll === 'horizontal') inner = `<div class="pdf-scroll row hscroll" style="top:12px;left:-${Math.round(w)}px;right:auto">${pg(2)}${pg(3)}${pg(4)}${pg(5)}</div>`;
    else inner = `<div class="pdf-scroll" style="top:12px">${pg(3)}</div>`;
    return `<div class="pdf-stage tu-stage" style="--pg-zoom:${zoom}" ${ms('M7b', scroll === 'horizontal' ? '가로 스크롤 장면' : spread === 'odd' ? '펼침 보기 장면' : '한 쪽씩 장면')}>${inner}</div>`;
  }

  function readerV2() {
    const pick = (name, allowed) => (allowed.includes(params.get(name)) ? params.get(name) : null);
    const nav = params.get('nav') === 'outline' ? 'outline' : 'thumbs';
    const is7b = params.get('m') === '7b';
    const viewQ = is7b ? pick('view', ['menu', 'menu-scroll', 'menu-spread']) : null;
    const menu = viewQ ? 'view' : pick('menu', is7b ? ['zoom', 'view', 'copy', 'direction', 'tab'] : ['zoom', 'view', 'copy', 'direction']);
    const scrollQ = is7b ? (pick('scroll', ['horizontal', 'page']) ?? 'vertical') : 'vertical';
    const spreadQ = is7b ? (pick('spread', ['odd']) ?? 'none') : 'none';
    const history = is7b ? (pick('history', ['none', 'back', 'both']) ?? 'back') : null;
    const find = pick('find', ['open', 'none', 'wrap']);
    const select = pick('select', ['consent', 'translating', 'translated', 'error', 'offline', 'long', 'same']);
    const w = Number(params.get('w')) || 1440;
    // The 번역 section follows the pop-up (one result for both); without a selection it is the empty section.
    const trKind = pick('inspector', ['empty', 'translated', 'concat', 'consent', 'off']) ?? select ?? 'empty';

    const dead = ['error', 'missing', 'locked', 'trashed'].includes(state) ? state : null;
    const doc = select === 'same' ? BOOK : PAPER;
    const back = `<div class="icon-btn" title="라이브러리로 돌아가기 ⌘1" ${ms('M7a', '뒤로(라이브러리로 돌아가기)')}>${icon('chevron-left')}</div>`;

    // Final states (damaged, source missing, locked, trashed): no reader toolbar — the window toolbar already names the file.
    const deadItem = (title, authors, year, pages, size, name, linked = false) => ({
      kind: 'PDF 문서',
      title,
      authors,
      year,
      pages,
      info: [['저자', authors], ['연도', String(year)], ['쪽수', `${pages}쪽`], ['언어', '영어'], ['추가일', '2026. 10. 12.']],
      reading: null,
      file: [['보관', linked ? '외부 연결 · 원래 위치' : '복사본 · 라이브러리 안'], ['크기', size], ['원래 이름', name]],
      sha: '5b82d0f1…',
      shaFull: '5b82d0f1c4a7e3961d08b5f2a49c7e103d6b8f5a02e19c47d3b60a8f15e2c794',
      tags: [],
      plainTags: [],
      collections: [['분자생물학']],
    });
    const deadDocs = {
      error: { title: 'Ion Channels in Excitable Membranes', meta: 'PDF · 2.3 MB', item: deadItem('Ion Channels in Excitable Membranes', 'Lindqvist', 2018, 12, '2.3 MB', 'ion-channels-excitable.pdf') },
      missing: { title: 'Calcium Signaling Revisited', meta: 'PDF · 3.1 MB · 외부 연결', item: deadItem('Calcium Signaling Revisited', 'Ishikawa, Petrov', 2024, 22, '3.1 MB', 'calcium-signaling.pdf', true) },
      locked: { title: 'Receptor Tyrosine Kinases: Structure and Function', meta: 'PDF · 5.6 MB', item: deadItem('Receptor Tyrosine Kinases: Structure and Function', 'Brennan, Osei', 2019, 30, '5.6 MB', 'receptor-tyrosine-kinases.pdf') },
      trashed: { title: BOOK.title, meta: BOOK.meta, item: { ...D.selectedItem, deleted: '오늘 오전 9:12' } },
    };
    const shown = dead ? deadDocs[dead] : doc;
    // M7b: no window toolbar — the strip carries the title (the library tab is the way back).
    const unified = is7b ? null : { title: shown.title, count: shown.meta, lead: back, ms: 'M7a', msLabel: '창 도구 막대(뒤로 · 제목 · 종류와 크기)' };
    const tabs = is7b ? tabs7b(shown.title) : [{ id: 'pdf', title: shown.title, icon: 'file-text', active: true }];

    let sidebar;
    let main;
    let inspector;
    let overlays = '';
    let zoom = 1;
    const inspectorOn = w >= 1000;
    const mainW = w - 240 - (inspectorOn ? 320 : 0);
    if (w < 1440) zoom = Math.floor(((mainW - 1 - 32) / 794) * 100) / 100;
    // Spread: two pages and the 12 px gap between them fill the stage; horizontal: pages fit the stage's height.
    // (the stage is 804 high at 900: page height fit with 12 above and below = 69 %; one page at a time fits the same way.)
    if (spreadQ === 'odd') zoom = Math.floor(((mainW - 1 - 48) / (2 * 794 + 12)) * 100) / 100;
    if (scrollQ === 'horizontal' || scrollQ === 'page') zoom = Math.floor(((900 - 52 - 44 - 24) / 1123) * 100) / 100;

    if (dead) {
      sidebar =
        dead === 'locked'
          ? `<div class="pane-empty top" ${ms('M7a', '쪽 없음')}>${icon('lock')}<div class="pe-title">암호를 입력하면 쪽이 보입니다</div></div>`
          : dead === 'trashed'
            ? `<div class="pane-empty top" ${ms('M7a', '쪽 없음(휴지통)')}>${icon('trash-2')}<div class="pe-title">복원하면 쪽이 보입니다</div></div>`
            : `<div class="pane-empty top" ${ms('M7a', '쪽 없음')}>${icon('file-x')}<div class="pe-title">표시할 쪽이 없습니다</div></div>`;
      main = `<div class="reader-body"><div class="pdf-stage"><div class="stage-center">${stateStageV2(dead)}</div></div></div>`;
      inspector = inspectorV2(null, shown.item, { trashed: dead === 'trashed' });
    } else {
      const loading = state === 'loading';
      const nooutline = state === 'nooutline';
      const thumbPages = doc === PAPER ? [1, 2, 3, 4, 5] : [40, 41, 42, 43, 44];
      // The M9 highlight is left out of the thumbnails as of the page.
      const thumbBody = doc === PAPER ? (n) => paperPageV2(n) : (n) => `<div class="pdf-page">${pageBody(n, { find: false }).replace('class="hl"', 'class=""')}</div>`;
      // Going round past the last match puts the reader on match 1, which is on page 1.
      const curPage = find === 'wrap' && doc === PAPER ? 1 : doc.page;
      const hits1 = countHits(paperPage());
      const findTotal = hits1 + countHits(paperPageV2(3, { find: true }));
      const findCurrent = find === 'wrap' ? 1 : hits1 + 1;
      sidebar = sidebarV2({ ...doc, page: curPage }, nooutline ? 'outline' : nav, { mode: loading ? 'loading' : nooutline ? 'nooutline' : 'normal', thumbPages, thumbBody });
      const toolbar = toolbarV2({ page: String(curPage), pages: String(doc.pages), zoom: `${Math.round(zoom * 100)}%`, menu: menu === 'tab' ? null : menu, find: !!find, inspectorOn, disabled: loading, history, narrow: is7b && mainW < 480 });
      let stage;
      if (loading) {
        stage = `<div class="pdf-stage"><div class="pdf-scroll" style="top:24px"><div class="pdf-page placeholder" ${ms('M7a', 'PDF 여는 중')}><div class="stage-center"><div class="loading"><span class="spinner"></span>${doc.page}쪽을 여는 중…</div></div></div></div></div>`;
      } else if (doc === PAPER && is7b && (scrollQ !== 'vertical' || spreadQ !== 'none')) {
        stage = stage7b(scrollQ, spreadQ, zoom);
      } else if (doc === PAPER) {
        const marked = !!find && find !== 'none';
        const pages =
          find === 'wrap'
            ? [paperFirst({ find: true, current: 1 }), paperPageV2(2)]
            : [paperPageV2(3, { sel: select ? (select === 'long' ? 'all' : 'one') : false, find: marked, current: findCurrent }), paperPageV2(4)];
        stage = `<div class="pdf-stage tu-stage" style="--pg-zoom:${zoom}"><div class="pdf-scroll" style="top:${is7b ? 12 : 24}px">${pages.join('')}</div>${find ? findBarV2(find, { current: findCurrent, total: findTotal }) : ''}${select ? selPopup(select) : ''}</div>`;
      } else {
        // 이미 한국어입니다: the textbook, a Korean sentence selected.
        const body42 = pageBody(42, { find: false })
          .replace('class="hl"', 'class=""')
          .replace(KO_SAME, `<span class="sel" id="sel-0">${KO_SAME}</span>`);
        stage = `<div class="pdf-stage tu-stage" style="--pg-zoom:${zoom}"><div class="pdf-scroll" style="top:24px"><div class="pdf-page" aria-label="42쪽">${body42}</div></div>${selPopup('same')}</div>`;
      }
      main = `${toolbar}<div class="reader-body">${stage}</div>`;
      inspector = inspectorV2(trKind, doc.item);
    }
    if (menu === 'zoom') overlays = zoomMenu({ m7a: true });
    else if (menu === 'view') overlays = is7b ? viewMenu7b({ open: viewQ === 'menu-scroll' ? 'scroll' : viewQ === 'menu-spread' ? 'spread' : null, scroll: scrollQ, spread: spreadQ }) : viewMenuV2();
    else if (menu === 'tab') overlays = tabMenu7b();
    else if (menu === 'direction') overlays = directionMenu();
    else if (menu === 'copy') overlays = copyMenu();

    const shell = (extra = {}) =>
      M.windowShell({ tabs, unified, tabsCls: is7b ? 'm7b' : '', sidebar: is7b && params.get('sidebar') === 'hidden' ? '' : sidebar, main, inspector: inspectorOn && !dead && state !== 'loading' ? inspector : null, overlays, ...extra });
    if (w >= 1440) return shell();
    // A narrower window on a simulated desktop (the tutor mockup's state 10 does the same).
    const notes = {
      1024: is7b
        ? '창 1024 · 사이드바 240 + 리더 464 + 항목 패널 320 — 탭 줄은 내용 열 폭(784)에서 최소 폭 120의 탭이 넘치면 가로로 스크롤하고 활성 탭을 보이게 합니다. 라이브러리 탭은 줄 맨 앞에 고정됩니다. 리더 도구 막대는 쪽 필드의 ‘/ N’을 숨겨 15pt에서도 한 줄에 듭니다'
        : '창 1024 · 사이드바 240 + 리더 464 + 항목 패널 320 — 리더 최소 440을 지켜 항목 패널이 펼쳐 있습니다. 1000 아래에서는 항목 패널이 먼저 접힙니다(창 폭에서 다시 계산, 저장하지 않음)',
      1000: '창 1000 · 사이드바 240 + 리더 440 + 항목 패널 320 — 정보가 펼쳐지는 가장 좁은 창입니다. 도구 막대는 15pt에서도 423이라 440에 들고, 480보다 좁은 리더는 쪽 필드의 ‘/ N’을 숨깁니다',
      960: '창 960(최소) · 사이드바 240 + 항목 패널 320을 두면 리더가 400이라 최소 440에 못 미쳐 항목 패널이 접혔습니다 — 도구 막대의 단추로 열면 사이드바가 접힙니다',
    };
    const win = shell({ style: `--win-w:${w}px;--win-h:${w === 960 ? 640 : 768}px` });
    return `<div class="desktop">${win}<div class="sim-note">${notes[w] ?? ''}</div></div>`;
  }

  function pdfWindow() {
    const menu = params.get('menu');
    const nav = params.get('nav') === 'outline' ? 'outline' : 'thumbs';
    const pageParam = params.get('page');
    const page = ['original', 'sepia', 'dark'].includes(pageParam) ? pageParam : M.isDark() ? 'dark' : 'original';
    document.documentElement.dataset.page = page;
    if (params.get('m') === '9a') return pdf9a();
    if (params.get('m') === '9b') return pdf9b();
    if (params.get('m') === 't1b') return pdfT1b();
    if (params.get('m') === '7a' || params.get('m') === '7b') return readerV2();

    // Transient states keep the reader toolbar (disabled); final states replace it with a title
    // row, like the unplayable-video screen (rubric 8: transient = disabled, final = hidden).
    if (state === 'loading') {
      const main = `${pdfToolbar({ find: false, disabled: true })}
        <div class="reader-body"><div class="pdf-stage"><div class="pdf-scroll" style="top:24px"><div class="pdf-page placeholder" ${ms('M7', 'PDF 여는 중')}><div class="stage-center"><div class="loading"><span class="spinner"></span>42쪽을 여는 중…</div></div></div></div></div></div>`;
      return M.windowShell({ tabs: M.standardTabs('pdf'), sidebar: pdfSidebar('thumbs', { mode: 'loading' }), main });
    }
    if (state === 'error' || state === 'missing' || state === 'locked' || state === 'trashed') {
      const doc = {
        error: { id: 'broken', title: 'Ion Channels in Excitable Membranes', meta: 'Lindqvist · 2018 · PDF' },
        missing: { id: 'missing', title: 'Calcium Signaling Revisited', meta: 'Ishikawa, Petrov · 2024 · 외부 연결' },
        locked: { id: 'locked', title: 'Receptor Tyrosine Kinases: Structure and Function', meta: 'Brennan, Osei · 2019 · PDF' },
        // The open PDF went to the trash from another window (spec 4.6): its own tab, already open.
        trashed: { id: 'pdf', title: '분자생물학 6장 · 신호 전달', meta: '한서진 외 · 2024 · PDF' },
      }[state];
      const tabs = state === 'trashed' ? M.standardTabs('pdf') : M.standardTabs(doc.id, { more: [{ id: doc.id, title: doc.title, icon: 'file-text' }] });
      const stage = {
        error: `<div class="notice" role="status" ${ms('M7', 'PDF 열기 실패(손상)')}>
            <div class="glyph">${icon('file-x', 'xl')}</div>
            <h2>이&nbsp;PDF를 열 수 없습니다</h2>
            <p>파일 내용이 손상되어 쪽을 읽을 수 없습니다. 원본&nbsp;파일은 그대로 보관됩니다. 다른&nbsp;사본이 있으면 다시 가져오세요.</p>
            <div class="file">ion-channels-excitable.pdf · 2.3 MB</div>
            <div class="actions"><div class="btn has-icon" title="⇧⌘R">${icon('folder-search')}Finder에서 보기</div><div class="btn has-icon">${icon('external-link')}기본 앱으로 열기</div></div>
          </div>`,
        locked: `<div class="notice" role="status" ${ms('M7', '암호로 보호된 PDF(암호 입력)')}>
            <div class="glyph">${icon('lock', 'xl')}</div>
            <h2>암호로 보호된 PDF입니다</h2>
            <p>암호를 입력하면 이&nbsp;탭에서 엽니다. 암호는 저장하지 않으므로 다음에 열 때 다시 묻습니다.</p>
            <div class="file">receptor-tyrosine-kinases.pdf · 5.6 MB</div>
            <div class="actions"><div class="btn primary" title="↩">암호 입력…</div><div class="btn has-icon" title="⇧⌘R">${icon('folder-search')}Finder에서 보기</div></div>
          </div>`,
        missing: `<div class="notice" role="status" ${ms('M3', '원본 없음(다시 연결)')}>
            <div class="glyph warning">${icon('link-2-off', 'xl')}</div>
            <h2>원본&nbsp;파일을 찾을 수 없습니다</h2>
            <p>외부 연결 자료입니다. 파일을 옮겼거나 이름을 바꿨다면 새&nbsp;위치를 지정하세요. 필기와&nbsp;태그는 그대로 남아 있습니다.</p>
            <div class="file mono" title="/Users/seojin/Downloads/papers/calcium-signaling.pdf">~/Downloads/papers/calcium-signaling.pdf</div>
            <div class="actions"><div class="btn primary">다시 연결…</div><div class="btn">라이브러리로 돌아가기</div></div>
          </div>`,
        // Neutral tile: the item is unavailable while it is in the trash; nothing is broken (design-spec 6 안내).
        trashed: `<div class="notice" role="status" ${ms('M6', '리더 휴지통 안내(복원·라이브러리로 돌아가기)')}>
            <div class="glyph">${icon('trash-2', 'xl')}</div>
            <h2>이&nbsp;자료는 휴지통에 있습니다</h2>
            <p>복원하면 이&nbsp;자리에서 다시 엽니다.</p>
            <div class="actions"><div class="btn primary" title="↩">복원</div><div class="btn">라이브러리로 돌아가기</div></div>
          </div>`,
      }[state];
      const main = `<div class="reader-toolbar"><span class="t-headline ellipsis media-title">${esc(doc.title)}</span><span class="c-tertiary t-footnote ellipsis">${doc.meta}</span></div>
        <div class="reader-body"><div class="pdf-stage"><div class="stage-center">${stage}</div></div></div>`;
      const sidebar =
        state === 'locked'
          ? `<div class="pane-empty top" ${ms('M7', '쪽 없음')}>${icon('lock')}<div class="pe-title">암호를 입력하면 쪽이 보입니다</div></div>`
          : state === 'trashed'
            ? `<div class="pane-empty top" ${ms('M7', '쪽 없음(휴지통)')}>${icon('trash-2')}<div class="pe-title">복원하면 쪽이 보입니다</div></div>`
            : `<div class="pane-empty top" ${ms('M7', '쪽 없음')}>${icon('file-x')}<div class="pe-title">표시할 쪽이 없습니다</div></div>`;
      return M.windowShell({ tabs, sidebar, main });
    }

    if (state === 'nooutline') {
      const main = `${pdfToolbar({ find: false, page: '1', pages: '14' })}
        <div class="reader-body"><div class="pdf-stage"><div class="pdf-scroll" style="top:24px">${paperPage()}</div></div></div>`;
      return M.windowShell({ tabs: M.standardTabs('paper'), sidebar: pdfSidebar('outline', { mode: 'nooutline' }), main });
    }

    // The find bar is open in every state except when the view menu covers it; closing it clears the matches.
    const find = menu !== 'view';
    const main = `${pdfToolbar({ menu, find })}
      <div class="reader-body"><div class="pdf-stage">${pdfPages({ find })}${find ? findBar() : ''}</div></div>
      ${menu === 'zoom' ? zoomMenu() : ''}${menu === 'view' ? viewMenu() : ''}`;
    return M.windowShell({ tabs: M.standardTabs('pdf'), sidebar: pdfSidebar(nav), main });
  }

  // ── Video reader ───────────────────────────────────────────────────────────
  function lectureSlide() {
    const dots = (x, y, n, r, color, cols) =>
      Array.from({ length: n }, (_, k) => `<circle cx="${x + (k % cols) * (r * 2 + 6)}" cy="${y + Math.floor(k / cols) * (r * 2 + 6)}" r="${r}" fill="${color}"/>`).join('');
    return `<svg viewBox="0 0 1600 900" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" font-family="Pretendard Variable, sans-serif" role="img" aria-label="강의 슬라이드">
      <rect width="1600" height="900" fill="#f7f7f3"/>
      <rect x="0" y="0" width="1600" height="12" fill="#2a6f6b"/>
      <text x="96" y="132" font-size="58" font-weight="700" fill="#1f2a30">cAMP 경로: 단계마다 커지는 신호</text>
      <text x="96" y="186" font-size="28" fill="#5d6a70">수용체 하나가 수천 개의 표적 단백질을 움직이는 원리</text>
      <rect x="96" y="300" width="1408" height="56" rx="8" fill="#e9dfc7"/>
      <text x="1490" y="337" text-anchor="end" font-size="22" fill="#8a7a55">세포막</text>
      <rect x="196" y="252" width="44" height="152" rx="18" fill="#6b5ca5"/>
      <circle cx="218" cy="228" r="22" fill="#e0a458"/>
      <text x="218" y="460" text-anchor="middle" font-size="26" font-weight="600" fill="#1f2a30">수용체</text>
      <text x="218" y="494" text-anchor="middle" font-size="22" fill="#5d6a70">1개</text>
      <path d="M262 390 C330 420 360 420 420 410" stroke="#1f2a30" stroke-width="3" fill="none"/>
      <path d="M420 410 l-16 -10 l2 18 z" fill="#1f2a30"/>
      ${dots(440, 380, 6, 15, '#d9822b', 3)}
      <text x="490" y="500" text-anchor="middle" font-size="26" font-weight="600" fill="#1f2a30">G 단백질</text>
      <text x="490" y="534" text-anchor="middle" font-size="22" fill="#5d6a70">수백 개</text>
      <path d="M560 400 C620 410 660 410 712 400" stroke="#1f2a30" stroke-width="5" fill="none"/>
      <path d="M716 399 l-18 -12 l2 22 z" fill="#1f2a30"/>
      ${dots(736, 376, 6, 15, '#2f7fb6', 3)}
      <text x="786" y="500" text-anchor="middle" font-size="26" font-weight="600" fill="#1f2a30">고리화효소</text>
      <text x="786" y="534" text-anchor="middle" font-size="22" fill="#5d6a70">수백 개</text>
      <path d="M856 400 C920 420 960 430 1010 440" stroke="#1f2a30" stroke-width="8" fill="none"/>
      <path d="M1016 441 l-22 -14 l0 26 z" fill="#1f2a30"/>
      ${dots(1036, 410, 40, 6, '#2a9d8f', 10)}
      <text x="1140" y="560" text-anchor="middle" font-size="26" font-weight="600" fill="#1f2a30">cAMP</text>
      <text x="1140" y="594" text-anchor="middle" font-size="22" fill="#5d6a70">수천 개 이상</text>
      <rect x="96" y="680" width="1408" height="120" rx="14" fill="#ffffff" stroke="#d9d6cc"/>
      <text x="136" y="732" font-size="28" font-weight="600" fill="#2a6f6b">증폭 배율 ≈ 각 단계 배율의 곱</text>
      <text x="136" y="774" font-size="24" fill="#5d6a70">100 (G 단백질) × 100 (cAMP) = 10,000배</text>
      <text x="96" y="864" font-size="20" fill="#8d979b">분자생물학 · 강의 04 · 윤재하</text>
      <text x="1504" y="864" text-anchor="end" font-size="20" fill="#8d979b">17</text>
    </svg>`;
  }

  /** Opening slide of lecture 05 (used where the lecture has not been played yet). */
  function titleSlide(lecture = null) {
    return `<svg viewBox="0 0 1600 900" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" font-family="Pretendard Variable, sans-serif" role="img" aria-label="강의 첫 슬라이드">
      <rect width="1600" height="900" fill="#1f3b3a"/>
      <rect x="96" y="360" width="80" height="8" fill="#7fd1c9"/>
      <text x="96" y="460" font-size="84" font-weight="700" fill="#ffffff">${lecture ? '세포 신호' : '2차 전령'}</text>
      <text x="96" y="530" font-size="32" fill="#b9d3d0">cAMP · 칼슘 · IP₃ — 신호를 세포 안으로 퍼뜨리는 분자들</text>
      <text x="96" y="800" font-size="24" fill="#8fb1ad">분자생물학 · ${lecture ?? '강의 05'} · 윤재하</text>
    </svg>`;
  }

  function videoSidebar(mode = 'normal') {
    const head = `<div class="reader-nav-head">
        <div class="segmented fill" ${ms('M8', '대본 칸')}><span class="seg is-on">대본</span><span class="seg" ${ms('M9', '시간 메모 칸')}>시간 메모</span></div>
      </div>`;
    if (mode === 'nosubs') {
      return `${head}<div class="pane-empty top" ${ms('M8', '자막 없음')}>
        ${icon('captions-off')}
        <div class="pe-title">자막이 없습니다</div>
        <div class="pe-text">SRT나 VTT 자막 파일을 추가하면 대본이 여기에 표시되고, 문장을 눌러 그&nbsp;시간으로 이동할 수 있습니다.</div>
        <div class="btn">자막 파일 추가…</div>
      </div>`;
    }
    const query = mode === 'nomatch' ? '칼슘 펌프' : '증폭';
    const field = `<div class="nav-search" ${ms('M8', '대본 검색')}><div class="field small">${icon('search', 'sm')}<span class="value">${query}</span><span class="spacer"></span><span class="c-tertiary num">${mode === 'nomatch' ? '0개' : '2개'}</span></div></div>`;
    if (mode === 'nomatch') {
      return `${head}${field}<div class="pane-empty top" ${ms('M8', '대본 검색 결과 없음')}>
        ${icon('search-x')}
        <div class="pe-title">‘칼슘 펌프’가 나오는 문장이 없습니다</div>
        <div class="pe-text">자막 파일의 글자에서만 찾습니다. 다른&nbsp;낱말로 찾아보세요.</div>
      </div>`;
    }
    const currentIndex = D.cues.findIndex((c) => c[2] === 'current');
    // "Follow current position" keeps the current cue in the upper third: start a few cues earlier.
    const first = Math.max(0, currentIndex - 3);
    const cues = D.cues
      .slice(first)
      .map(([ts, tx, st], j) => {
        const i = j + first;
        const cur = st === 'current';
        const past = !cur && i < currentIndex;
        const text = esc(tx).replace('증폭', '<mark>증폭</mark>');
        return `<div class="cue ${cur ? 'is-current' : ''} ${past ? 'is-past' : ''}"><span class="ts">${ts}</span><span class="tx">${text}</span></div>`;
      })
      .join('');
    return `${head}${field}
      <div class="transcript" ${ms('M8', '대본 목록')}>${cues}</div>
      <div class="transcript-foot" ${ms('M8', '현재 위치 따라가기')}><span class="switch is-on"></span><span>현재 위치 따라가기</span></div>`;
  }

  function videoControls({ played = 35.2, time = '18:20', total = '52:10', memos = true, captions = true } = {}) {
    const marks = memos
      ? `<span class="memo-marks" ${ms('M9', '메모 점')}>${D.memos.map((m) => `<span class="memo-mark" style="left:${m.at * 100}%;background:${tagHex(m.color)}"></span>`).join('')}</span>`
      : '';
    return `<div class="video-controls" ${ms('M8', '재생 컨트롤(±10초·속도·자막·음량·전체 화면)')}>
      <div class="scrubber"><div class="track"><span class="buffered" style="width:${played ? 58 : 6}%"></span><span class="played" style="width:${played}%"></span>${marks}<span class="knob" style="left:${played}%"></span></div></div>
      <div class="control-row">
        <span class="icon-btn" title="10초 뒤로 J">${icon('rotate-ccw')}</span>
        <span class="icon-btn" title="재생 K / 스페이스" style="color:var(--text-primary)">${icon('play', 'lg')}</span>
        <span class="icon-btn" title="10초 앞으로 L">${icon('rotate-cw')}</span>
        <span class="time"><b>${time}</b> / ${total}</span>
        <span class="spacer"></span>
        <span class="speed-btn" title="재생 속도 ⇧, ⇧.">1.25×</span>
        <span class="icon-btn ${captions ? 'is-on' : 'is-disabled'}" title="${captions ? '자막 켜기/끄기 C' : '자막 없음'}">${icon('captions')}</span>
        <div class="volume"><span class="icon-btn" title="음소거 M">${icon('volume-2')}</span><span class="vtrack"><i></i></span></div>
        <span class="icon-btn" title="전체 화면 F">${icon('maximize')}</span>
      </div>
    </div>`;
  }

  function videoMain({ codec = false, mode = 'normal' } = {}) {
    const nosubs = mode === 'nosubs';
    const title = codec ? '수용체 탈감작 세미나 녹화' : nosubs ? '강의 05 · 2차 전령' : '강의 04 · 세포 신호';
    const meta = codec ? '정민호 · 외부 연결' : nosubs ? '윤재하 · 2025 · 47분' : '윤재하 · 2025 · 52분';
    const head = `<div class="reader-toolbar">
      <span class="t-headline ellipsis media-title">${title}</span>
      <span class="c-tertiary t-footnote ellipsis">${meta}</span>
      <span class="spacer"></span>
      ${codec ? '' : `<span class="btn small plain has-icon has-menu" title="자막: 한국어 · 끄기 · 자막 파일 추가…" ${ms('M8', '자막 메뉴')}>${icon(nosubs ? 'captions-off' : 'captions', 'sm')}${nosubs ? '자막 없음' : '한국어'}${icon('chevron-down', 'xs')}</span>
      <span class="btn small plain has-icon" title="현재 시간에 메모 ⇧⌘M" ${ms('M9', '시간 메모 단추')}>${icon('message-square-plus', 'sm')}시간 메모</span>`}
    </div>`;
    if (codec) {
      return `${head}<div class="video-stage">
        <div class="codec-notice" role="status" ${ms('M3', '재생 불가 안내(Finder에서 보기·기본 앱으로 열기)')}>
          <div class="glyph">${icon('video-off', 'xl')}</div>
          <h2>이&nbsp;동영상은 재생할 수 없습니다</h2>
          <p>Learn의 재생 엔진이 이&nbsp;파일의 형식을 지원하지 않습니다. MP4(H.264/AAC)&#8288;로 변환한 파일을 가져오면 재생할 수 있습니다. 원본&nbsp;파일은 그대로 보관됩니다.</p>
          <div class="file">seminar-0915.avi · 1.3 GB</div>
          <div class="actions"><div class="btn has-icon" title="⇧⌘R">${icon('folder-search')}Finder에서 보기</div><div class="btn has-icon">${icon('external-link')}기본 앱으로 열기</div></div>
        </div>
      </div>`;
    }
    if (nosubs) {
      return `${head}<div class="video-stage"><div class="video-frame">${titleSlide()}</div></div>${videoControls({ played: 0, time: '0:00', total: '47:32', memos: false, captions: false })}`;
    }
    return `${head}<div class="video-stage"><div class="video-frame">${lectureSlide()}<div class="subtitle" ${ms('M8', '자막 오버레이')}>그래서 이 단계에서 신호가 수백 배로 증폭됩니다.</div></div></div>${videoControls()}`;
  }

  // ── M8a: the video reader v2 (docs/superpowers/specs/2026-11-23-m8a-video-subtitles-design.md §6, §7) ─────────────────
  // The toolbar holds only 자막 ▾ (the title is in the tab since M7b); the sidebar is the 대본 pane without the
  // [대본 | 시간 메모] segment and the stage has no 시간 메모 button (both M9). Scene parameters are listed at the top of this file.
  const NB = ' ';
  const toSec = (t) => t.split(':').reduce((a, n) => a * 60 + Number(n), 0);
  const CTL_H = 69; // the controls bar's height in the mockup (16 scrubber + 32 row + paddings + the line)

  /** All the scene's choices, read once. */
  function video8aOpts() {
    const q = (k) => params.get(k);
    const st = q('state');
    const removed = q('toast') === 'removed';
    const track = q('track') === 'en' || q('toast') === 'attached' || removed ? 'en' : 'ko';
    const match = st === 'match';
    const nosubs = st === 'nosubs' || q('tracks') === '0' || q('empty') === 'nosubs' || q('notice') === 'nosubs' || q('chip') === 'failed'; // M8b: the tutor scenes without subtitles
    const opening = st === 'opening';
    const toast = q('toast');
    return {
      st,
      track,
      match,
      nosubs,
      captionsOff: q('captions') === 'off',
      wrap: q('wrap') === '1',
      paused: q('play') === 'paused' || opening || nosubs,
      hover: q('hover'),
      drag: q('drag') === '1',
      speed: q('speed') === '1.25' || q('menu') === 'speed' ? '1.25×' : '1×',
      muted: q('muted') === '1',
      two: q('sub') === 'two',
      full: q('full') === '1',
      idle: q('idle') === '1',
      w: Number(q('w')) || (q('stage') === '440' ? 680 : q('stage') === '360' ? 600 : 1440),
      sidebarW: Number(q('sidebar')) || 0,
      menu: q('menu'),
      toast,
      toastAt: q('toastAt') === 'controls' ? 'controls' : 'stage-top',
      drop: q('drop') === 'subs',
      follow: q('follow') !== 'off',
      cursor: q('cursor') === '1',
      long: q('cue') === 'long' || q('cue') === 'longer',
      longer: q('cue') === 'longer',
      jumped: q('jumped') === '1',
      volume: q('volume'),
      tip: q('tip'),
      focus: q('focus'),
      slow: q('slow') === '1',
      total: nosubs ? '47:32' : '52:10',
      at: q('at') || (q('jumped') === '1' ? '0:12' : match ? '19:34' : nosubs ? '0:00' : '18:20'),
      // M8b: the audio reader (`media=audio`) and the time reader's own shape (the 대본·세션 head, the right panel's toggle).
      audio: q('media') === 'audio',
      b: q('m') === '8b' || q('m') === 't1b',
      t1: q('m') === 't1b',
      marks: q('marks'),
    };
  }

  /**
   * The cue list of the track on, with the cues on screen at the playhead (a cue is on while start ≤ time < end; the end is the
   * next cue's start, except that in the two-lines scene the 18:14 cue runs on to 18:26). Spec 7.2: every cue on screen is a
   * current cue; only the cues whose end has passed are "past".
   */
  function cueList8a(o) {
    let list = o.track === 'en' ? D.cuesEn : o.b ? D.cues8b : D.cues8a;
    if (o.long && o.track === 'ko') list = list.map((c) => (c[0] === D.cueLong[0] ? D.cueLong : c));
    const at = toSec(o.at);
    const ends = list.map((c, i) => (o.two && c[0] === '18:14' ? toSec('18:26') : i + 1 < list.length ? toSec(list[i + 1][0]) : toSec(c[0]) + 10));
    const active = list.map((c, i) => (toSec(c[0]) <= at && at < ends[i] ? i : -1)).filter((i) => i >= 0);
    return { list, ends, active, at };
  }

  function videoSidebar8a(o) {
    // M8b (spec 6.2): the head is the [대본 | 세션] segment (the PDF's sidebar head, the same part and height 28).
    const nav = o.b ? timeNav8b(o) : 'transcript';
    const head = o.b
      ? `<div class="reader-nav-head"><div class="segmented fill ${o.st === 'opening' ? 'is-disabled' : ''}" role="tablist" aria-label="대본·세션" ${ms('M8b', '대본·세션 전환(대본 보기 ⌥⌘3 · 세션 보기 ⌥⌘5)')}><span class="seg ${nav === 'transcript' ? 'is-on' : ''}" id="seg-transcript" role="tab" title="대본 보기 ⌥⌘3">대본</span><span class="seg ${nav === 'sessions' ? 'is-on' : ''}" id="seg-sessions" role="tab" title="세션 보기 ⌥⌘5">세션</span></div></div>`
      : `<div class="reader-nav-head"><div class="nav-title" ${ms('M8a', '대본 머리')}>대본</div></div>`;
    if (o.b && nav === 'sessions') return `${head}${timeSessions8b(o)}`;
    if (o.st === 'unplayable') {
      return `<div class="pane-empty top" ${ms('M8a', '표시할 대본 없음(재생 불가·원본 없음·열기 실패)')}>${icon(o.audio ? 'volume-off' : 'video-off')}<div class="pe-title">표시할 대본이 없습니다</div></div>`;
    }
    if (o.st === 'opening') {
      const ph = Array.from({ length: 7 }, () => `<div class="cue ph"><span class="ts"></span><span class="tx"></span></div>`).join('');
      return `${head}<div class="nav-search is-disabled" ${ms('M8a', '대본 검색(여는 중은 비활성)')}><div class="field small is-disabled">${icon('search', 'sm')}<span class="placeholder">대본에서 찾기</span></div></div>
        <div class="transcript is-placeholder" aria-busy="true" ${ms('M8a', '대본 자리 상자(여는 중)')}>${ph}</div>
        <div class="transcript-foot is-disabled" ${ms('M8a', '현재 위치 따라가기(여는 중은 비활성)')}><span class="switch is-on"></span><span>현재${NB}위치${NB}따라가기</span></div>`;
    }
    if (o.nosubs) {
      return `${head}<div class="pane-empty top" ${ms('M8a', '자막 없음 빈 상태')}>
        ${icon('captions-off')}
        <div class="pe-title">자막이 없습니다</div>
        <div class="pe-text">SRT나 VTT 자막${NB}파일을 추가하면 대본이 여기에 표시되고, 문장을 눌러 그${NB}시간으로 이동할 수 있습니다.</div>
        <div class="btn">자막${NB}파일 추가…</div>
      </div>${o.t1 ? attachCuesBar(o) : ''}`;
    }
    const query = o.match || o.st === 'nomatch' ? '칼슘 펌프' : '';
    const count = o.st === 'nomatch' ? '0개' : o.wrap ? `처음부터${NB}· 1 / 2` : '2개';
    const clear = `<span title="검색어 지우기 esc">${icon('circle-x', 'sm')}</span>`;
    const field = query
      ? `<div class="nav-search" ${ms('M8a', '대본 검색')}><div class="field small is-focus">${icon('search', 'sm')}<span class="value">${query}</span><span class="caret"></span><span class="spacer"></span><span class="${o.wrap ? 'c-secondary' : 'c-tertiary'} num">${count}</span>${clear}</div></div>`
      : `<div class="nav-search" ${ms('M8a', '대본 검색')}><div class="field small">${icon('search', 'sm')}<span class="placeholder">대본에서 찾기</span></div></div>`;
    if (o.st === 'nomatch') {
      return `${head}${field}<div class="pane-empty top" ${ms('M8a', '대본 검색 결과 없음')}>
        ${icon('search-x')}
        <div class="pe-title">‘칼슘 펌프’⁠가 나오는 문장이 없습니다</div>
        <div class="pe-text">자막${NB}파일의 글자에서만 찾습니다. 다른${NB}낱말로 찾아보세요.</div>
      </div>`;
    }
    const { list, ends, active, at } = cueList8a(o);
    const idx = active.length ? active[0] : 0;
    // Following keeps the first current cue in the upper third (a few cues above it); unfollowed, the user has scrolled it lower.
    const first = o.follow ? Math.max(0, idx - 3) : Math.max(0, idx - 7);
    const cursorAt = o.cursor ? active[active.length - 1] + 3 : -1;
    const rows = list
      .slice(first)
      .map(([ts, tx], j) => {
        const i = j + first;
        const cur = active.includes(i);
        const past = !cur && ends[i] <= at;
        let text = esc(tx);
        if (o.match) text = text.replace(/칼슘 펌프/g, (m) => `<mark class="${i === idx ? 'is-current' : ''}">${m}</mark>`);
        const marked = o.t1 && o.marks === 'range' && MARKED_CUES.includes(ts);
        return `<div class="cue ${cur ? 'is-current' : ''} ${past ? 'is-past' : ''} ${i === cursorAt ? 'is-cursor' : ''} ${marked ? 'is-marked' : ''}" role="option" ${marked ? 'aria-selected="true"' : ''}><span class="ts">${ts}</span><span class="tx">${text}</span></div>`;
      })
      .join('');
    return `${head}${field}
      <div class="transcript" role="listbox" aria-label="대본" ${o.t1 ? 'aria-multiselectable="true"' : ''} ${ms('M8a', '대본 목록')}>${rows}</div>
      ${o.t1 ? attachCuesBar(o) : ''}<div class="transcript-foot" ${ms('M8a', '현재 위치 따라가기 스위치')}><span class="switch ${o.follow ? 'is-on' : ''}"></span><span>현재${NB}위치${NB}따라가기</span></div>`;
  }

  /** The scrubber, the row of 32 and — when the volume bar is folded — its hover pop-up. */
  function videoControls8a(o, { disabled = false, folded = false } = {}) {
    const total = toSec(o.total);
    const sec = toSec(o.at);
    const played = Math.round((sec / total) * 1000) / 10;
    const hoverAt = o.hover === 'far' ? 62 : played;
    const hoverTime = o.hover === 'far' ? '32:20' : o.at;
    const scrubFocus = o.focus === 'scrubber';
    const sc = `${o.hover || o.drag || scrubFocus ? ' is-hover' : ''}${o.drag ? ' is-dragging' : ''}${scrubFocus ? ' is-focus' : ''}`;
    const bubble = o.hover || o.drag || scrubFocus ? `<span class="hover-time" style="left:${scrubFocus ? played : hoverAt}%">${scrubFocus ? o.at : hoverTime}</span>` : '';
    const pointer = o.hover && !o.drag ? `<span class="hover-pos" style="left:${hoverAt}%"></span>` : '';
    const dis = disabled ? 'is-disabled' : '';
    const caps = o.nosubs ? 'none' : o.captionsOff ? 'off' : 'on';
    const capsTitle = caps === 'none' ? '자막 없음' : caps === 'off' ? '자막 켜기 C' : '자막 끄기 C';
    const volIcon = o.muted ? 'volume-x' : 'volume-2';
    const volTitle = o.muted ? '음소거 해제 M' : '음소거 M';
    const speedPressed = o.menu === 'speed' ? 'is-pressed' : '';
    const volPop = folded && o.volume === 'hover' ? `<span class="vol-pop" role="presentation"><span class="vtrack"><i style="inset:0 ${o.muted ? 100 : 30}% 0 0"></i></span></span>` : '';
    const tips =
      (o.tip === 'play' ? tip('play-btn', o.paused ? '재생' : '일시정지', 'K · 스페이스', { place: 'above' }) : '') +
      // The reason takes the shortcut's place on one line (design-spec 6); the name is what pressing would do.
      (o.tip === 'captions' ? `<span class="tooltip" data-anchor="caps-btn" data-place="above" role="tooltip">자막 켜기<span class="why">자막 없음</span></span>` : '');
    const buffered = sec < 120 ? 6 : Math.max(58, played + 8);
    return `<div class="video-controls ${dis}" ${ms('M8a', '재생 컨트롤(±10초·재생·시간·속도·자막·음량·전체 화면)')}>
      <div class="scrubber${sc}" role="slider" aria-label="재생 위치" aria-valuetext="${o.at} / ${o.total}">
        <div class="track"><span class="buffered" style="width:${buffered}%"></span><span class="played" style="width:${played}%"></span><span class="knob" style="left:${played}%"></span></div>
        ${pointer}${bubble}
      </div>
      <div class="control-row">
        <span class="icon-btn" title="10초 뒤로 J">${icon('rotate-ccw')}</span>
        <span class="icon-btn ${o.focus === 'controls' ? 'is-focus' : ''}" id="play-btn" title="${o.paused ? '재생 K · 스페이스' : '일시정지 K · 스페이스'}" style="color:var(--text-primary)">${icon(o.paused ? 'play' : 'pause', 'lg')}</span>
        <span class="icon-btn" title="10초 앞으로 L">${icon('rotate-cw')}</span>
        <span class="time"><b>${o.at}</b> / ${o.total}</span>
        <span class="spacer"></span>
        <span class="speed-btn ${speedPressed}" id="speed-btn" title="재생 속도 ⇧, ⇧." aria-haspopup="menu">${o.speed}</span>
        <span class="icon-btn ${caps === 'on' ? 'is-on' : caps === 'none' ? 'is-disabled' : ''}" id="caps-btn" title="${capsTitle}">${icon(caps === 'on' ? 'captions' : 'captions-off')}</span>
        <div class="volume ${folded ? 'is-folded' : ''}" id="vol-group"><span class="icon-btn ${folded && o.volume === 'hover' ? 'is-hover' : ''}" id="vol-btn" title="${volTitle}">${icon(volIcon)}</span>${folded ? '' : `<span class="vtrack"><i style="inset:0 ${o.muted ? 100 : 30}% 0 0"></i></span>`}${volPop}</div>
        ${o.audio ? '' : `<span class="icon-btn" title="${o.full ? '전체 화면 끝내기 F' : '전체 화면으로 보기 F'}">${icon(o.full ? 'minimize' : 'maximize')}</span>`}
      </div>
      ${tips}
    </div>`;
  }

  /**
   * The video box with its subtitle: the cues on screen at the playhead, in order of start (up to three; one line each).
   * `lift`: a toast stands over the controls' right side — the subtitle rises above it (the owner's alternative to a toast
   * in the stage's top right).
   */
  function videoStage8a(o, { lift = 0, lb = 0, extra = '' } = {}) {
    if (o.st === 'opening') {
      const slow = o.slow ? `<div class="stage-center"><div class="loading on-stage"><span class="spinner"></span>여는 중…</div></div>` : '';
      return `<div class="video-stage is-opening" aria-busy="true" ${ms('M8a', '여는 중(첫 프레임 전의 어두운 무대, 300ms를 넘으면 스피너)')}>${slow}</div>`;
    }
    const lines = [];
    if (!o.nosubs && !o.captionsOff) {
      const { list, active } = cueList8a(o);
      for (const i of active.slice(-3)) lines.push(list[i][1]);
    }
    const slide = o.jumped ? titleSlide('강의 04') : o.nosubs ? titleSlide() : lectureSlide();
    const style = lift ? `style="--lift:${lift}px;--lb:${lb}px"` : '';
    const sub = lines.length ? `<div class="subtitle ${lift ? 'is-lifted' : ''}" ${style} ${ms('M8a', '자막 오버레이(영상 높이 × 3.1%, 줄 높이 1.45)')}>${lines.map((l) => `<div class="sub-line">${esc(l)}</div>`).join('')}</div>` : '';
    return `<div class="video-stage ${o.focus === 'stage' ? 'is-focus' : ''}" tabindex="0" aria-label="강의 04 · 세포 신호" ${extra}><div class="video-frame">${slide}${sub}</div></div>`;
  }

  function codecStage8a() {
    return `<div class="video-stage"><div class="stage-center"><div class="codec-notice" role="status" ${ms('M8a', '재생 불가 안내(.stage-center 안, 단추 줄바꿈 허용)')}>
        <div class="glyph">${icon('video-off', 'xl')}</div>
        <h2>이${NB}동영상은 재생할 수 없습니다</h2>
        <p>Learn의 재생 엔진이 이${NB}파일의 형식을 지원하지 않습니다. MP4(H.264/AAC)&#8288;로 변환한 파일을 가져오면 재생할 수 있습니다. 원본${NB}파일은 그대로 보관됩니다.</p>
        <div class="file">seminar-0915.avi · 1.3${NB}GB</div>
        <div class="actions"><div class="btn has-icon" title="⇧⌘R">${icon('folder-search')}Finder에서 보기</div><div class="btn has-icon">${icon('external-link')}기본 앱으로 열기</div></div>
      </div></div></div>`;
  }

  function subtitleMenu8a(o) {
    const off = o.captionsOff;
    const items = o.nosubs
      ? mi(`자막${NB}파일 추가…`)
      : `${mi('한국어', { check: o.track === 'ko' && !off })}${mi('영어', { check: o.track === 'en' && !off })}${mi('끄기', { check: off, shortcut: 'C' })}
         <div class="msep"></div>${mi(`자막${NB}파일 추가…`)}<div class="msep"></div>${mi('이 자막 제거', { disabled: off })}`;
    return `<div class="menu" data-anchor="sub-btn" data-align="end" style="width:232px" role="menu" aria-label="자막" ${ms('M8a', '자막 메뉴(트랙 · 끄기 · 파일 추가 · 제거)')}>${items}</div>`;
  }

  function speedMenu8a() {
    const rows = ['0.5×', '0.75×', '1×', '1.25×', '1.5×', '1.75×', '2×'];
    return `<div class="menu menu-narrow" data-anchor="speed-btn" data-place="above" style="width:112px" role="menu" aria-label="재생 속도" ${ms('M8a', '속도 메뉴(0.5× … 2×)')}>${rows.map((r) => mi(r, { check: r === '1.25×' })).join('')}</div>`;
  }

  const dropSubs8a = (noun = '동영상') => `<div class="drop-overlay in-reader after-sidebar" role="dialog" aria-label="자막 놓기" ${ms('M8a', '영상 탭 끌어 놓기 오버레이')}>
      <div class="frame"></div>
      <div class="drop-panel">
        <div class="glyph">${icon('captions', 'xl')}</div>
        <h1>자막으로 붙이기</h1>
        <div class="files">SRT${NB}· VTT 파일을 이${NB}${noun}에 붙입니다</div>
      </div>
    </div>`;

  /** A failure toast row (the app's `failureBody`): the file name, cut first when the row is too long, and its cause. */
  const failRow = (name, cause, wrap = false) => `<span class="t-fail ${wrap ? 'is-wrap' : ''}"><span class="n ellipsis">${esc(name)}</span><span class="c">${esc(cause)}</span></span>`;
  const closeBtn = `<div class="icon-btn sm" title="닫기">${icon('x', 'sm')}</div>`;

  /** The reader's toasts. `at`: where the owner is asked to choose — over the controls' right side, or the stage's top right. */
  function toast8a(kind, at) {
    const body = {
      attached: resultToast({ title: '자막 1개를 붙였습니다' }),
      duplicate: resultToast({ ic: 'info', tone: 'c-secondary', title: '이미 붙어 있는 자막입니다' }),
      'attach-failed': resultToast({
        ic: 'circle-alert',
        tone: 'c-danger',
        title: '자막 2개를 붙이지 못했습니다',
        body: `${failRow('lecture04.ja.srt', '글자 인코딩을 알아볼 수 없습니다')}${failRow('week05.vtt', '자막 문장을 찾지 못했습니다')}<span class="t-next">UTF-8로 저장한 뒤 다시 붙이세요. SRT${NB}· VTT 형식인지도 확인하세요.</span>`,
        action: closeBtn,
      }),
      removed: resultToast({ title: '‘한국어’ 자막을 제거했습니다', action: '<div class="btn small plain accent">실행 취소</div>' }),
    }[kind];
    return body ? `<div class="toasts at-${at}" role="status" ${ms('M8a', '자막 토스트(자리는 소유자 결정 대기)')}>${body}</div>` : '';
  }

  function videoWindow8a() {
    const o = video8aOpts();
    const final = o.st === 'unplayable';
    const opening = o.st === 'opening';
    const title = final ? '수용체 탈감작 세미나 녹화' : o.nosubs ? '강의 05 · 2차 전령' : '강의 04 · 세포 신호';
    const trackName = o.track === 'en' ? '영어' : '한국어';
    // The button names the track on; off says 자막 끔; with no track it says so (spec 6.5).
    const subBtn = o.nosubs ? { ic: 'captions-off', label: '자막 없음' } : o.captionsOff ? { ic: 'captions-off', label: '자막 끔' } : { ic: 'captions', label: trackName };
    const subDis = opening ? 'is-disabled' : '';
    const toolbar = final
      ? ''
      : `<div class="reader-toolbar" role="toolbar" aria-label="동영상 도구">
          <span class="spacer"></span>
          <span class="btn small plain has-icon has-menu ${o.menu === 'subtitles' ? 'is-pressed' : ''} ${subDis}" id="sub-btn" title="자막" aria-haspopup="menu" ${ms('M8a', '자막 ▾ 단추(도구 막대의 유일한 단추)')}>${icon(subBtn.ic, 'sm')}${subBtn.label}${icon('chevron-down', 'xs')}</span>
        </div>`;
    const narrow = o.volume === 'hover';
    const controls = final ? '' : videoControls8a(o, { disabled: opening, folded: narrow });
    // Toast beside the subtitle: over the controls the subtitle must rise above it (heights as drawn: 46 / 50 / 108).
    const toastH = { attached: 46, duplicate: 46, removed: 50, 'attach-failed': 112 }[o.toast] || 0;
    const stageH = 900 - 44 - 44 - CTL_H;
    const lb = Math.max(0, Math.round((stageH - (1200 * 9) / 16) / 2));
    const lift = o.toast && o.toastAt === 'controls' && o.w >= 1440 ? toastH + 16 + 8 : 0;
    const stage = final ? codecStage8a() : videoStage8a(o, { lift, lb });
    let overlays = '';
    if (o.menu === 'subtitles') overlays = subtitleMenu8a(o);
    else if (o.menu === 'speed') overlays = speedMenu8a();
    else if (o.drop) overlays = dropSubs8a();
    else if (o.toast) overlays = toast8a(o.toast, o.toastAt);
    const main = `${toolbar}${stage}${controls}`;
    if (o.full) {
      // 무대 모드: no tab strip, sidebar or toolbar; the stage fills the window and the video box stays put. The controls lie over
      // its bottom as a fixed dark bar with a scrim (the subtitle stands above it while it shows) and hide when idle.
      const vh = Math.min(window.innerHeight, (window.innerWidth * 9) / 16);
      const letterbox = Math.round((window.innerHeight - vh) / 2);
      return `<div class="stage-window ${o.idle ? 'is-idle' : ''}" style="--ctl-h:${CTL_H}px;--lb:${letterbox}px" ${ms('M8a', '영상 전체 화면(무대 모드)')}>${videoStage8a(o)}${o.idle ? '' : videoControls8a(o)}</div>`;
    }
    const tabs = [
      { id: 'library', title: '라이브러리', icon: 'library-big', home: true },
      { id: 'v', title, icon: 'clapperboard', active: true },
      { id: 'pdf', title: '분자생물학 6장 · 신호 전달', icon: 'file-text' },
    ];
    const sidebarStyle = o.sidebarW ? `--sidebar-w:${o.sidebarW}px;` : '';
    const sbw = o.sidebarW || 240;
    const note = o.toast && o.toastAt
      ? `소유자 결정 — 토스트 자리: ${o.toastAt === 'controls' ? '컨트롤 위 오른쪽(아래 16, 자막이 토스트 위로 비킴)' : '무대 오른쪽 위(추천 · 자막도 컨트롤도 없는 자리)'}`
      : o.volume === 'hover'
        ? `창 ${o.w} · 리더 ${o.w - sbw} — 이${NB}폭에서는 접히지 않습니다. 컨트롤 줄이 넘칠 때(큰 글자 설정)나 리더가 560보다 좁을 때만 접는 보호 장치라, 접힌 모양과 호버 모양을 보이려고 접어서 그렸습니다`
        : `창 ${o.w} · 사이드바 ${sbw} + 리더 ${o.w - sbw}${o.st === 'unplayable' && o.w < 1000 ? ` — 안내 글과 단추 둘이 이${NB}폭에서도 잘리지 않습니다(창 최소 960에는 못 미치는 폭을 보이려고 그렸습니다)` : ''}`;
    const noteCls = 'sim-note';
    const shell = (extra = {}) => M.windowShell({ tabs, tabsCls: 'm7b', sidebar: videoSidebar8a(o), main, overlays, ...extra });
    if (o.w >= 1440) return o.toast ? shell({ above: `<div class="${noteCls}">${note}</div>` }) : shell();
    const h = o.w === 960 || o.w < 700 ? 640 : 768;
    return `<div class="desktop">${shell({ style: `${sidebarStyle}--win-w:${o.w}px;--win-h:${h}px` })}<div class="${noteCls}">${note}</div></div>`;
  }

  function videoWindow({ codec = false } = {}) {
    if (params.get('m') === '9a' && !codec) return time9a();
    if (params.get('m') === '9b' && !codec) return time9b();
    if ((params.get('m') === '8b' || params.get('m') === 't1b') && !codec) return timeWindow8b();
    if (params.get('m') === '8a' && !codec) return videoWindow8a();
    if (codec) {
      return M.windowShell({
        tabs: [
          { title: '라이브러리', icon: 'library-big', home: true },
          { title: '수용체 탈감작 세미나 녹화', icon: 'clapperboard', active: true },
          { title: '분자생물학 6장 · 신호 전달', icon: 'file-text' },
        ],
        sidebar: '',
        main: videoMain({ codec: true }),
      });
    }
    const mode = state === 'nosubs' || state === 'nomatch' ? state : 'normal';
    const tabs =
      mode === 'nosubs'
        ? M.standardTabs('lec5', { more: [{ id: 'lec5', title: '강의 05 · 2차 전령', icon: 'clapperboard' }] })
        : M.standardTabs('video');
    return M.windowShell({ tabs, sidebar: videoSidebar(mode), main: videoMain({ mode }) });
  }

  // ── Command palette ────────────────────────────────────────────────────────
  function palette() {
    if (state === 'none') {
      return `<div class="scrim" style="opacity:0.55"></div>
      <div class="palette" role="dialog" aria-label="명령 팔레트" ${ms('M3', '명령 팔레트')}>
        <div class="p-input">${icon('search')}<span>효소 억제제</span><span class="caret"></span></div>
        <div class="p-empty" ${ms('M3', '팔레트 결과 없음')}>
          <div class="pe-title">‘효소 억제제’와 일치하는 자료·컬렉션·명령이 없습니다</div>
          <div class="pe-text">초성(ㅎㅅ)이나 영어 제목으로도 찾을 수 있습니다.</div>
        </div>
        <div class="p-list" role="listbox" style="padding-top:0">
          <div class="p-group">명령</div>
          <div class="p-item is-active" role="option">${icon('list-filter')}<span class="p-title ellipsis">라이브러리에서 ‘효소 억제제’ 검색</span><span class="p-meta">${kbd('⌘', 'F')}</span></div>
        </div>
        <div class="p-foot"><span class="row">${kbd('↩')}실행</span><span class="row">${kbd('esc')}닫기</span></div>
      </div>`;
    }
    const mark = (s) => esc(s).replace('신호', '<mark>신호</mark>');
    const item = (ic, title, meta, active) =>
      `<div class="p-item ${active ? 'is-active' : ''}" role="option" aria-selected="${!!active}">${icon(ic)}<span class="p-title ellipsis">${mark(title)}</span><span class="p-meta">${meta}</span></div>`;
    return `<div class="scrim" style="opacity:0.55"></div>
    <div class="palette" role="dialog" aria-label="명령 팔레트" ${ms('M3', '명령 팔레트')}>
      <div class="p-input">${icon('search')}<span>신호</span><span class="caret"></span><span class="p-scope">${kbd('esc')}</span></div>
      <div class="p-list" role="listbox">
        <div ${ms('M4', '팔레트 자료 결과')}>
          <div class="p-group">자료</div>
          ${item('file-text', '분자생물학 6장 · 신호 전달', `분자생물학 · 42쪽 ${kbd('↩')}`, true)}
          ${item('clapperboard', '강의 04 · 세포 신호', '분자생물학 · 18:20')}
          ${item('file-text', '신호 증폭의 정량 모델', '분자생물학')}
          ${item('file-text', '세포 신호 그림 모음', '분자생물학')}
        </div>
        <div ${ms('M5', '팔레트 컬렉션 결과')}>
          <div class="p-group">컬렉션</div>
          ${item('folder', '6장 · 신호 전달', '분자생물학 안 · 14개')}
        </div>
        <div class="p-group">명령</div>
        ${item('list-filter', '라이브러리에서 ‘신호’ 검색', kbd('⌘', 'F'))}
      </div>
      <div class="p-foot">
        <span class="row">${kbd('↑')}${kbd('↓')}이동</span>
        <span class="row">${kbd('↩')}열기</span>
        <span class="row">${kbd('⌘', '↩')}새 탭에서 열기</span>
        <span class="spacer"></span>
        <span class="row">초성 검색 지원 · ㅅㅎ → 신호</span>
      </div>
    </div>`;
  }

  // ── Settings window (⌘,) ──────────────────────────────────────────────────
  function themePreview(kind) {
    const L = { side: '#eef1f3', main: '#ffffff', line: '#d4d8dc' };
    const Dk = { side: '#1f2123', main: '#181a1b', line: '#3a3d40' };
    const pane = (c, clip = '') =>
      `<div class="pv" style="${clip}"><div class="pv-side" style="background:${c.side}"><i style="background:var(--accent);width:80%"></i><i style="background:${c.line};width:60%"></i><i style="background:${c.line};width:70%"></i></div>
       <div class="pv-main" style="background:${c.main}"><i style="background:${c.line};width:90%"></i><i style="background:${c.line};width:70%"></i><i style="background:${c.line};width:80%"></i><i style="background:${c.line};width:50%"></i></div></div>`;
    const body = kind === 'system' ? pane(L, 'clip-path:inset(0 50% 0 0)') + pane(Dk, 'clip-path:inset(0 0 0 50%)') : pane(kind === 'dark' ? Dk : L);
    return `<div class="preview">${body}<span class="lights"><b></b><b></b><b></b></span></div>`;
  }

  /**
   * 마지막 백업 (spec 8.2): the date and Finder에서 보기 (the backup folder chosen; 28 like the location row's), or 아직 없음
   * with where a backup is made (?state=nobackup).
   */
  const lastBackupRow = () =>
    state === 'nobackup'
      ? `<div class="form-row" ${ms('M6', '마지막 백업(아직 없음)')}><span class="fr-label">마지막 백업<span class="hint">파일 › 백업 만들기에서 만들 수 있습니다.</span></span><span class="c-secondary">아직 없음</span></div>`
      : `<div class="form-row" ${ms('M6', '마지막 백업 · Finder에서 보기')}><span class="fr-label">마지막 백업</span><span class="c-secondary num" title="~/Documents/Learn 백업 2026-10-30 2141">2026. 10. 30. 오후 9:41</span><div class="btn has-icon" title="그 백업 폴더를 고른 채 Finder를 엽니다">${icon('folder-search')}Finder에서 보기</div></div>`;

  /** A separate macOS window (Zotero/Things/Raycast convention): no Done/×, changes apply at once. */
  function settingsWindow() {
    return `<div class="os-window settings-window ${params.get('section') === 'translation' ? 'dense' : ''}" role="dialog" aria-label="설정" ${ms('M3', '설정 창')}>
      <div class="os-titlebar"><div class="traffic-lights" aria-hidden="true"><i class="close"></i><i class="min"></i><i class="zoom"></i></div>설정</div>
      <div class="s-body">
        <div>
          <div class="group-label">외관</div>
          <div class="form-group">
            <div class="form-row stacked">
              <span class="fr-label">테마</span>
              <div class="theme-tiles">
                <div class="theme-tile is-on">${themePreview('system')}<span>시스템 설정</span></div>
                <div class="theme-tile">${themePreview('light')}<span>라이트</span></div>
                <div class="theme-tile">${themePreview('dark')}<span>다크</span></div>
              </div>
            </div>
            <div class="form-row">
              <span class="fr-label">밀도<span class="hint">목록과 표의 행 높이 · 24 / 28 / 32</span></span>
              <div class="segmented"><span class="seg">촘촘하게</span><span class="seg is-on">보통</span><span class="seg">여유 있게</span></div>
            </div>
            <div class="form-row">
              <span class="fr-label">글자 크기<span class="hint">목록과 패널의 글자 크기 · 12 / 13 / 14 / 15pt</span></span>
              <div class="segmented" role="radiogroup" aria-label="글자 크기"><span class="seg" title="12pt">작게</span><span class="seg is-on" title="13pt">기본</span><span class="seg" title="14pt">크게</span><span class="seg" title="15pt">아주 크게</span></div>
            </div>
          </div>
        </div>
        <div>
          <div class="group-label">라이브러리</div>
          <div class="form-group">
            <div class="form-row stacked">
              <span class="fr-label">위치<span class="hint">자료 사본과 데이터베이스가 있는 폴더입니다. 다른&nbsp;폴더를 고르면 Learn을 다시 시작하고 그&nbsp;폴더의 라이브러리를 엽니다.</span></span>
              <div class="path-box" title="/Users/seojin/Library/Application Support/Learn/Library">${icon('folder', 'sm')}<span class="ellipsis">~/Library/Application Support/Learn/Library</span></div>
              <div class="row gap-8"><div class="btn has-icon">${icon('folder-search')}Finder에서 보기</div><div class="btn">다른 폴더 선택…</div></div>
            </div>
            ${lastBackupRow()}
          </div>
        </div>
        ${params.get('section') === 'translation' ? translationGroup() : ''}
      </div>
    </div>`;
  }

  /**
   * M7a 번역 group (spec 6.3). Reading the file as the app does, 켬/끔 is the device's choice (it sends text out); the
   * two rows below it follow it, so they dim while it is off (`?tr=off`).
   */
  function translationGroup() {
    // `tr=unset`: the device has not been asked yet (enabled: null) — no segment chosen, and the rows below dim like 끔
    // (they do nothing until it is on); the pop-up's consent is what asks.
    const unset = params.get('tr') === 'unset';
    const off = params.get('tr') === 'off' || unset;
    const onOff = (on, label) =>
      `<div class="segmented" role="radiogroup" aria-label="${label}" ${ms('M7a', `${label} 켬·끔`)}><span class="seg ${on === true ? 'is-on' : ''}">켬</span><span class="seg ${on === false ? 'is-on' : ''}">끔</span></div>`;
    const dim = off ? 'is-disabled' : '';
    return `<div>
          <div class="group-label">번역</div>
          <div class="form-group">
            <div class="form-row">
              <span class="fr-label">번역 사용<span class="hint">선택한 글이 Google로 보내집니다</span></span>
              ${onOff(unset ? null : !off, '번역 사용')}
            </div>
            <div class="form-row ${dim}">
              <span class="fr-label">선택하면 번역<span class="hint">글을 선택하면 바로 번역합니다</span></span>
              ${onOff(true, '선택하면 번역')}
            </div>
            <div class="form-row ${dim}">
              <span class="fr-label">방향</span>
              <div class="row gap-8" ${ms('M7a', '번역 방향(원문 언어 → 대상 언어)')}>
                <div class="btn has-menu" title="원문 언어">자동${icon('chevron-down', 'xs')}</div>${icon('arrow-right', 'sm')}
                <div class="btn has-menu" title="대상 언어">한국어${icon('chevron-down', 'xs')}</div>
              </div>
            </div>
          </div>
        </div>`;
  }

  // ── Sheets and toasts ──────────────────────────────────────────────────────
  /**
   * A progress toast (design-spec 6 토스트): spinner, or the pause icon while it waits; title · count, one line under it,
   * 취소, and the bar with its percent (`bar: false` while waiting behind another job). `cls: 'static'` for the board.
   */
  const progressToast = ({ waiting = false, title, count, body, pct = 0, bar = true, tag = null, cls = '' }) =>
    `<div class="toast ${cls}" ${tag ? ms(tag[0], tag[1]) : ''}>
        ${waiting ? `<span class="c-secondary">${icon('circle-pause')}</span>` : `<span class="spinner" aria-hidden="true"></span>`}
        <div><div class="t-title">${title}${count ? ` · <span class="num">${count}</span>` : ''}</div><div class="t-body ellipsis">${body}</div></div>
        <div class="t-actions"><div class="btn small">취소</div></div>
        ${bar ? `<div class="t-progress"><span class="progress wide"><i style="width:${pct}%"></i></span><span class="pct t-footnote c-secondary">${pct}%</span></div>` : ''}
      </div>`;

  /** A result toast: icon, title, an optional line, an optional action (실행 취소 is the plain accent button, as the app's undo toast). */
  const resultToast = ({ ic = 'circle-check', tone = 'c-success', title, body = '', action = '', cls = '' }) =>
    `<div class="toast ${cls}"><span class="${tone}">${icon(ic)}</span><div><div class="t-title">${title}</div>${body ? `<div class="t-body">${body}</div>` : ''}</div>${action ? `<div class="t-actions">${action}</div>` : ''}</div>`;

  function importToast({ waiting = false } = {}) {
    return `<div class="toasts" role="status">
      ${progressToast({
        waiting,
        title: waiting ? '확인을 기다리는 중' : '가져오는 중',
        count: '7 / 12',
        body: waiting ? 'molbio_ch06_signaling.pdf' : '강의 08 · 효소 조절.mp4',
        pct: 58,
        tag: ['M6', '가져오기 진행 토스트'],
      })}
    </div>`;
  }

  /** The work line runs one job at a time (spec 3.1): a backup is running, and the import put in meanwhile waits behind it
   * — without a bar while it waits (nothing to measure yet; critique 1-27). */
  function jobToasts() {
    return `<div class="toasts" role="status">
      ${progressToast({ title: '백업을 만드는 중', count: '56 / 128', body: 'Learn 백업 2026-10-30 2141', pct: 46, tag: ['M6', '백업 진행 토스트'] })}
      ${progressToast({ waiting: true, title: '앞의 작업을 기다리는 중', count: '12개', body: '백업이 끝나면 가져오기를 시작합니다.', bar: false, tag: ['M6', '가져오기 진행 토스트(앞의 작업을 기다리는 중)'] })}
    </div>`;
  }

  function duplicateSheet() {
    return `<div class="dialog" role="alertdialog" aria-label="중복 파일" ${ms('M3', '중복 확인 시트')}>
      <div class="d-body">
        <div class="d-title"><span class="badge-icon">${icon('copy')}</span><div><h2>이미 라이브러리에 있는 파일입니다</h2></div></div>
        <p class="d-text"><b>molbio_ch06_signaling.pdf</b>는 아래 자료와 내용이 완전히 같습니다. 어느&nbsp;쪽을 골라도 원본&nbsp;파일은 지우지 않습니다.</p>
        <div class="card item-card"><span class="thumb">${icon('file-text')}</span>
          <div style="min-width:0"><div class="t-headline ellipsis">분자생물학 6장 · 신호 전달</div><div class="t-footnote c-secondary ellipsis">분자생물학 · 4.2 MB · 2026. 10. 20. 추가</div></div></div>
        <label class="checkbox t-footnote" ${ms('M6', '남은 중복에 같은 선택')}><span class="box is-on">${icon('check')}</span>남은 중복 파일 2개에도 같은 선택 적용</label>
      </div>
      <div class="d-foot">
        <div class="btn plain accent leading">기존 자료 열기</div>
        <span class="spacer"></span>
        <div class="btn">새 자료로 추가</div>
        <div class="btn primary" title="↩">건너뛰기</div>
      </div>
    </div>`;
  }

  /**
   * Permanent delete and 휴지통 비우기 (spec 4.5) are an APP sheet window, like the duplicate sheet (a sheet kind 'purge',
   * critique 1-14 (b)): a native message box cannot draw a destructive button nor keep 취소 the default. Warning badge,
   * the destructive verb as a danger-text button on the left, 취소 the default on the right (↩ · esc).
   */
  const destructiveSheet = ({ label, title, text, verb }) =>
    `<div class="dialog" role="alertdialog" aria-label="${label}" ${ms('M6', `${label} 확인 시트(앱 시트)`)}>
      <div class="d-body">
        <div class="d-title"><span class="badge-icon warning">${icon('trash-2')}</span><div><h2>${title}</h2></div></div>
        <p class="d-text">${text}</p>
      </div>
      <div class="d-foot"><div class="btn plain danger-text leading">${verb}</div><span class="spacer"></span><div class="btn primary" title="↩ · esc">취소</div></div>
    </div>`;

  const purgeSheet = () =>
    destructiveSheet({ label: '영구 삭제', title: '자료 3개를 영구히 삭제하겠습니까?', text: '되돌릴 수 없습니다. 라이브러리 안의 사본도 지웁니다. 외부 연결 원본은 지우지 않습니다.', verb: '영구 삭제' });

  const emptyTrashSheet = () =>
    destructiveSheet({ label: '휴지통 비우기', title: '휴지통을 비우겠습니까?', text: '자료 7개와 컬렉션 2개를 영구히 지웁니다. 되돌릴 수 없습니다. 외부 연결 원본은 지우지 않습니다.', verb: '휴지통 비우기' });

  /** `missing`: the optional line for managed copies that were already gone (spec 8.2). The counts include the trash (8.1). */
  function backupSheet({ missing = false } = {}) {
    const files = missing ? '<span class="num">126</span>개 · 2.7 GB · 손상 없음' : '<span class="num">128</span>개 · 2.8 GB · 손상 없음';
    const note = (text) => `<div class="row gap-8 t-footnote c-secondary" style="align-items:flex-start">${icon('info', 'sm')}<span class="hint" style="display:block">${text}</span></div>`;
    return `<div class="dialog" role="dialog" aria-label="백업 완료" ${ms('M6', '백업 결과 시트')}>
      <div class="d-body">
        <div class="d-title"><span class="badge-icon success">${icon('circle-check')}</span><div><h2>백업을 만들었습니다</h2><div class="t-footnote c-secondary" style="margin-top:2px">2026. 10. 30. 오후 9:41 · 38초 걸림</div></div></div>
        <div class="card" style="padding:12px 16px">
          <dl class="kv" style="grid-template-columns:max-content minmax(0,1fr)">
            <dt>자료</dt><dd><span class="num">128</span>개 · 휴지통 <span class="num">7</span>개 · 컬렉션&#8288;·태그 포함</dd>
            <dt>파일</dt><dd>${files}</dd>
            <dt>위치</dt><dd class="ellipsis" style="font:var(--type-mono);color:var(--text-secondary)" title="/Users/seojin/Documents/Learn 백업 2026-10-30 2141">~/Documents/Learn 백업 2026-10-30 2141</dd>
          </dl>
        </div>
        ${note('외부 연결 자료 7개는 파일 없이 위치만 기록했습니다. 다른&nbsp;Mac에서 복원하면 다시 연결해야 합니다.')}
        ${missing ? `<div ${ms('M6', '백업 결과 시트(사라진 사본)')}>${note('사본이 사라진 자료 2개는 파일 없이 기록했습니다.')}</div>` : ''}
      </div>
      <div class="d-foot"><div class="btn has-icon">${icon('folder-search')}Finder에서 보기</div><span class="spacer"></span><div class="btn primary" title="↩">완료</div></div>
    </div>`;
  }

  /**
   * Restore result (spec 9.3), built like the backup sheet; wide, because the location row carries its own small
   * Finder에서 보기 and the path wraps only after a separator (as the app's notice file line). `issues`: files the backup
   * lacks or whose contents are damaged, each with its items — the restored library shows those items as 파일 없음.
   * Last, what happens to the library in use and how to switch later (critique 1-16).
   */
  function restoreSheet({ issues = false } = {}) {
    const path = ['~/Library/', 'Application Support/', 'Learn/', 'Learn 복원 2026-10-31 2141'];
    const issue = (text, items) =>
      `<div class="ri-line"><span class="c-warning">${icon('triangle-alert', 'sm')}</span><span>${text}</span></div><div class="ri-items">${items.map((t) => `<span class="ellipsis" title="${t}">${t}</span>`).join('')}</div>`;
    return `<div class="dialog wide" role="dialog" aria-label="복원 결과" ${ms('M6', issues ? '복원 결과 시트(문제 있음)' : '복원 결과 시트')}>
      <div class="d-body">
        <div class="d-title"><span class="badge-icon ${issues ? 'warning' : 'success'}">${icon(issues ? 'triangle-alert' : 'circle-check')}</span><div><h2>백업을 복원했습니다</h2><div class="t-footnote c-secondary" style="margin-top:2px">2026. 10. 30. 오후 9:41에 만든 백업</div></div></div>
        <div class="card" style="padding:12px 16px">
          <dl class="kv restore-kv">
            <dt>자료</dt><dd><span class="num">128</span>개 · 휴지통 <span class="num">7</span>개 · 컬렉션 <span class="num">9</span>개 · 태그 <span class="num">14</span>개</dd>
            <dt>파일</dt><dd>${issues ? '<span class="num">128</span>개 중 <span class="num">125</span>개 확인' : '<span class="num">128</span>개 확인 · 손상 없음'}</dd>
            <dt>위치</dt><dd class="loc-row"><span class="loc mono" title="/Users/seojin/Library/Application Support/Learn/Learn 복원 2026-10-31 2141">${path.map((p) => `<span class="part">${p}</span>`).join('<wbr>')}</span><div class="btn small has-icon" title="복원한 폴더를 Finder에서 엽니다">${icon('folder-search', 'sm')}Finder에서 보기</div></dd>
          </dl>
        </div>
        ${
          issues
            ? `<div class="restore-issues" ${ms('M6', '복원 결과의 문제 줄')}>
          ${issue('백업에 없는 파일 <span class="num">2</span>개', ['분자생물학 5장 · 막 수송', '실험 2 · 단백질 정량'])}
          ${issue('내용이 손상된 파일 <span class="num">1</span>개', ['Second Messengers at a Glance'])}
          <p class="d-text">이&nbsp;라이브러리로 전환해도 그&nbsp;자료는 ‘파일&nbsp;없음’&#8288;으로 보입니다. 원래 파일이 있으면 전환한 뒤 다시 연결할 수 있습니다.</p>
        </div>`
            : ''
        }
        <p class="d-text">지금 라이브러리는 그대로 남습니다. 나중에 전환하려면 설정의 ‘다른&nbsp;폴더 선택’&#8288;에서 이&nbsp;폴더를 고르세요.</p>
      </div>
      <div class="d-foot"><span class="spacer"></span><div class="btn">나중에</div><div class="btn primary" title="↩">이&nbsp;라이브러리로 전환하고 다시 시작</div></div>
    </div>`;
  }

  /**
   * Library check (spec 7.2). `kind`: 'auto' (the sheet that opens by itself — the rows of the M1 mockup), 'full' (every
   * row of the table), 'ok' (opened from the menu with nothing to fix: the ok row and 문제가 없습니다). Rows to act on
   * come first and the ok row last; the sheet stops at the window's height − 120 and only the list scrolls (critique 1-19).
   */
  function recoverySheet(kind = 'auto') {
    // Meta line: footnote with tabular figures; paths only in mono (design-spec 4, 6). `entries`: one line per name or
    // path, each with its own button, across the text and action columns.
    const ci = ({ ic, cls, title, text, meta = '', metaTitle = '', mono = false, action = '', stack = false, entries = '' }) =>
      `<div class="check-item"><span class="status-dot ${cls}">${icon(ic)}</span><div><div class="ci-title">${title}</div><div class="ci-text">${text}</div>${meta ? `<div class="ci-meta ellipsis ${mono ? 'mono' : ''}" title="${metaTitle || meta}">${meta}</div>` : ''}</div><div class="ci-action ${stack ? 'stack' : ''}">${action}</div>${entries ? `<div class="ci-entries">${entries}</div>` : ''}</div>`;
    const entry = (label, button = '') =>
      `<div class="ci-entry"><span class="ellipsis" title="${label}">${label}</span>${button ? `<div class="btn small">${button}</div>` : ''}</div>`;
    // A name list shows 2 names, then 외 N개 (which has no button: relinking one rechecks the row and the next name shows).
    const more = (n) => `<div class="ci-entry more"><span>외&nbsp;<span class="num">${n}</span>개</span></div>`;
    // An external link: its title, the path under it (mono, end ellipsis, the full path in the tooltip), 다시 연결….
    const link = (title, path, full) =>
      `<div class="ci-entry"><span class="ce-text"><span class="ce-title ellipsis">${title}</span><span class="ce-path ellipsis" title="${full}">${path}</span></span><div class="btn small">다시 연결…</div></div>`;
    const links = [link('Calcium Signaling Revisited', '~/Downloads/papers/calcium-signaling.pdf', '/Users/seojin/Downloads/papers/calcium-signaling.pdf')];
    if (kind === 'full') links.push(link('세미나 · 단일 세포 이미징', '/Volumes/LabDisk/seminars/single-cell-imaging.mp4', '/Volumes/LabDisk/seminars/single-cell-imaging.mp4'));
    const rows = {
      ok: params.get('m') === '9a'
        ? ci({ ic: 'circle-check', cls: 'c-success', title: '자료와 필기', text: '자료&nbsp;128개의 정보&#8288;·컬렉션&#8288;·태그와 필기&nbsp;214개가 그대로입니다.' })
        : ci({ ic: 'circle-check', cls: 'c-success', title: '자료 기록', text: '자료 128개의 정보&#8288;·컬렉션&#8288;·태그가 그대로입니다.' }),
      staging: ci({ ic: 'triangle-alert', cls: 'c-warning', title: '가져오다 멈춘 임시 파일 2개', text: '라이브러리에는 추가되지 않았습니다. 정리하면 디스크&nbsp;공간을 돌려받습니다.', meta: '412 MB', action: '<div class="btn small">임시 파일 정리</div>' }),
      orphans: ci({
        ic: 'triangle-alert', cls: 'c-warning', title: '쓰이지 않는 사본 3개',
        text: '어느&nbsp;자료도 쓰지 않는 라이브러리 폴더의 파일입니다.',
        meta: '96 MB', stack: true, action: '<div class="btn small">자료로 되살리기</div><div class="btn small">지우기…</div>',
      }),
      lost: ci({
        ic: 'triangle-alert', cls: 'c-warning', title: '사본이 사라진 자료 4개',
        text: '라이브러리 폴더에서 사본 파일이 없어졌습니다.',
        entries: entry('분자생물학 5장 · 막 수송', '다시 연결…') + entry('Second Messengers at a Glance', '다시 연결…') + more(2),
      }),
      linked: ci({ ic: 'triangle-alert', cls: 'c-warning', title: `원본을 찾을 수 없는 외부 연결 ${links.length}개`, text: '파일을 옮겼다면 새&nbsp;위치를 지정하세요.', entries: links.join('') }),
      damaged: ci({ ic: 'info', cls: 'c-secondary', title: '따로 보관한 손상된 사본 1개', text: '내용이 손상되어 라이브러리에서 뺀 사본입니다. 확인한 뒤 직접 지울 수 있습니다.', meta: '분자생물학 6장 · 신호 전달 · 4.2 MB', action: '<div class="btn small">Finder에서 보기</div>' }),
      edited: ci({
        ic: 'info', cls: 'c-secondary', title: '주인 없는 수정본 1개',
        text: '다른&nbsp;앱에서 고쳤지만 원래 자료가 없는 파일입니다.',
        meta: '단백질 접힘 정리 (수정본 2026-10-18 2210).pdf · 3.1 MB', stack: true,
        action: '<div class="btn small">새&nbsp;자료로 가져오기</div><div class="btn small">Finder에서 보기</div>',
      }),
    };
    const list = { auto: ['staging', 'linked', 'damaged', 'ok'], full: ['staging', 'orphans', 'lost', 'linked', 'damaged', 'edited', 'ok'], ok: ['ok'] }[kind];
    const fine = kind === 'ok';
    // Automatic: what was found, without naming a cause the app did not record (spec 7.2). From the menu with nothing to
    // fix: 문제가 없습니다, and no pointer back to the menu the user has just used.
    const intro = fine ? '문제가 없습니다.' : '라이브러리를 열 때 정리할&nbsp;것을 찾았습니다. 자동으로&nbsp;지운&nbsp;것은 없습니다.';
    const label = { auto: '라이브러리 점검 시트', full: '라이브러리 점검 시트(모든 줄, 높이 상한 — 목록만 스크롤)', ok: '라이브러리 점검 시트(문제 없음)' }[kind];
    return `<div class="dialog wide capped" role="dialog" aria-label="라이브러리 점검" ${ms('M6', label)}>
      <div class="d-body" style="padding-bottom:12px">
        <div class="d-title" style="align-items:flex-start"><span class="badge-icon ${fine ? 'success' : 'warning'}">${icon('stethoscope')}</span><div><h2 style="margin-top:5px">라이브러리 점검</h2>
          <p class="d-text" style="margin-top:4px">${intro}</p></div></div>
      </div>
      <div class="card checklist" style="margin:0 20px" data-scroll="last-half">
        ${list.map((k) => rows[k]).join('')}
      </div>
      <div class="d-foot" style="padding-top:16px">${fine ? '' : '<span class="t-footnote c-secondary">언제든 메뉴 막대의 파일 › 라이브러리 점검에서 다시 할 수 있습니다.</span>'}<span class="spacer"></span><div class="btn primary" title="↩">완료</div></div>
    </div>`;
  }

  /**
   * The fatal screen (components/FatalScreen.tsx, styles/screens/reader.css `.fatal`): no library, so no shell — the
   * window background, a 52 px drag strip and the stage notice. M6 adds Finder에서 보기 for the backup file (spec 9.4).
   */
  function fatalScreen() {
    const path = ['~/Library/', 'Application Support/', 'Learn/', 'Library/', 'library.sqlite.pre-v4.bak'];
    return `<div class="window fatal-window">
      <div class="traffic-lights" aria-hidden="true"><i class="close"></i><i class="min"></i><i class="zoom"></i></div>
      <div class="stage-center">
        <div class="notice" role="status" ${ms('M3', '치명 화면(라이브러리를 열 수 없음)')}>
          <div class="glyph">${icon('database-zap', 'xl')}</div>
          <h2>라이브러리를 열 수 없습니다</h2>
          <p>데이터는 삭제되지 않았습니다. 아래 위치의 업데이트&nbsp;전&nbsp;백업&nbsp;파일로 복구할 수 있습니다.</p>
          <div class="file mono" title="/Users/seojin/Library/Application Support/Learn/Library/library.sqlite.pre-v4.bak (SQLITE_CORRUPT)">${path.map((p) => `<span class="part">${p}</span>`).join('<wbr>')}</div>
          <div class="actions"><div class="btn has-icon" title="그 백업 파일을 고른 채 Finder를 엽니다" ${ms('M6', '치명 화면의 Finder에서 보기')}>${icon('folder-search')}Finder에서 보기</div><div class="btn">설정 열기</div></div>
        </div>
      </div>
      <div class="sim-badge" title="macOS 창 크롬(신호등)은 시뮬레이션입니다">SIMULATED</div>
    </div>`;
  }

  // ── Component and token board ──────────────────────────────────────────────
  function componentsBoard() {
    if (params.get('m') === '9a') return board9a();
    const part = ['2', '3', '4', '5'].includes(params.get('part')) ? Number(params.get('part')) : 1;
    if (part === 4) return tutorBoard();
    if (part === 5) return tutorBoardLists();
    const row = (label, html) => `<div class="state-row"><span class="lbl">${label}</span>${html}</div>`;
    const header = (title, sub) => `<header><h1>${title}</h1><p>${sub}</p></header>`;
    // Part 1's toasts: M6 adds the result after a cancelled import and the trash's undo toast (the app's M5 undo toast:
    // one plain accent verb) under the error toast. The progress toast's M6 states are in dialogs.html?scene=jobs.
    if (part === 1) {
      const btns = (cls, label, ic) =>
        ['', 'is-hover', 'is-pressed', 'is-focus', 'is-disabled']
          .map((st) => `<span class="btn ${cls} ${st} ${ic ? 'has-icon' : ''}">${ic ? icon(ic) : ''}${label}</span>`)
          .join('');
      return `<div class="board">${header('컴포넌트 상태 1 — 버튼·입력·목록', '기본 · 호버 · 누름 · 키보드 포커스 · 비활성. 모든 값은 tokens.css. 포커스 링은 2px --focus, 1px 띄움(행·탭은 안쪽).')}
        <div class="board-grid">
          <section class="panel" style="grid-column:span 2">
            <h3>버튼</h3>
            ${row('기본', btns('primary', '열기'))}
            ${row('보조', btns('', '가져오기', 'plus'))}
            ${row('평면', btns('plain', '건너뛰기'))}
            ${row('아이콘', ['', 'is-hover', 'is-pressed', 'is-on', 'is-focus', 'is-disabled'].map((st) => `<span class="icon-btn ${st}" title="${st || '기본'}">${icon('panel-left')}</span>`).join('') + `<span class="t-caption c-tertiary">기본 · 호버 · 누름 · 켜짐(토글) · 포커스 · 비활성</span>`)}
            ${row('작게', `<span class="btn small">취소</span><span class="btn small primary">다시 연결…</span><span class="btn small plain has-icon has-menu">${icon('captions', 'sm')}한국어${icon('chevron-down', 'xs')}</span>`)}
          </section>
          <section class="panel">
            <h3>웹 팝업 메뉴(정렬 단추)</h3>
            <div class="menu static-menu" role="menu">
              <div class="mhead">정렬 기준</div>
              ${mi('추가일', { check: true })}
              ${mi('제목', { active: true })}
              ${mi('진행', { disabled: true, title: '자료를 한 번 이상 열어야 정렬할 수 있습니다' })}
              <div class="msep"></div>
              ${mi('오름차순')}${mi('내림차순', { check: true })}
            </div>
            <div class="t-caption c-tertiary">컨텍스트 메뉴와 메뉴 막대는 네이티브(ADR-0005). 비활성 이유는 툴팁.</div>
          </section>
          <section class="panel">
            <h3>입력</h3>
            ${row('기본', `<div class="field" style="width:220px">${icon('search', 'sm')}<span class="placeholder">제목, 저자, 태그 검색</span></div>`)}
            ${row('포커스', `<div class="field is-focus" style="width:220px">${icon('search', 'sm')}<span class="value">신호</span><span class="caret"></span><span class="spacer"></span>${icon('circle-x', 'sm')}</div>`)}
            ${row('비활성', `<div class="field" style="width:220px;opacity:.5">${icon('search', 'sm')}<span class="placeholder">찾기 · 문서를 여는 중</span></div>`)}
            ${row('작게', `<div class="field small" style="width:160px">${icon('search', 'sm')}<span class="placeholder">태그 필터</span></div><div class="page-field"><div class="field">42</div><span class="num">/ 68</span></div>`)}
            ${row('세그먼트', `<div class="segmented"><span class="seg">촘촘하게</span><span class="seg is-on">보통</span><span class="seg">여유 있게</span></div>`)}
            ${row('선택', `<label class="checkbox"><span class="box"></span>끔</label><label class="checkbox"><span class="box is-on">${icon('check')}</span>켬</label><span class="switch"></span><span class="switch is-on"></span>`)}
          </section>
          <section class="panel on-sidebar">
            <h3>사이드바 행</h3>
            ${navRow({ label: '기본', ic: 'folder', count: 31 })}
            ${navRow({ label: '호버', ic: 'folder', count: 22, cls: 'is-hover' })}
            ${navRow({ label: '선택 · 포커스 없음', ic: 'folder-open', count: 48, selected: true })}
            ${navRow({ label: '선택 · 포커스', ic: 'folder', count: 14, selected: true, focused: true })}
            ${navRow({ label: '키보드 커서(선택 안 됨)', ic: 'folder', count: 6, cursor: true })}
            ${navRow({ label: '드롭 대상 (⌘ 이동)', ic: 'folder', count: 9, cls: 'is-drop-target' })}
          </section>
          <section class="panel" style="padding-left:8px;padding-right:8px">
            <h3 style="padding-left:8px">표 행</h3>
            <div class="table" style="--cols:minmax(0,1fr) 48px 96px"><div class="table-body" style="padding-top:0">
              ${[
                ['기본', {}, 35],
                ['호버', { hover: true }, 100],
                ['선택 · 포커스 없음', { selected: true }, 35],
                ['선택 · 포커스', { selected: true, focused: true }, 62],
                ['선택 · 포커스 · 커서', { selected: true, focused: true, cursor: true }, 18],
                ['커서(선택 안 됨)', { cursor: true }, null],
              ]
                .map(([label, st, p]) =>
                  `<div class="table-row ${st.hover ? 'is-hover' : ''} ${st.selected ? 'is-selected' : ''} ${st.focused ? 'is-focused' : ''} ${st.cursor ? 'is-cursor' : ''}" ${st.hover || st.selected ? '' : 'style="background:transparent"'}><div class="td">${icon('file-text')}<span class="title ellipsis">${label}</span></div><div class="td num">2024</div><div class="td">${progressCell(p)}</div></div>`,
                )
                .join('')}
            </div></div>
          </section>
        </div>
        <div class="board-grid">
          <section class="panel">
            <h3>칩 · 진행 · 키 · 의미</h3>
            <div class="tag-cloud">${[1, 2, 4].map((n) => tagChip(n)).join('')}<span class="chip">수용체</span><span class="chip is-on">시험 범위</span><span class="chip is-dim">회귀분석</span><span class="chip add">${icon('plus', 'sm')}태그 추가</span></div>
            ${row('진행', `<span class="progress" style="width:120px"><i style="width:62%"></i></span><span class="spinner"></span>${progressCell(100)}`)}
            ${row('키', `${kbd('⌘', 'K')}${kbd('⇧', '⌘', 'N')}${kbd('⌥')}${kbd('esc')}<span class="shortcut">⌃⌘S</span>`)}
            ${row('의미', `<span class="inline-flag c-success">${icon('circle-check', 'sm')}완료</span><span class="inline-flag c-warning">${icon('triangle-alert', 'sm')}파일 없음</span><span class="inline-flag c-danger">${icon('circle-alert', 'sm')}저장 실패</span>`)}
          </section>
          <div style="display:flex;flex-direction:column;gap:12px">
            <div class="toast static"><span class="spinner"></span><div><div class="t-title">가져오는 중 · <span class="num">7 / 12</span></div><div class="t-body ellipsis">강의 08 · 효소 조절.mp4</div></div><div class="t-actions"><div class="btn small">취소</div></div><div class="t-progress"><span class="progress wide"><i style="width:58%"></i></span><span class="pct t-footnote c-secondary">58%</span></div></div>
            <div class="toast static"><span class="c-success">${icon('circle-check')}</span><div><div class="t-title">12개 중 11개를 가져왔습니다</div><div class="t-body">1개는 이미 있는 자료라 건너뛰었습니다.</div></div><div class="t-actions"><div class="btn small plain link">보기</div></div></div>
          </div>
          <div style="display:flex;flex-direction:column;gap:12px">
            <div class="toast static"><span class="c-danger">${icon('circle-alert')}</span><div><div class="t-title">필기를 저장하지 못했습니다</div><div class="t-body">디스크&nbsp;공간이 부족합니다. 공간을 확보한 뒤 다시 시도하세요.</div></div><div class="t-actions"><div class="btn small">다시 시도</div></div></div>
            ${resultToast({ title: '12개 중 7개를 가져왔습니다', body: '취소해서 남은 5개는 가져오지 않았습니다.', cls: 'static' })}
            ${resultToast({ title: '자료 3개를 휴지통으로 옮겼습니다', action: '<div class="btn small plain accent">실행 취소</div>', cls: 'static' })}
          </div>
        </div>
      </div>`;
    }
    if (part === 3) {
      const tabRow = (cls, label, closeCls = '') =>
        `<div class="tab ${cls}" style="flex:none;width:172px">${icon('file-text')}<span class="title ellipsis">${label}</span><span class="close ${closeCls}">${icon('x', 'sm')}</span></div>`;
      return `<div class="board">${header('컴포넌트 상태 2 — 탭·컨트롤·리더', '탭, 세그먼트, 선택 컨트롤, 칩, 실행기, 스크러버, 썸네일의 호버·포커스·누름·비활성·끌기 상태.')}
        <div class="board-grid">
          <section class="panel" style="grid-column:span 2;background:var(--bg-window)">
            <h3>탭(제목 막대)</h3>
            <div class="state-row" style="gap:16px">
              <div class="state-col">${tabRow('', '비활성')}<span class="t-caption c-tertiary">비활성</span></div>
              <div class="state-col">${tabRow('is-hover', '호버')}<span class="t-caption c-tertiary">호버(닫기 보임)</span></div>
              <div class="state-col">${tabRow('is-active', '활성')}<span class="t-caption c-tertiary">활성</span></div>
            </div>
            <div class="state-row" style="gap:16px">
              <div class="state-col">${tabRow('is-active is-focus', '키보드 포커스')}<span class="t-caption c-tertiary">포커스(안쪽 링)</span></div>
              <div class="state-col">${tabRow('is-hover', '닫기 호버', 'is-hover')}<span class="t-caption c-tertiary">닫기 단추 호버</span></div>
              <div class="state-col">${tabRow('is-dragging', '끌기 중')}<span class="t-caption c-tertiary">끌기 중(순서 바꾸기)</span></div>
            </div>
          </section>
          <section class="panel">
            <h3>실행기(⌘K)</h3>
            ${row('기본', `<div class="field launcher" style="width:220px">${icon('search', 'sm')}<span class="placeholder">검색 및 명령</span><span class="spacer"></span>${kbd('⌘', 'K')}</div>`)}
            ${row('포커스', `<div class="field launcher is-focus" style="width:220px">${icon('search', 'sm')}<span class="placeholder">검색 및 명령</span><span class="spacer"></span>${kbd('⌘', 'K')}</div>`)}
            <div class="t-caption c-tertiary">누르거나 ⌘K → 팔레트가 열리고 포커스는 팔레트 입력으로.</div>
          </section>
          <section class="panel">
            <h3>세그먼트 · 선택 컨트롤</h3>
            ${row('포커스', `<div class="segmented is-focus"><span class="seg">썸네일</span><span class="seg is-on">목차</span><span class="seg">필기</span></div>`)}
            ${row('비활성', `<div class="segmented is-disabled"><span class="seg is-on">대본</span><span class="seg">시간 메모</span></div>`)}
            ${row('체크박스', `<label class="checkbox is-focus"><span class="box is-on">${icon('check')}</span>포커스</label><label class="checkbox is-disabled"><span class="box"></span>비활성</label>`)}
            ${row('스위치', `<span class="switch is-on is-focus"></span><span class="t-caption c-tertiary">포커스</span><span class="switch is-disabled"></span><span class="t-caption c-tertiary">비활성</span>`)}
          </section>
          <section class="panel">
            <h3>칩</h3>
            ${row('기본', `<span class="chip">수용체</span>`)}
            ${row('호버', `<span class="chip is-hover">수용체<span class="x" title="태그 떼기">${icon('x', 'xs')}</span></span>`)}
            ${row('포커스', `<span class="chip is-focus">수용체<span class="x">${icon('x', 'xs')}</span></span><span class="t-caption c-tertiary">⌫로 떼기</span>`)}
            ${row('선택(필터)', `<span class="chip is-on">시험 범위</span>`)}
          </section>
          <section class="panel on-sidebar">
            <h3>썸네일</h3>
            <div class="state-row" style="gap:20px;align-items:flex-start">
              ${[
                ['', '기본', 40],
                ['is-hover', '호버', 41],
                ['is-current', '현재 쪽', 42],
                ['is-focus', '포커스', 43],
                ['is-current is-focus', '현재 쪽 + 포커스', 42],
              ]
                .map(([c, l, n]) => `<div class="state-col"><div class="thumb ${c}" style="zoom:.62"><div class="thumb-page"><div class="pdf-page">${pageBody(n, { find: false })}</div></div><span class="lbl">${n}</span></div><span class="t-caption c-tertiary">${l}</span></div>`)
                .join('')}
            </div>
          </section>
          <section class="panel" style="grid-column:span 3">
            <h3>스크러버</h3>
            ${row('기본', `<div class="scrubber" style="width:420px"><div class="track"><span class="buffered" style="width:58%"></span><span class="played" style="width:35%"></span><span class="knob" style="left:35%"></span></div></div>`)}
            ${row('호버', `<div class="scrubber is-hover" style="width:420px;margin-top:20px"><div class="track"><span class="buffered" style="width:58%"></span><span class="played" style="width:35%"></span><span class="hover-pos" style="left:52%"></span><span class="knob" style="left:35%"></span></div><span class="hover-time" style="left:52%">27:08</span></div>`)}
            ${row('끌기', `<div class="scrubber is-dragging" style="width:420px;margin-top:20px"><div class="track"><span class="buffered" style="width:58%"></span><span class="played" style="width:44%"></span><span class="knob" style="left:44%"></span></div><span class="hover-time" style="left:44%">22:57</span></div>`)}
          </section>
        </div>
      </div>`;
    }
    const sw = (name, note = '') => `<div class="swatch"><i style="background:var(--${name})"></i><span>${note || name}</span><code>--${name}</code></div>`;
    const tsw = (n) => `<div class="swatch"><i style="background:var(--tag-${n})"></i><span>${n} · ${['노랑', '빨강', '초록', '파랑', '보라', '자홍', '주황', '회색'][n - 1]}</span><code>--tag-${n}</code></div>`;
    const type = (role, sample) =>
      `<div class="type-row"><span class="meta">${role}<br>${getComputedStyle(document.documentElement).getPropertyValue(`--text-${role}-size`).trim()} / ${getComputedStyle(document.documentElement).getPropertyValue(`--text-${role}-line`).trim()}</span><span class="t-${role}" style="font:var(--type-${role})">${sample}</span></div>`;
    return `<div class="board">${header('토큰', '색은 OKLCH + light-dark(). 이 화면은 현재 테마의 값을 그대로 보여 줍니다. 대비는 tokens.test.ts가 검사합니다.')}
      <div class="board-grid" style="grid-template-columns:1.2fr 1fr 1fr">
        <section class="panel"><h3>면</h3><div class="swatches">
          ${sw('bg-window', '창 크롬')}${sw('bg-sidebar', '사이드바')}${sw('bg-content', '내용')}${sw('bg-content-alt', '줄무늬')}
          ${sw('bg-raised', '메뉴·대화상자')}${sw('bg-sunken', 'PDF 바탕')}${sw('fill-hover', '호버')}${sw('fill-selected', '선택(비포커스)')}
          ${sw('separator', '구분선')}${sw('border', '테두리')}${sw('border-strong', '강한 테두리')}${sw('video-stage', '영상 바탕')}
        </div></section>
        <section class="panel"><h3>글자 · 강조</h3><div class="swatches" style="grid-template-columns:repeat(3,minmax(0,1fr))">
          ${sw('text-primary', '본문')}${sw('text-secondary', '보조')}${sw('text-tertiary', '3차')}
          ${sw('accent', '강조 채움')}${sw('accent-text', '강조 글자')}${sw('focus', '포커스 링')}
          ${sw('danger', '위험')}${sw('warning', '주의')}${sw('success', '성공')}
        </div></section>
        <section class="panel"><h3>태그 · 필기 8색</h3><div class="swatches">${[1, 2, 3, 4, 5, 6, 7, 8].map(tsw).join('')}</div></section>
      </div>
      <div class="board-grid" style="grid-template-columns:1.2fr 1fr">
        <section class="panel"><h3>글자 역할</h3>
          ${type('title1', '라이브러리가 비어 있습니다')}
          ${type('title2', '이미 라이브러리에 있는 파일입니다')}
          ${type('title3', '분자생물학 6장 · 신호 전달')}
          ${type('callout', 'PDF나 동영상을 이 창에 끌어다 놓으세요.')}
          ${type('body', '하나의 활성 수용체는 수백 개의 G&nbsp;단백질을 활성화한다.')}
          ${type('headline', '가져오는 중 · 7 / 12')}
          ${type('paragraph', '외부 연결 자료 7개는 파일 없이 위치만 기록했습니다.')}
          ${type('footnote', '42 / 68쪽에서 멈춤 · 오늘 오전 9:24')}
          ${type('caption', '라이브러리 · 컬렉션 · 태그')}
          ${type('mono', '~/Library/Application Support/Learn')}
        </section>
        <section class="panel"><h3>간격 · 반경 · 그림자</h3>
          <div class="state-row">${[2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48].map((n) => `<span title="${n}" style="display:inline-block;width:${n}px;height:24px;background:var(--accent-soft);box-shadow:inset 0 0 0 1px var(--accent)"></span>`).join('')}</div>
          <div class="state-row t-caption c-tertiary">2 · 4 · 6 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48 px (2·6은 아이콘-글자 간격만)</div>
          <div class="state-row" style="gap:16px">${['xs', 'sm', 'md', 'lg', 'xl'].map((r) => `<span style="display:grid;place-items:center;width:52px;height:40px;border-radius:var(--radius-${r});background:var(--fill-pressed);font:var(--type-caption);color:var(--text-secondary)">${r}</span>`).join('')}</div>
          <div class="state-row" style="gap:20px;padding:8px 4px 4px">${['e0', 'e1', 'e2'].map((e) => `<span style="display:grid;place-items:center;width:96px;height:56px;border-radius:var(--radius-lg);background:var(--bg-raised);box-shadow:var(--shadow-${e});font:var(--type-caption);color:var(--text-secondary)">${e}</span>`).join('')}</div>
          <div class="state-row">${row('행 높이', `<span class="t-footnote c-secondary num">24 촘촘하게 · 28 보통 · 32 여유 있게</span>`)}</div>
          <div class="state-row">${row('아이콘', `${icon('library-big')}${icon('folder')}${icon('file-text')}${icon('clapperboard')}${icon('search')}${icon('panel-left')}${icon('highlighter')}<span class="t-footnote c-secondary">lucide 16px · stroke 1.5</span>`)}</div>
        </section>
      </div>
    </div>`;
  }

  // ── Tutor (T1 mockup) — tutor.html ────────────────────────────────────────
  // The tutor is the right slot's second mode [정보 | 튜터] (design-spec 2.5, ADR-0010 §7). The
  // query parameters are listed at the top of tutor.html. Defaults are the owner's decisions of
  // 2026-10-27 (`cite` is provisional); every alternative is one query parameter away.
  const T = D.tutor;
  const pick = (name, allowed, fallback) => {
    const v = params.get(name);
    return v && allowed.includes(v) ? v : fallback;
  };
  const tu = {
    state: Number(pick('state', ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'], '5')),
    width: Number(pick('width', ['320', '340', '380', '440'], '380')),
    msg: pick('msg', ['doc', 'bubble'], 'bubble'),
    cite: pick('cite', ['page', 'p', 'icon'], 'page'),
    consent: pick('consent', ['card', 'sheet'], 'card'),
    sessions: pick('sessions', ['sidebar', 'panel'], 'sidebar'),
    mode: pick('mode', ['tutor', 'info'], 'tutor'),
    agents: pick('agents', ['list', 'none', 'searching', 'blocked'], 'list'),
    fail: pick('fail', ['offline', 'agent', 'login', 'notready', 'start', 'exited', 'lockdown', 'interrupted', 'busy', 'stopped'], 'offline'),
    fold: pick('fold', ['collapsed', 'shrunk', 'open', '960'], 'collapsed'),
    view: pick('view', ['reader', 'library'], 'reader'),
    backend: pick('backend', ['agent', 'fake'], 'agent'),
    later: params.get('later') === '1',
    empty: params.get('empty') === '1',
    menu: pick('menu', ['agent', 'session'], null),
    sheet: pick('sheet', ['delete'], null),
    top: params.get('scroll') === 'top',
    page: pick('page', ['original', 'sepia', 'dark'], null),
    // T1a: the chooser's five states on one screen (a critique sheet), "최신으로", the reground turn, a PDF without text, a selection across pages.
    states: params.get('states') === 'all',
    rows: params.get('rows') === '1',
    scrolled: params.get('scrolled') === '1',
    reground: params.get('reground') === '1',
    text: pick('text', ['empty', 'locked', 'failed', 'large'], null),
    attach: pick('attach', ['multipage'], null),
  };
  /** The right slot's toggle has one name whatever the mode (design-spec 7.4 toggle names). */
  const SLOT_TOGGLE = (open) => `${open ? '오른쪽 패널 가리기' : '오른쪽 패널 보기'} ⌥⌘I`;
  /**
   * Reader minimum width = the reader toolbar's min-content width, measured live in the app (so the text
   * size and the system font count). Mockup measurement (Linux, Pretendard, 13–15 pt) with the slot toggle:
   * T1 (no annotation group) 429–438 → 440; M9 (with it) 626–635 → 640. See tutor-decisions.md.
   */
  const READER_MIN = { t1: 440, m9: 640 };

  /** Citation label in one of the three notations under decision (§4 "인용 칩 표기"). */
  const citeLabel = (fmt, page) => (fmt === 'p' ? `p.&nbsp;${page}` : fmt === 'icon' ? `${icon('file-text', 'xs')}${page}` : `${page}쪽`);
  /** Citation chip: page precision (Learn verifies pages, ADR-0010 §3). Pressing it moves the reader there. */
  const cite = (page, { st = '', tag = false, title = null, fmt = tu.cite } = {}) =>
    `<span class="cite ${st}" role="link" title="${title ?? `${page}쪽으로 이동`}" ${tag ? ms('T1a', '인용 칩(누르면 리더가 그 쪽으로)') : ''}>${citeLabel(fmt, page)}</span>`;
  /** A citation stays on the line of the word it follows (an agent's answer is rendered this way too). */
  const tail = (word, chip) => `<span class="cite-tail">${word}${chip}</span>`;
  /** Not verified: a status with a tooltip, not a button (it has no place to go). */
  const unverified = (claimed, { tag = false, st = '' } = {}) =>
    `<span class="cite is-unverified ${st}" tabindex="0" title="확인되지 않은 인용 · 튜터가 ${claimed}쪽을 가리켰지만 이번 답에서 그 쪽을 읽지 않았습니다" ${tag ? ms('T1a', '검증되지 않은 인용(출처 없음)') : ''}>${icon('circle-help', 'xs')}출처 없음</span>`;
  /** Tool chip: what Learn's read-only tools returned in this turn (ADR-0010 §2). A status, not a button. */
  const tool = (ic, label, { st = '', title = '' } = {}) =>
    `<span class="tool ${st}" tabindex="0" title="${title}">${st === 'is-running' ? '<span class="spinner sm"></span>' : icon(ic, 'sm')}${label}</span>`;

  /**
   * Sent-scope line under each request (ADR-0013 1, J45): "선택" = what the user attached and sent (0 or 1), "자료" = the one
   * material the agent was let read. No memory count until M10 (nothing to count yet — no fake values).
   */
  function scopeLine({ sel = 0 } = {}, { open = false, list = null, st = '' } = {}) {
    const name = `보낸 것 선택 ${sel}개, 읽게 열어 둔 것 자료 1개 — 누르면 목록이 열립니다`;
    const line = `<div class="tu-scope ${open ? 'is-open' : ''} ${st}" role="button" aria-expanded="${open}" aria-label="${name}" title="${name}">${icon('send', 'sm')}<span class="num">선택&nbsp;${sel}</span><span class="dot">·</span>${icon('book-open', 'sm')}<span class="num">자료&nbsp;1</span>${icon(open ? 'chevron-up' : 'chevron-down', 'xs')}</div>`;
    return open ? `${line}<dl class="tu-scope-list">${list.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` : line;
  }
  /** The open list: what went out · what the agent was let read · the pages it read after the turn ended · which agent. */
  const scopeList = ({ sel = true, question = true, reground = false, read = '41–42쪽' } = {}) => [
    ['보낸 것', [question && '질문', sel && '선택한 구간 · 42쪽', reground && '원문 근거 요청'].filter(Boolean).join('<br>')],
    ['읽게 열어 둔 것', esc(T.item)],
    ['읽은 쪽', read],
    ['에이전트', tu.backend === 'fake' ? `${icon('flask-conical', 'sm')} 가짜 에이전트` : 'Claude Code'],
  ];

  const Q1 = '‘각 단계 배율의 곱’이 무슨 뜻인지 예를 들어 설명해 주세요.';
  const Q2 = '그럼 신호를 끄는 반응이 없으면 배율이 끝없이 커지나요?';
  const Q3 = '방금 설명을 노트로 정리하고, 확인 문제도 하나 내 주세요.';

  /** `tag` puts the milestone on the quote's citation chip and on the scope row (where the ?ms=1 badge covers nothing). */
  const userMsg = ({ text, quote = false, scope = false, open = false, list = null, tag = false }) => `
    <div class="tu-msg user">
      <div class="bubble">${quote ? `<div class="tu-quote"><span class="q">${esc(T.selection.text)}</span>${cite(T.selection.page, { title: '42쪽으로 이동 · 질문에 붙인 구간이 있는 쪽', tag })}</div>` : ''}<p>${esc(text)}</p></div>
      ${scope ? `<div class="tu-scope-row" ${tag ? ms('T1a', '보낸 범위 줄(선택 · 자료)') : ''}>${scopeLine({ sel: quote ? 1 : 0 }, { open, list: list ?? scopeList({ sel: quote }) })}</div>` : ''}
    </div>`;
  /** An answer that failed before any text came has no body, only the notice under its tool chips. */
  const tutorMsg = ({ tools = [], body = '', foot = '', tagTools = false, cls = '' }) => `
    <div class="tu-msg tutor ${cls}">
      ${tools.length ? `<div class="tu-tools" ${tagTools ? ms('T1a', '도구 칩(튜터가 읽은 것)') : ''}>${tools.join('')}</div>` : ''}
      ${body ? `<div class="body">${body}</div>` : ''}
      ${foot}
    </div>`;
  const answerFoot = (tag = false, extra = '') =>
    `<div class="tu-foot-row"><span class="icon-btn sm" title="답 복사" ${tag ? ms('T1a', '답 복사') : ''}>${icon('copy', 'sm')}</span>${extra}</div>`;

  /** Answer 1 — grounded in pp. 41–42 (views.js pageBody). `current`: index of the chip the reader is showing. */
  function answer1({ tag = false, current = -1, foot = true } = {}) {
    const c = (p, k) => cite(p, { st: current === k ? 'is-current' : '' });
    return tutorMsg({
      tools: [
        tool('text-select', '선택한 구간 확인', { title: '질문에 붙인 구간과 위치를 확인했습니다' }),
        tool('book-open-text', '41–42쪽 읽음', { title: '41–42쪽 본문을 읽었습니다' }),
      ],
      body: `<p>곱한다는 것은 앞 단계에서 켜진 분자 하나하나가 다음 단계의 분자를 여러 개씩 켠다는 뜻입니다. 그래서 배율은 단계마다 더해지지 않고 ${tail('곱해집니다.', c(42, 0))}</p>
        <ol><li>활성 수용체 하나가 G 단백질을 약 100개 켭니다.</li><li>고리화효소 하나가 cAMP를 약 100개 만듭니다.</li><li>두 단계만 곱해도 100 × 100 = 10,000, 곧 만 배가 ${tail('됩니다.', c(42, 1))}</li></ol>
        <p>경로의 각 단계를 신호를 키우는 자리로 설명한 41쪽도 같은 ${tail('뜻입니다.', c(41, 2))}</p>`,
      foot: foot ? answerFoot(tag) : '',
      tagTools: tag,
    });
  }
  const A2_LEAD = '끄는 반응이 전혀 없는 경우는 드뭅니다. G 단백질은 GTP를 가수분해해 스스로 꺼지기 때문에, 신호의 세기는 각 분자가 활성 상태로 머무는 시간에 달려';
  const a2lead = () => `${A2_LEAD} ${tail('있습니다.', cite(42))}`;
  function answer2({ done = false, tag = false, notice = true, reasked = false } = {}) {
    if (!done) {
      return tutorMsg({
        cls: 'is-streaming',
        tools: [tool('book-open-text', '42쪽 읽음', { title: '42쪽 본문을 읽었습니다' })],
        body: `<p>${a2lead()} 가수분해가 느릴수록 한 번의 자극이<span class="stream-caret"></span></p>`,
      });
    }
    const note = `<div class="tu-notice" role="status" ${ms('T1a', '원문 근거로 다시 묻기')}>${icon('circle-help', 'c-warning')}<div class="nt">인용 1개를 확인하지 못했습니다</div>
      <div class="nt-text">튜터가 이번 답에서 읽지 않은 쪽을 가리켰습니다. 원문 근거로 다시 물으면 튜터가 먼저 그&nbsp;쪽을 읽고 답하게 합니다. 이번에도 읽지 않은 쪽을 가리키면 다시 표시합니다.</div>
      <div class="nt-actions"><span class="btn small">원문 근거로 다시 묻기</span></div></div>`;
    // After a reground turn follows this answer, its notice keeps the fact (the title line) and drops the body and the button.
    const noteTitle = `<div class="tu-notice is-brief" role="status" ${ms('T1a', '확인 못 한 인용 안내(다시 물은 뒤 제목 줄만)')}>${icon('circle-help', 'c-warning')}<div class="nt">인용 1개를 확인하지 못했습니다</div></div>`;
    return tutorMsg({
      tools: [tool('book-open-text', '42쪽 읽음', { title: '42쪽 본문을 읽었습니다' })],
      body: `<p>${a2lead()} 가수분해가 느릴수록 한 번의 자극이 더 오래 이어져 배율이 커지지만, 끝없이 커지지는 ${tail('않습니다.', cite(42))} 여러 경로가 같은 표적을 두고 겨루는 교차 대화도 배율을 ${tail('줄입니다.', unverified(57, { tag }))}</p>`,
      foot: answerFoot() + (reasked ? noteTitle : note),
    });
  }
  /**
   * The reground turn (J42): "원문 근거로 다시 묻기" makes a new visible turn — Learn's fixed request as a user bubble (its open
   * list says "원문 근거 요청" and, afterwards, which page was read) — and an answer that read the page first, so its chip is verified.
   */
  function regroundTurn() {
    return (
      userMsg({ text: '57쪽을 먼저 읽고 다시 답해 주세요.', scope: true, open: true, list: scopeList({ sel: false, question: false, reground: true, read: '57쪽' }), tag: true }) +
      tutorMsg({
        tools: [tool('book-open-text', '57쪽 읽음', { title: '57쪽 본문을 읽었습니다' })],
        body: `<p>57쪽을 읽고 다시 정리했습니다. 여러 경로가 같은 표적을 두고 겨루면 한 경로의 신호를 다른 경로가 약하게 만들기 때문에, 배율이 끝없이 커지지 ${tail('않습니다.', cite(57, { tag: true }))}</p>`,
        foot: answerFoot(),
      })
    );
  }
  /** Session head: the date (and, in the library, the item). The name is drawn only once the user renames the session — until then it is the first question, right below. */
  const sessionTitle = ({ item = false, renamed = null } = {}) =>
    `<div class="tu-title">${renamed ? `<span class="t ellipsis" title="${esc(renamed)}">${esc(renamed)}</span>` : ''}<span class="m">${item ? `${icon('file-text', 'sm')}<span class="ellipsis">${esc(T.item)}</span> · ` : ''}<span style="flex:none">${T.started}</span></span></div>`;
  /** The session's name under the head once the conversation is scrolled away from its title (mockup.js scrollToEnd). */
  let stickyText = null; // M8b: the time reader's session is named after its own first question
  const sticky = () => `<div class="tu-sticky" hidden><span class="ellipsis">${esc(stickyText ?? T.session)}</span></div>`;
  const thread = (inner, { end = !tu.top } = {}) =>
    `${sticky()}<div class="tu-scroll ${end ? 'to-end' : ''}" role="log" aria-label="대화" ${ms('T1a', '대화(메시지·스트리밍)')}>${inner}</div>`;
  /** The first exchange, finished. */
  const exchange1 = ({ tag = true, current = -1, open = false } = {}) =>
    userMsg({ text: Q1, quote: true, scope: true, tag, open }) + answer1({ tag, current });

  /** Inspector head: the mode switch (from T1 on), then the tutor's own buttons. */
  function inspHead({ mode = 'tutor', hover = null, sessionsOn = false, buttons = true, newDisabled = false } = {}) {
    const seg = (id, label, key) =>
      `<span class="seg ${mode === id ? 'is-on' : ''} ${hover === id ? 'is-hover' : ''}" id="mode-${id}" role="tab" aria-selected="${mode === id}" title="${label} ${key}">${label}</span>`;
    const tutorButtons =
      mode === 'tutor' && buttons
        ? `${tu.sessions === 'panel' ? `<span class="icon-btn ${sessionsOn ? 'is-on' : ''}" id="sessions-btn" title="세션 목록" ${ms('대안', '세션 목록 단추(패널 머리) (T1a 아님)')}>${icon('history')}</span>` : ''}
           <span class="icon-btn ${newDisabled ? 'is-disabled' : ''}" title="${newDisabled ? '새 세션 — 지금 세션이 비어 있습니다' : '새 세션'}" ${ms('T1a', '새 세션')}>${icon('square-pen')}</span>`
        : '';
    return `<div class="insp-head">
      <div class="segmented mode" role="tablist" aria-label="오른쪽 패널" ${ms('T1a', '인스펙터 모드 전환 [정보 | 튜터]')}>${seg('info', '정보', '⌃⌘1')}${seg('tutor', '튜터', '⌃⌘2')}</div>
      <span class="spacer"></span>${tutorButtons}
    </div>`;
  }
  /** `note`: a second line (the tooltip then stacks); `place: 'above'` opens over the target (a target at the window's bottom). */
  const tip = (anchor, label, sc = '', { place = '', note = '' } = {}) =>
    `<span class="tooltip ${note ? 'multi' : ''}" data-anchor="${anchor}" ${place ? `data-place="${place}"` : ''} role="tooltip">${label}${sc ? `<span class="sc">${sc}</span>` : ''}${note ? `<span class="why">${note}</span>` : ''}</span>`;

  /**
   * Composer. The reader's current selection attaches itself (× removes it); send becomes stop while answering.
   * The agent button shows nothing extra when the agent is ready, and its state in words when it is not.
   * `readonly`: the question waits for another session's answer (AGENT_BUSY, 8.4) — the text stays, dimmed, and cannot be sent.
   */
  function composer({ text = '', attach = false, attachHover = false, material = false, streaming = false, focus = false, disabled = false, readonly = false, tag = true, agent: status = 'ready', menuOpen = false, frameBtn = null, frameChip = null, ph = null, t1 = null } = {}) {
    const [, flagIcon, flagLabel] = AGENT_FLAG[status];
    const agent =
      tu.backend === 'fake'
        ? `<span class="btn small plain has-icon has-menu tu-agent fake" title="가짜 에이전트 · 개발·데모 빌드에서만 보입니다">${icon('flask-conical', 'sm')}가짜 에이전트${icon('chevron-down', 'xs')}</span>`
        : status === 'ready'
          ? `<span class="btn small plain has-menu tu-agent ${menuOpen ? 'is-pressed' : ''}" id="agent-btn" title="에이전트: Claude Code · 준비됨 — 누르면 에이전트를 바꿉니다">Claude Code${icon('chevron-down', 'xs')}</span>`
          : `<span class="btn small plain has-icon has-menu tu-agent warn" id="agent-btn" title="에이전트: Claude Code · ${flagLabel} — 누르면 에이전트를 바꿉니다">${icon(flagIcon, 'sm')}Claude Code · ${flagLabel}${icon('chevron-down', 'xs')}</span>`;
    const action = streaming
      ? `<span class="btn has-icon" title="중지 esc">${icon('circle-stop', 'sm')}중지</span>`
      : `<span class="btn primary square ${(text || t1?.sendOn) && !disabled && !readonly ? '' : 'is-disabled'}" title="${readonly ? '보내기 — 다른 세션의 답이 끝나면 보냅니다' : disabled ? '보내기 — 자료를 여는 중입니다' : text || t1?.sendOn ? '보내기 ↩' : '보내기 — 질문을 입력하면 보낼 수 있습니다'}">${icon('arrow-up')}</span>`;
    const chips = [
      material ? `<div class="attach ctx" title="이 세션의 자료" ${tag ? ms('T1a', '세션의 자료 칩(라이브러리 보기)') : ''}>${icon('file-text', 'sm')}<span class="ellipsis">${esc(T.item)}</span></div>` : '',
      // M8b (spec 9.8): the still frame's chip — a 40 × 24 thumbnail, "지금 화면 · 18:20", × "화면 떼기".
      frameChip ? `<div class="attach frame-chip ${frameChip.hover ? 'is-hover' : ''}" id="frame-chip" title="질문에 붙은 화면 · 18:20 — 질문과 함께 보냅니다" ${ms('M8b', '입력창의 화면 칩(썸네일 32×18 · 지금 화면 · 시각 · 화면 떼기)')}><span class="thumb-frame" aria-hidden="true">${lectureSlide()}</span><span class="ellipsis">지금&nbsp;화면 · 18:20</span><span class="x" title="화면 떼기">${icon('x', 'xs')}</span></div>` : '',
      attach ? `<div class="attach ${attachHover ? 'is-hover' : ''}" id="attach-chip" title="질문에 붙은 구간 · 42쪽 — 질문과 함께 보냅니다">${icon('text-quote', 'sm')}<span class="ellipsis">42쪽 · ${esc(T.selection.text)}</span><span class="x" title="구간 떼기">${icon('x', 'xs')}</span></div>` : '',
    ].join('');
    const caret = focus ? '<span class="caret"></span>' : '';
    const input = text ? `<div class="input ${readonly ? 'is-readonly' : ''}" id="composer-input">${t1?.rawText ? text : esc(text)}${caret}</div>` : `<div class="input placeholder" id="composer-input">${caret}${streaming ? '답을 받는 중입니다' : disabled ? (ph ?? '자료를 여는 중입니다') : t1?.placeholder ?? '질문을 입력하세요'}</div>`;
    // M8b (spec 9.1): the button stands first in the foot row, before the agent button — in the video reader's tutor only.
    const frameTitle = { on: '지금 화면 붙이기 ⇧⌘A', opening: '지금 화면 붙이기 — 동영상을 여는 중입니다', streaming: '지금 화면 붙이기 — 답을 받는 중입니다' }[frameBtn];
    const frameBtnHtml = frameBtn ? `<span class="icon-btn attach-frame ${frameBtn === 'on' ? '' : 'is-disabled'}" id="frame-btn" title="${frameTitle}" aria-label="지금 화면 붙이기" ${ms('M8b', '지금 화면 붙이기 단추(동영상 리더의 튜터에만)')}>${icon('image-plus')}</span>` : '';
    return `<div id="composer" class="tu-composer ${focus ? 'is-focus' : ''} ${disabled ? 'is-disabled' : ''} ${readonly ? 'is-readonly' : ''}" ${tag ? ms('T1a', '입력창(구간 첨부 · 에이전트 단추 · 보내기 · 중지)') : ''}>
      ${t1?.row ?? ''}${t1?.chips ?? ''}${chips}${input}
      <div class="foot">${t1?.addBtn ?? ''}${frameBtnHtml}${t1?.regionBtn ?? ''}${agent}<span class="spacer"></span>${streaming ? '<span class="t-footnote c-secondary tu-answering">답하는 중…</span>' : ''}${action}</div>
    </div>`;
  }
  /** The agent menu: the detected agent (✓ when it is the current one and ready; "Claude Code — 상태" and disabled when not), the fake one in dev builds, 고르기…. */
  const AGENT_MENU_WHY = {
    adapter: 'Learn과 연결하는 도구를 설치한 뒤 에이전트 고르기에서 다시 확인하세요',
    login: 'Learn 전용 설정으로 로그인한 뒤 에이전트 고르기에서 다시 확인하세요',
    old: '업데이트한 뒤 에이전트 고르기에서 다시 확인하세요',
    missing: '설치한 뒤 에이전트 고르기에서 다시 찾으세요',
  };
  const agentMenuItems = (status = 'ready') =>
    `${status === 'ready' ? mi('Claude Code', { check: true }) : mi(`Claude Code — ${AGENT_FLAG[status][2]}`, { disabled: true, check: true, title: AGENT_MENU_WHY[status] })}
      ${mi(`가짜 에이전트 ${icon('flask-conical', 'sm')}`, { title: '개발·데모 빌드에서만 보입니다' })}
      <div class="msep"></div>
      ${mi('에이전트 고르기…')}`;
  const agentMenu = () => `<div class="menu" data-anchor="agent-btn" data-place="above" style="width:272px" role="menu" ${ms('T1a', '에이전트 메뉴(가짜 에이전트는 개발·데모 빌드에서만)')}>
      ${agentMenuItems()}
    </div>`;
  const fakeBanner = () =>
    tu.backend === 'fake' ? `<div class="tu-banner" role="status" ${ms('T1a', '가짜 에이전트 표시')}>${icon('flask-conical', 'sm')}가짜 에이전트 · 정해 둔 답을 돌려줍니다(개발·데모 빌드)</div>` : '';
  /** A PDF the tutor cannot read the text of (J57): one line above the conversation; asking is not blocked. */
  const TEXT_NOTE = {
    empty: '이&nbsp;PDF에서 글자를 찾지 못해 튜터가 쪽을 읽을 수 없습니다. 스캔한 PDF일 수 있습니다.',
    locked: '암호로 보호된 PDF라 튜터가 본문을 읽을 수 없습니다.',
    failed: '본문을 읽지 못해 튜터가 쪽을 인용할 수 없습니다.',
    large: '파일이 너무 커서 튜터가 본문을 읽을 수 없습니다.',
  };
  const textNote = (kind) => `<div class="tu-line" role="status" ${ms('T1a', '본문 없는 PDF 안내 줄')}>${icon('info', 'sm')}<span class="l-text">${TEXT_NOTE[kind]}</span></div>`;
  /** Above the composer while another session's answer is still coming (AGENT_BUSY, J17): the question waits there, sent once by itself. */
  const waitLine = () =>
    `<div class="tu-wait" role="status" ${ms('T1a', '다른 세션이 답을 받는 중(기다림 줄)')}><span class="spinner sm"></span><span class="w-text">다른&nbsp;세션의 답이 끝나면 보냅니다</span><span class="btn small">보내지 않기</span></div>`;
  /** "최신으로" (J51): over the conversation's bottom edge, centred just above the composer, once the user has scrolled up. */
  const latestBtn = (cls = '') =>
    `<div class="tu-latest-row ${cls}"><span class="btn small has-icon tu-latest" title="최신으로" ${ms('T1a', '최신으로 단추(입력창 위 가운데)')}>${icon('arrow-down', 'sm')}최신으로</span></div>`;

  // Reader beside the tutor. Pages are zoomed to fit the stage ("자동 맞춤" keeps ≥ 12 px either side).
  // `attached`: the passage attached to the question (Learn's own mark — a margin bar and a neutral wash,
  // never the find colour). `ring`: the page a pressed citation points to (page precision, for a moment).
  function stage({ pages = [42, 43], top = 16, zoom = 1, attached = false, ring = null, scan = false } = {}) {
    const body = (n) => {
      let h = pageBody(n, { find: false }).replace('class="hl"', 'class=""'); // M9 highlight left out of the tutor renders
      if (attached && n === 42) {
        h = h
          .replace(`<p>${T.selection.text.slice(0, 5)}`, `<p class="has-attach"><span class="attach-bar" title="질문에 붙은 구간"></span>${T.selection.text.slice(0, 5)}`)
          .replace(T.selection.text, `<span class="attached" ${ms('T1a', '질문에 붙은 구간 표시')}>${T.selection.text}</span>`);
      }
      return h;
    };
    return `<div class="pdf-stage tu-stage" style="--pg-zoom:${zoom}"><div class="pdf-scroll" style="top:${top}px">${pages
      .map((n) => `<div class="pdf-page ${ring === n ? 'cite-page' : ''} ${scan ? 'is-scan' : ''}" aria-label="${n}쪽" ${ring === n ? ms('T1a', '인용한 쪽 표시(누른 뒤 잠시)') : ''}>${body(n)}</div>`)
      .join('')}</div></div>`;
  }
  const fitZoom = (mainW) => {
    const avail = mainW - 1 - 24; // stage minus the inspector border, 12 px each side
    return avail >= 794 ? 1 : Math.floor(((mainW - 1 - 32) / 794) * 100) / 100;
  };

  /** Reader window with the right slot. `panel` null = slot folded. `slotW` = the open mode's width. */
  function readerWindow({ panel, slotW = tu.width, tutorMode = true, page = '42', current = 42, nav = 'thumbs', navList = '', stageOpts = {}, overlays = '', noSidebar = false, mainTip = '', winW = 1440, winH = 700, desktop = false, tabActive = 'pdf', pages = '68', notesSeg = false }) {
    const mainW = winW - (noSidebar ? 0 : 240) - (panel ? slotW : 0);
    const zoom = fitZoom(mainW);
    // Below the full toolbar width the annotation group folds into "필기 ▾" (the M9 step of the narrow-window rule).
    // The narrow-window scenes (desktop) draw T1a's own toolbar: no annotation group (M9 brings it). Under 480 the page field's "/ N" goes (design-spec 2.5).
    const tools = desktop ? 'none' : mainW < READER_MIN.m9 ? 'compact' : 'full';
    const toggle = `<span class="toolbar-sep"></span><span class="icon-btn ${panel ? 'is-on' : ''}" id="slot-toggle" title="${SLOT_TOGGLE(!!panel)}" ${ms('T1a', '오른쪽 패널 보기·가리기')}>${icon('panel-right')}</span>`;
    const main = `${pdfToolbar({ find: false, page, pages, zoom: `${Math.round(zoom * 100)}%`, trailing: toggle, tools, pageTotal: mainW >= 480 })}
      <div class="reader-body">${stageOpts.custom ? stageOpts.custom(zoom) : stage({ ...stageOpts, zoom })}</div>${mainTip}`;
    const sessionsSeg = tu.sessions === 'sidebar' ? navList || 'seg' : null;
    return M.windowShell({
      tabs: M.standardTabs(tabActive),
      // The M9 highlight is left out of the tutor renders (stage and thumbnails alike).
      sidebar: noSidebar ? '' : pdfSidebar(nav, { sessions: sessionsSeg, current, notes: notesSeg }).replaceAll('class="hl"', 'class=""'), // `notesSeg`: M9b scenes draw M9a's 필기 segment
      main,
      inspector: panel,
      overlays,
      cls: `${panel && tutorMode ? 'has-tutor' : ''} ${stageOpts.scan ? 'is-scan-doc' : ''}`,
      style: `--tutor-w:${tutorMode ? slotW : tu.width}px;${desktop ? `--win-w:${winW}px;--win-h:${winH}px` : ''}`,
    });
  }

  // Session lists. Rename in place (double-click or ↩); delete with ⌘⌫ or the row's native context menu
  // (7.3 "세션") — the same row grammar as collections, in the sidebar and in the panel list alike.
  /** Session row: title only — the day group says the day; the time is in the tooltip (navRow's title). */
  const sessionRow = (r, { indent = 0, selected = false, id = '', ic = 'message-square' } = {}) =>
    navRow({ label: r.title, ic, indent, selected }).replace('role="treeitem"', `${id ? `id="${id}" ` : ''}role="treeitem" title="${esc(r.title)} · ${r.at}"`);
  const renameRow = (r) =>
    `<div class="nav-row is-renaming" role="treeitem" ${ms('T1a', '세션 이름 바꾸기(제자리, ↩ 확인 · esc 취소)')}>${icon('message-square')}<div class="field small is-focus"><span class="value ellipsis"><span class="text-sel">${esc(r.title)}</span></span></div></div>`;
  /** `deleting`: the row being deleted (the delete sheet's subject) is the selected one. */
  const dayGroups = ({ rename = true, deleting = false } = {}) =>
    T.itemSessions
      .map((g) => `<div class="section-label">${g.group}</div>` + g.rows.map((r) => (rename && r.rename ? renameRow(r) : sessionRow(r, { selected: deleting ? !!r.rename : r.current, id: r.current ? 'session-row' : '' }))).join(''))
      .join('');
  /** Reader sidebar, 4th segment "세션": this item's sessions by day; one row renamed in place. */
  function readerSessions() {
    if (tu.empty) {
      return `<div class="pane-empty top" ${ms('T1a', '세션 칸 빈 상태')}>${icon('message-square')}<div class="pe-title">이&nbsp;자료의 세션이 없습니다</div><div class="pe-text">튜터에게 질문하면 여기에 생깁니다.</div></div>`;
    }
    return `<div class="sidebar-scroll tu-sess" role="tree" aria-label="세션" ${ms('T1a', '세션 목록(이 자료, 최근 순)')}>${dayGroups({ rename: !tu.sheet && tu.menu !== 'session', deleting: tu.sheet === 'delete' })}</div>`;
  }
  /** Library sidebar section "세션": recent sessions grouped by item (up to 5 items × 3 sessions). */
  const librarySessions = () =>
    `<div class="tu-lib-sessions" ${ms('T1a', '세션 묶음(라이브러리 사이드바, 자료별·최근)')}>
      <div class="section-label">세션</div>
      ${T.recentSessions
        .map((g) => navRow({ label: g.item, ic: 'file-text', children: true, open: true, muted: true }) + g.rows.map((r) => sessionRow(r, { indent: 1 })).join(''))
        .join('')}
    </div>`;
  /** ?sessions=panel: a list that drops from the tutor head's list button over the conversation. */
  const panelSessions = () => `<div class="tu-sessions" role="dialog" aria-label="세션 목록" ${ms('대안', '세션 목록(패널 머리의 목록) (T1a 아님)')}>
      <div class="ts-head">
        <div class="segmented fill" ${ms('대안', '세션 범위(이 자료 · 모든 자료) (T1a 아님)')}><span class="seg is-on">이&nbsp;자료</span><span class="seg">모든 자료</span></div>
        <div class="field small" ${ms('대안', '세션 찾기 (T1a 아님)')}>${icon('search', 'sm')}<span class="placeholder">세션 찾기</span></div>
      </div>
      <div class="ts-list" role="listbox">${dayGroups()}</div>
    </div>`;
  /**
   * Session delete: a simple confirmation, so `dialog.showMessageBox(win, { type: 'warning', buttons: ['취소', '삭제'],
   * defaultId: 0, cancelId: 0 })` as a sheet. Drawn with the sheet grammar (design-spec 6): warning badge, the
   * session as an item card, "삭제" as a danger-text button on the left, 취소 the default (↩ · esc) — the action
   * cannot be undone.
   */
  const deleteSheet = () => `<div class="dialog" role="alertdialog" aria-label="세션 삭제" ${ms('대안', '세션 삭제 확인 시트 (T1a 아님)')}>
      <div class="d-body">
        <div class="d-title"><span class="badge-icon warning">${icon('trash-2')}</span><div><h2>이&nbsp;세션을 삭제하겠습니까?</h2></div></div>
        <p class="d-text">대화와 보낸 범위 기록을 지웁니다. 자료와 필기는 그대로 남습니다. 삭제한 세션은 되돌릴 수 없습니다.</p>
        <div class="card item-card"><span class="thumb">${icon('message-square')}</span>
          <div style="min-width:0"><div class="t-headline ellipsis">cAMP와 칼슘 이온은 어떻게 다른가요?</div><div class="t-footnote c-secondary ellipsis">${esc(T.item)} · 오늘 오전 8:50</div></div></div>
      </div>
      <div class="d-foot"><div class="btn plain danger-text leading">삭제</div><span class="spacer"></span><div class="btn primary" title="↩ · esc">취소</div></div>
    </div>`;

  /**
   * The session row's context menu (design-spec 7.3): native, opened at the pointer on the row. 이름 바꾸기 (↩ on the row),
   * 내보내기… (M9b — `session.export`, spec 2026-11-27 §13.11; drawn with `m=9b`, T1a's sheet keeps its two rows) and
   * 세션 삭제 ⌘⌫ (`item.trash`, undone by the toast).
   */
  const sessionMenu = ({ exportItem = false } = {}) => `<span class="pointer" aria-hidden="true">${icon('mouse-pointer-2', 'sm')}</span>
    <div class="menu" data-pointer-in="session-row" style="width:232px" role="menu" ${exportItem ? ms('M9b', '세션 컨텍스트 메뉴(네이티브 — 이름 바꾸기 · 내보내기… · 세션 삭제 ⌘⌫)') : ms('T1a', '세션 컨텍스트 메뉴(네이티브)')}>
      ${mi('이름 바꾸기')}${exportItem ? mi('내보내기…') : ''}
      <div class="msep"></div>
      ${mi('세션 삭제', { shortcut: '⌘⌫' })}
    </div>`;

  // Consent (state 2) — one company and one agent (T1a: Claude Code → Anthropic), what goes out (ADR-0013's context plus this
  // session's earlier turns and the material's name), the tools that are off, the Learn-only settings (the spike confirmed both:
  // a separate login (S7) and the agent's records in that folder (S8)), and the usage and charges (the signed-in account).
  // No memory sentence: there is no memory before M10.
  const CONSENT_LEAD =
    '튜터는 이&nbsp;Mac에 설치한 에이전트 프로그램 Claude&nbsp;Code로 답합니다. 질문은 Anthropic이 처리합니다. 사용량과 요금은 Claude&nbsp;Code에 로그인한 계정에서 나갑니다.';
  // M8b (spec 10.4, 14): the same card, two sentences changed — 보내는 것 names the time reader's things (a video's frame, the playhead and
  // its subtitle line, the transcript the tutor read), 보내지 않는 것 says when a frame goes.
  const consent8b = params.get('m') === '8b';
  const consent9b = params.get('m') === '9b'; // M9b (spec 2026-11-27 §13.9): T1b's card, the 에이전트의 도구 sentence changed
  const consentT1 = params.get('m') === 't1b' || consent9b;
  const CONSENT_TOOLS_9B = '파일·셸·웹 도구를 끄고, Learn이 허락한 이&nbsp;세션의 자료만 읽게 합니다. 노트와 확인&nbsp;문제는 제안만 하고, 저장은 사용자가 고릅니다.';
  const consentFacts = () => `<dl class="tu-facts">
      <dt>${icon('send')}</dt><dd><div class="f-title">보내는 것</div><div class="f-text">${consentT1 ? '지금 질문, 질문에 붙인 구간·문장·영역·화면, 이&nbsp;세션의 앞선 대화, 세션&nbsp;자료의 이름과 목차, 지금 보는 쪽이나 재생&nbsp;위치와 그때의 자막, 튜터가 세션의 자료에서 찾아 읽은 쪽과 대본' : consent8b ? '지금 질문, 질문에 붙인 구간이나 동영상&nbsp;화면, 이&nbsp;세션의 앞선 대화, 자료의 이름과 목차, 지금 보는 쪽이나 재생&nbsp;위치와 그때의 자막, 튜터가 이&nbsp;자료에서 찾아 읽은 쪽과 대본' : '지금 질문, 질문에 붙인 구간, 이&nbsp;세션의 앞선 대화, 자료의 이름과 목차, 지금 보는 쪽, 튜터가 이&nbsp;자료에서 찾아 읽은 쪽'}</div></dd>
      <dt>${icon('eye-off')}</dt><dd><div class="f-title">보내지 않는 것</div><div class="f-text">${consentT1 ? '세션에 더하지 않은 자료와 라이브러리 전체는 보내지 않습니다. 영역과 동영상&nbsp;화면은 붙이기를 누른 질문에만 보냅니다.' : consent8b ? '다른&nbsp;자료와 라이브러리 전체는 보내지 않습니다. 동영상&nbsp;화면은 ‘지금&nbsp;화면 붙이기’&#8288;를 누른 질문에만 보냅니다.' : '다른&nbsp;자료와 라이브러리 전체는 보내지 않습니다.'}</div></dd>
      <dt>${icon('shield-check')}</dt><dd ${consent9b ? ms('M9b', '동의 카드 · 에이전트의 도구 문장(노트와 확인 문제는 제안만, 저장은 사용자가)') : ''}><div class="f-title">에이전트의 도구</div><div class="f-text">${consent9b ? CONSENT_TOOLS_9B : consentT1 ? '파일·셸·웹 도구를 끄고, Learn이 허락한 이&nbsp;세션의 자료만 읽게 합니다.' : '파일·셸·웹 도구를 끄고, Learn이 허락한 이&nbsp;자료만 읽게 합니다.'}</div></dd>
      <dt>${icon('folder-cog')}</dt><dd><div class="f-title">Learn 전용 설정</div><div class="f-text">에이전트는 평소 설정과 따로, Learn 전용 설정&nbsp;폴더를 씁니다. 그래서 처음 한&nbsp;번 따로 로그인해야 합니다. 에이전트도 대화&nbsp;기록을 이&nbsp;폴더에 남깁니다.</div></dd>
      <dt>${icon('key-round')}</dt><dd><div class="f-title">로그인</div><div class="f-text">로그인 정보는 에이전트 프로그램이 직접 다룹니다. Learn은 이를 보거나 저장하지 않습니다.</div></dd>
    </dl>`;
  const CONSENT_NOTE = '질문마다 보낸 범위가 질문 아래에 표시됩니다.';
  const consentCard = () => `<div class="tu-consent" role="region" aria-label="튜터 사용 동의" ${ms('T1a', '첫 사용 동의(패널 안 카드)')}>
      <div class="c-head"><span class="badge-tile">${icon('graduation-cap')}</span><h2>튜터는 이&nbsp;Mac의 에이전트로 답합니다</h2></div>
      <p class="tu-text">${CONSENT_LEAD}</p>
      ${consentFacts()}
      <p class="tu-text small">${CONSENT_NOTE}</p>
      <div class="c-actions"><span class="btn">나중에</span><span class="btn primary" title="동의 — 카드에 포커스가 있으면 ↩">동의</span></div>
    </div>`;
  const consentSheet = () => `<div class="dialog" role="alertdialog" aria-label="튜터 사용 동의" ${ms('대안', '첫 사용 동의(시트) (T1a 아님)')}>
      <div class="d-body">
        <div class="d-title"><span class="badge-icon">${icon('graduation-cap')}</span><div><h2>튜터는 이&nbsp;Mac의 에이전트로 답합니다</h2></div></div>
        <p class="d-text">${CONSENT_LEAD}</p>
        ${consentFacts()}
        <p class="d-text small">${CONSENT_NOTE}</p>
      </div>
      <div class="d-foot"><span class="spacer"></span><div class="btn" title="esc">나중에</div><div class="btn primary" title="↩">동의</div></div>
    </div>`;
  const tutorOff = () => `<div class="pane-empty" ${ms('T1a', '튜터 꺼짐(동의 전 · 나중에)')}>${icon('graduation-cap')}
      <div class="pe-title">튜터가 꺼져 있습니다</div>
      <div class="pe-text">튜터를 쓰려면 먼저 에이전트에 보내는 범위에 동의해야 합니다. 자료 읽기와 필기는 튜터 없이도 모두 쓸 수 있습니다.</div>
      <div class="btn">튜터 켜기…</div></div>`;

  // Agents (state 3): T1a has one real agent, Claude Code. Its row is in one of five states (spec 4.3, decision order); ?states=all draws
  // all five on one screen (a critique sheet — the app shows the one row in its current state).
  const AGENT_FLAG = {
    ready: ['c-success', 'circle-check', '준비됨'],
    login: ['c-warning', 'log-in', '로그인 필요'],
    missing: ['c-secondary', 'circle-dashed', '설치 안 됨'],
    old: ['c-warning', 'triangle-alert', '지원하지 않는 버전'],
    adapter: ['c-warning', 'plug', params.get('m') === 't1b' ? '연결 도구 필요' : '연결 도구 필요'], // T1b (P-55): "연결 도구" stays on one line at 344
  };
  const AGENT_STATES = ['ready', 'adapter', 'login', 'old', 'missing'];
  const agentOf = (status) => ({ ...T.agents[0], status, ...T.agentStates[status] });
  const CMD_TAG = { adapter: '연결 도구 설치 명령 복사', login: 'Learn 전용 로그인 명령 복사', missing: 'Claude Code 설치 명령 복사' };
  /** A shell command that wraps only between words and after a package scope's "/" — never inside a name. */
  const cmdHtml = (cmd) =>
    cmd
      .replaceAll('Application Support', 'Application\u00a0Support') // the folder's name stays whole on screen; the copied text keeps its ordinary space
      .split(' ')
      .map((w) => w.split(/(?<=\/)/).map((part) => `<span class="nobr">${esc(part)}</span>`).join('<wbr>'))
      .join(' ');
  const agentRow = (a, { focus = false, tag = false, on = true } = {}) => {
    const [c, ic, label] = AGENT_FLAG[a.status];
    const ok = a.status === 'ready';
    const action =
      a.status === 'login' || a.status === 'old' || a.status === 'adapter'
        ? `<span class="btn small a-action" title="${esc(a.name)}의 상태를 다시 확인합니다" ${tag ? ms('T1a', '다시 확인(에이전트 행)') : ''}>다시 확인</span>`
        : '';
    // The command to run in a terminal: code (mono, wraps), with a copy button at its end — a technical value, so only here.
    const cmd = a.cmd
      ? `<span class="a-cmd"><span class="tu-cmd mono">${cmdHtml(a.cmd)}</span><span class="icon-btn sm" title="명령 복사" ${tag ? ms('T1a', CMD_TAG[a.status]) : ''}>${icon('copy', 'sm')}</span></span>`
      : '';
    return `<div class="agent-row ${ok ? '' : 'is-unavailable'}" role="radio" aria-checked="${ok && on}" ${ok ? '' : 'aria-disabled="true"'}>
      <span class="radio ${ok && on ? 'is-on' : ''} ${focus ? 'is-focus' : ''}"></span>
      <span class="a-name"><span class="nobr">${esc(a.name)}</span><span class="inline-flag t-footnote ${c}">${icon(ic, 'sm')}${label}</span></span>
      <span class="a-text">${a.text}</span>${action}${cmd}
    </div>`;
  };
  const fakeAgentRow = (on = false) => `<div class="agent-row" role="radio" aria-checked="${on}"><span class="radio ${on ? 'is-on is-focus' : ''}"></span>
      <span class="a-name">가짜 에이전트<span class="badge-soft warn">개발용</span></span>
      <span class="a-text">정해 둔 답과 인용을 돌려줍니다.</span></div>`;
  function agentPicker() {
    const head = `<div class="tu-title"><span class="tu-section-title">에이전트 고르기</span></div>
      <p class="tu-text">튜터는 이&nbsp;Mac에 설치된 Claude&nbsp;Code로 답합니다. 로그인은 Claude&nbsp;Code에서 합니다.</p>`;
    const dev = `<div ${ms('T1a', '가짜 에이전트(개발·데모 빌드에서만)')}><div class="group-label">개발·데모 빌드에서만 보입니다</div><div class="agent-group dev">${fakeAgentRow(tu.backend === 'fake')}</div></div>`;
    const foot = ({ start = tu.backend === 'fake' ? '가짜 에이전트로 시작' : 'Claude Code로 시작', why = '', searching = false } = {}) =>
      `<div class="tu-foot"><span class="btn plain leading ${searching ? 'is-disabled' : ''}" title="설치된 에이전트를 다시 찾습니다" ${ms('T1a', '에이전트 다시 찾기')}>다시 찾기</span><span class="spacer"></span><span class="btn primary ${why ? 'is-disabled' : ''}" title="${why || '↩'}" ${ms('T1a', '에이전트로 시작')}>${start}</span></div>`;
    if (tu.agents === 'searching') {
      // Transient: shown after 300 ms; the controls stay where they are, disabled. Searching again keeps the rows already found (spec 4.3), disabled.
      return `<div class="tu-scroll">${head}
        <div class="loading tu-searching" ${ms('T1a', '에이전트 찾는 중')}><span class="spinner"></span>에이전트를 찾는 중…</div>
        ${tu.rows ? `<div class="agent-group is-searching" role="radiogroup" aria-label="에이전트" ${ms('T1a', '다시 찾는 중 · 앞의 행은 비활성으로 남음')}>${agentRow(agentOf('ready'), { on: true })}</div>` : ''}
      </div>${foot({ start: '시작', why: '에이전트를 찾는 중입니다', searching: true })}`;
    }
    // list: ready · blocked: none ready (signed out) · none: nothing installed (the install command, no link) · states=all: the five.
    const statuses = tu.states ? AGENT_STATES : [tu.agents === 'none' ? 'missing' : tu.agents === 'blocked' ? 'login' : 'ready'];
    const ready = statuses.includes('ready');
    return `<div class="tu-scroll" ${ms('T1a', tu.states ? '에이전트 고르기 · 행의 다섯 상태(비평용 한 화면)' : '에이전트 고르기(감지된 에이전트와 상태)')}>${head}
        <div class="agent-group" role="radiogroup" aria-label="에이전트">${statuses.map((st) => agentRow(agentOf(st), { focus: st === 'ready' && tu.backend !== 'fake', tag: true, on: tu.backend !== 'fake' })).join('')}</div>
        ${tu.states ? '' : dev}
      </div>${ready ? foot() : foot({ start: '시작', why: 'Claude Code가 준비되지 않았습니다 — 안내를 따른 뒤 다시 확인하세요' })}`;
  }

  // Proposal cards (state 7) — M9 note · check question, M10 memory (ADR-0010 §2 "제안"). The sheet order:
  // discard on the left, confirm on the right.
  // M9b (spec 2026-11-27 N32) retired the "검증 안 됨" card (an unverified place, save off): a place the tutor did not read in that
  // answer is refused by Learn and never becomes a card, so the card always has a verified place.
  const proposalActions = (save) =>
    `<div class="p-actions"><span class="btn small plain leading">버리기</span><span class="spacer"></span><span class="btn small">고치기</span><span class="btn small">${save}</span></div>`;
  const noteCard = ({ st = '' } = {}) => `<div class="proposal ${st}" ${ms('M9', '노트 제안 카드')}>
      <div class="p-head">${icon('sticky-note', 'sm')}노트 제안${cite(42, { title: '노트가 붙을 쪽 · 42쪽으로 이동' })}</div>
      <div class="p-body">증폭 배율 = 각 단계 배율의 곱. 수용체가 G 단백질을 약 100개, 고리화효소가 cAMP를 약 100개 켜면 두 단계로 만 배. 실제로는 끄는 반응 때문에 더 작다.</div>
      ${proposalActions('노트로 저장')}
    </div>`;
  const checkCard = () => `<div class="proposal" ${ms('M9', '확인 문제 카드')}>
      <div class="p-head">${icon('list-checks', 'sm')}확인 문제 제안${cite(42, { title: '문제가 붙을 쪽 · 42쪽으로 이동' })}</div>
      <div class="p-body">수용체 하나가 G 단백질 50개를 켜고, 고리화효소 하나가 cAMP 200개를 만든다면 두 단계의 배율은 얼마입니까?</div>
      <div class="p-meta">정답 · 50 × 200 = 10,000배</div>
      ${proposalActions('문제로 저장')}
    </div>`;
  const memoryCard = () => `<div class="proposal" ${ms('M10', '기억 제안 카드')}>
      <div class="p-head">${icon('brain', 'sm')}기억 제안<span class="badge-soft">추정</span></div>
      <div class="p-body">증폭 배율을 단계 배율의 곱으로 이해했습니다.</div>
      <div class="p-meta">근거<span class="cite" role="link" title="이 세션의 첫 질문으로 이동">${icon('message-square', 'xs')}첫 질문 · 오전 9:31</span></div>
      ${proposalActions('기억에 추가')}
    </div>`;
  const learnNote = (text) => `<div class="tu-learn-note">${icon('info', 'sm')}<span>${text}</span></div>`;

  // Failures (state 8): a request that fails before any answer returns to the composer as a draft, sent from
  // there with ↩ (one way to send); one that fails mid-answer keeps the partial answer and offers "다시 보내기" (not after a lockdown stop).
  const failNotice = (ic, cls, title, text, actions = '', extra = '') =>
    `<div class="tu-notice" role="alert" ${ms('T1a', '실패 안내')}>${icon(ic, cls)}<div class="nt">${title}</div><div class="nt-text">${text}</div>${extra}${actions ? `<div class="nt-actions">${actions}</div>` : ''}</div>`;
  const copyCmd = (cmd, label) =>
    `<div class="nt-cmd"><span class="tu-cmd mono">${cmdHtml(cmd)}</span><span class="icon-btn sm" title="명령 복사" ${ms('T1a', label)}>${icon('copy', 'sm')}</span></div>`;
  const RETRY_BODY = '질문을 보내지 못했습니다. 에이전트 고르기에서 상태를 확인한 뒤 다시 보내세요. 질문은 입력창에 그대로 있습니다.';
  const RESEND = `<span class="btn small" title="같은 질문을 처음부터 다시 묻습니다" ${ms('T1a', '다시 보내기(답 도중 실패)')}>다시 보내기</span>`;
  const PICK = '<span class="btn small">에이전트 고르기…</span>';
  const read42 = tool('book-open-text', '42쪽 읽음', { title: '42쪽 본문을 읽었습니다' });
  function failure() {
    const f = tu.fail;
    // Another session is still receiving its answer: no failure, a waiting line above the composer; the question stays in it.
    if (f === 'busy') return { inner: sessionTitle() + exchange1({ tag: false }), before: waitLine(), composer: composer({ text: Q2, readonly: true }) };
    // After the answer began: the partial text stays (`failed`, or `stopped` for the user's own stop).
    const partial = (foot, { cut = true } = {}) =>
      exchange1({ tag: false }) + userMsg({ text: Q2, scope: true }) + tutorMsg({ tools: [read42], body: `<p>${A2_LEAD.split(',')[0]},${cut ? '<span class="tu-cut"> …</span>' : ''}</p>`, foot });
    if (f === 'agent') {
      return {
        inner: partial(failNotice('circle-alert', 'c-danger', 'Claude Code가 답하는 도중 멈췄습니다', '에이전트 프로그램이 예기치 않게 종료되어 답이 중간에 끊겼습니다. 다시 보내면 에이전트를 다시 시작하고 같은 질문을 처음부터 묻습니다.', RESEND)),
        composer: composer({}),
      };
    }
    if (f === 'lockdown') {
      return {
        inner: partial(failNotice('circle-alert', 'c-danger', '꺼 둔 도구를 쓰려 해 답을 멈췄습니다', 'Claude Code가 Learn이 꺼 둔 도구를 쓰려 했습니다. 에이전트를 업데이트한 뒤 다시 확인하세요.', PICK)),
        composer: composer({ agent: 'old' }),
      };
    }
    if (f === 'interrupted') {
      // Learn quit or crashed mid-answer: found on the next start. The notice stands even when no text had come.
      return {
        inner: exchange1({ tag: false }) + userMsg({ text: Q2, scope: true }) + tutorMsg({ foot: failNotice('circle-alert', 'c-danger', '답을 받는 도중 Learn이 종료되었습니다', '다시 보내면 같은 질문을 처음부터 묻습니다.', RESEND) }),
        composer: composer({}),
      };
    }
    if (f === 'stopped') {
      // The user's own stop: not a failure — the received text as it is, "중지함" under it, no resend.
      return {
        inner: exchange1({ tag: false }) + userMsg({ text: Q2, scope: true }) + tutorMsg({ tools: [read42], body: `<p>${A2_LEAD.split('. ')[0]}. G 단백질은 GTP를 가수분해해</p>`, foot: answerFoot(false, `<span class="t-footnote c-secondary tu-stopped" ${ms('T1a', '중지함 줄')}>중지함</span>`) }),
        composer: composer({}),
      };
    }
    // Before any answer: the draft returns to the composer and the notice stands where the turn would be.
    const before = {
      offline: [failNotice('wifi-off', 'c-warning', '인터넷에 연결되어 있지 않습니다', '질문을 보내지 못했습니다. 연결을 확인한 뒤 입력창에서 ↩로 보내세요. 질문은 입력창에 그대로 있습니다.'), 'ready'],
      login: [
        failNotice('log-in', 'c-warning', 'Claude Code 로그인이 필요합니다', '질문을 보내지 못했습니다. 터미널에서 아래 명령으로 로그인한 뒤 입력창에서 ↩로 보내세요. 질문은 입력창에 그대로 있습니다.', '', copyCmd(T.agentStates.login.cmd, '명령 복사(로그인 안내)')),
        'login',
      ],
      notready: [failNotice('plug', 'c-warning', 'Claude Code가 준비되지 않았습니다', RETRY_BODY, PICK), 'adapter'],
      start: [failNotice('circle-alert', 'c-danger', 'Claude Code가 시작하지 못했습니다', RETRY_BODY, PICK), 'ready'],
      exited: [failNotice('circle-alert', 'c-danger', 'Claude Code가 답하기 전에 멈췄습니다', '답을 받지 못했습니다. 잠시 뒤 입력창에서 ↩로 다시 보내세요. 질문은 입력창에 그대로 있습니다.'), 'ready'],
    }[f];
    return { inner: sessionTitle() + exchange1({ tag: false }) + before[0], composer: composer({ text: Q2, focus: true, agent: before[1] }) };
  }

  /** The tutor panel: head, optional fake-backend strip, body, composer, overlays. */
  const panel = ({ head = {}, line = '', body, comp = '', overlay = '', tooltip = '' }) => `${inspHead(head)}${fakeBanner()}${line}${body}${comp}${overlay}${tooltip}`;
  /** 정보 mode: the approved item panel under the same 44 px head (no tutor buttons). In the reader the item is open, so no "열기". */
  const infoPanel = ({ reader = false, tooltip = '' } = {}) => {
    let item = inspectorItem();
    if (reader) {
      item = item
        .replace('<div class="btn primary" title="열기 ↩">열기</div>', '')
        .replace(/<span class="num">(\d+ \/ \d+쪽)<\/span>에서 멈춤 · [^<]*/, '지금 <span class="num">$1</span>');
    }
    return `${inspHead({ mode: 'info', hover: 'tutor' })}${item}${tooltip}`;
  };

  /** The library sheet is not T1a (J1: the tutor lives in the PDF reader only): its parts carry the J1 mark; the sessions group in its sidebar is T1a's. */
  const asJ1 = (html) => html.replace(/data-ms="T1a" data-ms-label="([^"]*)"/g, 'data-ms="J1" data-ms-label="$1 (T1a 아님)"');

  function tutorScreen() {
    if (params.get('m') === 't1b') return tutorT1b();
    if (params.get('m') === '9b') return tutor9b();
    document.documentElement.dataset.msg = tu.msg;
    document.documentElement.dataset.page = tu.page ?? (M.isDark() ? 'dark' : 'original'); // the reader's default page colour unless ?page=
    const s = tu.state;
    const convo = (inner, opts = {}) => panel({ body: thread(inner, opts.thread), comp: (opts.before ?? '') + composer(opts.comp), ...opts.panel });
    // With the no-text notice the body says only what is true: no pages can be verified (a scan has no text to select either).
    const emptyBody = tu.text === 'empty' ? '이&nbsp;자료에 대해 물어보세요. 튜터는 일반&nbsp;지식으로 답하고, 답의 쪽은 확인되지 않습니다.' : tu.text ? '이&nbsp;자료에 대해 물어보세요. 본문에서 구간을 선택하면 질문에 붙지만, 답의 쪽은 확인되지 않습니다.' : '이&nbsp;자료에 대해 물어보세요. 본문에서 구간을 선택하면 질문에 붙고, 답에는 근거가 된 쪽이 함께 표시됩니다.';
    const emptySession = `<div class="pane-empty" ${ms('T1a', '빈 세션')}>${icon('file-text')}<div class="pe-title">${esc(T.item)}</div><div class="pe-text">${emptyBody}</div></div>`;

    if (tu.view === 'library') {
      const libToggle = ['M4', '오른쪽 패널 보기·가리기(T1a 이름)'];
      if (tu.mode === 'info') {
        // The library remembers 정보: the approved item panel with the mode switch above it.
        return M.windowShell({
          tabs: M.standardTabs('library'),
          sidebar: librarySidebar({ extra: librarySessions(), collapsed: true }),
          main: libraryHeader({ toggleTitle: SLOT_TOGGLE(true), toggleMs: libToggle }) + libraryTable({ selectedIds: [1], focused: true }),
          inspector: asJ1(infoPanel({ tooltip: tip('mode-tutor', '튜터', '⌃⌘2') })),
          cls: 'has-modes',
        });
      }
      // The one library sheet of the tutor: tutor mode beside the table, sessions grouped by item in the sidebar.
      const p = asJ1(convo(sessionTitle({ item: true }) + exchange1({}), { thread: { end: false }, comp: { focus: true, material: true } }));
      return M.windowShell({
        tabs: M.standardTabs('library'),
        sidebar: librarySidebar({ extra: librarySessions(), collapsed: true }),
        main: libraryHeader({ toggleTitle: SLOT_TOGGLE(true), toggleMs: libToggle }) + libraryTable({ selectedIds: [1], focused: false }),
        inspector: p,
        cls: 'has-tutor',
        style: `--tutor-w:${tu.width}px`,
      });
    }
    if (tu.menu === 'agent') {
      return readerWindow({ panel: convo(sessionTitle() + exchange1({}), { thread: { end: false }, comp: { menuOpen: true }, panel: { overlay: agentMenu() } }) });
    }
    if (tu.menu === 'session') {
      return readerWindow({ panel: convo(sessionTitle() + exchange1({})), nav: 'sessions', navList: readerSessions(), overlays: `${sessionMenu()}<div class="sim-note">네이티브&nbsp;메뉴입니다. 모양은 시스템이 그립니다.</div>` });
    }
    switch (s) {
      case 1:
        if (tu.mode === 'info') {
          // 정보 in the reader: the slot narrows to 정보's own width (320) and the page is fitted again.
          return readerWindow({ panel: infoPanel({ reader: true, tooltip: tip('mode-tutor', '튜터', '⌃⌘2') }), slotW: 320, tutorMode: false });
        }
        return readerWindow({
          panel: panel({ head: { hover: 'info' }, body: thread(sessionTitle() + exchange1({}), { end: false }), comp: composer({}), tooltip: tip('mode-info', '정보', '⌃⌘1') }),
        });
      case 2:
        if (tu.consent === 'sheet') return readerWindow({ panel: panel({ head: { buttons: false }, body: tutorOff() }), overlays: consentSheet() });
        return readerWindow({ panel: panel({ head: { buttons: false }, body: tu.later ? tutorOff() : `<div class="tu-scroll">${consentCard()}</div>` }) });
      case 3:
        return readerWindow({
          panel: panel({ head: { buttons: false }, body: agentPicker() }),
          overlays: tu.states ? '<div class="sim-note">비평용&nbsp;판 — 앱은 이&nbsp;행 하나를 지금 상태로 보입니다</div>' : '',
        });
      case 4:
        // A PDF without readable text: the line above the empty session; the selection cannot attach (no text), asking is not blocked.
        if (tu.text) return readerWindow({ panel: panel({ head: { newDisabled: true }, line: textNote(tu.text), body: emptySession, comp: composer({ focus: true }) }), stageOpts: { scan: tu.text === 'empty' }, overlays: tu.text === 'empty' ? '<div class="sim-note">스캔한&nbsp;쪽 — 글자 층 없음, 그림은 예시</div>' : '' });
        // A selection across pages attaches the first page's text only; the chip's tooltip says so.
        if (tu.attach === 'multipage') {
          return readerWindow({
            panel: panel({
              head: { newDisabled: true },
              body: emptySession,
              comp: composer({ attach: true, attachHover: true, focus: true }),
              tooltip: tip('attach-chip', '질문에 붙은 구간 · 42쪽 — 질문과 함께 보냅니다', '', { place: 'above', note: '여러 쪽에 걸친 선택은 첫 쪽의 글만 붙습니다.' }),
            }),
            stageOpts: { attached: true },
          });
        }
        return readerWindow({
          panel: panel({ head: { newDisabled: true }, body: emptySession, comp: composer({ attach: true, focus: true }) }),
          stageOpts: { attached: true },
        });
      case 6:
        return readerWindow({
          panel: convo(exchange1({ current: 2 }) + userMsg({ text: Q2, scope: true }) + answer2({ done: true, tag: true, reasked: tu.reground }) + (tu.reground ? regroundTurn() : '')),
          page: '41',
          current: 41,
          stageOpts: { pages: [41, 42], ring: 41 },
        });
      case 7:
        return readerWindow({
          panel: convo(
            answer1({}) +
              userMsg({ text: Q3, scope: true }) +
              tutorMsg({ tools: [tool('book-open-text', '42쪽 읽음', { title: '42쪽 본문을 읽었습니다' })], body: '<p>아래처럼 정리해 보았습니다.</p>',
                foot: learnNote('제안은 저장하기 전까지 노트·문제·기억에 더해지지 않습니다.') + noteCard() + checkCard() + memoryCard(),
              }),
          ),
        });
      case 8: {
        const f = failure();
        return readerWindow({ panel: panel({ body: thread(f.inner), comp: (f.before ?? '') + f.composer }) });
      }
      case 9: {
        const overlays = tu.sheet === 'delete' ? deleteSheet() : '';
        if (tu.sessions === 'panel') {
          return readerWindow({ panel: panel({ head: { sessionsOn: true }, body: thread(sessionTitle() + exchange1({})), comp: composer({}), overlay: panelSessions() }), overlays });
        }
        if (tu.empty) {
          return readerWindow({
            panel: panel({ head: { newDisabled: true }, body: emptySession, comp: composer({}) }),
            nav: 'sessions',
            navList: readerSessions(),
          });
        }
        return readerWindow({ panel: convo(sessionTitle() + exchange1({})), nav: 'sessions', navList: readerSessions(), overlays });
      }
      case 10: {
        // design-spec 2.5 (T1a values, reader minimum 440): the slot first shrinks to 320 from a window of 1060 (240 + 380 + 440), folds
        // below 1000 (240 + 320 + 440); opening it in a narrow window folds the sidebar (automatic, not saved; the side opened last
        // wins). Measured in the app at implementation (8.10) — until then these are the table's numbers.
        const w = tu.fold === '960' ? 960 : tu.fold === 'shrunk' ? 1040 : 980;
        const c = (inner) => convo(inner);
        const notes = {
          collapsed: '창 980 · 240 + 320 + 리더 440 = 1000에 못 미쳐 오른쪽 패널이 접혔습니다(튜터는 1060 아래에서 줄고 1000 아래에서 접힙니다) — 리더 740',
          shrunk: '창 1040 · 240 + 380 + 리더 440 = 1060에 못 미쳐 튜터가 360으로 줄었습니다(최소 320까지) — 리더 440',
          open: '창 980 · 튜터를 펼치면 사이드바가 접힙니다(자동, 저장하지 않음) — 리더 600 + 튜터 380 · 여기서 사이드바를 펼치면 튜터가 접힙니다',
          960: '창 960(최소) · 슬롯이 접혀 있으면 리더 720, 튜터를 펼치면 사이드바가 접히고 리더 580',
        };
        const win =
          tu.fold === 'collapsed'
            ? readerWindow({ panel: null, winW: w, desktop: true, mainTip: tip('slot-toggle', '오른쪽 패널 보기', '⌥⌘I') })
            : tu.fold === 'shrunk'
              ? readerWindow({ panel: c(sessionTitle() + exchange1({})), slotW: 360, winW: w, winH: 700, desktop: true })
              : readerWindow({ panel: c(sessionTitle() + exchange1({})), noSidebar: true, winW: w, winH: tu.fold === '960' ? 640 : 700, desktop: true });
        return `<div class="desktop">${win}<div class="sim-note">${notes[tu.fold]}</div></div>`;
      }
      default: {
        // 5: conversation, answer streaming — or, scrolled up (&scrolled=1), the "최신으로" button over the composer.
        const inner = sessionTitle() + exchange1({ open: !tu.scrolled }) + userMsg({ text: Q2, scope: true }) + answer2({});
        return readerWindow({
          panel: tu.scrolled ? convo(inner, { thread: { end: false }, before: latestBtn(), comp: { streaming: true } }) : convo(inner, { comp: { streaming: true } }),
        });
      }
    }
  }

  // ── Components board, part 4: tutor chips, lines, cards, composer ─────────
  function tutorBoard() {
    const row = (label, html, cls = '') => `<div class="state-row ${cls}"><span class="lbl">${label}</span>${html}</div>`;
    const fmts = (st) => ['page', 'p', 'icon'].map((f) => cite(42, { fmt: f, st })).join('');
    return `<div class="board">
      <header><h1>컴포넌트 상태 3 — 튜터</h1><p>인용 칩 · 도구 칩 · 보낸 범위 줄 · 제안 카드 · 입력창의 기본 · 호버 · 누름 · 포커스 · 비활성 · 검증 안 됨. 튜터 패널의 면(--bg-content) 위와 말풍선 안.</p></header>
      <div class="board-grid">
        <div class="tu-col">
          <section class="panel">
            <h3>인용 칩 — 쪽 · p. · 아이콘 + 숫자</h3>
            ${row('기본', `${fmts('')}<span class="cite" title="18:20으로 이동">${icon('clock', 'xs')}18:20</span><span class="note">시간(M8, 이 보드에만)</span>`)}
            ${row('호버', fmts('is-hover'))}
            ${row('누름', fmts('is-pressed'))}
            ${row('지금 위치', `${fmts('is-current')}<span class="note">누른 뒤 리더가 보여 주는 인용</span>`)}
            ${row('포커스', fmts('is-focus'))}
            ${row('비활성', `${fmts('is-disabled')}<span class="note">자료 원본이 없음 · 이유는 툴팁</span>`)}
            ${row('검증 안 됨', `${unverified(57)}${unverified(57, { st: 'is-hover' })}${unverified(57, { st: 'is-focus' })}<span class="note">기본 · 호버 · 포커스 — 누를 수 없음, 툴팁만</span>`)}
          </section>
          <section class="panel" data-msg="bubble">
            <h3>말풍선 안 — 기본 · 호버 · 누름 · 지금 위치 · 포커스 · 검증 안 됨(기본·호버)</h3>
            ${row('사용자', `<div class="tu-msg user"><div class="bubble"><p>${['', 'is-hover', 'is-pressed', 'is-current', 'is-focus'].map((st) => cite(42, { st })).join('')}</p></div></div>`)}
            ${row('튜터', `<div class="tu-msg tutor"><div class="body"><p>${['', 'is-hover', 'is-pressed', 'is-current', 'is-focus'].map((st) => cite(42, { st })).join('')}${unverified(57)}${unverified(57, { st: 'is-hover' })}</p></div></div>`)}
          </section>
          <section class="panel">
            <h3>제안 카드(M9b) — 기본 · 정답 접힘</h3>
            ${proposal9b({ kind: 'note', place: PL9.p41para, text: P9.note41, id: 'bp1' })}
            ${proposal9b({ kind: 'check', place: PL9.p42, q: P9.check.q, a: P9.check.a, id: 'bp2' })}
          </section>
        </div>
        <div class="tu-col">
          <section class="panel">
            <h3>도구 칩 · 보낸 범위 줄(선택 · 자료)</h3>
            ${row('완료', tool('book-open-text', '41–42쪽 읽음') + tool('text-select', '선택한 구간 확인'))}
            ${row('진행 중', tool('', '43쪽 읽는 중', { st: 'is-running' }))}
            ${row('실패', tool('circle-alert', '쪽을 읽지 못함', { st: 'is-failed' }))}
            ${row('포커스', `${tool('book-open-text', '41–42쪽 읽음', { st: 'is-focus' })}<span class="note">누를 수 없는 상태 표시 · 호버와 포커스는 툴팁만</span>`)}
            ${row('범위 · 호버', `${scopeLine({ sel: 1 })}${scopeLine({ sel: 0 }, { st: 'is-hover' })}<span class="note">선택 1 · 선택 0</span>`)}
            ${row('포커스', `${scopeLine({ sel: 1 }, { st: 'is-focus' })}<span class="note">보내지 못한 요청에는 범위 줄이 없다</span>`)}
            <div class="state-row" style="align-items:flex-start"><span class="lbl">펼침</span><div class="tu-msg" style="flex:1 1 auto">${scopeLine({ sel: 1 }, { open: true, list: scopeList() })}</div></div>
          </section>
          <section class="panel">
            <h3>제안 카드(M9b) — 정답 보기 · 꺼진 저장 · 상태 줄</h3>
            ${row('정답 보기', `<div class="proposal p-swatch">${['', 'is-hover', 'is-focus', 'is-pressed'].map((st) => answerBtn9(false, '', st)).join('')}</div>`)}
            ${row('펼침', `<div class="proposal p-swatch">${answerBtn9(true)}<span class="p-answer">정답 · ${esc(P9.check.a)}</span></div>`)}
            ${row('꺼진 저장', `<div class="proposal p-swatch"><span class="ring-wrap"><span class="btn small primary is-disabled">노트로 저장</span></span><span class="tooltip is-static">노트로 저장<span class="why">답을 받는 중입니다</span></span></div>`)}
            ${okLine9('note', PL9.p42para, 'bps1', 'is-hover')}
            ${removedLine9('note')}
            ${dismissedLine9('is-hover')}
            ${dismissedLine9('is-focus')}
            <div class="state-row t-caption c-tertiary">정답 보기는 기본 · 호버 · 포커스 · 누름. 꺼진 저장의 링은 흐리지 않고(감싸개) 이유는 툴팁. 카드 자체는 포커스를 받지 않는다</div>
          </section>
        </div>
        <div class="tu-col">
          <section class="panel">
            <h3>입력창 — 비어 있음 · 입력 중(첨부) · 답하는 중 · 비활성</h3>
            ${composer({ tag: false })}
            ${composer({ tag: false, attach: true, focus: true, text: Q1 })}
            ${composer({ tag: false, streaming: true })}
            ${composer({ tag: false, disabled: true })}
            ${row('칩', `<div class="attach">${icon('text-quote', 'sm')}<span class="ellipsis" style="max-width:100px">42쪽 · ${esc(T.selection.text)}</span><span class="x">${icon('x', 'xs')}</span></div><div class="attach is-hover">${icon('text-quote', 'sm')}<span>호버</span><span class="x">${icon('x', 'xs')}</span></div><div class="attach ctx">${icon('file-text', 'sm')}<span>자료</span></div>`)}
          </section>
          <section class="panel">
            <h3>모드 전환 · 실패 안내</h3>
            ${row('호버 · 포커스', `<div class="segmented mode"><span class="seg is-hover">정보</span><span class="seg is-on">튜터</span></div><div class="segmented mode is-focus"><span class="seg">정보</span><span class="seg is-on">튜터</span></div>`)}
            ${failNotice('wifi-off', 'c-warning', '인터넷에 연결되어 있지 않습니다', '질문을 보내지 못했습니다. 연결을 확인한 뒤 입력창에서 ↩로 보내세요.')}
          </section>
        </div>
      </div>
    </div>`;
  }

  // ── Components board, part 5: tutor lists, radio, agent menu ─────────────
  function tutorBoardLists() {
    const row = (label, html) => `<div class="state-row"><span class="lbl">${label}</span>${html}</div>`;
    const sess = (label, extra = {}) => navRow({ label, ic: 'message-square', ...extra });
    return `<div class="board">
      <header><h1>컴포넌트 상태 4 — 튜터 목록 · 선택</h1><p>라디오 · 에이전트 행 · 세션 행 · 에이전트 메뉴. 세션 행은 사이드바 행과 같은 문법(선택 규칙 3.1, 키보드 커서 6절)이고, 지우기는 ⌘⌫와 네이티브 컨텍스트 메뉴뿐이다.</p></header>
      <div class="board-grid">
        <div class="tu-col">
          <section class="panel">
            <h3>라디오</h3>
            ${row('끔 · 켬', `<span class="radio"></span><span class="radio is-on"></span>`)}
            ${row('포커스', `<span class="radio is-focus"></span><span class="radio is-on is-focus"></span>`)}
            ${row('비활성', `<span class="radio" style="opacity:.45"></span><span class="note">준비되지 않은 에이전트 · 이유는 행의 글</span>`)}
          </section>
          <section class="panel">
            <h3>에이전트 행(Claude Code) — 준비됨(선택·포커스) · 연결 도구 필요 · 로그인 필요 · 지원하지 않는 버전 · 설치 안 됨 · 개발용</h3>
            <div class="agent-group">${AGENT_STATES.map((st) => agentRow(agentOf(st), { focus: st === 'ready' })).join('')}</div>
          </section>
        </div>
        <div class="tu-col">
          <section class="panel on-sidebar">
            <h3>세션 행(사이드바)</h3>
            ${sess('기본 · ‘각 단계 배율의 곱’이 무슨 뜻인지')}
            ${sess('호버', { cls: 'is-hover' })}
            ${sess('선택 · 포커스 없음', { selected: true })}
            ${sess('선택 · 포커스', { selected: true, focused: true })}
            ${sess('키보드 커서(선택 안 됨)', { cursor: true })}
            ${renameRow({ title: '이름 바꾸기(제자리)' })}
            ${sessionRow({ title: '정해 둔 답으로 시험한 세션', at: '오늘 오전 9:12 · 가짜 에이전트' }, { ic: 'flask-conical' })}
            <span class="note">시간은 행에 쓰지 않는다 — 날 묶음(오늘 · 어제 · 지난 7일)이 날을, 툴팁이 시간을 말한다</span>
          </section>
          <section class="panel">
            <h3>세션 행(패널 목록)</h3>
            ${sess('선택 · 포커스 없음', { selected: true })}
            ${sess('호버', { cls: 'is-hover' })}
            ${renameRow({ title: '이름 바꾸기(제자리)' })}
          </section>
          <section class="panel">
            <h3>입력창 위 · 대화 열 아래 · 답 아래 줄</h3>
            ${row('기다림', `<div style="flex:1 1 auto">${waitLine()}</div>`)}
            ${row('최신으로', latestBtn('static'))}
            ${row('중지함', `<div class="tu-msg" style="flex:1 1 auto">${answerFoot(false, '<span class="t-footnote c-secondary tu-stopped">중지함</span>')}</div>`)}
            ${row('끊김', `<div class="tu-msg" style="flex:1 1 auto">${answerFoot(false, '<span class="t-footnote c-secondary tu-stopped">답이 길이 한도에서 끊겼습니다.</span>')}</div>`)}
            ${row('안내 줄', `<div style="flex:1 1 auto">${textNote('locked')}</div>`)}
          </section>
        </div>
        <div class="tu-col">
          <section class="panel">
            <h3>에이전트 메뉴(입력창 단추, 웹 팝업)</h3>
            <div class="menu static-menu" role="menu">
              ${agentMenuItems().replace(mi('에이전트 고르기…'), mi('에이전트 고르기…', { active: true }))}
            </div>
            <div class="menu static-menu" role="menu">
              ${agentMenuItems('login')}
            </div>
            <span class="note">아래 공간이 없으면 단추 위 4px에 연다. 준비되지 않은 항목은 "Claude Code — 상태"로 비활성, 이유는 툴팁. 가짜 에이전트는 개발·데모 빌드에서만.</span>
          </section>
          <section class="panel">
            <h3>에이전트 단추(입력창)</h3>
            ${row('준비됨', `<span class="btn small plain has-menu tu-agent">Claude Code${icon('chevron-down', 'xs')}</span>`)}
            ${row('누름', `<span class="btn small plain has-menu tu-agent is-pressed">Claude Code${icon('chevron-down', 'xs')}</span>`)}
            ${row('준비 안 됨', `<span class="btn small plain has-icon has-menu tu-agent warn">${icon('log-in', 'sm')}Claude Code · 로그인 필요${icon('chevron-down', 'xs')}</span>`)}
            ${row('가짜', `<span class="btn small plain has-icon has-menu tu-agent fake">${icon('flask-conical', 'sm')}가짜 에이전트${icon('chevron-down', 'xs')}</span>`)}
          </section>
          <section class="panel">
            <h3>에이전트 행 — 개발용(개발·데모 빌드에서만)</h3>
            <div class="agent-group dev">${fakeAgentRow()}</div>
          </section>
        </div>
      </div>
    </div>`;
  }

  // ── M7c: the image reader ──────────────────────────────────────────────────────────────────────────────────────────
  const NO_PAGES_SIDEBAR = `<div class="pane-empty top" ${ms('M7c', '쪽 없음 안내(이미지 리더의 사이드바, 모든 상태)')}>${icon('image')}<div class="pe-title">이미지에는 쪽이 없습니다</div></div>`;

  function imageZoomMenu(mode) {
    return `<div class="menu" data-anchor="zoom-btn" style="width:232px" role="menu" ${ms('M7c', '이미지 확대 메뉴(창에 맞춤 · 너비에 맞춤 · 실제 크기 · 확대 · 축소)')}>
      ${mi('창에 맞춤', { check: mode === 'fit' })}${mi('너비에 맞춤', { check: mode === 'width' })}${mi('실제 크기', { shortcut: '⌘0' })}
      <div class="msep"></div>
      ${mi('확대', { shortcut: '⌘+' })}${mi('축소', { shortcut: '⌘−' })}
    </div>`;
  }

  function imageViewMenu({ bg }) {
    return `<div class="menu" data-anchor="view-btn" data-align="end" style="width:232px" role="menu" ${ms('M7c', '이미지 보기 메뉴(배경 · 회전)')}>
      <div class="mhead">배경</div>${mi('밝게', { check: bg === 'light' })}${mi('어둡게', { check: bg === 'dark' })}${mi('체크무늬', { check: bg === 'checker' })}
      <div class="msep"></div>
      ${mi('시계 방향으로 회전', { shortcut: '⌘R' })}${mi('반시계 방향으로 회전', { shortcut: '⌘L' })}
    </div>`;
  }

  function imageToolbar({ zoom, menu, disabled, note = '' }) {
    const dis = disabled ? 'is-disabled' : '';
    return `<div class="reader-toolbar image" role="toolbar" aria-label="이미지 도구">
      <div class="l">${note ? `<span class="image-note">${note}</span>` : ''}</div>
      <div class="zoom-field ${dis}" id="zoom-btn" ${ms('M7c', '이미지 확대 필드·▾ 단추')}>
        <div class="field" title="확대 비율">${zoom}</div>
        <span class="icon-btn sm ${menu === 'zoom' ? 'is-pressed' : ''} ${dis}" id="zoom-menu-btn" title="확대 메뉴">${icon('chevron-down', 'xs')}</span>
      </div>
      <div class="r"><span class="btn small plain has-menu ${menu === 'view' ? 'is-pressed' : ''} ${dis}" id="view-btn" title="보기" ${ms('M7c', '이미지 보기 ▾ 단추')}>보기${icon('chevron-down', 'xs')}</span></div>
    </div>`;
  }

  function imageNotice(kind, file) {
    return {
      error: `<div class="notice" role="status" ${ms('M7c', '이미지 그릴 수 없음(Finder에서 보기 · 기본 앱으로 열기)')}>
            <div class="glyph">${icon('image-off', 'xl')}</div>
            <h2>이 이미지를 표시할 수 없습니다</h2>
            <p>파일 내용이 손상되었거나 그릴 수 없는 형식입니다. 원본 파일은 그대로 보관됩니다. 다른 사본이 있으면 다시 가져오세요.</p>
            <div class="file">${file}</div>
            <div class="actions"><div class="btn has-icon" title="⇧⌘R">${icon('folder-search')}Finder에서 보기</div><div class="btn has-icon">${icon('external-link')}기본 앱으로 열기</div></div>
          </div>`,
      missing: `<div class="notice" role="status" ${ms('M3', '원본 없음(다시 연결)')}>
            <div class="glyph warning">${icon('link-2-off', 'xl')}</div>
            <h2>원본&nbsp;파일을 찾을 수 없습니다</h2>
            <p>외부 연결 자료입니다. 파일을 옮겼거나 이름을 바꿨다면 새&nbsp;위치를 지정하세요. 필기와&nbsp;태그는 그대로 남아 있습니다.</p>
            <div class="file mono" title="/Users/seojin/Downloads/seminar/slide-capture.png">~/Downloads/seminar/slide-capture.png</div>
            <div class="actions"><div class="btn primary">다시 연결…</div><div class="btn">라이브러리로 돌아가기</div></div>
          </div>`,
      trashed: `<div class="notice" role="status" ${ms('M6', '리더 휴지통 안내(복원·라이브러리로 돌아가기)')}>
            <div class="glyph">${icon('trash-2', 'xl')}</div>
            <h2>이&nbsp;자료는 휴지통에 있습니다</h2>
            <p>복원하면 이&nbsp;자리에서 다시 엽니다.</p>
            <div class="actions"><div class="btn primary" title="↩">복원</div><div class="btn">라이브러리로 돌아가기</div></div>
          </div>`,
    }[kind];
  }

  function imageWindow() {
    const q = (k) => params.get(k);
    const w = Number(q('w')) || 1440;
        const menu = ['zoom', 'view'].includes(q('menu')) ? q('menu') : null;
    const dead = ['error', 'missing', 'trashed'].includes(state) ? state : null;
    const loading = state === 'loading';
    const img = IMAGES[['small', 'transparent', 'diagram'].includes(q('img')) ? q('img') : 'photo'];
    const bg = ['light', 'dark', 'checker'].includes(q('bg')) ? q('bg') : M.isDark() ? 'dark' : 'light';
    const rotate = q('rotate') === '90' ? 90 : 0;
    const mode = q('zoom') === 'width' ? 'width' : q('zoom') === '400' ? '400' : 'fit';
    const title = dead === 'missing' ? '세미나 슬라이드 캡처' : img.title;

    // The stage: the window less the sidebar (240) and the 52 px tab strip and 44 px toolbar; no item panel in the reader.
    const sw = w - 240;
    const sh = (w < 1440 ? 768 : 900) - 52 - 44;
    const [rw, rh] = rotate ? [img.h, img.w] : [img.w, img.h];
    const fit = Math.min(1, (sw - 48) / rw, (sh - 48) / rh);
    const scale = mode === 'width' ? (sw - 48) / rw : mode === '400' ? 4 : fit;
    const zoomLabel = loading ? '…' : `${Math.round(scale * 100)}%`;

    let stage;
    let note = '';
    if (dead) {
      stage = `<div class="pdf-stage"><div class="stage-center">${imageNotice(dead, 'receptor_fluorescence_0412.jpg · 6.8 MB')}</div></div>`;
    } else if (loading) {
      // The picture is not drawn before the saved place is applied; only the stage's ground.
      stage = `<div class="image-stage" data-bg="${bg}" role="region" tabindex="0" aria-label="이미지" aria-busy="true"></div>`;
    } else {
      const dw = rw * scale;
      const dh = rh * scale;
      let pic;
      let extra = '';
      if (mode === '400') {
        // 400 %: the stage shows a 300 × 201 part of the picture around the saved centre.
        const vw = sw / 4;
        const vh = sh / 4;
        const cx = Number(q('cx')) || 0.62;
        const cy = Number(q('cy')) || 0.43;
        pic = `<div class="image-pic" style="left:0;top:0;width:${sw}px;height:${sh}px">${img.draw({ width: sw, height: sh, view: [Math.round(cx * img.w - vw / 2), Math.round(cy * img.h - vh / 2), vw, vh] })}</div>`;
        extra = `<span class="image-hand" style="left:${Math.round(sw / 2 - 12)}px;top:${Math.round(sh / 2 - 12)}px">${icon('grab', 'lg')}</span>`;
        note = '목업 메모 · 커서 grab · 끄는 동안 grabbing — 그림이 무대보다 클 때만';
      } else {
        const left = Math.max(24, (sw - dw) / 2);
        const top = dh + 48 <= sh ? (sh - dh) / 2 : 24;
        pic = rotate
          ? `<div class="image-pic rot" style="left:${left}px;top:${top}px;width:${dw}px;height:${dh}px"><svg-slot></svg-slot></div>`.replace(
              '<svg-slot></svg-slot>',
              img.draw({ width: img.w * scale, height: img.h * scale }).replace('<svg ', `<svg style="margin:${-(img.h * scale) / 2}px 0 0 ${-(img.w * scale) / 2}px;transform:rotate(${rotate}deg)" `),
            )
          : `<div class="image-pic" style="left:${left}px;top:${top}px;width:${dw}px;height:${dh}px">${img.draw({ width: dw, height: dh })}</div>`;
        if (mode === 'width' && dh + 48 > sh) note = '목업 메모 · 너비에 맞춤 — 그림이 무대보다 길어 세로로 스크롤합니다';
        if (mode === 'fit' && img === IMAGES.small) note = '목업 메모 · 작은 이미지는 키우지 않습니다 — 창에 맞춤도 100%';
        if (img === IMAGES.diagram) note = '목업 메모 · 흰 바탕 그림 · 테두리와 그림자 없음';
      }
      stage = `<div class="image-stage ${mode === '400' ? 'is-grab' : ''}" data-bg="${bg}" role="region" tabindex="0" aria-label="이미지" ${ms('M7c', '이미지 무대(스크롤 · 끌기 · 핀치)')}>${pic}${extra}</div>`;
    }

    const toolbar = dead ? '' : imageToolbar({ zoom: zoomLabel, menu, disabled: loading, note });
    const main = `${toolbar}<div class="reader-body">${stage}</div>`;
    let overlays = '';
    if (menu === 'zoom') overlays = imageZoomMenu(mode);
    else if (menu === 'view') overlays = imageViewMenu({ bg });
    // R46: the ▾ is disabled with a reason, so its tooltip is the name and the reason in secondary colour (design-spec 6), as the app's.
    else if (loading) overlays = `<span class="tooltip" data-anchor="zoom-menu-btn" role="tooltip">확대 메뉴<span class="why">이미지를 여는 중입니다</span></span>`;

    const tabs = [
      { id: 'library', title: '라이브러리', icon: 'library-big', home: true },
      { id: 'r-open', title, icon: 'image', active: true },
    ];
    const shell = (extra = {}) =>
      M.windowShell({ tabs, tabsCls: 'm7b', sidebar: NO_PAGES_SIDEBAR, main, inspector: null, overlays, ...extra });
    if (w >= 1440) return shell();
    return `<div class="desktop">${shell({ style: `--win-w:${w}px;--win-h:768px` })}<div class="sim-note">창 ${w} · 사이드바 240 + 이미지 ${w - 240} — 항목 패널이 없어 도구 막대는 확대 필드와 보기 ▾뿐입니다. 맞춤은 창 크기에 맞춰 다시 계산합니다</div></div>`;
  }

  // ── Render entry ───────────────────────────────────────────────────────────
  // ── M8b (docs/superpowers/specs/2026-11-26-m8b-audio-video-tutor-design.md §5, §6, §8–§10, §15) ────────────────────────────
  // The audio reader (`media=audio`), the tutor beside the video and the audio reader (`tutor=1`), time citations, tool and
  // sent-scope lines, the still frame (`frame=…`). Both readers are `reader-video.html?m=8b`; the tutor's parts are the approved
  // T1a ones (composer, bubbles, chips, notices, the sent-scope line, the session list), so the product reads as one. Scene
  // parameters are listed at the top of this file.
  const MEDIA8B = {
    video: { ic: 'clapperboard', title: '강의 04 · 세포 신호', plain: '강의 05 · 2차 전령', failed: '수용체 탈감작 세미나 녹화' },
    audio: { ic: 'audio-lines', title: '세포막 강의 녹음', plain: '연구실 세미나 녹음', failed: '수용체 탈감작 세미나 녹음' },
  };
  const itemTitle8b = (o) => MEDIA8B[o.audio ? 'audio' : 'video'][o.st === 'unplayable' ? 'failed' : o.nosubs ? 'plain' : 'title'];
  const timeNav8b = () => (params.get('nav') === 'sessions' ? 'sessions' : 'transcript');

  /** The reader sidebar's 세션 칸 for a time item: T1a's list, the item's own sessions. */
  const timeSessions8b = (o) =>
    `<div class="sidebar-scroll tu-sess" role="tree" aria-label="세션" ${ms('M8b', '세션 칸(이 자료의 세션 — T1a의 목록 그대로)')}>${D.timeSessions[o.audio ? 'audio' : 'video']
      .map((g) => `<div class="section-label">${g.group}</div>` + g.rows.map((r) => sessionRow(r, { selected: !!r.current })).join(''))
      .join('')}</div>`;

  /** The library sidebar's 세션 묶음 with the audio item's line (spec 3.5): groups by item, the audio item's session first. */
  const librarySessions8b = () => {
    const groups = [
      { item: D.audio8b.title, kind: 'audio', rows: D.timeSessions.audio[0].rows },
      { item: '강의 04 · 세포 신호', kind: 'video', rows: D.timeSessions.video[0].rows.slice(0, 1) },
      ...D.tutor.recentSessions.slice(0, 1),
    ];
    return `<div class="tu-lib-sessions" ${ms('M8b', '세션 묶음(라이브러리 사이드바 — 오디오 자료 줄)')}>
      <div class="section-label">세션</div>
      ${groups.map((g) => navRow({ label: g.item, ic: kindIcon(g.kind), children: true, open: true, muted: true }) + g.rows.map((r) => sessionRow(r, { indent: 1 })).join('')).join('')}
    </div>`;
  };

  // ── The audio stage (spec 5.2, 5.3) ──
  /** The tile, the title and the current line(s) on the content ground. With a track the line's place is three lines high always. */
  function audioStage8b(o) {
    const title = itemTitle8b(o);
    const opening = o.st === 'opening';
    const short = params.get('short') === '1';
    const lines = [];
    if (!o.nosubs && !o.captionsOff && !opening) {
      const { list, active } = cueList8a(o);
      for (const i of active.slice(-3)) lines.push(o.long && !o.longer && list[i][1] === D.cueLong[1] ? D.cueLong3 : list[i][1]);
    }
    const tile = short ? '' : `<div class="audio-tile" aria-hidden="true">${icon('audio-lines', 'xl')}</div>`;
    const slot = o.nosubs ? '' : `<div class="audio-lines" data-testid="audio-line" aria-live="off" ${ms('M8b', '지금 줄(글 크기 = 무대 높이 × 3.6%, 20–28 · 자막 끔이어도 자리 그대로)')}>${lines.map((l) => `<div class="audio-line">${esc(l)}</div>`).join('')}</div>`;
    return `<div class="audio-stage ${short ? 'is-short' : ''} ${opening ? 'is-opening' : ''} ${o.focus === 'stage' ? 'is-focus' : ''}" data-testid="audio-stage" tabindex="0" aria-label="${esc(title)}" aria-description="스페이스로 재생" ${opening ? 'aria-busy="true"' : ''} ${ms('M8b', '오디오 무대(타일 72(반경 12) · 제목 · 지금 줄, 내용 바탕 · 누르면 재생/일시정지)')}>
      <div class="audio-col">${tile}<div class="audio-title">${esc(title)}</div>${slot}</div>
    </div>`;
  }
  const audioUnplayable8b = () =>
    `<div class="audio-stage"><div class="stage-center"><div class="codec-notice" role="status" ${ms('M8b', '오디오 재생 불가 안내(안내 타일 56 · 12 volume-off, 내용 바탕)')}>
        <div class="glyph">${icon('volume-off', 'xl')}</div>
        <h2>이${NB}오디오는 재생할 수 없습니다</h2>
        <p>Learn의 재생 엔진이 이${NB}파일의 형식을 지원하지 않습니다. MP3나 M4A(AAC)&#8288;로 변환한 파일을 가져오면 재생할 수 있습니다. 원본${NB}파일은 그대로 보관됩니다.</p>
        <div class="file">seminar-0915.m4a · 212${NB}MB</div>
        <div class="actions"><div class="btn has-icon" title="⇧⌘R">${icon('folder-search')}Finder에서 보기</div><div class="btn has-icon">${icon('external-link')}기본 앱으로 열기</div></div>
      </div></div></div>`;

  // ── The tutor beside the time reader ──
  /** Time chip: a place in the item. Pressing it moves the reader to the start of that sentence; the playing state stays (spec 8.4). */
  const timeChip = (t, { st = '', tag = false, id = '' } = {}) =>
    `<span class="cite ${st}" ${id ? `id="${id}"` : ''} role="link" title="${t} 지점으로 이동" ${tag ? ms('M8b', '시간 칩(누르면 그 문장의 시작으로 — 재생 상태는 그대로)') : ''}><span class="num">${t}</span></span>`;
  /** "확인 중": the mark of an answer still coming (J41) — neutral, not pressable. */
  const checkingChip = () => `<span class="cite is-checking" title="인용을 확인하는 중입니다" aria-disabled="true" ${ms('M8b', '확인 중 칩(받는 동안의 시간 표기)')}>확인&nbsp;중</span>`;
  const WHY_UNREAD = (t) => `확인되지 않은 인용 · 튜터가 가리킨 ${t} 대본을 이번 답에서 읽지 않았습니다`;
  const WHY_OUTSIDE = (len) => `확인되지 않은 인용 · 이 자료는 ${len}까지입니다`;
  const unverifiedTime = (why, id = '') =>
    `<span class="cite is-unverified" ${id ? `id="${id}"` : ''} tabindex="0" title="${why}" ${ms('M8b', '출처 없음 칩(확인되지 않은 시간 — 읽지 않음 · 길이 밖)')}>${icon('circle-help', 'xs')}출처 없음</span>`;
  /** A disabled icon button's tooltip: the name, then the reason in the secondary slot (design-spec 6). */
  const whyTip = (anchor, name, why) => `<span class="tooltip" data-anchor="${anchor}" data-place="above" role="tooltip">${name}<span class="why">${why}</span></span>`;
  const wrapTip = (anchor, text, place = '') => `<span class="tooltip is-wrap" data-anchor="${anchor}" ${place ? `data-place="${place}"` : ''} role="tooltip">${text}</span>`;

  const TOOL_WHERE = tool('map-pin', '위치 확인', { title: '사용자가 보거나 듣던 시간과 자료를 확인했습니다' });
  const toolRead = (a, b) => tool('book-open-text', `${a}–${b} 대본 읽음`, { title: `${a}–${b} 대본을 읽었습니다` });
  const TOOL_READING = tool('book-open-text', '0:00부터 대본 읽는 중', { st: 'is-running', title: '0:00부터 대본을 읽는 중입니다' });
  const TOOL_NOTRANSCRIPT = tool('circle-alert', '대본을 읽지 못함', { st: 'is-failed', title: '이 자료에 자막이 없어 대본을 읽지 못했습니다' });
  const TOOL_REFUSED = tool('shield-alert', '범위 밖 요청을 거절함', { st: 'is-refused', title: '이 대화의 범위 밖 자료를 읽으려 해 거절했습니다' });

  /** The sent-scope line (spec 10.3): a video says 화면 N · 자료 1, an audio only 자료 1 — no always-zero count. */
  function scopeLine8b(o, { frame = 0, open = false, list = null, id = '', hover = false } = {}) {
    const video = !o.audio;
    const name = video ? `보낸 것 화면 ${frame}개, 읽게 열어 둔 것 자료 1개 — 누르면 목록이 열립니다` : '읽게 열어 둔 것 자료 1개 — 누르면 목록이 열립니다';
    const line = `<div class="tu-scope ${open ? 'is-open' : ''} ${hover ? 'is-hover' : ''}" ${id ? `id="${id}"` : ''} role="button" aria-expanded="${open}" aria-label="${name}" title="${name}">${video ? `${icon('send', 'sm')}<span class="num">화면&nbsp;${frame}</span><span class="dot">·</span>` : ''}${icon('book-open', 'sm')}<span class="num">자료&nbsp;1</span>${icon(open ? 'chevron-up' : 'chevron-down', 'xs')}</div>`;
    return open ? `${line}<dl class="tu-scope-list">${list.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` : line;
  }
  /** The open list (spec 10.3): what went out, what was opened for reading, the transcript read after the turn, the agent. */
  const scopeList8b = (o, { question = true, reground = false, frame = null, read = '0:00–0:30' } = {}) => [
    ['보낸 것', [question && '질문', reground && '원문 근거 요청', frame === 'sent' && '지금&nbsp;화면 · 18:20', frame === 'unsupported' && '지금&nbsp;화면 · 18:20 <span class="unsent">— 보내지 못함</span>'].filter(Boolean).join('<br>')],
    ['읽게 열어 둔 것', esc(itemTitle8b(o))],
    ['읽은&nbsp;대본', read],
    ['에이전트', 'Claude Code'],
  ];
  const frameBubble = ({ hover = false } = {}) =>
    `<div class="bubble-frame-wrap"><div class="bubble-frame" role="img" aria-label="붙인 화면 · 18:20" ${ms('M8b', '말풍선의 붙인 화면(160×90, 누르면 그 시각으로)')}>${lectureSlide()}</div>${timeChip('18:20', { st: hover ? 'is-hover' : '', id: 'bubble-chip' })}</div>`;
  const userMsg8b = (o, { text, frame = null, sentFrame = 0, open = false, list = null, tag = false, scopeId = '', scopeHover = false } = {}) => `
    <div class="tu-msg user">
      <div class="bubble">${frame ? frameBubble({ hover: frame === 'hover' }) : ''}<p>${esc(text)}</p></div>
      <div class="tu-scope-row" ${tag ? ms('M8b', '보낸 범위 줄(영상 "화면 N · 자료 1", 오디오 "자료 1")') : ''}>${scopeLine8b(o, { frame: sentFrame, open, list: list ?? scopeList8b(o), id: scopeId, hover: scopeHover })}</div>
    </div>`;

  const Q8 = {
    first: (o) => (o.audio ? '이 녹음은 처음에 무엇부터 설명하나요?' : '이 강의는 처음에 무엇부터 설명하나요?'),
    amp: '증폭 단계는 몇 분쯤 나오나요?',
    end: '마무리 정리는 몇 분쯤 나오나요?',
    frame: '이 화면의 화살표가 굵어지는 이유가 뭔가요?',
    next: '수용체가 바뀐 뒤에는 무엇을 설명하나요?',
  };

  /** First exchange: the tutor read 0:00–0:30 and cites two places in it — both verified. */
  function exchangeTime1(o, { tag = true, open = false } = {}) {
    return (
      userMsg8b(o, { text: Q8.first(o), tag, open, list: open ? scopeList8b(o) : null }) +
      tutorMsg({
        tools: [TOOL_WHERE, toolRead('0:00', '0:30')],
        tagTools: tag,
        body: `<p>강의는 세포가 바깥에서 오는 신호를 받아들이는 방법을 소개하며 ${tail('시작합니다.', timeChip('0:00', { tag }))} 이어서 신호 분자가 세포막의 수용체에 붙는 단계부터 차례로 ${tail('설명합니다.', timeChip('0:12'))}</p>`,
        foot: answerFoot(tag),
      })
    );
  }
  /** Second exchange, finished: reads the same half minute and cites the next sentence (0:23). */
  const exchangeTime2 = (o) =>
    userMsg8b(o, { text: '그다음에는 무엇을 설명하나요?' }) +
    tutorMsg({
      tools: [TOOL_WHERE, toolRead('0:00', '0:30')],
      body: `<p>수용체의 모양이 바뀌면 그 변화가 세포 안으로 이어지는 과정을 ${tail('다룹니다.', timeChip('0:23'))}</p>`,
      foot: answerFoot(),
    });

  const timeNotice8b = ({ n = 1, button = true, brief = false, outside = false } = {}) =>
    outside
      ? `<div class="tu-notice" role="status" ${ms('M8b', '확인 못 한 인용 안내(길이 밖 — 원인 한 줄, 단추 없음)')}>${icon('circle-help', 'c-warning')}<div class="nt">인용 ${n}개를 확인하지 못했습니다</div><div class="nt-text">튜터가 이&nbsp;자료의 길이(52:10) 밖의 시간을 가리켰습니다.</div></div>`
    : brief
      ? `<div class="tu-notice is-brief" role="status" ${ms('M8b', '확인 못 한 인용 안내(제목 줄만)')}>${icon('circle-help', 'c-warning')}<div class="nt">인용 ${n}개를 확인하지 못했습니다</div></div>`
      : `<div class="tu-notice" role="status" ${ms('M8b', '원문 근거로 다시 묻기(시간)')}>${icon('circle-help', 'c-warning')}<div class="nt">인용 ${n}개를 확인하지 못했습니다</div>
      <div class="nt-text">튜터가 이번 답에서 읽지 않은 대본의 시간을 가리켰습니다. 원문 근거로 다시 물으면 튜터가 먼저 그&nbsp;시간의 대본을 읽고 답하게 합니다. 이번에도 읽지 않은 시간을 가리키면 다시 표시합니다.</div>
      ${button ? `<div class="nt-actions"><span class="btn small">원문 근거로 다시 묻기</span></div>` : ''}</div>`;

  /** A finished answer whose time marks were not returned by a read in this turn (spec 8.5). */
  function unreadAnswer8b(o, { two = false, tag = false } = {}) {
    const a = unverifiedTime(WHY_UNREAD('18:20'), 'cite-none');
    const b = unverifiedTime(WHY_UNREAD('20:03'));
    return (
      userMsg8b(o, { text: Q8.amp }) +
      tutorMsg({
        tools: [TOOL_WHERE],
        body: `<p>증폭 단계는 지금 위치에서 가까운 ${tail('18분 20초 무렵에', a)} 자세히 설명합니다.${two ? ` 이어서 ${tail('20분 3초 무렵에', b)} 칼슘 이온의 신호를 다룹니다.` : ''}</p>`,
        foot: answerFoot(tag) + timeNotice8b({ n: two ? 2 : 1 }),
      })
    );
  }
  function outsideAnswer8b(o) {
    return (
      userMsg8b(o, { text: Q8.end }) +
      tutorMsg({
        tools: [TOOL_WHERE],
        body: `<p>마무리 정리는 ${tail('58분 무렵에', unverifiedTime(WHY_OUTSIDE('52:10'), 'cite-outside'))} 나옵니다.</p>`,
        foot: answerFoot() + timeNotice8b({ outside: true }),
      })
    );
  }
  /** The reground turn (spec 8.5): Learn's fixed request as a user bubble, then an answer that read first — its chips are verified. */
  function regroundTime8b(o) {
    return (
      userMsg8b(o, { text: '18:20, 20:03 대본을 먼저 읽고 다시 답해 주세요.', open: true, list: scopeList8b(o, { question: false, reground: true, read: '18:20–18:50, 20:03–20:33' }), tag: true }) +
      tutorMsg({
        tools: [toolRead('18:20', '18:50'), toolRead('20:03', '20:33')],
        body: `<p>대본을 읽고 다시 정리했습니다. 수용체 하나가 만드는 신호가 단계마다 수백 배로 ${tail('커집니다.', timeChip('18:20', { tag: true }))} 이어서 칼슘 이온이 신호를 전달하는 방식은 ${tail('속도가 훨씬 빠릅니다.', timeChip('20:03'))}</p>`,
        foot: answerFoot(),
      })
    );
  }
  const streamTime8b = (o, { cite = 'checking', reading = false } = {}) =>
    userMsg8b(o, { text: Q8.next }) +
    (reading
      ? tutorMsg({ cls: 'is-streaming', tools: [TOOL_WHERE, TOOL_READING], body: '' })
      : tutorMsg({
          cls: 'is-streaming',
          tools: [TOOL_WHERE, toolRead('0:00', '0:30')],
          body: `<p>수용체의 모양이 바뀌면 그 변화가 세포 안으로 이어지는 과정을 ${tail('다룹니다.', checkingChip())} 이어서 그 변화가 ${tail('단백질에', checkingChip())}<span class="stream-caret"></span></p>`,
        }));
  const generalAnswer8b = (o, { failed = false } = {}) =>
    userMsg8b(o, { text: '세포 안의 ATP는 대부분 어디서 만들어지나요?' }) +
    tutorMsg({
      tools: failed ? [TOOL_WHERE, TOOL_NOTRANSCRIPT] : [TOOL_WHERE],
      body: '<p>자료의 대본을 확인할 수 없어 일반 지식으로 답합니다. 세포 안의 ATP는 대부분 미토콘드리아에서 만들어집니다.</p>',
      foot: answerFoot(),
    });
  const refusedAnswer8b = (o) =>
    userMsg8b(o, { text: '이 자료의 60분 무렵은 어떤 내용인가요?' }) +
    tutorMsg({ tools: [TOOL_WHERE, TOOL_REFUSED], body: '<p>이 자료는 52분 10초까지라 그 뒤의 내용은 확인할 수 없습니다.</p>', foot: answerFoot() });
  /** The frame exchange (spec 9.8): the user's bubble with the picture and its time chip, an answer that read the transcript around it. */
  const frameExchange8b = (o, { sent = 1, open = false, unsupported = false, hoverScope = false, hoverChip = false } = {}) =>
    userMsg8b(o, {
      text: Q8.frame,
      frame: hoverChip ? 'hover' : 'bubble',
      sentFrame: unsupported ? 0 : sent,
      open,
      list: scopeList8b(o, { frame: unsupported ? 'unsupported' : 'sent', read: '18:00–18:30' }),
      tag: true,
      scopeId: 'scope-line',
      scopeHover: hoverScope,
    }) +
    tutorMsg({
      tools: [TOOL_WHERE, toolRead('18:00', '18:30')],
      body: `<p>한 단계를 지날 때마다 켜지는 분자가 수백 개씩 늘어나서, 그림의 화살표도 단계마다 굵어집니다. 효소 하나가 활성화될 때마다 cAMP가 수백 개씩 ${tail('만들어지기', timeChip('18:14'))} 때문입니다.</p>`,
      foot: answerFoot(),
    });

  const emptyText8b = (o) => {
    const noun = o.audio ? '오디오' : '동영상';
    const subs = !o.nosubs;
    if (subs) return o.audio ? '이&nbsp;오디오에 대해 물어보세요. 답에는 근거가 된 대본의 시간이 함께 표시됩니다.' : '이&nbsp;동영상에 대해 물어보세요. 지금&nbsp;화면을 붙여 물을 수 있고, 답에는 근거가 된 대본의 시간이 함께 표시됩니다.';
    return `이&nbsp;${noun}에 대해 물어보세요. 자막이 없어 튜터는 ${o.audio ? '일반&nbsp;지식으로' : '일반&nbsp;지식과 붙인&nbsp;화면으로'} 답하고, 답의 시간은 확인되지 않습니다.`;
  };
  const emptySession8b = (o) => `<div class="pane-empty" ${ms('M8b', `빈 세션(${o.audio ? '오디오' : '동영상'} × 자막 ${o.nosubs ? '없음' : '있음'})`)}>${icon(o.audio ? 'audio-lines' : 'clapperboard')}<div class="pe-title">${esc(itemTitle8b(o))}</div><div class="pe-text">${emptyText8b(o)}</div></div>`;
  const noSubsLine8b = () => `<div class="tu-line" role="status" ${ms('M8b', '자막 없는 자료 안내 줄(묻기는 막지 않음)')}>${icon('info', 'sm')}<span class="l-text">자막이 없어 튜터가 대본을 읽을 수 없습니다. 자막${NB}파일을 붙이면 대본을 읽고 시간을 인용합니다.</span></div>`;

  /** The tutor panel's composer for a time reader: the frame button first in the foot row (video only), the chip over the field. */
  const composer8b = (o, opts = {}) =>
    composer({ ...opts, frameBtn: o.audio ? null : opts.frameBtn === undefined ? (opts.streaming ? 'streaming' : 'on') : opts.frameBtn });

  /** [정보] on a time reader: the item's own panel (no 번역 section — there is no selection to translate). */
  function infoPanel8b(o) {
    // No 읽기 section in a reader's panel (M7a decision 5, M7b): it is the library panel's. The 지금 N rewrite of its 멈춤 line went with it: nothing is left to match.
    let item = inspectorItem({ ...(o.audio ? audio8bItem('한국어') : video8aItem('한국어 · 영어')), reading: undefined });
    item = item
      .replace('<div class="btn primary" title="열기 ↩">열기</div>', '');
    return `${inspHead({ mode: 'info', hover: 'tutor' })}${item}${tip('mode-tutor', '튜터', '⌃⌘2')}`;
  }

  /** The tutor mode's whole panel for a scene. */
  function tutorPanel8b(o) {
    if (o.t1) return tutorPanelT1b(o);
    const q = (k) => params.get(k);
    stickyText = Q8.first(o);
    const step = q('step');
    const frame = q('frame');
    const convo = (inner, opts = {}) => panel({ body: thread(inner, opts.thread), comp: (opts.before ?? '') + composer8b(o, opts.comp), ...opts.panel, ...(opts.line ? { line: opts.line } : {}) });
    if (step === 'consent') return panel({ head: { buttons: false }, body: `<div class="tu-scroll">${consentCard()}</div>` });
    if (step === 'agents') return panel({ head: { buttons: false }, body: agentPicker() });
    const line = o.nosubs ? noSubsLine8b() : '';
    const dateHead = sessionTitle();
    // ④ the still frame
    if (frame) {
      const empty = (comp, extra = {}) => panel({ head: { newDisabled: true }, body: emptySession8b(o), comp: composer8b(o, { focus: true, ...comp }), ...extra });
      if (frame === 'button') return empty({}, { tooltip: tip('frame-btn', '지금 화면 붙이기', '⇧⌘A', { place: 'above' }) });
      if (frame === 'tip-opening') return panel({ head: { newDisabled: true }, body: emptySession8b(o), comp: composer8b(o, { disabled: true, frameBtn: 'opening' }), tooltip: whyTip('frame-btn', '지금 화면 붙이기', '동영상을 여는 중입니다') });
      if (frame === 'tip-streaming') return convo(dateHead + exchangeTime1(o, { tag: false }) + userMsg8b(o, { text: Q8.amp }) + tutorMsg({ cls: 'is-streaming', tools: [TOOL_WHERE], body: '<p>증폭 단계는 대본을 먼저 읽고<span class="stream-caret"></span></p>' }), { comp: { streaming: true }, panel: { tooltip: whyTip('frame-btn', '지금 화면 붙이기', '답을 받는 중입니다') } });
      if (frame === 'chip') return empty({ frameChip: {}, text: Q8.frame });
      if (frame === 'chip-tip') return empty({ frameChip: { hover: true }, text: Q8.frame }, { tooltip: tip('frame-chip', '질문에 붙은 화면 · 18:20 — 질문과 함께 보냅니다', '', { place: 'above' }) });
      if (frame === 'failed') return panel({ head: { newDisabled: true }, body: emptySession8b(o), comp: `<div class="tu-frame-fail" role="status" ${ms('M8b', '붙이기 실패 한 줄(3초)')}>${icon('circle-alert', 'sm')}<span>이 화면을 붙이지 못했습니다. 잠시 뒤 다시 누르세요.</span></div>${composer8b(o, { focus: true })}` });
      if (frame === 'bubble') return convo(dateHead + frameExchange8b(o, { hoverChip: true }), { thread: { end: false }, panel: { tooltip: tip('bubble-chip', '18:20 지점으로 이동', '', { place: 'above' }) /* the chip sits over the question: below would cover it */ } });
      if (frame === 'sent') return convo(dateHead + frameExchange8b(o, { hoverScope: true }), { thread: { end: false }, panel: { tooltip: wrapTip('scope-line', '보낸 것 화면 1개, 읽게 열어 둔 것 자료 1개 — 누르면 목록이 열립니다') } });
      if (frame === 'sent-list') return convo(dateHead + frameExchange8b(o, { open: true }), { thread: { end: false } });
      if (frame === 'sent-unsupported') return convo(dateHead + frameExchange8b(o, { open: true, unsupported: true }), { thread: { end: false } });
    }
    // ② the empty sessions
    if (q('empty')) return panel({ head: { newDisabled: true }, line, body: emptySession8b(o), comp: composer8b(o, { focus: true }) });
    // ③ conversations
    const chip = q('chip');
    const cite = q('cite');
    if (chip === 'reading') return convo(dateHead + exchangeTime1(o, { tag: false }) + streamTime8b(o, { reading: true }), { comp: { streaming: true } });
    if (cite === 'checking') return convo(dateHead + exchangeTime1(o, { tag: false }) + streamTime8b(o), { comp: { streaming: true } });
    if (chip === 'failed') return convo(dateHead + generalAnswer8b(o, { failed: true }), { line });
    if (q('notice') === 'nosubs') return convo(dateHead + generalAnswer8b(o), { line });
    if (cite === 'none') {
      const outside = q('tip') === 'outside';
      const body = dateHead + exchangeTime1(o, { tag: false }) + (outside ? outsideAnswer8b(o) : unreadAnswer8b(o));
      const t = outside ? wrapTip('cite-outside', WHY_OUTSIDE('52:10')) : wrapTip('cite-none', WHY_UNREAD('18:20'));
      return convo(body, { panel: { tooltip: t } });
    }
    if (q('unverified') === '1') return convo(dateHead + exchangeTime1(o, { tag: false }) + unreadAnswer8b(o, { two: true, tag: true }));
    if (q('reground') === '1') return convo(dateHead + unreadAnswer8b(o, { two: true }).replace(timeNotice8b({ n: 2 }), timeNotice8b({ n: 2, brief: true })) + regroundTime8b(o));
    if (q('refused') === '1') return convo(dateHead + exchangeTime1(o, { tag: false }) + refusedAnswer8b(o));
    if (q('sent') === 'list') return convo(dateHead + exchangeTime1(o, { open: true }), { thread: { end: false } });
    return convo(dateHead + exchangeTime1(o, { tag: true }) + exchangeTime2(o));
  }

  // ── The window ──
  function timeWindow8b() {
    document.documentElement.dataset.msg = 'bubble'; // the owner's message shape (design-spec 2.6) — the same bubbles as tutor.html
    const o = video8aOpts();
    const q = (k) => params.get(k);
    const final = o.st === 'unplayable';
    const opening = o.st === 'opening';
    const tutorOn = q('tutor') === '1';
    const mode = q('mode') === 'info' ? 'info' : 'tutor';
    const W = o.w;
    const title = itemTitle8b(o);
    const media = o.audio ? 'audio' : 'video';
    // Right slot (spec 6.1): tutor 380 (shrinks to 320 under 1060), 정보 320; under 1000 it is folded — opening it folds the sidebar (T1a 8.10).
    const wantsOpen = q('open') === 'tutor';
    const slotOpen = tutorOn && !final && (W >= 1000 || wantsOpen) && !o.full;
    const noSidebar = slotOpen && W < 1000;
    const sbw = noSidebar ? 0 : 240;
    // The tutor shrinks first and the reader holds at 440 (design-spec 2.5); opened at 960 it takes the folded sidebar's room: reader 580 + tutor 380.
    const slotW = mode === 'info' ? 320 : Math.max(320, Math.min(380, W - sbw - 440));
    const readerW = W - sbw - (slotOpen ? slotW : 0);
    const subBtn = o.nosubs ? { ic: 'captions-off', label: '자막 없음' } : o.captionsOff ? { ic: 'captions-off', label: '자막 끔' } : { ic: 'captions', label: o.track === 'en' ? '영어' : '한국어' };
    const toolbar = final
      ? ''
      : `<div class="reader-toolbar" role="toolbar" aria-label="${o.audio ? '오디오' : '동영상'} 도구">
          <span class="spacer"></span>
          <span class="btn small plain has-icon has-menu ${o.menu === 'subtitles' ? 'is-pressed' : ''} ${opening ? 'is-disabled' : ''}" id="sub-btn" title="자막" aria-haspopup="menu" ${ms('M8b', '자막 ▾ 단추')}>${icon(subBtn.ic, 'sm')}${subBtn.label}${icon('chevron-down', 'xs')}</span>
          <span class="toolbar-sep"></span>
          <span class="icon-btn inspector-toggle ${slotOpen ? 'is-on' : ''}" id="slot-toggle" title="${SLOT_TOGGLE(slotOpen)}" ${ms('M8b', '오른쪽 패널 보기·가리기(자막 ▾ 다음)')}>${icon('panel-right')}</span>
        </div>`;
    const controls = final ? '' : videoControls8a(o, { disabled: opening, folded: o.volume === 'hover' || readerW < 560 });
    const stage = final ? (o.audio ? audioUnplayable8b() : codecStage8a()) : o.audio ? audioStage8b(o) : videoStage8a(o);
    let overlays = '';
    if (o.menu === 'subtitles') overlays = subtitleMenu8a(o);
    else if (o.menu === 'speed') overlays = speedMenu8a();
    else if (o.drop) overlays = dropSubs8a(o.audio ? '오디오' : '동영상');
    else if (o.toast) overlays = toast8a(o.toast, o.toastAt);
    if (o.t1 && o.marks === 'range') overlays += tip('attach-cues-btn', '문장 붙이기', '⇧⌘A', { place: 'above' });
    if (o.t1 && o.marks === 'disabled') overlays += whyTip('attach-cues-btn', '문장 붙이기', '자막이 없습니다');
    if (o.full) {
      const vh = Math.min(window.innerHeight, (window.innerWidth * 9) / 16);
      const letterbox = Math.round((window.innerHeight - vh) / 2);
      return `<div class="stage-window ${o.idle ? 'is-idle' : ''}" style="--ctl-h:${CTL_H}px;--lb:${letterbox}px" ${ms('M8b', '무대 모드(튜터가 있어도 오른쪽 패널도 숨음)')}>${videoStage8a(o)}${o.idle ? '' : videoControls8a(o)}<div class="sim-note" style="top:var(--space-16);bottom:auto">무대${NB}모드 — 탭 줄 · 사이드바 · 도구 막대와 함께 오른쪽 패널도 숨습니다(나오면 그${NB}전 상태로 돌아옵니다)</div></div>`;
    }
    const tabs = [
      { id: 'library', title: '라이브러리', icon: 'library-big', home: true },
      { id: 'v', title, icon: MEDIA8B[media].ic, active: true },
      { id: 'pdf', title: '분자생물학 6장 · 신호 전달', icon: 'file-text' },
    ];
    const inspector = !slotOpen ? null : mode === 'info' ? infoPanel8b(o) : tutorPanel8b(o);
    const main = `${toolbar}${stage}${controls}`;
    const shortH = q('short') === '1';
    const cls = slotOpen && mode === 'tutor' ? 'has-tutor' : '';
    const notes = [];
    if (W < 1440) {
      if (shortH) notes.push(`창 높이 ${H_SHORT} · 무대 높이 260(280 아래라 타일이 없습니다) — 실제 창의 최소 높이 600에는 못 미치는 높이를 보이는 보호 장치 장면입니다`);
      else if (!tutorOn) notes.push(`창 ${W} · 사이드바 ${sbw} + 리더 ${W - sbw}${o.st === 'unplayable' && W < 1000 ? ' — 창 최소 960에는 못 미치는 폭입니다' : ''}`);
      else if (!slotOpen) notes.push(`창 ${W} · 사이드바 240 + 리더 ${W - 240} — 240 + 320 + 리더 440 = 1000에 못 미쳐 오른쪽 패널이 접혔습니다`);
      else if (noSidebar) notes.push(`창 ${W} · 튜터를 펴면 사이드바가 접힙니다(자동, 저장하지 않음) — 리더 ${readerW} + 튜터 ${slotW}`);
      else notes.push(`창 ${W} · 사이드바 240 + 리더 ${readerW} + ${mode === 'info' ? '정보' : '튜터'} ${slotW}${W < 1060 && mode === 'tutor' ? ` — 1060 아래에서 튜터가 줄고 리더는 440을 지킵니다(최소 320)` : ''}`);
    }
    if (shortH) {
      const h = H_SHORT;
      return `<div class="desktop">${M.windowShell({ tabs, tabsCls: 'm7b', sidebar: videoSidebar8a(o), main, overlays, inspector, cls, style: `--win-w:${W}px;--win-h:${h}px;--tutor-w:${slotW}px` })}<div class="sim-note">${notes[0]}</div></div>`;
    }
    const shell = (extra = {}) => M.windowShell({ tabs, tabsCls: 'm7b', sidebar: noSidebar ? '' : videoSidebar8a(o), main, overlays, inspector, cls, ...extra });
    if (W >= 1440) return shell({ style: `--tutor-w:${slotW}px` });
    const h = Number(q('h')) || (W <= 960 ? 640 : 768);
    if (o.t1 && o.menu === 'edit') return `<div class="desktop">${shell({ style: `--win-w:${W}px;--win-h:${h}px;--tutor-w:${slotW}px` })}${editMenuT1(o.audio)}</div>`;
    return `<div class="desktop">${shell({ style: `--win-w:${W}px;--win-h:${h}px;--tutor-w:${slotW}px` })}<div class="sim-note">${notes[0]}</div></div>`;
  }
  const H_SHORT = 440; // local: the window height at which the audio stage is 260 (toolbar 52 + 44 + stage 260 + controls)

  // ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  // T1b (docs/superpowers/specs/2026-11-26-t1b-tutor-design.md §15 ①–⑪) — `?m=t1b`
  //   tutor         ?m=t1b  ① &basket=mixed|one|overflow &tip=text|cues|region|frame &refused=full|images|chars &q=chip|panel|send
  //                          (&panel=empty|typing|count|ime|streaming) &bubble=three|open|questions|no-overall|fold-q (&w=320|380)
  //                          &sent=line|list &chip=passages
  //                         ③ &at=recent|query|full|none|ime|row|pending|button (&tip=same|revision|missing | home|tab|streaming)
  //                         ④ &state=multi (&cite=checking &tip=unread-para|outside-para|no-key|removed &chip=read-b &unverified=1
  //                          &reground=mixed)   ⑥ &search=done|running|none|refused|sent-list (&tip=1)
  //                         ⑩ &w=1000|1024|960 (&open=tutor) with ① mixed, ③ row and ④   ⑪ &state=2 (&w=320|380) · &step=agents&w=1024
  //   reader-pdf    ?m=t1b  ② &region=bar|drag|marks|button|pressed|failed|tip=opening|streaming|images (&w=1440|1024|960)
  //                         ⑤ &para=one-column|two-column|fallback|fading (&chip=normal|current|lost)   ⑧ &nav=sessions (&tip=multi)
  //   reader-video  ?m=t1b  ⑨ &tutor=1&marks=range|disabled (&media=audio&menu=edit) (&w=1024|960)
  //   palette       ?m=t1b  ⑦ &sessions=mixed|only (&w=1024)
  //   library       ?m=t1b  ⑧ &sidebar=sessions-multi
  // ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  const t1 = D.t1b;
  const q1 = (k) => params.get(k);
  const NBSP1 = '\u00a0';
  /** The tutor slot's width in this scene (`w` up to 400 is the panel's own; from 960 the window's, spec 2.5). */
  const slotWidth1 = () => {
    const w = Number(params.get('w')) || 0;
    return w && w <= 400 ? w : w > 400 && w < 1440 ? Math.max(320, Math.min(380, w - 240 - 440)) : 380;
  };
  /** The material mark: the session's letter, 14 × 14 (spec 6.9). */
  const badge1 = (key) => `<span class="mat-badge" aria-hidden="true">${key}</span>`;
  const KIND_IC = { pdf: 'file-text', video: 'clapperboard', audio: 'audio-lines' };
  const KIND_LABEL = { pdf: 'PDF', video: '동영상', audio: '오디오' };

  /** The two sessions drawn: S1 is the PDF's own (A = this tab); S2 starts in the lecture and is read from the PDF's tab (B = this tab). */
  const SESS1 = [
    { key: 'A', kind: 'pdf', title: t1.A, home: true, tab: true },
    { key: 'B', kind: 'video', title: t1.B },
    { key: 'C', kind: 'pdf', title: t1.C },
  ];
  const SESS2 = [
    { key: 'A', kind: 'video', title: t1.B, home: true },
    { key: 'B', kind: 'pdf', title: t1.A, tab: true },
    { key: 'C', kind: 'pdf', title: t1.C },
    { key: 'D', kind: 'pdf', title: '신호 증폭의 정량 모델', gone: 'trash' },
    { key: 'E', kind: 'pdf', title: '수용체 구조 노트', gone: 'deleted' },
  ];

  /** The materials row (spec 5.4): letter · kind icon · title (16 characters) · ×, a tail for the trash and a deleted material. */
  function materialsRow(list, { streaming = false, hover = null, tipId = null } = {}) {
    const chip = (m) => {
      const tipText =
        m.home ? `${m.key} · ${esc(m.title)} · ${KIND_LABEL[m.kind]} · 세션을 연 자료` : `${m.key} · ${esc(m.title)} · ${KIND_LABEL[m.kind]}`;
      const x = m.home || m.gone ? '' : m.pending ? `<span class="x" title="이 세션에서 빼기">${icon('x', 'xs')}</span>` : `<span class="x ${m.tab || streaming ? 'is-disabled' : ''}" id="matx-${m.key}" title="${m.tab ? '이 탭의 자료는 뺄 수 없습니다' : streaming ? '답을 받는 중입니다' : '이 세션에서 빼기'}">${icon('x', 'xs')}</span>`;
      const tail = m.gone === 'trash' ? '<span class="tail">· 휴지통에 있음</span>' : m.gone === 'deleted' ? '<span class="tail">· 삭제된 자료</span>' : '';
      return `<div class="mat-chip ${m.gone ? 'is-gone' : ''} ${m.pending ? 'is-pending' : ''} ${hover === m.key ? 'is-hover' : ''}" id="mat-${m.key}" role="button" title="${tipText}">${badge1(m.key)}${icon(KIND_IC[m.kind], 'sm')}<span class="t">${esc(m.title)}</span>${tail}${x}</div>`;
    };
    return `<div class="materials-row ${slotWidth1() < 380 ? 'is-narrow' : ''}" role="list" aria-label="이 세션의 자료" ${ms('T1b', '자료 줄(이 세션의 자료 — 자료 표지 · 종류 · 제목 · 빼기 ×, 휴지통 · 삭제된 자료는 꼬리 글)')}>${list.map(chip).join('')}</div>`;
  }

  // ── The basket ──────────────────────────────────────────────────────────────
  /** A 24 × 18 picture of a figure region (spec 3.7) and its 160 × 120 bigger one (spec 3.11): the cascade figure's cells. */
  const regionPic = () =>
    `<svg viewBox="0 0 160 120" preserveAspectRatio="xMidYMid meet" role="img" aria-label="붙인 영역 · 7쪽"><rect width="160" height="120" fill="#ffffff"/>
      <rect x="6" y="14" width="148" height="92" rx="8" fill="#1f2a30" fill-opacity="0.05"/>
      <circle cx="22" cy="60" r="9" fill="#6b5ca5"/><circle cx="58" cy="52" r="5" fill="#d9822b"/><circle cx="58" cy="68" r="5" fill="#d9822b"/><circle cx="72" cy="60" r="5" fill="#d9822b"/>
      <circle cx="96" cy="46" r="4" fill="#2f7fb6"/><circle cx="108" cy="58" r="4" fill="#2f7fb6"/><circle cx="96" cy="70" r="4" fill="#2f7fb6"/><circle cx="84" cy="58" r="4" fill="#2f7fb6"/>
      <g fill="#2a9d8f"><circle cx="128" cy="44" r="3"/><circle cx="138" cy="52" r="3"/><circle cx="128" cy="60" r="3"/><circle cx="138" cy="68" r="3"/><circle cx="128" cy="76" r="3"/><circle cx="118" cy="52" r="3"/><circle cx="118" cy="68" r="3"/></g>
      <path d="M32 60 H46 M80 60 H88 M104 60 H110" stroke="#1f2a30" stroke-opacity="0.55" stroke-width="2.4" fill="none"/></svg>`;

  const clip1 = (s, n) => (s.length > n ? `${s.slice(0, n)}…` : s);
  const KIND_NAME = { text: '구간', cues: '문장', region: '영역', frame: '화면' };
  const KIND_REMOVE = { text: '구간 떼기', cues: '문장 떼기', region: '영역 떼기', frame: '화면 떼기' };
  const KIND_ICON = { text: 'text-quote', cues: 'captions' };
  const where1 = (p) => (p.kind === 'frame' ? '지금&nbsp;화면 · 18:20' : p.label);
  /** The chip's tooltip (spec 14): the passage's kind and place, then its question when it has one. */
  const chipTip = (p) => {
    const head = { text: `질문에 붙은 구간 · ${p.label} — 질문과 함께 보냅니다`, cues: `질문에 붙은 문장 · ${p.label} — 질문과 함께 보냅니다`, region: `질문에 붙은 영역 · ${p.page}쪽 — 그림과 그 안의 글을 질문과 함께 보냅니다`, frame: '질문에 붙은 화면 · 18:20 — 질문과 함께 보냅니다' }[p.kind];
    if (!p.q) return head;
    const what = { text: p.text, cues: p.text, region: '', frame: '' }[p.kind];
    return `질문에 붙은 ${KIND_NAME[p.kind]} · ${p.kind === 'frame' ? '18:20' : p.kind === 'region' ? `${p.page}쪽` : p.label} — ${what ? `${clip1(what, 24)} · ` : ''}질문: ${p.q}`;
  };
  /** One chip of the basket (spec 3.7): number · material mark · kind mark or thumbnail · [question mark] · label · ×. */
  function passageChip(p, { numbered = true, multi = true, hover = false, open = false } = {}) {
    const lead =
      p.kind === 'region'
        ? `<span class="thumb-region" aria-hidden="true">${regionPic()}</span>`
        : p.kind === 'frame'
          ? `<span class="thumb-frame" aria-hidden="true">${lectureSlide()}</span>`
          : icon(KIND_ICON[p.kind], 'sm');
    const text = p.kind === 'text' || p.kind === 'cues' ? esc(clip1(p.text, 28)) : '';
    const label = p.q
      ? `${p.kind === 'text' || p.kind === 'cues' ? `${p.label} · ` : `${where1(p)} · `}‘${esc(p.q)}’`
      : p.kind === 'text' || p.kind === 'cues' ? `${p.label} · ${text}` : where1(p);
    return `<div class="attach passage-chip ${hover ? 'is-hover' : ''} ${open ? 'is-open' : ''}" id="pchip-${p.n}" role="button" aria-haspopup="dialog" title="${esc(chipTip(p))}">${numbered ? `<span class="passage-num">${p.n}</span>` : ''}${multi ? badge1(p.key) : ''}${lead}${p.q ? icon('message-circle-question', 'xs q-ic') : ''}<span class="lbl">${label}</span><span class="x" title="${KIND_REMOVE[p.kind]}">${icon('x', 'xs')}</span></div>`;
  }
  /** The chips area (spec 3.7): rows wrap; beyond three rows it scrolls inside its own 74. */
  function chipsArea(list, { multi = true, scrolls = list.length >= (slotWidth1() < 380 ? 4 : 6), openN = null, hoverN = null } = {}) {
    if (!list.length) return '';
    const sb = scrolls ? `<span class="sb" style="top:2px;height:${Math.round((100 * 100) / (22 * Math.ceil(list.length / (slotWidth1() < 380 ? 1.4 : 2)) + 4 * (Math.ceil(list.length / 2) - 1)))}px" aria-hidden="true"></span>` : '';
    return `<div class="passage-chips-wrap" ${ms('T1b', '붙인 것의 칩 줄(번호 표지 · 자료 표지 · 갈래 표시 · 질문 표시 — 세 줄 74, 넘치면 세로로 스크롤)')}>
      <div class="passage-chips ${scrolls ? 'is-scrolls' : ''}" role="list" aria-label="질문에 붙인 것" ${scrolls ? 'tabindex="0"' : ''}>${list.map((p) => passageChip(p, { numbered: list.length > 1, multi, open: openN === p.n, hover: hoverN === p.n })).join('')}</div>${sb}</div>`;
  }
  const withoutQ = (list) => list.map((p) => ({ ...p, q: null }));

  /** The composer's foot row buttons (spec 5.1 · 4.1): @ 자료 더하기, 영역 붙이기 (PDF reader only). */
  const atButton = ({ disabled = false, why = '' } = {}) =>
    `<span class="icon-btn attach-at ${disabled ? 'is-disabled' : ''}" id="at-btn" title="자료 더하기 @${why ? ` — ${why}` : ''}" aria-label="자료 더하기" ${ms('T1b', '자료 더하기 단추(입력창 바닥 줄 — 캐럿에 @를 넣고 고르기를 엽니다)')}>${icon('at-sign')}</span>`;
  const regionButton = ({ pressed = false, disabled = false, why = '' } = {}) =>
    `<span class="icon-btn attach-region ${disabled ? 'is-disabled' : ''} ${pressed ? 'is-pressed' : ''}" id="region-btn" aria-pressed="${pressed}" aria-label="영역 붙이기" title="${disabled ? `영역 붙이기 — ${why}` : '영역 붙이기 ⌥⌘A'}" ${ms('T1b', '영역 붙이기 단추(PDF 리더의 튜터에만 — 모드 동안 눌림)')}>${icon('scan')}</span>`;

  /**
   * The tutor panel's composer for T1b: the materials row, the basket's chips, the two new foot buttons.
   * `region` is null in a time reader; `chips` is the passage list (chips area) and `row` the materials list.
   */
  function composerT1(o = {}) {
    const { row = null, chips = [], multi = false, region = 'on', add = 'on', text = '', sendOn = undefined, placeholder = null, scrolls = undefined, raw = false, streaming = false, focus = true, openN = null, hoverN = null, frameBtn = null, agent = 'ready', disabled = false, ph = null } = o;
    const dis = streaming;
    return composer({
      text,
      focus,
      streaming,
      agent,
      frameBtn,
      disabled,
      ph,
      t1: {
        row: row ? materialsRow(row, { streaming }) : '',
        chips: chipsArea(chips, { multi, ...(scrolls ? { scrolls } : {}), openN, hoverN }),
        addBtn: atButton({ disabled: dis, why: dis ? '답을 받는 중입니다' : '' }),
        regionBtn: region ? regionButton({ pressed: region === 'pressed', disabled: region === 'opening' || region === 'streaming' || region === 'images' || dis, why: { opening: 'PDF를 여는 중입니다', streaming: '답을 받는 중입니다', images: '질문 하나에 그림은 4장까지 붙습니다' }[region] ?? (dis ? '답을 받는 중입니다' : '') }) : '',
        sendOn: sendOn ?? (!streaming && chips.some((p) => p.q)),
        placeholder: placeholder ?? (chips.some((p) => p.q) ? '전체 질문 — 비워 두어도 됩니다' : null),
        rawText: raw,
      },
    });
  }

  /** The question panel over its chip (spec 3.7). */
  function questionPanel(p, { value = '', count = null, ime = false, n = p.n, single = false } = {}) {
    const heads = { text: `${p.label} 구간에 묻기`, cues: `${p.label} 문장에 묻기`, region: `${p.page}쪽 영역에 묻기`, frame: '지금 화면에 묻기 · 18:20' };
    const ph = { text: '이 구간에 대해 물을 것', cues: '이 문장에 대해 물을 것', region: '이 영역에 대해 물을 것', frame: '이 화면에 대해 물을 것' }[p.kind];
    const head = `${single ? '' : `${n} · `}${heads[p.kind]}`.replace('구간에', '구간에').replace(/ (\d)/g, `${NBSP1}$1`);
    const body = value
      ? `<span class="value is-tail">${ime ? `${esc(value.slice(0, -1))}<span class="ime">${esc(value.slice(-1))}</span>` : esc(value)}<span class="caret"></span></span>`
      : `<span class="caret"></span><span class="placeholder ellipsis">${ph}</span>`;
    const ct = count ? `<span class="pq-count ${count >= 190 ? 'is-near' : ''}">${count}/200</span>` : '';
    return `<div class="passage-q" id="pq" data-anchor="pchip-${n}" role="dialog" aria-label="${esc(head)}" ${ms('T1b', '질문 판(붙인 것에 묻는 질문 한 줄 · 200자 — ↩ 저장 · esc 되돌리기)')}>
      <div class="pq-head">${head}</div>
      <div class="field small is-focus">${body}${ct}</div>
    </div>`;
  }
  const LONG180 = (() => {
    const base = '이 근사가 성립하는 조건과 성립하지 않는 경우를 각각 예를 들어 설명하고, 각 단계의 배율이 서로 독립이라는 가정이 어디서 깨지는지도 함께 알려 주세요. 특히 신호를 끄는 반응이 있을 때 값이 얼마나 달라지는지 궁금합니다.';
    let s = base;
    while ([...s].length < 180) s += ' 추가로 설명해 주세요.';
    return [...s].slice(0, 180).join('');
  })();

  /** A one-line reason over the composer for three seconds (spec 14). */
  const attachFail = (text, ic = 'circle-alert') => `<div class="tu-attach-fail" role="status" ${ms('T1b', '붙이지 못함 한 줄(3초)')}>${icon(ic, 'sm')}<span>${text}</span></div>`;

  // ── The user's bubble with its passages (spec 3.11) ─────────────────────────
  const timeChipT1 = (t, { key = null, id = '', title = null, tag = false } = {}) =>
    `<span class="cite" ${id ? `id="${id}"` : ''} role="link" title="${esc(title ?? `${t} 지점으로 이동`)}" ${tag ? ms('T1b', '시간 칩(문장 · 화면 — 누르면 그 자료의 탭이 그 시각으로)') : ''}>${key ? badge1(key) : ''}<span class="num">${t}</span></span>`;
  const pageChipT1 = (label, { key = null, id = '', title = null, st = '', tag = false } = {}) =>
    `<span class="cite ${st}" ${id ? `id="${id}"` : ''} role="link" title="${esc(title ?? `${label}으로 이동`)}" ${tag ? ms('T1b', '쪽 · 문단 칩(자료 표지 + "42쪽 ¶3" — 누르면 그 자료의 탭이 그 자리로)') : ''}>${key ? badge1(key) : ''}<span class="num">${label}</span></span>`;
  const bubblePassage = (p, { numbered, multi, hover = false }) => {
    const marks = numbered || multi ? `<span class="bp-marks">${numbered ? `<span class="passage-num" style="display:grid;place-items:center;width:14px;height:14px;border-radius:var(--radius-pill);background:var(--fill-pressed);color:var(--text-secondary);font:var(--type-caption);font-weight:var(--weight-semibold);line-height:14px">${p.n}</span>` : ''}${multi ? badge1(p.key) : ''}</span>` : '';
    const body =
      p.kind === 'region'
        ? `<div class="bp-image" role="img" aria-label="붙인 영역 · ${p.page}쪽" ${ms('T1b', '말풍선의 붙인 영역(160×120, 누르면 그 쪽의 영역으로)')}>${regionPic()}</div>`
        : p.kind === 'frame'
          ? `<div class="bp-image is-frame" role="img" aria-label="붙인 화면 · 18:20" ${ms('M8b', '말풍선의 붙인 화면(160×90, 누르면 그 시각으로)')}>${lectureSlide()}</div>`
          : `<div class="bp-quote">${esc(p.text)}</div>`;
    const chip = p.kind === 'text' || p.kind === 'region' ? pageChipT1(p.kind === 'region' ? `${p.page}쪽` : p.label, { key: multi ? p.key : null, title: `${multi ? `${p.key} · ${esc(t1[p.key])} · ` : ''}${p.page}쪽으로 이동`, tag: p.n === 1 }) : timeChipT1(p.kind === 'frame' ? '18:20' : p.label.split('–')[0], { key: multi ? p.key : null, tag: p.n === 3, title: `${multi ? `${p.key} · ${esc(t1[p.key])} · ` : ''}${p.kind === 'frame' ? '18:20' : p.label.split('–')[0]} 지점으로 이동` });
    const qline = p.q ? `<div class="bp-q">${icon('message-circle-question', 'sm')}<span>${esc(p.q)}</span></div>` : '';
    return `<div class="bubble-passage">${marks}<div class="bp-main">${body}${chip}${qline}</div></div>`;
  };
  /** A user turn with passages: three show, the fourth on folds when it has no question of its own (spec 3.11). */
  function userMsgT1(list, { overall = null, expanded = false, multi = true, scope = null, id = '' } = {}) {
    const numbered = list.length > 1;
    const visible = [];
    let hidden = 0;
    list.forEach((p, i) => {
      if (i < 3 || p.q || expanded) visible.push(p);
      else hidden += 1;
    });
    const more = hidden || (expanded && list.length > 3 && list.slice(3).some((p) => !p.q))
      ? `<span class="btn small plain has-icon passage-more" id="more-btn" title="${expanded ? '접기' : `붙인 것 ${list.slice(3).filter((p) => !p.q).length}개 더 보기`}">${icon(expanded ? 'chevron-up' : 'chevron-down', 'xs')}${expanded ? '접기' : `붙인 것${NBSP1}${hidden}개 더 보기`}</span>`
      : '';
    return `<div class="tu-msg user">
      <div class="bubble has-passages" ${ms('T1b', '사용자 말풍선의 붙인 것(번호 · 자료 표지 · 글 또는 그림 · 칩 · 질문 — 셋까지 보이고 질문 없는 것은 접힘)')}>${visible.map((p) => bubblePassage(p, { numbered, multi })).join('')}${more}${overall ? `<p class="bp-overall">${esc(overall)}</p>` : ''}</div>
      ${scope ?? ''}
    </div>`;
  }

  // ── The sent-scope line and its open list (spec 3.12) ───────────────────────
  function scopeLineT1({ sections = 0, pics = 0, mats = 1 }, { open = false, list = null, id = '', hover = false } = {}) {
    const bits = [];
    if (sections) bits.push(`<span class="num">구간${NBSP1}${sections}</span>`);
    if (pics) bits.push(`<span class="num">그림${NBSP1}${pics}</span>`);
    const sent = bits.length ? `${icon('send', 'sm')}${bits.join('<span class="dot">·</span>')}<span class="dot">·</span>` : '';
    const said = [sections && `구간 ${sections}개`, pics && `그림 ${pics}개`].filter(Boolean).join(', ');
    const label = `${said ? `보낸 것 ${said}, ` : ''}읽게 열어 둔\u00a0것 자료 ${mats}개 — 누르면 목록이 열립니다`;
    const line = `<div class="tu-scope ${open ? 'is-open' : ''} ${hover ? 'is-hover' : ''}" ${id ? `id="${id}"` : ''} role="button" aria-expanded="${open}" aria-label="${label}" title="${label}">${sent}${icon('book-open', 'sm')}<span class="num">자료${NBSP1}${mats}</span>${icon(open ? 'chevron-up' : 'chevron-down', 'xs')}</div>`;
    return open ? `${line}<dl class="tu-scope-list">${list.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` : line;
  }
  const scopeRow = (inner, tag = true) => `<div class="tu-scope-row" ${tag ? ms('T1b', '보낸 범위 줄(구간 N · 그림 N · 자료 N — 붙인 것이 없으면 자료 N만)') : ''}>${inner}</div>`;
  /** The open list (spec 3.12): what went out (passages with their questions), what was opened, what was read, what was searched. */
  function scopeListT1(list, { mats = SESS1, read = [['읽은 쪽', 'A · 41–42쪽'], ['읽은&nbsp;대본', 'B · 18:20–18:50']], found = null, unsent = false } = {}) {
    const rows = list.map((p) => {
      const nm = { text: `${p.label} 구간`, cues: `${p.label} 문장`, region: `${p.page}쪽 영역`, frame: '지금&nbsp;화면 · 18:20' }[p.kind];
      const cut = unsent && p.kind === 'region' ? ' <span class="unsent">— 그림은 보내지 못함</span>' : unsent && p.kind === 'frame' ? ' <span class="unsent">— 보내지 못함</span>' : '';
      const qt = p.q ? ` <span class="qt">${cut ? '·' : '—'} ‘${esc(p.q)}’</span>` : '';
      return `<span class="row ellipsis" style="display:block">${p.n} · ${nm}${cut}${qt}</span>`;
    });
    const out = [['보낸 것', ['질문', ...rows].join('')]];
    out.push(['읽게 열어 둔 것', mats.slice(0, 2).map((m) => `<span class="row ellipsis" style="display:block">${m.key} ${esc(m.title)}</span>`).join('')]);
    out.push(...read.map(([k, v]) => [k, v]));
    if (found) out.push(['찾은 것', found]);
    out.push(['에이전트', 'Claude Code']);
    return out;
  }

  // ── Answers over several materials (spec 6.9, 8.6) ──────────────────────────
  const toolK = (key, ic, label, title, st = '') => tool(ic, `${key ? `${badge1(key)}` : ''}${label}`, { title, st });
  const TOOL_PASSAGES = tool('text-select', '붙인 것 확인', { title: '질문에 붙인 것과 그 위치를 확인했습니다' });
  const toolSearch = (st = 'done', n = 12) =>
    st === 'running'
      ? tool('search', '‘세포 신호’ 찾는 중', { st: 'is-running', title: '세션의 자료에서 ‘세포 신호’를 찾는 중입니다' })
      : st === 'none'
        ? tool('search-x', '‘세포 신호’ 찾은 곳 없음', { title: '세션의 자료에서 ‘세포 신호’를 찾았지만 맞는 곳이 없었습니다' })
        : tool('search', `‘세포 신호’ 찾음 · ${n}곳`, { title: `세션의 자료에서 ‘세포 신호’를 찾아 ${n}곳을 보았습니다` });
  const QM = '교재의 증폭 배율과 강의의 설명을 비교해 주세요.';
  /** The two-material answer: a paragraph chip of A, a time chip of B and a page chip of A — each with its material mark. */
  const multiBody = ({ a = pageChipT1('42쪽&nbsp;¶3', { key: 'A', title: `A · ${esc(t1.A)} · 42쪽 문단 3으로 이동`, tag: true }), b = timeChipT1('18:20', { key: 'B', title: `B · ${esc(t1.B)} · 18:20 지점으로 이동`, tag: true }), c = pageChipT1('7쪽', { key: 'A', title: `A · ${esc(t1.A)} · 7쪽으로 이동` }), two = true } = {}) =>
    `<p>교재는 증폭 배율이 단계마다 더해지지 않고 곱해진다고 설명합니다. 수용체와 고리화효소 두 단계만 곱해도 신호가 만 배가 ${tail('된다고 합니다.', a)}</p>
     <p>강의는 같은 내용을 수백 배라는 말로 풀어 ${tail('설명합니다.', b)}${two ? ` 이 흐름을 보여 주는 첫 그림은 교재 앞부분에도 ${tail('나옵니다.', c)}` : ''}</p>`;
  const answerMulti = ({ tools, body = multiBody(), foot = answerFoot(true), cls = '' } = {}) =>
    tutorMsg({
      cls,
      tools: tools ?? [toolK('A', 'book-open-text', '7쪽 읽음', 'A 자료의 7쪽 본문을 읽었습니다'), toolK('A', 'book-open-text', '41–42쪽 읽음', 'A 자료의 41–42쪽 본문을 읽었습니다'), toolK('B', 'book-open-text', '18:20–18:50 대본 읽음', 'B 자료의 18:20–18:50 대본을 읽었습니다')],
      tagTools: true,
      body,
      foot,
    });
  /** "출처 없음" over several materials: the tooltip names the cause (spec 14). */
  const unverifiedK = (why, id) => `<span class="cite is-unverified" id="${id}" tabindex="0" title="${esc(why)}" ${ms('T1b', '출처 없음 칩(읽지 않은 문단 · 문단 밖 · 없는 자료 · 뺀 자료)')}>${icon('circle-help', 'xs')}출처 없음</span>`;
  const WHY1 = {
    'unread-para': '확인되지 않은 인용 · 튜터가 가리킨 42쪽 문단&nbsp;3을 이번 답에서 읽지 않았습니다',
    'outside-para': '확인되지 않은 인용 · 42쪽에는 문단&nbsp;9개가 있습니다',
    'no-key': '확인되지 않은 인용 · 이&nbsp;세션에 F&nbsp;자료가 없습니다',
    removed: '확인되지 않은 인용 · B&nbsp;자료는 이&nbsp;세션에서 뺐습니다',
  };
  const outsideNotice = (n) => `<div class="tu-notice" role="status" ${ms('T1b', '확인 못 한 인용 안내(모두 밖의 원인 줄 — 단추 없음)')}>${icon('circle-help', 'c-warning')}<div class="nt">인용 ${n}개를 확인하지 못했습니다</div><div class="nt-text">튜터가 이&nbsp;세션에 없는 자료나 문단을 가리켰습니다.</div></div>`;
  const mixedNotice = (n, { brief = false } = {}) =>
    brief
      ? `<div class="tu-notice is-brief" role="status" ${ms('T1b', '확인 못 한 인용 안내(다시 물은 뒤 제목 줄만)')}>${icon('circle-help', 'c-warning')}<div class="nt">인용 ${n}개를 확인하지 못했습니다</div></div>`
      : `<div class="tu-notice" role="status" ${ms('T1b', '원문 근거로 다시 묻기(쪽 · 문단 · 시간이 섞임)')}>${icon('circle-help', 'c-warning')}<div class="nt">인용 ${n}개를 확인하지 못했습니다</div>
      <div class="nt-text">튜터가 이번 답에서 읽지 않은 곳을 가리켰습니다. 원문 근거로 다시 물으면 튜터가 먼저 그곳을 읽고 답하게 합니다. 이번에도 읽지 않은 곳을 가리키면 다시 표시합니다.</div>
      <div class="nt-actions"><span class="btn small">원문 근거로 다시 묻기</span></div></div>`;
  const askM = (text, { open = false, list = null, mats = 3, tag = false, scopeId = '' } = {}) =>
    userMsgT1([], { overall: text, scope: scopeRow(scopeLineT1({ mats }, { open, list, id: scopeId }), tag) });

  /** The reground turn over two materials (spec 6.10): the fixed request, then an answer that read first. */
  function regroundMixed() {
    return (
      userMsgT1([], {
        overall: 'A 57쪽 문단 3, B 18:20 대본을 먼저 읽고 다시 답해 주세요.',
        scope: scopeRow(scopeLineT1({ mats: 3 }, { open: true, list: [['보낸 것', '원문 근거 요청'], ['읽게 열어 둔 것', SESS1.map((m) => `<span class="row ellipsis" style="display:block">${m.key} ${esc(m.title)}</span>`).join('')], ['읽은 쪽', 'A · 57쪽'], ['읽은&nbsp;대본', 'B · 18:20–18:50'], ['에이전트', 'Claude Code']] }), true),
      }) +
      tutorMsg({
        tools: [toolK('A', 'book-open-text', '57쪽 읽음', 'A 자료의 57쪽 본문을 읽었습니다'), toolK('B', 'book-open-text', '18:20–18:50 대본 읽음', 'B 자료의 18:20–18:50 대본을 읽었습니다')],
        body: `<p>읽고 다시 정리했습니다. 여러 경로가 같은 표적을 두고 겨루면 배율이 줄어들고, 강의도 켜는 속도와 끄는 속도의 균형이 반응의 크기를 ${tail('정한다고 말합니다.', pageChipT1('57쪽&nbsp;¶3', { key: 'A', title: `A · ${esc(t1.A)} · 57쪽 문단 3으로 이동` }) + timeChipT1('18:20', { key: 'B', title: `B · ${esc(t1.B)} · 18:20 지점으로 이동` }))}</p>`,
        foot: answerFoot(),
      })
    );
  }

  /** S2's one turn: the session began in the lecture (A), and this tab shows the PDF (B). */
  const s2Thread = () =>
    dateHead1() + askM(QM, { mats: 3 }) +
    tutorMsg({
      tools: [toolK('A', 'book-open-text', '18:20–18:50 대본 읽음', 'A 자료의 18:20–18:50 대본을 읽었습니다'), toolK('B', 'book-open-text', '41–42쪽 읽음', 'B 자료의 41–42쪽 본문을 읽었습니다')],
      tagTools: true,
      body: `<p>교재는 증폭 배율이 단계마다 곱해진다고 설명하고, 강의는 같은 내용을 수백 배라는 말로 ${tail('풀어 줍니다.', timeChipT1('18:20', { key: 'A', title: `A · ${esc(t1.B)} · 18:20 지점으로 이동` }))} 두 단계만 곱해도 신호가 만 배가 ${tail('된다고 합니다.', pageChipT1('42쪽&nbsp;¶3', { key: 'B', title: `B · ${esc(t1.A)} · 42쪽 문단 3으로 이동` }))}</p>`,
      foot: answerFoot(),
    });
  const dateHead1 = () => sessionTitle();

  // ── The empty session and the pieces of the panel ───────────────────────────
  const emptyT1 = () =>
    `<div class="pane-empty" ${ms('T1b', '빈 세션(PDF, 본문 있음 — @로 다른 자료를 더할 수 있다는 말과 쪽 · 문단)')}>${icon('file-text')}<div class="pe-title">${esc(T.item)}</div><div class="pe-text">이${NBSP1}자료에 대해 물어보세요. 본문에서 구간을 선택하면 질문에 붙고, @로 다른${NBSP1}자료를 더할 수 있습니다. 답에는 근거가 된 쪽과 문단이 함께 표시됩니다.</div></div>`;

  // ── The @ picker (spec 5.1) ──────────────────────────────────────────────────
  const AT_ROWS = {
    recent: [
      { k: 'video', t: '세포막 강의', m: '윤재하 · 2025' },
      { k: 'video', t: '강의 04 · 세포 신호', m: '윤재하 · 2025' },
      { k: 'pdf', t: '세포 신호 전달 리뷰', m: '한서진 · 2025' },
      { k: 'pdf', t: '분자생물학 6장 · 신호 전달', m: '한서진 외 · 2024', off: '이미 이 세션에 있습니다' },
      { k: 'pdf', t: '신호 증폭의 정량 모델', m: '배유나 · 2022' },
      { k: 'audio', t: '세포막 강의 녹음', m: '윤재하 · 2025' },
      { k: 'pdf', t: 'G Protein–Coupled Receptor Dynamics in Live Cells', m: 'Okafor, Lindqvist · 2023' },
      { k: 'pdf', t: 'Kinase Cascades: A Primer', m: 'Marlowe · 2021' },
    ],
    query: [
      { k: 'video', t: '세포막 강의', m: '윤재하 · 2025', off: '이미 이 세션에 있습니다', id: 'same' },
      { k: 'video', t: '세포막 강의 (사본)', m: '윤재하 · 2025', off: '같은 파일의 자료가 이미 이 세션에 있습니다', id: 'revision' },
      { k: 'pdf', t: '세포 신호 전달 리뷰', m: '한서진 · 2025' },
      { k: 'video', t: '강의 04 · 세포 신호', m: '윤재하 · 2025' },
      { k: 'pdf', t: '세포막 수용체 정리', m: '— · 2026', off: '원본 파일이 없습니다', id: 'missing' },
    ],
  };
  function atPicker(rows, { word = '', ime = false, activeIdx = 0, note = null, tipRow = null } = {}) {
    const mark = (t) => {
      const i = word ? t.indexOf(word) : -1;
      return i < 0 ? esc(t) : `${esc(t.slice(0, i))}<mark>${esc(word)}</mark>${esc(t.slice(i + word.length))}`;
    };
    const body = note
      ? `<div class="at-note" role="status">${note}</div>`
      : rows.map((r, i) => `<div class="at-row ${r.off ? 'is-disabled' : ''} ${i === activeIdx && !r.off ? 'is-active' : ''}" id="atr-${r.id ?? i}" role="option" aria-selected="${i === activeIdx}" ${r.off ? 'aria-disabled="true"' : ''} title="${esc(r.off ?? r.t)}">${icon(KIND_IC[r.k], 'sm')}<span class="t">${mark(r.t)}</span><span class="m">${esc(r.m)}</span></div>`).join('');
    return `<div class="at-picker" data-anchor="composer" data-above="composer" role="listbox" aria-label="자료 더하기" ${ms('T1b', '@ 고르기(제목 찾기 — 자료 · 영상 · 오디오, 휴지통 밖 · 쓸 수 없는 행은 툴팁이 이유)')}>${body}</div>`;
  }
  const atText = (rest, { ime = null } = {}) => `<span style="color:var(--accent-text)">@</span>${rest ? esc(rest) : ''}${ime ? `<span class="ime" style="text-decoration:underline;text-underline-offset:2px">${ime}</span>` : ''}`;
  const rowTip = (anchor, text) => `<span class="tooltip" data-anchor="${anchor}" role="tooltip">${text}</span>`;

  // ── The PDF stage of T1b: region mode, marks of the basket, the paragraph highlight ──────────────────────────
  /** The English paper's first page with one paragraph marked (spec 7.7: a paragraph that runs over the columns is marked block by block). */
  function paperPageT1({ marked = false, fading = false } = {}) {
    const p = (t, cls = '') => `<p class="${cls}">${t}</p>`;
    const mk = (t) => (marked ? `<span class="cite-para ${fading ? 'is-fading' : ''}" ${ms('T1b', '문단 강조(바탕 + 왼쪽 막대 — 줄 덩이마다, 3초 뒤 300ms 동안 옅어짐)')}>${t}</span>` : t);
    return `<div class="pdf-page paper" aria-label="1쪽">
      <div class="paper-head">
        <div class="paper-kicker">Research Article</div>
        <h3>G Protein–Coupled Receptor Dynamics in Live Cells</h3>
        <div class="paper-authors">Mara Okafor, Henrik Lindqvist</div>
        <div class="paper-aff">Department of Cell Biology, Northfield Institute (fictional)</div>
      </div>
      <div class="paper-abstract"><b>Abstract</b> Receptor activation is usually described as a switch, yet single-cell imaging shows a continuum of short-lived states. We tracked labelled receptors at the plasma membrane and measured how long each state lasts before G protein coupling.</div>
      <div class="paper-cols">
        ${p('<b>Introduction.</b> Cells read their environment through receptors that span the plasma membrane. The largest family couples to heterotrimeric G proteins, which in turn regulate enzymes that produce second messengers. Bulk assays average away the timing of individual activations.')}
        ${p(mk('Here we follow individual receptors in living cells and relate the duration of each active state to the signal it produces. We find that duration, not the number of receptors bound, best predicts the response. The relationship held across ligand concentrations, suggesting that cells measure time rather than occupancy, and a simple two-step model reproduces the data when G protein coupling is rate limiting.'))}
        ${p('<b>Results.</b> Labelled receptors were imaged at 20 frames per second. Active states shorter than 200 ms produced no detectable second messenger; states longer than one second produced a response that scaled with duration.')}
      </div>
      <div class="folio">1</div>
    </div>`;
  }
  /** One stage of the reader beside the tutor: `zoom` fits the width; the options draw what the scene is about. */
  function stageT1({ pages = [42, 43], zoom = 1, top = 16, region = false, rect = null, marks = null, para = null, fading = false, ring = null, fallback = false, paper = false, loading = false, tutorPin = false } = {}) {
    const regionSvg = `<svg class="region-mark" style="inset:-8px;width:calc(100% + 16px);height:calc(100% + 16px)" aria-hidden="true"><rect x="0.75" y="0.75" rx="3" style="width:calc(100% - 1.5px);height:calc(100% - 1.5px)"/></svg>`;
    const body = (n) => {
      let h = pageBody(n, { find: false }).replace('class="hl"', 'class=""');
      if (n !== 42) return h;
      if (marks) {
        h = h
          .replace(`<p>${T.selection.text.slice(0, 5)}`, `<p class="has-attach"><span class="attach-bar" title="질문에 붙은 구간"></span>${T.selection.text.slice(0, 5)}`)
          .replace(T.selection.text, `<span class="attached" ${ms('T1b', '질문에 붙은 구간 표시(바구니의 구간마다 — 쪽 위에는 번호가 없음)')}>${T.selection.text}</span>`)
          .replace('<p>신호의 세기는', '<p class="has-attach"><span class="attach-bar" style="height:42px" title="질문에 붙은 구간"></span><span class="attached">신호의 세기는')
          .replace('더 오래 지속된다.</p>', '더 오래 지속된다.</span></p>')
          .replace('<figure class="fig">', `<figure class="fig has-region">${marks.includes('region') ? `<span ${ms('T1b', '바구니의 영역 표시(점선 1.5px, 대시 4 · 3)')}>${regionSvg}</span>` : ''}`);
      }
      if (region === 'drag' || region === 'bar') {
        h = h.replace('<figure class="fig">', `<figure class="fig has-region">${region === 'drag' ? `<span class="region-rect" style="left:36px;top:-2px;width:300px;height:142px" ${ms('T1b', '끄는 중의 사각형(테두리 2px 강조색 · 안은 옅은 강조색)')}></span><span class="region-cursor" style="left:326px;top:130px">${icon('crosshair')}</span>` : `<span class="region-cursor" style="left:150px;top:60px">${icon('crosshair')}</span>`}`);
      }
      if (tutorPin) h = h.replace('<p>세포 밖의 신호 분자', `<p class="has-pin">${tutorPin}세포 밖의 신호 분자`); // M9b: the saved note's cover (spec 13.7)
      if (para === 'one-column') {
        h = h.replace('<p>세포 밖의 신호 분자', `<p><span class="cite-para ${fading ? 'is-fading' : ''}" ${ms('T1b', '문단 강조(바탕 + 왼쪽 막대 — 줄 덩이마다, 3초 뒤 300ms 동안 옅어짐)')}>세포 밖의 신호 분자`).replace('처음의 작은 신호는 단계를 거칠수록 커진다.</p>', '처음의 작은 신호는 단계를 거칠수록 커진다.</span></p>');
      }
      return h;
    };
    const barHtml = region ? `<div class="region-bar" role="status" ${ms('T1b', '영역 모드 안내 막대(높이 32 — 끌기 · ↩ 보이는 쪽 전체 · esc 취소)')}>붙일 영역을 끌어서 고르세요 · ↩ 보이는 쪽 전체 · esc 취소</div>` : '';
    const pagesHtml = loading
      ? `<div class="pdf-page placeholder" ${ms('M7', 'PDF 여는 중')}><div class="stage-center"><div class="loading"><span class="spinner"></span>42쪽을 여는 중…</div></div></div>`
      : paper
        ? paperPageT1({ marked: !!para && para !== 'fallback' && para !== 'none', fading })
        : pages.map((n) => `<div class="pdf-page ${ring === n ? 'cite-page' : ''} ${fallback && ring === n ? 'is-fallback' : ''}" aria-label="${n}쪽" ${ring === n ? ms('T1a', '인용한 쪽 표시(누른 뒤 잠시)') : ''}>${body(n)}</div>`).join('');
    return `<div class="pdf-stage tu-stage ${region ? 'is-region' : ''}" style="--pg-zoom:${zoom}">${barHtml}<div class="pdf-scroll" style="top:${top}px">${pagesHtml}</div></div>`;
  }

  // ── The window: the reader beside the tutor at the scene's width ────────────────────────────────────────────
  function t1Win({ panel, stage = {}, nav, navList, overlays = '', tab = 'pdf', noSidebar = false, page = '42', current = 42, tipOnToggle = true, notesSeg = false } = {}) {
    const w = Number(q1('w')) || 0;
    const panelW = w && w <= 400 ? w : null; // `w` up to 400 is the panel's own width; from 960 the window's
    const winW = w > 400 ? w : 1440;
    const stageOpts = { custom: (zoom) => stageT1({ ...stage, zoom }) };
    const pagesN = tab === 'paper' ? '9' : '68';
    if (winW >= 1440) return readerWindow({ panel, slotW: panelW ?? 380, pages: pagesN, page, current, nav, navList, stageOpts, overlays, noSidebar, tabActive: tab, notesSeg });
    const slotW = Math.max(320, Math.min(380, winW - 240 - 440)); // the tutor shrinks first; the reader holds 440 (design-spec 2.5)
    const open = winW >= 1000 || q1('open') === 'tutor';
    const noSb = (open && winW < 1000) || noSidebar;
    const sbW = noSb ? 0 : 240;
    const win = readerWindow({
      panel: open ? panel : null,
      slotW,
      page,
      current,
      nav,
      navList,
      stageOpts,
      overlays,
      noSidebar: noSb,
      winW,
      winH: winW <= 960 ? 640 : 768,
      desktop: true,
      tabActive: tab,
      notesSeg,
      mainTip: open || !tipOnToggle ? '' : tip('slot-toggle', '오른쪽 패널 보기', '⌥⌘I'),
    });
    const note = !open
      ? `창 ${winW} · 사이드바 240 + 리더 ${winW - 240} — 240 + 320 + 리더 440 = 1000에 못 미쳐 오른쪽 패널이 접혔습니다`
      : noSb
        ? `창 ${winW} · 튜터를 펴면 사이드바가 접힙니다(자동, 저장하지 않음) — 리더 ${winW - slotW} + 튜터 ${slotW}`
        : `창 ${winW} · 사이드바 ${sbW} + 리더 ${winW - sbW - slotW} + 튜터 ${slotW}${slotW < 380 ? ' — 1060 아래에서 튜터가 줄고 리더는 440을 지킵니다(최소 320)' : ''}`;
    return `<div class="desktop">${win}<div class="sim-note">${note}</div></div>`;
  }

  // ── tutor.html ?m=t1b ───────────────────────────────────────────────────────────────────────────────────────
  const SESS_AB = SESS1.slice(0, 2);
  const EXTRA = [
    { n: 6, kind: 'text', key: 'A', page: 42, label: '42쪽', text: 'G 단백질의 GTP 가수분해 속도가 느릴수록 한 번의 자극이 더 오래 지속된다.', q: null },
    { n: 7, kind: 'cues', key: 'B', label: '19:03–19:15', text: 'GTP가 GDP로 가수분해되면 G 단백질은 다시 꺼집니다. 그리고 포스포다이에스터레이스가 cAMP를 분해하죠.', q: null },
    { n: 8, kind: 'text', key: 'A', page: 44, label: '44쪽', text: 'G 단백질 연결 수용체는 일곱 번 세포막을 통과하는 구조를 가진 수용체로, 사람 유전체에서 가장 큰 수용체 무리를 이룬다.', q: null },
  ];
  const ALL8 = [...t1.passages, ...EXTRA];
  const renum = (list) => list.map((p, i) => ({ ...p, n: i + 1 }));
  const QSEARCH = '‘세포 신호’가 나오는 곳을 찾아서 알려 주세요.';

  function tutorT1b() {
    stickyText = q1('chip') === 'passages' || q1('bubble') || q1('sent') ? t1.overall : q1('search') ? QSEARCH : QM;
    document.documentElement.dataset.msg = 'bubble';
    document.documentElement.dataset.page = M.isDark() ? 'dark' : 'original';
    const st = q1('state');
    const step = q1('step');
    const panelOf = ({ body, comp, tooltip = '', overlay = '', head = { newDisabled: true }, line = '' }) => panel({ head, body, comp, tooltip, overlay, line });
    const empty = (compOpts, extra = {}) => panelOf({ body: emptyT1(), comp: composerT1(compOpts), ...extra });
    const conv = (inner, compOpts, extra = {}) => panelOf({ head: {}, body: thread(inner, { end: extra.end ?? true }), comp: (extra.before ?? '') + composerT1(compOpts), tooltip: extra.tooltip ?? '', overlay: extra.overlay ?? '' });
    const win = (panel, o = {}) => t1Win({ panel, ...o });
    const P = t1.passages;
    const [pText, pRegion, pFrame, pCues, pText2] = P;
    const regionQ = { ...pRegion, q: '이 그림의 화살표는 무엇을 뜻하나요?' };
    const hoverTip = (n, text, wrap = true) => (wrap ? wrapTip(`pchip-${n}`, text, 'above') : tip(`pchip-${n}`, text, '', { place: 'above' }));

    // ⑪ the consent card and the agent chooser (P-55)
    if (st === '2') return win(panelOf({ head: { buttons: false }, body: `<div class="tu-scroll">${consentCard()}</div>` }));
    if (step === 'agents') {
      tu.states = true;
      return win(panelOf({ head: { buttons: false }, body: agentPicker() }));
    }

    // ② the basket's chips
    const tipK = ['text', 'cues', 'region', 'frame'].includes(q1('tip')) ? q1('tip') : null;
    const bk = q1('basket');
    if (bk === 'mixed' || tipK) {
      const list = tipK ? withoutQ(P) : P;
      const n = tipK ? { text: 1, region: 2, frame: 3, cues: 4 }[tipK] : null;
      return win(empty({ row: SESS_AB, chips: list, multi: true, hoverN: n }, n ? { tooltip: hoverTip(n, chipTip(list[n - 1])) } : {}));
    }
    if (bk === 'one') return win(empty({ chips: [{ ...P[0], q: null }], multi: false }));
    if (bk === 'overflow') return win(empty({ row: SESS_AB, chips: ALL8, multi: true, scrolls: true }));
    const refused = q1('refused');
    if (refused) {
      const imgs = [pRegion, { n: 2, kind: 'region', key: 'A', page: 42, label: '42쪽 영역', text: '', q: null }, pFrame, { n: 4, kind: 'region', key: 'A', page: 12, label: '12쪽 영역', text: '', q: null }];
      const list = refused === 'full' ? ALL8 : refused === 'images' ? renum([pText, ...imgs]) : renum([pText, pText2, pCues]);
      const note = { full: '질문 하나에 붙일 수 있는 것은 8개까지입니다', images: '질문 하나에 그림은 4장까지 붙습니다', chars: '붙인 글이 너무 길어 더 붙이지 못했습니다' }[refused];
      return win(panelOf({ body: emptyT1(), comp: attachFail(note) + composerT1({ row: SESS_AB, chips: list, multi: true, scrolls: refused === 'full', region: refused === 'images' ? 'images' : 'on' }) }));
    }

    // ① a question for each passage
    const qk = q1('q');
    if (qk === 'chip') return win(empty({ row: SESS_AB, chips: P, multi: true, hoverN: 1 }, { tooltip: hoverTip(1, chipTip(P[0])) }));
    if (qk === 'send') return win(empty({ row: SESS_AB, chips: P, multi: true, sendOn: true }));
    if (qk === 'panel') {
      const kind = q1('panel') ?? 'empty';
      if (kind === 'streaming') {
        const inner = dateHead1() + askM('교재의 증폭 배율과 강의의 설명을 비교해 주세요.', { mats: 2 }) + tutorMsg({ cls: 'is-streaming', tools: [toolK('A', 'book-open-text', '41–42쪽 읽음', 'A 자료의 41–42쪽 본문을 읽었습니다')], body: `<p>교재는 증폭 배율이 단계마다 더해지지 않고<span class="stream-caret"></span></p>` });
        return win(conv(inner, { row: SESS_AB, chips: P, multi: true, streaming: true, focus: false, region: 'streaming' }, { tooltip: whyTip('pchip-1', '질문 달기', '답을 받는 중입니다') }));
      }
      const o = { empty: {}, typing: { value: P[0].q }, count: { value: LONG180, count: 180 }, ime: { value: '이 근사는 언제까지 맞나요', ime: true } }[kind];
      const list = kind === 'empty' || kind === 'count' ? withoutQ(P) : P.map((p, i) => (i === 0 ? { ...p, q: null } : p));
      return win(empty({ row: SESS_AB, chips: list, multi: true, openN: 1, focus: false }, { overlay: questionPanel(list[0], o) }));
    }

    // ① the user's bubble
    const bub = q1('bubble');
    if (bub) {
      const q3 = renum([pText, pCues, regionQ]);
      const sc = scopeRow(scopeLineT1({ sections: 3, pics: 2, mats: 2 }), true);
      const view = {
        three: () => userMsgT1(withoutQ(P), { overall: t1.overall, scope: sc }),
        open: () => userMsgT1(withoutQ(P), { overall: t1.overall, scope: sc, expanded: true }),
        questions: () => userMsgT1(q3, { overall: t1.overall, scope: scopeRow(scopeLineT1({ sections: 2, pics: 1, mats: 2 })) }),
        'no-overall': () => userMsgT1(q3, { overall: null, scope: scopeRow(scopeLineT1({ sections: 2, pics: 1, mats: 2 })) }),
        'fold-q': () => userMsgT1(P.map((p) => (p.n === 4 ? p : { ...p, q: null })), { overall: t1.overall, scope: sc }),
      }[bub];
      return win(conv(dateHead1() + view(), { row: SESS_AB, multi: true }, { end: false }));
    }

    // ① the sent line and its list; the "붙인 것 확인" chip
    const sent = q1('sent');
    if (sent === 'line') {
      return win(conv(dateHead1() + userMsgT1(P, { overall: t1.overall, scope: scopeRow(scopeLineT1({ sections: 3, pics: 2, mats: 2 }, { hover: true, id: 'scope-line' })) }), { row: SESS_AB, multi: true }, { end: false, tooltip: wrapTip('scope-line', '보낸 것 구간 3개, 그림 2개, 읽게 열어 둔\u00a0것 자료 2개 — 누르면 목록이 열립니다') }));
    }
    if (sent === 'list') {
      const four = renum([pText, pCues, regionQ, pFrame]);
      const list = scopeListT1(four, { unsent: true, read: [['읽은 쪽', 'A · 41–42쪽'], ['읽은&nbsp;대본', 'B · 18:20–18:50']] });
      return win(conv(dateHead1() + userMsgT1(four, { overall: t1.overall, scope: scopeRow(scopeLineT1({ sections: 2, mats: 2 }, { open: true, list })) }), { row: SESS_AB, multi: true }, { end: true }));
    }
    if (q1('chip') === 'passages') {
      const three = renum([pText, pCues, regionQ]);
      const c1 = pageChipT1('42쪽&nbsp;¶3', { key: 'A', title: `A · ${esc(t1.A)} · 42쪽 문단 3으로 이동` });
      const c2 = timeChipT1('18:20', { key: 'B', title: `B · ${esc(t1.B)} · 18:20 지점으로 이동` });
      const c3 = pageChipT1('7쪽', { key: 'A', title: `A · ${esc(t1.A)} · 7쪽으로 이동` });
      const body = `<p><b>1번</b> — 단계마다 곱한 값이므로, 끄는 반응이 없는 경우에만 거의 맞는 근사입니다${tail('.', c1)}</p>
        <p><b>2번</b> — 강의의 수백 배는 한 단계의 배율이고, 교재의 만 배는 두 단계를 곱한 값입니다${tail('.', c2)}</p>
        <p><b>3번</b> — 그림의 화살표는 단계마다 켜지는 분자가 늘어나는 흐름을 뜻합니다${tail('.', c3)}</p>
        <p>두 자료가 같은 방식으로 설명하는지는 단계 수를 세는 기준이 같은지에 달려 있습니다.</p>`;
      const inner = dateHead1() + userMsgT1(three, { overall: t1.overall, scope: scopeRow(scopeLineT1({ sections: 2, pics: 1, mats: 2 }), true) }) +
        tutorMsg({ tools: [TOOL_PASSAGES, toolK('A', 'book-open-text', '7쪽 읽음', 'A 자료의 7쪽 본문을 읽었습니다'), toolK('A', 'book-open-text', '41–42쪽 읽음', 'A 자료의 41–42쪽 본문을 읽었습니다'), toolK('B', 'book-open-text', '18:20–18:50 대본 읽음', 'B 자료의 18:20–18:50 대본을 읽었습니다')], tagTools: true, body, foot: answerFoot() });
      return win(conv(inner, { row: SESS_AB, multi: true }));
    }

    // ③ the @ picker and the materials row
    const at = q1('at');
    if (at) {
      const baseRow = [SESS1[0], SESS1[1]];
      const tipK3 = q1('tip');
      if (at === 'recent') return win(empty({ row: baseRow, text: atText(''), raw: true, multi: true, region: 'on', add: 'on' }, { overlay: atPicker(AT_ROWS.recent, { activeIdx: 0 }) }));
      if (at === 'query' || at === 'ime') {
        const rows = at === 'ime' ? AT_ROWS.query.filter((r) => r.t.startsWith('세')) : AT_ROWS.query;
        const text = at === 'ime' ? atText('', { ime: '셒' }) : atText('세포');
        const tipMap = { same: ['atr-same', '이미 이 세션에 있습니다'], revision: ['atr-revision', '같은 파일의 자료가 이미 이 세션에 있습니다'], missing: ['atr-missing', '원본 파일이 없습니다'] };
        return win(empty({ row: baseRow, text, raw: true, multi: true }, { overlay: atPicker(rows, { word: at === 'ime' ? '' : '세포', activeIdx: 2 }), tooltip: tipMap[tipK3] ? rowTip(tipMap[tipK3][0], tipMap[tipK3][1].replace('이 세션', `이${NBSP1}세션`)) : '' }));
      }
      if (at === 'full') {
        const five = [SESS1[0], SESS1[1], SESS1[2], { key: 'D', kind: 'pdf', title: '신호 증폭의 정량 모델' }, { key: 'E', kind: 'video', title: '강의 04 · 세포 신호' }];
        return win(conv(dateHead1() + askM(QM, { mats: 5 }) + answerMulti(), { row: five, text: atText(''), raw: true, multi: true }, { overlay: atPicker([], { note: '자료는 다섯 개까지 더할 수 있습니다' }) }));
      }
      if (at === 'none') return win(empty({ row: baseRow, text: atText('효소'), raw: true, multi: true }, { overlay: atPicker([], { note: '맞는 자료가 없습니다' }) }));
      if (at === 'pending') {
        return win(empty({ row: [{ key: 'A', kind: 'pdf', title: t1.A, home: true, tab: true }, { key: 'B', kind: 'video', title: t1.B, pending: true }, { key: 'C', kind: 'pdf', title: t1.C, pending: true }], multi: true }));
      }
      if (at === 'button') return win(empty({ row: baseRow, multi: true }, { tooltip: tip('at-btn', '자료 더하기', '@', { place: 'above' }) }));
      if (at === 'row') {
        const kind = q1('tip');
        const tipHtml = {
          home: wrapTip('mat-A', `A · ${esc(t1.B)} · 동영상 · 세션을 연 자료`, 'above'),
          tab: tip('matx-B', '이 탭의 자료는 뺄 수 없습니다', '', { place: 'above' }),
          streaming: tip('matx-C', '답을 받는 중입니다', '', { place: 'above' }),
        }[kind] ?? '';
        if (kind === 'streaming') {
          const inner = dateHead1() + askM(QM, { mats: 3 }) + tutorMsg({ cls: 'is-streaming', tools: [toolK('A', 'book-open-text', '18:20–18:50 대본 읽음', 'A 자료의 18:20–18:50 대본을 읽었습니다')], body: `<p>강의는 증폭 배율을 수백 배라는 말로 풀어<span class="stream-caret"></span></p>` });
          return win(conv(inner, { row: SESS2, streaming: true, focus: false, region: 'streaming' }, { tooltip: tipHtml }));
        }
        return win(conv(s2Thread(), { row: SESS2, multi: true }, { tooltip: tipHtml }));
      }
    }

    // ⑥ the search chip
    const search = q1('search');
    if (search) {
      const cites = tail('설명합니다.', pageChipT1('42쪽&nbsp;¶3', { key: 'A', title: `A · ${esc(t1.A)} · 42쪽 문단 3으로 이동`, tag: true }));
      const body = `<p>두 자료 모두 세포 신호를 다룹니다. 교재는 신호가 단계를 거쳐 커지는 과정을 ${cites} 강의는 수용체가 신호를 받는 단계부터 차례로 ${tail('설명합니다.', timeChipT1('0:12', { key: 'B', title: `B · ${esc(t1.B)} · 0:12 지점으로 이동` }))}</p>`;
      const reads = [toolK('A', 'book-open-text', '41–42쪽 읽음', 'A 자료의 41–42쪽 본문을 읽었습니다'), toolK('B', 'book-open-text', '0:00–0:30 대본 읽음', 'B 자료의 0:00–0:30 대본을 읽었습니다')];
      const ask = askM(QSEARCH, { mats: 3 });
      const comp = { row: SESS1, multi: true };
      const withTip = q1('tip') === '1';
      let inner;
      if (search === 'done' || search === 'sent-list') {
        const scope = search === 'sent-list'
          ? scopeRow(scopeLineT1({ mats: 3 }, { open: true, list: [['보낸 것', '질문'], ['읽게 열어 둔 것', SESS1.map((m) => `<span class="row ellipsis" style="display:block">${m.key} ${esc(m.title)}</span>`).join('')], ['읽은 쪽', 'A · 41–42쪽'], ['읽은&nbsp;대본', 'B · 0:00–0:30'], ['찾은 것', '‘세포 신호’ · 12곳'], ['에이전트', 'Claude Code']] }), true)
          : scopeRow(scopeLineT1({ mats: 3 }), true);
        inner = dateHead1() + userMsgT1([], { overall: QSEARCH, scope }) + tutorMsg({ tools: [toolSearch('done', 12).replace('class="tool ', 'id="search-chip" class="tool '), ...reads], tagTools: true, body, foot: answerFoot() });
      } else if (search === 'running') {
        inner = dateHead1() + ask + tutorMsg({ cls: 'is-streaming', tools: [toolSearch('running')], body: '' });
        return win(conv(inner, { ...comp, streaming: true, focus: false, region: 'streaming' }));
      } else if (search === 'none') {
        inner = dateHead1() + ask + tutorMsg({ tools: [toolSearch('none')], tagTools: true, body: '<p>두 자료에서 ‘세포 신호’가 들어 있는 곳을 찾지 못했습니다. 다른 낱말로 다시 찾아볼 수 있습니다.</p>', foot: answerFoot() });
      } else {
        inner = dateHead1() + ask + tutorMsg({ tools: [tool('search', '찾기 한도에 닿음', { title: '이번 질문에서 찾기는 10번까지입니다' })], tagTools: true, body: '<p>이번 질문에서 찾을 수 있는 횟수를 다 썼습니다. 지금까지 읽은 내용으로 답합니다.</p>', foot: answerFoot() });
      }
      return win(conv(inner, comp, { tooltip: withTip ? wrapTip('search-chip', '세션의 자료에서 ‘세포 신호’를 찾아 12곳을 보았습니다') : '' }));
    }

    // ④ several materials
    if (st === 'multi') {
      const cite = q1('cite');
      const tipN = q1('tip');
      const chipRead = q1('chip') === 'read-b';
      const base = { row: SESS1, multi: true };
      if (chipRead) return win(conv(s2Thread(), { row: SESS2, multi: true }));
      if (cite === 'checking') {
        const chk = checkingChip();
        const inner = dateHead1() + askM(QM, { mats: 3 }) + tutorMsg({ cls: 'is-streaming', tools: [toolK('A', 'book-open-text', '41–42쪽 읽음', 'A 자료의 41–42쪽 본문을 읽었습니다'), toolK('B', 'book-open-text', '18:20–18:50 대본 읽음', 'B 자료의 18:20–18:50 대본을 읽었습니다')], body: `<p>교재는 증폭 배율이 단계마다 더해지지 않고 곱해진다고 설명합니다. 수용체와 고리화효소 두 단계만 곱해도 신호가 만 배가 ${tail('된다고 합니다.', chk)} 강의는 같은 내용을 수백 배라는 말로 풀어 ${tail('설명하며', chk)}<span class="stream-caret"></span></p>` });
        return win(conv(inner, { ...base, streaming: true, focus: false, region: 'streaming' }));
      }
      if (tipN && WHY1[tipN]) {
        const bad = unverifiedK(WHY1[tipN], 'cite-none');
        const body = tipN === 'removed'
          ? `<p>교재는 증폭 배율이 곱해진다고 설명합니다. 강의에서는 같은 내용을 수백 배라는 말로 풀어 ${tail('설명합니다.', bad)}</p>`
          : multiBody({ a: bad, two: false });
        const notice = tipN === 'unread-para' ? mixedNotice(1) : outsideNotice(1);
        const readsOf = tipN === 'removed' ? [toolK('A', 'book-open-text', '41–42쪽 읽음', 'A 자료의 41–42쪽 본문을 읽었습니다')] : [toolK('A', 'book-open-text', '41–42쪽 읽음', 'A 자료의 41–42쪽 본문을 읽었습니다'), toolK('B', 'book-open-text', '18:20–18:50 대본 읽음', 'B 자료의 18:20–18:50 대본을 읽었습니다')]; // every go chip below has its read
        const inner = dateHead1() + askM(QM, { mats: tipN === 'removed' ? 2 : 3 }) + tutorMsg({ tools: readsOf, body, foot: answerFoot() + notice });
        return win(conv(inner, tipN === 'removed' ? { row: [SESS1[0], SESS1[2]], multi: true } : base, { tooltip: wrapTip('cite-none', WHY1[tipN]) }));
      }
      if (q1('unverified') === '1') {
        const inner = dateHead1() + askM(QM, { mats: 3 }) + tutorMsg({ tools: [toolK('A', 'book-open-text', '41–42쪽 읽음', 'A 자료의 41–42쪽 본문을 읽었습니다')], body: `<p>교재는 증폭 배율이 단계마다 곱해진다고 설명합니다. 두 단계만 곱해도 신호가 만 배가 ${tail('된다고 합니다.', unverifiedK(WHY1['outside-para'], 'cite-1'))} 보충 자료도 같은 방식으로 ${tail('설명합니다.', unverifiedK(WHY1['no-key'], 'cite-2'))}</p>`, foot: answerFoot() + outsideNotice(2) });
        return win(conv(inner, base));
      }
      if (q1('reground') === 'mixed') {
        const first = askM(QM, { mats: 3 }) + tutorMsg({ tools: [toolK('A', 'book-open-text', '41–42쪽 읽음', 'A 자료의 41–42쪽 본문을 읽었습니다')], body: `<p>교재는 증폭 배율이 곱해진다고 설명하고, 여러 경로가 같은 표적을 두고 겨루면 배율이 ${tail('줄어듭니다.', unverifiedK('확인되지 않은 인용 · 튜터가 가리킨 57쪽 문단&nbsp;3을 이번 답에서 읽지 않았습니다', 'cite-a'))} 강의도 균형이 반응의 크기를 ${tail('정한다고 합니다.', unverifiedK('확인되지 않은 인용 · 튜터가 가리킨 18:20 대본을 이번 답에서 읽지 않았습니다', 'cite-b'))}</p>`, foot: answerFoot() + mixedNotice(2, { brief: true }) });
        return win(conv(dateHead1() + first + regroundMixed(), base));
      }
      return win(conv(dateHead1() + askM(QM, { mats: 3, tag: true }) + answerMulti(), base));
    }
    return win(empty({ row: SESS_AB, chips: P, multi: true }));
  }

  // ── reader-pdf.html ?m=t1b ──────────────────────────────────────────────────────────────────────────────────
  /** Sessions of the PDF (the reader sidebar's 세션 칸) with the multi-material one in it (spec 6.11): `messages-square`, the tooltip says how many materials. */
  const MULTI_AT = `${t1.multi.at} · 자료${NBSP1}${t1.multi.n}개`;
  function readerSessionsT1() {
    const multi = sessionRow({ title: t1.multi.title, at: MULTI_AT }, { selected: true, id: 'multi-row', ic: 'messages-square' });
    const rows = (g) => g.rows.map((r) => sessionRow(r, { selected: false }) ).join('');
    return `<div class="sidebar-scroll tu-sess" role="tree" aria-label="세션" ${ms('T1b', '세션 칸(이 자료의 세션 — 여러 자료 세션은 messages-square 행, 툴팁에 자료 수)')}>
      <div class="section-label">오늘</div>${multi}${sessionRow({ title: '신호를 끄는 반응이 없으면 배율이 끝없이 커지나요?', at: '오전 8:50' })}
      <div class="section-label">어제</div>${sessionRow({ title: '6.3절을 다섯 줄로 요약해 주세요', at: '오후 9:12' })}
      <div class="section-label">지난 7일</div>${sessionRow({ title: '연습 문제 3번 풀이가 맞는지 봐 주세요', at: '10월 22일' })}${rows({ rows: [] })}</div>`;
  }
  const MARKS = [
    { n: 1, kind: 'text', key: 'A', page: 42, label: '42쪽', text: '전체 증폭 배율은 각 단계 배율의 곱으로 근사할 수 있다.', q: null },
    { n: 2, kind: 'text', key: 'A', page: 42, label: '42쪽', text: '신호의 세기는 증폭뿐 아니라 각 분자가 활성 상태로 머무는 시간에도 달려 있다.', q: null },
    { n: 3, kind: 'region', key: 'A', page: 42, label: '42쪽 영역', text: '', q: null },
  ];
  const ASKP = '증폭 배율은 어떻게 계산하나요?';
  function pdfT1b() {
    stickyText = q1('para') === 'two-column' ? '이 논문의 핵심 주장이 무엇인가요?' : q1('para') ? ASKP : QM;
    document.documentElement.dataset.msg = 'bubble';
    document.documentElement.dataset.page = M.isDark() ? 'dark' : 'original';
    const rg = q1('region');
    const pa = q1('para');
    const win = (panel, o = {}) => t1Win({ panel, ...o });
    const empty = (compOpts, extra = {}) => panel({ head: { newDisabled: true }, body: emptyT1(), comp: composerT1({ multi: false, ...compOpts }), ...extra });
    const conv = (inner, compOpts, extra = {}) => panel({ head: {}, body: thread(inner, { end: true }), comp: (extra.before ?? '') + composerT1({ multi: false, ...compOpts }), tooltip: extra.tooltip ?? '' });
    if (q1('nav') === 'sessions') {
      const inner = dateHead1() + askM(QM, { mats: 3 }) + answerMulti();
      return win(conv(inner, { row: SESS1, multi: true }), { nav: 'sessions', navList: readerSessionsT1(), overlays: q1('tip') === 'multi' ? wrapTip('multi-row', `${esc(t1.multi.title)} · ${MULTI_AT}`, '') : '' });
    }
    if (pa) {
      const chip = q1('chip') ?? (pa === 'fallback' || pa === 'fading' ? 'current' : 'current');
      const two = pa === 'two-column';
      const label = two ? '1쪽&nbsp;¶7' : '42쪽&nbsp;¶3';
      const lost = chip === 'lost';
      const c = pageChipT1(label, { st: chip === 'current' ? 'is-current' : lost ? 'is-disabled' : '', id: 'para-chip', title: lost ? '이 쪽이 있던 판본을 찾을 수 없습니다' : `${two ? '1쪽 문단 7' : '42쪽 문단 3'}으로 이동`, tag: true });
      const body = two
        ? `<p>이 논문은 수용체가 켜져 있는 시간의 길이가 반응의 크기를 가장 잘 예측한다고 ${tail('말합니다.', c)}</p>`
        : `<p>신호 분자 하나가 수용체에 붙으면 각 단계의 분자가 다음 단계의 분자를 여러 개씩 켜기 때문에, 처음의 작은 신호가 단계를 거칠수록 ${tail('커집니다.', c)}</p>`;
      const ans = tutorMsg({ tools: [tool('book-open-text', two ? '1쪽 읽음' : '42쪽 읽음', { title: `${two ? '1' : '42'}쪽 본문을 읽었습니다` })], tagTools: true, body, foot: answerFoot() });
      const inner = dateHead1() + userMsgT1([], { overall: two ? '이 논문의 핵심 주장이 무엇인가요?' : ASKP, scope: scopeRow(scopeLineT1({ mats: 1 }), false) }) + ans;
      const tooltip = lost ? wrapTip('para-chip', '이 쪽이 있던 판본을 찾을 수 없습니다') : '';
      const stage = two
        ? { paper: true, para: 'two-column', top: 16 }
        : pa === 'fallback'
          ? { pages: [42, 43], ring: 42, fallback: true }
          : { pages: [42, 43], para: chip === 'current' || pa === 'fading' ? 'one-column' : null, fading: pa === 'fading' };
      const tabOpts = two ? { tab: 'paper', noSidebar: true, page: '1', current: 1 } : {};
      return win(conv(inner, {}, { tooltip }), { stage, ...tabOpts });
    }
    // ② the region tool
    const tipK = q1('tip');
    const region = rg === 'pressed' || rg === 'bar' || rg === 'drag' ? 'pressed' : tipK === 'opening' ? 'opening' : tipK === 'streaming' ? 'streaming' : tipK === 'images' ? 'images' : 'on';
    if (tipK === 'opening') {
      return win(panel({ head: { newDisabled: true }, body: emptyT1(), comp: composerT1({ region: 'opening', disabled: true, ph: 'PDF를 여는 중입니다' }), tooltip: whyTip('region-btn', '영역 붙이기', 'PDF를 여는 중입니다') }), { stage: { loading: true } });
    }
    if (tipK === 'streaming') {
      const inner = dateHead1() + userMsgT1([], { overall: ASKP, scope: scopeRow(scopeLineT1({ mats: 1 }), false) }) + tutorMsg({ cls: 'is-streaming', tools: [tool('book-open-text', '42쪽 읽음', { title: '42쪽 본문을 읽었습니다' })], body: '<p>배율은 단계마다 더해지지 않고<span class="stream-caret"></span></p>' });
      return win(conv(inner, { region: 'streaming', streaming: true, focus: false }, { tooltip: whyTip('region-btn', '영역 붙이기', '답을 받는 중입니다') }));
    }
    if (tipK === 'images') {
      const four = [
        { n: 1, kind: 'region', key: 'A', page: 7, label: '7쪽 영역', text: '', q: null },
        { n: 2, kind: 'region', key: 'A', page: 12, label: '12쪽 영역', text: '', q: null },
        { n: 3, kind: 'region', key: 'A', page: 42, label: '42쪽 영역', text: '', q: null },
        { n: 4, kind: 'region', key: 'A', page: 44, label: '44쪽 영역', text: '', q: null },
      ];
      return win(empty({ chips: four, region: 'images' }, { tooltip: whyTip('region-btn', '영역 붙이기', '질문 하나에 그림은 4장까지 붙습니다') }));
    }
    if (rg === 'failed') return win(panel({ head: { newDisabled: true }, body: emptyT1(), comp: attachFail('이 영역을 붙이지 못했습니다. 다시 골라 주세요.') + composerT1({ multi: false }) }));
    if (rg === 'marks') return win(empty({ chips: MARKS, multi: false }), { stage: { marks: ['text', 'region'] } });
    if (rg === 'button') return win(empty({ region: 'on' }, { tooltip: tip('region-btn', '영역 붙이기', '⌥⌘A', { place: 'above' }) }));
    return win(empty({ region, multi: false }, { tooltip: rg === 'pressed' ? tip('region-btn', '영역 붙이기', '⌥⌘A', { place: 'above' }) : '' }), { stage: { region: rg === 'drag' ? 'drag' : 'bar' } });
  }

  // ── palette.html ?m=t1b — the 세션 group (spec 9.2) ─────────────────────────────────────────────────────────
  function paletteWindowT1b() {
    const only = q1('sessions') === 'only';
    const word = only ? '배율' : '신호';
    const mark = (s) => esc(s).replace(word, `<mark>${word}</mark>`);
    const item = (ic, title, meta, active) => `<div class="p-item ${active ? 'is-active' : ''}" role="option" aria-selected="${!!active}">${icon(ic)}<span class="p-title ellipsis">${mark(title)}</span><span class="p-meta">${meta}</span></div>`;
    const sess = (r, active) => {
      const ic = r.kind === 'multi' ? 'messages-square' : r.kind === 'fake' ? 'flask-conical' : 'message-square';
      const home = r.others ? `${esc(r.home)} 외${NBSP1}${r.others}개` : esc(r.home);
      const name = r.byQuestion ? esc(r.name) : mark(r.name); // matched by the first question only: nothing to mark in the name
      return `<div class="p-item ${active ? 'is-active' : ''}" role="option" aria-selected="${!!active}" title="${esc(r.name)} · ${r.at}${r.others ? ` · 자료${NBSP1}${r.others + 1}개` : ''}">${icon(ic)}<span class="p-title ellipsis">${name}${r.kind === 'fake' ? '<span class="tail"> · 가짜 에이전트</span>' : ''}</span><span class="p-meta">${home} · ${r.at}${active ? `${kbd('↩')}` : ''}</span></div>`;
    };
    // 9.1: names holding the first word come first (then the newest); a first-question-only match comes last.
    const ps = t1.paletteSessions;
    const rows = only ? [{ ...ps[1], byQuestion: false }, { ...ps[2], at: '어제 오후 9:12', byQuestion: false }, { ...ps[0], byQuestion: true }] : [ps[0], ps[1], ps[3], ps[4], ps[2]];
    const sessions = `<div ${ms('T1b', '팔레트 세션 결과(이름 · 첫 질문에서 찾음 — 이름에 맞은 낱말만 표시, 오른쪽에 집 자료와 날짜)')}>
          <div class="p-group">세션</div>
          ${rows.map((r, i) => sess(r, only && i === 0)).join('')}
        </div>`;
    const list = only
      ? `${sessions}
        <div class="p-group">명령</div>
        ${item('list-filter', `라이브러리에서 ‘${word}’ 검색`, kbd('⌘', 'F'))}`
      : `<div ${ms('M4', '팔레트 자료 결과')}>
          <div class="p-group">자료</div>
          ${item('file-text', '분자생물학 6장 · 신호 전달', `분자생물학 · 42쪽 ${kbd('↩')}`, true)}
          ${item('clapperboard', '강의 04 · 세포 신호', '분자생물학 · 18:20')}
          ${item('file-text', '신호 증폭의 정량 모델', '분자생물학')}
        </div>
        <div ${ms('M5', '팔레트 컬렉션 결과')}>
          <div class="p-group">컬렉션</div>
          ${item('folder', '6장 · 신호 전달', '분자생물학 안 · 14개')}
        </div>
        ${sessions}
        <div class="p-group">명령</div>
        ${item('list-filter', `라이브러리에서 ‘${word}’ 검색`, kbd('⌘', 'F'))}`;
    const html = `<div class="scrim" style="opacity:0.55"></div>
    <div class="palette" role="dialog" aria-label="명령 팔레트" ${ms('M3', '명령 팔레트')}>
      <div class="p-input">${icon('search')}<span>${word}</span><span class="caret"></span><span class="p-scope">${kbd('esc')}</span></div>
      <div class="p-list" role="listbox">${list}</div>
      <div class="p-foot">
        <span class="row">${kbd('↑')}${kbd('↓')}이동</span>
        <span class="row">${kbd('↩')}열기</span>
        <span class="row">${kbd('⌘', '↩')}새 탭에서 열기</span>
        <span class="spacer"></span>
        <span class="row">초성 검색 지원 · ㅅㅎ → 신호</span>
      </div>
    </div>`;
    const w = Number(q1('w')) || 1440;
    const lib = libraryWindow({ state: 'item', table: { focused: false }, overlays: html, ...(w < 1080 ? { noInspector: true, header: { inspectorOn: false, toggleTitle: '항목 패널 보기 ⌥⌘I' } } : {}) });
    return w < 1440 ? `<div class="desktop">${lib.replace('<div class="', `<div style="--win-w:${w}px;--win-h:768px" class="`)}</div>` : lib;
  }

  // ── library.html ?m=t1b — the sidebar's 세션 묶음 with a session under two materials (spec 6.11) ────────────
  const librarySessionsMulti = () => {
    const multi = (indent = 1) => sessionRow({ title: t1.multi.title, at: MULTI_AT }, { indent, ic: 'messages-square' });
    return `<div class="tu-lib-sessions" ${ms('T1b', '세션 묶음(같은 여러 자료 세션이 자료마다 — 활성 자료 아래마다 한 번씩)')}>
      <div class="section-label">세션</div>
      ${navRow({ label: t1.A, ic: 'file-text', children: true, open: true, muted: true })}${multi()}${sessionRow({ title: '신호를 끄는 반응이 없으면 배율이 끝없이 커지나요?', at: '오늘 오전 8:50' }, { indent: 1 })}
      ${navRow({ label: t1.B, ic: 'clapperboard', children: true, open: true, muted: true })}${multi()}
      ${navRow({ label: t1.C, ic: 'file-text', children: true, open: true, muted: true })}${multi()}
    </div>`;
  };

  // ── reader-video.html ?m=t1b — the transcript's marked range and the bar that attaches it (spec 3.4) ───────
  const MARKED_CUES = ['18:20', '18:29', '18:41'];
  const attachCuesBar = (o) => {
    const off = o.nosubs;
    const label = off ? '문장 붙이기' : o.marks === 'range' ? `문장${NBSP1}${MARKED_CUES.length}개 붙이기` : '문장 붙이기';
    return `<div class="attach-cues" ${ms('T1b', '대본 칸 아래 막대(문장 붙이기 — 표시가 n행이면 "문장 n개 붙이기", 자막이 없으면 비활성)')}><span class="btn small has-icon ${off ? 'is-disabled' : ''}" id="attach-cues-btn" title="${off ? '문장 붙이기 — 자막이 없습니다' : '문장 붙이기 ⇧⌘A'}" aria-label="문장 붙이기">${icon('text-quote', 'sm')}${label}</span></div>`;
  };
  function tutorPanelT1b(o) {
    return panel({ head: { newDisabled: true }, line: o.nosubs ? noSubsLine8b() : '', body: emptySession8b(o), comp: composerT1({ multi: false, region: null, frameBtn: o.audio ? null : 'on' }) });
  }
  const editMenuT1 = (audio) => `<div class="sim-menubar" aria-hidden="true"><b>Learn</b><span>파일</span><span class="on" id="mb-edit">편집</span><span>보기</span><span>이동</span><span>창</span><span>도움말</span></div>
    <div class="menu" data-anchor="mb-edit" style="width:280px" role="menu" ${ms('T1b', '편집 메뉴의 붙이기 묶음(앱 메뉴 그대로 — 오디오는 "지금 문장 붙이기", 영역 붙이기는 PDF에서만)')}>
      ${mi('실행 취소', { shortcut: '⌘Z', disabled: true })}${mi('실행 복귀', { shortcut: '⇧⌘Z', disabled: true })}
      <div class="msep"></div>
      ${mi('오려두기', { shortcut: '⌘X', disabled: true })}${mi('복사하기', { shortcut: '⌘C', disabled: true })}${mi('붙여넣기', { shortcut: '⌘V', disabled: true })}${mi('모두 선택', { shortcut: '⌘A', disabled: true })}
      <div class="msep"></div>
      ${mi('찾기', { shortcut: '⌘F' })}${mi('다음 찾기', { shortcut: '⌘G', disabled: true })}${mi('이전 찾기', { shortcut: '⇧⌘G', disabled: true })}${mi('선택한 글로 찾기', { shortcut: '⌘E', disabled: true })}
      <div class="msep"></div>
      ${mi(audio ? '지금 문장 붙이기' : '지금 화면 붙이기', { shortcut: '⇧⌘A', active: true })}${mi('영역 붙이기', { shortcut: '⌥⌘A', disabled: true })}
    </div>
    <div class="sim-note">네이티브${NBSP1}메뉴입니다. 모양은 시스템이 그립니다.</div>`;

  // ══ M9a — annotations, time memos, still-frame cards, the P2 gate (spec 2026-11-27 §3–§12, mockups §18 ①–⑨) ═════════════════════
  // Scene parameters (every one needs `m=9a`):
  //   reader-pdf     ① &tools=normal|tip-color|pressed-<highlight|underline|note|pen|eraser>|opening|color|chip-<saving|saved|failed>|failed-pop|folded|folded-open|folded-color  &w=1024|960 (&open=tutor)
  //                  ② &marks=colors-<original|sepia|dark>|underline|ink|notes|tail|ring-<highlight|pen|note>|flash|drawing|eraser|rotated|find|attached
  //                  ③ &pop=highlight|highlight-note|underline|note-draft|note-typing|note-count|ink|flipped|menu-selection|menu-annotation
  //                  ④ &nav=notes &pane=normal|kind-open|filtered|ellipsis|cursor|cursor-blur|empty|filtered-empty|flash
  //   reader-video   ⑤ &media=video|audio &memos=list|draft|editing|color|empty|dots|hover|overlap|toolbar  &w=1024|960
  //                  ⑥ &frame=bar|pen|eraser|drawing|letterbox|pillarbox|overlay|thumb|failed
  //   library        ⑦ &matches=pdf|video|count &menu=item &toast=done|none &scope=menu|noresults
  //   dialogs        ⑧ &scene=check-notes|purge-notes-<one|sessions|many|trash>|unsaved
  //   components     ⑨ &board=m9a
  const is9a = params.get('m') === '9a';
  const is9b = params.get('m') === '9b'; // M9b draws M9a's annotations (the 필기 칸, the memo pane, the note covers) too
  const q9 = (k) => params.get(k);
  /** Korean copy: a determiner and its noun, "필기 12개", and the short compounds are bound with U+00A0 (T1a P-27). */
  const COMP9 = ['필기 색', '필기 도구', '필기 칸', '시간 메모', '정지 화면', '확인 문제', '임시 내보내기', '필기 내보내기', '펜 필기', '디스크 공간'];
  const B = (s) => {
    let t = s.replace(/(^|[\s(‘“])(이|그|저|새|다른|각|모든|어느) (?=[가-힣])/g, '$1$2 ').replace(/(필기|메모|자료|세션|쪽|문장|획|명) (\d)/g, '$1 $2');
    for (const c of COMP9) t = t.split(c).join(c.replace(' ', ' '));
    return t;
  };

  // The tag colours' drawing values (spec 3.2): the ink of an underline, a pen stroke and a note cover is the tag colour with only L lowered
  // until it has 3:1 on the page colour (original · sepia) or raised on the dark page; the dark page's wash is L 88 % of the same hue at .26.
  const TAG9 = ['#ffd400', '#ff6666', '#5fb236', '#2ea8e5', '#a28ae5', '#e56eee', '#f19837', '#aaaaaa'];
  const COLOR_NAMES9 = ['노랑', '빨강', '초록', '파랑', '보라', '자홍', '주황', '회색'];
  const ANN9 = (() => {
    const toLin = (h) => [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    const lin2lab = ([r, g, b]) => {
      const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
      const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
      const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
      return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
    };
    const lab2lin = ([L, a, b]) => {
      const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
      const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
      const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
      return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
    };
    const inGamut = (v) => v.every((x) => x >= -0.0005 && x <= 1.0005);
    const fit = (L, C, h) => {
      let c = C;
      let v = lab2lin([L, c * Math.cos(h), c * Math.sin(h)]);
      while (!inGamut(v) && c > 0) { c = Math.max(0, c - 0.002); v = lab2lin([L, c * Math.cos(h), c * Math.sin(h)]); }
      return v.map((x) => Math.min(1, Math.max(0, x)));
    };
    const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const hex = (lin) => '#' + lin.map((c) => Math.round(Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)) * 255).toString(16).padStart(2, '0')).join('');
    const paper = { original: toLin('#ffffff'), sepia: fit(0.952, 0.028, (85 * Math.PI) / 180), dark: fit(0.24, 0.004, (250 * Math.PI) / 180) };
    const out = TAG9.map((tagHexV) => {
      const lin = toLin(tagHexV);
      const [L, a, b] = lin2lab(lin);
      const C = Math.hypot(a, b);
      const h = Math.atan2(b, a);
      const ink = (p, up) => {
        if (ratio(lum(lin), lum(p)) >= 3) return { hex: tagHexV, ratio: ratio(lum(lin), lum(p)), kept: true };
        let l = L;
        let v = lin;
        for (let i = 0; i < 400; i++) { l += up ? 0.003 : -0.003; v = fit(l, C, h); if (ratio(lum(v), lum(p)) >= 3) break; }
        return { hex: hex(v), ratio: ratio(lum(v), lum(p)), kept: false, L: l };
      };
      return { tag: tagHexV, original: ink(paper.original, false), sepia: ink(paper.sepia, false), dark: ink(paper.dark, true), washDark: `oklch(0.88 ${C.toFixed(3)} ${((h * 180) / Math.PI).toFixed(1)} / 0.26)`, ratioIcon: ratio(lum(lin), 0.2 ** 3) };
    });
    return out;
  })();
  if (is9a || is9b) {
    const st = document.createElement('style');
    st.textContent = ANN9.map(
      (c, i) => `[data-c="${i + 1}"]{--c:var(--tag-${i + 1});--ink:${c.original.hex};--wash-dark:${c.washDark}}
[data-page='sepia'] [data-c="${i + 1}"]{--ink:${c.sepia.hex}}
[data-page='dark'] [data-c="${i + 1}"]{--ink:${c.dark.hex}}
.frame-draw [data-c="${i + 1}"],.frame-thumb [data-c="${i + 1}"]{--ink:${c.dark.hex}}`,
    ).join('\n');
    document.head.appendChild(st);
  }

  // ── the tool group, the save chip and their menus (spec 5.1, 5.2, 5.3, 7.7) ───────────────────────────────────────────────
  const TOOLS9 = [
    ['highlight', 'highlighter', '하이라이트', 'H'],
    ['underline', 'underline', '밑줄', 'U'],
    ['note', 'sticky-note', '노트', 'N'],
    ['pen', 'pen-line', '펜', 'P'],
    ['eraser', 'eraser', '지우개', 'E'],
  ];
  const SAVE_AT = '오후 3:12';
  /** The save state chip (7.7): nothing until this tab has changed something; icon only when the bar is folded (5.3); the failed one is a button. */
  function saveChip9a(t, { id = 'save-chip', tag = true } = {}) {
    const state = t.chip;
    if (!state || state === 'none') return '';
    const cls = { saving: 'is-saving', saved: 'is-saved', failed: 'is-failed' }[state];
    const iconOnly = t.compact || t.chipIcon;
    const inner = {
      saving: `<span class="spinner" aria-hidden="true"></span>${iconOnly ? '' : '저장하는&nbsp;중'}`,
      saved: `${icon('check')}${iconOnly ? '' : '저장됨'}`,
      failed: `${icon('circle-alert')}${iconOnly ? '' : '저장하지&nbsp;못함'}`,
    }[state];
    const label = { saving: '필기를 저장하는 중입니다', saved: `필기를 모두 저장했습니다 · ${SAVE_AT}`, failed: '필기를 저장하지 못했습니다 — 누르면 다시 시도할 수 있습니다' }[state];
    return `<span class="save-chip ${cls} ${iconOnly ? 'is-icon' : ''} ${t.chipOpen ? 'is-open' : ''}" id="${id}" role="${state === 'failed' ? 'button' : 'status'}" aria-label="${label}" ${state === 'failed' ? 'aria-haspopup="dialog"' : ''} ${tag ? ms('M9a', '저장 상태 칩(저장하는 중 · 저장됨 · 저장하지 못함 — 이 탭에서 필기를 처음 바꾼 뒤에만, 좁으면 아이콘만)') : ''}>${inner}</span>`;
  }
  function annotTools9a(t) {
    const dis = t.opening ? 'is-disabled' : '';
    const cur = TOOLS9.find((x) => x[0] === t.tool);
    const chip = saveChip9a(t);
    if (t.compact) {
      // 5.3 step 1: "필기 ▾" — the icon of the tool in use, the word, the caret; pressed tools are named by the icon alone.
      return `<span class="icon-btn with-caret fold-btn ${t.foldOpen ? 'is-pressed' : ''} ${dis}" id="fold-btn" role="button" aria-haspopup="menu" aria-label="필기" ${cur ? `data-tool="${t.tool}"` : ''} title="필기 — 하이라이트 H · 밑줄 U · 노트 N · 펜 P · 지우개 E" ${ms('M9a', '필기 ▾ 단추(좁은 리더에서 도구 묶음이 접힌 모양 — 지금 도구의 아이콘 + ▾, 44px, "필기"는 이름과 툴팁)')}>${icon(cur ? cur[1] : 'highlighter')}${icon('chevron-down', 'xs')}</span>${chip}`;
    }
    const btn = ([id, ic, name, key]) =>
      `<span class="icon-btn ${t.hover === id ? 'is-hover' : ''} ${t.focus === id ? 'is-focus' : ''}" id="tool-${id}" role="button" aria-pressed="${t.tool === id}" aria-label="${name}" title="${name} ${key}${t.tool === id ? ' — 다시 누르면 선택 도구로' : ''}">${icon(ic)}</span>`;
    const color = `<span class="icon-btn with-caret ${t.colorOpen ? 'is-pressed' : ''} ${t.focus === 'color' ? 'is-focus' : ''}" id="annot-color-btn" role="button" aria-haspopup="menu" aria-label="필기 색" title="필기 색 · ${COLOR_NAMES9[(t.color ?? 1) - 1]}"><span class="color-dot" style="background:var(--tag-${t.color ?? 1})"></span>${icon('chevron-down', 'xs')}</span>`;
    return `<div class="group tool-group ${dis}" role="toolbar" aria-label="필기 도구" ${ms('M9a', '필기 도구 묶음(도구 다섯 — 눌림은 aria-pressed · 필기 색 ▾)')}>${TOOLS9.map(btn).join('')}${color}</div>${chip}`;
  }
  /** Tooltips of the tools: the name and the key; a pressed tool adds the way back (17절). */
  const toolTip9a = (id, { pressed = false, why = '', place = '' } = {}) => {
    const [, , name, key] = TOOLS9.find((x) => x[0] === id);
    if (why) return `<span class="tooltip" data-anchor="tool-${id}" ${place ? `data-place="${place}"` : ''} role="tooltip">${name}<span class="sc">${key}</span><span class="why">${B(why)}</span></span>`;
    return `<span class="tooltip" data-anchor="tool-${id}" ${place ? `data-place="${place}"` : ''} role="tooltip">${name}<span class="sc">${key}</span>${pressed ? '<span class="why">— 다시 누르면 선택 도구로</span>' : ''}</span>`;
  };
  const colorRow9 = (n, cur) => mi(`<span class="mi-dot"><i class="color-dot" style="background:var(--tag-${n})"></i>${COLOR_NAMES9[n - 1]}</span>`, { check: n === cur });
  /** 필기 색 ▾ (5.2, 232 wide): the eight colours with their names, then the three sizes with a preview line of 1 · 2 · 4 px. */
  const colorMenu9a = (cur = 1, size = 2, { anchor = 'annot-color-btn' } = {}) => `<div class="menu" data-anchor="${anchor}" style="width:232px" role="menu" aria-label="필기 색" ${ms('M9a', '필기 색 ▾ 메뉴(웹 팝업 — 여덟 색 · 굵기 셋, 지금 값 ✓)')}>
      <div class="mhead">필기&nbsp;색</div>
      ${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => colorRow9(n, cur)).join('')}
      <div class="msep"></div>
      <div class="mhead">굵기</div>
      ${[['가늘게', 1], ['보통', 2], ['굵게', 4]].map(([l, px], i) => mi(`<span class="mi-dot"><i class="color-dot" style="visibility:hidden"></i>${l}</span>`, { check: i + 1 === size, shortcut: `<i class="size-line" style="height:${px}px"></i>` })).join('')}
    </div>`;
  /** "필기 ▾" opened (5.3): the five tools with their keys, 선택, then 필기 색 ▸ and 굵기 ▸. */
  const foldMenu9a = (tool = 'select', { subColor = false } = {}) => `<div class="menu" data-anchor="fold-btn" style="width:232px" role="menu" aria-label="필기" ${ms('M9a', '필기 ▾ 메뉴(웹 팝업 — 하이라이트 H · 밑줄 U · 노트 N · 펜 P · 지우개 E · 선택 esc ✓ · 필기 색 ▸ · 굵기 ▸)')}>
      ${TOOLS9.map(([id, , name, key]) => mi(name, { shortcut: key, check: tool === id })).join('')}
      ${mi('선택', { shortcut: 'esc', check: tool === 'select' })}
      <div class="msep"></div>
      ${mi('필기&nbsp;색', { sub: true, id: 'fold-color-row', active: subColor })}${mi('굵기', { sub: true })}
    </div>${
      subColor
        ? `<div class="menu" data-sub-of="fold-color-row" style="width:176px" role="menu" aria-label="필기 색" ${ms('M9a', '필기 색 ▸ 하위 메뉴(여덟 색)')}>${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => colorRow9(n, 1)).join('')}</div>`
        : ''
    }`;
  /** The failure's panel under the chip (7.7): a pop-over of 320 with the cause, how many are kept, and the two buttons. */
  const savePop9a = (n = 3, cause = 'DISK_FULL') => {
    const why = { DISK_FULL: '디스크 공간이 부족합니다. 공간을 확보한 뒤 다시 시도하세요.', READ_ONLY: '라이브러리 폴더에 쓸 수 없습니다. 폴더 권한을 확인한 뒤 다시 시도하세요.', SAVE_FAILED: '잠시 뒤 다시 시도하세요.' }[cause];
    return `<div class="save-pop" data-anchor="save-chip" role="dialog" aria-label="필기를 저장하지 못했습니다" ${ms('M9a', '저장 실패 판(원인 한 줄 · 남아 있는 필기 수 · 임시 내보내기… · 다시 시도) — 팝오버, 포커스 이동')}>
      <h3>필기를 저장하지 못했습니다</h3>
      <p>${B(why)}</p>
      <p>${B(`저장하지 못한 필기 ${n}개는 이 창을 닫기 전까지 남아 있습니다.`)}</p>
      <div class="sp-row"><span class="btn small">임시&nbsp;내보내기…</span><span class="btn small primary" title="↩">다시 시도</span></div>
    </div>`;
  };

  // ── the window (the reader at the scene's width, spec 5.3 and design-spec 2.5) ───────────────────────────────────────────
  /** The sidebar of the PDF reader with its four segments (spec 8.1: [썸네일 | 목차 | 필기 | 세션]); `body` is the list under it. */
  const sidebar9a = (nav, body, { mode = 'normal' } = {}) => {
    const seg = (id, label) => `<span class="seg ${nav === id ? 'is-on' : ''}" role="tab" ${id === 'notes' ? 'title="필기 보기 ⌥⌘4"' : ''}>${label}</span>`;
    return `<div class="reader-nav-head"><div class="segmented fill ${mode === 'opening' ? 'is-disabled' : ''}" role="tablist" aria-label="썸네일·목차·필기·세션" ${ms('M9a', '썸네일·목차·필기·세션 전환(필기 보기 ⌥⌘4 — 세그먼트 넷)')}>${seg('thumbs', '썸네일')}${seg('outline', '목차')}${seg('notes', '필기')}${seg('sessions', '세션')}</div></div>${body}`;
  };
  const READER9 = 440;
  const zoomLabelOf = (z) => `${Math.round(z * 100)}%`;
  /** R-D9: step 1 is decided at run time from the full group's min-content with the chip's slot (100) always counted, so the first annotation never folds the group under the pointer (+8 to unfold: hysteresis). */
  const fullCache9 = {};
  function fullMin9(zoomLabel, pageTotal) {
    const k = `${zoomLabel}|${pageTotal}`;
    if (fullCache9[k]) return fullCache9[k];
    const host = document.createElement('div');
    host.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden';
    host.innerHTML = pdfToolbar({ find: false, zoom: zoomLabel, tools: 'm9a', pageTotal, t9: { tool: 'select', chip: 'failed' }, trailing: '<span class="toolbar-sep"></span><span class="icon-btn"></span>' });
    document.body.appendChild(host);
    const bar = host.querySelector('.reader-toolbar');
    bar.style.width = 'max-content';
    bar.style.flex = 'none';
    for (const sp of bar.querySelectorAll('.spacer')) sp.style.flex = '0 0 0px';
    const w = Math.ceil(bar.getBoundingClientRect().width);
    host.remove();
    return (fullCache9[k] = w);
  }
  const TUTOR9 = () => {
    stickyText = QM;
    document.documentElement.dataset.msg = 'bubble';
    return panel({ head: { newDisabled: true }, body: emptyT1(), comp: composerT1({ multi: false }) });
  };
  /**
   * `o`: w (window width), tutor (the right slot is open), nav, navBody, stage(zoom) → html, overlays, t9 (tool state), page.
   * The tutor takes 380 and shrinks to 320 first; the reader holds 440 (design-spec 2.5). At 960 the open tutor takes the folded sidebar's room.
   */
  function win9a(o) {
    const w = o.w ?? 1440;
    const desktop = w < 1440;
    const open = !!o.tutor && (w >= 1000 || o.open);
    const noSidebar = (open && w < 1000) || o.noSidebar;
    // R-D9: the ladder has one step; the measured min-content of the bar after it is 473 (the app's zoom field + ▾, icon chip) — so the reader
    // holds 480 (READER_CONTENT_MIN, rounded up to 10) and the tutor takes what is left (spec 19: "1024 창의 튜터 폭이 줄어든다").
    const slotW = open ? Math.max(320, Math.min(380, w - (noSidebar ? 0 : 240) - READER9)) : 0;
    const mainW = w - (noSidebar ? 0 : 240) - slotW;
    const zoom = o.zoom ?? fitZoom(mainW);
    const t9 = { ...o.t9 };
    const chipShown = t9.chip && t9.chip !== 'none';
    // The bar folds by measure at run time (R-D9: step 1 only — 필기 ▾ and the icon-only chip; the page field's "/ N" goes under 480 by CSS).
    t9.compact = t9.compact ?? mainW < fullMin9(zoomLabelOf(zoom), mainW >= 480);
    const toggle = `<span class="toolbar-sep"></span><span class="icon-btn ${open ? 'is-on' : ''}" id="slot-toggle" title="${SLOT_TOGGLE(open)}" ${ms('T1a', '오른쪽 패널 보기·가리기')}>${icon('panel-right')}</span>`;
    const main = `${pdfToolbar({ find: !!o.find, page: o.page ?? '42', pages: '68', zoom: `${Math.round(zoom * 100)}%`, trailing: toggle, tools: 'm9a', t9, noSep: !!t9.compact, disabled: !!t9.opening, pageTotal: mainW >= 480, menu: o.menu ?? null })}<div class="reader-body">${o.stage(zoom, mainW)}</div>`;
    const sb = noSidebar ? '' : o.sidebar ?? sidebar9a(o.nav ?? 'thumbs', o.navBody ?? thumbs(o.current ?? 42).replaceAll('class="hl"', 'class=""'), { mode: t9.opening ? 'opening' : 'normal' });
    const win = M.windowShell({
      tabs: M.standardTabs('pdf'),
      sidebar: sb,
      main,
      inspector: open ? TUTOR9() : null,
      overlays: o.overlays ?? '',
      above: !desktop && o.note ? `<div class="sim-note">${B(o.note)}</div>` : '',
      cls: open ? 'has-tutor' : '',
      style: `${o.sbW ? `--sidebar-w:${o.sbW}px;` : ''}--tutor-w:${slotW || 380}px;${desktop ? `--win-w:${w}px;--win-h:${w <= 960 ? 640 : 768}px` : ''}`,
    });
    if (!desktop) return win;
    const note = !o.tutor
      ? `창 ${w} · 사이드바 240 + 리더 ${w - 240}`
      : !open
        ? `창 ${w} · 사이드바 240 + 리더 ${w - 240} — 240 + 320 + 리더 440 = 1000에 못 미쳐 튜터가 접혔습니다`
        : noSidebar
          ? `창 ${w} · 튜터를 펴면 사이드바가 접힙니다(자동, 저장하지 않음) — 리더 ${mainW} + 튜터 ${slotW}`
          : `창 ${w} · 사이드바 240 + 리더 ${mainW} + 튜터 ${slotW}`;
    const ladder = t9.compact ? ' — 사다리 1단계(실행 중에 잰다 · 5.3): 필기 묶음 → 아이콘만의 ▾ 단추(44), 저장 칩 → 아이콘만, 찾기 앞의 구분선 없음' : '';
    return `<div class="desktop">${win}<div class="sim-note">${B(note + ladder + (o.note ? ` · ${o.note}` : ''))}</div></div>`;
  }
  const pageEl9 = (n, body, { cls = '', attrs = '' } = {}) => `<div class="pdf-page ${cls}" aria-label="${n}쪽" ${attrs}>${body}</div>`;
  /** A stage of the reader: `pages` are the page elements; `top` the scroll. */
  const stage9a = (pages, { zoom = 1, top = 16, extra = '', label = '쪽 위 필기(필기 면 · 선 · 표지 — 쪽 글 위에 그림)', tag = 'M9a' } = {}) =>
    `<div class="pdf-stage tu-stage" style="--pg-zoom:${zoom}" ${ms(tag, label)}><div class="pdf-scroll" style="top:${top}px">${pages}</div>${extra}</div>`;
  const pageTheme9 = () => {
    const v = q9('page');
    document.documentElement.dataset.page = ['original', 'sepia', 'dark'].includes(v) ? v : M.isDark() ? 'dark' : 'original';
  };

  // ── ① the tools ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  function tools9a() {
    const spec = q9('tools');
    const w = Number(q9('w')) || 1440;
    const open = q9('open') === 'tutor';
    const pressed = spec.startsWith('pressed-') ? spec.slice(8) : null;
    const chip = spec.startsWith('chip-') ? spec.slice(5) : spec === 'failed-pop' ? 'failed' : 'none';
    const t9 = {
      tool: pressed ?? 'select',
      chip,
      opening: spec === 'opening',
      colorOpen: spec === 'color',
      foldOpen: spec === 'folded-open' || spec === 'folded-color',
      compact: ['folded', 'folded-open', 'folded-color'].includes(spec) ? true : undefined,
      chipOpen: spec === 'failed-pop',
      hover: spec === 'normal' ? 'highlight' : null,
      color: 1,
    };
    let overlays = '';
    if (spec === 'normal' || spec === 'tip-hover') overlays = toolTip9a('highlight');
    else if (spec === 'tip-color') overlays = `<span class="tooltip" data-anchor="annot-color-btn" role="tooltip">필기&nbsp;색 · 노랑</span>`;
    else if (pressed) overlays = toolTip9a(pressed, { pressed: true });
    else if (spec === 'opening') overlays = toolTip9a('highlight', { why: 'PDF를 여는 중입니다' });
    else if (spec === 'color') overlays = colorMenu9a(1, 2);
    else if (spec === 'folded-open') overlays = foldMenu9a('select');
    else if (spec === 'folded-color') overlays = foldMenu9a('select', { subColor: true });
    else if (spec === 'chip-saved') overlays = `<span class="tooltip" data-anchor="save-chip" role="tooltip">${B(`필기를 모두 저장했습니다 · ${SAVE_AT}`)}</span>`;
    else if (spec === 'chip-saving') overlays = `<span class="tooltip" data-anchor="save-chip" role="tooltip">필기를 저장하는 중입니다</span>`;
    else if (spec === 'chip-failed') overlays = `<span class="tooltip" data-anchor="save-chip" role="tooltip">필기를 저장하지 못했습니다 — 누르면 다시 시도할 수 있습니다</span>`;
    else if (spec === 'failed-pop') overlays = savePop9a(3);
    const opening = spec === 'opening';
    return win9a({
      w,
      tutor: true,
      open,
      t9,
      overlays,
      stage: (zoom) => (opening ? `<div class="pdf-stage tu-stage" style="--pg-zoom:${zoom}"><div class="pdf-scroll" style="top:16px"><div class="pdf-page placeholder" ${ms('M7', 'PDF 여는 중')}><div class="stage-center"><div class="loading"><span class="spinner"></span>42쪽을 여는 중…</div></div></div></div></div>` : stage9a(pageEl9(42, cleanPage9(42)) + pageEl9(43, cleanPage9(43)), { zoom, label: '쪽(필기 도구 장면 — 필기 없음)' })),
    });
  }
  /** A page without the old M1 highlight (the M9 marks are the annotations now). */
  const cleanPage9 = (n, o = {}) => pageBody(n, { find: !!o.find }).replace(/<span class="hl"[^>]*>/, '<span>');


  function pdf9a() {
    pageTheme9();
    if (q9('nav') === 'notes') return notesWin9a();
    if (q9('marks')) return marks9a();
    if (q9('pop')) return pop9a();
    return tools9a();
  }


  // ── ② marks on the page (spec 4.2) ─────────────────────────────────────────────────────────────────────────────────────────
  const wrapIn9 = (html, text, open, close = '</span>') => {
    const i = html.indexOf(text);
    if (i < 0) throw new Error(`M9a: text not on the page: ${text.slice(0, 24)}`);
    return html.slice(0, i) + open + text + close + html.slice(i + text.length);
  };
  const aw = (n, extra = '') => `<span class="annot-wash ${extra}" data-c="${n}">`;
  const au = (n, extra = '') => `<span class="annot-under ${extra}" data-c="${n}">`;
  /** The tail of a highlight or an underline that carries a note (4.2): 12 × 12 at the top end corner of the last line. */
  const tail9 = (n, extra = '') => `<span class="annot-tail-at"><span class="annot-tail ${extra}" data-c="${n}" role="button" aria-label="노트가 달린 필기 — 판 열기" title="노트가 달린 필기 — 누르면 판이 열립니다">${icon('message-square')}</span></span>`;
  const note9 = (n, x, y, extra = '') => `<span class="annot-note ${extra}" data-c="${n}" role="button" aria-label="노트" title="노트" style="left:${x}px;top:${y}px">${icon('sticky-note')}</span>`;
  const S9 = {
    s0: '각 단계에서 활성화된 분자는 다음 단계의 분자를 여러 개 활성화하므로, 처음의 작은 신호는 단계를 거칠수록 커진다.',
    s1: '하나의 활성 수용체는 결합해 있는 동안 수백 개의 G 단백질을 활성화할 수 있고, 활성화된 아데닐산 고리화효소 하나는 1초에 수천 개의 cAMP를 만든다.',
    s2: '전체 증폭 배율은 각 단계 배율의 곱으로 근사할 수 있다.',
    s2f: '전체 <span class="find-hit ">증폭</span> 배율은 각 단계 배율의 곱으로 근사할 수 있다.',
    s3: '실제 세포에서는 신호를 끄는 반응이 동시에 일어나므로 배율은 이보다 작다.',
    s4f: '신호의 세기는 <span class="find-hit ">증폭</span>뿐 아니라 각 분자가 활성 상태로 머무는 시간에도 달려 있다.',
    s4: '신호의 세기는 증폭뿐 아니라 각 분자가 활성 상태로 머무는 시간에도 달려 있다.',
  };
  /** One pen stroke's path (page or figure px): a closed loop that overshoots, a wavy line, a curved arrow. */
  const loop9 = (cx, cy, rx, ry, seed = 0, n = 44) => {
    let d = '';
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * Math.PI * 2 * 1.07 - 0.9;
      const r = 1 + 0.045 * Math.sin(3 * t + seed) + 0.02 * i / n;
      d += `${i ? 'L' : 'M'}${(cx + rx * r * Math.cos(t)).toFixed(1)} ${(cy + ry * r * Math.sin(t)).toFixed(1)}`;
    }
    return d;
  };
  const wave9 = (x0, y0, len, amp = 2.4, period = 13, n = 60) => {
    let d = '';
    for (let i = 0; i <= n; i++) {
      const x = x0 + (len * i) / n;
      d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${(y0 + amp * Math.sin(((x - x0) / period) * Math.PI * 2) + 0.6 * Math.sin(i * 1.7)).toFixed(1)}`;
    }
    return d;
  };
  const arrow9 = (x0, y0, x1, y1, bend = 28) => {
    const mx = (x0 + x1) / 2 - bend;
    const my = (y0 + y1) / 2 - bend * 0.4;
    const a = Math.atan2(y1 - my, x1 - mx);
    const hx = (k) => `${(x1 - 11 * Math.cos(a + k)).toFixed(1)} ${(y1 - 11 * Math.sin(a + k)).toFixed(1)}`;
    return `M${x0} ${y0}Q${mx.toFixed(1)} ${my.toFixed(1)} ${x1} ${y1}M${hx(0.5)}L${x1} ${y1}L${hx(-0.5)}`;
  };
  const PX9 = [1, 2, 4].map((pt) => (pt * 96) / 72); // INK_SIZES.pdfPt in page px at 100 % (3.3)
  const stroke9 = (n, size, d, extra = '') => `<g data-c="${n}"><path class="stroke ${extra}" d="${d}" style="stroke-width:${PX9[size - 1].toFixed(2)}"/></g>`;
  /** The four strokes of the 42쪽 pen note (data row a5), in the figure's own coordinates. */
  const FIG9 = {
    loop: loop9(417, 78, 40, 44, 0.4),
    arrow: arrow9(548, -22, 484, 62, 26),
    under: wave9(268, 160, 80),
    ring: loop9(82, 78, 24, 26, 1.7),
  };
  const figInk9 = (o = {}) => {
    const items = [
      o.gone === 'loop' ? '' : stroke9(2, 2, FIG9.loop, o.going === 'loop' ? 'going' : ''),
      stroke9(2, 2, FIG9.arrow),
      stroke9(2, 2, FIG9.under),
      stroke9(2, 2, FIG9.ring),
    ];
    // The bounding box of the loop (+ half the stroke) is what a chosen pen note is ringed by, 2 px outside (4.2).
    const ring = o.ring ? `<rect class="ring ${o.flash ? 'is-flash' : ''}" x="${417 - 40 * 1.08 - 3.3}" y="${78 - 44 * 1.08 - 3.3}" width="${40 * 2.16 + 6.6}" height="${44 * 2.16 + 6.6}" rx="3"/>` : '';
    return `<svg class="annot-pen in-fig" viewBox="0 0 610 230" aria-hidden="true">${items.join('')}${o.extra ?? ''}${ring}</svg>`;
  };
  /** Page 42 with the scene's marks. */
  function page42m(o = {}) {
    let h = cleanPage9(42, { find: o.find });
    if (o.s0) h = wrapIn9(h, S9.s0, aw(o.s0[0], o.s0[1] ?? ''));
    if (o.s1) h = wrapIn9(h, S9.s1, `${o.s1[2] === 'ring' ? '<span class="annot-ring' + (o.s1[3] ? ' is-flash' : '') + '">' : ''}${aw(o.s1[0])}`, `</span>${o.s1[1] ? tail9(o.s1[0]) : ''}${o.s1[2] === 'ring' ? '</span>' : ''}`);
    const s2 = o.find ? S9.s2f : S9.s2;
    if (o.s2) h = wrapIn9(h, s2, `${o.s2[3] === 'ring' ? `<span class="annot-ring${o.s2[4] ? ' is-flash' : ''}">` : ''}${o.s2[2] === 'under' ? au(o.s2[0]) : aw(o.s2[0], o.attached ? '' : '')}${o.attached ? '<span class="attached">' : ''}`, `${o.attached ? '</span>' : ''}</span>${o.s2[1] ? tail9(o.s2[0]) : ''}${o.s2[3] === 'ring' ? '</span>' : ''}`);
    if (o.s3) h = wrapIn9(h, S9.s3, `${o.s3[3] === 'ring' ? `<span class="annot-ring${o.s3[4] ? ' is-flash' : ''}">` : ''}${o.s3[2] === 'wash' ? aw(o.s3[0]) : au(o.s3[0])}`, `</span>${o.s3[1] ? tail9(o.s3[0]) : ''}${o.s3[3] === 'ring' ? '</span>' : ''}`);
    if (o.s4) h = wrapIn9(h, o.find ? S9.s4f : S9.s4, `${o.s4[2] === 'wash' ? aw(o.s4[0]) : au(o.s4[0])}`, `</span>${o.s4[1] ? tail9(o.s4[0]) : ''}`);
    if (o.attached) h = h.replace(/<p>(<span class="annot-wash )/, '<p class="has-attach"><span class="attach-bar" title="질문에 붙은 구간"></span>$1');
    if (o.ink) h = h.replace('<figure class="fig">', `<figure class="fig has-ink">${figInk9(o.ink === true ? {} : o.ink)}`);
    if (o.pins) {
      // A note's cover is placed by its click point; the paragraph is the mockup's stand-in for the page's coordinates (right margin).
      h = h.replace('<p>세포 밖의 신호 분자', `<p class="has-pin">${o.pins.map(([n, x, y, ex]) => note9(n, x, y, ex ?? '')).join('')}세포 밖의 신호 분자`);
    }
    return h;
  }
  const SPEC_H = [
    '수용체는 신호 분자와 결합하면 구조가 바뀐다.',
    '활성화된 단백질은 다른 단백질을 차례로 켠다.',
    '각 단계는 신호를 곱으로 키우는 일을 맡는다.',
    'G 단백질은 GTP가 붙어 있는 동안 켜져 있다.',
    'cAMP는 세포질 안에서 빠르게 퍼져 나간다.',
    '칼슘 이온은 소포체에서 한꺼번에 방출된다.',
    '인산화효소는 표적 단백질에 인산기를 붙인다.',
    '신호를 끄는 반응이 실제 배율을 정한다.',
  ];
  const SPEC_U = [
    '신호의 세기는 분자가 켜져 있는 시간에도 달렸다.',
    '느린 가수분해는 한 번의 자극을 오래 지속시킨다.',
    '두 경로의 신호가 한 단백질에서 합쳐지기도 한다.',
    '아데닐산 고리화효소는 ATP로 cAMP를 만든다.',
    '수용체 하나가 수백 개의 G 단백질을 켤 수 있다.',
    '신호는 세포의 여러 부분으로 나뉘어 전해진다.',
    '평소 세포질의 칼슘 농도는 매우 낮게 유지된다.',
    '표적 단백질의 활성은 인산기로 켜고 끈다.',
  ];
  /** The colour specimen page: eight highlights and eight underlines, one colour each, with their names in the margin. */
  const specimenPage9 = () => {
    const lab = (i) => `<span class="spec-lab c-tertiary">${COLOR_NAMES9[i]}</span>`;
    return `<div class="running"><span>6장 신호 전달</span><span>분자생물학 3판</span></div>
      <h4>하이라이트 · 여덟 색</h4>
      <div class="spec">${SPEC_H.map((t, i) => `<p class="no-indent">${lab(i)}${aw(i + 1)}${t}</span></p>`).join('')}</div>
      <h4 style="margin-top:22px">밑줄 · 여덟 색</h4>
      <div class="spec">${SPEC_U.map((t, i) => `<p class="no-indent">${lab(i)}${au(i + 1)}${t}</span></p>`).join('')}</div>
      <div class="folio">42</div>`;
  };
  /** The pen specimen page: three sizes × four colours. */
  const inkPage9 = () => {
    const cols = [1, 2, 4, 7];
    let g = '';
    let lab = '';
    [1, 2, 3].forEach((size, r) => {
      cols.forEach((c, k) => {
        const x = 92 + k * 150;
        const y = 250 + r * 90;
        g += stroke9(c, size, wave9(x, y, 120, 5, 22));
        lab += `<span style="position:absolute;left:${x}px;top:${y + 20}px;font:var(--type-caption);color:var(--pg-muted)">${COLOR_NAMES9[c - 1]}</span>`;
      });
      lab += `<span style="position:absolute;left:92px;top:${250 + r * 90 - 40}px;font:var(--type-footnote);color:var(--pg-muted)">${['가늘게 · 1pt', '보통 · 2pt', '굵게 · 4pt'][r]}</span>`;
    });
    return `<div class="running"><span>6장 신호 전달</span><span>분자생물학 3판</span></div>
      <h4>펜 · 굵기 셋 × 색 넷</h4>
      <p class="no-indent">굵기는 쪽의 pt라서 확대하면 종이에 쓴 것처럼 함께 굵어집니다.</p>
      ${lab}<svg class="annot-pen" viewBox="0 0 794 1123" aria-hidden="true">${g}</svg>
      <div class="folio">42</div>`;
  };
  const marksStage9 = (pagesHtml, zoom, { extra = '', top = 16 } = {}) => stage9a(pagesHtml, { zoom, top, extra });
  function marks9a() {
    const spec = q9('marks');
    const rot = spec === 'rotated';
    let t9 = { tool: 'select', chip: 'saved' };
    let page = '';
    let extra = '';
    let note = '';
    let top = 16;
    const cur = (cls) => `<span class="annot-cursor ${cls}" style="left:var(--cx);top:var(--cy)"></span>`;
    if (spec.startsWith('colors-')) {
      t9 = { tool: 'highlight', chip: 'saved' };
      page = pageEl9(42, specimenPage9());
      note = `쪽 색 ${{ original: '원본', sepia: '세피아', dark: '어둡게' }[spec.slice(7)]} · 하이라이트는 태그 색 ${document.documentElement.dataset.page === 'dark' ? '그대로가 아니라 L 88 %, 불투명도 .26, 보통 혼합' : '그대로 × 0.40, 곱하기 혼합 — 글자는 검정을 지킵니다'} · 밑줄은 같은 hue에서 L만 조절해 쪽 색 대비 3:1 이상`;
    } else if (spec === 'ink') {
      t9 = { tool: 'pen', chip: 'saved' };
      page = pageEl9(42, inkPage9());
    } else if (spec === 'notes') {
      t9 = { tool: 'note', chip: 'saved' };
      const body = page42m({});
      const covers = [1, 2, 3, 4, 5, 6, 7, 8].map((n, i) => note9(n, 748, 150 + i * 56)).join('') + note9(2, 14, 520, '');
      page = pageEl9(42, body + covers);
      note = '노트 표지 20 × 20 · 여덟 색(아이콘 oklch(20% 0 0)) · 왼쪽 가장자리의 표지는 쪽 안 4px로 밀어 넣은 자리';
    } else if (spec === 'underline') {
      t9 = { tool: 'underline', chip: 'saved' };
      page = pageEl9(42, page42m({ s2: [2, false, 'under'], s3: [4, true, 'under'], s4: [5, false, 'under'] }));
    } else if (spec === 'tail') {
      t9 = { tool: 'select', chip: 'saved' };
      page = pageEl9(42, page42m({ s1: [1, true], s3: [4, true, 'under'], s4: [3, false, 'wash'] }));
      note = '노트가 달린 하이라이트(두 줄)와 밑줄의 꼬리표 12 × 12 — 마지막 줄 끝의 위쪽 모서리. 노트가 없는 하이라이트에는 꼬리표가 없습니다';
    } else if (spec === 'ring-highlight') {
      page = pageEl9(42, page42m({ s1: [1, true, 'ring'], s4: [3, false, 'wash'] }));
    } else if (spec === 'ring-pen') {
      t9 = { tool: 'select', chip: 'saved' };
      page = pageEl9(42, page42m({ s2: [1, false, 'wash'], ink: { ring: true } }));
    } else if (spec === 'ring-note') {
      page = pageEl9(42, page42m({ pins: [[3, 656, 12, 'is-ring'], [1, 656, 130]] }));
    } else if (spec === 'flash') {
      page = pageEl9(42, page42m({ s2: [1, false, 'wash', 'ring', true], s3: [4, true, 'under'] }));
      note = '깜박임 — 필기 칸에서 간 쪽 · 되돌리기 · 검색에서 열기: 같은 고리를 --accent-ring으로 1,500ms';
    } else if (spec === 'drawing') {
      t9 = { tool: 'pen', chip: 'saving' };
      const partial = loop9(417, 78, 40, 44, 0.4, 44).split('L').slice(0, 30).join('L');
      page = pageEl9(42, page42m({ s2: [1, false, 'wash'] }).replace('<figure class="fig">', `<figure class="fig has-ink"><svg class="annot-pen in-fig" viewBox="0 0 610 230" aria-hidden="true">${stroke9(2, 2, FIG9.arrow)}${stroke9(2, 2, partial)}</svg><span class="annot-cursor is-pen" style="left:${(() => { const p = partial.split('L').pop().replace('M', '').split(' '); return Number(p[0]) - 0; })()}px;top:${(() => { const p = partial.split('L').pop().replace('M', '').split(' '); return Number(p[1]) - 0; })()}px"></span>`));
      note = '그리는 중의 획 — 쪽 크기 캔버스에 이어 그리다가 펜을 떼면 SVG 획이 되고 저장합니다. 저장하는 동안 칩은 「저장하는 중」';
    } else if (spec === 'eraser') {
      t9 = { tool: 'eraser', chip: 'saved' };
      page = pageEl9(42, page42m({ s2: [1, false, 'wash'], ink: { going: 'loop' } }).replace('<figure class="fig has-ink">', `<figure class="fig has-ink"><span class="annot-cursor is-eraser" style="left:457px;top:78px"></span>`));
      note = '지우개 — 지름 12px 원(굵기와 상관없음). 지나간 획(흐리게 점선)은 바로 지워지고, 떼면 한 번에 저장합니다. 하이라이트 · 밑줄 · 노트는 지우지 않습니다';
    } else if (rot) {
      t9 = { tool: 'select', chip: 'saved' };
      const body = page42m({ s1: [1, true], s3: [4, true, 'under'], ink: true, pins: [[3, 656, 12]] });
      page = `<div class="pg-rot"><div class="pdf-page" aria-label="42쪽 · 시계 방향으로 90° 회전">${body}</div></div>`;
      note = '회전 90° — 표시도 쪽과 함께 돌고, 꼬리표와 표지의 아이콘은 똑바로 섭니다(꼬리표는 글의 진행 방향 끝)';
      top = 12;
    } else if (spec === 'find') {
      t9 = { tool: 'select', chip: 'saved' };
      page = pageEl9(42, page42m({ find: true, s2: [1, false, 'wash'], s4: [4, false, 'under'] }));
      extra = findBar();
    } else if (spec === 'attached') {
      page = pageEl9(42, page42m({ attached: true, s2: [1, false, 'wash'] }));
      note = '질문에 붙인 구간(Learn의 여백 막대와 옅은 바탕)이 하이라이트 위에 겹친 줄 — 순서: 캔버스 → 필기 면 → 붙인 표시 → 필기 선 → 글 층 → 표지';
    } else {
      // marks=page: the page as a reader sees it (a highlight with a note, an underline, a note cover, a pen note).
      t9 = { tool: 'select', chip: 'saved' };
      page = pageEl9(42, page42m({ s1: [1, true], s4: [4, false, 'under'], ink: true, pins: [[3, 656, 12]] }));
    }
    return win9a({ w: 1440, tutor: false, t9, note, stage: (zoom) => marksStage9(page + (spec === 'find' ? '' : ''), zoom, { extra, top }) });
  }


  // ── ③ the annotation pop-over and the two native menus (spec 5.5, 6.5) ────────────────────────────────────────────────────
  const cdots9 = (cur, { focus = 0, sm = false } = {}) =>
    `<div class="cdots" role="radiogroup" aria-label="필기 색">${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<span class="cdot ${sm ? 'sm' : ''} ${n === cur ? 'is-on' : ''} ${n === focus ? 'is-focus' : ''}" data-c="${n}" role="radio" aria-checked="${n === cur}" aria-label="${COLOR_NAMES9[n - 1]}" title="${COLOR_NAMES9[n - 1]}"></span>`).join('')}</div>`;
  /** The pop-over of a chosen annotation: eight colour dots, the note box (not for a pen note), the count past 3,800, 필기 삭제. */
  function annotPop9a({ color = 1, text = '', placeholder = '노트 추가', focus = false, count = null, noNote = false, tag = '필기 판' } = {}) {
    const field = noNote ? '' : `<div class="pop-note is-end ${focus ? 'is-focus' : ''}" role="textbox" aria-multiline="true" aria-label="노트">${text ? `<div>${esc(text)}${focus ? '<span class="caret"></span>' : ''}</div>` : `<span class="ph">${placeholder}</span>${focus ? '<span class="caret"></span>' : ''}`}</div>`;
    const cnt = count ? `<span class="pop-count ${count >= 3800 ? 'is-near' : ''}">${count.toLocaleString('en-US')}/4,000</span>` : '';
    return `<div class="annot-pop" id="annot-pop" data-anchor="annot-a" role="dialog" aria-label="필기" ${ms('M9a', `${tag}(색 점 여덟 · 노트 칸 1–8줄 · 3,800자부터 글자 수 · 필기 삭제 — 280, e2, 포커스를 가져가지 않음)`)}>
      ${cdots9(color)}${field}
      <div class="pop-foot">${cnt}<span class="spacer"></span><span class="btn small plain has-icon danger-text" title="필기 삭제 ⌫">${icon('trash-2', 'sm')}필기 삭제</span></div>
    </div>`;
  }
  const S5 = '신호를 끄는 반응의 속도가 실제 배율을 결정한다.';
  /** The native menus (spec 5.5): the pointer on the selection or on the annotation, the menu at its tip, and the note under it. */
  const nativeMenu9a = (kind, anchorId) => {
    const sub = kind === 'selection' ? `<div class="menu" data-sub-of="nm-hl" style="width:176px" role="menu" aria-label="하이라이트" ${ms('M9a', '하이라이트 ▸ 하위 메뉴(네이티브 — 여덟 색)')}>${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => colorRow9(n, 0)).join('')}</div>` : '';
    const items =
      kind === 'selection'
        ? `${mi('하이라이트', { sub: true, id: 'nm-hl', active: true })}${mi('밑줄')}${mi('노트 추가')}<div class="msep"></div>${mi('복사', { shortcut: '⌘C' })}`
        : `${mi('색', { sub: true })}${mi('노트 편집')}<div class="msep"></div>${mi('필기 삭제', { shortcut: '⌫' })}`;
    return `<span class="pointer" aria-hidden="true">${icon('mouse-pointer-2', 'sm')}</span>
      <div class="menu" data-pointer-in="${anchorId}" style="width:232px" role="menu" ${ms('M9a', kind === 'selection' ? '본문 선택 메뉴(네이티브 — 하이라이트 ▸ · 밑줄 · 노트 추가 · 복사)' : '필기 메뉴(네이티브 — 색 ▸ · 노트 편집 · 필기 삭제)')}>${items}</div>${sub}
      <div class="native-note">네이티브${NBSP1}메뉴입니다. 모양은 시스템이 그립니다.</div>`;
  };
  function pop9a() {
    const spec = q9('pop');
    let page;
    let extra = '';
    let overlays = '';
    const stageNote = '';
    const withId = (html) => html.replace('<span class="annot-ring', '<span id="annot-a" class="annot-ring');
    if (spec === 'highlight' || spec === 'highlight-note') {
      page = pageEl9(42, withId(page42m({ s1: [1, spec === 'highlight-note', 'ring'], s4: [4, false, 'under'] })));
      extra = annotPop9a({ color: 1, text: spec === 'highlight-note' ? '증폭 배율 = 단계 배율의 곱' : '' });
    } else if (spec === 'underline') {
      page = pageEl9(42, withId(page42m({ s3: [4, false, 'under', 'ring'], s1: [1, true] })));
      extra = annotPop9a({ color: 4, tag: '필기 판 · 밑줄' });
    } else if (spec.startsWith('note-')) {
      const draft = `<span id="annot-a" class="annot-note is-ring" data-c="3" style="left:656px;top:14px" role="button" aria-label="노트">${icon('sticky-note')}</span>`;
      page = pageEl9(42, page42m({ s1: [1, true] }).replace('<p>세포 밖의 신호 분자', `<p class="has-pin">${draft}세포 밖의 신호 분자`));
      const long = '증폭 배율이 단계 배율의 곱이라는 말이 처음에는 이해가 안 됐는데 100 × 100 = 10,000 계산을 해 보니 와닿았다. 실제 세포에서는 신호를 끄는 반응이 동시에 일어나 배율이 더 작다고 하셨다.'.concat(' ');
      const text = spec === 'note-draft' ? '' : spec === 'note-typing' ? '교재 그림 6-4와 강의 18:20의 화살표가 같은 이야기' : `${long.repeat(30).slice(0, 3800)}`;
      extra = annotPop9a({ color: 3, text, focus: true, count: spec === 'note-count' ? 3800 : null, placeholder: '노트', tag: '필기 판 · 노트' });
    } else if (spec === 'ink') {
      page = pageEl9(42, page42m({ ink: { ring: true } }).replace('<figure class="fig has-ink">', `<figure class="fig has-ink"><span id="annot-a" style="position:absolute;left:${417 - 43.2 - 3.3}px;top:${78 - 47.5 - 3.3}px;width:${86.4 + 6.6}px;height:${95 + 6.6}px"></span>`));
      extra = annotPop9a({ color: 2, noNote: true, tag: '필기 판 · 펜 필기(색과 삭제만)' });
    } else if (spec === 'flipped') {
      page = pageEl9(42, withId(page42m({ s1: [1, true] }).replace(S5, `<span class="annot-ring"><span class="annot-wash" data-c="3">${S5}</span></span>`)));
      extra = annotPop9a({ color: 3, text: '', tag: '필기 판 · 아래에 자리가 없어 위로 뒤집힘' });
    } else if (spec === 'menu-selection') {
      page = pageEl9(42, page42m({ s1: [1, true] }).replace(S9.s2, `<span class="sel" id="sel-0">${S9.s2}</span>`));
      overlays = nativeMenu9a('selection', 'sel-0');
    } else {
      page = pageEl9(42, withId(page42m({ s1: [1, true, 'ring'] })));
      overlays = nativeMenu9a('annotation', 'annot-a');
    }
    return win9a({ w: 1440, tutor: false, t9: { tool: 'select', chip: 'saved' }, overlays, note: stageNote, stage: (zoom) => stage9a(page, { zoom, top: 16, extra }) });
  }

  // ── ④ the 필기 칸 (spec 8) ───────────────────────────────────────────────────────────────────────────────────────────────
  const KIND9 = { highlight: ['highlighter', '하이라이트'], underline: ['underline', '밑줄'], note: ['sticky-note', '노트'], ink: ['pen-line', '펜'] };
  function notesRow9(r, o = {}) {
    const [ic] = KIND9[r.type];
    const body =
      r.type === 'ink'
        ? `<div class="nr-pen">${B(`펜 필기 ${r.strokes}획`)}</div>`
        : r.type === 'note'
          ? `<div class="nr-text">${esc(r.text)}</div>`
          : `<div class="nr-quote">${esc(r.quote)}</div>${r.note ? `<div class="nr-text">${esc(r.note)}</div>` : ''}`;
    const cls = [o.cursor === r.id ? 'is-cursor' : '', o.blur === r.id ? 'is-selected' : '', o.flash === r.id ? 'is-flash is-selected' : '', o.hover === r.id ? 'is-hover' : ''].join(' ');
    const fromTutor = r.origin === 'tutor' ? `title="${TUTOR_NOTE9}" aria-description="${TUTOR_NOTE9}"` : ''; // M9b (spec 13.7): a note saved from a tutor proposal
    return `<div class="notes-row ${cls}" id="nrow-${r.id}" data-c="${r.color}" role="option" aria-selected="false" ${o.flash === r.id ? 'aria-current="true"' : ''} ${fromTutor}>${icon(ic)}<div class="nr-body">${body}</div></div>`;
  }
  const TUTOR_NOTE9 = '튜터 제안에서 저장한 노트';
  /** The pane under the segment: head (kind ▾ · colour filter dots · count), rows by page; the empty states. */
  function notesPane9a(o = {}) {
    const all = o.rows ?? D.notes9a.rows;
    const colors = o.colors ?? [];
    // M9b (spec 13.8, plan P-12): check questions are rows of the pane but not 필기 — the count leaves them out, a colour filter hides
    // them (they have no colour), and the kind "확인 문제" shows them alone with its own count and the colour dots off.
    const cards = o.cards && !colors.length && (!o.types || o.kindCheck) ? o.cards : [];
    const rows = o.kindCheck ? [] : all.filter((r) => (!colors.length || colors.includes(r.color)) && (!o.types || o.types.includes(r.type)));
    const filtered = colors.length || o.types;
    const kindOpen = o.kindOpen;
    const cntTxt = o.kindCheck ? `확인&nbsp;문제&nbsp;${cards.length}개` : filtered ? `${rows.length}개&nbsp;/&nbsp;${all.length}개` : `필기&nbsp;${all.length}개`;
    const head = o.empty
      ? ''
      : `<div class="notes-head" ${ms('M9a', '필기 칸 머리 첫 줄(높이 32 — 종류 ▾ 왼쪽 · 개수 오른쪽)')}>
        <span class="btn small plain has-menu ${kindOpen ? 'is-pressed' : ''}" id="kind-btn" aria-haspopup="menu" title="종류로 거르기">${o.kind ?? '모든&nbsp;종류'}${icon('chevron-down', 'xs')}</span>
        <span class="notes-count">${cntTxt}</span>
      </div>
      <div class="notes-colors ${filtered && colors.length ? 'has-filter' : ''} ${o.kindCheck ? 'is-disabled' : ''}" id="notes-colors" role="group" aria-label="색으로 거르기" ${o.kindCheck ? `aria-disabled="true" ${ms('M9b', '색 거름 점 꺼짐(종류가 확인 문제 — 카드에는 색이 없다)')}` : ms('M9a', '필기 칸 머리 둘째 줄(높이 28 — 색 거름 점 여덟, 18px 단추)')}>${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<span class="cdot ${colors.includes(n) ? 'is-on' : ''} ${o.kindCheck ? 'is-disabled' : ''}" data-c="${n}" role="button" aria-pressed="${colors.includes(n)}" aria-label="${COLOR_NAMES9[n - 1]}" title="${COLOR_NAMES9[n - 1]}"></span>`).join('')}</div>`;
    let body;
    if (o.empty === 'none') {
      body = `<div class="pane-empty top" ${ms('M9a', '필기 칸 빈 상태(필기 없음)')}>${icon('highlighter')}<div class="pe-title">필기가 없습니다</div><div class="pe-text">본문을 골라 하이라이트하거나 도구 막대의 노트와 펜으로 필기하세요.</div></div>`;
    } else if (!rows.length && !cards.length) {
      body = `<div class="pane-empty top" ${ms('M9a', '필기 칸 빈 상태(거른 결과 없음)')}>${icon('search-x')}<div class="pe-title">맞는 필기가 없습니다</div><div class="btn small">거름 지우기</div></div>`;
    } else {
      const from = o.from ?? 0;
      const groups = [];
      // A check question's anchor is its page's: it stands at the top of that page's group (spec 13.8).
      const pages = [...new Set([...cards, ...rows].map((r) => r.page))].sort((a, b) => a - b);
      const items = pages.flatMap((pg) => [...cards.filter((c) => c.page === pg).map((c) => ({ ...c, type: 'card' })), ...rows.filter((r) => r.page === pg)]);
      for (const r of items.slice(from)) {
        const g = groups.find((x) => x.page === r.page);
        if (g) g.rows.push(r);
        else groups.push({ page: r.page, rows: [r] });
      }
      body = `<div class="notes-list" role="listbox" aria-label="필기" ${ms('M9a', '필기 목록(쪽 묶음 · 읽는 순서 · 행 = 색 막대 + 종류 아이콘 + 글, 펜은 쪽마다 한 행)')}>${groups
        .map((g) => `<div class="notes-page">${g.page}쪽</div>${g.rows.map((r) => (r.type === 'card' ? cardRow9b(r, o) : notesRow9(r, o))).join('')}`)
        .join('')}</div>`;
    }
    return `<div class="notes-pane">${head}${body}</div>`;
  }
  /** `check` (M9b): the kind "확인 문제" after 펜, past a separator — it is not 필기 and "필기 N개" does not count it (plan P-12). */
  const kindMenu9a = ({ check = false } = {}) => `<div class="menu" data-anchor="kind-btn" style="width:176px" role="menu" aria-label="종류" ${check ? ms('M9b', '종류 ▾ 메뉴(웹 팝업 — 모든 종류 ✓ · 하이라이트 · 밑줄 · 노트 · 펜 · — · 확인 문제)') : ms('M9a', '종류 ▾ 메뉴(웹 팝업 — 모든 종류 ✓ · 하이라이트 · 밑줄 · 노트 · 펜)')}>
      ${mi('모든 종류', { check: true })}<div class="msep"></div>${mi('하이라이트')}${mi('밑줄')}${mi('노트')}${mi('펜')}${check ? `<div class="msep"></div>${mi('확인&nbsp;문제')}` : ''}</div>`;
  function notesWin9a() {
    const spec = q9('pane') ?? 'normal';
    const o = {};
    if (spec === 'kind-open') o.kindOpen = true;
    if (spec === 'filtered') o.colors = [1, 2];
    if (spec === 'filtered-empty') Object.assign(o, { colors: [4], types: ['ink'], kind: '펜' });
    if (spec === 'ellipsis') o.from = 2;
    if (spec === 'cursor') Object.assign(o, { cursor: 'a4', from: 1 });
    if (spec === 'cursor-blur') Object.assign(o, { blur: 'a4', from: 1 });
    if (spec === 'empty') o.empty = 'none';
    if (spec === 'flash') Object.assign(o, { flash: 'a6', from: 4 });
    if (spec === 'narrow') Object.assign(o, { colors: [1, 2], kind: '하이라이트', types: ['highlight'] });
    const flash = spec === 'flash';
    const page = pageEl9(42, page42m({ s1: [1, true, flash ? 'ring' : undefined, flash], s3: [5, false, 'under'], ink: true, pins: [[3, 656, 12]] }));
    return win9a({ w: 1440, tutor: false, sbW: spec === 'narrow' ? 180 : 0, t9: { tool: 'select', chip: 'saved' }, nav: 'notes', navBody: notesPane9a(o), overlays: spec === 'kind-open' ? kindMenu9a() : '', stage: (zoom) => stage9a(page, { zoom }), note: flash ? '필기 칸에서 누른 행의 필기가 있는 쪽으로 가서 1,500ms 깜박입니다(행도 함께 — 고리는 --accent-ring)' : '' });
  }


  // ── ⑤ time memos · ⑥ still-frame cards (spec 9, 10) ─────────────────────────────────────────────────────────────────────
  const TOTAL9 = 3130; // 52:10
  const norm9 = (d) => d.replace(/(-?\d+\.?\d*) (-?\d+\.?\d*)/g, (m, x, y) => `${(x / 1600).toFixed(4)} ${(y / 900).toFixed(4)}`);
  /** The strokes of the cards, normalised 0–1 over the frame (10.3); each stroke has its own colour. */
  const FRAME9 = {
    c1: [
      { color: 2, size: 2, d: norm9(loop9(1118, 490, 128, 120, 0.4)) },
      { color: 2, size: 2, d: norm9(arrow9(780, 240, 905, 395, 40)) },
      { color: 4, size: 2, d: norm9(wave9(96, 158, 330, 5, 34)) },
    ],
    c2: [{ color: 3, size: 3, d: norm9(wave9(96, 492, 300, 6, 40)) }],
  };
  const INK_SHARE9 = [0.003, 0.006, 0.012]; // INK_SIZES.frameShare (3.3)
  const frameSvg9 = (list, { going = null, partial = null } = {}) =>
    `<svg class="frame-draw" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">${list
      .map((s, i) => `<g data-c="${s.color}"><path class="stroke ${going === i ? 'going' : ''}" d="${partial === i ? s.d.split('L').slice(0, 26).join('L') : s.d}" style="stroke:var(--ink);stroke-width:calc(${INK_SHARE9[s.size - 1]} * 100cqh)"/></g>`)
      .join('')}</svg>`;
  /** The 112 × 63 thumbnail of a card (10.5): the picture on --video-stage, the strokes in the same normalised coordinates. */
  const frameThumb9 = (m, { failed = false } = {}) => {
    if (failed) return `<div class="frame-thumb is-fail" role="img" aria-label="정지 화면 · ${m.at}">${icon('image-off')}</div>`;
    const strokes = (m.id === 'c1' ? FRAME9.c1 : FRAME9.c2)
      .map((s) => `<g data-c="${s.color}"><path class="stroke" d="${s.d}" style="stroke-width:${(INK_SHARE9[s.size - 1] * 63).toFixed(2)}px"/></g>`)
      .join('');
    return `<div class="frame-thumb" role="img" aria-label="정지 화면 · ${m.at}">${m.id === 'c1' ? lectureSlide() : titleSlide('강의 04')}<svg class="strokes" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">${strokes}</svg></div>`;
  };
  const memoRow9 = (m, o = {}) => {
    if (m.type === 'card') return memoCardRow9b(m, o);
    const sel = o.selected === m.id;
    const cls = ['memo-row', m.type === 'frame' ? 'frame-row' : '', sel ? 'is-selected' : '', o.hover === m.id ? 'is-hover' : '', o.cursor === m.id ? 'is-cursor' : ''].join(' ');
    const dot = `<span class="mr-dot" id="mdot-${m.id}" role="button" aria-label="메모 색" title="메모 색"></span>`;
    const edit = `<span class="icon-btn sm mr-edit" title="메모 편집" aria-label="메모 편집">${icon('pencil', 'sm')}</span>`;
    if (m.type === 'frame') {
      const text = m.text ? esc(m.text) : '<span class="ph">메모 쓰기</span>';
      return `<div class="${cls}" id="mrow-${m.id}" data-c="${m.color}" role="option" aria-selected="${sel}"><div class="fr-head"><span class="mr-time"><span>${m.at}</span>${dot}</span><span class="mr-tail">정지&nbsp;화면</span></div>${frameThumb9(m, { failed: o.thumbFailed === m.id })}<div class="fr-text">${edit}${text}</div></div>`;
    }
    if (o.editing === m.id) {
      return `<div class="${cls} is-draft" id="mrow-${m.id}" data-c="${m.color}" role="option"><span class="mr-time"><span>${m.at}</span>${dot}</span><div class="mr-edit-box" role="textbox" aria-multiline="true" aria-label="메모 편집">${esc(m.text)}<span class="caret"></span></div></div>`;
    }
    const fromTutor = m.origin === 'tutor' ? `title="${TUTOR_NOTE9}" aria-description="${TUTOR_NOTE9}"` : ''; // M9b: a memo saved from a tutor's note proposal
    return `<div class="${cls}" id="mrow-${m.id}" data-c="${m.color}" role="option" aria-selected="${sel}" ${fromTutor}><span class="mr-time"><span>${m.at}</span>${dot}</span><div class="mr-text">${edit}${esc(m.text)}</div></div>`;
  };
  const draftRow9 = () =>
    `<div class="memo-row is-draft" id="mrow-draft" data-c="1" role="option" style="display:flex;gap:8px;align-items:flex-start"><span class="mr-dot" id="mdot-draft" role="button" aria-label="메모 색" title="메모 색" style="margin-top:4px"></span><div class="mr-edit-box" style="flex:1" role="textbox" aria-multiline="true" aria-label="새 메모"><span class="ph">18:20 · 메모를 쓰세요</span><span class="caret"></span></div></div>`;
  /** The 시간 메모 칸 (9.4): the count line, rows by time (a card has its thumbnail), the draft in its place, the empty state. */
  function memosPane9a(o = {}) {
    const list = o.list ?? (o.audio ? D.memos9a.filter((m) => m.type === 'memo') : D.memos9a);
    if (o.empty) {
      return `<div class="pane-empty top" ${ms('M9a', '시간 메모 칸 빈 상태')}>${icon('message-square-plus')}<div class="pe-title">${B('시간 메모가 없습니다')}</div><div class="pe-text">재생하다가 ⇧⌘M을 누르면 그&nbsp;시간에 메모를 남길 수 있습니다.</div><div class="btn has-icon" title="현재 시간에 메모 ⇧⌘M">${icon('message-square-plus', 'sm')}현재&nbsp;시간에 메모</div></div>`;
    }
    const rows = [];
    for (const m of list) {
      rows.push(memoRow9(m, o));
      if (o.draft && m.id === 'c1') rows.push(draftRow9());
    }
    if (o.draft && o.audio) rows.splice(2, 0, draftRow9());
    const n = list.filter((m) => m.type !== 'card').length; // M9b: check questions are not memos (plan P-12)
    return `<div class="memos-count" ${ms('M9a', '시간 메모 개수 줄(높이 28 — 대본 칸의 검색 칸 자리)')}>${B(`메모 ${n}개`)}</div><div class="memo-list" role="listbox" aria-label="시간 메모" ${ms('M9a', '시간 메모 목록(시간 순 — 시간 · 색 점 · 글, 카드는 썸네일 112×63 · 정지 화면 꼬리)')}>${rows.join('')}</div>`;
  }
  const memoColorMenu9a = (cur = 4) => `<div class="menu" data-anchor="mdot-m2" style="width:176px" role="menu" aria-label="메모 색" ${ms('M9a', '메모 색 팝업(웹 팝업 — 여덟 색, 지금 값 ✓)')}><div class="mhead">메모&nbsp;색</div>${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => colorRow9(n, cur)).join('')}</div>`;
  /** The scrubber's memo dots (9.5): 8 px on the track, the later one on top; the knob stays above them. */
  const memoDots9 = (list, { hover = null, chosen = null } = {}) =>
    `<span class="memo-marks" ${ms('M9a', '스크러버의 메모 점(메모 · 카드마다 8px, 필기 색 — 겹치면 나중 것이 위, 손잡이가 점 위)')}>${list
      .map((m) => `<span class="memo-mark ${hover === m.id ? 'is-hover' : ''} ${chosen === m.id ? 'is-chosen' : ''}" data-c="${m.color}" style="left:${((m.sec / TOTAL9) * 100).toFixed(2)}%;background:var(--tag-${m.color})" title="${m.at}"></span>`)
      .join('')}</span>`;
  const memoTip9 = (m) => `<span class="memo-tip" style="left:${((m.sec / TOTAL9) * 100).toFixed(2)}%" role="tooltip">${m.at}${m.type === 'frame' ? ' · 정지&nbsp;화면' : ''}${m.text ? ` · ${esc(m.text.slice(0, 40).trimEnd())}${m.text.length > 40 ? '…' : ''}` : ''}</span>`;
  const frameBar9 = (tool = 'pen', { hover = null } = {}) => `<div class="frame-bar" role="toolbar" aria-label="정지 화면 그리기" ${ms('M9a', '정지 화면 그리기 막대(높이 40, 어두운 막대 — 펜 P · 지우개 E · 필기 색 · 메모 쓰기 · 완료)')}>
      <div class="fb-left"><span class="fb-title">정지&nbsp;화면 · <span class="num">18:20</span> · 그리는 중</span></div>
      <div class="fb-mid"><span class="icon-btn ${hover === 'pen' ? 'is-hover' : ''}" role="button" aria-pressed="${tool === 'pen'}" title="펜 P">${icon('pen-line')}</span><span class="icon-btn" role="button" aria-pressed="${tool === 'eraser'}" title="지우개 E">${icon('eraser')}</span><span class="fb-sep"></span><span class="icon-btn with-caret" role="button" id="frame-color-btn" aria-haspopup="menu" title="필기 색 · 빨강"><span class="color-dot" style="background:var(--tag-2)"></span>${icon('chevron-down', 'xs')}</span></div>
      <div class="fb-right"><span class="btn small" title="카드의 글로 포커스">메모&nbsp;쓰기</span><span class="btn small primary" title="완료 esc">완료</span></div>
    </div>`;
  /** `x` (M9b): `tutor` — the open tutor panel's html (the slot opens at 1440 too), `list` — the memo pane's rows, `memos` — more pane options, `overlays`, `note`. */
  function time9a(x = {}) {
    document.documentElement.dataset.msg = 'bubble';
    const o = { ...video8aOpts(), b: true };
    const memosQ = q9('memos');
    const frameQ = q9('frame');
    const audio = o.audio;
    const W = o.w;
    const list = x.list ?? (audio ? D.memos9a.filter((m) => m.type === 'memo') : D.memos9a);
    const drawing = ['bar', 'pen', 'eraser', 'drawing', 'letterbox', 'pillarbox'].includes(frameQ);
    const overlayMode = frameQ === 'overlay';
    if (frameQ || memosQ === 'overlap') o.paused = true;
    if (memosQ === 'overlap' || memosQ === 'hover-card') o.at = '24:00';
    if (frameQ === 'letterbox' || frameQ === 'pillarbox' || frameQ === 'overlay' || memosQ === 'hover') o.at = '18:20';
    const nav = q9('nav') ?? 'memos';
    const tutorOn = W < 1440 && !!memosQ;
    const slotOpen = !!x.tutor || (tutorOn && (W >= 1000 || q9('open') === 'tutor'));
    const noSidebar = slotOpen && W < 1000;
    const slotW = slotOpen ? Math.max(320, Math.min(380, W - (noSidebar ? 0 : 240) - 440)) : 0;
    const readerW = W - (noSidebar ? 0 : 240) - slotW;
    const chip = tutorOn ? 'failed' : frameQ ? (drawing ? 'saving' : 'saved') : memosQ && memosQ !== 'empty' ? 'saved' : 'none';
    const t9 = { chip, compact: false };
    const subBtn = o.captionsOff ? { ic: 'captions-off', label: '자막 끔' } : { ic: 'captions', label: '한국어' };
    const toolbar = `<div class="reader-toolbar" role="toolbar" aria-label="${audio ? '오디오' : '동영상'} 도구">
        <span class="spacer"></span>
        <span class="btn small plain has-icon has-menu" id="sub-btn" title="자막" aria-haspopup="menu" ${ms('M8b', '자막 ▾ 단추')}>${icon(subBtn.ic, 'sm')}${subBtn.label}${icon('chevron-down', 'xs')}</span>
        <span class="btn small plain has-icon ${drawing ? 'is-disabled' : ''}" id="memo-btn" title="현재 시간에 메모 ⇧⌘M" ${ms('M9a', '시간 메모 단추(자막 ▾ 다음 — 동영상과 오디오 모두, ⇧⌘M)')}>${icon('message-square-plus', 'sm')}시간&nbsp;메모</span>
        ${audio ? '' : `<span class="icon-btn ${drawing ? 'is-disabled' : ''}" id="frame-btn" title="정지 화면으로 메모" aria-label="정지 화면으로 메모" ${ms('M9a', '정지 화면 단추(동영상만 — 카메라 28, 그리는 중에는 비활성)')}>${icon('camera')}</span>`}
        ${saveChip9a({ ...t9, chip, chipIcon: readerW < 480 }, { tag: true })}
        <span class="toolbar-sep"></span>
        <span class="icon-btn inspector-toggle ${slotOpen ? 'is-on' : ''}" id="slot-toggle" title="${SLOT_TOGGLE(slotOpen)}" ${ms('M8b', '오른쪽 패널 보기·가리기(자막 ▾ 다음)')}>${icon('panel-right')}</span>
      </div>`;
    // The sidebar: [대본 | 시간 메모 | 세션] (9.2), the memo pane by default.
    const seg = (id, label, title = '') => `<span class="seg ${nav === id ? 'is-on' : ''}" role="tab" ${title ? `title="${title}"` : ''}>${label}</span>`;
    const head = `<div class="reader-nav-head"><div class="segmented fill" role="tablist" aria-label="대본·시간 메모·세션" ${ms('M9a', '대본·시간 메모·세션 전환(시간 메모 보기 ⌥⌘4 — 세그먼트 셋)')}>${seg('transcript', '대본', '대본 보기 ⌥⌘3')}${seg('memos', '시간&nbsp;메모', '시간 메모 보기 ⌥⌘4')}${seg('sessions', '세션', '세션 보기 ⌥⌘5')}</div></div>`;
    const selected = overlayMode || frameQ === 'drawing' || frameQ === 'bar' || frameQ === 'pen' || frameQ === 'eraser' || frameQ === 'letterbox' || frameQ === 'pillarbox' ? 'c1' : memosQ === 'list' || memosQ === 'hover' ? 'c1' : null;
    const mo = {
      audio,
      selected,
      draft: memosQ === 'draft',
      editing: memosQ === 'editing' ? 'm2' : null,
      empty: memosQ === 'empty',
      hover: memosQ === 'list' ? 'm3' : null,
      thumbFailed: frameQ === 'thumb-failed' ? 'c1' : null,
      list: x.list,
      ...x.memos,
    };
    const body = nav === 'memos' ? memosPane9a(mo) : `<div class="memos-count">메모&nbsp;${list.length}개</div>`;
    const sidebar = `${head}${body}`;
    // The stage: the video box with the card's strokes over it when drawing or paused on the card's time.
    let stage = audio ? audioStage8b(o) : videoStage8a(o);
    if (!audio && drawing) {
      const si = stage.indexOf('<div class="subtitle');
      if (si >= 0) stage = stage.slice(0, si) + stage.slice(stage.length - '</div></div>'.length);
    }
    if (!audio && (drawing || overlayMode)) {
      const strokes = frameSvg9(FRAME9.c1, { going: frameQ === 'eraser' ? 1 : null, partial: frameQ === 'pen' ? 0 : null });
      let cursorHtml = '';
      if (frameQ === 'pen') {
        const tip = FRAME9.c1[0].d.split('L').slice(0, 26)[25].split(' ').map(Number);
        cursorHtml = `<span class="annot-cursor is-pen" style="left:${(tip[0] * 100).toFixed(1)}%;top:${(tip[1] * 100).toFixed(1)}%"></span>`;
      }
      if (frameQ === 'eraser') cursorHtml = `<span class="annot-cursor is-eraser" style="left:53%;top:35.5%"></span>`;
      const edge = frameQ === 'bar' || frameQ === 'letterbox' || frameQ === 'pillarbox';
      const bar = drawing ? frameBar9(frameQ === 'eraser' ? 'eraser' : 'pen') : '';
      stage = stage.replace(/<\/div><\/div>$/, `<div class="frame-box ${edge ? 'is-edge' : ''}" ${ms('M9a', drawing ? '그리는 면(실제 프레임 상자 — 획은 0–1로 정규화, 굵기는 프레임 높이의 비율)' : '멈춘 시각의 겹침(프레임 상자 위, pointer-events: none)')}>${frameQ === 'bar' ? '' : strokes}${cursorHtml}</div></div>${bar}</div>`).replace('class="video-stage "', `class="video-stage ${drawing ? 'is-drawing' : ''}"`);
    }
    if (frameQ === 'failed') stage = stage.replace(/<\/div><\/div>$/, `</div><div class="frame-fail" role="status" ${ms('M9a', '화면을 남기지 못함 줄(무대 위 3초)')}>${icon('circle-alert', 'sm')}${B('이 화면을 메모로 남기지 못했습니다. 잠시 뒤 다시 누르세요.')}</div></div>`);
    let controls = videoControls8a(o, { folded: readerW < 560 });
    const hoverM = memosQ === 'hover' ? list.find((m) => m.id === 'm1') : memosQ === 'overlap' ? list.find((m) => m.id === 'm3') : memosQ === 'hover-card' ? list.find((m) => m.id === 'c1') : null;
    const dots = memosQ === 'empty' ? '' : memoDots9(list.filter((m) => m.type !== 'card'), { hover: hoverM?.id ?? null, chosen: overlayMode || frameQ === 'drawing' ? 'c1' : null }) + (hoverM ? memoTip9(hoverM) : '');
    controls = controls.replace('<span class="knob"', `${dots}<span class="knob"`);
    let overlays = '';
    if (memosQ === 'color') overlays = memoColorMenu9a(4);
    if (memosQ === 'tip-memo') overlays = tip('memo-btn', '현재 시간에 메모', '⇧⌘M');
    if (memosQ === 'tip-frame') overlays = tip('frame-btn', '정지 화면으로 메모', '');
    if (memosQ === 'tip-chip') overlays = '';
    if (x.overlays) overlays += x.overlays;
    const tabs = [
      { id: 'library', title: '라이브러리', icon: 'library-big', home: true },
      { id: 'v', title: itemTitle8b({ ...o, audio }), icon: MEDIA8B[audio ? 'audio' : 'video'].ic, active: true },
      { id: 'pdf', title: '분자생물학 6장 · 신호 전달', icon: 'file-text' },
    ];
    const main = `${toolbar}${stage}${controls}`;
    const H = Number(q9('h')) || (W <= 960 ? 640 : 768);
    const shell = (extra = {}) => M.windowShell({ tabs, tabsCls: 'm7b', sidebar: noSidebar ? '' : sidebar, main, overlays, inspector: slotOpen ? x.tutor ?? tutorPanel8b(o) : null, cls: slotOpen ? 'has-tutor' : '', ...extra, style: `${slotOpen ? `--tutor-w:${slotW}px;` : ''}${extra.style ?? ''}` });
    const noteParts = [];
    if (frameQ === 'letterbox') noteParts.push('위아래 letterbox — 그리는 면은 무대가 아니라 실제 프레임 상자(16:9)입니다. 상자 밖을 누르면 아무것도 하지 않습니다');
    if (frameQ === 'pillarbox') noteParts.push('좌우 pillarbox(창이 낮을 때) — 같은 획이 같은 피사체 위에 있습니다(좌표는 프레임 상자 기준 0–1)');
    if (frameQ === 'overlay') noteParts.push('멈춘 시각의 겹침 — 멈춰 있고 지금 시각이 카드 시각일 때만 카드의 획을 프레임 상자 위에 그립니다(재생하거나 옮기면 사라짐)');
    if (frameQ === 'pen') noteParts.push('그리는 중 — 펜을 떼면 카드의 획이 하나 늘고 바로 저장합니다');
    if (frameQ === 'eraser') noteParts.push('지우개 — 지나간 획은 바로 지워지고 떼면 한 번에 저장합니다(지름 12px 원)');
    if (frameQ === 'thumb') noteParts.push('카드 행의 썸네일 112 × 63 — 그림 위에 같은 정규화 좌표의 획(무대의 겹침과 같은 자리)');
    if (x.note) noteParts.push(x.note);
    if (W < 1440) noteParts.unshift(slotOpen ? `창 ${W} · ${noSidebar ? '튜터를 펴면 사이드바가 접힙니다' : '사이드바 240'} + 리더 ${readerW} + 튜터 ${slotW} — 칩은 가장 넓은 「저장하지 못함」` : `창 ${W} · 사이드바 240 + 리더 ${W - 240}`);
    const note = noteParts.join(' · ');
    if (W >= 1440 && !q9('h')) return shell({ above: note ? `<div class="sim-note is-side">${B(note)}</div>` : '' });
    return `<div class="desktop">${shell({ style: `--win-w:${W}px;--win-h:${H}px` })}<div class="sim-note">${B(note)}</div></div>`;
  }


  // ── ⑦ the library (spec 11.3, 12.1) ──────────────────────────────────────────────────────────────────────────────────────
  /** 본문 일치 with the annotation rows (11.3): a note row has a `sticky-note` 12 and "42쪽 · 필기" / "18:20 · 메모" / "18:20 · 정지 화면"; the head counts both kinds. */
  function matchSection9a(kind) {
    const N = '\u00a0';
    // A note row stacks the place over the kind: "42쪽" then "필기" / "메모" / "정지 화면" with the 12 px sticky-note; the accessible label is "42쪽 · 필기" (11.3).
    const row = (t, snip, { kind = '', cls = '' } = {}) =>
      `<div class="match-row ${cls}" role="option" aria-label="${t}${kind ? ` · ${kind}` : ''}, ${esc(snip.replace(/<[^>]+>/g, ''))}"><span class="pg num">${t}${kind ? `<span class="kind">${icon('sticky-note')}${kind}</span>` : ''}</span><span class="snip">${snip}</span></div>`;
    let count;
    let rows;
    if (kind === 'pdf') {
      count = `쪽${N}3개${N}· 필기${N}2개`;
      rows = [
        row('12쪽', '…하나의 수용체가 여러 단계를 거치며 <mark>증폭</mark>되는 경로를 따라가면 …'),
        row('31쪽', '…<mark>증폭</mark> 배율이 같은 말인지 튜터에게 물어볼 것. 교재는 단계마다 곱해지는 …', { kind: '필기' }),
        row('42쪽', '…전체 <mark>증폭</mark> 배율은 각 단계 배율의 곱으로 근사할 수 있다. 예를 들어 …', { cls: 'is-hover' }),
        row('42쪽', '<mark>증폭</mark> 배율 = 단계 배율의 곱', { kind: '필기' }),
        row('44쪽', '…신호의 세기는 <mark>증폭</mark>뿐 아니라 각 분자가 활성 상태로 머무는 시간에도 …'),
      ];
    } else if (kind === 'video') {
      count = `문장${N}3개${N}· 필기${N}1개`;
      rows = [
        row('18:20', '<mark>화살표</mark>가 굵어지는 만큼 신호가 커진다', { kind: `정지${N}화면` }),
        row('18:29', '교과서 42쪽 그림 6-4를 같이 보시면 단계마다 <mark>화살표</mark>가 굵어지죠.', { cls: 'is-hover' }),
        row('27:41', '…이 <mark>화살표</mark>가 곧 각 단계의 신호의 세기를 나타냅니다. …'),
        row('33:15', '…<mark>화살표</mark>를 따라 인산화효소가 표적 단백질로 넘어갑니다. …'),
      ];
    } else {
      // Only a note matches: the head says only 필기 (a kind with none is not named). The memo is the one the 시간 메모 칸 holds (18:29).
      count = `필기${N}1개`;
      rows = [row('18:29', '<mark>10,000배</mark> — 교재 42쪽과 같은 계산', { kind: '메모', cls: 'is-hover' })];
    }
    return `<section class="section" ${ms('M9a', '본문 일치 절의 필기 행(sticky-note 12 + "42쪽 · 필기" · "18:20 · 메모" · "18:20 · 정지 화면" + 조각 — 머리 개수는 갈래를 합쳐 "쪽 3개 · 필기 2개")')}>${sectionHead('본문 일치', `<span class="c-tertiary t-footnote num">${count}</span>`)}<div class="match-list notes9" role="listbox" aria-label="본문 일치">${rows.join('')}</div></section>`;
  }
  const itemMenu9a = () => `<span class="pointer" aria-hidden="true">${icon('mouse-pointer-2', 'sm')}</span>
    <div class="menu" data-pointer-in="row-sel" style="width:240px" role="menu" ${ms('M9a', '자료 컨텍스트 메뉴(네이티브) — 사본 내보내기… 다음 묶음 2에 "필기 내보내기…"')}>
      ${mi('열기', { shortcut: '↩' })}${mi('새 탭에서 열기', { shortcut: '⌘↩' })}
      <div class="msep"></div>
      ${mi('Finder에서 보기', { shortcut: '⇧⌘R' })}${mi('사본 내보내기…')}${mi('필기 내보내기…', { active: true })}
      <div class="msep"></div>
      ${mi('컬렉션에 추가', { sub: true })}${mi('색 태그', { sub: true })}
      <div class="msep"></div>
      ${mi('휴지통으로 이동', { shortcut: '⌘⌫' })}
    </div>
    <div class="native-note">네이티브${NBSP1}메뉴입니다. 모양은 시스템이 그립니다.</div>`;
  function library9a() {
    const matches = q9('matches');
    const menu = q9('menu');
    const toast = q9('toast');
    const scopeQ = q9('scope');
    const by = (id) => D.items.find((x) => x.id === id);
    let header;
    let table;
    let insp;
    let overlays = '';
    if (matches) {
      const video = matches === 'video' || matches === 'count';
      const q = matches === 'count' ? '10,000배' : video ? '화살표' : '증폭';
      const rowsShown = video ? [by(2), by(1), { ...by(4), mark: q }] : [by(1), by(2), { ...by(4), mark: q }];
      header = libraryHeader({ count: `${rowsShown.length}개 / 48개`, scope7c: { scope: 'full', value: q, focus: false } });
      table = libraryTable({ items: rowsShown, selectedIds: [video ? 2 : 1], focused: false, cols: COLS_KIND, kindCol: true });
      insp = inspectorItem({ ...(video ? video8aItem('한국어 · 영어') : D.selectedItem), matches: matchSection9a(matches) });
    } else if (scopeQ === 'noresults') {
      header = libraryHeader({ count: '0개 / 48개', scope7c: { scope: 'full', value: '효소 억제제' } });
      table = libraryTable({
        cols: COLS_KIND,
        kindCol: true,
        body: `<div class="pane-empty top" ${ms('M4', '검색 결과 없음')}>${icon('search-x')}<div class="pe-title">‘효소 억제제’⁠와 일치하는 자료가 없습니다</div><div class="pe-text">‘분자생물학’⁠의 ${SEARCHED}⁠·PDF 본문·자막·필기에서 찾았습니다.</div><div class="row gap-8"><div class="btn">검색어 지우기</div><div class="btn">내 라이브러리 전체에서 찾기</div></div></div>`,
      });
      insp = inspectorNone();
    } else {
      const open = scopeQ === 'menu';
      header = libraryHeader({ scope7c: { scope: 'full', btn: open ? 'pressed' : 'default' } });
      table = libraryTable({ items: withImages(), selectedIds: [1], focused: !open && !menu, cols: COLS_KIND, kindCol: true });
      if (menu === 'item') table = table.replace('<div class="table-row', '<div id="row-sel" class="table-row');
      insp = inspectorItem();
      if (open) overlays = scopeMenu({ full: true, indexing: false });
      else if (menu === 'item') overlays = itemMenu9a();
      else if (toast === 'done') overlays = `<div class="toasts" role="status" ${ms('M9a', '필기 내보내기 성공 토스트("필기를 내보냈습니다" + Finder에서 보기)')}>${resultToast({ title: '필기를 내보냈습니다', action: '<div class="btn small plain accent">Finder에서 보기</div>' })}</div>`;
      else if (toast === 'none') overlays = `<div class="toasts" role="status" ${ms('M9a', '내보낼 필기 없음 토스트(패널을 띄우지 않음)')}>${resultToast({ ic: 'info', tone: 'c-secondary', title: '내보낼 필기가 없습니다' })}</div>`;
    }
    const tabs = [
      { id: 'library', title: '라이브러리', icon: 'library-big', home: true, active: true },
      { id: 'r-vid', title: '강의 04 · 세포 신호', icon: 'clapperboard' },
      { id: 'r-pdf', title: '분자생물학 6장 · 신호 전달', icon: 'file-text' },
    ];
    return M.windowShell({ tabs, tabsCls: 'm7b', sidebar: librarySidebar(), main: header + table, inspector: insp, overlays });
  }

  // ── ⑧ the sheets (spec 14.3, 14.4, 7.8) ──────────────────────────────────────────────────────────────────────────────────
  const purgeSheet9a = (kind) => {
    const base = '되돌릴 수 없습니다. 라이브러리 안의 사본도 지웁니다. 외부 연결 원본은 지우지 않습니다.';
    const one = { one: '이 자료의 필기 14개도 함께 지웁니다.', sessions: '이 자료의 필기 14개와 세션 2개도 함께 지웁니다.', many: '자료 2개의 필기 31개와 세션 3개도 함께 지웁니다.' }[kind];
    if (kind === 'trash') {
      return destructiveSheet({ label: '휴지통 비우기', title: '휴지통을 비우겠습니까?', text: `자료 7개와 컬렉션 2개를 영구히 지웁니다. 되돌릴 수 없습니다. 외부 연결 원본은 지우지 않습니다. ${B('휴지통에 있는 자료의 필기 48개와 세션 5개도 함께 지웁니다.')}`, verb: '휴지통 비우기' });
    }
    return destructiveSheet({ label: '영구 삭제', title: kind === 'one' || kind === 'sessions' ? '자료 1개를 영구히 삭제하겠습니까?' : '자료 3개를 영구히 삭제하겠습니까?', text: `${base} ${B(one)}`, verb: '영구 삭제' });
  };
  /** At quit: the notes that could not be saved (7.8) — the M6 sheet grammar, the danger verb on the left, 취소 the default. */
  const unsavedSheet9a = () => `<div class="dialog" role="alertdialog" aria-label="저장하지 못한 필기" ${ms('M9a', '끝낼 때 저장하지 못한 필기 시트(앱 시트 — 끝내기(위험) · 임시 내보내기… · 취소(기본))')}>
      <div class="d-body">
        <div class="d-title"><span class="badge-icon warning">${icon('circle-alert')}</span><div><h2>${B('필기 3개를 저장하지 못했습니다')}</h2></div></div>
        <p class="d-text">${B('끝내면 저장하지 못한 필기를 잃습니다. 임시로 내보내 두면 파일에서 내용을 확인할 수 있습니다.')}</p>
      </div>
      <div class="d-foot"><div class="btn plain danger-text leading">끝내기</div><span class="spacer"></span><div class="btn">임시&nbsp;내보내기…</div><div class="btn primary" title="↩ · esc">취소</div></div>
    </div>`;
  function dialogs9a(scene) {
    if (scene === 'check-notes' || scene === 'check-notes-auto') return libraryWindow({ state: 'item', table: { focused: false }, overlays: recoverySheet(scene === 'check-notes' ? 'ok' : 'auto') });
    if (scene === 'purge-notes-trash') return libraryWindow({ state: 'trash', table: { focused: false }, overlays: purgeSheet9a('trash') });
    if (scene.startsWith('purge-notes-')) return libraryWindow({ state: 'trash', selection: scene.endsWith('one') || scene.endsWith('sessions') ? [101] : [101, 102, 103], table: { focused: false }, overlays: purgeSheet9a(scene.slice(12)) });
    return libraryWindow({ state: 'item', table: { focused: false }, overlays: unsavedSheet9a() });
  }

  // ── ⑨ the components board (spec 18 ⑨) ──────────────────────────────────────────────────────────────────────────────────
  function board9a() {
    const row = (label, html) => `<div class="state-row"><span class="lbl">${label}</span>${html}</div>`;
    const grp = (inner) => `<div class="group tool-group" style="display:inline-flex">${inner}</div>`;
    const tb = (ic, o = {}) => `<span class="icon-btn ${o.hover ? 'is-hover' : ''} ${o.focus ? 'is-focus' : ''} ${o.disabled ? 'is-disabled' : ''}" role="button" aria-pressed="${!!o.pressed}">${icon(ic)}</span>`;
    const dis = '<span class="t-caption c-tertiary">기본 · 호버 · 눌림 · 포커스 · 비활성</span>';
    const chip = (st, o = {}) => `<span class="save-chip ${st} ${o.cls ?? ''}">${o.inner}</span>`;
    const ratioRows = ANN9.map((c, i) => {
      const f = (k) => `<span style="display:inline-flex;align-items:center;gap:6px"><span style="width:32px;height:16px;border-radius:3px;display:grid;place-items:center;box-shadow:inset 0 0 0 0.5px oklch(50% 0 0 / .3);background:${k === 'dark' ? 'oklch(24% 0.004 250)' : k === 'sepia' ? 'oklch(95.2% 0.028 85)' : '#fff'}"><span style="display:block;width:22px;height:3px;border-radius:2px;background:${c[k].hex}"></span></span><span class="t-caption c-secondary num">${c[k].kept ? '그대로' : c[k].hex} · ${c[k].ratio.toFixed(1)}:1</span></span>`;
      return `<div style="display:grid;grid-template-columns:52px repeat(3,minmax(0,1fr));align-items:center;gap:8px;height:26px"><span class="t-footnote" style="display:inline-flex;align-items:center;gap:4px"><span class="cdot sm" data-c="${i + 1}" style="width:16px;height:16px"></span>${COLOR_NAMES9[i]}</span>${f('original')}${f('sepia')}${f('dark')}</div>`;
    });
    const scrub = (dots) => `<div class="scrubber" style="width:100%"><div class="track" style="--played:40%"><span class="played" style="width:40%"></span><span class="memo-marks">${dots}</span></div></div>`;
    const dot = (left, c, cls = '') => `<span class="memo-mark ${cls}" style="left:${left}%;background:var(--tag-${c})"></span>`;
    const iconRatio = ANN9.map((c, i) => `<span class="swatch"><span class="annot-note" data-c="${i + 1}" style="position:static;margin:0">${icon('sticky-note')}</span><span class="num">${c.ratioIcon.toFixed(1)}:1</span></span>`).join('');
    const tails = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<span class="annot-tail" data-c="${n}" style="position:static">${icon('message-square')}</span>`).join('');
    return `<div class="board" ${ms('M9a', '필기 · 시간 메모 · 정지 화면 카드 부품 보드')}>
      <header><h1>컴포넌트 상태 5 — 필기 · 시간 메모 · 정지 화면 카드</h1><p>도구 단추 · 색 점 · 저장 칩 · 필기 칸 행 · 메모 점 · 노트 표지. 색은 태그 여덟(두 테마 같은 값)이고, 선과 표지의 값은 쪽 색마다 3:1을 지키도록 조절한 것이다(옆의 숫자는 그 쪽 색 위의 대비).</p></header>
      <div class="board-grid">
        <section class="panel">
          <h3>도구 단추(필기 도구 묶음)</h3>
          ${row('상태', [{}, { hover: true }, { pressed: true }, { pressed: true, hover: true }, { focus: true }, { disabled: true }].map((o) => grp(tb('highlighter', o))).join(''))}
          <span class="t-caption c-tertiary">기본 · 호버 · 눌림 · 눌림 + 호버 · 포커스 · 비활성</span>
          ${row('묶음', grp(['highlighter', 'underline', 'sticky-note', 'pen-line', 'eraser'].map((ic, i) => tb(ic, { pressed: i === 3 })).join('') + `<span class="icon-btn with-caret"><span class="color-dot" style="background:var(--tag-1)"></span>${icon('chevron-down', 'xs')}</span>`))}
          ${row('필기 ▾', `<span class="icon-btn with-caret fold-btn">${icon('highlighter')}${icon('chevron-down', 'xs')}</span><span class="icon-btn with-caret fold-btn" data-tool="pen">${icon('pen-line')}${icon('chevron-down', 'xs')}</span><span class="icon-btn with-caret fold-btn is-pressed">${icon('highlighter')}${icon('chevron-down', 'xs')}</span>`)}
          <span class="t-caption c-tertiary">눌림은 aria-pressed(--fill-pressed). 「필기 ▾」: 선택은 보조색 글리프, 도구가 켜지면 강조색, 열림은 --fill-pressed만.</span>
        </section>
        <section class="panel">
          <h3>색 점 여덟 · 선택 · 포커스</h3>
          ${row('판', `<div class="annot-pop" style="position:static;width:auto;box-shadow:none;padding:0">${cdots9(2)}</div>`)}
          ${row('포커스', `<div class="annot-pop" style="position:static;width:auto;box-shadow:none;padding:0">${cdots9(1, { focus: 4 })}</div>`)}
          ${row('거름 점', `<span class="notes-colors" style="margin:0">${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<span class="cdot ${n < 3 ? 'is-on' : ''}" data-c="${n}"></span>`).join('')}</span>`)}
          ${row('메뉴 점', `<span style="display:inline-flex;gap:8px">${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<i class="color-dot" style="background:var(--tag-${n})"></i>`).join('')}</span>`)}
        </section>
        <section class="panel">
          <h3>저장 상태 칩</h3>
          ${row('저장하는 중', chip('is-saving', { inner: `<span class="spinner"></span>${B('저장하는 중')}` }))}
          ${row('저장됨', chip('is-saved', { inner: `${icon('check')}저장됨` }))}
          ${row('저장하지 못함', chip('is-failed', { inner: `${icon('circle-alert')}저장하지&nbsp;못함` }))}
          ${row('호버(실패)', chip('is-failed is-hover', { inner: `${icon('circle-alert')}저장하지&nbsp;못함` }))}
          ${row('아이콘만', `${chip('is-saving is-icon', { inner: '<span class="spinner"></span>' })}${chip('is-saved is-icon', { inner: icon('check') })}${chip('is-failed is-icon', { inner: icon('circle-alert') })}<span class="t-caption c-tertiary">좁은 리더 · 글은 툴팁</span>`)}
        </section>
        <section class="panel on-sidebar" style="padding-left:8px;padding-right:8px">
          <h3 style="padding-left:8px">필기 칸 행</h3>
          <div class="notes-list" style="padding:0">
            ${notesRow9({ ...D.notes9a.rows[0], id: 'b1' })}
            ${notesRow9({ ...D.notes9a.rows[5], id: 'b2' }, { hover: 'b2' })}
            ${notesRow9({ ...D.notes9a.rows[6], id: 'b3' }, { cursor: 'b3' })}
            ${notesRow9({ ...D.notes9a.rows[7], id: 'b4' }, { blur: 'b4' })}
            ${notesRow9({ ...D.notes9a.rows[4], id: 'b5' }, { flash: 'b5' })}
          </div>
          <span class="t-caption c-tertiary" style="padding-left:8px">기본 · 호버 · 커서(포커스) · 커서(포커스 없음) · 깜박임</span>
        </section>
        <section class="panel">
          <h3>메모 점(스크러버)</h3>
          ${row('기본', `<div style="flex:1">${scrub(dot(30, 1))}</div>`)}
          ${row('호버', `<div style="flex:1">${scrub(dot(30, 1, 'is-hover'))}</div>`)}
          ${row('고른', `<div style="flex:1">${scrub(dot(30, 2, 'is-chosen'))}</div>`)}
          ${row('겹친 둘', `<div style="flex:1">${scrub(dot(40, 2) + dot(41, 7))}</div>`)}
          ${row('손잡이', `<div style="flex:1"><div class="scrubber"><div class="track"><span class="played" style="width:30%"></span><span class="memo-marks">${dot(30, 1)}</span><span class="knob" style="left:30%"></span></div></div></div>`)}
        </section>
        <section class="panel">
          <h3>노트 표지 · 꼬리표 여덟 색의 아이콘 대비</h3>
          <div class="swatch-row">${iconRatio}</div>
          <div class="swatch-row" style="margin-top:6px">${tails}</div>
          <span class="t-caption c-tertiary">아이콘 oklch(20% 0 0) — 여덟 색 모두 4.5:1 이상. 표지는 쪽 위에서 20 × 20 · 꼬리표는 12 × 12.</span>
        </section>
        <section class="panel" style="grid-column: span 3">
          <h3>선 · 표지의 색 값(쪽 색 위 3:1) — 원본 · 세피아 · 어둡게의 쪽 위</h3>
          <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 32px"><div>${ratioRows.slice(0, 4).join('')}</div><div>${ratioRows.slice(4).join('')}</div></div>
        </section>
      </div>
    </div>`;
  }

  // <<M9A-END>>

  // ══ M9b — the tutor's proposals, the check-question list, the session export (spec 2026-11-27 §13, §17 M9b, mockups §18 M9b ①–⑤) ═══
  // Scene parameters (every one needs `m=9b`):
  //   tutor         ① &state=7&card=note|check|check-open|streaming|edit-note|edit-check|accepted-note|accepted-memo|accepted-check|removed-note|
  //                    removed-check|dismissed|trashed|chip-refused|chip-limit|multi|four|retired  &w=320|380 (the panel's width)
  //                 ② &state=2&w=320|380 (the consent card's 에이전트의 도구 sentence)   ⑤ &state=9&menu=session|toast
  //   reader-pdf    ③ &nav=notes&pane=check|check-open|kind-open|kind-check|tutor-note|tutor-note-fallback|tip|check-menu
  //   reader-video  ④ &tutor=1&memos=check|from-tutor|card-time
  const P9 = D.m9b;
  const NB9 = '\u00a0';
  /** A disabled control's tooltip — its name and its reason — 6 below the target (design-spec 6; only the composer's foot opens above). */
  const whyBelow9 = (anchor, name, why) => whyTip(anchor, name, why).replace(' data-place="above"', '');

  // ── the parts (spec 13.5) ───────────────────────────────────────────────────────────────────────────────────────────────
  /** Places: a paragraph or a page of a PDF, a cue of a time material; `key` = the material mark in a session of several. */
  const PL9 = {
    p42para: { label: '42쪽 ¶3', go: '42쪽 문단 3' },
    p42: { label: '42쪽', go: '42쪽' },
    p41para: { label: '41쪽 ¶2', go: '41쪽 문단 2' },
    p43: { label: '43쪽', go: '43쪽' },
    t1820: { label: '18:20', time: true },
    t1829: { label: '18:29', time: true },
  };
  /** The place chip is the citation chip's own part (T1b 6.9): the material mark, "42쪽 ¶3" · "42쪽" · "18:20"; it goes where it says. */
  const placeChip9 = (pl, id = '', st = '') => {
    const who = pl.key ? `${pl.key} · ${esc(pl.title ?? t1[pl.key])} · ` : '';
    return pl.time
      ? timeChipT1(pl.label, { key: pl.key ?? null, id, title: `${who}${pl.label} 지점으로 이동` }).replace('class="cite"', `class="cite ${st}"`)
      : pageChipT1(pl.label.replace(' ', NB9), { key: pl.key ?? null, id, st, title: `${who}${pl.go}으로 이동` });
  };
  /** The folded answer (spec N34): 정답 보기 › / 정답 가리기 ⌄ — the card and the list row alike. */
  const answerBtn9 = (open, id = '', st = '') =>
    `<span class="btn small plain leading has-icon p-answer-btn ${st}" ${id ? `id="${id}"` : ''} role="button" aria-expanded="${open}">${icon(open ? 'chevron-down' : 'chevron-right', 'xs')}${open ? '정답 가리기' : '정답 보기'}</span>`;

  /**
   * A proposal card (spec 13.5): head (the kind's icon 16 · "노트 제안" / "확인 문제 제안" · the place chip), the body (text nodes, line breaks
   * kept, past eight lines "더 보기"), a check question's folded answer, the action row — 버리기 (plain) on the left, 고치기 and the save (the
   * default button) on the right. `st`: pending · streaming (all three off) · editing (the body becomes fields; 취소 · save) · unusable (the save
   * off, its reason in the tooltip). The card is a group named "노트 제안 · 42쪽 ¶3".
   */
  function proposal9b(o) {
    const { kind, place, id = 'p1', st = 'pending', open = false, more = false, why = '', answerSt = '', saveRing = false } = o;
    const note = kind === 'note';
    const name = note ? '노트 제안' : '확인 문제 제안';
    const save = note ? '노트로 저장' : '문제로 저장';
    const head = `<div class="p-head">${icon(note ? 'sticky-note' : 'list-checks')}<span class="p-kind">${note ? `노트${NB9}제안` : `확인${NB9}문제 제안`}</span>${placeChip9(place, `${id}-place`)}</div>`;
    let body;
    if (st === 'editing') {
      body = note
        ? `<div class="p-field is-focus" role="textbox" aria-multiline="true" aria-label="노트">${esc(o.text)}<span class="caret"></span></div>`
        : `<div class="p-label">문제</div><div class="p-field is-focus" role="textbox" aria-multiline="true" aria-label="문제">${esc(o.q)}<span class="caret"></span></div>
           <div class="p-label">정답</div><div class="p-field" role="textbox" aria-multiline="true" aria-label="정답">${esc(o.a)}</div>`;
    } else {
      body = `<div class="p-body p-text ${more ? 'is-clamped' : ''}">${esc(note ? o.text : o.q)}</div>`;
      if (more) body += `<span class="btn small plain leading has-icon p-more" role="button" aria-expanded="false">${icon('chevron-down', 'xs')}더 보기</span>`;
      if (!note) body += `${answerBtn9(open, `${id}-answer`, answerSt)}${open ? `<div class="p-answer">정답 · ${esc(o.a)}</div>` : ''}`;
    }
    const off = st === 'streaming';
    const saveWhy = off ? '답을 받는 중입니다' : st === 'unusable' ? why : '';
    const offTitle = (label) => (off ? `title="${label} — 답을 받는 중입니다"` : '');
    const actions =
      st === 'editing'
        ? `<div class="p-actions"><span class="spacer"></span><span class="btn small" title="취소 esc">취소</span><span class="btn small primary" title="${save} ⌘↩">${save}</span></div>`
        : `<div class="p-actions"><span class="btn small plain leading ${off ? 'is-disabled' : ''}" ${offTitle('버리기')}>버리기</span><span class="spacer"></span><span class="btn small ${off ? 'is-disabled' : ''}" ${offTitle('고치기')}>고치기</span>${(() => { const b = `<span class="btn small primary ${saveWhy ? 'is-disabled' : ''}" id="${id}-save" ${saveWhy ? `title="${save} — ${saveWhy}"` : ''}>${save}</span>`; return saveRing ? `<span class="ring-wrap">${b}</span>` : b; })()}</div>`;
    const what = st === 'editing' ? `${name} 카드 · 고치는 중(${note ? '노트 글 영역 — 10줄까지 자람' : '문제 · 정답 두 글 영역, 정답은 펼친 채'} · 취소 · ${save} ⌘↩ · esc)`
      : st === 'streaming' ? `${name} 카드 · 받는 동안(버리기 · 고치기 · ${save} 꺼짐 — 답을 받는 중입니다)`
      : st === 'unusable' ? `${name} 카드 · 쓸 수 없음(${save} 꺼짐 — 툴팁이 이유)`
      : `${name} 카드(머리 ${note ? 'sticky-note' : 'list-checks'} 16 · 자리 칩 · 몸${note ? '' : ' · 정답 보기'} · 버리기 · 고치기 · ${save})`;
    const cls = ['proposal', st === 'streaming' ? 'is-streaming' : '', st === 'editing' ? 'is-editing' : ''].join(' ');
    return `<div class="${cls}" id="${id}" role="group" aria-label="${name} · ${place.key ? `${place.key} ` : ''}${place.label}" ${ms('M9b', what)}>${head}${body}${actions}</div>`;
  }
  /** A card that became one line (spec 13.5 상태 줄): height 32 on the card's own surface. */
  const pstate9b = ({ ic, tone, text, chip = '', action = '', tag }) =>
    `<div class="proposal p-state" role="status" ${ms('M9b', tag)}>${icon(ic, `sm ${tone}`)}<span class="ps-text">${text}</span>${chip}${action}</div>`;
  const okLine9 = (kind, place, id = 'ps-chip', chipSt = '') => {
    const text = { note: '노트로 저장했습니다 ·', memo: `시간${NB9}메모로 저장했습니다 ·`, check: `확인${NB9}문제로 저장했습니다 ·` }[kind];
    const where = { note: '누르면 저장한 노트로 — 깜박임', memo: '누르면 시간 메모 칸의 그 행으로', check: '누르면 그 자료의 필기 칸 행으로' }[kind];
    return pstate9b({ ic: 'circle-check', tone: 'c-success', text, chip: placeChip9(place, id, chipSt), tag: `받음 줄(높이 32 — circle-check · "${text.replace(NB9, ' ')} " + 자리 칩, ${where})` });
  };
  const removedLine9 = (kind) =>
    pstate9b({ ic: 'trash-2', tone: 'c-tertiary', text: kind === 'note' ? '저장한 노트를 지웠습니다' : `저장한 확인${NB9}문제를 지웠습니다`, tag: '지운 줄(높이 32 — 저장한 것이 칸에서 지워짐, 칩 없음)' });
  const dismissedLine9 = (btnSt = '') =>
    pstate9b({ ic: 'circle-slash', tone: 'c-tertiary', text: '제안을 버렸습니다', action: `<span class="btn small plain ${btnSt}" title="다시 카드로">되살리기</span>`, tag: '버림 줄(높이 32 — circle-slash 3차색 · 되살리기 plain small)' });
  const learnNote9 = () => learnNote(`제안은 저장하기 전까지 노트와 확인${NB9}문제에 더해지지 않습니다.`).replace('class="tu-learn-note"', `class="tu-learn-note" ${ms('M9b', 'Learn 안내 줄(카드가 하나라도 있으면 그 위 — footnote 2차색, ⓘ 3차색)')}`);
  /** The refused proposal's chips (spec 13.5 끝): "제안을 받지 않음" in the refusal's colour; "제안 한도에 닿음" neutral. */
  const chipRefused9 = tool('circle-slash', '제안을 받지 않음', { st: 'is-refused', title: '튜터가 이번 답에서 읽지 않은 곳에 제안해 받지 않았습니다' }).replace('<span class="tool ', `<span id="chip-refused" ${ms('M9b', '도구 칩 "제안을 받지 않음"(circle-slash · 거절의 색 — 읽지 않은 곳)')} class="tool `);
  const chipLimit9 = tool('circle-slash', '제안 한도에 닿음', { title: '답 하나에 제안은 4개까지입니다' }).replace('<span class="tool ', `<span id="chip-limit" ${ms('M9b', '도구 칩 "제안 한도에 닿음"(2차색 중립 — 답 하나에 넷)')} class="tool `);

  // ── ① the cards in a turn ───────────────────────────────────────────────────────────────────────────────────────────────
  const Q9 = {
    both: Q3,
    note: '방금 설명을 노트로 정리해 주세요.',
    check: '이 내용으로 확인 문제를 하나 내 주세요.',
    unread: '다음 쪽의 G 단백질 연결 수용체도 노트로 정리해 주세요.',
    multi: '교재와 강의의 설명을 노트와 확인 문제로 정리해 주세요.',
    four: '42쪽 전체를 노트 둘과 확인 문제 둘로 정리해 주세요.',
    limit: '42쪽을 노트와 확인 문제로 되도록 많이 정리해 주세요.',
    time: '18:20 부근의 설명을 노트와 확인 문제로 정리해 주세요.',
  };
  const chip42 = () => pageChipT1(`42쪽${NB9}¶3`, { title: '42쪽 문단 3으로 이동' });
  /** The exchange before (scrolled away in most scenes): the question on an attached passage and its answer. */
  const prev9 = () =>
    userMsgT1([{ n: 1, kind: 'text', key: 'A', page: 42, label: '42쪽', text: T.selection.text, q: null }], { overall: Q1, multi: false, scope: scopeRow(scopeLineT1({ sections: 1, mats: 1 }), false) }) +
    tutorMsg({
      tools: [TOOL_PASSAGES, tool('book-open-text', '41–42쪽 읽음', { title: '41–42쪽 본문을 읽었습니다' })],
      body: `<p>곱한다는 것은 앞 단계에서 켜진 분자 하나하나가 다음 단계의 분자를 여러 개씩 켠다는 뜻입니다. 그래서 배율은 단계마다 더해지지 않고 ${tail('곱해집니다.', chip42())}</p>`,
      foot: answerFoot(),
    });
  /** The turn with its cards: the answer's text, its copy button, the Learn line and the cards in the order they were proposed. */
  const turn9 = ({ q = Q9.both, mats = 1, tools = [read42], body, cards = [], streaming = false, tag = true }) =>
    askM(q, { mats }) +
    tutorMsg({ cls: streaming ? 'is-streaming' : '', tools, tagTools: tag, body, foot: (streaming ? '' : answerFoot()) + (cards.length ? learnNote9() : '') + cards.join('') });
  const BODY9 = {
    both: () => `<p>42쪽의 설명을 노트 하나와 확인 문제 하나로 정리해 ${tail('제안했습니다.', chip42())}</p>`,
    note: () => `<p>방금 설명을 노트로 정리해 ${tail('제안했습니다.', chip42())}</p>`,
    check: () => `<p>42쪽의 계산을 연습하는 확인 문제를 하나 ${tail('만들었습니다.', pageChipT1('42쪽', { title: '42쪽으로 이동' }))}</p>`,
    streaming: () => '<p>42쪽의 설명을 노트 하나와 확인 문제 하나로 정리해<span class="stream-caret"></span></p>',
  };
  const pNote9 = (o = {}) => proposal9b({ kind: 'note', place: PL9.p42para, text: P9.note, id: 'p1', ...o });
  const pCheck9 = (o = {}) => proposal9b({ kind: 'check', place: PL9.p42, q: P9.check.q, a: P9.check.a, id: 'p2', ...o });
  /** The note's cover on the page once it is saved (13.7 ①): 14 pt before the paragraph's first line, mid-line — the text indent is 1 em. */
  const TUTOR_PIN9 = () => `<span class="annot-note" data-c="1" role="button" aria-label="노트" title="노트" style="left:${(13.5 - (14 * 96) / 72).toFixed(2)}px;top:12px" ${ms('M9b', '튜터 제안에서 저장한 노트의 표지(문단 첫 줄 앞 14pt, 그 줄 가운데 높이)')}>${icon('sticky-note')}</span>`;

  function tutor9b() {
    stickyText = Q1;
    document.documentElement.dataset.msg = 'bubble';
    document.documentElement.dataset.page = M.isDark() ? 'dark' : 'original';
    const st = q1('state');
    const conv = (inner, compOpts = {}, extra = {}) =>
      panel({ head: {}, body: thread(inner, { end: extra.end ?? true }), comp: composerT1({ ...compOpts, streaming: !!extra.streaming, focus: !extra.streaming && !extra.blur, region: extra.streaming ? 'streaming' : compOpts.region ?? 'on' }), tooltip: extra.tooltip ?? '' });
    const win = (p, o = {}) => t1Win({ panel: p, notesSeg: true, ...o });

    // ② the consent card
    if (st === '2') return win(panel({ head: { buttons: false }, body: `<div class="tu-scroll">${consentCard()}</div>` }));

    // ⑤ the session menu's 내보내기… and its toast
    if (st === '9') {
      const inner = dateHead1() + prev9() + turn9({ body: BODY9.both(), cards: [okLine9('note', PL9.p42para), pCheck9()], tag: false });
      const list = `<div class="sidebar-scroll tu-sess" role="tree" aria-label="세션" ${ms('T1a', '세션 목록(이 자료, 최근 순)')}>${dayGroups({ rename: false })}</div>`;
      const overlays =
        q1('menu') === 'toast'
          ? `<div class="toasts" role="status" ${ms('M9b', '세션 내보내기 토스트("세션을 내보냈습니다" + Finder에서 보기)')}>${resultToast({ title: '세션을 내보냈습니다', action: '<div class="btn small plain accent">Finder에서 보기</div>' })}</div>`
          : `${sessionMenu({ exportItem: true })}<div class="sim-note">네이티브${NB9}메뉴입니다. 모양은 시스템이 그립니다.</div>`;
      return win(conv(inner), { nav: 'sessions', navList: list, overlays });
    }

    // ① state 7: the cards
    const card = q1('card') ?? 'note';
    const SESS_T = [SESS1[0], SESS1[1], { ...SESS1[2], gone: 'trash' }];
    const readsAB = [toolK('A', 'book-open-text', '41–42쪽 읽음', 'A 자료의 41–42쪽 본문을 읽었습니다'), toolK('B', 'book-open-text', '18:20–18:50 대본 읽음', 'B 자료의 18:20–18:50 대본을 읽었습니다')];
    const both = (cards, o = {}) => win(conv(dateHead1() + prev9() + turn9({ body: BODY9.both(), cards }), {}, o.extra ?? {}), o.win ?? {});
    switch (card) {
      case 'check':
        return win(conv(dateHead1() + prev9() + turn9({ q: Q9.check, body: BODY9.check(), cards: [pCheck9()] })));
      case 'check-open':
        return win(conv(dateHead1() + prev9() + turn9({ q: Q9.check, body: BODY9.check(), cards: [pCheck9({ open: true })] })));
      case 'streaming': {
        const inner = dateHead1() + prev9() + turn9({ body: BODY9.streaming(), cards: [pNote9({ st: 'streaming' }), pCheck9({ st: 'streaming' })], streaming: true });
        return win(conv(inner, {}, { streaming: true, tooltip: whyBelow9('p1-save', '노트로 저장', '답을 받는 중입니다') }));
      }
      case 'edit-note': // the focus is in the card's field, so the composer has none
        return both([pNote9({ st: 'editing' }), pCheck9()], { extra: { blur: true } });
      case 'edit-check':
        return both([pNote9(), pCheck9({ st: 'editing' })], { extra: { blur: true } });
      case 'accepted-note':
        return both([okLine9('note', PL9.p42para), pCheck9()], { win: { stage: { tutorPin: TUTOR_PIN9() } } });
      case 'accepted-check':
        return both([pNote9(), okLine9('check', PL9.p42)]);
      case 'accepted-memo': {
        const inner = dateHead1() + turn9({ q: Q9.multi, mats: 2, tools: readsAB, body: `<p>강의의 설명을 노트로, 교재의 계산을 확인 문제로 ${tail('정리했습니다.', timeChipT1('18:20', { key: 'B', title: `B · ${esc(t1.B)} · 18:20 지점으로 이동` }))}</p>`, cards: [okLine9('memo', { ...PL9.t1820, key: 'B' }), proposal9b({ kind: 'check', place: { ...PL9.p42, key: 'A' }, q: P9.check.q, a: P9.check.a, id: 'p2' })] });
        return win(conv(inner, { row: SESS_AB, multi: true }));
      }
      case 'removed-note':
        return both([removedLine9('note'), pCheck9()]);
      case 'removed-check':
        return both([pNote9(), removedLine9('check')]);
      case 'dismissed':
        return both([dismissedLine9(), pCheck9()]);
      case 'trashed': {
        const tools = [toolK('A', 'book-open-text', '41–42쪽 읽음', 'A 자료의 41–42쪽 본문을 읽었습니다'), toolK('C', 'book-open-text', '3쪽 읽음', 'C 자료의 3쪽 본문을 읽었습니다')];
        const cards = [
          proposal9b({ kind: 'note', place: { label: '3쪽', go: '3쪽', key: 'C' }, text: P9.noteC, id: 'p1', st: 'unusable', why: '이&nbsp;자료가 휴지통에 있습니다' }),
          proposal9b({ kind: 'check', place: { ...PL9.p42, key: 'A' }, q: P9.check.q, a: P9.check.a, id: 'p2' }),
        ];
        const inner = dateHead1() + turn9({ q: Q9.multi.replace('강의', '리뷰'), mats: 3, tools, body: `<p>리뷰의 분류를 노트로, 교재의 계산을 확인 문제로 ${tail('정리했습니다.', pageChipT1('3쪽', { key: 'C', title: `C · ${esc(t1.C)} · 3쪽으로 이동` }))}</p>`, cards });
        return win(conv(inner, { row: SESS_T, multi: true }, { tooltip: whyBelow9('p1-save', '노트로 저장', '이&nbsp;자료가 휴지통에 있습니다') }));
      }
      case 'chip-refused': {
        const inner = dateHead1() + turn9({ q: Q9.unread, tools: [chipRefused9, tool('book-open-text', '43쪽 읽음', { title: '43쪽 본문을 읽었습니다' })], body: `<p>43쪽을 읽고 G 단백질 연결 수용체의 설명을 노트로 ${tail('정리했습니다.', pageChipT1('43쪽', { title: '43쪽으로 이동' }))}</p>`, cards: [proposal9b({ kind: 'note', place: PL9.p43, text: P9.note43, id: 'p1' })] });
        return win(conv(inner, {}, { end: false, tooltip: wrapTip('chip-refused', '튜터가 이번 답에서 읽지 않은 곳에 제안해 받지 않았습니다') }));
      }
      case 'chip-limit': {
        const cards = [pNote9(), pCheck9(), proposal9b({ kind: 'note', place: PL9.p41para, text: P9.note41, id: 'p3' }), proposal9b({ kind: 'check', place: PL9.p42, q: P9.check2.q, a: P9.check2.a, id: 'p4' })];
        const inner = dateHead1() + turn9({ q: Q9.limit, tools: [tool('book-open-text', '41–42쪽 읽음', { title: '41–42쪽 본문을 읽었습니다' }), chipLimit9], body: `<p>41–42쪽을 노트 둘과 확인 문제 둘로 ${tail('정리했습니다.', chip42())}</p>`, cards });
        return win(conv(inner, {}, { end: false, tooltip: tip('chip-limit', '답 하나에 제안은 4개까지입니다') }));
      }
      case 'multi': {
        const cards = [
          proposal9b({ kind: 'note', place: { ...PL9.p42para, key: 'A' }, text: P9.note, id: 'p1' }),
          proposal9b({ kind: 'check', place: { ...PL9.t1829, key: 'B' }, q: P9.timeCheck.q, a: P9.timeCheck.a, id: 'p2' }),
        ];
        const inner = dateHead1() + turn9({ q: Q9.multi, mats: 3, tools: readsAB, body: `<p>교재의 계산을 노트로, 강의의 그림 설명을 확인 문제로 ${tail('정리했습니다.', pageChipT1(`42쪽${NB9}¶3`, { key: 'A', title: `A · ${esc(t1.A)} · 42쪽 문단 3으로 이동` }) + timeChipT1('18:29', { key: 'B', title: `B · ${esc(t1.B)} · 18:29 지점으로 이동` }))}</p>`, cards });
        return win(conv(inner, { row: SESS1, multi: true }));
      }
      case 'four': {
        const cards = [
          proposal9b({ kind: 'note', place: PL9.p42para, text: P9.long, id: 'p1', more: true }),
          pCheck9(),
          proposal9b({ kind: 'note', place: PL9.p41para, text: P9.note41, id: 'p3' }),
          proposal9b({ kind: 'check', place: PL9.p42, q: P9.check2.q, a: P9.check2.a, id: 'p4', open: true }),
        ];
        return win(conv(dateHead1() + prev9() + turn9({ q: Q9.four, tools: [tool('book-open-text', '41–42쪽 읽음', { title: '41–42쪽 본문을 읽었습니다' })], body: `<p>41–42쪽을 노트 둘과 확인 문제 둘로 ${tail('정리했습니다.', chip42())}</p>`, cards })));
      }
      case 'retired': {
        const why = B('T1a 목업의 "검증 안 됨" 카드(붙일 쪽을 확인하지 못해 저장할 수 없는 카드)를 거두었습니다 — 튜터가 이번 답에서 읽지 않은 곳에 제안하면 카드가 서지 않고 도구 칩 "제안을 받지 않음"이 섭니다(card=chip-refused). 카드의 자리는 늘 Learn이 확인한 곳입니다.');
        return both([pNote9(), pCheck9()], { win: { overlays: `<div class="sim-note is-side">${why}</div>` } }); // over the sidebar, clear of the tutor
      }
      default:
        return win(conv(dateHead1() + prev9() + turn9({ q: Q9.note, body: BODY9.note(), cards: [pNote9()] })));
    }
  }

  // ── ③ the 필기 칸: check-question rows, the 확인 문제 kind, the tutor note's cover (spec 13.7, 13.8) ────────────────────────────
  /** A check question's row (13.8): list-checks 14 · the question (paragraph, four lines) · 정답 보기 · the tail "확인 문제" (no colour bar). */
  function cardRow9b(c, o = {}) {
    const open = o.openCard === c.id;
    const cls = ['notes-row', 'card-row', o.hover === c.id ? 'is-hover' : '', o.cursor === c.id ? 'is-cursor' : ''].join(' ');
    return `<div class="${cls}" id="crow-${c.id}" role="option" aria-selected="false" aria-label="확인 문제 · ${esc(c.q)}" ${ms('M9b', `확인 문제 행(list-checks 14 · 문제 4줄 · ${open ? '정답 가리기 · "정답 · …"' : '정답 보기'} · 꼬리 3차색 "확인 문제" — 그 쪽 맨 위)`)}>${icon('list-checks')}<div class="nr-body"><div class="nr-text">${esc(c.q)}</div><div class="cr-foot">${answerBtn9(open)}<span class="cr-tail">확인${NB9}문제</span></div>${open ? `<div class="cr-answer">정답 · ${esc(c.a)}</div>` : ''}</div></div>`;
  }
  /** The same row in the 시간 메모 칸: the time column holds the icon in the colour dot's place (a card has no colour). */
  function memoCardRow9b(m, o = {}) {
    const open = o.openCard === m.id;
    const cls = ['memo-row', 'card-row', o.hover === m.id ? 'is-hover' : ''].join(' ');
    return `<div class="${cls}" id="mrow-${m.id}" role="option" aria-selected="false" aria-label="확인 문제 · ${m.at} · ${esc(m.q)}" ${ms('M9b', '시간 메모 칸의 확인 문제 행(시각 · list-checks 14 · 문제 · 정답 보기 · 꼬리 "확인 문제" — 시각 순)')}><span class="mr-time"><span>${m.at}</span>${icon('list-checks')}</span><div class="cr-body"><div class="mr-text">${esc(m.q)}</div><div class="cr-foot">${answerBtn9(open)}<span class="cr-tail">확인${NB9}문제</span></div>${open ? `<div class="cr-answer">정답 · ${esc(m.a)}</div>` : ''}</div></div>`;
  }
  /** The textbook's rows with the saved tutor note (a page anchor: the top of its page, after the check question). */
  const rows9b = () => {
    const rows = [...D.notes9a.rows];
    rows.splice(rows.findIndex((r) => r.page === 42), 0, P9.tutorNote);
    return rows;
  };
  function pdf9b() {
    pageTheme9();
    const spec = q9('pane') ?? 'check';
    const o = { rows: rows9b(), cards: P9.cards, from: 5 };
    let overlays = '';
    let note = '';
    if (spec === 'check-open') o.openCard = 'k1';
    if (spec === 'kind-open') Object.assign(o, { kindOpen: true, from: 0 });
    if (spec === 'kind-check') {
      Object.assign(o, { kindCheck: true, kind: `확인${NB9}문제`, from: 0 });
      // The reason is new copy (§17 has none for plan P-12's dots): proposed for spec-amendments §19 B3.
      overlays = `<span class="tooltip" data-anchor="notes-colors" role="tooltip" ${ms('M9b', '꺼진 색 점의 이유 툴팁(제안 문구 "확인 문제에는 색이 없습니다")')}>색으로 거르기<span class="why">확인${NB9}문제에는 색이 없습니다</span></span>`;
    }
    if (spec === 'tip') {
      o.hover = 't1';
      overlays = `<span class="tooltip" data-anchor="nrow-t1" role="tooltip" ${ms('M9b', '제안 노트 행의 툴팁 "튜터 제안에서 저장한 노트"(접근성 설명에도)')}>${TUTOR_NOTE9}</span>`;
    }
    if (spec === 'kind-open') overlays = kindMenu9a({ check: true });
    if (spec === 'check-menu') {
      o.hover = 'k1';
      overlays = `<span class="pointer" aria-hidden="true">${icon('mouse-pointer-2', 'sm')}</span>
        <div class="menu" data-pointer-in="crow-k1" style="width:232px" role="menu" ${ms('M9b', '확인 문제 행의 필기 메뉴(네이티브 — 필기 삭제 ⌫ 하나: 색 · 편집 없음)')}>${mi('필기 삭제', { shortcut: '⌫' })}</div>`;
      note = '네이티브 메뉴입니다. 모양은 시스템이 그립니다 — 확인 문제 행의 메뉴는 "필기 삭제" 하나입니다(카드에는 색과 고치기가 없습니다)';
    }
    const fallback = spec === 'tutor-note-fallback';
    const pins = [[3, 656, 12]];
    let body = page42m({ s1: [1, true], s3: [5, false, 'under'], ink: true, pins });
    // 13.7 ①: the cover 14 pt before the first line of its paragraph (¶3 — the indent is 1 em), mid-line; ②: the page's top left, 24 pt · 24 pt.
    body = fallback ? body + TUTOR_PIN9().replace(/left:[^;]+;top:12px/, `left:${(24 * 96) / 72}px;top:${(24 * 96) / 72}px`).replace('문단 첫 줄 앞 14pt, 그 줄 가운데 높이', '문단을 맞히지 못해 쪽의 보이는 왼쪽 위 24pt · 24pt로 물러남') : body.replace('<p class="has-pin">', `<p class="has-pin">${TUTOR_PIN9()}`);
    if (spec === 'tutor-note') note = '튜터 제안에서 저장한 노트(노랑)는 쪽 앵커의 노트입니다 — 표지는 그 문단(42쪽 ¶3)의 첫 줄 시작에서 글 진행 반대쪽으로 14pt, 그 줄의 가운데 높이(쪽 공간 — 확대 · 회전에 같음). 오른쪽 여백의 초록 표지는 사용자가 누른 자리의 노트입니다';
    if (fallback) note = '문단을 맞히지 못하면(쪽 글이 바뀌어 머리 16자가 다름 · 문단 정보 없음) 표지는 쪽의 보이는 왼쪽 위에서 24pt · 24pt로 물러납니다(회전 반영)';
    return win9a({ w: 1440, tutor: false, t9: { tool: 'select', chip: 'saved' }, nav: 'notes', navBody: notesPane9a(o), overlays, note, stage: (zoom) => stage9a(pageEl9(42, body), { zoom, tag: 'M9b', label: '쪽 위 필기와 튜터 제안 노트의 표지' }) });
  }

  // ── ④ the 시간 메모 칸 and the time material's proposal (spec 13.5, 13.8) ───────────────────────────────────────────────────
  const TIME_CARD9 = { id: 'k9', at: '18:29', sec: 1109, type: 'card', q: P9.timeCheck.q, a: P9.timeCheck.a };
  const TIME_MEMO9 = { id: 't9', at: '18:20', sec: 1100, type: 'memo', color: 1, origin: 'tutor', text: P9.timeNote };
  /** The lecture's tutor: one turn whose two proposals sit on cues it read (18:20 · 18:29), in the scene's state. */
  function timeTutor9b(kind) {
    stickyText = Q9.time;
    const note = kind === 'from-tutor' ? okLine9('memo', PL9.t1820) : proposal9b({ kind: 'note', place: PL9.t1820, text: P9.timeNote, id: 'p1' });
    const check = kind === 'check' ? okLine9('check', PL9.t1829) : proposal9b({ kind: 'check', place: PL9.t1829, q: P9.timeCheck.q, a: P9.timeCheck.a, id: 'p2' });
    const inner =
      dateHead1() +
      turn9({ q: Q9.time, tools: [toolRead('18:00', '18:30')], body: `<p>강의 18:20의 설명을 노트로, 18:29의 그림 설명을 확인 문제로 ${tail('정리했습니다.', timeChipT1('18:20', { title: '18:20 지점으로 이동' }))}</p>`, cards: [note, check] });
    return panel({ head: {}, body: thread(inner, { end: true }), comp: composerT1({ multi: false, region: null, frameBtn: 'on' }) });
  }
  function time9b() {
    const kind = q9('memos') ?? 'card-time';
    const base = D.memos9a;
    const at = (id) => base.findIndex((m) => m.id === id) + 1;
    let list = base;
    let overlays = '';
    let hover = null;
    if (kind === 'check') list = [...base.slice(0, at('m3')), TIME_CARD9, ...base.slice(at('m3'))];
    if (kind === 'from-tutor') {
      list = [...base.slice(0, at('c1')), TIME_MEMO9, ...base.slice(at('c1'))];
      hover = 't9';
      overlays = `<span class="tooltip" data-anchor="mrow-t9" role="tooltip" ${ms('M9b', '제안에서 온 메모의 툴팁 "튜터 제안에서 저장한 노트"')}>${TUTOR_NOTE9}</span>`;
    }
    return time9a({ tutor: timeTutor9b(kind), list, memos: { hover }, overlays });
  }

  // <<M9B-END>>

  const screens = {
    library: () => (params.get('m') === '9a' ? library9a() : libraryWindow({})),
    'library-empty': () => emptyLibrary(state === 'drop'),
    'reader-pdf': pdfWindow,
    'reader-video': () => videoWindow(),
    'reader-image': imageWindow,
    palette: () => (params.get('m') === 't1b' ? paletteWindowT1b() : libraryWindow({ state: 'item', table: { focused: false }, overlays: palette() })),
    settings: () => libraryWindow({ state: 'item', table: { focused: false }, inactive: true, above: settingsWindow() }),
    components: componentsBoard,
    tutor: tutorScreen,
    dialogs: () => {
      const scene = params.get('scene') || 'duplicate';
      if (params.get('m') === '9a') return dialogs9a(scene);
      if (scene === 'codec') return videoWindow({ codec: true });
      if (scene === 'fatal') return fatalScreen();
      // The permanent-delete sheet sits on the trash view with the three items it names chosen (unfocused under the sheet).
      if (scene === 'purge') return libraryWindow({ state: 'trash', selection: [101, 102, 103], table: { focused: false }, overlays: purgeSheet() });
      if (scene === 'empty-trash') return libraryWindow({ state: 'trash', table: { focused: false }, overlays: emptyTrashSheet() });
      // The library under the check sheet agrees with it: nothing missing when it says 문제가 없습니다; the lost copies and
      // the unplugged external link marked 파일 없음 when it lists them.
      if (scene === 'recovery-ok') return libraryWindow({ state: 'item', table: { focused: false }, items: D.items.filter((x) => !x.missing && !x.unplayable), overlays: recoverySheet('ok') });
      if (scene === 'recovery-full') {
        const lost = [20, 15, 24, 34, 32];
        return libraryWindow({ state: 'item', table: { focused: false }, items: D.items.map((x) => (lost.includes(x.id) ? { ...x, missing: true } : x)), overlays: recoverySheet('full') });
      }
      // Toasts only: the library keeps its focus (the window is not held while the work line runs, spec 3.2).
      if (scene === 'jobs') return libraryWindow({ state: 'item', overlays: jobToasts() });
      const overlay = {
        duplicate: duplicateSheet() + importToast({ waiting: true }),
        backup: backupSheet(),
        'backup-missing': backupSheet({ missing: true }),
        recovery: recoverySheet('auto'),
        restore: restoreSheet(),
        'restore-issues': restoreSheet({ issues: true }),
      }[scene];
      return libraryWindow({ state: 'item', table: { focused: false }, overlays: overlay });
    },
  };

  M.render = async (name) => {
    // The ladder is measured at run time (R-D9): the face must be loaded before the first measure.
    if (is9a || is9b) {
      try {
        await document.fonts.load('13px "Pretendard Variable"', '가');
      } catch {
        /* the measure then uses the fallback face */
      }
    }
    return M.mount(screens[name]());
  };
})();
