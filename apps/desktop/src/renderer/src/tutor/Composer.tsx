import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { ArrowUp, AtSign, CircleAlert, CircleStop, ImagePlus, Scan } from 'lucide-react';
import { Button as AriaButton } from 'react-aria-components';
import { TUTOR_LIMITS } from '@learn/domain';
import { api } from '../api';
import { useCommands } from '../commands/CommandProvider';
import { t } from '../strings';
import { Button, SoftDisabled } from '../ui/Button';
import { cx } from '../ui/cx';
import { useDisabledReason, withoutPresses } from '../ui/disabledReason';
import { Icon } from '../ui/Icon';
import { isComposingKey } from '../ui/ime';
import { Spinner } from '../ui/Spinner';
import { Tooltip } from '../ui/Tooltip';
import { useReader } from '../viewers/pdf/readerStore';
import { useReaderScope } from '../viewers/readerScope';
import { AgentMenu } from './AgentMenu';
import { statusFits } from './agentFit';
import { MaterialPicker } from './MaterialPicker';
import { MaterialsRow } from './MaterialsRow';
import { composerKey, frameOffReason } from './composerKeys';
import { useBasket } from './basketStore';
import { useDurationMs, useItemKind } from './material';
import { PassageChips } from './PassageChips';
import { draftKey, useTutorTab } from './tutorStore';
import { useMaterialPicker, useMaterialRowActions } from './useMaterialPicker';
import { useSessionMaterials } from './useSessionMaterials';
import { useAgents } from './useAgents';
import { useQuestionOnTheWay, useSend } from './useSend';
import { useAnswerComing } from './useSessionThread';
import { useAttachSelection } from './watchSelections';

const { composer: words, agents, frame: frameWords, passage: passageWords, region: regionWords, material: materialWords } = t.tutor;

/**
 * 보내기 and 중지 are one button, one stop of the Tab order (spec 8.11): it changes its face and its press when an answer starts or ends,
 * so a focus on it stays on it. 보내기 is the accent square with its arrow, named 보내기, its tooltip "보내기 ↩" — or, off, the reason
 * (still focusable). 중지 is the plain button with its 14 px glyph and its word, its tooltip "중지 esc".
 */
/**
 * Whether the status of the moment ("답하는 중…") fits whole in the composer's foot (design-spec 6 튜터 입력창): measured in the running window (the
 * real font and 글자 크기) against the foot's other items at their full widths — the agent button's too, which the foot would squeeze under it —, on
 * every change of the foot, of its items and of the fonts. A status that does not fit steps aside whole (`data-fit="off"`, out of sight and still
 * measured); the placeholder "답을 받는 중입니다", 중지 and the streaming caret say the same. Not measured while there is no status.
 */
