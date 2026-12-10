import { useState, type CSSProperties, type ReactNode } from 'react';
import { Bookmark, ChevronDown, ChevronRight, Copy, Ellipsis, FileText, Folder, FolderOpen, FolderPlus, FolderSearch, LibraryBig, Link, Link2Off, PanelLeft, Plus, Search, TriangleAlert, VideoOff, X } from 'lucide-react';
import { TAG_COLORS, commandById, commandLabel, type OrganizeTag } from '@learn/domain';
import { DragPreview } from '../dnd/DragPreview';
import { DEFAULT_TAGS_SELECTOR } from '../organize/viewSettings';
import { t } from '../strings';
import { ChipGroup } from '../tags/ChipGroup';
import { tagColorVar } from '../tags/tagColor';
import { TagChip } from '../tags/TagChip';
import { TagDots } from '../tags/TagDots';
import { selectorMenu } from '../tags/selectorMenu';
import { Button, IconButton, type ButtonVariant, type ForcedState } from '../ui/Button';
import { cx } from '../ui/cx';
import { Icon } from '../ui/Icon';
import { Kbd } from '../ui/Kbd';
import { MENU_SEPARATOR, MenuButton, MenuList, type MenuEntry } from '../ui/MenuButton';
import { NoticeGlyph } from '../ui/Notice';
import { currentPlatform, readWindowParams } from '../ui/platform';
import { SearchField } from '../ui/SearchField';
import { Segmented } from '../ui/Segmented';
import { Spinner } from '../ui/Spinner';
import { ToastActionButton, ToastIcon, ToastLines, Toasts, closeToast, showToast, type ToastData } from '../ui/toasts';
import { TooltipText } from '../ui/Tooltip';

// Sample copy on the board never reaches a user screen, so it stays outside strings/ (except shared words like 닫기).

const STATES: Array<{ name: string; force?: ForcedState[]; disabled?: boolean }> = [
  { name: '기본' },
  { name: '호버', force: ['hover'] },
  { name: '누름', force: ['pressed'] },
  { name: '포커스', force: ['focus'] },
  { name: '비활성', disabled: true },
];
const VARIANTS: ButtonVariant[] = ['primary', 'secondary', 'plain', 'plain-accent', 'plain-danger'];
/** Disabled samples carry a reason like real call sites (I1): aria-disabled, tooltip + description, no layout change. */
const REASON = '열린 자료가 없습니다.';
const noop = () => {};

type ImportId = 'managed' | 'linked';
const IMPORT_MENU: readonly MenuEntry<ImportId>[] = [
  { id: 'managed', label: '파일 가져오기…', accelerator: 'CmdOrCtrl+O' },
  { id: 'linked', label: '외부 파일 연결…', accelerator: 'Alt+CmdOrCtrl+O' },
];

type SortId = 'added' | 'title' | 'progress' | 'ascending' | 'descending';
/** The sort menu of design-spec 7.3: a header, one checked choice per group, a disabled item, a separator. */
function sortMenu(sort: SortId, order: SortId, opts: { activeTitle?: boolean; testIds?: boolean } = {}): readonly MenuEntry<SortId>[] {
  const tid = (id: SortId) => (opts.testIds ? `g3-mi-${id}` : undefined);
  return [
    {
      header: '정렬 기준',
      items: [
        { id: 'added', label: '추가일', checked: sort === 'added', testId: tid('added') },
        { id: 'title', label: '제목', checked: sort === 'title', testId: tid('title'), force: opts.activeTitle ? ['active'] : undefined },
        { id: 'progress', label: '진행', checked: sort === 'progress', isDisabled: true, testId: tid('progress') },
      ],
    },
    MENU_SEPARATOR,
    {
      items: [
        { id: 'ascending', label: '오름차순', checked: order === 'ascending', testId: tid('ascending') },
        { id: 'descending', label: '내림차순', checked: order === 'descending', testId: tid('descending') },
      ],
    },
  ];
}

