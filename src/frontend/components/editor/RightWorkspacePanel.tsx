'use client';

import React, { useRef, useState, useEffect, useCallback } from 'react';
import type { Editor, JSONContent } from '@tiptap/react';
import { useAppState } from '@/frontend/contexts/AppStateProvider';
import { useNote } from '@/frontend/hooks/useNotes';
import { updateNote } from '@/lib/db/notes';
import type { NextStepItem, StickyNoteItem } from '@/shared/types/note';
import { cn, generateId } from '@/shared/utils';
import {
  Pencil,
  Type,
  Trash2,
  Eraser,
  Undo,
  Redo,
  StickyNote,
  ListTodo,
  PencilRuler,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Check,
  ArrowRight,
  Square,
  Circle,
  Minus,
  Download,
  BoxSelect,
  FilePlus2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';

interface Point {
  x: number;
  y: number;
}

interface Stroke {
  tool: 'draw' | 'erase' | 'rect' | 'circle' | 'line';
  color: string;
  width: number;
  points: Point[];
  start?: Point;
  end?: Point;
}

interface TextItem {
  id: string;
  x: number;
  y: number;
  text: string;
  color: string;
  fontSize: number;
}

interface StateSnapshot {
  lines: Stroke[];
  texts: TextItem[];
  pageColor: string;
}

const PEN_SWATCHES = ['#1a1a2e', '#ef4444', '#2563eb', '#16a34a', '#9333ea', '#f59e0b'];

const STICKY_COLORS = [
  { label: 'Canary', value: '#fef08a' },
  { label: 'Mint', value: '#bbf7d0' },
  { label: 'Sky', value: '#bae6fd' },
  { label: 'Lavender', value: '#e9d5ff' },
  { label: 'Rose', value: '#fecdd3' },
  { label: 'Peach', value: '#fed7aa' },
];

interface OutlineHeading {
  level: number;
  text: string;
  index: number;
}

function extractHeadings(content: JSONContent | undefined): OutlineHeading[] {
  const headings: OutlineHeading[] = [];
  if (!content?.content) return headings;

  let idx = 0;
  for (const node of content.content) {
    if (node.type === 'heading') {
      const level = Number(node.attrs?.level ?? 1);
      const text = (node.content ?? []).map(c => c.text ?? '').join('').trim();
      if (text) {
        headings.push({ level, text, index: idx });
      }
      idx++;
    }
  }
  return headings;
}

interface RightWorkspacePanelProps {
  editor: Editor | null;
}

export function RightWorkspacePanel({ editor }: RightWorkspacePanelProps) {
  const {
    selectedNoteId,
    rightPanelOpen,
    setRightPanelOpen,
    rightPanelTab,
    setRightPanelTab,
  } = useAppState();
  const note = useNote(selectedNoteId);

  // ── Rough Work Canvas State ────────────────────────────────────
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const canvasSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });

  const [mode, setMode] = useState<'draw' | 'text' | 'rect' | 'circle' | 'line' | 'erase' | 'select'>('draw');
  const [penColor, setPenColor] = useState('#1a1a2e');
  const [penSize, setPenSize] = useState(3);
  const [history, setHistory] = useState<StateSnapshot[]>([
    { lines: [], texts: [], pageColor: '#ffffff' },
  ]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const currentSnapshot = history[historyIndex] ?? {
    lines: [],
    texts: [],
    pageColor: '#ffffff',
  };
  const { lines, texts, pageColor } = currentSnapshot;

  const [currentLine, setCurrentLine] = useState<Stroke | null>(null);
  const [activeTextInput, setActiveTextInput] = useState<{
    x: number;
    y: number;
    text: string;
  } | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [isSelecting, setIsSelecting] = useState(false);
  const [selectionStart, setSelectionStart] = useState<Point | null>(null);
  const [selectionCurrent, setSelectionCurrent] = useState<Point | null>(null);
  const [selectionImgData, setSelectionImgData] = useState<{
    src: string;
    x: number;
    y: number;
    w: number;
    h: number;
    actionTop: number;
  } | null>(null);

  // ── Sticky Notes & Next Steps State ───────────────────────────
  const [newStepText, setNewStepText] = useState('');
  const [localStickies, setLocalStickies] = useState<StickyNoteItem[]>([]);
  const [localSteps, setLocalSteps] = useState<NextStepItem[]>([]);
  const [focusedStickyId, setFocusedStickyId] = useState<string | null>(null);

  const stickyNotes = note ? (note.stickyNotes ?? []) : localStickies;
  const nextSteps = note ? (note.nextSteps ?? []) : localSteps;

  const pushState = useCallback(
    (partialState: Partial<StateSnapshot>) => {
      const currentState = history[historyIndex];
      const newState = { ...currentState, ...partialState };
      const newHistory = history.slice(0, historyIndex + 1);
      newHistory.push(newState);
      setHistory(newHistory);
      setHistoryIndex(newHistory.length - 1);
    },
    [history, historyIndex]
  );

  useEffect(() => {
    if (activeTextInput && textInputRef.current) {
      textInputRef.current.focus();
    }
  }, [activeTextInput]);

  // Synchronize canvas backing buffer ONLY when container size changes (never during active stroke)
  const syncCanvasResolution = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      canvasSizeRef.current = { width: rect.width, height: rect.height };
    }
  }, []);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    syncCanvasResolution();

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = container.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const allLines = currentLine ? [...lines, currentLine] : lines;

    for (const line of allLines) {
      ctx.save();
      ctx.globalCompositeOperation = line.tool === 'erase' ? 'destination-out' : 'source-over';
      ctx.strokeStyle = line.tool === 'erase' ? '#000000' : line.color;
      ctx.fillStyle = line.tool === 'erase' ? '#000000' : line.color;
      ctx.lineWidth = line.tool === 'erase' ? 20 : line.width;

      if (line.tool === 'rect' && line.start && line.end) {
        ctx.strokeRect(
          Math.min(line.start.x, line.end.x),
          Math.min(line.start.y, line.end.y),
          Math.abs(line.end.x - line.start.x),
          Math.abs(line.end.y - line.start.y)
        );
      } else if (line.tool === 'circle' && line.start && line.end) {
        const cx = (line.start.x + line.end.x) / 2;
        const cy = (line.start.y + line.end.y) / 2;
        const rx = Math.abs(line.end.x - line.start.x) / 2;
        const ry = Math.abs(line.end.y - line.start.y) / 2;
        ctx.beginPath();
        ctx.ellipse(cx, cy, Math.max(rx, 1), Math.max(ry, 1), 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (line.tool === 'line' && line.start && line.end) {
        ctx.beginPath();
        ctx.moveTo(line.start.x, line.start.y);
        ctx.lineTo(line.end.x, line.end.y);
        ctx.stroke();
      } else if (line.points.length === 1) {
        ctx.beginPath();
        ctx.arc(line.points[0].x, line.points[0].y, (line.tool === 'erase' ? 10 : line.width / 2), 0, Math.PI * 2);
        ctx.fill();
      } else if (line.points.length > 1) {
        ctx.beginPath();
        ctx.moveTo(line.points[0].x, line.points[0].y);
        for (let i = 1; i < line.points.length - 1; i++) {
          const xc = (line.points[i].x + line.points[i + 1].x) / 2;
          const yc = (line.points[i].y + line.points[i + 1].y) / 2;
          ctx.quadraticCurveTo(line.points[i].x, line.points[i].y, xc, yc);
        }
        ctx.lineTo(
          line.points[line.points.length - 1].x,
          line.points[line.points.length - 1].y
        );
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.textBaseline = 'top';
    for (const t of texts) {
      ctx.font = `${t.fontSize}px sans-serif`;
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }

    if (isSelecting && selectionStart && selectionCurrent) {
      const rx = Math.min(selectionStart.x, selectionCurrent.x);
      const ry = Math.min(selectionStart.y, selectionCurrent.y);
      const rw = Math.abs(selectionCurrent.x - selectionStart.x);
      const rh = Math.abs(selectionCurrent.y - selectionStart.y);

      ctx.strokeStyle = '#4f46e5';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(79, 70, 229, 0.08)';
      ctx.fillRect(rx, ry, rw, rh);
    }

    ctx.restore();
  }, [lines, currentLine, texts, isSelecting, selectionStart, selectionCurrent, syncCanvasResolution]);

  useEffect(() => {
    if (rightPanelOpen && rightPanelTab === 'rough') {
      redraw();
    }
  }, [redraw, rightPanelOpen, rightPanelTab]);

  // Watch container resize cleanly using ResizeObserver
  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (rightPanelOpen && rightPanelTab === 'rough') {
        redraw();
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [redraw, rightPanelOpen, rightPanelTab]);

  // Compute exact CSS pixel coordinates relative to the canvas element itself
  const getCoordinates = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const commitCanvasText = () => {
    if (activeTextInput && activeTextInput.text.trim()) {
      pushState({
        texts: [
          ...texts,
          {
            id: generateId(),
            x: activeTextInput.x,
            y: activeTextInput.y,
            text: activeTextInput.text,
            color: penColor,
            fontSize: 15,
          },
        ],
      });
    }
    setActiveTextInput(null);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeTextInput) commitCanvasText();
    setSelectionImgData(null);
    const coords = getCoordinates(e);

    if (mode === 'text') {
      setActiveTextInput({ x: coords.x, y: coords.y, text: '' });
      return;
    }

    if (mode === 'select') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsSelecting(true);
      setSelectionStart(coords);
      setSelectionCurrent(coords);
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDrawing(true);
    if (mode === 'rect' || mode === 'circle' || mode === 'line') {
      setCurrentLine({
        tool: mode,
        color: penColor,
        width: penSize,
        points: [],
        start: coords,
        end: coords,
      });
    } else {
      setCurrentLine({
        tool: mode,
        color: penColor,
        width: penSize,
        points: [coords],
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const coords = getCoordinates(e);
    if (mode === 'select' && isSelecting) {
      setSelectionCurrent(coords);
      return;
    }
    if (!isDrawing || !currentLine) return;
    if (currentLine.tool === 'rect' || currentLine.tool === 'circle' || currentLine.tool === 'line') {
      setCurrentLine({ ...currentLine, end: coords });
    } else {
      setCurrentLine({ ...currentLine, points: [...currentLine.points, coords] });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    if (isDrawing && currentLine) {
      setIsDrawing(false);
      pushState({ lines: [...lines, currentLine] });
      setCurrentLine(null);
    } else if (mode === 'select' && isSelecting && selectionStart && selectionCurrent) {
      setIsSelecting(false);
      const x = Math.min(selectionStart.x, selectionCurrent.x);
      const y = Math.min(selectionStart.y, selectionCurrent.y);
      const w = Math.abs(selectionCurrent.x - selectionStart.x);
      const h = Math.abs(selectionCurrent.y - selectionStart.y);
      setSelectionStart(null);
      setSelectionCurrent(null);

      if (w > 10 && h > 10 && canvasRef.current) {
        const dpr = window.devicePixelRatio || 1;
        const temp = document.createElement('canvas');
        temp.width = Math.round(w * dpr);
        temp.height = Math.round(h * dpr);
        const tCtx = temp.getContext('2d');
        if (tCtx) {
          tCtx.fillStyle = pageColor;
          tCtx.fillRect(0, 0, temp.width, temp.height);
          tCtx.drawImage(
            canvasRef.current,
            Math.round(x * dpr),
            Math.round(y * dpr),
            Math.round(w * dpr),
            Math.round(h * dpr),
            0,
            0,
            Math.round(w * dpr),
            Math.round(h * dpr)
          );
          const containerH = containerRef.current?.clientHeight ?? 500;
          const actionTop =
            y + h + 44 < containerH ? y + h + 6 : Math.max(8, y - 38);
          setSelectionImgData({ src: temp.toDataURL('image/png'), x, y, w, h, actionTop });
        }
      }
    }
  };

  const handleImportSelectionToNote = () => {
    if (!selectionImgData) return;
    if (!editor || !selectedNoteId) {
      toast.error('Open a note in the middle editor first');
      return;
    }
    editor.chain().focus().setImage({ src: selectionImgData.src }).run();
    setSelectionImgData(null);
    setMode('draw');
    toast.success('Rough selection imported to note');
  };

  const exportRoughPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const tmp = document.createElement('canvas');
    tmp.width = canvas.width;
    tmp.height = canvas.height;
    const ctx = tmp.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = pageColor;
    ctx.fillRect(0, 0, tmp.width, tmp.height);
    ctx.drawImage(canvas, 0, 0);
    const a = document.createElement('a');
    a.download = `scratchpen-rough-${Date.now()}.png`;
    a.href = tmp.toDataURL('image/png');
    a.click();
    toast.success('Rough work exported as PNG');
  };

  // Precision cursor whose exact tip hotspot (0, 22) matches the drawing contact point
  const canvasCursor =
    mode === 'draw'
      ? `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='22' height='22' viewBox='0 0 24 24' fill='none' stroke='%231a1a2e' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z' fill='white'/></svg>") 2 20, crosshair`
      : mode === 'erase'
        ? `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20' viewBox='0 0 20 20'><circle cx='10' cy='10' r='8' fill='rgba(255,255,255,0.6)' stroke='%23ef4444' stroke-width='1.5'/></svg>") 10 10, cell`
        : mode === 'text'
          ? 'text'
          : 'crosshair';

  // ── Sticky Notes CRUD ─────────────────────────────────────────
  const saveStickies = async (next: StickyNoteItem[]) => {
    if (note) {
      await updateNote(note.id, { stickyNotes: next });
    } else {
      setLocalStickies(next);
    }
  };

  const addStickyNote = async () => {
    const item: StickyNoteItem = {
      id: generateId(),
      text: '',
      color: STICKY_COLORS[stickyNotes.length % STICKY_COLORS.length].value,
      createdAt: Date.now(),
    };
    setFocusedStickyId(item.id);
    await saveStickies([item, ...stickyNotes]);
  };

  const updateStickyText = async (id: string, text: string) => {
    await saveStickies(stickyNotes.map(s => (s.id === id ? { ...s, text } : s)));
  };

  const updateStickyColor = async (id: string, color: string) => {
    await saveStickies(stickyNotes.map(s => (s.id === id ? { ...s, color } : s)));
  };

  const deleteSticky = async (id: string) => {
    await saveStickies(stickyNotes.filter(s => s.id !== id));
  };

  const insertStickyIntoNote = (text: string) => {
    if (!editor || !text.trim()) return;
    editor.chain().focus().insertContent(`<p>${text.replace(/\n/g, '<br/>')}</p>`).run();
    toast.success('Inserted sticky note into document');
  };

  // ── Next Steps ("What to do next") CRUD ───────────────────────
  const saveSteps = async (next: NextStepItem[]) => {
    if (note) {
      await updateNote(note.id, { nextSteps: next });
    } else {
      setLocalSteps(next);
    }
  };

  const addNextStep = async () => {
    const trimmed = newStepText.trim();
    if (!trimmed) return;
    const item: NextStepItem = { id: generateId(), text: trimmed, done: false };
    setNewStepText('');
    await saveSteps([...nextSteps, item]);
  };

  const toggleNextStep = async (id: string) => {
    await saveSteps(nextSteps.map(s => (s.id === id ? { ...s, done: !s.done } : s)));
  };

  const deleteNextStep = async (id: string) => {
    await saveSteps(nextSteps.filter(s => s.id !== id));
  };

  const outlineHeadings = extractHeadings(note?.content);

  const jumpToHeading = (headingIndex: number) => {
    const area = document.getElementById('editor-export-area');
    if (!area) return;
    const elements = area.querySelectorAll('h1, h2, h3');
    const target = elements[headingIndex];
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  // ── Collapsed Right Rail ──────────────────────────────────────
  if (!rightPanelOpen) {
    return (
      <aside className="hidden md:flex flex-col items-center py-3 gap-2 w-11 border-l border-[var(--color-border)] bg-[var(--sidebar-bg)] shrink-0 z-20">
        <button
          type="button"
          onClick={() => setRightPanelOpen(true)}
          className="w-8 h-8 rounded-[var(--radius-md)] flex items-center justify-center text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] cursor-pointer transition-colors"
          title="Expand right sidebar"
        >
          <PanelRightOpen size={16} />
        </button>

        <div className="w-6 h-px bg-[var(--color-border)] my-0.5" />

        <button
          type="button"
          onClick={() => {
            setRightPanelTab('rough');
            setRightPanelOpen(true);
          }}
          className="w-8 h-8 rounded-[var(--radius-md)] flex items-center justify-center text-[var(--color-text-tertiary)] hover:text-[var(--color-accent)] hover:bg-[var(--color-accent-light)] cursor-pointer transition-colors"
          title="Rough Work"
        >
          <PencilRuler size={15} />
        </button>

        <button
          type="button"
          onClick={() => {
            setRightPanelTab('sticky');
            setRightPanelOpen(true);
          }}
          className="w-8 h-8 rounded-[var(--radius-md)] flex items-center justify-center text-[var(--color-text-tertiary)] hover:text-[var(--color-accent)] hover:bg-[var(--color-accent-light)] cursor-pointer transition-colors"
          title="Sticky Notes"
        >
          <StickyNote size={15} />
        </button>

        <button
          type="button"
          onClick={() => {
            setRightPanelTab('outline');
            setRightPanelOpen(true);
          }}
          className="w-8 h-8 rounded-[var(--radius-md)] flex items-center justify-center text-[var(--color-text-tertiary)] hover:text-[var(--color-accent)] hover:bg-[var(--color-accent-light)] cursor-pointer transition-colors"
          title="Outline & What To Do Next"
        >
          <ListTodo size={15} />
        </button>
      </aside>
    );
  }

  return (
    <aside className="w-[320px] lg:w-[360px] h-full bg-[var(--sidebar-bg)] border-l border-[var(--color-border)] flex flex-col shrink-0 absolute right-0 md:relative z-30 shadow-[-8px_0_20px_-4px_rgba(0,0,0,0.08)] md:shadow-none">
      {/* Right Sidebar Header & Tabs */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-[var(--color-border)] bg-[var(--color-surface)]">
        <div className="flex items-center gap-1 bg-[var(--color-bg-tertiary)] p-0.5 rounded-[var(--radius-md)]">
          <button
            type="button"
            onClick={() => setRightPanelTab('rough')}
            className={cn(
              'flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-sm)] text-xs font-medium transition-colors cursor-pointer',
              rightPanelTab === 'rough'
                ? 'bg-[var(--color-surface)] text-[var(--color-accent)] shadow-xs'
                : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
            )}
          >
            <PencilRuler size={13} />
            <span>Rough</span>
          </button>

          <button
            type="button"
            onClick={() => setRightPanelTab('sticky')}
            className={cn(
              'flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-sm)] text-xs font-medium transition-colors cursor-pointer',
              rightPanelTab === 'sticky'
                ? 'bg-[var(--color-surface)] text-[var(--color-accent)] shadow-xs'
                : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
            )}
          >
            <StickyNote size={13} />
            <span>Sticky</span>
            {stickyNotes.length > 0 && (
              <span className="text-[10px] opacity-70">({stickyNotes.length})</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setRightPanelTab('outline')}
            className={cn(
              'flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-sm)] text-xs font-medium transition-colors cursor-pointer',
              rightPanelTab === 'outline'
                ? 'bg-[var(--color-surface)] text-[var(--color-accent)] shadow-xs'
                : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
            )}
          >
            <ListTodo size={13} />
            <span>Outline</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setRightPanelOpen(false)}
          className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] cursor-pointer transition-colors"
          title="Collapse right sidebar"
          aria-label="Collapse right sidebar"
        >
          <PanelRightClose size={16} />
        </button>
      </div>

      {/* ─── TAB 1: REDESIGNED ROUGH WORK PAD ────────────────────────── */}
      {rightPanelTab === 'rough' && (
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Clean 2-Row Excalidraw-inspired Rough Controls (Zero clipping!) */}
          <div className="px-2.5 py-2 border-b border-[var(--color-border)] bg-[var(--color-surface)] space-y-2">
            {/* Row 1: Drawing & Selection Tools */}
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-0.5">
                {(
                  [
                    { id: 'draw', icon: <Pencil size={14} />, title: 'Pencil' },
                    { id: 'rect', icon: <Square size={14} />, title: 'Rectangle' },
                    { id: 'circle', icon: <Circle size={14} />, title: 'Circle' },
                    { id: 'line', icon: <Minus size={14} />, title: 'Line' },
                    { id: 'text', icon: <Type size={14} />, title: 'Text' },
                    { id: 'erase', icon: <Eraser size={14} />, title: 'Eraser' },
                  ] as const
                ).map(t => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setMode(t.id);
                      setSelectionImgData(null);
                    }}
                    className={cn(
                      'p-1.5 rounded-[var(--radius-sm)] transition-colors cursor-pointer',
                      mode === t.id
                        ? 'bg-[var(--color-accent)] text-white shadow-xs'
                        : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)]'
                    )}
                    title={t.title}
                  >
                    {t.icon}
                  </button>
                ))}
              </div>

              {/* Dedicated Rectangle Box Select -> Import button */}
              <button
                type="button"
                onClick={() => setMode('select')}
                className={cn(
                  'flex items-center gap-1 px-2 py-1 rounded-[var(--radius-sm)] text-[11px] font-medium border transition-colors cursor-pointer',
                  mode === 'select'
                    ? 'bg-[var(--color-accent-light)] border-[var(--color-accent)] text-[var(--color-accent)]'
                    : 'border-[var(--color-border)] bg-[var(--color-bg-secondary)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)]'
                )}
                title="Draw a rectangle box around any sketch to import it into your note"
              >
                <BoxSelect size={13} />
                <span>Box Import</span>
              </button>
            </div>

            {/* Row 2: Colors, Stroke Width & Actions */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {PEN_SWATCHES.map(c => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      setPenColor(c);
                      if (mode === 'erase') setMode('draw');
                    }}
                    className={cn(
                      'w-4 h-4 rounded-full border cursor-pointer transition-transform hover:scale-110',
                      penColor === c ? 'ring-2 ring-offset-1 ring-[var(--color-accent)] border-white' : 'border-black/15'
                    )}
                    style={{ backgroundColor: c }}
                    title={`Color ${c}`}
                  />
                ))}

                <label
                  className="w-5 h-5 rounded border border-[var(--color-border)] overflow-hidden cursor-pointer ml-0.5"
                  title="Custom pen color"
                >
                  <input
                    type="color"
                    value={penColor}
                    onChange={e => setPenColor(e.target.value)}
                    className="w-7 h-7 -m-1 p-0 border-0 cursor-pointer"
                  />
                </label>

                <label
                  className="w-5 h-5 rounded border border-[var(--color-border)] overflow-hidden cursor-pointer"
                  title="Rough pad background color"
                >
                  <input
                    type="color"
                    value={pageColor}
                    onChange={e => pushState({ pageColor: e.target.value })}
                    className="w-7 h-7 -m-1 p-0 border-0 cursor-pointer"
                  />
                </label>
              </div>

              <div className="flex items-center gap-0.5 shrink-0">
                <select
                  value={penSize}
                  onChange={e => setPenSize(Number(e.target.value))}
                  className="text-[11px] bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded px-1 py-0.5 outline-none text-[var(--color-text-secondary)] mr-0.5 cursor-pointer"
                  title="Stroke size"
                >
                  <option value={2}>2px</option>
                  <option value={3}>3px</option>
                  <option value={6}>6px</option>
                  <option value={10}>10px</option>
                </select>

                <button
                  type="button"
                  onClick={() => historyIndex > 0 && setHistoryIndex(historyIndex - 1)}
                  disabled={historyIndex === 0}
                  className="p-1 rounded text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] disabled:opacity-35 cursor-pointer"
                  title="Undo"
                >
                  <Undo size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => historyIndex < history.length - 1 && setHistoryIndex(historyIndex + 1)}
                  disabled={historyIndex >= history.length - 1}
                  className="p-1 rounded text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] disabled:opacity-35 cursor-pointer"
                  title="Redo"
                >
                  <Redo size={13} />
                </button>
                <button
                  type="button"
                  onClick={exportRoughPng}
                  className="p-1 rounded text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
                  title="Download PNG"
                >
                  <Download size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    pushState({ lines: [], texts: [] });
                    setSelectionImgData(null);
                  }}
                  className="p-1 rounded text-[var(--color-text-secondary)] hover:text-[var(--color-error)] hover:bg-[var(--color-error-bg)] cursor-pointer"
                  title="Clear Rough Pad"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>

            {mode === 'select' && !selectionImgData && (
              <p className="text-[11px] text-[var(--color-accent)] bg-[var(--color-accent-light)] px-2 py-1 rounded-[var(--radius-sm)]">
                Drag a rectangle box over any sketch below to import it into your note.
              </p>
            )}
          </div>

          {/* Rough Canvas Area */}
          <div
            className="flex-1 relative overflow-hidden"
            style={{
              backgroundColor: pageColor,
              backgroundImage:
                pageColor === '#ffffff'
                  ? 'radial-gradient(#e2e8f0 1px, transparent 1px)'
                  : undefined,
              backgroundSize: '18px 18px',
            }}
            ref={containerRef}
          >
            <canvas
              ref={canvasRef}
              className="absolute inset-0 w-full h-full block touch-none"
              style={{ cursor: canvasCursor }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            />

            {activeTextInput && (
              <textarea
                ref={textInputRef}
                className="absolute bg-white/95 outline-none border border-[var(--color-accent)] rounded px-1.5 py-0.5 resize-none text-sm shadow-xs"
                style={{
                  left: activeTextInput.x,
                  top: activeTextInput.y,
                  color: penColor,
                  minWidth: '100px',
                }}
                value={activeTextInput.text}
                onChange={e => setActiveTextInput({ ...activeTextInput, text: e.target.value })}
                onBlur={commitCanvasText}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    commitCanvasText();
                  }
                }}
              />
            )}

            {/* Selected Rectangle Box + One-Click Import Action */}
            {selectionImgData && (
              <>
                <div
                  draggable
                  onDragStart={e => {
                    e.dataTransfer.setData(
                      'text/html',
                      `<img src="${selectionImgData.src}" alt="Rough Work Sketch" />`
                    );
                  }}
                  className="absolute border-2 border-dashed border-[var(--color-accent)] bg-[var(--color-accent)]/5 cursor-move"
                  style={{
                    left: selectionImgData.x,
                    top: selectionImgData.y,
                    width: selectionImgData.w,
                    height: selectionImgData.h,
                  }}
                  title="Click Import to Note or drag into your document"
                />

                <div
                  className="absolute z-20 flex items-center gap-1 bg-[var(--color-surface-raised)] border border-[var(--color-border)] rounded-[var(--radius-md)] shadow-md p-1 animate-fade-in"
                  style={{
                    left: Math.max(8, Math.min(selectionImgData.x, 140)),
                    top: selectionImgData.actionTop,
                  }}
                >
                  <button
                    type="button"
                    onClick={handleImportSelectionToNote}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--color-accent)] text-white text-[11px] font-medium hover:bg-[var(--color-accent-hover)] cursor-pointer"
                  >
                    <FilePlus2 size={12} />
                    <span>Import to Note</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectionImgData(null)}
                    className="p-1 rounded-[var(--radius-sm)] text-[var(--color-text-muted)] hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)] cursor-pointer"
                    title="Cancel selection"
                  >
                    <X size={13} />
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ─── TAB 2: DIRECTLY EDITABLE STICKY NOTES ───────────────────── */}
      {rightPanelTab === 'sticky' && (
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-[var(--color-border)]">
            <span className="text-xs text-[var(--color-text-secondary)]">
              Quick scratch stickies
            </span>
            <button
              type="button"
              onClick={addStickyNote}
              className="flex items-center gap-1 px-2.5 py-1 rounded-[var(--radius-md)] bg-[var(--color-accent)] text-white text-xs font-medium hover:bg-[var(--color-accent-hover)] transition-colors cursor-pointer"
            >
              <Plus size={13} />
              <span>Add Sticky</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3 custom-scrollbar">
            {stickyNotes.length === 0 ? (
              <div className="text-center py-10 px-4">
                <StickyNote size={28} className="mx-auto mb-2.5 text-[var(--color-text-muted)] opacity-50" />
                <p className="text-xs font-medium text-[var(--color-text-secondary)] mb-1">
                  No sticky notes yet
                </p>
                <p className="text-[11px] text-[var(--color-text-muted)] mb-3">
                  Capture quick reminders, formulas, or ideas alongside your note.
                </p>
                <button
                  type="button"
                  onClick={addStickyNote}
                  className="px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
                >
                  + Create Sticky Note
                </button>
              </div>
            ) : (
              stickyNotes.map(sticky => (
                <div
                  key={sticky.id}
                  className="rounded-[var(--radius-md)] p-3 shadow-sm border border-black/10 transition-shadow hover:shadow-md"
                  style={{ backgroundColor: sticky.color }}
                >
                  <textarea
                    autoFocus={focusedStickyId === sticky.id}
                    value={sticky.text}
                    onChange={e => void updateStickyText(sticky.id, e.target.value)}
                    placeholder="Write on sticky note..."
                    rows={4}
                    className="w-full bg-transparent text-[13px] text-gray-900 placeholder:text-gray-600/70 resize-y outline-none leading-relaxed"
                  />

                  <div className="flex items-center justify-between pt-2 mt-1 border-t border-black/10">
                    <div className="flex items-center gap-1">
                      {STICKY_COLORS.map(c => (
                        <button
                          key={c.value}
                          type="button"
                          onClick={() => void updateStickyColor(sticky.id, c.value)}
                          className={cn(
                            'w-4 h-4 rounded-full border cursor-pointer transition-transform hover:scale-110',
                            sticky.color === c.value ? 'border-gray-900 scale-110' : 'border-black/20'
                          )}
                          style={{ backgroundColor: c.value }}
                          title={c.label}
                        />
                      ))}
                    </div>

                    <div className="flex items-center gap-1">
                      {editor && sticky.text.trim() && (
                        <button
                          type="button"
                          onClick={() => insertStickyIntoNote(sticky.text)}
                          className="p-1 rounded text-gray-700 hover:bg-black/10 cursor-pointer"
                          title="Insert into main note"
                        >
                          <ArrowRight size={13} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void deleteSticky(sticky.id)}
                        className="p-1 rounded text-gray-700 hover:text-red-700 hover:bg-black/10 cursor-pointer"
                        title="Delete sticky note"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ─── TAB 3: OUTLINE & WHAT TO DO NEXT ────────────────────────── */}
      {rightPanelTab === 'outline' && (
        <div className="flex-1 overflow-y-auto p-3.5 space-y-5 custom-scrollbar">
          <div>
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-2">
              What to do next
            </h3>

            <div className="flex items-center gap-1.5 mb-2.5">
              <input
                type="text"
                value={newStepText}
                onChange={e => setNewStepText(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && void addNextStep()}
                placeholder="Add next step or task..."
                className="flex-1 px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] text-xs text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)]"
              />
              <button
                type="button"
                onClick={() => void addNextStep()}
                className="p-1.5 rounded-[var(--radius-md)] bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-hover)] cursor-pointer shrink-0"
                title="Add step"
              >
                <Plus size={14} />
              </button>
            </div>

            <div className="space-y-1.5">
              {nextSteps.length === 0 ? (
                <p className="text-xs text-[var(--color-text-muted)] italic py-2">
                  Track action items or next steps for this note.
                </p>
              ) : (
                nextSteps.map(step => (
                  <div
                    key={step.id}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-[var(--radius-md)] bg-[var(--color-surface)] border border-[var(--color-border)] group"
                  >
                    <button
                      type="button"
                      onClick={() => void toggleNextStep(step.id)}
                      className={cn(
                        'w-4 h-4 rounded border flex items-center justify-center cursor-pointer shrink-0 transition-colors',
                        step.done
                          ? 'bg-[var(--color-accent)] border-[var(--color-accent)] text-white'
                          : 'border-[var(--color-border)] hover:border-[var(--color-accent)]'
                      )}
                    >
                      {step.done && <Check size={11} />}
                    </button>
                    <span
                      className={cn(
                        'flex-1 text-xs break-words',
                        step.done
                          ? 'line-through text-[var(--color-text-muted)]'
                          : 'text-[var(--color-text-primary)]'
                      )}
                    >
                      {step.text}
                    </span>
                    <button
                      type="button"
                      onClick={() => void deleteNextStep(step.id)}
                      className="opacity-0 group-hover:opacity-100 p-0.5 text-[var(--color-text-muted)] hover:text-[var(--color-error)] cursor-pointer"
                      title="Remove"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="border-t border-[var(--color-border)] pt-4">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-2">
              Document Outline
            </h3>

            {outlineHeadings.length === 0 ? (
              <p className="text-xs text-[var(--color-text-muted)] italic">
                Add H1, H2, or H3 headings in your note to generate a live outline.
              </p>
            ) : (
              <div className="space-y-1">
                {outlineHeadings.map(h => (
                  <button
                    key={`${h.index}-${h.text}`}
                    type="button"
                    onClick={() => jumpToHeading(h.index)}
                    className="w-full text-left px-2 py-1 rounded-[var(--radius-sm)] text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)] truncate cursor-pointer transition-colors"
                    style={{ paddingLeft: `${8 + (h.level - 1) * 12}px` }}
                  >
                    <span className="text-[10px] text-[var(--color-text-muted)] mr-1.5 font-mono">
                      H{h.level}
                    </span>
                    {h.text}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
