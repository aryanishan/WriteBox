import Dexie, { type EntityTable } from 'dexie';
import type { Note } from '@/shared/types/note';
import type { Book, Chapter } from '@/shared/types/book';
import type { Collection } from '@/shared/types/collection';
import type { WrittenBook } from '@/shared/types/written-book';
import type { PdfSession } from '@/shared/types/pdf-session';
import type { PdfEditSession } from '@/shared/types/pdf-edit';

/**
 * WriteBox / ScratchPen IndexedDB database via Dexie.
 *
 * Schema:
 *   notes           — primary note storage + optional canvasElements
 *   books           — user books
 *   chapters        — chapters within books
 *   collections     — custom user collections
 *   writtenBooks    — two-page spread books for Book Writing mode
 *   pdfSessions     — imported PDFs, page drawings, and teacher explanations
 *   pdfEditSessions — imported PDFs with detected fonts & editable text blocks
 */
class WriteBoxDB extends Dexie {
  notes!: EntityTable<Note, 'id'>;
  books!: EntityTable<Book, 'id'>;
  chapters!: EntityTable<Chapter, 'id'>;
  collections!: EntityTable<Collection, 'id'>;
  writtenBooks!: EntityTable<WrittenBook, 'id'>;
  pdfSessions!: EntityTable<PdfSession, 'id'>;
  pdfEditSessions!: EntityTable<PdfEditSession, 'id'>;

  constructor() {
    super('WriteBoxDB');

    this.version(1).stores({
      notes: 'id, title, updatedAt, createdAt, isFavorite, isDeleted, syncStatus',
    });

    this.version(2).stores({
      notes: 'id, title, updatedAt, createdAt, isFavorite, isDeleted, syncStatus, userId, cloudSyncedAt',
    });

    this.version(3).stores({
      notes: 'id, title, updatedAt, createdAt, isFavorite, isDeleted, syncStatus, userId, cloudSyncedAt, chapterId',
      books: 'id, title, updatedAt, createdAt, isDeleted, syncStatus, userId, cloudSyncedAt',
      chapters: 'id, bookId, title, updatedAt, createdAt, isDeleted, syncStatus, userId, cloudSyncedAt',
    });

    this.version(4).stores({
      notes: 'id, title, updatedAt, createdAt, isFavorite, isDeleted, syncStatus, userId, cloudSyncedAt, chapterId, *collectionIds',
      books: 'id, title, updatedAt, createdAt, isDeleted, syncStatus, userId, cloudSyncedAt',
      chapters: 'id, bookId, title, updatedAt, createdAt, isDeleted, syncStatus, userId, cloudSyncedAt',
      collections: 'id, name, createdAt, updatedAt, isDeleted',
    });

    this.version(5).stores({
      notes: 'id, title, updatedAt, createdAt, isFavorite, isDeleted, syncStatus, userId, cloudSyncedAt, chapterId, *collectionIds',
      books: 'id, title, updatedAt, createdAt, isDeleted, syncStatus, userId, cloudSyncedAt',
      chapters: 'id, bookId, title, updatedAt, createdAt, isDeleted, syncStatus, userId, cloudSyncedAt',
      collections: 'id, name, createdAt, updatedAt, isDeleted',
      writtenBooks: 'id, title, createdAt, updatedAt, isDeleted',
      pdfSessions: 'id, fileName, createdAt, updatedAt, isDeleted',
    });

    this.version(6).stores({
      notes: 'id, title, updatedAt, createdAt, isFavorite, isDeleted, syncStatus, userId, cloudSyncedAt, chapterId, *collectionIds',
      books: 'id, title, updatedAt, createdAt, isDeleted, syncStatus, userId, cloudSyncedAt',
      chapters: 'id, bookId, title, updatedAt, createdAt, isDeleted, syncStatus, userId, cloudSyncedAt',
      collections: 'id, name, createdAt, updatedAt, isDeleted',
      writtenBooks: 'id, title, createdAt, updatedAt, isDeleted',
      pdfSessions: 'id, fileName, createdAt, updatedAt, isDeleted',
      pdfEditSessions: 'id, fileName, createdAt, updatedAt, isDeleted',
    });
  }
}

/** Singleton database instance */
export const db = new WriteBoxDB();
