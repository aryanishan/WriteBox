'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db/dexie';
import {
  createPdfSession,
  updatePdfSession,
  deletePdfSession,
} from '@/lib/db/pdf-sessions';
import { useTheme } from '@/frontend/contexts/ThemeProvider';
import { BrandLogo } from '@/frontend/components/ui/BrandLogo';
import type {
  PdfNextPoint,
  PdfPoint,
  PdfSession,
  PdfStroke,
  PdfTool,
} from '@/shared/types/pdf-session';
import { cn, generateId } from '@/shared/utils';
import {
  ArrowLeft,
  Upload,
  Highlighter,
  Pencil,
  Eraser,
  Square,
  Circle,
  Minus,
  ArrowUpRight,
  MousePointer2,
  Sparkles,
  Undo2,
  Redo2,
  Trash2,
  Download,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  PanelRightClose,
  PanelRightOpen,
  Sun,
  Moon,
  FileText,
  ListChecks,
  Plus,
  Check,
  Wand2,
  PencilRuler,
} from 'lucide-react';
import { PdfRoughPad } from './PdfRoughPad';
import { toast } from 'sonner';

const MARKER_COLORS = ['#facc15', '#4ade80', '#f472b6', '#60a5fa', '#fb923c', '#ef4444', '#1a1a2e'];

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  from: { x: number; y: number },
  to: { x: number; y: number },
  width: number
) {
  const headLen = Math.max(width * 3.5, 12);
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(
    to.x - headLen * Math.cos(angle - Math.PI / 6.5),
    to.y - headLen * Math.sin(angle - Math.PI / 6.5)
  );
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(
    to.x - headLen * Math.cos(angle + Math.PI / 6.5),
    to.y - headLen * Math.sin(angle + Math.PI / 6.5)
  );
  ctx.stroke();
}

function renderPdfStroke(
  ctx: CanvasRenderingContext2D,
  s: PdfStroke,
  w: number,
  h: number
) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = s.color;
  ctx.fillStyle = s.color;
  ctx.globalAlpha = s.opacity;
  ctx.lineWidth = s.width;

  const toPx = (p: PdfPoint) => ({ x: p.x * w, y: p.y * h });

  if ((s.tool === 'line' || s.tool === 'arrow') && s.start && s.end) {
    const p1 = toPx(s.start);
    const p2 = toPx(s.end);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    if (s.tool === 'arrow') {
      drawArrowhead(ctx, p1, p2, s.width);
    }
  } else if (s.tool === 'rect' && s.start && s.end) {
    const p1 = toPx(s.start);
    const p2 = toPx(s.end);
    ctx.strokeRect(
      Math.min(p1.x, p2.x),
      Math.min(p1.y, p2.y),
      Math.abs(p2.x - p1.x),
      Math.abs(p2.y - p1.y)
    );
  } else if (s.tool === 'circle' && s.start && s.end) {
    const p1 = toPx(s.start);
    const p2 = toPx(s.end);
    const cx = (p1.x + p2.x) / 2;
    const cy = (p1.y + p2.y) / 2;
    const rx = Math.abs(p2.x - p1.x) / 2;
    const ry = Math.abs(p2.y - p1.y) / 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(rx, 1), Math.max(ry, 1), 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (s.points.length === 1) {
    const p0 = toPx(s.points[0]);
    ctx.beginPath();
    ctx.arc(p0.x, p0.y, s.width / 2, 0, Math.PI * 2);
    ctx.fill();
  } else if (s.points.length > 1) {
    const pts = s.points.map(toPx);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) / 2;
      const my = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.stroke();
  }

  ctx.restore();
}

function hitTestPdfStroke(stroke: PdfStroke, pt: PdfPoint, threshold = 0.02): boolean {
  if (stroke.start && stroke.end) {
    const minX = Math.min(stroke.start.x, stroke.end.x) - threshold;
    const maxX = Math.max(stroke.start.x, stroke.end.x) + threshold;
    const minY = Math.min(stroke.start.y, stroke.end.y) - threshold;
    const maxY = Math.max(stroke.start.y, stroke.end.y) + threshold;
    return pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY;
  }
  return stroke.points.some(
    p => Math.hypot(p.x - pt.x, p.y - pt.y) <= threshold
  );
}

