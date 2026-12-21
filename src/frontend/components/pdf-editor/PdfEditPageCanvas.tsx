'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import type {
  PdfAnnotKind,
  PdfEditorElement,
  PdfFormFieldType,
  PdfShapeKind,
  PdfTextBlock,
} from '@/shared/types/pdf-edit';
import { getEditorFontCss } from './pdfFontDetector';
import { cn, generateId } from '@/shared/utils';
import { Link2, MessageSquare } from 'lucide-react';

const MAX_PDF_DIM = 4096;
const MAX_PDF_PIXELS = 16_000_000;

export type PdfEditorMode =
  | 'select'
  | 'addText'
  | 'link'
  | 'whiteout'
  | 'redact'
  | 'shape'
  | 'highlight'
  | 'underline'
  | 'strikeout'
  | 'freehand'
  | 'comment'
  | 'form';

interface PdfEditPageCanvasProps {
  sessionId: string;
  pdfDoc: PDFDocumentProxy | null;
  pageNumber: number;
  totalPages: number;
  baseSize: { width: number; height: number };
  zoom: number;
  isNearViewport: boolean;
  blocks: PdfTextBlock[];
  elements: PdfEditorElement[];
  activeMode: PdfEditorMode;
  activeShapeKind: PdfShapeKind;
  activeFormKind: PdfFormFieldType;
  drawColor: string;
  strokeWidth: number;
  selectedItem: { kind: 'block' | 'element'; id: string; pageNumber: number } | null;
  editingBlockId: string | null;
  showDetectedOutlines: boolean;
  isExtractingPage: boolean;
  searchQuery: string;
  onSelectBlock: (blockId: string | null, pageNumber: number) => void;
  onStartInlineEdit: (blockId: string, pageNumber: number) => void;
  onEndInlineEdit: () => void;
  onUpdateBlockText: (blockId: string, pageNumber: number, nextText: string) => void;
  onMoveBlock: (
    blockId: string,
    pageNumber: number,
    x: number,
    y: number,
    baselineY: number
  ) => void;
  onAddTextAtPoint: (pageNumber: number, x: number, y: number) => void;
  onSelectElement: (elementId: string | null, pageNumber: number) => void;
  onAddElement: (pageNumber: number, element: PdfEditorElement) => void;
  onUpdateElement: (
    pageNumber: number,
    elementId: string,
    patch: Partial<PdfEditorElement>
  ) => void;
  registerPageElement: (pageNumber: number, el: HTMLDivElement | null) => void;
}

