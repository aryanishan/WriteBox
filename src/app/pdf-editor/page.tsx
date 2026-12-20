import type { Metadata } from 'next';
import { PdfEditorPage } from '@/frontend/components/pdf-editor/PdfEditorPage';

export const metadata: Metadata = {
  title: 'PDF Editor — ScratchPen',
  description:
    'Import PDFs, identify font family, style, and size, edit text blocks or batch-update typography, and export edited PDFs.',
};

export default function PdfEditorRoutePage() {
  return <PdfEditorPage />;
}