export function PdfAnnotatorPage() {
  const { resolvedTheme, setTheme } = useTheme();
  const sessions = useLiveQuery(async () => {
    const all = await db.pdfSessions.toArray();
    return all.filter(s => !s.isDeleted).sort((a, b) => b.updatedAt - a.updatedAt);
  });

  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1.15);
  const [tool, setTool] = useState<PdfTool>('marker');
  const [color, setColor] = useState('#facc15');
  const [strokeSize, setStrokeSize] = useState(4);
  const [rightOpen, setRightOpen] = useState(true);
  const [rightTab, setRightTab] = useState<'explain' | 'summary' | 'rough'>('explain');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [extractingText, setExtractingText] = useState(false);
  const [newPointText, setNewPointText] = useState('');
  const [redoMap, setRedoMap] = useState<Record<number, PdfStroke[]>>({});
  const [laserPos, setLaserPos] = useState<{ x: number; y: number } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement>(null);
  const pageSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const draftStrokeRef = useRef<PdfStroke | null>(null);
  const isDrawingRef = useRef(false);

  // Loaded PDFDocumentProxy cached in ref
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pdfDocRef = useRef<any>(null);
  const loadedDocSessionIdRef = useRef<string | null>(null);

  const activeSession: PdfSession | null =
    sessions?.find(s => s.id === selectedSessionId) ?? sessions?.[0] ?? null;

  useEffect(() => {
    if (sessions && sessions.length > 0 && !selectedSessionId) {
      queueMicrotask(() => setSelectedSessionId(sessions[0].id));
    }
  }, [sessions, selectedSessionId]);

  // Draw annotations onto the transparent overlay canvas
  const redrawAnnotations = useCallback(() => {
    const drawCanvas = drawCanvasRef.current;
    const { width, height } = pageSizeRef.current;
    if (!drawCanvas || width === 0 || height === 0) return;
    const ctx = drawCanvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    if (drawCanvas.width !== Math.round(width * dpr) || drawCanvas.height !== Math.round(height * dpr)) {
      drawCanvas.width = Math.round(width * dpr);
      drawCanvas.height = Math.round(height * dpr);
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const pageStrokes = activeSession?.annotations[currentPage] ?? [];
    for (const s of pageStrokes) {
      renderPdfStroke(ctx, s, width, height);
    }
    if (draftStrokeRef.current) {
      renderPdfStroke(ctx, draftStrokeRef.current, width, height);
    }
    ctx.restore();
  }, [activeSession, currentPage]);

  // Load & render active PDF page with pdfjs-dist
  useEffect(() => {
    if (!activeSession) return;
    let cancelled = false;

    const renderPage = async () => {
      try {
        const pdfjsLib = await import('pdfjs-dist');
        pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

        if (loadedDocSessionIdRef.current !== activeSession.id) {
          const dataCopy = activeSession.pdfData.slice(0);
          const loadingTask = pdfjsLib.getDocument({ data: dataCopy });
          pdfDocRef.current = await loadingTask.promise;
          loadedDocSessionIdRef.current = activeSession.id;
        }

        const doc = pdfDocRef.current;
        if (!doc || cancelled) return;
        const safePage = Math.max(1, Math.min(currentPage, doc.numPages));
        const page = await doc.getPage(safePage);
        if (cancelled) return;

        const viewport = page.getViewport({ scale: zoom });
        const pdfCanvas = pdfCanvasRef.current;
        const drawCanvas = drawCanvasRef.current;
        if (!pdfCanvas || !drawCanvas) return;

        const dpr = window.devicePixelRatio || 1;
        pdfCanvas.width = Math.round(viewport.width * dpr);
        pdfCanvas.height = Math.round(viewport.height * dpr);
        pdfCanvas.style.width = `${viewport.width}px`;
        pdfCanvas.style.height = `${viewport.height}px`;

        drawCanvas.style.width = `${viewport.width}px`;
        drawCanvas.style.height = `${viewport.height}px`;
        pageSizeRef.current = { width: viewport.width, height: viewport.height };

        const ctx = pdfCanvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        await page.render({
          canvasContext: ctx,
          viewport,
        }).promise;

        if (!cancelled) {
          redrawAnnotations();
        }
      } catch (err) {
        console.error('PDF render failed:', err);
        toast.error('Could not render PDF page');
      }
    };

    void renderPage();
    return () => {
      cancelled = true;
    };
  }, [activeSession, currentPage, zoom, redrawAnnotations]);

  // Redraw strokes whenever annotations update
  useEffect(() => {
    redrawAnnotations();
  }, [redrawAnnotations]);

  // Import PDF file
  const importPdfFile = async (file: File) => {
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      toast.error('Please select a valid .pdf file');
      return;
    }
    const toastId = toast.loading(`Importing "${file.name}"…`);
    try {
      const buffer = await file.arrayBuffer();
      const pdfjsLib = await import('pdfjs-dist');
      pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
      const doc = await pdfjsLib.getDocument({ data: buffer.slice(0) }).promise;
      const session = await createPdfSession(file.name, buffer, doc.numPages);
      pdfDocRef.current = doc;
      loadedDocSessionIdRef.current = session.id;
      setSelectedSessionId(session.id);
      setCurrentPage(1);
      toast.success(`Imported "${file.name}" (${doc.numPages} pages)`, { id: toastId });
    } catch (err) {
      console.error('PDF import error:', err);
      toast.error('Failed to read PDF file', { id: toastId });
    }
  };

  // Extract PDF text from current page into right sidebar explanation
  const handleExtractPageText = async () => {
    if (!activeSession || !pdfDocRef.current) return;
    setExtractingText(true);
    try {
      const page = await pdfDocRef.current.getPage(currentPage);
      const textContent = await page.getTextContent();
      const extracted = (textContent.items as Array<{ str?: string }>)
        .map(it => it.str ?? '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (!extracted) {
        toast.info('No selectable text found on this PDF page (it may be scanned)');
        return;
      }

      const prev = activeSession.pageExplanations[currentPage] ?? '';
      const nextText = prev
        ? `${prev}\n\n--- Extracted from Page ${currentPage} ---\n${extracted}`
        : `Page ${currentPage} Key Text:\n${extracted}`;
      await updatePdfSession(activeSession.id, {
        pageExplanations: {
          ...activeSession.pageExplanations,
          [currentPage]: nextText,
        },
      });
      setRightTab('explain');
      setRightOpen(true);
      toast.success('Extracted page text into explanation sidebar');
    } catch {
      toast.error('Unable to extract text from page');
    } finally {
      setExtractingText(false);
    }
  };

  // Pointer helpers for drawing on PDF
  const getNormPoint = (e: React.PointerEvent<HTMLCanvasElement>): PdfPoint => {
    const canvas = drawCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handleDrawPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!activeSession || tool === 'pointer' || tool === 'laser') return;
    const pt = getNormPoint(e);
    e.currentTarget.setPointerCapture(e.pointerId);

    if (tool === 'eraser') {
      isDrawingRef.current = true;
      const existing = activeSession.annotations[currentPage] ?? [];
      const filtered = existing.filter(s => !hitTestPdfStroke(s, pt));
      if (filtered.length !== existing.length) {
        void updatePdfSession(activeSession.id, {
          annotations: { ...activeSession.annotations, [currentPage]: filtered },
        });
      }
      return;
    }

    isDrawingRef.current = true;
    setRedoMap(prev => ({ ...prev, [currentPage]: [] }));
    const isMarker = tool === 'marker';
    draftStrokeRef.current = {
      id: generateId(),
      tool,
      color,
      width: isMarker ? strokeSize * 4.5 : strokeSize,
      opacity: isMarker ? 0.38 : 1,
      points: tool === 'pen' || tool === 'marker' ? [pt] : [],
      start: pt,
      end: pt,
    };
    redrawAnnotations();
  };

  const handleDrawPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (tool === 'laser') {
      const canvas = drawCanvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        setLaserPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
      }
      return;
    }

    if (!isDrawingRef.current || !activeSession) return;
    const pt = getNormPoint(e);

    if (tool === 'eraser') {
      const existing = activeSession.annotations[currentPage] ?? [];
      const filtered = existing.filter(s => !hitTestPdfStroke(s, pt));
      if (filtered.length !== existing.length) {
        void updatePdfSession(activeSession.id, {
          annotations: { ...activeSession.annotations, [currentPage]: filtered },
        });
      }
      return;
    }

    const draft = draftStrokeRef.current;
    if (!draft) return;
    if (draft.tool === 'pen' || draft.tool === 'marker') {
      draft.points = [...draft.points, pt];
    } else {
      draft.end = pt;
    }
    redrawAnnotations();
  };

  const handleDrawPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (tool === 'laser') {
      setLaserPos(null);
      return;
    }
    if (!isDrawingRef.current || !activeSession) return;
    isDrawingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    if (tool === 'eraser') return;
    const draft = draftStrokeRef.current;
    draftStrokeRef.current = null;
    if (!draft) return;

    const existing = activeSession.annotations[currentPage] ?? [];
    void updatePdfSession(activeSession.id, {
      annotations: {
        ...activeSession.annotations,
        [currentPage]: [...existing, draft],
      },
    });
  };

  // Undo / Redo / Clear current page
  const pageStrokes = activeSession?.annotations[currentPage] ?? [];
  const pageRedo = redoMap[currentPage] ?? [];

  const handleUndo = () => {
    if (!activeSession || pageStrokes.length === 0) return;
    const last = pageStrokes[pageStrokes.length - 1];
    setRedoMap(prev => ({ ...prev, [currentPage]: [...(prev[currentPage] ?? []), last] }));
    void updatePdfSession(activeSession.id, {
      annotations: {
        ...activeSession.annotations,
        [currentPage]: pageStrokes.slice(0, -1),
      },
    });
  };

  const handleRedo = () => {
    if (!activeSession || pageRedo.length === 0) return;
    const nextStroke = pageRedo[pageRedo.length - 1];
    setRedoMap(prev => ({
      ...prev,
      [currentPage]: pageRedo.slice(0, -1),
    }));
    void updatePdfSession(activeSession.id, {
      annotations: {
        ...activeSession.annotations,
        [currentPage]: [...pageStrokes, nextStroke],
      },
    });
  };

  const handleClearPageInk = () => {
    if (!activeSession || pageStrokes.length === 0) return;
    void updatePdfSession(activeSession.id, {
      annotations: { ...activeSession.annotations, [currentPage]: [] },
    });
    toast.success(`Cleared annotations on page ${currentPage}`);
  };

  const handleExportAnnotatedPage = () => {
    const pdfC = pdfCanvasRef.current;
    const drawC = drawCanvasRef.current;
    if (!pdfC || !drawC) return;
    const out = document.createElement('canvas');
    out.width = pdfC.width;
    out.height = pdfC.height;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(pdfC, 0, 0);
    ctx.drawImage(drawC, 0, 0);
    const link = document.createElement('a');
    link.download = `${(activeSession?.fileName || 'pdf').replace(/\.pdf$/i, '')}-page-${currentPage}.png`;
    link.href = out.toDataURL('image/png');
    link.click();
    toast.success(`Exported annotated page ${currentPage} as PNG`);
  };

  // Key points checklist handlers
  const addKeyPoint = () => {
    if (!activeSession || !newPointText.trim()) return;
    const next: PdfNextPoint[] = [
      ...activeSession.keyPoints,
      { id: generateId(), text: newPointText.trim(), done: false },
    ];
    setNewPointText('');
    void updatePdfSession(activeSession.id, { keyPoints: next });
  };

  const toggleKeyPoint = (id: string) => {
    if (!activeSession) return;
    void updatePdfSession(activeSession.id, {
      keyPoints: activeSession.keyPoints.map(k => (k.id === id ? { ...k, done: !k.done } : k)),
    });
  };

  const deleteKeyPoint = (id: string) => {
    if (!activeSession) return;
    void updatePdfSession(activeSession.id, {
      keyPoints: activeSession.keyPoints.filter(k => k.id !== id),
    });
  };

  const toolButtons: { id: PdfTool; icon: React.ReactNode; label: string }[] = [
    { id: 'pointer', icon: <MousePointer2 size={15} />, label: 'Scroll / Pointer' },
    { id: 'laser', icon: <Sparkles size={15} />, label: 'Laser Pointer' },
    { id: 'marker', icon: <Highlighter size={15} />, label: 'Marker Highlighter' },
    { id: 'pen', icon: <Pencil size={15} />, label: 'Pen' },
    { id: 'rect', icon: <Square size={15} />, label: 'Rectangle' },
    { id: 'circle', icon: <Circle size={15} />, label: 'Circle' },
    { id: 'line', icon: <Minus size={15} />, label: 'Line' },
    { id: 'arrow', icon: <ArrowUpRight size={15} />, label: 'Arrow' },
    { id: 'eraser', icon: <Eraser size={15} />, label: 'Eraser' },
  ];

  return (
    <div
      className="h-screen flex flex-col bg-[var(--color-bg-secondary)] overflow-hidden"
      onDragOver={e => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={() => setIsDraggingFile(false)}
      onDrop={e => {
        e.preventDefault();
        setIsDraggingFile(false);
        const file = e.dataTransfer.files?.[0];
        if (file) void importPdfFile(file);
      }}
    >
      {/* Top Navbar */}
      <header className="flex items-center justify-between px-4 py-2 border-b border-[var(--color-border)] bg-[var(--color-surface)] shrink-0 gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/"
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] transition-colors"
            title="Back to Home"
          >
            <ArrowLeft size={18} />
          </Link>
          <BrandLogo size="sm" />
          <span className="text-sm font-semibold text-[var(--color-text-primary)] hidden sm:inline">
            PDF Annotator
          </span>

          {/* Import PDF button */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[var(--radius-md)] bg-[var(--color-accent)] text-white text-xs font-medium hover:bg-[var(--color-accent-hover)] transition-colors cursor-pointer shrink-0"
          >
            <Upload size={13} />
            <span>Import PDF</span>
          </button>

          {/* Saved PDF selector */}
          {sessions && sessions.length > 0 && (
            <div className="flex items-center gap-1 min-w-0">
              <select
                value={activeSession?.id ?? ''}
                onChange={e => {
                  setSelectedSessionId(e.target.value);
                  setCurrentPage(1);
                }}
                className="text-xs px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-[var(--color-text-primary)] max-w-[160px] truncate outline-none cursor-pointer"
              >
                {sessions.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.fileName}
                  </option>
                ))}
              </select>
              {activeSession && (
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(`Remove "${activeSession.fileName}"?`)) {
                      void deletePdfSession(activeSession.id);
                      setSelectedSessionId(null);
                    }
                  }}
                  className="p-1 rounded text-[var(--color-text-muted)] hover:text-[var(--color-error)] cursor-pointer"
                  title="Remove current PDF"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Page & Zoom Controls */}
        {activeSession && (
          <div className="hidden md:flex items-center gap-2">
            <div className="flex items-center gap-1 bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded-[var(--radius-md)] px-1 py-0.5">
              <button
                type="button"
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage <= 1}
                className="p-1 rounded hover:bg-[var(--color-surface)] disabled:opacity-35 cursor-pointer"
                title="Previous page"
              >
                <ChevronLeft size={14} />
              </button>
              <span className="text-xs px-1.5 tabular-nums text-[var(--color-text-primary)]">
                {currentPage} / {activeSession.totalPages}
              </span>
              <button
                type="button"
                onClick={() => setCurrentPage(p => Math.min(activeSession.totalPages, p + 1))}
                disabled={currentPage >= activeSession.totalPages}
                className="p-1 rounded hover:bg-[var(--color-surface)] disabled:opacity-35 cursor-pointer"
                title="Next page"
              >
                <ChevronRight size={14} />
              </button>
            </div>

            <div className="flex items-center gap-1 bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded-[var(--radius-md)] px-1 py-0.5">
              <button
                type="button"
                onClick={() => setZoom(z => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
                className="p-1 rounded hover:bg-[var(--color-surface)] cursor-pointer"
                title="Zoom out"
              >
                <ZoomOut size={14} />
              </button>
              <span className="text-xs px-1 tabular-nums text-[var(--color-text-primary)]">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom(z => Math.min(2.4, Number((z + 0.15).toFixed(2))))}
                className="p-1 rounded hover:bg-[var(--color-surface)] cursor-pointer"
                title="Zoom in"
              >
                <ZoomIn size={14} />
              </button>
            </div>
          </div>
        )}

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
            title="Toggle theme"
          >
            {resolvedTheme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>

          <button
            type="button"
            onClick={() => setRightOpen(v => !v)}
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
            title={rightOpen ? 'Collapse explanation sidebar' : 'Expand explanation sidebar'}
          >
            {rightOpen ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}
          </button>
        </div>
      </header>

      {/* Teacher Marker & Drawing Toolbar */}
      {activeSession && (
        <div className="flex items-center justify-center gap-1.5 px-4 py-1.5 border-b border-[var(--color-border)] bg-[var(--color-surface)] flex-wrap shrink-0">
          {toolButtons.map(tb => (
            <button
              key={tb.id}
              type="button"
              onClick={() => setTool(tb.id)}
              title={tb.label}
              className={cn(
                'flex items-center gap-1 px-2 py-1.5 rounded-[var(--radius-sm)] text-xs transition-colors cursor-pointer',
                tool === tb.id
                  ? 'bg-[var(--color-accent)] text-white shadow-xs'
                  : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)]'
              )}
            >
              {tb.icon}
              <span className="hidden lg:inline">{tb.label.split(' ')[0]}</span>
            </button>
          ))}

          <div className="w-px h-4 bg-[var(--color-border)] mx-1" />

          {/* Marker & Pen Colors */}
          <div className="flex items-center gap-1">
            {MARKER_COLORS.map(c => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setColor(c);
                  if (tool === 'pointer' || tool === 'eraser') setTool('marker');
                }}
                className={cn(
                  'w-5 h-5 rounded-full border cursor-pointer transition-transform hover:scale-110',
                  color === c ? 'ring-2 ring-offset-1 ring-[var(--color-accent)] border-white' : 'border-black/15'
                )}
                style={{ backgroundColor: c }}
                title={`Color ${c}`}
              />
            ))}
            <input
              type="color"
              value={color}
              onChange={e => setColor(e.target.value)}
              className="w-5 h-5 p-0 border border-[var(--color-border)] rounded cursor-pointer"
              title="Custom color"
            />
          </div>

          <select
            value={strokeSize}
            onChange={e => setStrokeSize(Number(e.target.value))}
            className="text-xs px-1.5 py-1 rounded border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-[var(--color-text-secondary)] outline-none cursor-pointer"
            title="Marker / Pen width"
          >
            <option value={2}>Thin</option>
            <option value={4}>Medium</option>
            <option value={7}>Thick</option>
          </select>

          <div className="w-px h-4 bg-[var(--color-border)] mx-1" />

          <button
            type="button"
            onClick={handleUndo}
            disabled={pageStrokes.length === 0}
            className="p-1.5 rounded text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] disabled:opacity-35 cursor-pointer"
            title="Undo page annotation"
          >
            <Undo2 size={15} />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={pageRedo.length === 0}
            className="p-1.5 rounded text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] disabled:opacity-35 cursor-pointer"
            title="Redo page annotation"
          >
            <Redo2 size={15} />
          </button>
          <button
            type="button"
            onClick={handleClearPageInk}
            disabled={pageStrokes.length === 0}
            className="p-1.5 rounded text-[var(--color-text-secondary)] hover:text-[var(--color-error)] hover:bg-[var(--color-error-bg)] disabled:opacity-35 cursor-pointer"
            title="Clear annotations on this page"
          >
            <Trash2 size={15} />
          </button>
          <button
            type="button"
            onClick={handleExportAnnotatedPage}
            className="flex items-center gap-1 px-2 py-1 rounded border border-[var(--color-border)] text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
            title="Save annotated page as PNG"
          >
            <Download size={13} />
            <span className="hidden sm:inline">Save Page</span>
          </button>
        </div>
      )}

      {/* Main Split: Center PDF Canvas + Right Explanation Sidebar */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Center PDF Workspace */}
        <main className="flex-1 overflow-auto p-4 md:p-8 flex justify-center items-start custom-scrollbar relative">
          {!activeSession ? (
            <div className="my-auto max-w-md w-full bg-[var(--color-surface-raised)] border border-[var(--color-border)] rounded-[var(--radius-lg)] shadow-[var(--shadow-panel)] p-8 text-center">
              <div className="w-12 h-12 rounded-[var(--radius-md)] bg-[var(--color-accent-light)] text-[var(--color-accent)] flex items-center justify-center mx-auto mb-4">
                <Upload size={22} />
              </div>
              <h2 className="text-lg font-semibold text-[var(--color-text-primary)] mb-1.5">
                Import a PDF to Teach &amp; Annotate
              </h2>
              <p className="text-sm text-[var(--color-text-tertiary)] mb-5">
                Drop any lecture slides, textbook chapter, or worksheet here. Highlight with markers, draw diagrams directly on pages, and write explanations in the right sidebar.
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-[var(--radius-md)] bg-[var(--color-accent)] text-white text-sm font-medium hover:bg-[var(--color-accent-hover)] cursor-pointer"
              >
                <Upload size={15} />
                <span>Choose PDF File</span>
              </button>
            </div>
          ) : (
            <div className="relative inline-block bg-white rounded-sm shadow-[0_6px_28px_rgba(15,23,42,0.16)] border border-[var(--color-border)]">
              <canvas ref={pdfCanvasRef} className="block" />
              <canvas
                ref={drawCanvasRef}
                onPointerDown={handleDrawPointerDown}
                onPointerMove={handleDrawPointerMove}
                onPointerUp={handleDrawPointerUp}
                onPointerLeave={handleDrawPointerUp}
                className={cn(
                  'absolute inset-0 block touch-none',
                  tool === 'pointer'
                    ? 'pointer-events-none'
                    : tool === 'laser'
                      ? 'cursor-none'
                      : 'cursor-crosshair'
                )}
              />

              {/* Live Teaching Laser Pointer Dot */}
              {tool === 'laser' && laserPos && (
                <div
                  className="pointer-events-none absolute w-4 h-4 -ml-2 -mt-2 rounded-full bg-red-500 shadow-[0_0_12px_4px_rgba(239,68,68,0.65)] ring-2 ring-white"
                  style={{ left: laserPos.x, top: laserPos.y }}
                />
              )}
            </div>
          )}

          {isDraggingFile && (
            <div className="fixed inset-0 z-50 bg-[var(--color-accent)]/10 backdrop-blur-[2px] border-2 border-dashed border-[var(--color-accent)] flex items-center justify-center pointer-events-none">
              <div className="bg-[var(--color-surface-raised)] px-6 py-4 rounded-[var(--radius-lg)] shadow-lg text-sm font-medium text-[var(--color-text-primary)]">
                Drop PDF file to import
              </div>
            </div>
          )}
        </main>

        {/* Right Collapsible Sidebar — Explain PDF Content */}
        {rightOpen ? (
          <aside className="w-[320px] lg:w-[360px] h-full bg-[var(--sidebar-bg)] border-l border-[var(--color-border)] flex flex-col shrink-0 absolute right-0 md:relative z-30 shadow-[-8px_0_20px_-4px_rgba(0,0,0,0.08)] md:shadow-none">
            <div className="flex items-center justify-between px-3 py-2 border-b border-[var(--color-border)] bg-[var(--color-surface)]">
              <div className="flex items-center gap-0.5 bg-[var(--color-bg-tertiary)] p-0.5 rounded-[var(--radius-md)]">
                <button
                  type="button"
                  onClick={() => setRightTab('explain')}
                  className={cn(
                    'flex items-center gap-1 px-2 py-1 rounded-[var(--radius-sm)] text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap',
                    rightTab === 'explain'
                      ? 'bg-[var(--color-surface)] text-[var(--color-accent)] shadow-xs'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  )}
                >
                  <FileText size={12} />
                  <span>Explain Page</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('summary')}
                  className={cn(
                    'flex items-center gap-1 px-2 py-1 rounded-[var(--radius-sm)] text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap',
                    rightTab === 'summary'
                      ? 'bg-[var(--color-surface)] text-[var(--color-accent)] shadow-xs'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  )}
                >
                  <ListChecks size={12} />
                  <span>Key Points</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('rough')}
                  className={cn(
                    'flex items-center gap-1 px-2 py-1 rounded-[var(--radius-sm)] text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap',
                    rightTab === 'rough'
                      ? 'bg-[var(--color-surface)] text-[var(--color-accent)] shadow-xs'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  )}
                >
                  <PencilRuler size={12} />
                  <span>Rough</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setRightOpen(false)}
                className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
                title="Collapse explanation sidebar"
              >
                <PanelRightClose size={16} />
              </button>
            </div>

            {rightTab === 'rough' ? (
              <PdfRoughPad
                key={activeSession?.id ?? 'default-pdf-rough'}
                initialData={activeSession?.roughWork}
                onSave={data => {
                  if (activeSession) {
                    void updatePdfSession(activeSession.id, { roughWork: data });
                  }
                }}
              />
            ) : !activeSession ? (
              <div className="flex-1 flex items-center justify-center p-6 text-center text-xs text-[var(--color-text-muted)]">
                Import a PDF to write page-by-page explanations and teaching notes here.
              </div>
            ) : rightTab === 'explain' ? (
              <div className="flex-1 flex flex-col p-3.5 gap-3 overflow-hidden">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-[var(--color-text-primary)]">
                      Page {currentPage} Explanation
                    </h3>
                    <p className="text-[11px] text-[var(--color-text-muted)]">
                      Saved automatically per page
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleExtractPageText()}
                    disabled={extractingText}
                    className="flex items-center gap-1 px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[11px] font-medium text-[var(--color-accent)] hover:bg-[var(--color-accent-light)] cursor-pointer disabled:opacity-50"
                    title="Pull text from this PDF page into your explanation panel"
                  >
                    <Wand2 size={12} />
                    <span>Extract Text</span>
                  </button>
                </div>

                <textarea
                  value={activeSession.pageExplanations[currentPage] ?? ''}
                  onChange={e =>
                    void updatePdfSession(activeSession.id, {
                      pageExplanations: {
                        ...activeSession.pageExplanations,
                        [currentPage]: e.target.value,
                      },
                    })
                  }
                  placeholder={`Explain key concepts, examples, or definitions from Page ${currentPage}...`}
                  className="flex-1 w-full p-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm text-[var(--color-text-primary)] leading-relaxed resize-none outline-none focus:border-[var(--color-accent)] custom-scrollbar"
                />
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-3.5 space-y-4 custom-scrollbar">
                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-2">
                    Topics to Explain
                  </h3>
                  <div className="flex items-center gap-1.5 mb-2.5">
                    <input
                      type="text"
                      value={newPointText}
                      onChange={e => setNewPointText(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && addKeyPoint()}
                      placeholder="Add teaching point..."
                      className="flex-1 px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] text-xs text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)]"
                    />
                    <button
                      type="button"
                      onClick={addKeyPoint}
                      className="p-1.5 rounded-[var(--radius-md)] bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-hover)] cursor-pointer"
                    >
                      <Plus size={14} />
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {activeSession.keyPoints.map(kp => (
                      <div
                        key={kp.id}
                        className="flex items-center gap-2 px-2.5 py-1.5 rounded-[var(--radius-md)] bg-[var(--color-surface)] border border-[var(--color-border)] group"
                      >
                        <button
                          type="button"
                          onClick={() => toggleKeyPoint(kp.id)}
                          className={cn(
                            'w-4 h-4 rounded border flex items-center justify-center cursor-pointer shrink-0',
                            kp.done
                              ? 'bg-[var(--color-accent)] border-[var(--color-accent)] text-white'
                              : 'border-[var(--color-border)]'
                          )}
                        >
                          {kp.done && <Check size={11} />}
                        </button>
                        <span
                          className={cn(
                            'flex-1 text-xs break-words',
                            kp.done ? 'line-through text-[var(--color-text-muted)]' : 'text-[var(--color-text-primary)]'
                          )}
                        >
                          {kp.text}
                        </span>
                        <button
                          type="button"
                          onClick={() => deleteKeyPoint(kp.id)}
                          className="opacity-0 group-hover:opacity-100 p-0.5 text-[var(--color-text-muted)] hover:text-[var(--color-error)] cursor-pointer"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="border-t border-[var(--color-border)] pt-3">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-2">
                    Overall Lesson Summary
                  </h3>
                  <textarea
                    value={activeSession.summaryNotes}
                    onChange={e =>
                      void updatePdfSession(activeSession.id, {
                        summaryNotes: e.target.value,
                      })
                    }
                    rows={8}
                    placeholder="Write an overall summary, homework notes, or recap for this PDF..."
                    className="w-full p-2.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] text-xs text-[var(--color-text-primary)] leading-relaxed resize-y outline-none focus:border-[var(--color-accent)]"
                  />
                </div>
              </div>
            )}
          </aside>
        ) : (
          <aside className="hidden md:flex flex-col items-center py-3 gap-2 w-11 border-l border-[var(--color-border)] bg-[var(--sidebar-bg)] shrink-0">
            <button
              type="button"
              onClick={() => setRightOpen(true)}
              className="w-8 h-8 rounded-[var(--radius-md)] flex items-center justify-center text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
              title="Expand PDF Explanation Sidebar"
            >
              <PanelRightOpen size={16} />
            </button>
          </aside>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={e => {
          const file = e.target.files?.[0];
          if (file) void importPdfFile(file);
          e.target.value = '';
        }}
      />
    </div>
  );
}
