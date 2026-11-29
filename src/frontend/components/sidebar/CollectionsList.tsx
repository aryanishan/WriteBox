'use client';

import React, { useState } from 'react';
import { FolderKanban, Plus, Trash2, Check } from 'lucide-react';
import { useCollections } from '@/frontend/hooks/useNotes';
import { useAppState } from '@/frontend/contexts/AppStateProvider';
import {
  COLLECTION_COLORS,
  createCollection,
  deleteCollection,
} from '@/lib/db/collections';
import { Modal } from '@/frontend/components/ui/Modal';
import { Button } from '@/frontend/components/ui/Button';
import { cn } from '@/shared/utils';
import { toast } from 'sonner';

interface CollectionsListProps {
  onSelectCollection: (collectionId: string | null) => void;
}

export function CollectionsList({ onSelectCollection }: CollectionsListProps) {
  const collections = useCollections();
  const { activeCollectionId } = useAppState();
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState(COLLECTION_COLORS[0]);

  const handleCreate = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const created = await createCollection(trimmed, color);
    setName('');
    setColor(COLLECTION_COLORS[0]);
    setShowCreate(false);
    onSelectCollection(created.id);
    toast.success(`Collection "${created.name}" created`);
  };

  const handleDelete = async (e: React.MouseEvent, id: string, title: string) => {
    e.stopPropagation();
    await deleteCollection(id);
    if (activeCollectionId === id) {
      onSelectCollection(null);
    }
    toast.success(`Removed collection "${title}"`);
  };

  return (
    <div className="flex flex-col mt-3 border-t border-[var(--color-border)] pt-2">
      <div className="flex items-center justify-between px-4 py-1.5">
        <h3 className="text-[11px] font-semibold text-[var(--color-text-muted)] uppercase tracking-wider">
          Collections
        </h3>
        <button
          onClick={() => setShowCreate(true)}
          className="flex items-center gap-1 text-[11px] text-[var(--color-text-muted)] hover:text-[var(--color-accent)] transition-colors cursor-pointer"
          title="New Collection"
        >
          <Plus size={12} />
          <span>Add</span>
        </button>
      </div>

      <div className="flex flex-col gap-0.5 px-2">
        {collections.map(col => {
          const isActive = activeCollectionId === col.id;
          return (
            <div
              key={col.id}
              onClick={() => onSelectCollection(isActive ? null : col.id)}
              className={cn(
                'flex items-center justify-between px-2.5 py-1.5 rounded-[var(--radius-md)] text-sm cursor-pointer group transition-colors',
                isActive
                  ? 'bg-[var(--color-accent-light)] text-[var(--color-accent)] font-medium'
                  : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)]'
              )}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: col.color }}
                />
                <span className="truncate text-[13px]">{col.name}</span>
              </div>
              <button
                onClick={e => handleDelete(e, col.id, col.name)}
                className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-[var(--color-error-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-error)] transition-all cursor-pointer shrink-0"
                title="Delete Collection"
              >
                <Trash2 size={12} />
              </button>
            </div>
          );
        })}

        {collections.length === 0 && (
          <div className="px-2.5 py-1.5 text-xs text-[var(--color-text-muted)] flex items-center gap-2 italic">
            <FolderKanban size={12} className="shrink-0 opacity-60" />
            <span>No collections yet</span>
          </div>
        )}
      </div>

      <Modal
        isOpen={showCreate}
        onClose={() => setShowCreate(false)}
        title="Create Collection"
        maxWidth="380px"
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5">
              Collection Name
            </label>
            <input
              type="text"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="e.g. Research, Architecture, Ideas"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-[var(--color-text-primary)] text-sm outline-none focus:border-[var(--color-accent)]"
              onKeyDown={e => e.key === 'Enter' && handleCreate()}
              autoFocus
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--color-text-secondary)] mb-1.5">
              Accent Color
            </label>
            <div className="flex items-center gap-2">
              {COLLECTION_COLORS.map(c => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={cn(
                    'w-6 h-6 rounded-full flex items-center justify-center cursor-pointer transition-transform hover:scale-110',
                    color === c && 'ring-2 ring-offset-2 ring-[var(--color-accent)]'
                  )}
                  style={{ backgroundColor: c }}
                >
                  {color === c && <Check size={12} className="text-white" />}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setShowCreate(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleCreate} disabled={!name.trim()}>
              Create
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
