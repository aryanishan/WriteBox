'use client';

import React from 'react';
import { useAppState } from '@/frontend/contexts/AppStateProvider';
import { formatRelativeTime, getContentPreview, cn } from '@/shared/utils';
import { SyncBadge } from '@/frontend/components/ui/SyncBadge';
import type { Note } from '@/shared/types/note';
import { Star, Trash2, RotateCcw } from 'lucide-react';
import {
  deleteNote,
  restoreNote,
  permanentlyDeleteNote,
  updateNote,
} from '@/lib/db/notes';
import { useContextMenu } from '@/frontend/hooks/useContextMenu';
import { AppearanceMenu } from '@/frontend/components/ui/AppearanceMenu';
import { toast } from 'sonner';

interface NoteListProps {
  notes: Note[];
  onSelectNote: (id: string) => void;
  isTrash?: boolean;
}

function NoteListItem({
  note,
  onSelectNote,
  isTrash = false,
}: {
  note: Note;
  onSelectNote: (id: string) => void;
  isTrash?: boolean;
}) {
  const { selectedNoteId, setSelectedNoteId } = useAppState();
  const menu = useContextMenu();

  const handleDelete = async (e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation();
    if (isTrash) {
      if (window.confirm(`Permanently delete "${note.title || 'Untitled'}"?`)) {
        await permanentlyDeleteNote(note.id);
        if (selectedNoteId === note.id) setSelectedNoteId(null);
        toast.success('Note permanently deleted');
      }
      return;
    }

    await deleteNote(note.id);
    if (selectedNoteId === note.id) {
      setSelectedNoteId(null);
    }
    toast.success('Moved to Trash');
  };

  const handleRestore = async (e: React.MouseEvent) => {
    e.stopPropagation();
    await restoreNote(note.id);
    toast.success('Note restored');
  };

  const updateColor = async (field: 'backgroundColor' | 'textColor', color: string | undefined) => {
    await updateNote(note.id, { [field]: color });
  };

  return (
    <>
      <div
        role="button"
        tabIndex={0}
        onClick={() => !isTrash && onSelectNote(note.id)}
        onKeyDown={e => {
          if (!isTrash && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onSelectNote(note.id);
          }
        }}
        onContextMenu={menu.handleContextMenu}
        style={{
          backgroundColor: note.backgroundColor,
          color: note.textColor,
        }}
        className={cn(
          'w-full text-left px-3 py-2.5 rounded-[var(--radius-md)] mb-1 transition-all duration-[var(--transition-fast)] group flex flex-col',
          !isTrash && 'cursor-pointer',
          selectedNoteId === note.id && !note.backgroundColor
            ? 'bg-[var(--color-accent-light)] border border-[var(--color-accent)]/25'
            : !note.backgroundColor
              ? 'hover:bg-[var(--color-bg-hover)] border border-transparent'
              : 'border border-transparent'
        )}
      >
        {/* Title row */}
        <div className="flex items-center justify-between mb-0.5 w-full gap-2">
          <div className="flex items-center gap-1.5 flex-1 min-w-0">
            {note.isFavorite && (
              <Star size={12} className="text-[var(--color-warning)] fill-[var(--color-warning)] shrink-0" />
            )}
            <span
              className="text-[13px] font-medium truncate"
              style={{ color: note.textColor || 'var(--color-text-primary)' }}
            >
              {note.title || 'Untitled'}
            </span>
          </div>

          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
            {isTrash && (
              <button
                type="button"
                onClick={handleRestore}
                className="p-1 text-[var(--color-text-muted)] hover:text-[var(--color-accent)] hover:bg-[var(--color-accent-light)] rounded transition-colors cursor-pointer"
                title="Restore note"
              >
                <RotateCcw size={13} />
              </button>
            )}
            <button
              type="button"
              onClick={handleDelete}
              className="p-1 text-[var(--color-text-muted)] hover:text-[var(--color-error)] hover:bg-[var(--color-error-bg)] rounded transition-colors cursor-pointer"
              title={isTrash ? 'Delete permanently' : 'Move to Trash'}
            >
              <Trash2 size={13} />
            </button>
          </div>
        </div>

        {/* Preview */}
        <p
          className="text-[11px] truncate mb-1 w-full"
          style={{ color: note.textColor || 'var(--color-text-tertiary)' }}
        >
          {getContentPreview(note.plainTextContent) || 'Empty note'}
        </p>

        {/* Footer: time + sync status */}
        <div className="flex items-center justify-between w-full">
          <span
            className="text-[10px]"
            style={{ color: note.textColor || 'var(--color-text-muted)' }}
          >
            {formatRelativeTime(note.updatedAt)}
          </span>
          <SyncBadge status={note.syncStatus} showLabel={false} />
        </div>
      </div>

      <AppearanceMenu
        isOpen={menu.isOpen}
        onClose={menu.closeMenu}
        x={menu.position.x}
        y={menu.position.y}
        onBgColorSelect={(color) => updateColor('backgroundColor', color)}
        onTextColorSelect={(color) => updateColor('textColor', color)}
      />
    </>
  );
}

export function NoteList({ notes, onSelectNote, isTrash = false }: NoteListProps) {
  if (notes.length === 0) {
    return (
      <div className="flex items-center justify-center px-4 py-4">
        <p className="text-xs text-[var(--color-text-muted)] italic text-center">
          {isTrash ? 'Trash is empty' : 'No notes found'}
        </p>
      </div>
    );
  }

  return (
    <div className="px-2 py-1">
      {notes.map(note => (
        <NoteListItem
          key={note.id}
          note={note}
          onSelectNote={onSelectNote}
          isTrash={isTrash}
        />
      ))}
    </div>
  );
}
