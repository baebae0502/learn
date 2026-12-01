import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Captions, MessageCircleQuestion, TextQuote, X } from 'lucide-react';
import { Button as AriaButton } from 'react-aria-components';
import type { MaterialKey } from '@learn/domain';
import { t } from '../strings';
import { cx } from '../ui/cx';
import { Icon } from '../ui/Icon';
import { Tooltip } from '../ui/Tooltip';
import { basketStore, type BasketKey, type BasketPassage } from './basketStore';
import { chipLabel, chipTipParts } from './passageText';
import { MaterialBadge } from './MaterialBadge';
import { PassageQuestion } from './PassageQuestion';

const words = t.tutor.passage;

/** Spec 3.7: the panel's width, and the gutter the panel's column keeps; the composer's own left padding. */
const PANEL_WIDTH = 320;
const PANEL_GUTTER = 16;
const COMPOSER_PAD = 12;
/** Spec 3.7: four rows of 22 and three gaps of 4. */
const MAX_HEIGHT = 100 + 12; // local: spec 3.7's 100, and the area's 6 px of room above and below

/** Whether the chip area has more to scroll to below what shows (the fade at its foot is drawn only then). */
function useScrollState(chips: React.RefObject<HTMLDivElement | null>, deps: unknown): { scrolls: boolean; more: boolean } {
  const [state, setState] = useState({ scrolls: false, more: false });
  const measure = () => {
    const el = chips.current;
    if (el === null) return;
    const scrolls = el.scrollHeight > el.clientHeight + 1;
    const more = scrolls && el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    setState((s) => (s.scrolls === scrolls && s.more === more ? s : { scrolls, more }));
  };
  useLayoutEffect(measure, [deps]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = chips.current;
    if (el === null) return;
    el.addEventListener('scroll', measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', measure);
      observer.disconnect();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

/** One chip of the row (spec 3.7): number mark (when there are several), kind mark, question mark, label, × — the body is a button that opens the question panel. */
function PassageChip({ passage, n, numbered, badge, durationMs, held, noPanel, open, onToggle, onRemove, bodyRef }: {
  passage: BasketPassage;
  n: number;
  numbered: boolean;
  /** The letter of the passage's material, in a session that has had several. */
  badge: MaterialKey | null;
  durationMs: number;
  held: boolean;
  noPanel: boolean;
  open: boolean;
  onToggle(): void;
  onRemove(): void;
  bodyRef(el: HTMLElement | null): void;
}) {
  const chip = useRef<HTMLDivElement>(null);
  const describedBy = useId();
  const removeDescribedBy = useId();
  const tip = chipTipParts(passage, durationMs);
  const label = chipLabel(passage, durationMs);
  return (
    <div
      ref={chip}
      role="listitem"
      className={cx('tutor-attach', 'passage-chip', held && 'is-held', open && 'is-open')}
      data-testid="passage-chip"
      data-kind={passage.kind}
      data-n={n}
      data-passage-id={passage.id}
      data-asked={passage.question === null ? undefined : ''}
      data-held={held ? '' : undefined}
      data-page={passage.kind === 'text' ? passage.sel.pageIndex + 1 : undefined}
      data-multipage={passage.kind === 'text' && passage.sel.multipage ? '' : undefined}
      data-long={passage.kind === 'text' && passage.sel.long ? '' : undefined}
      data-at-ms={passage.kind === 'frame' ? passage.frame.atMs : undefined}
      data-from={passage.kind === 'cues' ? passage.fromCue : undefined}
      data-clock={passage.kind === 'frame' ? passage.frame.clock : undefined}
    >
      <Tooltip label={tip.label} note={tip.note} placement="top" anchorRef={chip} isDisabled={open} wrap>
        <AriaButton
          ref={bodyRef}
          className="attach-label passage-body"
          aria-describedby={describedBy}
          aria-expanded={open}
          aria-disabled={noPanel ? true : undefined}
          onPress={() => {
            if (!noPanel) onToggle();
          }}
          data-testid="passage-chip-body"
        >
          {numbered && (
            <span className="passage-num" aria-hidden="true" data-testid="passage-num">
              {n}
            </span>
          )}
          {passage.kind === 'frame' ? (
            <img className="thumb" src={passage.frame.url} alt="" draggable={false} data-testid="passage-thumb" />
          ) : passage.kind === 'region' ? (
            <img className="thumb is-region" src={passage.region.url} alt="" draggable={false} data-testid="passage-thumb" />
          ) : (
            <Icon icon={passage.kind === 'cues' ? Captions : TextQuote} size="sm" />
          )}
          {passage.question !== null && <Icon icon={MessageCircleQuestion} size="xs" className="q-ic" />}
          {badge !== null && <MaterialBadge k={badge} />}
          <span className="lbl">{label}</span>
        </AriaButton>
      </Tooltip>
      <Tooltip label={words.remove[passage.kind]} note={tip.note} placement="top end" anchorRef={chip} isDisabled={held}>
        <AriaButton className="x" aria-label={words.remove[passage.kind]} aria-describedby={removeDescribedBy} isDisabled={held} onPress={onRemove} data-testid="passage-remove">
          <Icon icon={X} size="xs" />
        </AriaButton>
      </Tooltip>
      <span id={removeDescribedBy} hidden>
        {tip.note === undefined ? tip.label : `${tip.label} ${tip.note}`}
      </span>
      <span id={describedBy} hidden>
        {noPanel ? words.panelReceiving : words.bodyDescription}
      </span>
    </div>
  );
}

/**
 * The passages of the next question, over the composer's text area (spec 3.7; approved mockup ①): one chip each, 22 high, in the order they
 * were attached, wrapping onto four rows and then scrolling inside — a list named "질문에 붙인 것", reached by key when it scrolls. A chip's
 * body opens that passage's question panel above it; × takes the passage off. `held`: the question waits for another answer or is on its
 * way (or an answer comes) — the chips are part of it, read only, and no panel opens (spec 8.4).
 */
export function PassageChips({ basketKey, passages, durationMs, materials, held, receiving, onRemoved }: { basketKey: BasketKey; passages: readonly BasketPassage[]; durationMs: number; materials?: { multi: boolean; keyOf(itemId: string): MaterialKey | null; lengthOf(itemId: string): number }; held: boolean; receiving: boolean; onRemoved(): void }) {
  const chips = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const bodies = useRef(new Map<string, HTMLElement>());
  const [openId, setOpenId] = useState<string | null>(null);
  const saveRef = useRef<(() => void) | null>(null);
  const [place, setPlace] = useState<{ bottom: number; left: number; width: number } | null>(null);
  const { scrolls, more } = useScrollState(chips, passages);
  const open = passages.find((p) => p.id === openId) ?? null;
  // A passage that goes (×, sent, the session changed) takes its open panel with it; so does a hold, which the panel cannot be written in.
  useEffect(() => {
    if (openId !== null && (open === null || held || receiving)) setOpenId(null);
  }, [openId, open, held, receiving]);
  // The panel stands over its own chip: the chip is brought into view first, then the panel's foot is put 4 above the chip's top and its
  // left edge on the chip's, kept inside the composer's left edge and the panel's 16 gutter (spec 3.7). It follows a re-wrap or a resize.
  const openId_ = open?.id ?? null;
  useLayoutEffect(() => {
    if (openId_ === null) {
      setPlace(null);
      return;
    }
    const area = chips.current;
    const box = wrap.current;
    if (area === null || box === null) return;
    area.querySelector<HTMLElement>(`[data-passage-id="${openId_}"]`)?.scrollIntoView({ block: 'nearest' });
    const measure = () => {
      const chip = area.querySelector<HTMLElement>(`[data-passage-id="${openId_}"]`);
      if (chip === null) return;
      const pane = box.closest('[data-pane="inspector"]')?.getBoundingClientRect() ?? null;
      const from = box.getBoundingClientRect();
      const width = Math.min(PANEL_WIDTH, (pane?.width ?? PANEL_WIDTH + PANEL_GUTTER * 2) - PANEL_GUTTER * 2);
      const composerLeft = -COMPOSER_PAD;
      const farthest = pane === null ? Number.POSITIVE_INFINITY : pane.right - from.left - PANEL_GUTTER - width;
      const left = Math.max(composerLeft, Math.min(chip.offsetLeft - area.scrollLeft, farthest));
      const bottom = box.clientHeight - (chip.offsetTop - area.scrollTop) + 4;
      setPlace((p) => (p !== null && p.bottom === bottom && p.left === left && p.width === width ? p : { bottom, left, width }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(area);
    return () => observer.disconnect();
  }, [openId_]);
  const numbered = passages.length > 1;
  const close = (focusChip: boolean) => {
    const id = openId;
    setOpenId(null);
    if (focusChip && id !== null) requestAnimationFrame(() => bodies.current.get(id)?.focus());
  };
  return (
    <div ref={wrap} className="passage-chips-wrap" data-testid="passage-chips-wrap">
      <div
        ref={chips}
        className={cx('passage-chips', more && 'is-scrolls')}
        role="list"
        aria-label={words.area}
        tabIndex={scrolls ? 0 : undefined}
        style={{ maxHeight: MAX_HEIGHT }}
        data-testid="passage-chips"
      >
        {passages.map((p, i) => (
          <PassageChip
            key={p.id}
            passage={p}
            n={i + 1}
            numbered={numbered}
            badge={materials?.multi ? materials.keyOf(p.itemId) : null}
            durationMs={materials?.multi ? materials.lengthOf(p.itemId) : durationMs}
            held={held}
            noPanel={held || receiving}
            open={p.id === openId}
            onToggle={() => (p.id === openId ? saveRef.current?.() : setOpenId(p.id))}
            onRemove={() => {
              basketStore.getState().remove(basketKey, p.id);
              onRemoved();
            }}
            bodyRef={(el) => {
              if (el === null) bodies.current.delete(p.id);
              else bodies.current.set(p.id, el);
            }}
          />
        ))}
      </div>
      {open !== null && place !== null && (
        <PassageQuestion
          key={open.id}
          n={numbered ? passages.indexOf(open) + 1 : null}
          passage={open}
          durationMs={materials?.multi ? materials.lengthOf(open.itemId) : durationMs}
          style={{ bottom: place.bottom, left: place.left, width: place.width }}
          saveRef={saveRef}
          onSave={(question) => basketStore.getState().setQuestion(basketKey, open.id, question)}
          onClose={close}
        />
      )}
    </div>
  );
}
