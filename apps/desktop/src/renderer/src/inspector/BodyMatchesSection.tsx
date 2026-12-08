import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { StickyNote } from 'lucide-react';
import { ListBox, ListBoxItem } from 'react-aria-components';
import { findWordOf, type BodyTextState, type LibraryItem } from '@learn/domain';
import { ApiError } from '../api';
import { useCommands } from '../commands/CommandProvider';
import { bodyPagesOptions, useBodyTarget, type BodyRow } from '../library/useBodySearch';
import { t } from '../strings';
import { Icon } from '../ui/Icon';
import { Spinner } from '../ui/Spinner';
import { useTracks } from '../viewers/video/useSubtitles';
import { trackNames } from '../viewers/video/trackNames';
import { matchCount, matchesView, matchRowViews, moreLine, type MatchRowView, type SnippetPart } from './bodyText';
import { Section } from './Section';
import { useFileFacts } from './useFileFacts';
import { useShownAfter } from './useShownAfter';

/** A load shorter than this shows nothing (design-spec 6). */
const LOADING_DELAY_MS = 300;

/**
 * 본문 일치 (spec 5.8, M8a 8.2): in the library's panel for one PDF, video or audio while the quick search looks in 정보와 본문 with a body
 * word — the pages (or a video's sentences, each at its start time) whose text has every word, each with its snippet, opening the
 * reader there. While the body is not read (or cannot be),
 * the state line in their place, unless the original is missing (nothing will read it); an index cut at a limit says so under its
 * rows; a whole index with no match has no section (matchesView).
 */
export function BodyMatchesSection({ item, text }: { item: LibraryItem; text: BodyTextState | null }) {
  // The query typed now, as the table's body answer has it: the list empties and fills with the table's body rows.
  const { target, settled } = useBodyTarget();
  // A video's or an audio's sentences are indexed when its subtitles are attached: there is no state to wait for.
  const video = item.type === 'video' || item.type === 'audio';
  const on = target !== '' && (item.type === 'pdf' || video);
  // The notes are asked for whatever the body's state: a PDF still being indexed has its note rows (R-D17); its page rows wait for the index.
  const pages = useQuery(bodyPagesOptions(item.id, target, settled, on));
  const bodyDone = video || text?.state === 'done';
  const loading = useShownAfter(on && bodyDone && pages.isPending, LOADING_DELAY_MS);
  // A failed search:matches shows nothing, on purpose: the table's failed body answer claims nothing about the body either.
  useEffect(() => {
    if (pages.isError) console.warn(`[inspector] body pages failed: ${pages.error instanceof ApiError ? pages.error.code : 'INTERNAL'}`);
  }, [pages.isError, pages.error]);
  if (!on || (!video && text === null)) return null;
  const found = pages.data;
  if (found === undefined && bodyDone) {
    return loading ? (
      <Section id="matches" title={t.inspector.sections.matches} testId="matches-section">
        <div className="loading" role="status" data-testid="matches-loading">
          <Spinner />
          {t.inspector.matches.searching}
        </div>
      </Section>
    ) : null;
  }
  // A PDF whose index is not done has no page rows yet (the rows it has so far would pass for the whole), but its notes show.
  const rows: BodyRow[] = (found?.rows ?? []).filter((r) => bodyDone || r.kind !== 'page');
  const pageTotal = bodyDone ? (found?.total ?? 0) : 0;
  const noteTotal = found?.noteTotal ?? 0;
  const view = video ? (pageTotal > 0 || noteTotal > 0 ? { rows: true, line: null } : null) : matchesView(text!, item.availability === 'missing', pageTotal, noteTotal);
  if (view === null) return null;
  const shown = view.rows && found !== undefined;
  const notesShown = rows.filter((r) => r.kind === 'note').length;
  const more = shown ? moreLine(video, pageTotal, rows.length - notesShown, noteTotal, notesShown) : null;
  return (
    <Section
      id="matches"
      title={t.inspector.sections.matches}
      testId="matches-section"
      extra={
        shown && (
          <span className="section-count num" data-testid="matches-count">
            {matchCount(video, pageTotal, noteTotal)}
          </span>
        )
      }
    >
      {shown && (video ? <TimeList item={item} query={target} rows={rows} /> : <MatchList itemId={item.id} query={target} rows={rows} />)}
      {more !== null && (
        <div className="match-more num" data-testid="matches-more">
          {more}
        </div>
      )}
      {view.line !== null && (
        <div className="match-status" data-testid="matches-status">
          {view.line}
        </div>
      )}
    </Section>
  );
}

