import { Check, ChevronDown, FlaskConical } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Button as AriaButton, Menu, MenuItem, MenuSection, MenuTrigger, Popover, Separator, Text } from 'react-aria-components';
import { commandById, type AgentId, type AgentStatus } from '@learn/domain';
import { api, unwrap } from '../api';
import { useCommands } from '../commands/CommandProvider';
import { t } from '../strings';
import { cx } from '../ui/cx';
import { Icon } from '../ui/Icon';
import { Tooltip } from '../ui/Tooltip';
import { stateWordsFit } from './agentFit';
import { FLAG } from './agentRows';
import { useAgents } from './useAgents';
import { useTutorPrefs } from './useTutorPrefs';

const { agentMenu: words, agents } = t.tutor;

/** One row of the menu: an agent, or 에이전트 고르기…. */
interface Row {
  id: AgentId | 'choose';
  label: string;
  disabled: boolean;
  /** Why a row is off (its tooltip and its description), or what the fake row is. */
  tip?: string;
  fake?: boolean;
}

/** The menu's rows (spec 8.7, approved mockup ?menu=agent): each detected agent — off as "이름 — 상태" while not ready — the fake where the build has one, then 고르기. */
function rowsOf(report: { agents: AgentStatus[]; fake: AgentStatus | null } | null): Row[] {
  const agentRows: Row[] = (report?.agents ?? []).map((s) =>
    s.state === 'ready'
      ? { id: s.id, label: t.tutor.agentName(s.id), disabled: false }
      : { id: s.id, label: words.disabled(t.tutor.agentName(s.id), agents.flag[s.state]), disabled: true, tip: words.why[s.state] },
  );
  const fake: Row[] = report?.fake ? [{ id: 'fake', label: t.tutor.agentName('fake'), disabled: report.fake.state !== 'ready', tip: words.fakeRowTip, fake: true }] : [];
  return [...agentRows, ...fake];
}

/**
 * Whether the button's state words fit whole in the foot it sits in: measured in the running window (the real font and 글자 크기) on
 * every change of the foot, of its items, and of the words. The words keep their place in the button either way (they stay in its
 * name); the button's `data-words="off"` steps them aside whole. Not measured while there are no words.
 */
