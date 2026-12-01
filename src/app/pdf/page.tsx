import type { Metadata } from 'next';
import { PdfAnnotatorPage } from '@/frontend/components/pdf/PdfAnnotatorPage';

export const metadata: Metadata = {
  title: 'PDF Annotator — ScratchPen',
  description:
    'Import PDFs, highlight with markers, draw directly on pages, and write explanations in the right sidebar.',
};

export default function PdfPage() {
  return <PdfAnnotatorPage />;
}