/** The board's table: the title takes the rest; 추가일 is the sorted column (design-spec 6 표, M4 spec 3.1). */
const G_COLUMNS: ReadonlyArray<{ id: string; label: string; width?: number; end?: true }> = [
  { id: 'title', label: '제목' },
  { id: 'type', label: '종류', width: 88 },
  { id: 'size', label: '크기', width: 80, end: true },
  { id: 'createdAt', label: '추가일', width: 132 },
];
/** Every row state of the library table (design-spec 3.1, 6): its name, the forced state, and whether its file is missing. */
const G_ROWS: ReadonlyArray<readonly [string, string | undefined, boolean]> = [
  ['기본', undefined, false],
  ['줄무늬', 'stripe', false],
  ['호버', 'hover', false],
  ['선택(포커스 없음)', 'selected', false],
  ['선택(포커스)', 'selected focused', false],
  ['키보드 커서', 'cursor', false],
  ['선택(포커스) + 커서', 'selected focused cursor', false],
  ['파일 없음', undefined, true],
];

/** A toast as <Toasts/> draws it, in place: same icon, text, action and (error only) the real close button. */
function StaticToast({ data }: { data: ToastData }) {
  return (
    <div className="toast g-static" data-kind={data.kind}>
      <ToastIcon kind={data.kind} />
      <div className="t-text">
        <div className="t-title">{data.title}</div>
        {(data.lines?.length || data.body) && (
          <div className="t-desc">
            <ToastLines data={data} />
          </div>
        )}
      </div>
      {data.action && <ToastActionButton action={data.action} />}
      {data.kind === 'error' && <IconButton icon={X} label={t.common.close} size="small" />}
    </div>
  );
}

function Part1() {
  return (
    <>
      <section>
        <h2 className="g-title">버튼</h2>
        {VARIANTS.map((v) => (
          <div className="g-row" key={v}>
            <span className="g-label">{v}</span>
            {STATES.map((s) => (
              <Button
                key={s.name}
                variant={v}
                force={s.force}
                isDisabled={s.disabled}
                disabledReason={s.disabled ? REASON : undefined}
                testId={s.disabled ? `g-${v}-disabled` : undefined}
              >
                {v === 'primary' ? '가져오기' : s.name}
              </Button>
            ))}
          </div>
        ))}
        <div className="g-row">
          <span className="g-label">크기·아이콘</span>
          <Button size="small">완료</Button>
          <Button size="large" variant="primary">
            파일 가져오기…
          </Button>
          {/* The registry's name for the platform, as the screens show it (critic T14 fix2 N2): 폴더에서 보기 off macOS. */}
          <Button icon={FolderSearch}>{commandLabel(commandById('item.showInFolder'), currentPlatform())}</Button>
        </div>
        <div className="g-row">
          {/* Disabled with a reason and keyboard-focused: dimmed body, full-strength ring (design-spec 8.3). */}
          <span className="g-label">이유 있는 비활성</span>
          <Button variant="primary" force={['focus']} isDisabled disabledReason={REASON}>
            가져오기
          </Button>
          <Button force={['focus']} isDisabled disabledReason={REASON} testId="g-soft-focus">
            포커스
          </Button>
        </div>
        <div className="g-row">
          <span className="g-label">메뉴 단추</span>
          <MenuButton label="가져오기" icon={Plus} items={IMPORT_MENU} onAction={noop} />
        </div>
      </section>
      <section>
        <h2 className="g-title">아이콘 단추</h2>
        <div className="g-row">
          {[...STATES, { name: '켜짐', force: ['on'] as ForcedState[] }].map((s) => (
            <IconButton
              key={s.name}
              icon={PanelLeft}
              label={`사이드바 ${s.name}`}
              force={s.force}
              isDisabled={s.disabled}
              disabledReason={s.disabled ? REASON : undefined}
              testId={s.disabled ? 'g-icon-disabled' : undefined}
            />
          ))}
          <IconButton icon={PanelLeft} label="사이드바 비활성 포커스" force={['focus']} isDisabled disabledReason={REASON} testId="g-soft-focus-icon" />
        </div>
        <h2 className="g-title">필드·실행기·키캡</h2>
        <div className="g-row">
          <span className="field launcher g-field">
            <Icon icon={Search} size="sm" />
            <span className="placeholder">검색 및 명령</span>
            <Kbd accelerator="CmdOrCtrl+K" />
          </span>
          <span className="field launcher g-field" data-force="focus">
            <Icon icon={Search} size="sm" />
            <span className="placeholder">검색 및 명령</span>
            <Kbd accelerator="CmdOrCtrl+K" />
          </span>
        </div>
        <div className="g-row">
          <SearchField aria-label="빠른 검색" placeholder="제목, 저자, 태그 검색" className="g-field" />
          <SearchField aria-label="빠른 검색" defaultValue="신호" className="g-field" force={['focus']} />
        </div>
        <div className="g-row">
          <SearchField aria-label="태그 필터" placeholder="태그 필터" size="small" className="g-field-small" />
        </div>
        <div className="g-row">
          <Kbd accelerator="Alt+CmdOrCtrl+O" />
          <Kbd accelerator="Ctrl+Cmd+S" />
          <Kbd accelerator="CmdOrCtrl+/" />
          {/* As the screens draw them (critic T14-n4): the platform's spelling through acceleratorKeys, ↑ ↓ as alternatives. */}
          <Kbd keys={['↑', '↓']} alternatives />
          <Kbd accelerator="Enter" />
          <Kbd accelerator="Escape" />
        </div>
      </section>
      <section>
        <h2 className="g-title">세그먼트</h2>
        {([undefined, ['focus'] as ForcedState[]] as const).map((force, i) => (
          <div className="g-row" key={i}>
            <Segmented
              aria-label="밀도"
              value="regular"
              onChange={noop}
              force={force}
              options={[
                { value: 'compact', label: '촘촘하게' },
                { value: 'regular', label: '보통' },
                { value: 'comfortable', label: '여유 있게' },
              ]}
            />
          </div>
        ))}
        <div className="g-row">
          <Segmented
            aria-label="글자 크기"
            value="13"
            onChange={noop}
            isDisabled
            options={[
              { value: '12', label: '작게' },
              { value: '13', label: '기본' },
              { value: '14', label: '크게' },
              { value: '15', label: '아주 크게' },
            ]}
          />
        </div>
      </section>
      <section>
        <h2 className="g-title">웹 팝업 메뉴</h2>
        <div className="g-row g-top">
          <MenuList aria-label="정렬" entries={sortMenu('added', 'descending', { activeTitle: true })} onAction={noop} />
          <MenuList aria-label="가져오기" entries={IMPORT_MENU} onAction={noop} />
        </div>
      </section>
    </>
  );
}

