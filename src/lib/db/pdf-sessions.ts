import { db } from './dexie';
import type { PdfSession } from '@/shared/types/pdf-session';
import { generateId } from '@/shared/utils';

export async function createPdfSession(
  fileName: string,
  pdfData: ArrayBuffer,
  totalPages: number
): Promise<PdfSession> {
  const now = Date.now();
  const session: PdfSession = {
    id: generateId(),
    fileName,
    pdfData,
    totalPages,
    annotations: {},
    pageExplanations: {},
    summaryNotes: '',
    keyPoints: [],
    createdAt: now,
    updatedAt: now,
    isDeleted: false,
  };
  await db.pdfSessions.add(session);
  return session;
}

export async function getPdfSessions(): Promise<PdfSession[]> {
  const all = await db.pdfSessions.toArray();
  return all.filter(s => !s.isDeleted).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function updatePdfSession(
  id: string,
  updates: Partial<
    Pick<
      PdfSession,
      'fileName' | 'annotations' | 'pageExplanations' | 'summaryNotes' | 'keyPoints' | 'roughWork'
    >
  >
): Promise<void> {
  await db.pdfSessions.update(id, {
    ...updates,
    updatedAt: Date.now(),
  });
}

export async function deletePdfSession(id: string): Promise<void> {
  await db.pdfSessions.update(id, {
    isDeleted: true,
    updatedAt: Date.now(),
  });
}
