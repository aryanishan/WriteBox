import { db } from './dexie';
import type { Collection } from '@/shared/types/collection';
import { generateId } from '@/shared/utils';

export const COLLECTION_COLORS = [
  '#4f46e5',
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#ec4899',
  '#8b5cf6',
  '#64748b',
];

export async function createCollection(
  name: string,
  color: string = COLLECTION_COLORS[0]
): Promise<Collection> {
  const now = Date.now();
  const collection: Collection = {
    id: generateId(),
    name: name.trim() || 'Untitled Collection',
    color,
    createdAt: now,
    updatedAt: now,
    isDeleted: false,
  };
  await db.collections.add(collection);
  return collection;
}

export async function getAllCollections(): Promise<Collection[]> {
  const all = await db.collections.toArray();
  return all.filter(c => !c.isDeleted).sort((a, b) => a.createdAt - b.createdAt);
}

export async function updateCollection(
  id: string,
  updates: Partial<Pick<Collection, 'name' | 'color'>>
): Promise<void> {
  await db.collections.update(id, {
    ...updates,
    updatedAt: Date.now(),
  });
}

export async function deleteCollection(id: string): Promise<void> {
  await db.collections.update(id, {
    isDeleted: true,
    updatedAt: Date.now(),
  });

  // Detach from notes cleanly
  const allNotes = await db.notes.toArray();
  for (const note of allNotes) {
    if (note.collectionIds?.includes(id)) {
      await db.notes.update(note.id, {
        collectionIds: note.collectionIds.filter(cid => cid !== id),
      });
    }
  }
}

export async function toggleNoteInCollection(
  noteId: string,
  collectionId: string
): Promise<boolean> {
  const note = await db.notes.get(noteId);
  if (!note) return false;
  const current = note.collectionIds ?? [];
  const exists = current.includes(collectionId);
  const next = exists
    ? current.filter(id => id !== collectionId)
    : [...current, collectionId];
  await db.notes.update(noteId, {
    collectionIds: next,
    updatedAt: Date.now(),
  });
  return !exists;
}