function Part2() {
  return (
    <>
      <section>
        <h2 className="g-title">토스트·스피너·툴팁</h2>
        <StaticToast data={{ kind: 'success', title: '자료 3개를 가져왔습니다' }} />
        <StaticToast data={{ kind: 'error', title: '파일 1개를 가져오지 못했습니다', body: 'notes.txt: 지원하지 않는 형식입니다.' }} />
        <StaticToast data={{ kind: 'success', title: '사본을 저장했습니다', action: { label: commandLabel(commandById('item.showInFolder'), currentPlatform()), onAction: noop } }} />
        <StaticToast data={{ kind: 'busy', title: '여는 중…', lines: ['분자생물학 6장 · 신호 전달'] }} />
        <div className="g-row">
          <Spinner />
          <span className="tooltip">
            <TooltipText label="사이드바 가리기" accelerator="Ctrl+Cmd+S" />
          </span>
        </div>
      </section>
      <section>
        <h2 className="g-title">안내 타일</h2>
        {/* The three meanings of the 56 px tile, each captioned in footnote (critic T14-n4: title2 captions ran together). */}
        <div className="g-row g-notices">
          {(
            [
              ['neutral', VideoOff, '중립 · 재생 불가'],
              ['warning', Link2Off, '주의 · 원본 없음'],
              ['accent', LibraryBig, '강조 · 빈 라이브러리'],
            ] as const
          ).map(([tone, icon, caption]) => (
            <figure className="notice g-notice" key={tone}>
              <NoticeGlyph tone={tone} icon={icon} />
              <figcaption>{caption}</figcaption>
            </figure>
          ))}
        </div>
      </section>
      <section>
        <h2 className="g-title">사이드바 행</h2>
        <div className="g-list g-cols nav-list">
          {(
            [
              ['기본'],
              ['호버', 'hover'],
              ['선택(포커스 없음)', 'selected'],
              ['선택(포커스)', 'selected focused'],
              ['키보드 커서', 'cursor'],
              ['선택(포커스) + 커서: 링 없음', 'selected focused cursor'],
              ['드롭 대상', 'drop'],
            ] as const
          ).map(([name, force]) => (
            <div key={name} className="nav-row" data-force={force}>
              <Icon icon={Folder} />
              <span className="label ellipsis">{name}</span>
              <span className="count num">12</span>
            </div>
          ))}
          {/* The tree's rows (design-spec 6 트리): the 16 px gutter on every row with the 12 px chevron in it, 16 px per level, the name being typed. */}
          <div className="nav-row" data-testid="g-row-closed">
            <span className="disclosure">
              <Icon icon={ChevronRight} size="xs" />
            </span>
            <Icon icon={Folder} />
            <span className="label ellipsis">펼침 칸: 접힘</span>
            <span className="count num">48</span>
          </div>
          <div className="nav-row">
            <span className="disclosure">
              <Icon icon={ChevronDown} size="xs" />
            </span>
            <Icon icon={FolderOpen} />
            <span className="label ellipsis">펼침 칸: 펼침</span>
            <span className="count num">14</span>
          </div>
          <div className="nav-row" style={{ '--indent': 1 } as CSSProperties}>
            <Icon icon={Folder} />
            <span className="label ellipsis">들여쓴 행</span>
            <span className="count num">9</span>
          </div>
          <div className="nav-row" style={{ '--indent': 1 } as CSSProperties} data-force="selected">
            <Icon icon={Folder} />
            <input className="name-field" defaultValue={'새\u00a0컬렉션'} readOnly aria-label="이름 칸" data-testid="g-name-field" />
          </div>
        </div>
      </section>
      <section>
        <h2 className="g-title">표 행</h2>
        <div className="g-table">
          <div className="table-head">
            {G_COLUMNS.map((c, i) => (
              <div
                key={c.id}
                className={cx('th', c.end && 'end', i === 0 && 'is-first', i === G_COLUMNS.length - 1 && 'is-last')}
                style={c.width ? { width: c.width } : undefined}
                data-force={c.id === 'createdAt' ? 'sorted' : undefined}
              >
                <div className="th-sort">
                  <span className="ellipsis">{c.label}</span>
                  {c.id === 'createdAt' && <Icon icon={ChevronDown} size="xs" />}
                </div>
              </div>
            ))}
          </div>
          {G_ROWS.map(([name, force, missing]) => (
            <div key={name} className="table-row" data-force={force} data-missing={missing || undefined}>
              <div className="td is-first" data-col="title">
                <Icon icon={FileText} />
                <span className="item-title ellipsis">{name} · 분자생물학 6장</span>
                {missing ? (
                  <span className="inline-flag c-warning">
                    <Icon icon={TriangleAlert} size="sm" />
                    파일 없음
                  </span>
                ) : (
                  <span className="linked-mark c-tertiary" title="외부 파일 연결">
                    <Icon icon={Link} size="sm" />
                  </span>
                )}
              </div>
              <div className="td" data-col="type" style={{ width: 88 }}>
                <span className="ellipsis">PDF</span>
              </div>
              <div className="td end num" data-col="size" style={{ width: 80 }}>
                <span className="ellipsis">4.2 MB</span>
              </div>
              <div className="td num is-last" data-col="createdAt" style={{ width: 132 }}>
                <span className="ellipsis">2026. 10. 20.</span>
              </div>
            </div>
          ))}
        </div>
        <div className="g-row">
          <Icon icon={Copy} />
        </div>
      </section>
    </>
  );
}

