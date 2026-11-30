import type { MaterialKey } from '@learn/domain';

/** The material mark of a session with several materials (spec 6.9 L25): the key's letter, which the materials row and the tooltips spell out. It is read as part of the name it stands in ("B 42쪽 ¶3"). */
export function MaterialBadge({ k }: { k: MaterialKey }) {
  return (
    <span className="material-badge" data-testid="material-badge">
      {k}
    </span>
  );
}
