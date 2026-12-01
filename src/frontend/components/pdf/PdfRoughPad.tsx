'use client';

import React, { useRef, useState, useEffect, useCallback } from 'react';
import type { PdfRoughData, PdfRoughStroke, PdfRoughText } from '@/shared/types/pdf-session';
import { cn, generateId } from '@/shared/utils';
import {
  Pencil,
  Square,
  Circle,
  Minus,
  Type,
  Eraser,
  Undo2,
  Redo2,
  Download,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';

const PEN_SWATCHES = ['#1a1a2e', '#ef4444', '#2563eb', '#16a34a', '#9333ea', '#f59e0b'];

interface PdfRoughPadProps {
  initialData?: PdfRoughData;
  onSave: (data: PdfRoughData) => void;
}

export function PdfRoughPad({ initialData, onSave }: PdfRoughPadProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [mode, setMode] = useState<'draw' | 'rect' | 'circle' | 'line' | 'text' | 'erase'>('draw');
  const [penColor, setPenColor] = useState('#1a1a2e');
  const [penSize, setPenSize] = useState(3);

  const [lines, setLines] = useState<PdfRoughStroke[]>(initialData?.lines ?? []);
  const [texts, setTexts] = useState<PdfRoughText[]>(initialData?.texts ?? []);
  const [pageColor, setPageColor] = useState<string>(initialData?.pageColor ?? '#ffffff');
  const [redoStack, setRedoStack] = useState<PdfRoughData[]>([]);
  const [undoStack, setUndoStack] = useState<PdfRoughData[]>([]);

  const [currentLine, setCurrentLine] = useState<PdfRoughStroke | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [activeTextInput, setActiveTextInput] = useState<{
    x: number;
    y: number;
    text: string;
  } | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (activeTextInput && textInputRef.current) {
      textInputRef.current.focus();
    }
  }, [activeTextInput]);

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
        ctx.arc(
          line.points[0].x,
          line.points[0].y,
          line.tool === 'erase' ? 10 : line.width / 2,
          0,
          Math.PI * 2
        );
        ctx.fill();
      } else if (line.points.length > 1) {
        ctx.beginPath();
        ctx.moveTo(line.points[0].x, line.points[0].y);
        for (let i = 1; i < line.points.length - 1; i++) {
          const xc = (line.points[i].x + line.points[i + 1].x) / 2;
          const yc = (line.points[i].y + line.points[i + 1].y) / 2;
          ctx.quadraticCurveTo(line.points[i].x, line.points[i].y, xc, yc);
        }
        ctx.lineTo(line.points[line.points.length - 1].x, line.points[line.points.length - 1].y);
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

    ctx.restore();
  }, [lines, currentLine, texts, syncCanvasResolution]);

  useEffect(() => {
    redraw();
  }, [redraw]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => redraw());
    observer.observe(container);
    return () => observer.disconnect();
  }, [redraw]);

  const commitChange = (nextLines: PdfRoughStroke[], nextTexts: PdfRoughText[], nextBg = pageColor) => {
    setUndoStack(prev => [...prev, { lines, texts, pageColor }]);
    setRedoStack([]);
    setLines(nextLines);
    setTexts(nextTexts);
    setPageColor(nextBg);
    onSave({ lines: nextLines, texts: nextTexts, pageColor: nextBg });
  };

  const getCoordinates = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const commitText = () => {
    if (activeTextInput && activeTextInput.text.trim()) {
      const nextTexts: PdfRoughText[] = [
        ...texts,
        {
          id: generateId(),
          x: activeTextInput.x,
          y: activeTextInput.y,
          text: activeTextInput.text,
          color: penColor,
          fontSize: 15,
        },
      ];
      commitChange(lines, nextTexts);
    }
    setActiveTextInput(null);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeTextInput) commitText();
    const coords = getCoordinates(e);

    if (mode === 'text') {
      setActiveTextInput({ x: coords.x, y: coords.y, text: '' });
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
    if (!isDrawing || !currentLine) return;
    const coords = getCoordinates(e);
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
    if (!isDrawing || !currentLine) return;
    setIsDrawing(false);
    const nextLines = [...lines, currentLine];
    setCurrentLine(null);
    commitChange(nextLines, texts);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack(r => [...r, { lines, texts, pageColor }]);
    setUndoStack(u => u.slice(0, -1));
    setLines(prev.lines);
    setTexts(prev.texts);
    setPageColor(prev.pageColor);
    onSave(prev);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack(u => [...u, { lines, texts, pageColor }]);
    setRedoStack(r => r.slice(0, -1));
    setLines(next.lines);
    setTexts(next.texts);
    setPageColor(next.pageColor);
    onSave(next);
  };

  const handleExportPng = () => {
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
    a.download = `scratchpen-pdf-rough-${Date.now()}.png`;
    a.href = tmp.toDataURL('image/png');
    a.click();
    toast.success('Rough work exported as PNG');
  };

  const canvasCursor =
    mode === 'draw'
      ? `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='22' height='22' viewBox='0 0 24 24' fill='none' stroke='%231a1a2e' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z' fill='white'/></svg>") 2 20, crosshair`
      : mode === 'erase'
        ? `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20' viewBox='0 0 20 20'><circle cx='10' cy='10' r='8' fill='rgba(255,255,255,0.6)' stroke='%23ef4444' stroke-width='1.5'/></svg>") 10 10, cell`
        : mode === 'text'
          ? 'text'
          : 'crosshair';

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Rough Toolbar */}
      <div className="px-2.5 py-2 border-b border-[var(--color-border)] bg-[var(--color-surface)] space-y-2">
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
                onClick={() => setMode(t.id)}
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

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              className="p-1 rounded text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] disabled:opacity-35 cursor-pointer"
              title="Undo"
            >
              <Undo2 size={13} />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              className="p-1 rounded text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] disabled:opacity-35 cursor-pointer"
              title="Redo"
            >
              <Redo2 size={13} />
            </button>
            <button
              type="button"
              onClick={handleExportPng}
              className="p-1 rounded text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
              title="Download Rough PNG"
            >
              <Download size={13} />
            </button>
            <button
              type="button"
              onClick={() => commitChange([], [])}
              className="p-1 rounded text-[var(--color-text-secondary)] hover:text-[var(--color-error)] hover:bg-[var(--color-error-bg)] cursor-pointer"
              title="Clear Rough Pad"
            >
              <Trash2 size={13} />
            </button>
          </div>
        </div>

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
            <input
              type="color"
              value={penColor}
              onChange={e => setPenColor(e.target.value)}
              className="w-5 h-5 p-0 border border-[var(--color-border)] rounded cursor-pointer"
              title="Custom pen color"
            />
            <input
              type="color"
              value={pageColor}
              onChange={e => commitChange(lines, texts, e.target.value)}
              className="w-5 h-5 p-0 border border-[var(--color-border)] rounded cursor-pointer"
              title="Rough background color"
            />
          </div>

          <select
            value={penSize}
            onChange={e => setPenSize(Number(e.target.value))}
            className="text-[11px] bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded px-1 py-0.5 outline-none text-[var(--color-text-secondary)] cursor-pointer"
            title="Stroke size"
          >
            <option value={2}>2px</option>
            <option value={3}>3px</option>
            <option value={6}>6px</option>
            <option value={10}>10px</option>
          </select>
        </div>
      </div>

      {/* Rough Canvas */}
      <div
        ref={containerRef}
        className="flex-1 relative overflow-hidden"
        style={{
          backgroundColor: pageColor,
          backgroundImage:
            pageColor === '#ffffff' ? 'radial-gradient(#e2e8f0 1px, transparent 1px)' : undefined,
          backgroundSize: '18px 18px',
        }}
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
            onBlur={commitText}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                commitText();
              }
            }}
          />
        )}
      </div>
    </div>
  );
}
