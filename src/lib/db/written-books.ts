import { db } from './dexie';
import type { BookSpread, WrittenBook } from '@/shared/types/written-book';
import { generateId } from '@/shared/utils';

export function createEmptySpread(): BookSpread {
  return {
    id: generateId(),
    leftContent: { type: 'doc', content: [{ type: 'paragraph' }] },
    rightContent: { type: 'doc', content: [{ type: 'paragraph' }] },
  };
}

export async function createWrittenBook(
  title: string = 'Untitled Book',
  author: string = ''
): Promise<WrittenBook> {
  const now = Date.now();
  const book: WrittenBook = {
    id: generateId(),
    title,
    author,
    paperStyle: 'cream',
    spreads: [createEmptySpread()],
    createdAt: now,
    updatedAt: now,
    isDeleted: false,
  };
  await db.writtenBooks.add(book);
  return book;
}

export async function getWrittenBooks(): Promise<WrittenBook[]> {
  const all = await db.writtenBooks.toArray();
  return all.filter(b => !b.isDeleted).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function updateWrittenBook(
  id: string,
  updates: Partial<Pick<WrittenBook, 'title' | 'author' | 'paperStyle' | 'spreads'>>
): Promise<void> {
  await db.writtenBooks.update(id, {
    ...updates,
    updatedAt: Date.now(),
  });
}

export async function deleteWrittenBook(id: string): Promise<void> {
  await db.writtenBooks.update(id, {
    isDeleted: true,
    updatedAt: Date.now(),
  });
}
