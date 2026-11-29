'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/shared/utils';

export interface ContextMenuProps {
  isOpen: boolean;
  onClose: () => void;
  x: number;
  y: number;
  children: React.ReactNode;
}

export function ContextMenu({ isOpen, onClose, x, y, children }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState({ top: y, left: x });

  useLayoutEffect(() => {
    if (!isOpen) return;
    let nextTop = y;
    let nextLeft = x;
    const el = menuRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      if (x + rect.width > window.innerWidth - 8) {
        nextLeft = Math.max(8, x - rect.width);
      }
      if (y + rect.height > window.innerHeight - 8) {
        nextTop = Math.max(8, y - rect.height);
      }
    }
    setCoords({ top: nextTop, left: nextLeft });
  }, [isOpen, x, y]);

  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      ref={menuRef}
      className="fixed z-[100] bg-[var(--color-surface-raised)] border border-[var(--color-border)] rounded-[var(--radius-md)] shadow-lg overflow-hidden flex flex-col py-1"
      style={{ top: `${coords.top}px`, left: `${coords.left}px`, minWidth: '168px' }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </div>
  );
}

export interface ContextMenuItemProps {
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  className?: string;
}

export function ContextMenuItem({ label, icon, onClick, className }: ContextMenuItemProps) {
  return (
    <button
      className={cn(
        'w-full text-left px-3.5 py-2 text-sm flex items-center gap-2 hover:bg-[var(--color-bg-hover)] text-[var(--color-text-primary)] transition-colors cursor-pointer',
        className
      )}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {icon && <span className="text-[var(--color-text-muted)] w-4 flex justify-center">{icon}</span>}
      {label}
    </button>
  );
}
