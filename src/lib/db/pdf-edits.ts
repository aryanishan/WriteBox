import { db } from './dexie';
import type { PdfEditSession, PdfTextBlock } from '@/shared/types/pdf-edit';
import { generateId } from '@/shared/utils';

export async function createPdfEditSession(
  fileName: string,
  pdfData: ArrayBuffer,
  totalPages: number,
  blocksByPage: Record<number, PdfTextBlock[]> = {}
): Promise<PdfEditSession> {
  const now = Date.now();
  const session: PdfEditSession = {
    id: generateId(),
    fileName,
    pdfData,
    totalPages,
    blocksByPage,
    elementsByPage: {},
    signatures: [],
    createdAt: now,
    updatedAt: now,
    isDeleted: false,
  };
  await db.pdfEditSessions.add(session);
  return session;
}

export async function updatePdfEditSession(
  id: string,
  updates: Partial<
    Pick<
      PdfEditSession,
      | 'fileName'
      | 'pdfData'
      | 'totalPages'
      | 'blocksByPage'
      | 'elementsByPage'
      | 'signatures'
      | 'watermark'
      | 'headerFooter'
      | 'metadata'
    >
  >
): Promise<void> {
  await db.pdfEditSessions.update(id, {
    ...updates,
    updatedAt: Date.now(),
  });
}

export async function deletePdfEditSession(id: string): Promise<void> {
  await db.pdfEditSessions.update(id, {
    isDeleted: true,
    updatedAt: Date.now(),
  });
}
