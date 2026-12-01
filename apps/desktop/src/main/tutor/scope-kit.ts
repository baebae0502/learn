import { newId, type MaterialKey } from '@learn/domain';
import type { OutlineSnapshot, ScopeMaterialInit, ScopeRegistry } from './scope';

/* Only the tests use this: the shapes a scope is opened with, in as few words as a case needs. */

export const SHA_OF = (key: MaterialKey): string => key.toLowerCase().charCodeAt(0).toString(16).padStart(2, '0').repeat(32);

export function pdfInit(key: MaterialKey, o: { itemId?: string; revisionId?: string; sha256?: string; title?: string; pageCount?: number; outline?: OutlineSnapshot | null; readerPage?: number | null; paragraphs?: boolean } = {}): ScopeMaterialInit {
  return {
    key, itemId: o.itemId ?? newId(), revisionId: o.revisionId ?? newId(), sha256: o.sha256 ?? SHA_OF(key), title: o.title ?? `Paper ${key}`,
    material: { kind: 'pdf', pageCount: o.pageCount ?? 12, outline: o.outline === undefined ? { entries: [], complete: true, total: 0 } : o.outline, readerPage: o.readerPage === undefined ? 0 : o.readerPage, paragraphs: o.paragraphs ?? false },
  };
}

export function timeInit(key: MaterialKey, o: { itemId?: string; revisionId?: string; sha256?: string; title?: string; media?: 'video' | 'audio'; durationMs?: number | null; readerMs?: number | null; track?: { assetId: string; sha256: string; language: string | null; cues: number } | null } = {}): ScopeMaterialInit {
  return {
    key, itemId: o.itemId ?? newId(), revisionId: o.revisionId ?? newId(), sha256: o.sha256 ?? SHA_OF(key), title: o.title ?? `Talk ${key}`,
    material: {
      kind: 'time', media: o.media ?? 'video', durationMs: o.durationMs === undefined ? 3_130_000 : o.durationMs, readerMs: o.readerMs === undefined ? 1_100_000 : o.readerMs,
      track: o.track === undefined ? { assetId: newId(), sha256: 'd'.repeat(64), language: 'ko', cues: 1480 } : o.track,
    },
  };
}

export const initOf = (materials: readonly ScopeMaterialInit[], o: { onScreen?: MaterialKey; bindMcpSession?: boolean; conversationId?: string } = {}): Parameters<ScopeRegistry['open']>[0] => ({
  conversationId: o.conversationId ?? newId(), materials, onScreen: o.onScreen ?? materials[0]!.key, bindMcpSession: o.bindMcpSession ?? true,
});
