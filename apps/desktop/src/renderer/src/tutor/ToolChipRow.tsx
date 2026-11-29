import { BookOpenText, CircleAlert, ListTree, MapPin, ShieldX, TextSelect, type LucideIcon } from 'lucide-react';
import { Focusable } from 'react-aria-components';
import { formatClock, type ToolChip } from '@learn/domain';
import { t } from '../strings';
import { Icon } from '../ui/Icon';
import { Spinner } from '../ui/Spinner';
import { Tooltip } from '../ui/Tooltip';
import { mergeToolChips, type ChipView } from './toolChips';

const { tools } = t.tutor;

/** A chip's words, its tooltip (spec 13), its glyph and its tone; pages are 0-based in the view, 1-based on screen. */
function describe(v: ChipView, durationMs: number | null): { label: string; tip: string | null; icon: LucideIcon | null; tone?: 'warning' | 'danger' } {
  switch (v.kind) {
    case 'selection':
      return { label: tools.selection, tip: tools.selectionTip, icon: TextSelect };
    case 'position':
      return { label: tools.position, tip: durationMs === null ? tools.positionTip : tools.positionTimeTip, icon: MapPin };
    case 'outline':
      return { label: tools.outline, tip: durationMs === null ? tools.outlineTip : tools.outlineTimeTip, icon: ListTree };
    case 'transcript': {
      const [from, to] = [formatClock(v.fromMs, durationMs ?? 0), formatClock(v.toMs, durationMs ?? 0)];
      return { label: tools.transcript(from, to), tip: tools.transcriptTip(from, to), icon: BookOpenText };
    }
    case 'transcriptReading':
      return { label: tools.transcriptReading(formatClock(v.fromMs, durationMs ?? 0)), tip: null, icon: null };
    case 'noTranscript':
      return { label: tools.noTranscript, tip: tools.noTranscriptTip, icon: CircleAlert, tone: 'danger' };
    case 'transcriptUnread':
      return { label: tools.noTranscript, tip: tools.transcriptUnreadTip, icon: CircleAlert, tone: 'danger' };
    case 'read':
      return { label: tools.read(v.from + 1, v.to + 1), tip: tools.readTip(v.from + 1, v.to + 1), icon: BookOpenText };
    case 'reading':
      return { label: tools.reading(v.from + 1, v.to + 1), tip: null, icon: null };
    case 'refused':
      return { label: tools.refused, tip: tools.refusedTip, icon: ShieldX, tone: 'warning' };
    case 'unread':
      return { label: tools.unread, tip: tools.unreadTip, icon: CircleAlert, tone: 'danger' };
  }
}

/** One chip: a status, not a button — in the Tab order for its tooltip, named by its words. */
function Chip({ view, durationMs }: { view: ChipView; durationMs: number | null }) {
  const d = describe(view, durationMs);
  const chip = (
    <span className="tool" role="img" aria-label={d.label} tabIndex={0} data-tone={d.tone} data-testid="tool-chip" data-kind={view.kind}>
      {d.icon === null ? <Spinner /> : <Icon icon={d.icon} size="sm" />}
      {d.label}
    </span>
  );
  if (d.tip === null) return chip;
  return (
    <Tooltip label={d.tip}>
      <Focusable>{chip}</Focusable>
    </Tooltip>
  );
}

/**
 * Over a tutor bubble (spec 8.3): what Learn's tools did in this turn, the call still running last. `durationMs`: the material is a video
 * or an audio of that length — its clocks are written by it and its context and outline chips say their time words.
 */
export function ToolChipRow({ tools: chips, running = null, durationMs = null }: { tools: readonly ToolChip[]; running?: ToolChip | null; durationMs?: number | null }) {
  const views = mergeToolChips(chips, running);
  if (views.length === 0) return null;
  return (
    <div className="tutor-tools" data-testid="tool-chips">
      {views.map((v, k) => (
        <Chip key={`${v.kind}-${k}`} view={v} durationMs={durationMs} />
      ))}
    </div>
  );
}