/** Interactive fixture for tests/e2e/components.spec.ts (not part of the visual tour). */
function Part3() {
  const [presses, setPresses] = useState(0);
  const [beforePresses, setBeforePresses] = useState(0);
  const [last, setLast] = useState('—');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [sort, setSort] = useState<SortId>('added');
  const [order, setOrder] = useState<SortId>('descending');
  const [density, setDensity] = useState<'compact' | 'regular' | 'comfortable'>('regular');
  const press = () => setPresses((n) => n + 1);
  const choose = (id: SortId) => {
    setLast(id);
    if (id === 'ascending' || id === 'descending') setOrder(id);
    else setSort(id);
  };
  return (
    <>
      <section>
        <h2 className="g-title">비활성 이유</h2>
        <div className="g-row">
          <Button testId="g3-before" onPress={() => setBeforePresses((n) => n + 1)}>
            확인
          </Button>
          <Button testId="g3-soft" isDisabled disabledReason={REASON} onPress={press}>
            내보내기
          </Button>
          <IconButton testId="g3-soft-icon" icon={PanelLeft} label="사이드바" accelerator="Ctrl+Cmd+S" isDisabled disabledReason={REASON} onPress={press} />
          <MenuButton
            testId="g3-soft-menu"
            label="정렬"
            items={sortMenu(sort, order)}
            onAction={(id) => {
              press();
              setLast(id);
            }}
            isDisabled
            disabledReason={REASON}
          />
        </div>
        <div className="g-row">
          <span className="g-label">누름(비활성 · 확인)</span>
          <output data-testid="g3-presses">{presses}</output>
          <output data-testid="g3-before-presses">{beforePresses}</output>
        </div>
      </section>
      <section>
        <h2 className="g-title">메뉴 단추</h2>
        <div className="g-row">
          <MenuButton testId="g3-menu" label="정렬" items={sortMenu(sort, order, { testIds: true })} onAction={choose} />
          <output data-testid="g3-last">{last}</output>
        </div>
      </section>
      <section>
        <h2 className="g-title">툴팁</h2>
        <div className="g-row">
          <Button testId="g3-tip-before">앞</Button>
          <IconButton testId="g3-tip" icon={Bookmark} label="책갈피" accelerator="CmdOrCtrl+B" />
          {/* A name and a reason long enough to wrap: its first row is the name beside the reason's first line (the hug measures a row's full extent). */}
          <IconButton testId="g3-tip-long" icon={Bookmark} label="책갈피 추가" isDisabled disabledReason="열린 자료가 없어서 책갈피를 추가할 수 없습니다. 자료를 먼저 열어 주세요 그리고 다시 시도하세요." onPress={noop} />
        </div>
      </section>
      <section>
        <h2 className="g-title">세그먼트</h2>
        <div className="g-row">
          <Segmented<typeof density>
            aria-label="밀도"
            value={density}
            onChange={setDensity}
            options={[
              { value: 'compact', label: '촘촘하게' },
              { value: 'regular', label: '보통' },
              { value: 'comfortable', label: '여유 있게' },
            ]}
          />
          <output data-testid="g3-seg-value">{density}</output>
        </div>
      </section>
      <section>
        <h2 className="g-title">검색 필드</h2>
        <div className="g-row">
          <SearchField aria-label="검색" defaultValue="신호" className="g-field" testId="g3-search" />
        </div>
      </section>
      <section>
        <h2 className="g-title">토스트</h2>
        <div className="g-row">
          <Button testId="g3-toast-success" onPress={() => showToast({ kind: 'success', title: '자료 3개를 가져왔습니다', testId: 'toast-success' })}>
            성공 토스트
          </Button>
          <Button
            testId="g3-toast-error"
            onPress={() => showToast({ kind: 'error', title: '파일 1개를 가져오지 못했습니다', body: 'notes.txt: 지원하지 않는 형식입니다.', testId: 'toast-error' })}
          >
            오류 토스트
          </Button>
          <Button testId="g3-toast-error-title" onPress={() => showToast({ kind: 'error', title: '필기를 저장하지 못했습니다', testId: 'toast-error-title' })}>
            제목만 있는 오류 토스트
          </Button>
          <Button
            testId="g3-toast-action"
            onPress={() =>
              showToast({ kind: 'success', title: '사본을 저장했습니다', testId: 'toast-action', action: { label: commandLabel(commandById('item.showInFolder'), currentPlatform()), testId: 'toast-action-button', onAction: () => setLast('reveal') } })
            }
          >
            동작 있는 토스트
          </Button>
          <Button testId="g3-toast-busy" onPress={() => setBusyKey(showToast({ kind: 'busy', title: '여는 중…', lines: ['분자생물학 6장 · 신호 전달'], testId: 'toast-busy' }))}>
            바쁨 토스트
          </Button>
          <Button testId="g3-toast-busy-close" onPress={() => busyKey !== null && closeToast(busyKey)}>
            바쁨 토스트 닫기
          </Button>
        </div>
      </section>
      <Toasts />
    </>
  );
}

