'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAppState } from '@/frontend/contexts/AppStateProvider';
import { useAuth } from '@/frontend/contexts/AuthProvider';
import { useOnlineStatus } from '@/frontend/hooks/useOnlineStatus';
import { useNotes, useCollections } from '@/frontend/hooks/useNotes';
import { createNote, emptyTrash } from '@/lib/db/notes';
import { SidebarHeader } from './SidebarHeader';
import { SidebarNav } from './SidebarNav';
import { NoteList } from './NoteList';
import { BookList } from './BookList';
import { CollectionsList } from './CollectionsList';
import { BrandLogo } from '@/frontend/components/ui/BrandLogo';
import type { NoteFilter } from '@/shared/types/note';
import { cn } from '@/shared/utils';
import {
  Plus,
  Search,
  Home,
  FileText,
  Star,
  Clock,
  Trash2,
  BookOpen,
  FolderKanban,
  Settings,
  User,
  PencilRuler,
  Wifi,
  WifiOff,
  PanelLeftOpen,
  PanelLeftClose,
  FileUp,
  ScanText,
} from 'lucide-react';
import { toast } from 'sonner';

interface SidebarProps {
  activeFilter: NoteFilter;
  onFilterChange: (filter: NoteFilter) => void;
}

export function Sidebar({ activeFilter, onFilterChange }: SidebarProps) {
  const {
    sidebarOpen,
    setSelectedNoteId,
    setSidebarOpen,
    sidebarCollapsed,
    setSidebarCollapsed,
    toggleSidebarCollapsed,
    activeCollectionId,
    setActiveCollectionId,
    setSearchOpen,
  } = useAppState();
  const { user } = useAuth();
  const isOnline = useOnlineStatus();
  const router = useRouter();

  const notes = useNotes(activeFilter, activeCollectionId);
  const collections = useCollections();

  const handleNewNote = async () => {
    const note = await createNote('Untitled', undefined, {
      collectionIds: activeCollectionId ? [activeCollectionId] : undefined,
    });
    setSelectedNoteId(note.id);
    if (window.innerWidth < 768) {
      setSidebarOpen(false);
    }
    toast.success('New note created');
  };

  const handleSelectNote = (id: string) => {
    setSelectedNoteId(id);
    if (window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  };

  const handleFilterClick = (filter: NoteFilter) => {
    setActiveCollectionId(null);
    onFilterChange(filter);
  };

  const handleCollectionClick = (collectionId: string | null) => {
    setActiveCollectionId(collectionId);
  };

  const handleEmptyTrash = async () => {
    if (notes.length === 0) return;
    if (window.confirm('Permanently delete all notes in Trash?')) {
      await emptyTrash();
      toast.success('Trash emptied');
    }
  };

  const activeCollection = activeCollectionId
    ? collections.find(c => c.id === activeCollectionId)
    : null;

  const sectionTitle = activeCollection
    ? activeCollection.name
    : activeFilter === 'favorites'
      ? 'Favorites'
      : activeFilter === 'recent'
        ? 'Recently Edited'
        : activeFilter === 'trash'
          ? 'Trash'
          : 'Independent Notes';

  const initials = user
    ? user.displayName
      ? user.displayName
          .split(' ')
          .map(n => n[0])
          .join('')
          .toUpperCase()
          .slice(0, 2)
      : user.email[0].toUpperCase()
    : null;

  const railBtnClass = (active = false) =>
    cn(
      'w-9 h-9 rounded-[var(--radius-md)] flex items-center justify-center transition-colors cursor-pointer shrink-0',
      active
        ? 'bg-[var(--color-accent-light)] text-[var(--color-accent)]'
        : 'text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)]'
    );

  return (
    <>
      {/* Mobile overlay backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/30 z-30 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar (docked on desktop, slide-over on mobile — never auto-collapses) */}
      <aside
        className={cn(
          'fixed md:relative z-40 top-0 left-0 h-full flex flex-col shrink-0',
          'bg-[var(--sidebar-bg)] border-r border-[var(--color-border)]',
          'transition-[width,transform] duration-200 ease-out',
          // Mobile
          sidebarOpen ? 'translate-x-0 w-[var(--sidebar-width)] shadow-xl' : '-translate-x-full w-[var(--sidebar-width)]',
          // Desktop
          'md:translate-x-0',
          sidebarCollapsed ? 'md:w-[var(--sidebar-rail-width)]' : 'md:w-[var(--sidebar-width)]'
        )}
      >
        {/* ─── COLLAPSED ICON RAIL (Desktop only when user manually collapses) ── */}
        {sidebarCollapsed && (
          <div className="hidden md:flex h-full flex-col items-center py-3 justify-between">
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={toggleSidebarCollapsed}
                className={railBtnClass(false)}
                title="Expand left sidebar"
                aria-label="Expand left sidebar"
              >
                <PanelLeftOpen size={17} />
              </button>

              <BrandLogo size="md" />

              <button
                type="button"
                onClick={handleNewNote}
                className="w-9 h-9 rounded-[var(--radius-md)] bg-[var(--color-accent)] text-white flex items-center justify-center hover:bg-[var(--color-accent-hover)] transition-colors cursor-pointer shadow-xs"
                title="New Note (Ctrl+N)"
              >
                <Plus size={16} />
              </button>

              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className={railBtnClass(false)}
                title="Search Workspace (⌘K)"
              >
                <Search size={16} />
              </button>

              <div className="w-6 h-px bg-[var(--color-border)] my-0.5" />

              <Link href="/" className={railBtnClass(false)} title="Home">
                <Home size={16} />
              </Link>
              <button
                type="button"
                onClick={() => handleFilterClick('all')}
                className={railBtnClass(!activeCollectionId && activeFilter === 'all')}
                title="All Notes"
              >
                <FileText size={16} />
              </button>
              <button
                type="button"
                onClick={() => handleFilterClick('favorites')}
                className={railBtnClass(!activeCollectionId && activeFilter === 'favorites')}
                title="Favorites"
              >
                <Star size={16} />
              </button>
              <button
                type="button"
                onClick={() => handleFilterClick('recent')}
                className={railBtnClass(!activeCollectionId && activeFilter === 'recent')}
                title="Recently Edited"
              >
                <Clock size={16} />
              </button>
              <button
                type="button"
                onClick={() => handleFilterClick('trash')}
                className={railBtnClass(!activeCollectionId && activeFilter === 'trash')}
                title="Trash"
              >
                <Trash2 size={16} />
              </button>

              <div className="w-6 h-px bg-[var(--color-border)] my-0.5" />

              <Link href="/book" className={railBtnClass(false)} title="Book Writing">
                <BookOpen size={16} />
              </Link>
              <Link href="/pdf" className={railBtnClass(false)} title="PDF Annotator">
                <FileUp size={16} />
              </Link>
              <Link href="/pdf-editor" className={railBtnClass(false)} title="PDF Editor">
                <ScanText size={16} />
              </Link>
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                className={railBtnClass(!!activeCollectionId)}
                title="Collections (expand sidebar)"
              >
                <FolderKanban size={16} />
              </button>
              <Link href="/draw" className={railBtnClass(false)} title="Quick Draw Canvas">
                <PencilRuler size={16} />
              </Link>
            </div>

            <div className="flex flex-col items-center gap-2">
              <div
                className="w-8 h-8 flex items-center justify-center"
                title={isOnline ? 'Online — Saved locally' : 'Offline — Local mode'}
              >
                {isOnline ? (
                  <Wifi size={14} className="text-[var(--color-success)]" />
                ) : (
                  <WifiOff size={14} className="text-[var(--color-warning)]" />
                )}
              </div>

              <Link href="/settings" className={railBtnClass(false)} title="Settings">
                <Settings size={16} />
              </Link>

              <button
                type="button"
                onClick={() => (user ? router.push('/settings') : router.push('/auth/login'))}
                className={railBtnClass(false)}
                title={user ? user.displayName ?? user.email : 'Sign In'}
              >
                {user && initials ? (
                  <div className="w-6 h-6 rounded-full bg-[var(--color-accent)] text-white text-[10px] font-bold flex items-center justify-center">
                    {initials}
                  </div>
                ) : (
                  <User size={16} />
                )}
              </button>
            </div>
          </div>
        )}

        {/* ─── EXPANDED SIDEBAR CONTENT ─────────────────────────────────── */}
        <div
          className={cn(
            'flex flex-col h-full w-full overflow-hidden',
            sidebarCollapsed && 'md:hidden'
          )}
        >
          <SidebarHeader onNewNote={handleNewNote} />
          <SidebarNav
            activeFilter={activeFilter}
            activeCollectionId={activeCollectionId}
            onFilterChange={handleFilterClick}
          />

          <div className="flex-1 overflow-y-auto custom-scrollbar">
            <BookList />
            <CollectionsList onSelectCollection={handleCollectionClick} />

            <div className="mt-3 border-t border-[var(--color-border)] pt-2 pb-3">
              <div className="flex items-center justify-between px-4 mb-1.5">
                <h3 className="text-[11px] font-semibold text-[var(--color-text-muted)] uppercase tracking-wider truncate">
                  {sectionTitle}
                </h3>
                {activeFilter === 'trash' && !activeCollectionId && notes.length > 0 && (
                  <button
                    type="button"
                    onClick={handleEmptyTrash}
                    className="text-[11px] text-[var(--color-error)] hover:underline cursor-pointer"
                  >
                    Empty
                  </button>
                )}
              </div>
              <NoteList
                notes={notes}
                onSelectNote={handleSelectNote}
                isTrash={!activeCollectionId && activeFilter === 'trash'}
              />
            </div>
          </div>

          {/* Bottom User, Settings & Manual Collapse Button */}
          <div className="border-t border-[var(--color-border)] px-3 py-2 bg-[var(--sidebar-bg)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {user ? (
                <button
                  type="button"
                  onClick={() => router.push('/settings')}
                  className="flex items-center gap-2 min-w-0 flex-1 text-left rounded-[var(--radius-md)] p-1 hover:bg-[var(--color-bg-hover)] transition-colors cursor-pointer"
                  title={user.email}
                >
                  {user.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={user.avatarUrl}
                      alt=""
                      className="w-6 h-6 rounded-full object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-6 h-6 rounded-full bg-[var(--color-accent-light)] text-[var(--color-accent)] text-[10px] font-bold flex items-center justify-center shrink-0">
                      {initials}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-[var(--color-text-primary)] truncate">
                      {user.displayName ?? user.email}
                    </p>
                    <p className="text-[10px] text-[var(--color-text-muted)] flex items-center gap-1">
                      <span
                        className={cn(
                          'w-1.5 h-1.5 rounded-full',
                          isOnline ? 'bg-[var(--color-success)]' : 'bg-[var(--color-warning)]'
                        )}
                      />
                      {isOnline ? 'Saved locally' : 'Offline'}
                    </p>
                  </div>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => router.push('/auth/login')}
                  className="flex items-center gap-2 min-w-0 flex-1 text-left rounded-[var(--radius-md)] px-2 py-1 text-xs font-medium text-[var(--color-accent)] bg-[var(--color-accent-light)] hover:bg-[var(--color-accent)] hover:text-white transition-colors cursor-pointer"
                >
                  <User size={13} className="shrink-0" />
                  <span className="truncate">Sign in to sync</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              <Link
                href="/draw"
                className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] transition-colors"
                title="Draw Canvas (/draw)"
              >
                <PencilRuler size={15} />
              </Link>
              <Link
                href="/settings"
                className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] transition-colors"
                title="Settings"
              >
                <Settings size={15} />
              </Link>
              <button
                type="button"
                onClick={toggleSidebarCollapsed}
                className="hidden md:flex p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] transition-colors cursor-pointer"
                title="Collapse sidebar"
              >
                <PanelLeftClose size={15} />
              </button>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
