import { BookOpenText, CircleAlert, ListTree, MapPin, Search, ShieldX, TextSelect, type LucideIcon } from 'lucide-react';
import { Focusable } from 'react-aria-components';
import { formatClock, type MaterialKey, type ToolChip } from '@learn/domain';
import { t } from '../strings';
import { Icon } from '../ui/Icon';
import { Spinner } from '../ui/Spinner';
import { Tooltip } from '../ui/Tooltip';
import { MaterialBadge } from './MaterialBadge';
import { mergeChips, type ChipView } from './toolChips';

const { tools } = t.tutor;

/** The length a recording's clocks are written by: its own material's, else the tab's when the record names none (a single-material session). */
const lengthOf = (key: MaterialKey | null, durationMs: number | null, lengths: ReadonlyMap<MaterialKey, number>): number => (key === null ? (durationMs ?? 0) : (lengths.get(key) ?? 0));

/** The material a chip is of, which a session of several materials marks with its letter. */
const keyOf = (v: ChipView): MaterialKey | null => ('key' in v ? v.key : null);

/** A chip's words, its tooltip (spec 13), its glyph and its tone; pages are 0-based in the view, 1-based on screen. */
function describe(v: ChipView, durationMs: number | null, lengths: ReadonlyMap<MaterialKey, number>): { label: string; tip: string | null; icon: LucideIcon | null; tone?: 'warning' | 'danger' } {
  switch (v.kind) {
    case 'selection':
      return { label: tools.selection, tip: tools.selectionTip, icon: TextSelect };
    case 'position':
      return { label: tools.position, tip: durationMs === null ? tools.positionTip : tools.positionTimeTip, icon: MapPin };
    case 'outline':
      return { label: tools.outline, tip: durationMs === null ? tools.outlineTip : tools.outlineTimeTip, icon: ListTree };
    case 'transcript': {
      const length = lengthOf(v.key, durationMs, lengths);
      const [from, to] = [formatClock(v.fromMs, length), formatClock(v.toMs, length)];
      return { label: tools.transcript(from, to), tip: tools.transcriptTip(from, to), icon: BookOpenText };
    }
    case 'transcriptReading':
      return { label: tools.transcriptReading(formatClock(v.fromMs, lengthOf(v.key, durationMs, lengths))), tip: null, icon: null };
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
    case 'search':
      return { label: tools.search(v.query, v.places), tip: tools.searchTip(v.query, v.places), icon: Search };
    case 'searching':
      return { label: tools.searching(v.query), tip: null, icon: null };
    case 'searchNone':
      return { label: tools.searchNone(v.query), tip: null, icon: Search };
    case 'searchLimit':
      return { label: tools.searchLimit, tip: tools.searchLimitTip, icon: Search };
  }
}

/** One chip: a status, not a button — in the Tab order for its tooltip, named by its words (and its material's letter, as it shows it). */
function Chip({ view, durationMs, lengths, multi }: { view: ChipView; durationMs: number | null; lengths: ReadonlyMap<MaterialKey, number>; multi: boolean }) {
  const d = describe(view, durationMs, lengths);
  const key = multi ? keyOf(view) : null;
  const chip = (
    <span className="tool" role="img" aria-label={key === null ? d.label : `${key} ${d.label}`} tabIndex={0} data-tone={d.tone} data-testid="tool-chip" data-kind={view.kind} data-key={key ?? undefined}>
      {d.icon === null ? <Spinner /> : <Icon icon={d.icon} size="sm" />}
      {key !== null && <MaterialBadge k={key} />}
      <span className="tool-label">{d.label}</span>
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
 * or an audio of that length — its clocks are written by it and its context and outline chips say their time words. `lengths`: each
 * recording's length by its material; `multi`: the session has had several materials, so a read says which one.
 */
export function ToolChipRow({ tools: chips, running = null, durationMs = null, lengths, multi = false }: { tools: readonly ToolChip[]; running?: ToolChip | null; durationMs?: number | null; lengths?: ReadonlyMap<MaterialKey, number>; multi?: boolean }) {
  const views = mergeChips(chips, running);
  if (views.length === 0) return null;
  const by = lengths ?? new Map<MaterialKey, number>();
  return (
    <div className="tutor-tools" data-testid="tool-chips">
      {views.map((v, k) => (
        <Chip key={`${v.kind}-${k}`} view={v} durationMs={durationMs} lengths={by} multi={multi} />
      ))}
    </div>
  );
}