function useStatusFit(status: RefObject<HTMLElement | null>, active: boolean): boolean {
  const [fits, setFits] = useState(true);
  const shown = useRef(true);
  useLayoutEffect(() => {
    const el = status.current;
    const foot = el?.parentElement;
    if (!active || !el || !foot) {
      shown.current = true;
      setFits(true);
      return;
    }
    const measure = () => {
      const others = [...foot.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c !== el && getComputedStyle(c).display !== 'none' && getComputedStyle(c).position !== 'absolute');
      // A squeezed item's full width is its content's (scrollWidth) and its border; a spacer counts 0, as it grows into what the others leave.
      const full = (c: HTMLElement) => (c.classList.contains('spacer') ? 0 : Math.max(c.offsetWidth, c.scrollWidth + c.offsetWidth - c.clientWidth));
      const gap = parseFloat(getComputedStyle(foot).columnGap) || 0;
      const next = statusFits({ footWidth: foot.clientWidth, otherWidths: others.map(full), gap, statusWidth: Math.max(el.offsetWidth, el.scrollWidth), shown: shown.current });
      if (next !== shown.current) {
        shown.current = next;
        setFits(next);
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    const watch = () => {
      ro.disconnect();
      ro.observe(foot);
      for (const c of foot.children) ro.observe(c);
    };
    watch();
    const mo = new MutationObserver(() => {
      watch();
      measure();
    });
    mo.observe(foot, { childList: true });
    void document.fonts?.ready.then(measure);
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [status, active]);
  return fits;
}

function SendStopButton({ streaming, onSend, onStop, reason }: { streaming: boolean; onSend(): void; onStop(): void; reason: string | null }) {
  const off = !streaming && reason !== null;
  const disabled = useDisabledReason(off, off ? reason : undefined);
  return (
    <>
      <Tooltip label={streaming ? words.stop : words.send} accelerator={streaming ? 'Escape' : 'Enter'} reason={off ? reason : undefined}>
        <SoftDisabled>
          <AriaButton
            {...withoutPresses({ onPress: streaming ? onStop : onSend }, disabled.soft)}
            {...disabled.controlProps}
            aria-label={streaming ? undefined : words.send}
            className={cx('btn', streaming ? 'btn-secondary has-icon tutor-stop' : 'btn-primary tutor-send')}
            data-testid={streaming ? 'tutor-stop' : 'tutor-send'}
          >
            <Icon icon={streaming ? CircleStop : ArrowUp} size={streaming ? 'sm' : 'md'} />
            {streaming && words.stop}
          </AriaButton>
        </SoftDisabled>
      </Tooltip>
      {disabled.description}
    </>
  );
}

/**
 * 자료 더하기 @, the first button of the foot (spec 5.1; approved mockup ③ .add-material): `at-sign`, named 자료 더하기 @. It runs the registry's
 * command, which puts an @ at the caret and opens the picker, so the button, the palette and typing @ are one path. Off while the item opens
 * or an answer comes, with its reason after the name (still focusable).
 */
function AddMaterialButton({ reason }: { reason: string | null }) {
  const { run } = useCommands();
  const off = reason !== null;
  const disabled = useDisabledReason(off, off ? reason : undefined);
  return (
    <>
      <Tooltip label={materialWords.buttonName} keys="@" reason={off ? reason : undefined} placement="top">
        <AriaButton
          {...withoutPresses({ onPress: () => run('tutor.addMaterial') }, disabled.soft)}
          {...disabled.controlProps}
          aria-label={materialWords.button}
          className="icon-btn"
          data-testid="add-material"
        >
          <Icon icon={AtSign} size="md" />
        </AriaButton>
      </Tooltip>
      {disabled.description}
    </>
  );
}

/**
 * 지금 화면 붙이기, the first button of the foot (spec 9.1; approved mockup .attach-frame): an icon button named 지금 화면 붙이기 whose tooltip
 * adds ⇧⌘A. While the video opens or an answer comes it is off with its reason after the name (still focusable), which its description
 * reads in full. It runs the registry's command, so the button and the menu are one path.
 */
function AttachFrameButton({ reason }: { reason: string | null }) {
  const { run } = useCommands();
  const off = reason !== null;
  const disabled = useDisabledReason(off, off ? frameWords.off(reason) : undefined);
  return (
    <>
      <Tooltip label={frameWords.button} accelerator="Shift+CmdOrCtrl+A" reason={off ? reason : undefined} placement="top">
        <AriaButton
          {...withoutPresses({ onPress: () => run('tutor.attach', { args: { attach: 'frame' } }) }, disabled.soft)}
          {...disabled.controlProps}
          aria-label={frameWords.button}
          className="icon-btn"
          data-testid="attach-frame"
        >
          <Icon icon={ImagePlus} size="md" />
        </AriaButton>
      </Tooltip>
      {disabled.description}
    </>
  );
}

/**
 * 영역 붙이기, the button after 지금 화면 붙이기's place in the foot (spec 4.1; approved mockup .attach-region): `scan`, named 영역 붙이기, its tooltip adds ⌥⌘A,
 * pressed (`aria-pressed`) while the region mode is on. Off with its reason after the name (still focusable): the PDF opens, an answer comes, or
 * the basket holds four pictures. It runs the registry's command, so the button and the menu are one path.
 */
function AttachRegionButton({ reason }: { reason: string | null }) {
  const { run } = useCommands();
  const on = useReader((s) => s.regionMode);
  const off = reason !== null;
  const disabled = useDisabledReason(off, off ? regionWords.off(reason) : undefined);
  return (
    <>
      <Tooltip label={regionWords.button} accelerator="Alt+CmdOrCtrl+A" reason={off ? reason : undefined} placement="top">
        <AriaButton
          {...withoutPresses({ onPress: () => run('tutor.attachRegion') }, disabled.soft)}
          {...disabled.controlProps}
          aria-label={regionWords.button}
          aria-pressed={on}
          className={cx('icon-btn', on && 'is-pressed')}
          data-testid="attach-region"
        >
          <Icon icon={Scan} size="md" />
        </AriaButton>
      </Tooltip>
      {disabled.description}
    </>
  );
}

/**
 * The composer under the conversation (spec 8.4, 8.11; approved mockup .tu-composer): the session's materials as a row of chips when it has
 * several (spec 5.4), the passage attached by the reader's last selection, as a chip over the text area (× takes it off); the text area is
 * the combobox of the `@` picker, which opens over the composer (spec 5.1); the text area — two lines high at rest, growing to eight, then scrolling —
 * and its foot: 자료 더하기 @, the attach buttons of the item's kind, the agent button, the status of the moment ("답하는 중…" while an answer comes, "에이전트를 찾는
 * 중…" while a send waits for the agent's check past 300 ms, as the chooser says it) and 보내기 / 중지. ↩ sends and ⇧↩ breaks the line,
 * never during a Korean composition. While an answer comes, or a send is on its way, the text area is read only; while the item opens
 * it is off. A question waiting for another session's answer stays in it, read only, under the line that says so with 보내지 않기. The
 * text is this session's draft. The text area's name is the approved placeholder whatever its state says. The focus here starts the
 * agent ahead of the question (tutor:warm — main decides whether it can). F6 and ⌃⌘2 land in the text area. `visible`: the panel can
 * be seen.
 */
export function Composer({ visible }: { visible: boolean }) {
  const scope = useReaderScope();
  const conversationId = useTutorTab((s) => s.conversationId);
  const key = draftKey(conversationId, scope.id);
  const draft = useTutorTab((s) => s.drafts[key] ?? '');
  const waiting = useTutorTab((s) => s.waiting);
  const streaming = useAnswerComing(conversationId) !== null;
  const answering = useRef<HTMLSpanElement>(null);
  const answeringFits = useStatusFit(answering, streaming);
  const onTheWay = useQuestionOnTheWay();
  // The agent checked again before a send (the window's one check): shown as the chooser shows a search, once it has run 300 ms.
  const { searching } = useAgents(visible);
  const checking = onTheWay && searching;
  const { send, stop, cancelWaiting, disabledReason } = useSend();
  const input = useRef<HTMLTextAreaElement>(null);
  useAttachSelection(visible);
  const mats = useSessionMaterials();
  const rowActions = useMaterialRowActions();
  const { key: basketKey, passages } = useBasket();
  const durationMs = useDurationMs();
  const video = useItemKind() === 'video';
  const frameFailed = useTutorTab((s) => s.frameFailed);
  const regionFailed = useTutorTab((s) => s.regionFailed);
  const failedSeen = useRef({ frameFailed, regionFailed });
  const [failedLine, setFailedLine] = useState<string | null>(null);
  // A capture that failed says so for 3 s, a newer failure starting the time again.
  useEffect(() => {
    const seen = failedSeen.current;
    if (seen.frameFailed === frameFailed && seen.regionFailed === regionFailed) return;
    const line = seen.regionFailed !== regionFailed ? regionWords.failed : frameWords.failed;
    failedSeen.current = { frameFailed, regionFailed };
    setFailedLine(line);
    const id = setTimeout(() => setFailedLine(null), 3000);
    return () => clearTimeout(id);
  }, [frameFailed, regionFailed]);
  // A passage the basket would not take says why for 3 s, a newer refusal starting the time again.
  const refused = useTutorTab((s) => s.refused);
  const refusedSeen = useRef(refused?.at ?? 0);
  const [refusedLine, setRefusedLine] = useState<string | null>(null);
  useEffect(() => {
    if (refused === null || refusedSeen.current === refused.at) return;
    refusedSeen.current = refused.at;
    setRefusedLine(passageWords.refused[refused.why]);
    const id = setTimeout(() => setRefusedLine(null), 3000);
    return () => clearTimeout(id);
  }, [refused]);
  // A question given back (its answer failed before it began): the focus comes to it, the caret at its end, where ↩ sends it again.
  const focusAsked = useTutorTab((s) => s.composerFocus);
  const focusSeen = useRef(focusAsked);
  useEffect(() => {
    if (focusSeen.current === focusAsked) return;
    focusSeen.current = focusAsked;
    const el = input.current;
    if (!visible || el === null) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [focusAsked, visible]);

  const opening = disabledReason === 'opening';
  const held = waiting !== null;
  const readOnly = streaming || held || onTheWay;
  const reason = opening ? words.sendOpening : held ? words.sendWaiting : checking ? agents.searchingTip : disabledReason === 'empty' ? words.sendEmpty : null;
  // 지금 화면 붙이기 waits for the video, and for any answer, question on its way or question waiting for another session (the chip is part of that question).
  const frameOff = frameOffReason({ opening, streaming, onTheWay, held });
  const frameReason = frameOff === 'opening' ? frameWords.opening : frameOff === 'receiving' ? frameWords.receiving : null;
  // 영역 붙이기 is for a PDF's tutor: it waits for the PDF and for any answer, and takes no fifth picture.
  const pdf = useItemKind() === 'pdf';
  const pictures = passages.filter((p) => p.kind === 'frame' || p.kind === 'region').length;
  const regionReason = frameOff === 'opening' ? regionWords.opening : frameOff === 'receiving' ? regionWords.receiving : pictures >= TUTOR_LIMITS.imagesPerQuestion ? regionWords.images : null;
  const asking = passages.some((p) => p.question !== null);
  const addReason = opening ? words.sendOpening : streaming || onTheWay || held ? words.receiving : null;
  const picker = useMaterialPicker({ input, draft, readOnly, session: mats.session, items: mats.items });
  const placeholder = streaming ? words.receiving : opening ? words.opening : asking ? passageWords.overall : words.placeholder;

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (picker.onKeyDown(e)) return;
    const k = composerKey(
      { key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode },
      { hasText: disabledReason !== 'empty', streaming, canSend: reason === null && !onTheWay },
    );
    // ↩ never breaks the line (⇧↩ does); a composition's ↩ is the IME's, so it is left alone.
    if (e.key === 'Enter' && !e.shiftKey && !isComposingKey(e)) e.preventDefault();
    if (k === 'send') void send(draft);
  };
  const letGo = () => {
    cancelWaiting();
    // The line and its button go: the focus goes to the text, now a draft to edit, at its end.
    const el = input.current;
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  };
  // The × goes with its chip: the focus goes to the text, where the question is written.
  const focusText = () => input.current?.focus();
  const warm = () => {
    // A guess at the next question: main starts the agent when it can, and never answers with an error that matters here.
    api().tutor.warm({ itemId: scope.id, conversationId }).catch(() => {});
  };

  return (
    <div className="tutor-compose">
      {held && (
        <div className="tutor-wait" data-testid="tutor-waiting">
          <Spinner />
          <span className="w-text" role="status">
            {words.waiting}
          </span>
          <Button size="small" onPress={letGo} testId="tutor-dont-send">
            {words.dontSend}
          </Button>
        </div>
      )}
      {failedLine !== null && (
        <div className="tutor-frame-fail" role="status" data-testid="frame-failed">
          <Icon icon={CircleAlert} size="sm" />
          <span>{failedLine}</span>
        </div>
      )}
      {rowActions.failure !== null && (
        <div className="tutor-frame-fail" role="status" data-testid="material-remove-failed">
          <Icon icon={CircleAlert} size="sm" />
          <span>{rowActions.failure}</span>
        </div>
      )}
      {refusedLine !== null && (
        <div className="tutor-frame-fail" role="status" data-testid="basket-refused">
          <Icon icon={CircleAlert} size="sm" />
          <span>{refusedLine}</span>
        </div>
      )}
      <div className={cx('tutor-composer', opening && 'is-disabled', held && 'is-readonly')} data-testid="tutor-composer">
        {picker.open && (
          <MaterialPicker
            listId={picker.listId}
            optionId={picker.optionId}
            rows={picker.rows}
            note={picker.note}
            failure={picker.failure}
            current={picker.current}
            onTake={picker.pick}
            onHover={picker.setActive}
          />
        )}
        {mats.row && <MaterialsRow chips={mats.chips} ownItemId={mats.ownItemId} receiving={streaming || onTheWay} onOpen={rowActions.open} onRemove={rowActions.remove} />}
        {passages.length > 0 && <PassageChips basketKey={basketKey} passages={passages} durationMs={durationMs} materials={mats} held={held || onTheWay} receiving={streaming} onRemoved={focusText} />}
        <textarea
          ref={input}
          className="tutor-input"
          value={draft}
          {...picker.textProps}
          onFocus={(e) => {
            picker.textProps.onFocus(e);
            warm();
          }}
          onKeyDown={onKeyDown}
          aria-label={words.placeholder}
          placeholder={placeholder}
          readOnly={readOnly}
          disabled={opening}
          maxLength={TUTOR_LIMITS.questionChars}
          rows={2}
          data-pane-landing=""
          data-testid="tutor-input"
        />
        <div className="foot">
          <AddMaterialButton reason={addReason} />
          {video && <AttachFrameButton reason={frameReason} />}
          {pdf && <AttachRegionButton reason={regionReason} />}
          <AgentMenu visible={visible} disabled={opening} />
          <span className="spacer" />
          {streaming ? (
            <span ref={answering} className="tutor-status t-footnote c-secondary" data-fit={answeringFits ? undefined : 'off'} data-testid="tutor-answering">
              {words.answering}
            </span>
          ) : (
            checking && (
              <span className="tutor-status t-footnote c-secondary" role="status" data-testid="tutor-checking">
                <Spinner />
                {agents.searching}
              </span>
            )
          )}
          <SendStopButton streaming={streaming} onSend={() => void send(draft)} onStop={stop} reason={reason} />
        </div>
      </div>
    </div>
  );
}
