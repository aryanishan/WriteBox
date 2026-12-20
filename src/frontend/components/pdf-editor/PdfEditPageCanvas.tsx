'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import type { PdfTextBlock } from '@/shared/types/pdf-edit';
import { getEditorFontCss } from './pdfFontDetector';
import { cn } from '@/shared/utils';

const MAX_PDF_DIM = 4096;
const MAX_PDF_PIXELS = 16_000_000;

interface PdfEditPageCanvasProps {
  sessionId: string;
  pdfDoc: PDFDocumentProxy | null;
  pageNumber: number;
  totalPages: number;
  baseSize: { width: number; height: number };
  zoom: number;
  isNearViewport: boolean;
  blocks: PdfTextBlock[];
  selectedBlockId: string | null;
  editingBlockId: string | null;
  showDetectedOutlines: boolean;
  isExtractingPage: boolean;
  onSelectBlock: (blockId: string | null, pageNumber: number) => void;
  onStartInlineEdit: (blockId: string, pageNumber: number) => void;
  onEndInlineEdit: () => void;
  onUpdateBlockText: (blockId: string, pageNumber: number, nextText: string) => void;
  onMoveBlock: (blockId: string, pageNumber: number, x: number, y: number, baselineY: number) => void;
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
  selectedBlockId,
  editingBlockId,
  showDetectedOutlines,
  isExtractingPage,
  onSelectBlock,
  onStartInlineEdit,
  onEndInlineEdit,
  onUpdateBlockText,
  onMoveBlock,
  registerPageElement,
}: PdfEditPageCanvasProps) {
  const pdfCanvasRef = useRef<HTMLCanvasElement>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const renderTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRenderedKeyRef = useRef<string>('');

  const [dragState, setDragState] = useState<{
    blockId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origBaselineY: number;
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

  return (
    <div
      ref={el => registerPageElement(pageNumber, el)}
      data-pdf-edit-page={pageNumber}
      onClick={e => {
        if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.role === 'pdf-bg') {
          onSelectBlock(null, pageNumber);
          onEndInlineEdit();
        }
      }}
      onPointerMove={e => {
        if (!dragState) return;
        const dx = (e.clientX - dragState.startClientX) / zoom;
        const dy = (e.clientY - dragState.startClientY) / zoom;
        onMoveBlock(
          dragState.blockId,
          pageNumber,
          Math.max(0, dragState.origX + dx),
          Math.max(0, dragState.origY + dy),
          Math.max(0, dragState.origBaselineY + dy)
        );
      }}
      onPointerUp={() => {
        if (dragState) setDragState(null);
      }}
      className="mx-auto relative bg-white rounded-sm shadow-[0_6px_28px_rgba(15,23,42,0.16)] border border-[var(--color-border)] shrink-0 select-none"
      style={{
        width: `${displayWidth}px`,
        height: `${displayHeight}px`,
      }}
    >
      {/* Page Badge */}
      <div className="pointer-events-none absolute top-2.5 right-2.5 z-20 px-2 py-0.5 rounded-full bg-black/55 text-white text-[10px] font-medium tabular-nums backdrop-blur-xs">
        Page {pageNumber} / {totalPages}
      </div>

      {isExtractingPage && (
        <div className="pointer-events-none absolute inset-0 z-20 bg-white/50 backdrop-blur-[1px] flex items-center justify-center">
          <div className="px-3 py-1.5 rounded-full bg-[var(--color-surface-raised)] border border-[var(--color-border)] shadow-sm text-xs text-[var(--color-text-primary)]">
            Scanning fonts &amp; text on page {pageNumber}…
          </div>
        </div>
      )}

      {isNearViewport ? (
        <>
          <canvas
            ref={pdfCanvasRef}
            data-role="pdf-bg"
            className="block w-full h-full"
          />

          {/* Interactive Detected Text Overlays */}
          <div className="absolute inset-0 pointer-events-none">
            {blocks.map(block => {
              const isSelected = block.id === selectedBlockId;
              const isInlineEditing = block.id === editingBlockId;
              const styleLabel = [
                block.detectedFontFamily,
                block.detectedBold && 'Bold',
                block.detectedItalic && 'Italic',
                `${block.detectedSize}pt`,
              ]
                .filter(Boolean)
                .join(' · ');

              // Offset baseline subtly so live CSS replacement aligns with PDF baseline
              const baselineOffset = Math.max(0, (block.baselineY - block.y - block.fontSize * 0.86) * zoom);

              if (block.isDeleted) {
                return (
                  <div
                    key={block.id}
                    onClick={e => {
                      e.stopPropagation();
                      onSelectBlock(block.id, pageNumber);
                    }}
                    title="Deleted text block (click to restore in inspector)"
                    className={cn(
                      'absolute pointer-events-auto cursor-pointer transition-all',
                      isSelected
                        ? 'ring-2 ring-red-400/80 ring-offset-1'
                        : 'hover:ring-1 hover:ring-red-300/80'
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
                  onClick={e => {
                    e.stopPropagation();
                    onSelectBlock(block.id, pageNumber);
                  }}
                  onDoubleClick={e => {
                    e.stopPropagation();
                    onStartInlineEdit(block.id, pageNumber);
                  }}
                  title={`Detected: ${styleLabel} (${block.detectedRawFont}) — Double-click to edit inline`}
                  className={cn(
                    'absolute pointer-events-auto rounded-[2px] transition-shadow',
                    isSelected
                      ? 'ring-2 ring-[var(--color-accent)] shadow-[0_0_0_3px_rgba(99,102,241,0.14)] z-10'
                      : showDetectedOutlines
                        ? 'border border-dashed border-[var(--color-accent)]/35 hover:border-[var(--color-accent)] hover:bg-[var(--color-accent)]/5'
                        : 'hover:ring-1 hover:ring-[var(--color-accent)]/60 hover:bg-[var(--color-accent)]/5',
                    isInlineEditing ? 'cursor-text' : 'cursor-pointer'
                  )}
                  style={{
                    left: `${(showVisualOverlay && !block.isCustomAdded ? block.x - 1.5 : block.x) * zoom}px`,
                    top: `${(showVisualOverlay && !block.isCustomAdded ? block.y - 1.5 : block.y) * zoom}px`,
                    minWidth: `${Math.max(18, (block.width + (showVisualOverlay ? 6 : 2)) * zoom)}px`,
                    minHeight: `${Math.max(12, (block.height + (showVisualOverlay ? 4 : 2)) * zoom)}px`,
                    backgroundColor: showVisualOverlay
                      ? block.bgColor || '#ffffff'
                      : 'transparent',
                  }}
                >
                  {/* Floating Detected Font pill + Drag handle when selected */}
                  {isSelected && !isInlineEditing && (
                    <div
                      onPointerDown={e => {
                        e.stopPropagation();
                        setDragState({
                          blockId: block.id,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          origX: block.x,
                          origY: block.y,
                          origBaselineY: block.baselineY,
                        });
                      }}
                      className="absolute -top-5 left-0 flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--color-accent)] text-white text-[10px] font-medium whitespace-nowrap shadow-sm cursor-move z-20"
                      title="Drag to move this text block"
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
                      onKeyDown={e => {
                        if (e.key === 'Escape') {
                          onEndInlineEdit();
                        }
                      }}
                      onClick={e => e.stopPropagation()}
                      rows={Math.max(1, block.text.split('\n').length)}
                      className="w-full h-full min-w-[80px] resize border border-[var(--color-accent)] bg-white/95 text-left outline-none px-0.5 leading-[1.15] rounded-[2px]"
                      style={{
                        fontFamily: getEditorFontCss(block.fontFamily),
                        fontWeight: block.bold ? 700 : 400,
                        fontStyle: block.italic ? 'italic' : 'normal',
                        textDecoration: block.underline ? 'underline' : 'none',
                        fontSize: `${Math.max(6, block.fontSize * zoom)}px`,
                        color: block.color || '#111827',
                      }}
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
        </>
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-[var(--color-surface)]/50 text-xs text-[var(--color-text-muted)]">
          Page {pageNumber}
        </div>
      )}
    </div>
  );
});
