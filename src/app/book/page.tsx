import type { Metadata } from 'next';
import { BookWriterPage } from '@/frontend/components/book/BookWriterPage';

export const metadata: Metadata = {
  title: 'Book Writing — ScratchPen',
  description:
    'Write in a classic two-page open book layout with center spine and page turning.',
};

export default function BookPage() {
  return <BookWriterPage />;
}
