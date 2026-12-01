import type { JSONContent } from '@tiptap/react';

export type BookPaperStyle = 'cream' | 'white' | 'lined' | 'dark';

export interface BookSpread {
  id: string;
  leftContent: JSONContent;
  rightContent: JSONContent;
}

export interface WrittenBook {
  id: string;
  title: string;
  author: string;
  paperStyle: BookPaperStyle;
  spreads: BookSpread[];
  createdAt: number;
  updatedAt: number;
  isDeleted: boolean;
}