function useStateWordsFit(button: RefObject<HTMLButtonElement | null>, active: boolean, words: string | null): boolean {
  const [fits, setFits] = useState(true);
  const shown = useRef(true);
  useLayoutEffect(() => {
    const el = button.current;
    const foot = el?.closest<HTMLElement>('.foot');
    const state = el?.querySelector<HTMLElement>('.state');
    if (!active || !el || !foot || !state) {
      shown.current = true;
      setFits(true);
      return;
    }
    const measure = () => {
      const others = [...foot.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c !== el && !c.contains(el) && getComputedStyle(c).display !== 'none' && getComputedStyle(c).position !== 'absolute');
      const css = getComputedStyle(foot);
      const gap = parseFloat(css.columnGap) || 0;
      // In flow the words add their width, the button's gap before them and their negative margin (--space-6, which takes the gap back);
      // hidden they are out of flow, and the button is its base alone. Both answers use the same sum, so shown and hidden agree.
      const inFlow = shown.current && state.offsetWidth > 1;
      const margin = -(parseFloat(css.getPropertyValue('--space-6')) || 6);
      const buttonGap = parseFloat(getComputedStyle(el).columnGap) || 0;
      const adds = (width: number) => width + buttonGap + margin;
      const stateWidth = adds(state.scrollWidth);
      const baseWidth = el.offsetWidth - (inFlow ? adds(state.offsetWidth) : 0);
      // A spacer counts with width 0 (agentFit): it grows into whatever the words leave, so its drawn width would keep words that stepped
      // aside out for good, however wide the foot grew again (found by the Mac-window E2E mode).
      const next = stateWordsFit({ footWidth: foot.clientWidth, otherWidths: others.map((c) => (c.classList.contains('spacer') ? 0 : c.offsetWidth)), gap, baseWidth, stateWidth, shown: shown.current });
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
      ro.observe(state);
    };
    watch();
    const mo = new MutationObserver(() => {
      watch();
      measure();
    });
    mo.observe(foot, { childList: true });
    // A change of font size or font settles after fonts load.
    void document.fonts?.ready.then(measure);
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [button, active, words]);
  return fits;
}

/**
 * The composer's agent button and its menu (spec 8.4, 8.7; design-spec 7.3): the chosen agent's name and ▾ when it is ready, its state
 * too in the warning colour when it is not ("Claude Code · 로그인 필요 ▾"), "가짜 에이전트 ▾" with its flask for the fake. The name is
 * one piece that never breaks or shortens; while the foot shows a status of the moment the state words step aside as a whole (the
 * flag, the colour and the tooltip keep it on screen, and it stays in the button's name), as they do when they do not fit the foot
 * (measured, `useStateWordsFit`); a narrow composer drops the flag too.
 * The menu: the agents (the chosen one ✓, kept on its row when that row is off), a separator, 에이전트 고르기… (the registry's
 * command). Another agent is chosen through main, which checks it is ready (the next question of this session goes to it). It opens
 * 4 px below the button, or above it when there is no room below. `visible`: the panel can be seen (the agents report is read only
 * then). `disabled`: the composer is off (the item still opens).
 */
export function AgentMenu({ visible, disabled = false }: { visible: boolean; disabled?: boolean }) {
  const current = useTutorPrefs().agent;
  const { report } = useAgents(visible);
  const { run } = useCommands();
  const button = useRef<HTMLButtonElement>(null);
  const current_ = current;
  const statusNow = report === null ? undefined : current_ === 'fake' ? report.fake : report.agents.find((a) => a.id === current_);
  const wordsNow = current_ === null || current_ === 'fake' || (statusNow?.state ?? 'ready') === 'ready' ? null : words.stateAfterName(agents.flag[statusNow!.state]);
  const fits = useStateWordsFit(button, wordsNow !== null, wordsNow);
  if (current === null) return null;
  const name = t.tutor.agentName(current);
  const status = current === 'fake' ? report?.fake : report?.agents.find((a) => a.id === current);
  // Not known yet (the report is still being read, or the read failed): the name alone, as for a ready agent.
  const state = status?.state ?? 'ready';
  const fake = current === 'fake';
  const flag = fake ? FlaskConical : state === 'ready' ? null : FLAG[state].icon;
  const stateWords = fake || state === 'ready' ? null : words.stateAfterName(agents.flag[state]);
  const tip = fake ? words.fakeTip : words.tip(name, agents.flag[state]);
  const rows = rowsOf(report);
  const choose = commandById('tutor.chooseAgent').label;

  const onAction = (key: Row['id']) => {
    if (key === 'choose') return run('tutor.chooseAgent');
    if (key === current) return;
    // main checks the agent is ready and writes the choice; a refusal (it changed since the report) leaves the button as it is.
    unwrap(api().tutor.chooseAgent({ agent: key })).catch((e: unknown) => console.warn(`[tutor] choose agent failed: ${(e as { code?: string }).code ?? 'INTERNAL'}`));
  };

  return (
    <MenuTrigger>
      <Tooltip label={tip}>
        <AriaButton
          className={cx('btn', 'btn-plain', 'btn-small', 'has-menu', 'tutor-agent', flag !== null && 'has-icon', (fake || state !== 'ready') && 'warn')}
          ref={button}
          isDisabled={disabled}
          data-words={fits ? undefined : 'off'}
          data-testid="tutor-agent"
          data-state={fake ? 'fake' : state}
        >
          {flag !== null && <Icon icon={flag} size="sm" className="flag" />}
          <span className="name">{name}</span>
          {stateWords !== null && <span className="state ellipsis">{stateWords}</span>}
          <Icon icon={ChevronDown} size="xs" />
        </AriaButton>
      </Tooltip>
      <Popover className="menu-popover agent-menu" placement="bottom start" offset={4} data-testid="tutor-agent-menu">
        <Menu className="menu" shouldCloseOnSelect onAction={(key) => onAction(key as Row['id'])}>
          {/* The agents are one choice (the chosen one checked); 에이전트 고르기… is an action of its own. */}
          <MenuSection shouldCloseOnSelect selectionMode="single" selectedKeys={[current]} onSelectionChange={() => {}}>
            {rows.map((row) => (
              <MenuItem key={row.id} id={row.id} textValue={row.label} isDisabled={row.disabled} className="mi" data-testid="tutor-agent-row" data-agent={row.id}>
                {/* A row's tooltip (the mockup's): the reason it is off, or what the fake is. Its words are also the row's description. */}
                <span className="mi-row" title={row.tip}>
                  <span className="check" aria-hidden="true">
                    {row.id === current && <Icon icon={Check} size="sm" />}
                  </span>
                  <Text slot="label" className="mi-label">
                    {row.label}
                  </Text>
                  {row.fake && <Icon icon={FlaskConical} size="sm" />}
                </span>
                {row.tip !== undefined && (
                  <Text slot="description" className="visually-hidden">
                    {row.tip}
                  </Text>
                )}
              </MenuItem>
            ))}
          </MenuSection>
          {rows.length > 0 && <Separator className="msep" />}
          <MenuItem key="choose" id="choose" textValue={choose} className="mi" data-testid="tutor-agent-choose">
            <span className="mi-row">
              <span className="check" aria-hidden="true" />
              <span className="mi-label">{choose}</span>
            </span>
          </MenuItem>
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}
