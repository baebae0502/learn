import { Copy } from 'lucide-react';
import type { ItemDetail } from '@learn/domain';
import { useAppInfo } from '../data/queries';
import { trackNames } from '../viewers/video/trackNames';
import { useTracks } from '../viewers/video/useSubtitles';
import { formatSize, homeRelative } from '../format';
import { t } from '../strings';
import { IconButton } from '../ui/Button';
import { cx } from '../ui/cx';
import { useCopyFeedback } from '../ui/useCopyFeedback';
import { bodyLineFor } from './bodyText';
import { EditedCopies } from './EditedCopies';
import { subtitleLine } from './subtitleLine';
import { Section } from './Section';

interface FileRow {
  field: 'storage' | 'size' | 'originalName' | 'location' | 'subtitles';
  label: string;
  value: string;
  title?: string;
  mono?: boolean;
}

/**
 * 파일 (spec §5.3): where the technical values live (design-spec 9), paths and the hash in mono, end-ellipsised with the whole value as tooltip.
 * A PDF whose body index is not done says where it stands in a 본문 검색 line (M7c spec 5.8); a done one is quiet, and so is one
 * in the trash or without its original (bodyLineFor).
 */
export function FileSection({ detail, trashed = false, missing = false }: { detail: ItemDetail; trashed?: boolean; missing?: boolean }) {
  const home = useAppInfo().data?.homeDir;
  const f = detail.file;
  // Only a video or an audio can have subtitles: the others do not ask.
  const tracks = useTracks(detail.item.type === 'video' || detail.item.type === 'audio' ? detail.item.id : null);
  const names = tracks && tracks.length > 0 ? trackNames(tracks) : null;
  const subtitleNames = tracks && names ? tracks.map((track) => names.get(track.assetId)!) : null;
  const rows: FileRow[] = [
    { field: 'storage', label: t.inspector.file.storage, value: t.inspector.storage[f.storageMode] },
    { field: 'size', label: t.inspector.file.size, value: formatSize(f.size) },
    { field: 'originalName', label: t.inspector.file.originalName, value: f.originalName, title: f.originalName },
    ...(subtitleNames ? [{ field: 'subtitles' as const, label: t.inspector.file.subtitles, value: subtitleLine(subtitleNames), title: subtitleNames.join(' · ') }] : []),
    ...(f.storageMode === 'linked' && f.externalPath
      ? [{ field: 'location' as const, label: t.inspector.file.location, value: homeRelative(f.externalPath, home), title: f.externalPath, mono: true }]
      : []),
  ];
  const bodyLine = bodyLineFor(detail.text, { trashed, missing });
  return (
    <Section id="file" title={t.inspector.sections.file} testId="file-section">
      <dl className="kv">
        {rows.map((row) => (
          <div key={row.field} className="kv-row" data-testid="file-row" data-field={row.field}>
            <dt>{row.label}</dt>
            <dd className={cx('ellipsis', row.mono && 'mono c-secondary', row.field === 'size' && 'num')} title={row.title}>
              {row.value}
            </dd>
          </div>
        ))}
        {bodyLine !== null && (
          <div className="kv-row" data-testid="file-row" data-field="bodyText">
            <dt>{t.inspector.bodyText.label}</dt>
            <dd className="status">{bodyLine}</dd>
          </div>
        )}
        <div className="kv-row" data-testid="file-row" data-field="sha256">
          <dt>{t.inspector.fileSha}</dt>
          <dd className="sha">
            <span className="mono c-secondary" data-testid="sha-value" title={f.sha256}>{`${f.sha256.slice(0, 8)}…`}</span>
            <CopyButton value={f.sha256} />
          </dd>
        </div>
      </dl>
      {/* Keyed by item: what was put in the queue from one item's card is not another's. */}
      <EditedCopies key={detail.item.id} itemId={detail.item.id} />
    </Section>
  );
}

/** 전체 SHA-256 복사: the clipboard gets the whole value; the tooltip confirms for 1.5 s, and no toast (spec §5.3). */
function CopyButton({ value }: { value: string }) {
  const { copied, copy } = useCopyFeedback('inspector');
  return (
    <>
      <IconButton icon={Copy} size="small" label={copied ? t.inspector.copied : t.inspector.copySha} tooltipOpen={copied} onPress={() => copy(value)} testId="copy-sha" />
      {/* A tooltip is not read out: the confirmation is said in a polite live region too. */}
      <span className="visually-hidden" role="status">
        {copied ? t.inspector.copied : ''}
      </span>
    </>
  );
}
