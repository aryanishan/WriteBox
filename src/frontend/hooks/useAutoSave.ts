'use client';

import { useRef, useCallback, useEffect } from 'react';
import { updateNote } from '@/lib/db/notes';
import { useAppState } from '@/frontend/contexts/AppStateProvider';
import { useGoogleDrive } from '@/frontend/contexts/GoogleDriveProvider';
import { syncNoteToDrive } from '@/lib/google-drive/sync';
import { db } from '@/lib/db/dexie';
import { AUTOSAVE_DEBOUNCE_MS } from '@/shared/constants';
import type { JSONContent } from '@tiptap/react';
import type { CanvasElement } from '@/shared/types/canvas';

type PendingUpdates = {
  title?: string;
  content?: JSONContent;
  canvasElements?: CanvasElement[];
  pageColor?: string;
};

/**
 * Debounced autosave hook.
 * Saves title, content, canvas elements, and pageColor to IndexedDB after a configurable delay.
 */
export function useAutoSave(noteId: string | null) {
  const { setSaveStatus } = useAppState();
  const { driveState } = useGoogleDrive();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<PendingUpdates | null>(null);

  const save = useCallback(
    async (updates: PendingUpdates) => {
      if (!noteId) return;

      try {
        setSaveStatus('saving');
        await updateNote(noteId, updates);
        setSaveStatus('saved');

        // Background sync to Google Drive
        if (driveState.isConnected && driveState.accessToken) {
          db.notes.get(noteId).then(note => {
            if (note) syncNoteToDrive(note, driveState).catch(console.error);
          });
        }

        setTimeout(() => setSaveStatus('idle'), 2000);
      } catch (error) {
        console.error('Autosave failed:', error);
        setSaveStatus('error');
      }
    },
    [noteId, setSaveStatus, driveState]
  );

  const debouncedSave = useCallback(
    (updates: PendingUpdates) => {
      pendingRef.current = {
        ...pendingRef.current,
        ...updates,
      };

      setSaveStatus('saving');

      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }

      timerRef.current = setTimeout(() => {
        if (pendingRef.current) {
          void save(pendingRef.current);
          pendingRef.current = null;
        }
      }, AUTOSAVE_DEBOUNCE_MS);
    },
    [save, setSaveStatus]
  );

  // Save immediately (for Ctrl+S)
  const saveNow = useCallback(async () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (pendingRef.current && noteId) {
      await save(pendingRef.current);
      pendingRef.current = null;
    }
  }, [noteId, save]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  return { debouncedSave, saveNow };
}
