import { createContext } from 'react';

/**
 * The tutor's polite live region (`tutor-said`, Conversation's — it stands before any word it says): what a part of the column tells it is said
 * once, as a decided card's line ("노트로 저장했습니다 · 42쪽 ¶3") — a line that became a live region in the same change as its words would not
 * be. Outside a conversation it says nothing.
 */
export const TutorSay = createContext<(text: string) => void>(() => {});
