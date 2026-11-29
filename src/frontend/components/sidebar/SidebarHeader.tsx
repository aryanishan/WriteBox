'use client';

import React from 'react';
import { Plus, PenLine, Search, PanelLeftClose } from 'lucide-react';
import { Button } from '@/frontend/components/ui/Button';
import { useAppState } from '@/frontend/contexts/AppStateProvider';

interface SidebarHeaderProps {
  onNewNote: () => void;
}

export function SidebarHeader({ onNewNote }: SidebarHeaderProps) {
  const { setSearchOpen, toggleSidebarCollapsed } = useAppState();

  return (
    <div className="px-3.5 py-3.5 border-b border-[var(--color-border)]">
      {/* Logo & Collapse Button row */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-[var(--radius-md)] bg-[var(--color-accent)] flex items-center justify-center shadow-xs">
            <PenLine size={14} className="text-white" />
          </div>
          <span className="text-[15px] font-bold tracking-tight text-[var(--color-text-primary)]">
            WriteBox
          </span>
        </div>

        <button
          type="button"
          onClick={toggleSidebarCollapsed}
          className="hidden md:flex items-center justify-center w-7 h-7 rounded-[var(--radius-sm)] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] transition-colors cursor-pointer"
          title="Collapse left sidebar"
          aria-label="Collapse left sidebar"
        >
          <PanelLeftClose size={16} />
        </button>
      </div>

      {/* New Note Button */}
      <Button
        variant="primary"
        size="md"
        className="w-full mb-2.5 py-2 text-[13px] font-medium"
        onClick={onNewNote}
      >
        <Plus size={15} />
        <span>New Note</span>
        <PenLine size={13} className="ml-auto opacity-75" />
      </Button>

      {/* Search trigger */}
      <button
        type="button"
        onClick={() => setSearchOpen(true)}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[var(--radius-md)] text-xs text-[var(--color-text-muted)] bg-[var(--color-bg-tertiary)]/80 border border-[var(--color-border)] hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-secondary)] transition-colors cursor-pointer"
      >
        <Search size={13} />
        <span className="flex-1 text-left">Search notes...</span>
        <kbd className="px-1.5 py-0.5 text-[10px] bg-[var(--color-bg-primary)] rounded border border-[var(--color-border)] font-sans">
          ⌘K
        </kbd>
      </button>
    </div>
  );
}
