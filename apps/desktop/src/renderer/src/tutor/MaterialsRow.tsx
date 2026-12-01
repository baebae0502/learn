import { File as FileGlyph, X } from 'lucide-react';
import { Button as AriaButton } from 'react-aria-components';
import { itemIcon } from '../library/itemIcon';
import { t } from '../strings';
import { cx } from '../ui/cx';
import { useDisabledReason, withoutPresses } from '../ui/disabledReason';
import { Icon } from '../ui/Icon';
import { Tooltip } from '../ui/Tooltip';
import { MaterialBadge } from './MaterialBadge';
import type { MaterialChip } from './sessionMaterials';

const words = t.tutor.material;

/** The tail of a material that is not active any more (spec 5.4): in the trash, or deleted — its title is the copy the session kept. */
const tailOf = (state: MaterialChip['state']): string | null => (state === 'trashed' ? words.trashed : state === 'purged' ? words.deleted : null);

/**
 * One chip of the row (spec 5.4; approved mockup ③ .mat-chip), 22 high: the letter, the kind's glyph, the title (cut by the stylesheet at 16
 * characters, 8 in a narrow panel — the tooltip has it whole), a tail for the trash and a deleted material, and ×. The body opens that
 * material's tab on this session; one in the trash or deleted cannot be pressed. × is off, still focusable, for the tab's own material
 * ("이 탭의 자료는 뺄 수 없습니다") and while an answer comes; the home material A has none.
 */
function MaterialChipView({ chip, ownItemId, receiving, onOpen, onRemove }: { chip: MaterialChip; ownItemId: string; receiving: boolean; onOpen(chip: MaterialChip): void; onRemove(chip: MaterialChip): void }) {
  const gone = chip.state === 'trashed' || chip.state === 'purged';
  const tail = tailOf(chip.state);
  const hasRemove = !chip.home && !gone;
  const kind = chip.type === null ? '' : words.kind[chip.type];
  const own = chip.itemId === ownItemId;
  const removeReason = own ? words.removeTab : receiving ? words.removeReceiving : null;
  const off = removeReason !== null;
  const disabled = useDisabledReason(off, off ? removeReason : undefined);
  return (
    <div
      role="listitem"
      className={cx('mat-chip', gone && 'is-gone', chip.state === 'pending' && 'is-pending')}
      data-testid="material-chip"
      data-key={chip.key}
      data-state={chip.state}
      data-item-id={chip.itemId ?? undefined}
    >
      <Tooltip label={words.tip(chip.key, chip.title, kind, chip.home, chip.state === 'trashed' || chip.state === 'purged' ? chip.state : undefined)} placement="top">
        <AriaButton className="mat-body" aria-disabled={gone ? true : undefined} onPress={() => !gone && onOpen(chip)} data-testid="material-chip-body">
          <MaterialBadge k={chip.key} />
          {/* A deleted material keeps no kind: a neutral file, not a document it may not have been. */}
          <Icon icon={chip.type === null ? FileGlyph : itemIcon(chip.type)} size="sm" />
          <span className="t">{chip.title}</span>
          {tail !== null && <span className="tail">· {tail}</span>}
        </AriaButton>
      </Tooltip>
      {hasRemove && (
        <>
          <Tooltip label={words.remove} reason={off ? removeReason : undefined} placement="top end">
            <AriaButton
              {...withoutPresses({ onPress: () => onRemove(chip) }, disabled.soft)}
              {...disabled.controlProps}
              className="x"
              aria-label={words.remove}
              data-testid="material-remove"
            >
              <Icon icon={X} size="xs" />
            </AriaButton>
          </Tooltip>
          {disabled.description}
        </>
      )}
    </div>
  );
}

/**
 * The materials of the session over the composer's chips (spec 5.4; approved mockup ③): one wrapping row named "이 세션의 자료", only where
 * the session has two or more (or a pending one). The body of a chip is its own stop of the Tab order, then its ×.
 */
export function MaterialsRow({ chips, ownItemId, receiving, onOpen, onRemove }: { chips: readonly MaterialChip[]; ownItemId: string; receiving: boolean; onOpen(chip: MaterialChip): void; onRemove(chip: MaterialChip): void }) {
  return (
    <div className="materials-row" role="list" aria-label={words.row} data-testid="materials-row">
      {chips.map((c) => (
        <MaterialChipView key={c.key} chip={c} ownItemId={ownItemId} receiving={receiving} onOpen={onOpen} onRemove={onRemove} />
      ))}
    </div>
  );
}
