/** What the pop-over's note field does when the record's text in the store is not the one it last knew (spec 6.5; Task 13). */
export type PopoverRefresh = { kind: 'none' } | { kind: 'adopt'; text: string } | { kind: 'notice'; text: string };

export interface RefreshInput {
  /** The text in the field now. */
  field: string;
  /** The text last handed to the store by this pop-over. */
  sent: string;
  /** The store's text when this pop-over last looked (opening, or its last refresh). */
  known: string;
  /** The field has the focus. */
  focused: boolean;
  /** The store's text now. */
  stored: string;
}

/**
 * A text this pop-over sent itself comes back as the store's text and is no news. Any other change (an undo, another window's save) is taken
 * into the field when nobody is typing in it; while someone is (the focus is there, or the field holds what was not sent yet) the draft stays and
 * the newer text is offered as a notice.
 */
export function popoverRefresh(i: RefreshInput): PopoverRefresh {
  if (i.stored === i.known || i.stored === i.sent || i.stored === i.field) return { kind: 'none' };
  return i.focused || i.field !== i.sent ? { kind: 'notice', text: i.stored } : { kind: 'adopt', text: i.stored };
}
