import type { MaterialKey } from '@learn/domain';

/**
 * The material mark of a session with several materials (spec 6.9 L25): the key's letter, which the materials row and the tooltips spell out.
 * It is read as part of the name it stands in ("B 42쪽 ¶3"). `inline`: the mark stands in a line of text (a chip that is not a flex box), where
 * the word space between it and the label is a 4 px box of its own — the name then reads "B 42쪽", as the words are seen.
 */
export function MaterialBadge({ k, inline = false }: { k: MaterialKey; inline?: boolean }) {
  return (
    <>
      <span className="material-badge" data-testid="material-badge">
        {k}
      </span>
      {inline && <span className="badge-gap"> </span>}
    </>
  );
}
