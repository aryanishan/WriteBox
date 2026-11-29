'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useEditor, EditorContent, type JSONContent, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import CharacterCount from '@tiptap/extension-character-count';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import Color from '@tiptap/extension-color';
import { TextStyle } from '@tiptap/extension-text-style';
import Highlight from '@tiptap/extension-highlight';
import FontFamily from '@tiptap/extension-font-family';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import ImageResize from 'tiptap-extension-resize-image';
import { common, createLowlight } from 'lowlight';
import { FontSize } from './extensions/FontSize';
import { FileAttachment } from './extensions/FileAttachment';
import { DrawingBlock } from './extensions/DrawingBlock';
import { TableBlock } from './extensions/TableBlock';
import { EditorToolbar } from './EditorToolbar';
import { EditorFooter } from './EditorFooter';
import { useAutoSave } from '@/frontend/hooks/useAutoSave';
import { useAppState } from '@/frontend/contexts/AppStateProvider';
import { useNote } from '@/frontend/hooks/useNotes';
import { createNote } from '@/lib/db/notes';
import { EDITOR_WIDTHS } from '@/shared/constants';
import { Button } from '@/frontend/components/ui/Button';
import { Copy, PenLine, Plus } from 'lucide-react';
import { toast } from 'sonner';

const lowlight = createLowlight(common);

interface NoteEditorProps {
  onEditorReady?: (editor: Editor | null) => void;
}

