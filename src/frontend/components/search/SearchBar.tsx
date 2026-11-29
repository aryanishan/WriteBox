'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { db } from '@/lib/db/dexie';
import { useAppState } from '@/frontend/contexts/AppStateProvider';
import { formatRelativeTime, getContentPreview } from '@/shared/utils';
import {
  Search,
  X,
  FileText,
  BookOpen,
  Folder,
  FolderKanban,
  ArrowUp,
  ArrowDown,
  CornerDownLeft,
} from 'lucide-react';
import type { Note } from '@/shared/types/note';

type SearchResultItem =
  | { kind: 'note'; id: string; title: string; subtitle: string; timestamp?: number; note: Note }
  | { kind: 'book'; id: string; title: string; subtitle: string }
  | { kind: 'chapter'; id: string; title: string; subtitle: string; bookId: string }
  | { kind: 'collection'; id: string; title: string; subtitle: string; color: string };

export function SearchBar() {
  const {
    searchOpen,
    setSearchOpen,
    setSelectedNoteId,
    setSidebarOpen,
    setActiveCollectionId,
  } = useAppState();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // Focus input when opened (defer state reset via microtask to satisfy react-hooks/set-state-in-effect)
  useEffect(() => {
    if (!searchOpen) return;
    queueMicrotask(() => {
      setQuery('');
      setResults([]);
      setSelectedIndex(0);
    });
    const t = setTimeout(() => inputRef.current?.focus(), 50);
    return () => clearTimeout(t);
  }, [searchOpen]);

  // Search across notes, books, chapters, and collections
  useEffect(() => {
    const timer = setTimeout(async () => {
      const q = query.toLowerCase().trim();
      if (!q) {
        setResults([]);
        return;
      }

      const [allNotes, allBooks, allChapters, allCollections] = await Promise.all([
        db.notes.toArray(),
        db.books.toArray(),
        db.chapters.toArray(),
        db.collections.toArray(),
      ]);

      const items: SearchResultItem[] = [];

      // Collections
      for (const col of allCollections) {
        if (!col.isDeleted && col.name.toLowerCase().includes(q)) {
          items.push({
            kind: 'collection',
            id: col.id,
            title: col.name,
            subtitle: 'Collection',
            color: col.color,
          });
        }
      }

      // Books
      const bookMap = new Map(allBooks.map(b => [b.id, b]));
      for (const book of allBooks) {
        if (!book.isDeleted && book.title.toLowerCase().includes(q)) {
          items.push({
            kind: 'book',
            id: book.id,
            title: book.title,
            subtitle: 'Book',
          });
        }
      }

      // Chapters
      for (const ch of allChapters) {
        if (!ch.isDeleted && ch.title.toLowerCase().includes(q)) {
          const parentBook = bookMap.get(ch.bookId);
          items.push({
            kind: 'chapter',
            id: ch.id,
            title: ch.title,
            subtitle: parentBook ? `Chapter in ${parentBook.title}` : 'Chapter',
            bookId: ch.bookId,
          });
        }
      }

      // Notes
      const matchingNotes = allNotes
        .filter(
          n =>
            !n.isDeleted &&
            (n.title.toLowerCase().includes(q) ||
              n.plainTextContent.toLowerCase().includes(q))
        )
        .sort((a, b) => b.updatedAt - a.updatedAt);

      for (const note of matchingNotes) {
        items.push({
          kind: 'note',
          id: note.id,
          title: note.title || 'Untitled',
          subtitle: getContentPreview(note.plainTextContent, 70) || 'Empty note',
          timestamp: note.updatedAt,
          note,
        });
      }

      setResults(items);
      setSelectedIndex(0);
    }, 120);

    return () => clearTimeout(timer);
  }, [query]);

  const handleSelect = useCallback(
    async (item: SearchResultItem) => {
      if (item.kind === 'note') {
        setSelectedNoteId(item.id);
      } else if (item.kind === 'collection') {
        setActiveCollectionId(item.id);
        setSidebarOpen(true);
      } else if (item.kind === 'chapter') {
        const notes = await db.notes.toArray();
        const firstNote = notes.find(n => n.chapterId === item.id && !n.isDeleted);
        if (firstNote) setSelectedNoteId(firstNote.id);
        setSidebarOpen(true);
      } else if (item.kind === 'book') {
        const chapters = await db.chapters.where({ bookId: item.id }).toArray();
        const chapterIds = new Set(chapters.filter(c => !c.isDeleted).map(c => c.id));
        const notes = await db.notes.toArray();
        const firstNote = notes.find(n => n.chapterId && chapterIds.has(n.chapterId) && !n.isDeleted);
        if (firstNote) setSelectedNoteId(firstNote.id);
        setSidebarOpen(true);
      }

      setSearchOpen(false);
      if (window.innerWidth < 768 && item.kind === 'note') {
        setSidebarOpen(false);
      }
    },
    [setSelectedNoteId, setSearchOpen, setSidebarOpen, setActiveCollectionId]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex(prev => Math.min(prev + 1, results.length - 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex(prev => Math.max(prev - 1, 0));
      } else if (e.key === 'Enter' && results[selectedIndex]) {
        void handleSelect(results[selectedIndex]);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
      }
    },
    [results, selectedIndex, handleSelect, setSearchOpen]
  );

  if (!searchOpen) return null;

  const renderIcon = (item: SearchResultItem, active: boolean) => {
    switch (item.kind) {
      case 'book':
        return <BookOpen size={14} />;
      case 'chapter':
        return <Folder size={14} />;
      case 'collection':
        return (
          <FolderKanban
            size={14}
            style={{ color: active ? '#ffffff' : item.color }}
          />
        );
      case 'note':
      default:
        return <FileText size={14} />;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4">
      <div
        className="absolute inset-0 bg-black/45 backdrop-blur-sm"
        onClick={() => setSearchOpen(false)}
      />

      <div
        className="relative w-full max-w-xl overflow-hidden rounded-2xl shadow-2xl animate-slide-up bg-[var(--color-surface-raised)] border border-[var(--color-border)]"
      >
        <div className="flex items-center gap-3 px-5 py-4">
          <Search size={18} className="shrink-0 text-[var(--color-accent)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search notes, books, chapters, and collections…"
            autoComplete="off"
            spellCheck={false}
            className="flex-1 text-base bg-transparent text-[var(--color-text-primary)] border-none outline-none"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="w-6 h-6 rounded-[var(--radius-sm)] bg-[var(--color-bg-tertiary)] text-[var(--color-text-muted)] hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)] flex items-center justify-center cursor-pointer"
            >
              <X size={13} />
            </button>
          )}
          <kbd className="hidden sm:inline-flex px-2 py-0.5 text-[11px] text-[var(--color-text-muted)] bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded">
            ESC
          </kbd>
        </div>

        <div className="h-px bg-[var(--color-border)]" />

        {query.trim() ? (
          <div className="overflow-y-auto max-h-[360px] p-1.5 custom-scrollbar">
            {results.length === 0 ? (
              <div className="py-10 px-5 text-center text-[var(--color-text-muted)] text-sm">
                <Search size={28} className="mx-auto mb-3 opacity-30" />
                <p>No workspace matches for &ldquo;{query}&rdquo;</p>
              </div>
            ) : (
              <>
                <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                  {results.length} {results.length === 1 ? 'result' : 'results'}
                </div>
                {results.map((item, index) => {
                  const isActive = index === selectedIndex;
                  return (
                    <button
                      key={`${item.kind}-${item.id}`}
                      onClick={() => void handleSelect(item)}
                      onMouseEnter={() => setSelectedIndex(index)}
                      className={`flex items-start gap-3 w-full text-left px-3 py-2.5 rounded-[var(--radius-md)] cursor-pointer transition-colors ${
                        isActive ? 'bg-[var(--color-accent-light)]' : 'hover:bg-[var(--color-bg-hover)]'
                      }`}
                    >
                      <div
                        className={`mt-0.5 p-1.5 rounded-[var(--radius-sm)] shrink-0 ${
                          isActive
                            ? 'bg-[var(--color-accent)] text-white'
                            : 'bg-[var(--color-bg-tertiary)] text-[var(--color-text-muted)]'
                        }`}
                      >
                        {renderIcon(item, isActive)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-[var(--color-text-primary)] truncate">
                            {item.title}
                          </span>
                          <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--color-bg-tertiary)] text-[var(--color-text-muted)] shrink-0">
                            {item.kind}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--color-text-tertiary)] truncate mt-0.5">
                          {item.subtitle}
                        </p>
                        {item.kind === 'note' && item.timestamp && (
                          <p className="text-[10px] text-[var(--color-text-muted)] mt-0.5">
                            {formatRelativeTime(item.timestamp)}
                          </p>
                        )}
                      </div>
                      {isActive && (
                        <div className="hidden sm:flex items-center self-center gap-1 text-[10px] text-[var(--color-text-muted)]">
                          <CornerDownLeft size={10} />
                          <span>open</span>
                        </div>
                      )}
                    </button>
                  );
                })}
              </>
            )}
          </div>
        ) : (
          <div className="py-8 px-5 text-center text-[var(--color-text-muted)]">
            <p className="text-xs mb-3">
              Search across notes, content, books, chapters, and collections
            </p>
            <div className="hidden sm:flex justify-center gap-4 text-[11px] opacity-75">
              <span className="inline-flex items-center gap-1">
                <ArrowUp size={11} />
                <ArrowDown size={11} />
                navigate
              </span>
              <span className="inline-flex items-center gap-1">
                <CornerDownLeft size={11} />
                open
              </span>
              <span className="inline-flex items-center gap-1">
                <kbd className="px-1 bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded text-[10px]">
                  esc
                </kbd>
                close
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
