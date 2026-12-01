import { useLayoutEffect, useRef, useState } from 'react';
import { Pencil } from 'lucide-react';
import { commandById, commandLabel } from '@learn/domain';
import type { ItemDetail, LibraryItem } from '@learn/domain';
import { useCommands } from '../commands/CommandProvider';
import { useLibrary } from '../state/library-store';
import { t } from '../strings';
import { Button, IconButton } from '../ui/Button';
import { cx } from '../ui/cx';
import { currentPlatform } from '../ui/platform';
import { useNow } from '../useNow';
import { InfoEditor } from './InfoEditor';
import { infoRows, showsInfoHint, type InfoRow } from './infoRows';
import { Section } from './Section';

/**
 * 정보 (spec §5.3): the rows that have a value, then 추가일 · 수정일; with no info yet, what writing it gives. The pencil
 * (정보 편집, the registry command) turns the section into the form in place; while it is open the pencil is not drawn.
 * Read-only (a trashed item): no pencil.
 */
export function InfoSection({ item, detail, length, readOnly = false }: { item: LibraryItem; detail: ItemDetail; /** The recording's length as the panel's read of the file has it; none given: no row (nothing is read for it). */ length?: { ms: number | undefined; settled: boolean }; readOnly?: boolean }) {
  const now = useNow();
  const editing = useLibrary((s) => s.editingId === item.id);
  const { run, isEnabled } = useCommands();
  const target = { itemIds: [item.id] };
  const pencil = editing || readOnly ? undefined : (
    <IconButton
      icon={Pencil}
      size="small"
      label={commandLabel(commandById('item.editInfo'), currentPlatform())}
      onPress={() => run('item.editInfo', target)}
      isDisabled={!isEnabled('item.editInfo', target)}
      disabledReason={t.common.busy}
      testId="info-edit"
    />
  );
  return (
    <Section id="info" title={t.inspector.sections.info} testId="info-section" extra={pencil}>
      {editing ? (
        <InfoEditor item={item} detail={detail} />
      ) : (
        <>
          {showsInfoHint(detail.metadata, readOnly) && (
            <p className="info-hint" data-testid="info-empty">
              {t.inspector.noInfo}
            </p>
          )}
          <dl className="kv">
            {infoRows(detail.metadata, item, now, length).map((row) => (
              <div key={row.field} className={cx('kv-row', row.kind === 'length' && row.value === '' && 'reserved')} aria-hidden={row.kind === 'length' && row.value === '' ? true : undefined} data-testid="info-row" data-field={row.field}>
                <dt>{row.label}</dt>
                <dd>
                  <RowValue row={row} />
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </Section>
  );
}

function RowValue({ row }: { row: InfoRow }) {
  // target=_blank: the window-open handler hands http(s) to shell.openExternal in main (security.ts); never a navigation here.
  if (row.kind === 'link')
    return (
      <a className="link" href={row.value} target="_blank" rel="noreferrer">
        {row.value}
      </a>
    );
  if (row.kind === 'long') return <LongText text={row.value} />;
  return (
    <span className={cx(row.kind === 'note' && 'note', (row.kind === 'time' || row.kind === 'length') && 'num')} title={row.title}>
      {/* A length still being read keeps the row's height: an empty span would be a line shorter than the label. */}
      {row.value === '' ? '\u00a0' : row.value}
    </span>
  );
}

/** The abstract: four lines, then 더 보기 / 접기 while it is longer than that (spec §5.3). */
function LongText({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setOverflows(el.scrollHeight > el.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure); // the panel's width changes the line count
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, open]);
  return (
    <>
      <span ref={ref} className={cx('long', !open && 'clamp')}>
        {text}
      </span>
      {(overflows || open) && (
        <div className="more-row">
          <Button variant="plain-accent" size="small" testId="info-more" onPress={() => setOpen(!open)}>
            {open ? t.inspector.showLess : t.inspector.showMore}
          </Button>
        </div>
      )}
    </>
  );
}