export const PdfEditPageCanvas = React.memo(function PdfEditPageCanvas({
  sessionId,
  pdfDoc,
  pageNumber,
  totalPages,
  baseSize,
  zoom,
  isNearViewport,
  blocks,
  elements,
  activeMode,
  activeShapeKind,
  activeFormKind,
  drawColor,
  strokeWidth,
  selectedItem,
  editingBlockId,
  showDetectedOutlines,
  isExtractingPage,
  searchQuery,
  onSelectBlock,
  onStartInlineEdit,
  onEndInlineEdit,
  onUpdateBlockText,
  onMoveBlock,
  onAddTextAtPoint,
  onSelectElement,
  onAddElement,
  onUpdateElement,
  registerPageElement,
}: PdfEditPageCanvasProps) {
  const pdfCanvasRef = useRef<HTMLCanvasElement>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const renderTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRenderedKeyRef = useRef<string>('');
  const pageBoxRef = useRef<HTMLDivElement>(null);

  const [blockDrag, setBlockDrag] = useState<{
    blockId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origBaselineY: number;
  } | null>(null);

  const [elDrag, setElDrag] = useState<{
    mode: 'move' | 'resize';
    elementId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const [drawDraft, setDrawDraft] = useState<{
    startX: number;
    startY: number;
    currX: number;
    currY: number;
    points: { x: number; y: number }[];
  } | null>(null);

  const displayWidth = Math.max(120, Math.round(baseSize.width * zoom));
  const displayHeight = Math.max(120, Math.round(baseSize.height * zoom));

  // Double-buffered PDF background render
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
      if (pdfCanvasRef.current && pdfCanvasRef.current.width !== 0) {
        pdfCanvasRef.current.width = 0;
        pdfCanvasRef.current.height = 0;
      }
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const safeW = Math.max(1, baseSize.width);
    const safeH = Math.max(1, baseSize.height);
    const byDim = Math.min(MAX_PDF_DIM / safeW, MAX_PDF_DIM / safeH);
    const byPixels = Math.sqrt(MAX_PDF_PIXELS / (safeW * safeH));
    const scale = Math.max(0.4, Math.min(zoom * dpr, byDim, byPixels));
    const targetW = Math.max(1, Math.round(safeW * scale));
    const targetH = Math.max(1, Math.round(safeH * scale));
    const renderKey = `${sessionId}:${pageNumber}:${targetW}x${targetH}`;

    if (lastRenderedKeyRef.current === renderKey && pdfCanvasRef.current?.width === targetW) {
      return;
    }

    let cancelled = false;
    const hasBitmap = (pdfCanvasRef.current?.width ?? 0) > 0;
    const delayMs = hasBitmap ? 80 : 0;

    if (renderTimerRef.current) clearTimeout(renderTimerRef.current);
    renderTimerRef.current = setTimeout(() => {
      const runRender = async () => {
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

          const viewport = page.getViewport({ scale });
          const offscreen = document.createElement('canvas');
          offscreen.width = targetW;
          offscreen.height = targetH;
          const offCtx = offscreen.getContext('2d');
          if (!offCtx) return;

          offCtx.setTransform(
            targetW / Math.max(1, viewport.width),
            0,
            0,
            targetH / Math.max(1, viewport.height),
            0,
            0
          );

          const task = page.render({
            canvas: offscreen,
            canvasContext: offCtx,
            viewport,
          });
          renderTaskRef.current = task;
          await task.promise;
          renderTaskRef.current = null;

          if (cancelled || !pdfCanvasRef.current) return;
          const canvas = pdfCanvasRef.current;
          if (canvas.width !== offscreen.width || canvas.height !== offscreen.height) {
            canvas.width = offscreen.width;
            canvas.height = offscreen.height;
          }
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(offscreen, 0, 0);
          }
          offscreen.width = 0;
          offscreen.height = 0;
          lastRenderedKeyRef.current = renderKey;
        } catch (err: unknown) {
          if (
            err &&
            typeof err === 'object' &&
            'name' in err &&
            (err as { name: string }).name === 'RenderingCancelledException'
          ) {
            return;
          }
          console.error(`PDF Editor render error on page ${pageNumber}:`, err);
        }
      };

      void runRender();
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

  const toPdfPt = (clientX: number, clientY: number) => {
    const rect = pageBoxRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(baseSize.width, (clientX - rect.left) / zoom)),
      y: Math.max(0, Math.min(baseSize.height, (clientY - rect.top) / zoom)),
    };
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;

    const pt = toPdfPt(e.clientX, e.clientY);

    if (activeMode === 'addText') {
      e.stopPropagation();
      onAddTextAtPoint(pageNumber, pt.x, pt.y);
      return;
    }

    if (activeMode === 'comment') {
      e.stopPropagation();
      onAddElement(pageNumber, {
        id: generateId(),
        kind: 'annotation',
        annotType: 'comment',
        pageNumber,
        x: pt.x,
        y: pt.y,
        width: 22,
        height: 22,
        color: drawColor === '#111827' ? '#f59e0b' : drawColor,
        opacity: 1,
        strokeWidth: 2,
        commentText: 'Review note...',
      });
      return;
    }

    if (activeMode !== 'select') {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrawDraft({
        startX: pt.x,
        startY: pt.y,
        currX: pt.x,
        currY: pt.y,
        points: [pt],
      });
      return;
    }

    onSelectBlock(null, pageNumber);
    onEndInlineEdit();
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (blockDrag) {
      const dx = (e.clientX - blockDrag.startClientX) / zoom;
      const dy = (e.clientY - blockDrag.startClientY) / zoom;
      onMoveBlock(
        blockDrag.blockId,
        pageNumber,
        Math.max(0, blockDrag.origX + dx),
        Math.max(0, blockDrag.origY + dy),
        Math.max(0, blockDrag.origBaselineY + dy)
      );
      return;
    }

    if (elDrag) {
      const dx = (e.clientX - elDrag.startClientX) / zoom;
      const dy = (e.clientY - elDrag.startClientY) / zoom;
      if (elDrag.mode === 'move') {
        onUpdateElement(pageNumber, elDrag.elementId, {
          x: Math.max(0, elDrag.origX + dx),
          y: Math.max(0, elDrag.origY + dy),
        });
      } else {
        onUpdateElement(pageNumber, elDrag.elementId, {
          width: Math.max(16, elDrag.origW + dx),
          height: Math.max(12, elDrag.origH + dy),
        });
      }
      return;
    }

    if (drawDraft) {
      const pt = toPdfPt(e.clientX, e.clientY);
      setDrawDraft(prev => {
        if (!prev) return null;
        if (activeMode === 'freehand') {
          const last = prev.points[prev.points.length - 1];
          const nextPts =
            !last || Math.hypot(pt.x - last.x, pt.y - last.y) > 1.5
              ? [...prev.points, pt]
              : prev.points;
          return { ...prev, currX: pt.x, currY: pt.y, points: nextPts };
        }
        return { ...prev, currX: pt.x, currY: pt.y };
      });
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (blockDrag) {
      setBlockDrag(null);
      return;
    }
    if (elDrag) {
      setElDrag(null);
      return;
    }
    if (!drawDraft) return;

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    const minX = Math.min(drawDraft.startX, drawDraft.currX);
    const minY = Math.min(drawDraft.startY, drawDraft.currY);
    const rawW = Math.abs(drawDraft.currX - drawDraft.startX);
    const rawH = Math.abs(drawDraft.currY - drawDraft.startY);
    const w = rawW < 6 ? 120 : rawW;
    const h = rawH < 6 ? 24 : rawH;
    const draftSnapshot = drawDraft;
    setDrawDraft(null);

    if (activeMode === 'whiteout' || activeMode === 'redact') {
      onAddElement(pageNumber, {
        id: generateId(),
        kind: 'whiteout',
        pageNumber,
        x: minX,
        y: minY,
        width: Math.max(24, w),
        height: Math.max(14, h),
        fillColor: activeMode === 'redact' ? '#000000' : '#ffffff',
        isRedact: activeMode === 'redact',
      });
    } else if (activeMode === 'link') {
      onAddElement(pageNumber, {
        id: generateId(),
        kind: 'link',
        pageNumber,
        x: minX,
        y: minY,
        width: Math.max(40, w),
        height: Math.max(16, h),
        linkType: 'url',
        target: 'https://example.com',
        showBorder: true,
      });
    } else if (activeMode === 'form') {
      const defaultW =
        activeFormKind === 'checkbox' || activeFormKind === 'radio' ? 18 : Math.max(80, w);
      const defaultH =
        activeFormKind === 'checkbox' || activeFormKind === 'radio'
          ? 18
          : activeFormKind === 'multiline'
            ? Math.max(54, h)
            : Math.max(22, h);
      onAddElement(pageNumber, {
        id: generateId(),
        kind: 'form',
        pageNumber,
        x: minX,
        y: minY,
        width: defaultW,
        height: defaultH,
        fieldType: activeFormKind,
        name: `${activeFormKind}_${pageNumber}_${elements.length + 1}`,
        value:
          activeFormKind === 'dropdown'
            ? 'Option 1'
            : activeFormKind === 'radio'
              ? 'choice_1'
              : '',
        options: activeFormKind === 'dropdown' ? ['Option 1', 'Option 2', 'Option 3'] : [],
        checked: false,
        required: false,
        tabOrder: elements.length + 1,
        fontSize: 11,
      });
    } else if (activeMode === 'shape') {
      onAddElement(pageNumber, {
        id: generateId(),
        kind: 'shape',
        pageNumber,
        shapeType: activeShapeKind,
        x: minX,
        y: minY,
        width: Math.max(16, w),
        height: Math.max(16, h),
        start: { x: draftSnapshot.startX, y: draftSnapshot.startY },
        end: { x: draftSnapshot.currX, y: draftSnapshot.currY },
        strokeColor: drawColor,
        strokeWidth,
        opacity: 1,
      });
    } else if (
      activeMode === 'highlight' ||
      activeMode === 'underline' ||
      activeMode === 'strikeout'
    ) {
      onAddElement(pageNumber, {
        id: generateId(),
        kind: 'annotation',
        pageNumber,
        annotType: activeMode as PdfAnnotKind,
        x: minX,
        y: minY,
        width: Math.max(24, w),
        height: Math.max(12, h),
        color: activeMode === 'highlight' && drawColor === '#111827' ? '#facc15' : drawColor,
        opacity: activeMode === 'highlight' ? 0.36 : 1,
        strokeWidth: 2,
      });
    } else if (activeMode === 'freehand' && draftSnapshot.points.length > 1) {
      const xs = draftSnapshot.points.map(p => p.x);
      const ys = draftSnapshot.points.map(p => p.y);
      onAddElement(pageNumber, {
        id: generateId(),
        kind: 'annotation',
        pageNumber,
        annotType: 'freehand',
        x: Math.min(...xs),
        y: Math.min(...ys),
        width: Math.max(12, Math.max(...xs) - Math.min(...xs)),
        height: Math.max(12, Math.max(...ys) - Math.min(...ys)),
        color: drawColor,
        opacity: 1,
        strokeWidth,
        points: draftSnapshot.points,
      });
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  return (
    <div
      ref={el => {
        pageBoxRef.current = el;
        registerPageElement(pageNumber, el);
      }}
      data-pdf-edit-page={pageNumber}
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      onPointerUp={handleStagePointerUp}
      className={cn(
        'mx-auto relative bg-white rounded-sm shadow-[0_6px_28px_rgba(15,23,42,0.16)] border border-[var(--color-border)] shrink-0 select-none',
        activeMode === 'addText' || activeMode === 'comment'
          ? 'cursor-crosshair'
          : activeMode !== 'select'
            ? 'cursor-crosshair'
            : ''
      )}
      style={{
        width: `${displayWidth}px`,
        height: `${displayHeight}px`,
      }}
    >
      {/* Page Badge */}
      <div className="pointer-events-none absolute top-2.5 right-2.5 z-30 px-2 py-0.5 rounded-full bg-black/55 text-white text-[10px] font-medium tabular-nums backdrop-blur-xs">
        Page {pageNumber} / {totalPages}
      </div>

      {isExtractingPage && (
        <div className="pointer-events-none absolute inset-0 z-30 bg-white/50 backdrop-blur-[1px] flex items-center justify-center">
          <div className="px-3 py-1.5 rounded-full bg-[var(--color-surface-raised)] border border-[var(--color-border)] shadow-sm text-xs text-[var(--color-text-primary)]">
            Detecting fonts &amp; elements on page {pageNumber}…
          </div>
        </div>
      )}

      {isNearViewport ? (
        <>
          <canvas ref={pdfCanvasRef} data-role="pdf-bg" className="block w-full h-full" />

          {/* Layer A: Detected & Edited Text Blocks */}
          <div
            className={cn(
              'absolute inset-0',
              activeMode === 'select' ? 'pointer-events-none' : 'pointer-events-none'
            )}
          >
            {blocks.map(block => {
              const isSelected =
                selectedItem?.kind === 'block' &&
                selectedItem.id === block.id &&
                selectedItem.pageNumber === pageNumber;
              const isInlineEditing = block.id === editingBlockId;
              const isMatch =
                normalizedQuery.length > 0 &&
                !block.isDeleted &&
                block.text.toLowerCase().includes(normalizedQuery);
              const styleLabel = [
                block.detectedFontFamily,
                block.detectedBold && 'Bold',
                block.detectedItalic && 'Italic',
                `${block.detectedSize}pt`,
              ]
                .filter(Boolean)
                .join(' · ');

              const baselineOffset = Math.max(
                0,
                (block.baselineY - block.y - block.fontSize * 0.86) * zoom
              );

              if (block.isDeleted) {
                return (
                  <div
                    key={block.id}
                    onPointerDown={e => e.stopPropagation()}
                    onClick={e => {
                      e.stopPropagation();
                      onSelectBlock(block.id, pageNumber);
                    }}
                    title="Removed text (click to restore)"
                    className={cn(
                      'absolute pointer-events-auto cursor-pointer',
                      isSelected ? 'ring-2 ring-red-400' : 'hover:ring-1 hover:ring-red-300'
                    )}
                    style={{
                      left: `${(block.x - 1.5) * zoom}px`,
                      top: `${(block.y - 1.5) * zoom}px`,
                      width: `${Math.max(20, (block.width + 4) * zoom)}px`,
                      height: `${Math.max(12, (block.height + 3) * zoom)}px`,
                      backgroundColor: block.bgColor || '#ffffff',
                    }}
                  />
                );
              }

              const showVisualOverlay = block.isModified || block.isCustomAdded || isInlineEditing;

              return (
                <div
                  key={block.id}
                  onPointerDown={e => {
                    if (activeMode !== 'select') return;
                    e.stopPropagation();
                  }}
                  onClick={e => {
                    if (activeMode !== 'select') return;
                    e.stopPropagation();
                    if (isSelected) {
                      onStartInlineEdit(block.id, pageNumber);
                    } else {
                      onSelectBlock(block.id, pageNumber);
                    }
                  }}
                  onDoubleClick={e => {
                    if (activeMode !== 'select') return;
                    e.stopPropagation();
                    onStartInlineEdit(block.id, pageNumber);
                  }}
                  title={`Identified: ${styleLabel} (${block.detectedRawFont}) — Click to inspect, click again or double-click to edit`}
                  className={cn(
                    'absolute rounded-[2px] transition-shadow',
                    activeMode === 'select' ? 'pointer-events-auto' : 'pointer-events-none',
                    isMatch && 'bg-amber-300/45 ring-2 ring-amber-500 z-10',
                    isSelected
                      ? 'ring-2 ring-[var(--color-accent)] shadow-[0_0_0_3px_rgba(99,102,241,0.14)] z-10'
                      : showDetectedOutlines
                        ? 'border border-dashed border-[var(--color-accent)]/30 hover:border-[var(--color-accent)] hover:bg-[var(--color-accent)]/5'
                        : 'hover:ring-1 hover:ring-[var(--color-accent)]/60 hover:bg-[var(--color-accent)]/5',
                    isInlineEditing ? 'cursor-text z-20' : 'cursor-pointer'
                  )}
                  style={{
                    left: `${(showVisualOverlay && !block.isCustomAdded ? block.x - 1.5 : block.x) * zoom}px`,
                    top: `${(showVisualOverlay && !block.isCustomAdded ? block.y - 1.5 : block.y) * zoom}px`,
                    minWidth: `${Math.max(24, (block.width + (showVisualOverlay ? 8 : 2)) * zoom)}px`,
                    minHeight: `${Math.max(14, (block.height + (showVisualOverlay ? 4 : 2)) * zoom)}px`,
                    backgroundColor: showVisualOverlay
                      ? block.bgColor || '#ffffff'
                      : isMatch
                        ? 'rgba(252, 211, 77, 0.35)'
                        : 'transparent',
                  }}
                >
                  {isSelected && !isInlineEditing && (
                    <div
                      onPointerDown={e => {
                        e.stopPropagation();
                        setBlockDrag({
                          blockId: block.id,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          origX: block.x,
                          origY: block.y,
                          origBaselineY: block.baselineY,
                        });
                      }}
                      className="absolute -top-5 left-0 flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--color-accent)] text-white text-[10px] font-medium whitespace-nowrap shadow-sm cursor-move z-30"
                    >
                      <span>
                        {block.fontFamily} · {block.bold ? 'Bold ' : ''}
                        {block.italic ? 'Italic ' : ''}
                        {!block.bold && !block.italic ? 'Regular ' : ''}· {block.fontSize}pt
                      </span>
                    </div>
                  )}

                  {isInlineEditing ? (
                    <textarea
                      autoFocus
                      value={block.text}
                      onChange={e => onUpdateBlockText(block.id, pageNumber, e.target.value)}
                      onBlur={() => onEndInlineEdit()}
                      onKeyDown={e => {
                        if (e.key === 'Escape') {
                          onEndInlineEdit();
                        }
                      }}
                      onClick={e => e.stopPropagation()}
                      onPointerDown={e => e.stopPropagation()}
                      rows={Math.max(1, block.text.split('\n').length)}
                      style={{
                        minWidth: `${Math.max(100, block.width * zoom + 28)}px`,
                        width: `${Math.max(block.width * zoom + 28, block.text.length * block.fontSize * zoom * 0.62)}px`,
                        fontFamily: getEditorFontCss(block.fontFamily),
                        fontWeight: block.bold ? 700 : 400,
                        fontStyle: block.italic ? 'italic' : 'normal',
                        textDecoration: block.underline ? 'underline' : 'none',
                        fontSize: `${Math.max(6, block.fontSize * zoom)}px`,
                        color: block.color || '#111827',
                      }}
                      className="border border-[var(--color-accent)] bg-white text-left outline-none px-1 leading-[1.2] rounded-[2px] resize shadow-sm"
                    />
                  ) : showVisualOverlay ? (
                    <div
                      className="whitespace-pre leading-[1.18] px-[1.5px]"
                      style={{
                        paddingTop: `${baselineOffset}px`,
                        fontFamily: getEditorFontCss(block.fontFamily),
                        fontWeight: block.bold ? 700 : 400,
                        fontStyle: block.italic ? 'italic' : 'normal',
                        textDecoration: block.underline ? 'underline' : 'none',
                        fontSize: `${Math.max(6, block.fontSize * zoom)}px`,
                        color: block.color || '#111827',
                      }}
                    >
                      {block.text}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>

          {/* Layer B: Vector SVG layer for Freehand & Shapes */}
          <svg
            className="absolute inset-0 w-full h-full pointer-events-none z-10"
            viewBox={`0 0 ${baseSize.width} ${baseSize.height}`}
          >
            {elements.map(el => {
              if (el.kind === 'annotation' && el.annotType === 'freehand' && el.points) {
                const d = el.points
                  .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
                  .join(' ');
                return (
                  <path
                    key={el.id}
                    d={d}
                    fill="none"
                    stroke={el.color}
                    strokeWidth={el.strokeWidth}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={el.opacity}
                  />
                );
              }
              if (el.kind === 'shape') {
                const isSel =
                  selectedItem?.kind === 'element' &&
                  selectedItem.id === el.id &&
                  selectedItem.pageNumber === pageNumber;
                if (el.shapeType === 'rect') {
                  return (
                    <rect
                      key={el.id}
                      x={el.x}
                      y={el.y}
                      width={el.width}
                      height={el.height}
                      fill={el.fillColor && el.fillColor !== 'transparent' ? el.fillColor : 'none'}
                      fillOpacity={0.22}
                      stroke={el.strokeColor}
                      strokeWidth={el.strokeWidth}
                      opacity={el.opacity}
                      strokeDasharray={isSel ? '4 2' : undefined}
                    />
                  );
                }
                if (el.shapeType === 'ellipse') {
                  return (
                    <ellipse
                      key={el.id}
                      cx={el.x + el.width / 2}
                      cy={el.y + el.height / 2}
                      rx={el.width / 2}
                      ry={el.height / 2}
                      fill={el.fillColor && el.fillColor !== 'transparent' ? el.fillColor : 'none'}
                      fillOpacity={0.22}
                      stroke={el.strokeColor}
                      strokeWidth={el.strokeWidth}
                      opacity={el.opacity}
                    />
                  );
                }
                if (el.shapeType === 'line' || el.shapeType === 'arrow') {
                  const x1 = el.start?.x ?? el.x;
                  const y1 = el.start?.y ?? el.y;
                  const x2 = el.end?.x ?? el.x + el.width;
                  const y2 = el.end?.y ?? el.y + el.height;
                  const angle = Math.atan2(y2 - y1, x2 - x1);
                  const headLen = Math.max(8, el.strokeWidth * 3.5);
                  const pLeft = `${x2 - headLen * Math.cos(angle - Math.PI / 6)},${y2 - headLen * Math.sin(angle - Math.PI / 6)}`;
                  const pRight = `${x2 - headLen * Math.cos(angle + Math.PI / 6)},${y2 - headLen * Math.sin(angle + Math.PI / 6)}`;
                  return (
                    <g key={el.id} opacity={el.opacity}>
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke={el.strokeColor}
                        strokeWidth={el.strokeWidth}
                        strokeLinecap="round"
                      />
                      {el.shapeType === 'arrow' && (
                        <polyline
                          points={`${pLeft} ${x2},${y2} ${pRight}`}
                          fill="none"
                          stroke={el.strokeColor}
                          strokeWidth={el.strokeWidth}
                          strokeLinecap="round"
                        />
                      )}
                    </g>
                  );
                }
              }
              return null;
            })}

            {/* Live draft preview while dragging a tool */}
            {drawDraft && activeMode === 'freehand' && drawDraft.points.length > 1 && (
              <path
                d={drawDraft.points
                  .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
                  .join(' ')}
                fill="none"
                stroke={drawColor}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
              />
            )}
            {drawDraft && activeMode !== 'freehand' && (
              <rect
                x={Math.min(drawDraft.startX, drawDraft.currX)}
                y={Math.min(drawDraft.startY, drawDraft.currY)}
                width={Math.max(4, Math.abs(drawDraft.currX - drawDraft.startX))}
                height={Math.max(4, Math.abs(drawDraft.currY - drawDraft.startY))}
                fill={activeMode === 'redact' ? '#000000' : 'rgba(99,102,241,0.12)'}
                stroke="#6366f1"
                strokeWidth={1.5}
                strokeDasharray="4 2"
              />
            )}
          </svg>

          {/* Layer C: Interactive Elements (Images, Stamps, Signatures, Links, Forms, Whiteouts, Highlights, Comments, Shape Hitboxes) */}
          <div className="absolute inset-0 pointer-events-none z-20">
            {elements.map(el => {
              const isSelected =
                selectedItem?.kind === 'element' &&
                selectedItem.id === el.id &&
                selectedItem.pageNumber === pageNumber;

              const startMove = (e: React.PointerEvent) => {
                if (activeMode !== 'select') return;
                e.stopPropagation();
                onSelectElement(el.id, pageNumber);
                setElDrag({
                  mode: 'move',
                  elementId: el.id,
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  origX: el.x,
                  origY: el.y,
                  origW: el.width,
                  origH: el.height,
                });
              };

              const startResize = (e: React.PointerEvent) => {
                e.stopPropagation();
                setElDrag({
                  mode: 'resize',
                  elementId: el.id,
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  origX: el.x,
                  origY: el.y,
                  origW: el.width,
                  origH: el.height,
                });
              };

              return (
                <div
                  key={el.id}
                  onPointerDown={startMove}
                  onClick={e => {
                    e.stopPropagation();
                    onSelectElement(el.id, pageNumber);
                  }}
                  className={cn(
                    'absolute group',
                    activeMode === 'select' ? 'pointer-events-auto cursor-move' : 'pointer-events-none',
                    isSelected && 'ring-2 ring-[var(--color-accent)]'
                  )}
                  style={{
                    left: `${el.x * zoom}px`,
                    top: `${el.y * zoom}px`,
                    width: `${Math.max(14, el.width * zoom)}px`,
                    height: `${Math.max(12, el.height * zoom)}px`,
                  }}
                >
                  {el.kind === 'whiteout' && (
                    <div
                      className="w-full h-full border border-black/10"
                      style={{ backgroundColor: el.fillColor }}
                    />
                  )}

                  {(el.kind === 'image' || el.kind === 'stamp' || el.kind === 'signature') && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={el.src}
                      alt={el.label || el.kind}
                      className="w-full h-full object-contain pointer-events-none"
                      style={{ opacity: el.opacity }}
                    />
                  )}

                  {el.kind === 'link' && (
                    <div
                      className={cn(
                        'w-full h-full flex items-end justify-end p-0.5 transition-colors',
                        el.showBorder || isSelected
                          ? 'bg-sky-400/15 border border-sky-500/70'
                          : 'hover:bg-sky-400/15 hover:border hover:border-sky-500/60'
                      )}
                      title={`Link (${el.linkType}): ${el.target}`}
                    >
                      <span className="px-1 py-0.2 rounded bg-sky-600/85 text-white text-[9px] flex items-center gap-0.5">
                        <Link2 size={9} />
                        <span className="max-w-[80px] truncate">{el.target}</span>
                      </span>
                    </div>
                  )}

                  {el.kind === 'form' && (
                    <div className="w-full h-full bg-indigo-50/75 border border-indigo-400/80 rounded-[2px] flex items-center px-1 overflow-hidden text-slate-900">
                      {el.fieldType === 'checkbox' ? (
                        <div className="w-full h-full flex items-center justify-center text-xs font-bold text-indigo-700">
                          {el.checked ? '✓' : ''}
                        </div>
                      ) : el.fieldType === 'radio' ? (
                        <div className="w-full h-full flex items-center justify-center">
                          <div
                            className={cn(
                              'w-3 h-3 rounded-full border-2 border-indigo-600',
                              el.checked && 'bg-indigo-600'
                            )}
                          />
                        </div>
                      ) : el.fieldType === 'dropdown' ? (
                        <div className="w-full flex items-center justify-between text-[11px] truncate">
                          <span>{el.value || el.options[0] || 'Select…'}</span>
                          <span>▾</span>
                        </div>
                      ) : el.fieldType === 'signature' ? (
                        <span className="text-[10px] italic text-indigo-600 truncate">
                          ✍ Sign: {el.name}
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-700 truncate">
                          {el.value || `[${el.name}]`}
                        </span>
                      )}
                    </div>
                  )}

                  {el.kind === 'annotation' && el.annotType === 'highlight' && (
                    <div
                      className="w-full h-full"
                      style={{ backgroundColor: el.color, opacity: el.opacity }}
                    />
                  )}
                  {el.kind === 'annotation' && el.annotType === 'underline' && (
                    <div
                      className="w-full h-full border-b-2"
                      style={{ borderColor: el.color }}
                    />
                  )}
                  {el.kind === 'annotation' && el.annotType === 'strikeout' && (
                    <div className="w-full h-full flex items-center">
                      <div className="w-full h-[2px]" style={{ backgroundColor: el.color }} />
                    </div>
                  )}
                  {el.kind === 'annotation' && el.annotType === 'comment' && (
                    <div
                      className="w-6 h-6 rounded-full flex items-center justify-center text-white shadow-md"
                      style={{ backgroundColor: el.color }}
                      title={el.commentText}
                    >
                      <MessageSquare size={12} />
                    </div>
                  )}

                  {/* Resize handle on selected element */}
                  {isSelected && el.kind !== 'annotation' && (
                    <div
                      onPointerDown={startResize}
                      className="absolute -bottom-1.5 -right-1.5 w-3 h-3 rounded-xs bg-[var(--color-accent)] border border-white cursor-nwse-resize shadow-sm"
                      title="Drag to resize"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-[var(--color-surface)]/50 text-xs text-[var(--color-text-muted)]">
          Page {pageNumber}
        </div>
      )}
    </div>
  );
});
