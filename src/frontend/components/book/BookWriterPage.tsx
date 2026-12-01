'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEditor, EditorContent, type JSONContent, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Placeholder from '@tiptap/extension-placeholder';
import CharacterCount from '@tiptap/extension-character-count';
import TextColor from '@tiptap/extension-color';
import { TextStyle } from '@tiptap/extension-text-style';
import Highlight from '@tiptap/extension-highlight';
import FontFamily from '@tiptap/extension-font-family';
import { db } from '@/lib/db/dexie';
import {
  createWrittenBook,
  createEmptySpread,
  updateWrittenBook,
  deleteWrittenBook,
} from '@/lib/db/written-books';
import { useTheme } from '@/frontend/contexts/ThemeProvider';
import { BrandLogo } from '@/frontend/components/ui/BrandLogo';
import type { BookPaperStyle, BookSpread, WrittenBook } from '@/shared/types/written-book';
import { cn, formatRelativeTime } from '@/shared/utils';
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  Bold,
  Italic,
  Underline as UnderlineIcon,
  Heading1,
  Heading2,
  List,
  ListOrdered,
  Quote,
  Undo,
  Redo,
  Sun,
  Moon,
  Download,
  PanelLeftClose,
  PanelLeftOpen,
  Highlighter,
  Type,
} from 'lucide-react';
import { toast } from 'sonner';

const PAPER_STYLES: {
  id: BookPaperStyle;
  label: string;
  bg: string;
  text: string;
  ruled?: boolean;
}[] = [
  { id: 'cream', label: 'Classic Cream', bg: '#fcf9f2', text: '#24201a' },
  { id: 'white', label: 'Crisp White', bg: '#ffffff', text: '#1a1a2e' },
  { id: 'lined', label: 'Ruled Paper', bg: '#fffdf7', text: '#1f2937', ruled: true },
  { id: 'dark', label: 'Night Ink', bg: '#16161d', text: '#e5e7eb' },
];

const BOOK_FONTS = [
  { label: 'Serif (Georgia)', value: 'Georgia' },
  { label: 'Sans (Inter)', value: 'Inter' },
  { label: 'Mono (Courier)', value: 'Courier New' },
  { label: 'Classic (Times)', value: 'Times New Roman' },
];