const sample = (name: string, position: number | null = null): OrganizeTag => ({
  id: `g-${name}`,
  name,
  color: position === null ? null : TAG_COLORS[position - 1]!.id,
  position,
});
const G_TAGS = [sample('중요', 1), sample('시험 범위', 2)];

/**
 * Tag chips and colour dots (design-spec 4, 6 태그 칩·색 점; mockup components part 1 and 3): every state of the chip, the eight
 * colours, the table's dots on a plain row and on the accent row, and the selector as the sidebar draws it.
 */
function Part4() {
  const plain = sample('수용체');
  const row = (label: string, ...chips: ReactNode[]) => (
    <div className="g-row">
      <span className="g-label">{label}</span>
      {chips}
    </div>
  );
  return (
    <>
      <section>
        <h2 className="g-title">태그 칩</h2>
        <div className="g-stack" data-testid="g-chips">
          {row('기본', <TagChip key="a" tag={plain} role="filter" />)}
          {row('호버', <TagChip key="a" tag={plain} role="filter" force={['hover']} />)}
          {row('포커스', <TagChip key="a" tag={plain} role="filter" force={['focus']} />)}
          {row('선택(필터)', <TagChip key="a" tag={sample('시험 범위')} role="filter" on />)}
          {row('흐린(현재 보기에 없음)', <TagChip key="a" tag={sample('회귀분석')} role="filter" dim />)}
          {row('선택 + 흐림', <TagChip key="a" tag={sample('회귀분석')} role="filter" on dim />, <TagChip key="b" tag={sample('회귀분석')} role="filter" on dim force={['hover']} />)}
          {row('붙은 칩 · 기본 (× 자리 비워 둠)', <TagChip key="a" tag={plain} role="assigned" />, <TagChip key="b" tag={sample('중요', 1)} role="assigned" />)}
          {row('붙은 칩 · 호버', <TagChip key="a" tag={plain} role="assigned" force={['hover']} />, <TagChip key="b" tag={sample('중요', 1)} role="assigned" force={['focus']} />)}
          {row(
            '긴 이름(160 박스)',
            <div key="a" className="g-box">
              <TagChip tag={sample('아주 긴 태그 이름이 칩 한 개의 폭을 넘어가는 경우')} role="filter" />
            </div>,
          )}
          {row(
            '이름 칸',
            <span key="a" className="chip is-editing">
              <input className="chip-input" defaultValue="수용체" readOnly aria-label="이름 칸" />
            </span>,
          )}
        </div>
      </section>
      <section>
        <h2 className="g-title">태그 8색</h2>
        <div className="g-swatches" data-testid="g-swatches">
          {TAG_COLORS.map((c, i) => (
            <span key={c.id} className="g-swatch">
              <i style={{ background: tagColorVar(i + 1) }} />
              <span>
                {i + 1} · {c.label}
              </span>
              <code>--tag-{i + 1}</code>
            </span>
          ))}
        </div>
        <div className="g-row">
          <ChipGroup label="색 태그" className="g-chipgroup">
            {TAG_COLORS.map((c, i) => (
              <TagChip key={c.id} tag={sample(`${i + 1} ${c.label}`, i + 1)} role="filter" />
            ))}
          </ChipGroup>
        </div>
      </section>
      <section>
        <h2 className="g-title">표의 색 점</h2>
        <div className="g-table" data-testid="g-dots">
          {(
            [
              ['기본', undefined],
              ['선택(포커스)', 'selected focused'],
            ] as const
          ).map(([name, force]) => (
            <div key={name} className="table-row" data-force={force}>
              <div className="td is-first" data-col="title">
                <Icon icon={FileText} />
                <span className="item-title ellipsis">{name} · 분자생물학 6장</span>
                <span className="linked-mark c-tertiary">
                  <Icon icon={Link} size="sm" />
                </span>
                <TagDots tags={G_TAGS} />
              </div>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h2 className="g-title">태그 선택기</h2>
        <div className="g-list tag-board">
          <div className="tag-selector" data-testid="g-selector">
            <div className="head">
              <span>태그</span>
              <span className="spacer" />
              <IconButton icon={Ellipsis} label="태그 표시" size="small" />
            </div>
            <ChipGroup label="태그 목록" className="tag-cloud">
              {[sample('중요', 1), sample('시험 범위', 2), sample('수용체'), sample('G 단백질')].map((tag) => (
                <TagChip key={tag.id} tag={tag} role="filter" on={tag.name === '수용체'} />
              ))}
              <TagChip tag={sample('회귀분석')} role="filter" dim />
            </ChipGroup>
            <SearchField aria-label="태그 필터" placeholder="태그 필터" size="small" className="tag-field" />
          </div>
        </div>
        <div className="g-row g-top">
          <MenuList aria-label="태그 표시" entries={selectorMenu(DEFAULT_TAGS_SELECTOR, 2)} onAction={noop} />
        </div>
      </section>
    </>
  );
}

/**
 * Drag and drop at rest (M5 spec 8; part=5): the image of a row drag (one row; several; a long title cut at 240), and the
 * drop target of a tree row, the 컬렉션 heading and a table row (design-spec 6 트리; mockup components part 1 "드롭 대상").
 */
function Part5() {
  return (
    <>
      <section>
        <h2 className="g-title">끌기 미리보기</h2>
        <div className="g-row g-previews">
          <DragPreview title="분자생물학 6장 · 신호 전달" type="pdf" count={1} />
          <DragPreview title="분자생물학 6장 · 신호 전달" type="pdf" count={3} />
          <DragPreview title="Signal Transduction in Eukaryotic Cells — lecture notes for the whole spring term" type="video" count={12} />
        </div>
      </section>
      <section>
        <h2 className="g-title">드롭 대상 · 트리</h2>
        <div className="g-list nav-list">
          <div className="nav-row">
            <Icon icon={Folder} />
            <span className="label ellipsis">기본</span>
            <span className="count num">12</span>
          </div>
          <div className="nav-row" data-force="drop" data-testid="g-drop-row">
            <Icon icon={Folder} />
            <span className="label ellipsis">드롭 대상</span>
            <span className="count num">12</span>
          </div>
          <div className="section-label">
            <div className="heading-drop" data-force="drop" data-testid="g-drop-heading">
              <span className="heading-label">컬렉션</span>
              <span className="spacer" />
              <IconButton icon={FolderPlus} size="small" label={t.organize.sidebar.newTip} />
            </div>
          </div>
        </div>
      </section>
      <section>
        <h2 className="g-title">드롭 대상 · 표 행</h2>
        <div className="g-table">
          <div className="table-head">
            {G_COLUMNS.map((c, i) => (
              <div key={c.id} className={cx('th', c.end && 'end', i === 0 && 'is-first', i === G_COLUMNS.length - 1 && 'is-last')} style={c.width ? { width: c.width } : undefined}>
                <div className="th-sort">
                  <span className="ellipsis">{c.label}</span>
                </div>
              </div>
            ))}
          </div>
          {([['기본', undefined], ['드롭 대상', 'drop']] as const).map(([name, force]) => (
            <div key={name} className="table-row" data-force={force} data-testid={force ? 'g-drop-table-row' : undefined}>
              <div className="td is-first" data-col="title">
                <Icon icon={FileText} />
                <span className="item-title ellipsis">{name} · 분자생물학 6장</span>
              </div>
              <div className="td" data-col="type" style={{ width: 88 }}>
                <span className="ellipsis">PDF</span>
              </div>
              <div className="td end num" data-col="size" style={{ width: 80 }}>
                <span className="ellipsis">4.2 MB</span>
              </div>
              <div className="td num is-last" data-col="createdAt" style={{ width: 132 }}>
                <span className="ellipsis">2026. 10. 20.</span>
              </div>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

const PARTS = { 1: Part1, 2: Part2, 3: Part3, 4: Part4, 5: Part5 } as const;

/**
 * Component state board (design-spec 10.8): learn://app/index.html?window=gallery&part=1|2 for the visual tour,
 * part=3 for behaviour tests, part=4 for the tags. Opened only by tests.
 */
export function Gallery() {
  const Part = PARTS[readWindowParams(location.search).part];
  return (
    <div className="gallery" data-testid="gallery">
      <Part />
    </div>
  );
}