/** What a row of the list does when pressed (↩ or a click): the reader opens there. */
function useRowAction(itemId: string, query: string, views: readonly MatchRowView[]) {
  const { env } = useCommands();
  return (key: string | number) => {
    const row = views.find((r) => r.key === key);
    if (!row) return;
    // A page opens with its find bar on one word of this query: the page holds every word, not always side by side, and the find bar searches its text as one phrase.
    if (row.kind === 'page') env.openAt(itemId, { kind: 'page', pageIndex: row.pageIndex, query: findWordOf(query) });
    else if (row.kind === 'time') env.openAt(itemId, { kind: 'time', startMs: row.startMs, query, track: row.track });
    // A note is no page's text: no find bar and no transcript search, only the annotation itself (spec 11.3).
    else env.openAt(itemId, { kind: 'annotation', annotationId: row.annotationId });
  };
}

const Snippet = ({ parts }: { parts: SnippetPart[] }) => (
  <span className="snip">{parts.map((part, i) => (part.mark ? <mark key={i}>{part.text}</mark> : <span key={i}>{part.text}</span>))}</span>
);

/** A note row's label column: its place, and under it what the note is, with the note icon. */
const NoteLabel = ({ row }: { row: Extract<MatchRowView, { kind: 'note' }> }) => (
  <span className="pg num note">
    <span className="clk">{row.label}</span>{' '}
    <span className="kind">
      <Icon icon={StickyNote} size="xs" />
      {row.sub}
    </span>
  </span>
);

/**
 * The rows as one list (one Tab stop, the arrows within it), the pages and the notes in the answer's order. Named "12쪽, <snippet>" (a note's
 * "42쪽 · 필기, <snippet>"). The space between the two columns is no box of the grid, but it keeps the shown words ("12쪽 <snippet>")
 * inside the name, as a label must (axe label-content-name-mismatch).
 */
function MatchList({ itemId, query, rows }: { itemId: string; query: string; rows: readonly BodyRow[] }) {
  const views = useMemo(() => matchRowViews(rows, { video: false, names: new Map() }), [rows]);
  const onAction = useRowAction(itemId, query, views);
  return (
    <ListBox aria-label={t.inspector.sections.matches} className={`match-list${views.some((r) => r.kind === 'note') ? ' fitted' : ''}`} data-testid="match-list" onAction={onAction}>
      {views.map((row) => (
        <ListBoxItem
          key={row.key}
          id={row.key}
          textValue={row.name}
          aria-label={row.name}
          className="match-row"
          data-testid={row.kind === 'note' ? 'match-note-row' : 'match-row'}
          data-page={row.kind === 'page' ? row.pageIndex + 1 : undefined}
          data-annotation={row.kind === 'note' ? row.annotationId : undefined}
        >
          {row.kind === 'note' ? <NoteLabel row={row} /> : <span className="pg num">{row.label}</span>}{' '}
          <Snippet parts={row.parts} />
        </ListBoxItem>
      ))}
    </ListBox>
  );
}

/**
 * A video's sentences and notes as one list, as MatchList is for pages: ↩ or a click opens the video at the row's start with the transcript search on
 * the query (the reader narrows it to one word when that sentence does not hold it whole), or at the note. With several tracks a row names its track,
 * and the label column takes the widest label (a note's "정지 화면" is wider than a clock too). The clocks follow the video's length, as the player's do.
 */
function TimeList({ item, query, rows }: { item: LibraryItem; query: string; rows: readonly BodyRow[] }) {
  const itemId = item.id;
  const tracks = useTracks(itemId);
  const names = useMemo(() => trackNames(tracks ?? []), [tracks]);
  const facts = useFileFacts(item);
  const views = useMemo(() => matchRowViews(rows, { video: true, names, durationMs: facts.durationMs }), [rows, names, facts.durationMs]);
  const onAction = useRowAction(itemId, query, views);
  return (
    <ListBox
      aria-label={t.inspector.sections.matches}
      className={`match-list${views.some((r) => r.kind === 'time' && r.trackName !== null) ? ' tracks' : views.some((r) => r.kind === 'note') ? ' fitted' : ''}`}
      data-testid="match-list"
      onAction={onAction}
    >
      {views.map((row) => (
        <ListBoxItem
          key={row.key}
          id={row.key}
          textValue={row.name}
          aria-label={row.name}
          className="match-row"
          data-testid={row.kind === 'note' ? 'match-note-row' : 'match-row'}
          data-time={row.kind === 'time' ? row.startMs : undefined}
          data-annotation={row.kind === 'note' ? row.annotationId : undefined}
        >
          {row.kind === 'note' ? (
            <NoteLabel row={row} />
          ) : (
            <span className="pg num">
              <span className="clk">{row.kind === 'time' ? row.clock : row.label}</span>
              {row.kind === 'time' && row.trackName !== null && (
                <>
                  {'\u00a0·\u00a0'}
                  <span className="trk" title={row.trackName}>{row.trackName}</span>
                </>
              )}
            </span>
          )}{' '}
          <Snippet parts={row.parts} />
        </ListBoxItem>
      ))}
    </ListBox>
  );
}