export function NoteEditor({ onEditorReady }: NoteEditorProps) {
  const { selectedNoteId, setSelectedNoteId, saveStatus, editorSettings } = useAppState();
  const note = useNote(selectedNoteId);
  const { debouncedSave, saveNow } = useAutoSave(selectedNoteId);
  const [title, setTitle] = useState('');
  const [pageColor, setPageColor] = useState('');
  const titleRef = useRef<HTMLInputElement>(null);
  const isInitialLoadRef = useRef(true);
  const lastNoteIdRef = useRef<string | null>(null);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        codeBlock: false,
      }),
      Underline,
      Link.configure({
        openOnClick: false,
        HTMLAttributes: {
          rel: 'noopener noreferrer',
          target: '_blank',
        },
      }),
      Placeholder.configure({
        placeholder: 'Start writing your note...',
      }),
      CharacterCount,
      CodeBlockLowlight.configure({
        lowlight,
      }),
      TextStyle,
      Color,
      Highlight.configure({
        multicolor: true,
      }),
      FontFamily,
      FontSize,
      TaskList,
      TaskItem.configure({
        nested: true,
      }),
      TableBlock,
      ImageResize,
      DrawingBlock,
      FileAttachment,
    ],
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: 'tiptap-editor focus:outline-none',
      },
      handlePaste: (view, event) => {
        const items = Array.from(event.clipboardData?.items || []);
        for (const item of items) {
          if (item.type.indexOf('image') === 0) {
            const file = item.getAsFile();
            if (file) {
              const reader = new FileReader();
              reader.onload = readerEvent => {
                const node = view.state.schema.nodes.image.create({
                  src: readerEvent.target?.result,
                });
                const transaction = view.state.tr.replaceSelectionWith(node);
                view.dispatch(transaction);
              };
              reader.readAsDataURL(file);
              event.preventDefault();
              return true;
            }
          }
        }
        return false;
      },
      handleDrop: (view, event, _slice, moved) => {
        if (!moved && event.dataTransfer?.files?.[0]) {
          const file = event.dataTransfer.files[0];
          if (file.type.indexOf('image') === 0) {
            const reader = new FileReader();
            reader.onload = readerEvent => {
              const { schema } = view.state;
              const coordinates = view.posAtCoords({ left: event.clientX, top: event.clientY });
              const node = schema.nodes.image.create({ src: readerEvent.target?.result });
              const transaction = view.state.tr.insert(coordinates?.pos || 0, node);
              view.dispatch(transaction);
            };
            reader.readAsDataURL(file);
            event.preventDefault();
            return true;
          }
        }
        return false;
      },
    },
    onUpdate: ({ editor: ed }) => {
      if (isInitialLoadRef.current) return;
      const content = ed.getJSON();
      debouncedSave({ content });
    },
  });

  useEffect(() => {
    onEditorReady?.(editor);
  }, [editor, onEditorReady]);

  // Load note content when selectedNoteId changes
  useEffect(() => {
    if (!note || !editor) return;
    if (lastNoteIdRef.current === note.id) return;
    lastNoteIdRef.current = note.id;

    isInitialLoadRef.current = true;
    queueMicrotask(() => {
      setTitle(note.title);
      setPageColor(note.pageColor ?? '');
      editor.commands.setContent(note.content as JSONContent);
      requestAnimationFrame(() => {
        isInitialLoadRef.current = false;
      });
    });
  }, [note, editor]);

  useEffect(() => {
    if (!selectedNoteId) {
      lastNoteIdRef.current = null;
    }
  }, [selectedNoteId]);

  const handleTitleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const newTitle = e.target.value;
      setTitle(newTitle);
      debouncedSave({ title: newTitle });
    },
    [debouncedSave]
  );

  const handleTitleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        editor?.commands.focus('start');
      }
    },
    [editor]
  );

  const handlePageColorChange = useCallback(
    (color: string) => {
      setPageColor(color);
      debouncedSave({ pageColor: color });
    },
    [debouncedSave]
  );

  // Expose saveNow for keyboard shortcuts
  useEffect(() => {
    (window as unknown as Record<string, unknown>).__writeboxSaveNow = saveNow;
    return () => {
      delete (window as unknown as Record<string, unknown>).__writeboxSaveNow;
    };
  }, [saveNow]);

  const handleCopyCodeBlock = () => {
    if (!editor) return;
    const { $from } = editor.state.selection;
    if ($from.parent.type.name === 'codeBlock') {
      navigator.clipboard.writeText($from.parent.textContent);
      toast.success('Code copied');
    }
  };

  if (!selectedNoteId) {
    return (
      <div className="flex-1 flex items-center justify-center wb-dotted-bg p-6">
        <div className="max-w-md w-full bg-[var(--color-surface-raised)] border border-[var(--color-border)] rounded-[var(--radius-lg)] shadow-[var(--shadow-panel)] p-8 text-center animate-fade-in">
          <div className="w-12 h-12 rounded-[var(--radius-md)] bg-[var(--color-accent-light)] text-[var(--color-accent)] flex items-center justify-center mx-auto mb-4">
            <PenLine size={24} />
          </div>
          <h3 className="text-lg font-semibold text-[var(--color-text-primary)] mb-1.5">
            Select or create a note
          </h3>
          <p className="text-sm text-[var(--color-text-tertiary)] mb-5">
            Choose a note from the left sidebar or start writing a fresh document.
          </p>
          <Button
            variant="primary"
            onClick={async () => {
              const created = await createNote();
              setSelectedNoteId(created.id);
              toast.success('New note created');
            }}
            className="mx-auto"
          >
            <Plus size={15} />
            <span>New Note</span>
          </Button>
        </div>
      </div>
    );
  }

  if (!note) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="animate-pulse text-[var(--color-text-muted)]">Loading...</div>
      </div>
    );
  }

  const isDarkPage = pageColor === '#0f0f13' || pageColor === '#0f172a' || pageColor === '#052e16';
  const hasCustomLightPage = Boolean(pageColor && !isDarkPage);

  return (
    <div className="flex-1 flex flex-col bg-[var(--color-bg-primary)] overflow-hidden min-w-0">
      {/* Upper Tools Toolbar */}
      {editor && (
        <EditorToolbar
          editor={editor}
          note={note}
          pageColor={pageColor}
          onPageColorChange={handlePageColorChange}
        />
      )}

      {/* Middle Writing Area — Unlimited Word-like Continuous Page */}
      <div
        className="flex-1 overflow-y-auto custom-scrollbar bg-[var(--color-bg-secondary)] py-6 px-3 sm:px-6 md:px-10"
        onClick={() => {
          if (editor && !editor.isFocused) {
            editor.commands.focus();
          }
        }}
      >
        <div
          id="editor-export-area"
          className="mx-auto min-h-[calc(100vh-195px)] rounded-sm border border-[var(--color-border)] bg-[var(--color-bg-primary)] shadow-[0_2px_14px_rgba(15,23,42,0.06)] px-8 sm:px-12 md:px-16 py-10 md:py-12 transition-colors duration-200 cursor-text"
          style={{
            maxWidth: EDITOR_WIDTHS[editorSettings.editorWidth],
            fontSize: `${editorSettings.fontSize}px`,
            backgroundColor: pageColor || undefined,
          }}
        >
          {/* Note Title */}
          <input
            ref={titleRef}
            type="text"
            value={title}
            onChange={handleTitleChange}
            onKeyDown={handleTitleKeyDown}
            onClick={e => e.stopPropagation()}
            placeholder="Untitled"
            className="w-full text-3xl font-bold bg-transparent border-none outline-none mb-5"
            style={{
              color: hasCustomLightPage
                ? '#1a1a2e'
                : isDarkPage
                  ? '#f8fafc'
                  : 'var(--color-text-primary)',
            }}
          />

          {/* Active Code Block quick copy */}
          {editor?.isActive('codeBlock') && (
            <div className="mb-2 flex justify-end" onClick={e => e.stopPropagation()}>
              <button
                type="button"
                onClick={handleCopyCodeBlock}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface-raised)] text-[11px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] cursor-pointer shadow-xs"
              >
                <Copy size={11} />
                <span>Copy code</span>
              </button>
            </div>
          )}

          {/* Rich Text Editor (expands infinitely as user types) */}
          <EditorContent editor={editor} />
        </div>
      </div>

      {/* Editor Footer */}
      {editor && <EditorFooter editor={editor} saveStatus={saveStatus} />}
    </div>
  );
}
