'use client';

import React, { useEffect, useRef, useCallback, useState } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import type { PdfPoint, PdfStroke, PdfTool } from '@/shared/types/pdf-session';
import { generateId } from '@/shared/utils';

const MAX_PDF_DIM = 8192;
const MAX_PDF_PIXELS = 24_000_000;
const MAX_ANN_DIM = 4096;
const MAX_ANN_PIXELS = 10_000_000;

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  from: { x: number; y: number },
  to: { x: number; y: number },
  lineWidth: number
) {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const headLen = Math.max(lineWidth * 3.2, lineWidth + 6);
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

export function renderPdfStroke(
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
    ctx.ellipse(cx, cy, Math.max(rx, 0.5), Math.max(ry, 0.5), 0, 0, Math.PI * 2);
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

function hitTestPdfStroke(stroke: PdfStroke, pt: PdfPoint, threshold = 0.022): boolean {
  if (stroke.start && stroke.end) {
    const minX = Math.min(stroke.start.x, stroke.end.x) - threshold;
    const maxX = Math.max(stroke.start.x, stroke.end.x) + threshold;
    const minY = Math.min(stroke.start.y, stroke.end.y) - threshold;
    const maxY = Math.max(stroke.start.y, stroke.end.y) + threshold;
    return pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY;
  }
  return stroke.points.some(p => Math.hypot(p.x - pt.x, p.y - pt.y) <= threshold);
}

function computeCappedBackingSize(
  baseWidth: number,
  baseHeight: number,
  desiredScale: number,
  maxDim: number,
  maxPixels: number
) {
  const safeBaseW = Math.max(1, baseWidth);
  const safeBaseH = Math.max(1, baseHeight);
  const byDim = Math.min(maxDim / safeBaseW, maxDim / safeBaseH);
  const byPixels = Math.sqrt(maxPixels / (safeBaseW * safeBaseH));
  const scale = Math.max(0.35, Math.min(desiredScale, byDim, byPixels));
  return {
    scale,
    width: Math.max(1, Math.round(safeBaseW * scale)),
    height: Math.max(1, Math.round(safeBaseH * scale)),
  };
}

interface PdfPageCanvasProps {
  sessionId: string;
  pdfDoc: PDFDocumentProxy | null;
  pageNumber: number;
  totalPages: number;
  baseSize: { width: number; height: number };
  zoom: number;
  isNearViewport: boolean;
  strokes: PdfStroke[];
  tool: PdfTool;
  color: string;
  strokeSize: number;
  spacePressed: boolean;
  drawCursor: string;
  viewportRef: React.RefObject<HTMLElement | null>;
  onPageInteract: (pageNumber: number) => void;
  onUpdatePageStrokes: (pageNumber: number, nextStrokes: PdfStroke[], commitToDb: boolean) => void;
  onClearPageRedo: (pageNumber: number) => void;
  registerPageElement: (pageNumber: number, el: HTMLDivElement | null) => void;
}

export const PdfPageCanvas = React.memo(function PdfPageCanvas({
  sessionId,
  pdfDoc,
  pageNumber,
  totalPages,
  baseSize,
  zoom,
  isNearViewport,
  strokes,
  tool,
  color,
  strokeSize,
  spacePressed,
  drawCursor,
  viewportRef,
  onPageInteract,
  onUpdatePageStrokes,
  onClearPageRedo,
  registerPageElement,
}: PdfPageCanvasProps) {
  const pdfCanvasRef = useRef<HTMLCanvasElement>(null);
  const committedCanvasRef = useRef<HTMLCanvasElement>(null);
  const activeCanvasRef = useRef<HTMLCanvasElement>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const renderTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRenderedKeyRef = useRef<string>('');
  const latestStrokesRef = useRef<PdfStroke[]>(strokes);
  const draftStrokeRef = useRef<PdfStroke | null>(null);
  const isDrawingRef = useRef(false);
  const isErasingRef = useRef(false);
  const erasedChangedRef = useRef(false);
  const rafActiveRef = useRef(0);
  const panDragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  }>({ active: false, startX: 0, startY: 0, scrollLeft: 0, scrollTop: 0 });

  const [laserPos, setLaserPos] = useState<{ x: number; y: number } | null>(null);

  const displayWidth = Math.max(120, Math.round(baseSize.width * zoom));
  const displayHeight = Math.max(120, Math.round(baseSize.height * zoom));

  useEffect(() => {
    latestStrokesRef.current = strokes;
  }, [strokes]);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafActiveRef.current);
      if (renderTimerRef.current) clearTimeout(renderTimerRef.current);
    };
  }, []);

  // Layer 2: Committed strokes in base PDF space (proportional ink across 25%–1000% zoom)
  const redrawCommitted = useCallback(() => {
    const canvas = committedCanvasRef.current;
    if (!canvas || !isNearViewport) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const backing = computeCappedBackingSize(
      baseSize.width,
      baseSize.height,
      zoom * dpr,
      MAX_ANN_DIM,
      MAX_ANN_PIXELS
    );
    if (canvas.width !== backing.width || canvas.height !== backing.height) {
      canvas.width = backing.width;
      canvas.height = backing.height;
    }

    const sx = canvas.width / Math.max(1, baseSize.width);
    const sy = canvas.height / Math.max(1, baseSize.height);
    ctx.save();
    ctx.setTransform(sx, 0, 0, sy, 0, 0);
    ctx.clearRect(0, 0, baseSize.width, baseSize.height);
    for (const s of strokes) {
      renderPdfStroke(ctx, s, baseSize.width, baseSize.height);
    }
    ctx.restore();
  }, [baseSize.width, baseSize.height, zoom, strokes, isNearViewport]);

  // Layer 3: Live in-progress stroke at 60/120fps
  const redrawActiveStroke = useCallback(() => {
    const canvas = activeCanvasRef.current;
    if (!canvas || !isNearViewport) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const backing = computeCappedBackingSize(
      baseSize.width,
      baseSize.height,
      zoom * dpr,
      MAX_ANN_DIM,
      MAX_ANN_PIXELS
    );
    if (canvas.width !== backing.width || canvas.height !== backing.height) {
      canvas.width = backing.width;
      canvas.height = backing.height;
    }

    const sx = canvas.width / Math.max(1, baseSize.width);
    const sy = canvas.height / Math.max(1, baseSize.height);
    ctx.save();
    ctx.setTransform(sx, 0, 0, sy, 0, 0);
    ctx.clearRect(0, 0, baseSize.width, baseSize.height);
    if (draftStrokeRef.current) {
      renderPdfStroke(ctx, draftStrokeRef.current, baseSize.width, baseSize.height);
    }
    ctx.restore();
  }, [baseSize.width, baseSize.height, zoom, isNearViewport]);

  const redrawCommittedRef = useRef(redrawCommitted);
  const redrawActiveStrokeRef = useRef(redrawActiveStroke);

  useEffect(() => {
    redrawCommittedRef.current = redrawCommitted;
    redrawCommitted();
  }, [redrawCommitted]);

  useEffect(() => {
    redrawActiveStrokeRef.current = redrawActiveStroke;
    if (draftStrokeRef.current) {
      redrawActiveStroke();
    }
  }, [redrawActiveStroke]);

  // Layer 1: Double-buffered PDF render (offscreen -> swap) for zero white flash up to 1000% zoom
  useEffect(() => {
    if (!pdfDoc || !isNearViewport) {
      lastRenderedKeyRef.current = '';
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // Ignore
        }
        renderTaskRef.current = null;
      }
      // Free backing memory for offscreen pages
      if (pdfCanvasRef.current && pdfCanvasRef.current.width !== 0) {
        pdfCanvasRef.current.width = 0;
        pdfCanvasRef.current.height = 0;
      }
      if (committedCanvasRef.current && committedCanvasRef.current.width !== 0) {
        committedCanvasRef.current.width = 0;
        committedCanvasRef.current.height = 0;
      }
      if (activeCanvasRef.current && activeCanvasRef.current.width !== 0) {
        activeCanvasRef.current.width = 0;
        activeCanvasRef.current.height = 0;
      }
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const backing = computeCappedBackingSize(
      baseSize.width,
      baseSize.height,
      zoom * dpr,
      MAX_PDF_DIM,
      MAX_PDF_PIXELS
    );
    const renderKey = `${sessionId}:${pageNumber}:${backing.width}x${backing.height}`;
    if (lastRenderedKeyRef.current === renderKey && pdfCanvasRef.current?.width === backing.width) {
      return;
    }

    let cancelled = false;
    // Slight debounce when already showing a rendered bitmap (smooth wheel zoom to 1000%), immediate on first paint
    const hasExistingBitmap = (pdfCanvasRef.current?.width ?? 0) > 0;
    const delayMs = hasExistingBitmap ? 85 : 0;

    if (renderTimerRef.current) clearTimeout(renderTimerRef.current);
    renderTimerRef.current = setTimeout(() => {
      const renderAsync = async () => {
        try {
          const page = await pdfDoc.getPage(pageNumber);
          if (cancelled) return;

          if (renderTaskRef.current) {
            try {
              renderTaskRef.current.cancel();
            } catch {
              // Ignore
            }
          }

          const pdfCanvas = pdfCanvasRef.current;
          if (!pdfCanvas) return;

          const viewport = page.getViewport({ scale: backing.scale });
          const offscreen = document.createElement('canvas');
          offscreen.width = backing.width;
          offscreen.height = backing.height;
          const offCtx = offscreen.getContext('2d');
          if (!offCtx) return;

          const scaleX = backing.width / Math.max(1, viewport.width);
          const scaleY = backing.height / Math.max(1, viewport.height);
          offCtx.setTransform(scaleX, 0, 0, scaleY, 0, 0);

          const task = page.render({
            canvas: offscreen,
            canvasContext: offCtx,
            viewport,
          });
          renderTaskRef.current = task;
          await task.promise;
          renderTaskRef.current = null;

          if (cancelled || !pdfCanvasRef.current) return;

          const target = pdfCanvasRef.current;
          if (target.width !== offscreen.width || target.height !== offscreen.height) {
            target.width = offscreen.width;
            target.height = offscreen.height;
          }
          const tCtx = target.getContext('2d');
          if (tCtx) {
            tCtx.setTransform(1, 0, 0, 1, 0, 0);
            tCtx.clearRect(0, 0, target.width, target.height);
            tCtx.drawImage(offscreen, 0, 0);
          }

          // Release temporary offscreen bitmap promptly
          offscreen.width = 0;
          offscreen.height = 0;

          lastRenderedKeyRef.current = renderKey;
          redrawCommittedRef.current();
          redrawActiveStrokeRef.current();
        } catch (err: unknown) {
          if (
            err &&
            typeof err === 'object' &&
            'name' in err &&
            (err as { name: string }).name === 'RenderingCancelledException'
          ) {
            return;
          }
          console.error(`PDF render failed on page ${pageNumber}:`, err);
        }
      };

      void renderAsync();
    }, delayMs);

    return () => {
      cancelled = true;
      if (renderTimerRef.current) clearTimeout(renderTimerRef.current);
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // Ignore
        }
      }
    };
  }, [sessionId, pdfDoc, pageNumber, zoom, baseSize.width, baseSize.height, isNearViewport]);

  const getNormPoint = (e: React.PointerEvent<HTMLCanvasElement>): PdfPoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    onPageInteract(pageNumber);

    if (tool === 'pointer' || spacePressed || e.button === 1) {
      if (viewportRef.current) {
        panDragRef.current = {
          active: true,
          startX: e.clientX,
          startY: e.clientY,
          scrollLeft: viewportRef.current.scrollLeft,
          scrollTop: viewportRef.current.scrollTop,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      return;
    }

    if (tool === 'laser') return;

    const pt = getNormPoint(e);
    e.currentTarget.setPointerCapture(e.pointerId);

    if (tool === 'eraser') {
      isErasingRef.current = true;
      erasedChangedRef.current = false;
      const base = latestStrokesRef.current;
      const threshold = Math.max(0.003, Math.min(0.03, 0.022 / Math.max(0.5, zoom)));
      const filtered = base.filter(s => !hitTestPdfStroke(s, pt, threshold));
      if (filtered.length !== base.length) {
        erasedChangedRef.current = true;
        latestStrokesRef.current = filtered;
        onUpdatePageStrokes(pageNumber, filtered, false);
      }
      return;
    }

    isDrawingRef.current = true;
    onClearPageRedo(pageNumber);
    const isMarker = tool === 'marker';
    // Keep cursor thickness feeling natural at 25%–1000% zoom while anchoring ink proportionally to page
    const rawSize = isMarker ? strokeSize * 4.5 : strokeSize;
    const baseStrokeWidth = Math.max(0.35, rawSize / Math.max(0.35, zoom));

    draftStrokeRef.current = {
      id: generateId(),
      tool,
      color,
      width: baseStrokeWidth,
      opacity: isMarker ? 0.38 : 1,
      points: tool === 'pen' || tool === 'marker' ? [pt] : [],
      start: pt,
      end: pt,
    };
    redrawActiveStroke();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (panDragRef.current.active && viewportRef.current) {
      const dx = e.clientX - panDragRef.current.startX;
      const dy = e.clientY - panDragRef.current.startY;
      viewportRef.current.scrollLeft = panDragRef.current.scrollLeft - dx;
      viewportRef.current.scrollTop = panDragRef.current.scrollTop - dy;
      return;
    }

    if (tool === 'laser') {
      const rect = e.currentTarget.getBoundingClientRect();
      setLaserPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
      return;
    }

    if (isErasingRef.current) {
      const pt = getNormPoint(e);
      const base = latestStrokesRef.current;
      const threshold = Math.max(0.003, Math.min(0.03, 0.022 / Math.max(0.5, zoom)));
      const filtered = base.filter(s => !hitTestPdfStroke(s, pt, threshold));
      if (filtered.length !== base.length) {
        erasedChangedRef.current = true;
        latestStrokesRef.current = filtered;
        onUpdatePageStrokes(pageNumber, filtered, false);
      }
      return;
    }

    if (!isDrawingRef.current || !draftStrokeRef.current) return;
    const pt = getNormPoint(e);
    const draft = draftStrokeRef.current;
    if (draft.tool === 'pen' || draft.tool === 'marker') {
      const minStep = Math.max(0.00018, 0.0012 / Math.max(1, zoom));
      const last = draft.points[draft.points.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > minStep) {
        draft.points.push(pt);
      }
    } else {
      draft.end = pt;
    }

    cancelAnimationFrame(rafActiveRef.current);
    rafActiveRef.current = requestAnimationFrame(redrawActiveStroke);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (panDragRef.current.active) {
      panDragRef.current.active = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      return;
    }

    if (tool === 'laser') {
      setLaserPos(null);
      return;
    }

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    if (isErasingRef.current) {
      isErasingRef.current = false;
      if (erasedChangedRef.current) {
        onUpdatePageStrokes(pageNumber, latestStrokesRef.current, true);
      }
      return;
    }

    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    cancelAnimationFrame(rafActiveRef.current);

    const draft = draftStrokeRef.current;
    draftStrokeRef.current = null;
    redrawActiveStroke();
    if (!draft) return;

    const nextStrokes = [...latestStrokesRef.current, draft];
    latestStrokesRef.current = nextStrokes;
    onUpdatePageStrokes(pageNumber, nextStrokes, true);
  };

  return (
    <div
      ref={el => registerPageElement(pageNumber, el)}
      data-pdf-page={pageNumber}
      className="mx-auto relative bg-white rounded-sm shadow-[0_6px_28px_rgba(15,23,42,0.16)] border border-[var(--color-border)] shrink-0"
      style={{
        width: `${displayWidth}px`,
        height: `${displayHeight}px`,
      }}
    >
      {/* Subtle sticky/corner page badge */}
      <div className="pointer-events-none absolute top-2.5 right-2.5 z-10 px-2 py-0.5 rounded-full bg-black/55 text-white text-[10px] font-medium tabular-nums backdrop-blur-xs select-none">
        Page {pageNumber} / {totalPages}
      </div>

      {isNearViewport ? (
        <>
          {/* Layer 1: Rendered PDF Page */}
          <canvas
            ref={pdfCanvasRef}
            data-pdf-layer="pdf"
            className="block w-full h-full"
          />

          {/* Layer 2: Committed Annotations */}
          <canvas
            ref={committedCanvasRef}
            data-pdf-layer="committed"
            className="absolute inset-0 block w-full h-full pointer-events-none"
          />

          {/* Layer 3: Active In-Progress Stroke + Pointer Input */}
          <canvas
            ref={activeCanvasRef}
            data-pdf-layer="active"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerLeave={() => {
              if (tool === 'laser') setLaserPos(null);
            }}
            className={`absolute inset-0 block w-full h-full ${tool === 'pointer' && !spacePressed ? 'touch-auto' : 'touch-none'}`}
            style={{ cursor: drawCursor }}
          />
        </>
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-[var(--color-surface)]/50 text-xs text-[var(--color-text-muted)]">
          Page {pageNumber}
        </div>
      )}

      {/* Live Teaching Laser Pointer Dot */}
      {tool === 'laser' && laserPos && (
        <div
          className="pointer-events-none absolute w-4 h-4 -ml-2 -mt-2 rounded-full bg-red-500 shadow-[0_0_12px_4px_rgba(239,68,68,0.65)] ring-2 ring-white z-20"
          style={{ left: laserPos.x, top: laserPos.y }}
        />
      )}
    </div>
  );
});
