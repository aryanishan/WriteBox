'use client';

import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db/dexie';
import type { Note, NoteFilter } from '@/shared/types/note';

/**
 * Reactive hook for note lists. Re-renders automatically when IndexedDB changes.
 */
export function useNotes(filter: NoteFilter = 'all', collectionId?: string | null) {
  const notes = useLiveQuery(async () => {
    const raw = await db.notes.toArray();

    if (filter === 'trash') {
      return raw
        .filter(n => n.isDeleted)
        .sort((a, b) => b.updatedAt - a.updatedAt);
    }

    const active = raw.filter(n => !n.isDeleted);

    if (collectionId) {
      return active
        .filter(n => n.collectionIds?.includes(collectionId))
        .sort((a, b) => b.updatedAt - a.updatedAt);
    }

    // Independent notes when viewing general list, or all favorites/recent across workspace
    const scope = filter === 'all' ? active.filter(n => !n.chapterId) : active;
    let filtered: Note[];

    switch (filter) {
      case 'favorites':
        filtered = scope.filter(n => n.isFavorite);
        break;
      case 'recent': {
        const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
        filtered = scope.filter(n => n.updatedAt >= weekAgo);
        break;
      }
      case 'all':
      default:
        filtered = scope;
    }

    return filtered.sort((a, b) => b.updatedAt - a.updatedAt);
  }, [filter, collectionId]);

  return notes ?? [];
}

/**
 * Reactive hook for a single note by ID.
 */
export function useNote(id: string | null) {
  const note = useLiveQuery(
    async () => {
      if (!id) return null;
      return db.notes.get(id);
    },
    [id]
  );

  return note ?? null;
}

/**
 * Reactive hook for user collections.
 */
export function useCollections() {
  const collections = useLiveQuery(async () => {
    const all = await db.collections.toArray();
    return all.filter(c => !c.isDeleted).sort((a, b) => a.createdAt - b.createdAt);
  });

  return collections ?? [];
}
