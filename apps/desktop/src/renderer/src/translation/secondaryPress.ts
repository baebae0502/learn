/**
 * A press that is not the primary one: another mouse button, or on the Mac ctrl on the primary one (its right-click). The Mac selects the word under
 * such a press (Chromium does it in the `contextmenu` event's default action, after its listeners), so that word is not a selection the user made to read, attach or mark. A press is live from its pointerdown
 * until its release plus a short grace for the selection changes it queued (or until a primary press begins, when the native menu swallowed the release): a key pressed meanwhile does not end it.
 */
export const isContextPress = (e: { button: number; ctrlKey: boolean }, platform: string): boolean => e.button !== 0 || (platform === 'darwin' && e.ctrlKey);

/** How long after its release a context press still owns the selection changes it queued: the system's word is announced a task or two after the press. */
export const PRESS_GRACE_MS = 300;

export interface SecondaryPress {
  /** A context press is down, or was released less than `PRESS_GRACE_MS` ago. */
  isLive(now?: number): boolean;
  /** A pointerdown: whether it is a context press (a primary press ends one at once). */
  down(e: { button: number; ctrlKey: boolean }, platform: string): boolean;
  /** A pointerup or pointercancel: whether a context press was down (it keeps its grace). */
  up(now?: number): boolean;
  /** The user's own keyboard pick begins: a press whose release the native menu swallowed is over. */
  end(): void;
}

export function createSecondaryPress(): SecondaryPress {
  let down = false;
  let releasedAt: number | null = null;
  return {
    isLive(now = Date.now()) {
      return down || (releasedAt !== null && now - releasedAt < PRESS_GRACE_MS);
    },
    down(e, platform) {
      down = isContextPress(e, platform);
      releasedAt = null;
      return down;
    },
    up(now = Date.now()) {
      const was = down;
      down = false;
      if (was) releasedAt = now;
      return was;
    },
    end() {
      down = false;
      releasedAt = null;
    },
  };
}
