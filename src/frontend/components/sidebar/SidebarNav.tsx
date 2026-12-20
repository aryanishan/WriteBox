'use client';

import React from 'react';
import Link from 'next/link';
import { Home, FileText, Star, Clock, Trash2, BookOpen, FileUp, ScanText } from 'lucide-react';
import { cn } from '@/shared/utils';
import type { NoteFilter } from '@/shared/types/note';

interface SidebarNavProps {
  activeFilter: NoteFilter;
  activeCollectionId: string | null;
  onFilterChange: (filter: NoteFilter) => void;
}

const navItems: { filter: NoteFilter; label: string; icon: React.ReactNode }[] = [
  { filter: 'all', label: 'All Notes', icon: <FileText size={15} /> },
  { filter: 'favorites', label: 'Favorites', icon: <Star size={15} /> },
  { filter: 'recent', label: 'Recently Edited', icon: <Clock size={15} /> },
  { filter: 'trash', label: 'Trash', icon: <Trash2 size={15} /> },
];

export function SidebarNav({ activeFilter, activeCollectionId, onFilterChange }: SidebarNavProps) {
  return (
    <nav className="px-2.5 py-2.5 border-b border-[var(--color-border)] space-y-0.5">
      <div className="px-2 pb-1">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
          Workspace
        </span>
      </div>

      <Link
        href="/"
        className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-[var(--radius-md)] text-[13px] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)] transition-colors"
      >
        <Home size={15} />
        <span>Home</span>
      </Link>

      <Link
        href="/book"
        className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-[var(--radius-md)] text-[13px] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)] transition-colors"
      >
        <BookOpen size={15} />
        <span>Book Writing</span>
      </Link>

      <Link
        href="/pdf"
        className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-[var(--radius-md)] text-[13px] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)] transition-colors"
      >
        <FileUp size={15} />
        <span>PDF Annotator</span>
      </Link>

      <Link
        href="/pdf-editor"
        className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-[var(--radius-md)] text-[13px] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)] transition-colors"
      >
        <ScanText size={15} />
        <span>PDF Editor</span>
      </Link>

      {navItems.map(item => {
        const isActive = !activeCollectionId && activeFilter === item.filter;
        return (
          <button
            key={item.filter}
            onClick={() => onFilterChange(item.filter)}
            className={cn(
              'w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-[var(--radius-md)] text-[13px] transition-colors duration-[var(--transition-fast)] cursor-pointer',
              isActive
                ? 'bg-[var(--color-accent-light)] text-[var(--color-accent)] font-medium'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)]'
            )}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