export function BookWriterPage() {
  const { resolvedTheme, setTheme } = useTheme();
  const books = useLiveQuery(async () => {
    const all = await db.writtenBooks.toArray();
    return all.filter(b => !b.isDeleted).sort((a, b) => b.updatedAt - a.updatedAt);
  });

  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const [spreadIndex, setSpreadIndex] = useState(0);
  const [activeSide, setActiveSide] = useState<'left' | 'right'>('left');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [pageTurnAnim, setPageTurnAnim] = useState<'next' | 'prev' | null>(null);
  const [saveLabel, setSaveLabel] = useState('Saved');

  const activeBook: WrittenBook | null =
    books?.find(b => b.id === selectedBookId) ?? books?.[0] ?? null;

  const currentSpread: BookSpread | null =
    activeBook?.spreads[spreadIndex] ?? activeBook?.spreads[0] ?? null;

  const isLoadingSpreadRef = useRef(false);
  const lastSyncKeyRef = useRef<string>('');
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Auto-create an initial book once loaded if none exists
  useEffect(() => {
    if (!books) return;
    if (books.length === 0) {
      void createWrittenBook('My First Book').then(created => {
        setSelectedBookId(created.id);
        setSpreadIndex(0);
      });
    } else if (!selectedBookId) {
      queueMicrotask(() => setSelectedBookId(books[0].id));
    }
  }, [books, selectedBookId]);

  const persistSpreadContent = useCallback(
    (side: 'left' | 'right', json: JSONContent) => {
      if (!activeBook || !currentSpread) return;
      setSaveLabel('Saving...');
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);

      const bookId = activeBook.id;
      const spreadId = currentSpread.id;
      const latestSpreads = activeBook.spreads.map(sp =>
        sp.id === spreadId
          ? {
              ...sp,
              leftContent: side === 'left' ? json : sp.leftContent,
              rightContent: side === 'right' ? json : sp.rightContent,
            }
          : sp
      );

      saveTimerRef.current = setTimeout(async () => {
        await updateWrittenBook(bookId, { spreads: latestSpreads });
        setSaveLabel('Saved');
      }, 350);
    },
    [activeBook, currentSpread]
  );

  const leftEditor = useEditor({
    extensions: [
      StarterKit,
      Underline,
      Placeholder.configure({ placeholder: 'Write on the left page...' }),
      CharacterCount,
      TextStyle,
      TextColor,
      Highlight.configure({ multicolor: true }),
      FontFamily,
    ],
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: 'tiptap-editor book-page-editor focus:outline-none',
      },
    },
    onFocus: () => setActiveSide('left'),
    onUpdate: ({ editor }) => {
      if (isLoadingSpreadRef.current) return;
      persistSpreadContent('left', editor.getJSON());
    },
  });

  const rightEditor = useEditor({
    extensions: [
      StarterKit,
      Underline,
      Placeholder.configure({ placeholder: 'Continue writing on the right page...' }),
      CharacterCount,
      TextStyle,
      TextColor,
      Highlight.configure({ multicolor: true }),
      FontFamily,
    ],
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: 'tiptap-editor book-page-editor focus:outline-none',
      },
    },
    onFocus: () => setActiveSide('right'),
    onUpdate: ({ editor }) => {
      if (isLoadingSpreadRef.current) return;
      persistSpreadContent('right', editor.getJSON());
    },
  });

  // Sync editors when activeBook or spreadIndex changes
  useEffect(() => {
    if (!activeBook || !currentSpread || !leftEditor || !rightEditor) return;
    const key = `${activeBook.id}:${currentSpread.id}`;
    if (lastSyncKeyRef.current === key) return;
    lastSyncKeyRef.current = key;

    isLoadingSpreadRef.current = true;
    leftEditor.commands.setContent(currentSpread.leftContent);
    rightEditor.commands.setContent(currentSpread.rightContent);
    requestAnimationFrame(() => {
      isLoadingSpreadRef.current = false;
    });
  }, [activeBook, currentSpread, leftEditor, rightEditor]);

  const activeEditor: Editor | null = activeSide === 'right' ? rightEditor : leftEditor;

  // Turn forward — moves to next spread, or appends TWO new empty pages automatically!
  const handleTurnPageNext = useCallback(async () => {
    if (!activeBook) return;
    setPageTurnAnim('next');
    setTimeout(() => setPageTurnAnim(null), 220);

    if (spreadIndex < activeBook.spreads.length - 1) {
      setSpreadIndex(spreadIndex + 1);
    } else {
      const freshSpread = createEmptySpread();
      const nextSpreads = [...activeBook.spreads, freshSpread];
      await updateWrittenBook(activeBook.id, { spreads: nextSpreads });
      setSpreadIndex(nextSpreads.length - 1);
      toast.success(`Opened pages ${nextSpreads.length * 2 - 1}–${nextSpreads.length * 2}`);
    }
    setActiveSide('left');
  }, [activeBook, spreadIndex]);

  const handleTurnPagePrev = useCallback(() => {
    if (spreadIndex <= 0) return;
    setPageTurnAnim('prev');
    setTimeout(() => setPageTurnAnim(null), 220);
    setSpreadIndex(spreadIndex - 1);
    setActiveSide('left');
  }, [spreadIndex]);

  // Keyboard shortcuts: Alt+Right / Alt+Left to turn pages
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        void handleTurnPageNext();
      } else if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        handleTurnPagePrev();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleTurnPageNext, handleTurnPagePrev]);

  const handleCreateBook = async () => {
    const num = (books?.length ?? 0) + 1;
    const created = await createWrittenBook(`Book ${num}`);
    setSelectedBookId(created.id);
    setSpreadIndex(0);
    toast.success(`Created "${created.title}"`);
  };

  const handleDeleteBook = async (id: string, title: string) => {
    if (!window.confirm(`Delete "${title}"?`)) return;
    await deleteWrittenBook(id);
    if (selectedBookId === id) {
      setSelectedBookId(null);
      setSpreadIndex(0);
    }
    toast.success('Book deleted');
  };

  const handleExportPdf = async () => {
    if (!activeBook) return;
    const el = document.getElementById('book-spread-export');
    if (!el) return;
    try {
      const html2pdf = (await import('html2pdf.js')).default;
      const slug = (activeBook.title || 'book').replace(/\s+/g, '-').toLowerCase();
      await html2pdf()
        .set({
          margin: 8,
          filename: `${slug}-pages-${spreadIndex * 2 + 1}-${spreadIndex * 2 + 2}.pdf`,
          image: { type: 'jpeg' as const, quality: 0.96 },
          html2canvas: { scale: 2, useCORS: true, logging: false },
          jsPDF: { unit: 'mm' as const, format: 'a4' as const, orientation: 'landscape' as const },
        })
        .from(el)
        .save();
      toast.success('Exported open book spread as PDF');
    } catch {
      toast.error('Export failed');
    }
  };

  const paper = PAPER_STYLES.find(p => p.id === (activeBook?.paperStyle ?? 'cream')) ?? PAPER_STYLES[0];
  const leftPageNum = spreadIndex * 2 + 1;
  const rightPageNum = spreadIndex * 2 + 2;
  const totalPages = (activeBook?.spreads.length ?? 1) * 2;

  return (
    <div className="h-screen flex flex-col bg-[var(--color-bg-secondary)] overflow-hidden">
      {/* Top Navbar */}
      <header className="flex items-center justify-between px-4 py-2 border-b border-[var(--color-border)] bg-[var(--color-surface)] shrink-0 gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/"
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] transition-colors"
            title="Back to Home"
          >
            <ArrowLeft size={18} />
          </Link>
          <BrandLogo size="sm" />
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-semibold text-[var(--color-text-muted)] uppercase tracking-wider hidden sm:inline">
              Book Mode
            </span>
            <span className="text-[var(--color-border)] hidden sm:inline">/</span>
            {activeBook && (
              <input
                type="text"
                value={activeBook.title}
                onChange={e => void updateWrittenBook(activeBook.id, { title: e.target.value })}
                className="text-sm font-semibold bg-transparent text-[var(--color-text-primary)] outline-none border-b border-transparent focus:border-[var(--color-accent)] px-1 py-0.5 max-w-[200px] truncate"
                placeholder="Book Title"
              />
            )}
          </div>
          <span className="text-[11px] text-[var(--color-text-muted)] hidden md:inline">
            {saveLabel}
          </span>
        </div>

        {/* Center Page Turn Bar */}
        <div className="flex items-center gap-1.5 bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded-[var(--radius-md)] px-1.5 py-1">
          <button
            type="button"
            onClick={handleTurnPagePrev}
            disabled={spreadIndex === 0}
            className="flex items-center gap-1 px-2 py-1 rounded-[var(--radius-sm)] text-xs font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] disabled:opacity-35 cursor-pointer transition-colors"
            title="Previous two pages (Alt+Left)"
          >
            <ChevronLeft size={14} />
            <span className="hidden sm:inline">Prev</span>
          </button>

          <span className="text-xs font-medium text-[var(--color-text-primary)] px-2 tabular-nums">
            Pages {leftPageNum}–{rightPageNum} <span className="text-[var(--color-text-muted)]">/ {totalPages}</span>
          </span>

          <button
            type="button"
            onClick={() => void handleTurnPageNext()}
            className="flex items-center gap-1 px-2.5 py-1 rounded-[var(--radius-sm)] text-xs font-medium bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-hover)] cursor-pointer transition-colors"
            title="Turn page to next two blank pages (Alt+Right)"
          >
            <span>Turn Page</span>
            <ChevronRight size={14} />
          </button>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          {activeBook && (
            <select
              value={activeBook.paperStyle}
              onChange={e =>
                void updateWrittenBook(activeBook.id, {
                  paperStyle: e.target.value as BookPaperStyle,
                })
              }
              className="hidden sm:block text-xs px-2 py-1.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-[var(--color-text-secondary)] outline-none cursor-pointer"
              title="Book paper style"
            >
              {PAPER_STYLES.map(p => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={handleExportPdf}
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
            title="Export spread as PDF"
          >
            <Download size={17} />
          </button>

          <button
            type="button"
            onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
            title="Toggle theme"
          >
            {resolvedTheme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>

          <button
            type="button"
            onClick={() => setDrawerOpen(v => !v)}
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
            title={drawerOpen ? 'Collapse book library' : 'Show book library'}
          >
            {drawerOpen ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
          </button>
        </div>
      </header>

      {/* Upper Book Formatting Bar */}
      {activeEditor && (
        <div className="flex items-center justify-center gap-1 px-4 py-1.5 border-b border-[var(--color-border)] bg-[var(--color-surface)] flex-wrap shrink-0">
          <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-[var(--color-accent-light)] text-[var(--color-accent)] mr-1">
            Editing: {activeSide === 'left' ? `Page ${leftPageNum}` : `Page ${rightPageNum}`}
          </span>

          <button
            type="button"
            onClick={() => activeEditor.chain().focus().toggleHeading({ level: 1 }).run()}
            className={cn(
              'p-1.5 rounded cursor-pointer',
              activeEditor.isActive('heading', { level: 1 })
                ? 'bg-[var(--color-accent-light)] text-[var(--color-accent)]'
                : 'text-[var(--color-text-tertiary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Chapter Heading (H1)"
          >
            <Heading1 size={15} />
          </button>
          <button
            type="button"
            onClick={() => activeEditor.chain().focus().toggleHeading({ level: 2 }).run()}
            className={cn(
              'p-1.5 rounded cursor-pointer',
              activeEditor.isActive('heading', { level: 2 })
                ? 'bg-[var(--color-accent-light)] text-[var(--color-accent)]'
                : 'text-[var(--color-text-tertiary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Section Heading (H2)"
          >
            <Heading2 size={15} />
          </button>

          <div className="w-px h-4 bg-[var(--color-border)] mx-1" />

          <button
            type="button"
            onClick={() => activeEditor.chain().focus().toggleBold().run()}
            className={cn(
              'p-1.5 rounded cursor-pointer',
              activeEditor.isActive('bold')
                ? 'bg-[var(--color-accent-light)] text-[var(--color-accent)]'
                : 'text-[var(--color-text-tertiary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Bold"
          >
            <Bold size={15} />
          </button>
          <button
            type="button"
            onClick={() => activeEditor.chain().focus().toggleItalic().run()}
            className={cn(
              'p-1.5 rounded cursor-pointer',
              activeEditor.isActive('italic')
                ? 'bg-[var(--color-accent-light)] text-[var(--color-accent)]'
                : 'text-[var(--color-text-tertiary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Italic"
          >
            <Italic size={15} />
          </button>
          <button
            type="button"
            onClick={() => activeEditor.chain().focus().toggleUnderline().run()}
            className={cn(
              'p-1.5 rounded cursor-pointer',
              activeEditor.isActive('underline')
                ? 'bg-[var(--color-accent-light)] text-[var(--color-accent)]'
                : 'text-[var(--color-text-tertiary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Underline"
          >
            <UnderlineIcon size={15} />
          </button>
          <button
            type="button"
            onClick={() => activeEditor.chain().focus().toggleHighlight({ color: '#fef08a' }).run()}
            className={cn(
              'p-1.5 rounded cursor-pointer',
              activeEditor.isActive('highlight')
                ? 'bg-[var(--color-accent-light)] text-[var(--color-accent)]'
                : 'text-[var(--color-text-tertiary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Highlight"
          >
            <Highlighter size={15} />
          </button>

          <div className="w-px h-4 bg-[var(--color-border)] mx-1" />

          <div className="flex items-center gap-1">
            <Type size={13} className="text-[var(--color-text-muted)]" />
            <select
              onChange={e =>
                e.target.value
                  ? activeEditor.chain().focus().setFontFamily(e.target.value).run()
                  : activeEditor.chain().focus().unsetFontFamily().run()
              }
              defaultValue="Georgia"
              className="text-xs px-1.5 py-1 rounded border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-[var(--color-text-secondary)] outline-none cursor-pointer"
            >
              {BOOK_FONTS.map(f => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>

          <div className="w-px h-4 bg-[var(--color-border)] mx-1" />

          <button
            type="button"
            onClick={() => activeEditor.chain().focus().toggleBulletList().run()}
            className={cn(
              'p-1.5 rounded cursor-pointer',
              activeEditor.isActive('bulletList')
                ? 'bg-[var(--color-accent-light)] text-[var(--color-accent)]'
                : 'text-[var(--color-text-tertiary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Bullet list"
          >
            <List size={15} />
          </button>
          <button
            type="button"
            onClick={() => activeEditor.chain().focus().toggleOrderedList().run()}
            className={cn(
              'p-1.5 rounded cursor-pointer',
              activeEditor.isActive('orderedList')
                ? 'bg-[var(--color-accent-light)] text-[var(--color-accent)]'
                : 'text-[var(--color-text-tertiary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Numbered list"
          >
            <ListOrdered size={15} />
          </button>
          <button
            type="button"
            onClick={() => activeEditor.chain().focus().toggleBlockquote().run()}
            className={cn(
              'p-1.5 rounded cursor-pointer',
              activeEditor.isActive('blockquote')
                ? 'bg-[var(--color-accent-light)] text-[var(--color-accent)]'
                : 'text-[var(--color-text-tertiary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Quote"
          >
            <Quote size={15} />
          </button>

          <div className="w-px h-4 bg-[var(--color-border)] mx-1" />

          <button
            type="button"
            onClick={() => activeEditor.chain().focus().undo().run()}
            className="p-1.5 rounded text-[var(--color-text-tertiary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
            title="Undo"
          >
            <Undo size={15} />
          </button>
          <button
            type="button"
            onClick={() => activeEditor.chain().focus().redo().run()}
            className="p-1.5 rounded text-[var(--color-text-tertiary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
            title="Redo"
          >
            <Redo size={15} />
          </button>
        </div>
      )}

      {/* Body: Left Book Shelf + Open Two-Page Spread */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Books Shelf */}
        {drawerOpen && (
          <aside className="w-60 border-r border-[var(--color-border)] bg-[var(--sidebar-bg)] flex flex-col shrink-0">
            <div className="p-3 border-b border-[var(--color-border)] flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                Your Books
              </span>
              <button
                type="button"
                onClick={handleCreateBook}
                className="flex items-center gap-1 px-2 py-1 rounded-[var(--radius-sm)] bg-[var(--color-accent)] text-white text-xs font-medium hover:bg-[var(--color-accent-hover)] cursor-pointer"
              >
                <Plus size={12} />
                <span>New Book</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1 custom-scrollbar">
              {books?.map(book => {
                const isSelected = activeBook?.id === book.id;
                return (
                  <div
                    key={book.id}
                    onClick={() => {
                      setSelectedBookId(book.id);
                      setSpreadIndex(0);
                    }}
                    className={cn(
                      'flex items-center justify-between px-2.5 py-2 rounded-[var(--radius-md)] cursor-pointer group transition-colors',
                      isSelected
                        ? 'bg-[var(--color-accent-light)] text-[var(--color-accent)]'
                        : 'hover:bg-[var(--color-bg-hover)] text-[var(--color-text-secondary)]'
                    )}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <BookOpen size={14} className="shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium truncate">{book.title || 'Untitled Book'}</p>
                        <p className="text-[10px] text-[var(--color-text-muted)]">
                          {book.spreads.length * 2} pages · {formatRelativeTime(book.updatedAt)}
                        </p>
                      </div>
                    </div>

                    {books.length > 1 && (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          void handleDeleteBook(book.id, book.title);
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1 rounded text-[var(--color-text-muted)] hover:text-[var(--color-error)] hover:bg-[var(--color-error-bg)] cursor-pointer"
                        title="Delete Book"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </aside>
        )}

        {/* Open Two-Page Book Workspace */}
        <main className="flex-1 flex items-center justify-center p-4 md:p-6 overflow-auto">
          <div
            id="book-spread-export"
            className={cn(
              'w-full max-w-6xl h-full max-h-[780px] min-h-[480px] grid grid-cols-1 md:grid-cols-2 rounded-[var(--radius-lg)] border border-[var(--color-border)] shadow-[0_14px_40px_-10px_rgba(15,23,42,0.18)] overflow-hidden relative transition-transform duration-200',
              pageTurnAnim === 'next' && 'scale-[0.995]',
              pageTurnAnim === 'prev' && 'scale-[0.995]'
            )}
            style={{
              backgroundColor: paper.bg,
              color: paper.text,
            }}
          >
            {/* LEFT PAGE */}
            <section
              onClick={() => leftEditor?.commands.focus()}
              className={cn(
                'relative flex flex-col h-full p-7 md:p-10 overflow-hidden cursor-text border-b md:border-b-0 md:border-r border-[var(--color-border)]',
                activeSide === 'left' && 'ring-1 ring-inset ring-[var(--color-accent)]/25'
              )}
              style={{
                backgroundImage: paper.ruled
                  ? 'repeating-linear-gradient(transparent, transparent 27px, rgba(148,163,184,0.28) 28px)'
                  : undefined,
                boxShadow: 'inset -18px 0 24px -20px rgba(0, 0, 0, 0.16)',
              }}
            >
              <div className="flex items-center justify-between text-[11px] uppercase tracking-wider opacity-50 mb-4 select-none">
                <span>{activeBook?.title || 'Book'}</span>
                <span>Left Page</span>
              </div>

              <div className="flex-1 overflow-y-auto no-scrollbar pr-1">
                <EditorContent editor={leftEditor} />
              </div>

              <div className="pt-3 mt-2 flex items-center justify-between text-xs opacity-60 select-none">
                {spreadIndex > 0 ? (
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      handleTurnPagePrev();
                    }}
                    className="flex items-center gap-1 px-2 py-0.5 rounded hover:bg-black/5 cursor-pointer"
                  >
                    <ChevronLeft size={13} />
                    <span>Prev spread</span>
                  </button>
                ) : (
                  <span />
                )}
                <span className="font-serif tabular-nums">{leftPageNum}</span>
              </div>
            </section>

            {/* CENTER BOOK SPINE LINE (Desktop) */}
            <div
              aria-hidden="true"
              className="hidden md:block pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[3px] z-10"
              style={{
                background:
                  'linear-gradient(to right, rgba(0,0,0,0.08), rgba(0,0,0,0.22), rgba(0,0,0,0.08))',
              }}
            />

            {/* RIGHT PAGE */}
            <section
              onClick={() => rightEditor?.commands.focus()}
              className={cn(
                'relative flex flex-col h-full p-7 md:p-10 overflow-hidden cursor-text',
                activeSide === 'right' && 'ring-1 ring-inset ring-[var(--color-accent)]/25'
              )}
              style={{
                backgroundImage: paper.ruled
                  ? 'repeating-linear-gradient(transparent, transparent 27px, rgba(148,163,184,0.28) 28px)'
                  : undefined,
                boxShadow: 'inset 18px 0 24px -20px rgba(0, 0, 0, 0.16)',
              }}
            >
              <div className="flex items-center justify-between text-[11px] uppercase tracking-wider opacity-50 mb-4 select-none">
                <span>Right Page</span>
                <span>Spread {spreadIndex + 1}</span>
              </div>

              <div className="flex-1 overflow-y-auto no-scrollbar pl-1">
                <EditorContent editor={rightEditor} />
              </div>

              <div className="pt-3 mt-2 flex items-center justify-between text-xs opacity-65 select-none">
                <span className="font-serif tabular-nums">{rightPageNum}</span>
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    void handleTurnPageNext();
                  }}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--color-accent)]/10 text-[var(--color-accent)] hover:bg-[var(--color-accent)] hover:text-white font-medium transition-colors cursor-pointer"
                  title="Turn to next two empty pages"
                >
                  <span>Turn Page</span>
                  <ChevronRight size={13} />
                </button>
              </div>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
