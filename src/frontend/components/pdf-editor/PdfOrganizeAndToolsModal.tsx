'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type {
  PdfHeaderFooterConfig,
  PdfMetadataConfig,
  PdfTextBlock,
  PdfWatermarkConfig,
} from '@/shared/types/pdf-edit';
import {
  convertFilesOrTextToPdf,
  exportDocumentTextFormat,
  exportPdfAsImagesZip,
  extractOrSplitPdf,
  mergeTwoPdfs,
  rebuildOrganizedPdf,
  type PagePlanItem,
} from './pdfTools';
import { cn } from '@/shared/utils';
import {
  X,
  RotateCw,
  RotateCcw,
  Trash2,
  Copy,
  ArrowLeft,
  ArrowRight,
  Scissors,
  Merge,
  FileDown,
  Shield,
  LayoutGrid,
  FileImage,
  FileText,
  Check,
} from 'lucide-react';
import { toast } from 'sonner';

interface PdfOrganizeAndToolsModalProps {
  open: boolean;
  initialTab?: 'organize' | 'utilities' | 'convert';
  pdfData: ArrayBuffer;
  pdfDoc: PDFDocumentProxy;
  fileName: string;
  totalPages: number;
  blocksByPage: Record<number, PdfTextBlock[]>;
  watermark: PdfWatermarkConfig;
  headerFooter: PdfHeaderFooterConfig;
  metadata: PdfMetadataConfig;
  flattenForms: boolean;
  removeExistingAnnots: boolean;
  grayscaleExport: boolean;
  onClose: () => void;
  onReplacePdfBuffer: (nextBuffer: ArrayBuffer, nextTotalPages: number, nextName?: string) => void;
  onUpdateWatermark: (wm: PdfWatermarkConfig) => void;
  onUpdateHeaderFooter: (hf: PdfHeaderFooterConfig) => void;
  onUpdateMetadata: (meta: PdfMetadataConfig) => void;
  onUpdateExportFlags: (flags: {
    flattenForms?: boolean;
    removeExistingAnnots?: boolean;
    grayscaleExport?: boolean;
  }) => void;
}

export function PdfOrganizeAndToolsModal({
  open,
  initialTab = 'organize',
  pdfData,
  pdfDoc,
  fileName,
  totalPages,
  blocksByPage,
  watermark,
  headerFooter,
  metadata,
  flattenForms,
  removeExistingAnnots,
  grayscaleExport,
  onClose,
  onReplacePdfBuffer,
  onUpdateWatermark,
  onUpdateHeaderFooter,
  onUpdateMetadata,
  onUpdateExportFlags,
}: PdfOrganizeAndToolsModalProps) {
  const [tab, setTab] = useState<'organize' | 'utilities' | 'convert'>(initialTab);
  const [plan, setPlan] = useState<PagePlanItem[]>(() =>
    Array.from({ length: totalPages }, (_, i) => ({ sourcePage: i + 1, rotateDelta: 0 }))
  );
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(() => new Set());
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [splitChunkSize, setSplitChunkSize] = useState(1);
  const [alternateMix, setAlternateMix] = useState(false);
  const [textToPdfInput, setTextToPdfInput] = useState('');
  const [busy, setBusy] = useState(false);

  const mergeInputRef = useRef<HTMLInputElement>(null);
  const imagesToPdfRef = useRef<HTMLInputElement>(null);

  // Render crisp lightweight thumbnails inside Organize grid
  useEffect(() => {
    if (!open || tab !== 'organize') return;
    let cancelled = false;

    const loadThumbs = async () => {
      const limit = Math.min(totalPages, 30);
      const canvas = document.createElement('canvas');
      for (let p = 1; p <= limit; p++) {
        if (cancelled) return;
        if (thumbs[p]) continue;
        try {
          const page = await pdfDoc.getPage(p);
          const vp = page.getViewport({ scale: 0.25 });
          canvas.width = Math.max(40, Math.round(vp.width));
          canvas.height = Math.max(40, Math.round(vp.height));
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
          const url = canvas.toDataURL('image/jpeg', 0.78);
          if (!cancelled) {
            setThumbs(prev => ({ ...prev, [p]: url }));
          }
        } catch {
          // Ignore thumbnail error
        }
      }
      canvas.width = 0;
      canvas.height = 0;
    };

    void loadThumbs();
    return () => {
      cancelled = true;
    };
  }, [open, tab, pdfDoc, totalPages, thumbs]);

  if (!open) return null;

  const toggleSelectIdx = (idx: number) => {
    setSelectedIndices(prev => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const rotateItem = (idx: number, delta: number) => {
    setPlan(prev =>
      prev.map((item, i) =>
        i === idx ? { ...item, rotateDelta: (item.rotateDelta + delta + 360) % 360 } : item
      )
    );
  };

  const moveItem = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= plan.length) return;
    setPlan(prev => {
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const duplicateItem = (idx: number) => {
    setPlan(prev => {
      const copy = [...prev];
      copy.splice(idx + 1, 0, { ...copy[idx] });
      return copy;
    });
  };

  const deleteItem = (idx: number) => {
    if (plan.length <= 1) {
      toast.info('PDF must retain at least 1 page');
      return;
    }
    setPlan(prev => prev.filter((_, i) => i !== idx));
  };

  const applyOrganizePlan = async () => {
    setBusy(true);
    try {
      const buffer = await rebuildOrganizedPdf(pdfData, plan);
      onReplacePdfBuffer(buffer, plan.length);
      toast.success(`Updated PDF page structure (${plan.length} pages)`);
      onClose();
    } catch {
      toast.error('Failed to reorganize PDF pages');
    } finally {
      setBusy(false);
    }
  };

  const handleMergePdf = async (file: File) => {
    setBusy(true);
    try {
      const buf = await file.arrayBuffer();
      const merged = await mergeTwoPdfs(pdfData, buf, alternateMix);
      onReplacePdfBuffer(merged.buffer, merged.totalPages);
      toast.success(`Merged "${file.name}" (${merged.totalPages} total pages)`);
      onClose();
    } catch {
      toast.error('Failed to merge PDF file');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-[var(--radius-lg)] bg-[var(--color-surface-raised)] border border-[var(--color-border)] shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--color-border)] shrink-0">
          <h2 className="text-sm font-semibold text-[var(--color-text-primary)]">
            Organize Pages, Security &amp; Conversion Tools
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex border-b border-[var(--color-border)] px-4 pt-2 gap-1 bg-[var(--color-surface)] shrink-0">
          {[
            { id: 'organize' as const, label: 'Organize, Merge & Split', icon: <LayoutGrid size={13} /> },
            { id: 'utilities' as const, label: 'Watermark, Bates & Security', icon: <Shield size={13} /> },
            { id: 'convert' as const, label: 'Convert & Export', icon: <FileDown size={13} /> },
          ].map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                'flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer',
                tab === t.id
                  ? 'border-[var(--color-accent)] text-[var(--color-accent)]'
                  : 'border-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              )}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
          {tab === 'organize' && (
            <div className="space-y-4">
              {/* Action Strip: Merge, Split, Extract */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-[var(--radius-md)] bg-[var(--color-surface)] border border-[var(--color-border)]">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => mergeInputRef.current?.click()}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--color-accent-light)] text-[var(--color-accent)] text-xs font-medium cursor-pointer"
                  >
                    <Merge size={13} />
                    <span>Merge Another PDF</span>
                  </button>
                  <label className="flex items-center gap-1 text-[11px] text-[var(--color-text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={alternateMix}
                      onChange={e => setAlternateMix(e.target.checked)}
                    />
                    <span>Alternate / Mix pages</span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={selectedIndices.size === 0 || busy}
                    onClick={() => {
                      const pages = Array.from(selectedIndices).map(i => plan[i].sourcePage);
                      void extractOrSplitPdf({
                        pdfData,
                        fileName,
                        mode: 'extract-selected',
                        selectedPages: pages,
                      });
                    }}
                    className="px-2.5 py-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] text-xs text-[var(--color-text-primary)] disabled:opacity-40 cursor-pointer"
                  >
                    Extract Selected ({selectedIndices.size})
                  </button>

                  <div className="flex items-center gap-1 border border-[var(--color-border)] rounded-[var(--radius-sm)] px-1.5 py-0.5">
                    <Scissors size={12} className="text-[var(--color-text-muted)]" />
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, totalPages)}
                      value={splitChunkSize}
                      onChange={e => setSplitChunkSize(Math.max(1, Number(e.target.value) || 1))}
                      className="w-10 text-xs text-center bg-transparent outline-none tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void extractOrSplitPdf({
                          pdfData,
                          fileName,
                          mode: 'split-every-n',
                          chunkSize: splitChunkSize,
                        })
                      }
                      className="text-xs font-medium text-[var(--color-accent)] cursor-pointer"
                    >
                      Split ZIP
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={busy || totalPages < 2}
                    onClick={() =>
                      void extractOrSplitPdf({
                        pdfData,
                        fileName,
                        mode: 'split-half',
                      })
                    }
                    className="px-2.5 py-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] text-xs text-[var(--color-text-secondary)] cursor-pointer disabled:opacity-40"
                  >
                    Split Half
                  </button>
                </div>
              </div>

              {/* Page Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {plan.map((item, idx) => {
                  const isSel = selectedIndices.has(idx);
                  const srcUrl = thumbs[item.sourcePage];
                  return (
                    <div
                      key={`${item.sourcePage}-${idx}`}
                      className={cn(
                        'rounded-[var(--radius-md)] border p-2 bg-[var(--color-surface)] flex flex-col gap-2 transition-colors',
                        isSel
                          ? 'border-[var(--color-accent)] ring-1 ring-[var(--color-accent)]'
                          : 'border-[var(--color-border)]'
                      )}
                    >
                      <div
                        onClick={() => toggleSelectIdx(idx)}
                        className="relative h-36 rounded bg-slate-100 dark:bg-slate-900 flex items-center justify-center overflow-hidden cursor-pointer"
                      >
                        {srcUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={srcUrl}
                            alt={`Page ${item.sourcePage}`}
                            className="max-h-full max-w-full object-contain transition-transform"
                            style={{ transform: `rotate(${item.rotateDelta}deg)` }}
                          />
                        ) : (
                          <span className="text-xs text-[var(--color-text-muted)]">
                            Page {item.sourcePage}
                          </span>
                        )}
                        <div className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/65 text-white text-[10px] font-medium">
                          #{idx + 1} (src {item.sourcePage})
                        </div>
                        <input
                          type="checkbox"
                          checked={isSel}
                          onChange={() => {}}
                          className="absolute top-1.5 right-1.5 cursor-pointer"
                        />
                      </div>

                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => moveItem(idx, -1)}
                            disabled={idx === 0}
                            className="p-1 rounded hover:bg-[var(--color-bg-hover)] disabled:opacity-30 cursor-pointer"
                            title="Move earlier"
                          >
                            <ArrowLeft size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveItem(idx, 1)}
                            disabled={idx === plan.length - 1}
                            className="p-1 rounded hover:bg-[var(--color-bg-hover)] disabled:opacity-30 cursor-pointer"
                            title="Move later"
                          >
                            <ArrowRight size={12} />
                          </button>
                        </div>

                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => rotateItem(idx, -90)}
                            className="p-1 rounded hover:bg-[var(--color-bg-hover)] cursor-pointer"
                            title="Rotate Left 90°"
                          >
                            <RotateCcw size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => rotateItem(idx, 90)}
                            className="p-1 rounded hover:bg-[var(--color-bg-hover)] cursor-pointer"
                            title="Rotate Right 90°"
                          >
                            <RotateCw size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => rotateItem(idx, 180)}
                            className="px-1 text-[10px] rounded hover:bg-[var(--color-bg-hover)] cursor-pointer"
                            title="Flip 180°"
                          >
                            180°
                          </button>
                          <button
                            type="button"
                            onClick={() => duplicateItem(idx)}
                            className="p-1 rounded hover:bg-[var(--color-bg-hover)] cursor-pointer"
                            title="Duplicate page"
                          >
                            <Copy size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteItem(idx)}
                            className="p-1 rounded text-[var(--color-error)] hover:bg-[var(--color-error-bg)] cursor-pointer"
                            title="Delete page"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <input
                ref={mergeInputRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) void handleMergePdf(file);
                  e.target.value = '';
                }}
              />
            </div>
          )}

          {tab === 'utilities' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Watermark */}
              <div className="p-3.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] space-y-2.5">
                <label className="flex items-center justify-between text-xs font-semibold text-[var(--color-text-primary)] cursor-pointer">
                  <span>Diagonal Watermark</span>
                  <input
                    type="checkbox"
                    checked={watermark.enabled}
                    onChange={e => onUpdateWatermark({ ...watermark, enabled: e.target.checked })}
                  />
                </label>
                <input
                  type="text"
                  value={watermark.text}
                  onChange={e => onUpdateWatermark({ ...watermark, text: e.target.value })}
                  placeholder="CONFIDENTIAL / DRAFT"
                  className="w-full px-2.5 py-1.5 rounded border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-xs outline-none"
                />
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <label className="space-y-1">
                    <span className="text-[10px] text-[var(--color-text-muted)]">Size</span>
                    <input
                      type="number"
                      min={14}
                      max={120}
                      value={watermark.fontSize}
                      onChange={e =>
                        onUpdateWatermark({ ...watermark, fontSize: Number(e.target.value) || 44 })
                      }
                      className="w-full px-2 py-1 rounded border border-[var(--color-border)] bg-[var(--color-bg-primary)]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-[var(--color-text-muted)]">Opacity</span>
                    <input
                      type="number"
                      min={0.05}
                      max={0.8}
                      step={0.05}
                      value={watermark.opacity}
                      onChange={e =>
                        onUpdateWatermark({ ...watermark, opacity: Number(e.target.value) || 0.2 })
                      }
                      className="w-full px-2 py-1 rounded border border-[var(--color-border)] bg-[var(--color-bg-primary)]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-[var(--color-text-muted)]">Color</span>
                    <input
                      type="color"
                      value={watermark.color}
                      onChange={e => onUpdateWatermark({ ...watermark, color: e.target.value })}
                      className="w-full h-7 p-0 rounded border border-[var(--color-border)] cursor-pointer"
                    />
                  </label>
                </div>
              </div>

              {/* Header / Footer / Page Numbers / Bates */}
              <div className="p-3.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] space-y-2.5">
                <label className="flex items-center justify-between text-xs font-semibold text-[var(--color-text-primary)] cursor-pointer">
                  <span>Header, Footer, Page Numbers &amp; Bates</span>
                  <input
                    type="checkbox"
                    checked={headerFooter.enabled}
                    onChange={e =>
                      onUpdateHeaderFooter({ ...headerFooter, enabled: e.target.checked })
                    }
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={headerFooter.headerText}
                    onChange={e =>
                      onUpdateHeaderFooter({ ...headerFooter, headerText: e.target.value })
                    }
                    placeholder="Header text..."
                    className="px-2 py-1.5 rounded border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-xs outline-none"
                  />
                  <input
                    type="text"
                    value={headerFooter.footerText}
                    onChange={e =>
                      onUpdateHeaderFooter({ ...headerFooter, footerText: e.target.value })
                    }
                    placeholder="Footer text..."
                    className="px-2 py-1.5 rounded border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-xs outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 items-center">
                  <input
                    type="text"
                    value={headerFooter.batesPrefix}
                    onChange={e =>
                      onUpdateHeaderFooter({ ...headerFooter, batesPrefix: e.target.value })
                    }
                    placeholder="Bates Prefix (e.g. DOC)"
                    className="px-2 py-1.5 rounded border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-xs outline-none"
                  />
                  <label className="flex items-center gap-1.5 text-xs text-[var(--color-text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={headerFooter.includePageNumbers}
                      onChange={e =>
                        onUpdateHeaderFooter({
                          ...headerFooter,
                          includePageNumbers: e.target.checked,
                        })
                      }
                    />
                    <span>Page Numbers</span>
                  </label>
                </div>
              </div>

              {/* PDF Metadata Editor */}
              <div className="p-3.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] space-y-2">
                <div className="text-xs font-semibold text-[var(--color-text-primary)]">
                  Document Metadata
                </div>
                <input
                  type="text"
                  value={metadata.title}
                  onChange={e => onUpdateMetadata({ ...metadata, title: e.target.value })}
                  placeholder="PDF Title"
                  className="w-full px-2.5 py-1.5 rounded border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-xs outline-none"
                />
                <input
                  type="text"
                  value={metadata.author}
                  onChange={e => onUpdateMetadata({ ...metadata, author: e.target.value })}
                  placeholder="Author"
                  className="w-full px-2.5 py-1.5 rounded border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-xs outline-none"
                />
                <input
                  type="text"
                  value={metadata.subject}
                  onChange={e => onUpdateMetadata({ ...metadata, subject: e.target.value })}
                  placeholder="Subject"
                  className="w-full px-2.5 py-1.5 rounded border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-xs outline-none"
                />
              </div>

              {/* Flatten / Remove Annotations / Grayscale */}
              <div className="p-3.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] space-y-2.5">
                <div className="text-xs font-semibold text-[var(--color-text-primary)]">
                  Security &amp; Export Processing Options
                </div>
                <label className="flex items-center gap-2 text-xs text-[var(--color-text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={flattenForms}
                    onChange={e => onUpdateExportFlags({ flattenForms: e.target.checked })}
                  />
                  <span>Flatten AcroForm fields on export (make non-editable)</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-[var(--color-text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={removeExistingAnnots}
                    onChange={e => onUpdateExportFlags({ removeExistingAnnots: e.target.checked })}
                  />
                  <span>Strip pre-existing PDF annotations on export</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-[var(--color-text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={grayscaleExport}
                    onChange={e => onUpdateExportFlags({ grayscaleExport: e.target.checked })}
                  />
                  <span>Convert exported PDF to Grayscale</span>
                </label>
              </div>
            </div>
          )}

          {tab === 'convert' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Convert FROM PDF */}
              <div className="p-4 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--color-text-primary)]">
                  <FileImage size={15} className="text-[var(--color-accent)]" />
                  <span>Convert From PDF</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void exportPdfAsImagesZip(pdfDoc, fileName, 'png')}
                    className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--color-border)] hover:border-[var(--color-accent)] text-xs text-left cursor-pointer"
                  >
                    <div className="font-medium">PNG Images (.zip)</div>
                    <div className="text-[10px] text-[var(--color-text-muted)]">High-res pages</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void exportPdfAsImagesZip(pdfDoc, fileName, 'jpeg')}
                    className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--color-border)] hover:border-[var(--color-accent)] text-xs text-left cursor-pointer"
                  >
                    <div className="font-medium">JPG Images (.zip)</div>
                    <div className="text-[10px] text-[var(--color-text-muted)]">Compact raster</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportDocumentTextFormat(fileName, totalPages, blocksByPage, 'doc')}
                    className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--color-border)] hover:border-[var(--color-accent)] text-xs text-left cursor-pointer"
                  >
                    <div className="font-medium">Word Document (.doc)</div>
                    <div className="text-[10px] text-[var(--color-text-muted)]">Styled fonts kept</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportDocumentTextFormat(fileName, totalPages, blocksByPage, 'csv')}
                    className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--color-border)] hover:border-[var(--color-accent)] text-xs text-left cursor-pointer"
                  >
                    <div className="font-medium">Font Audit CSV (.csv)</div>
                    <div className="text-[10px] text-[var(--color-text-muted)]">Fonts, sizes &amp; text</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportDocumentTextFormat(fileName, totalPages, blocksByPage, 'txt')}
                    className="col-span-2 px-3 py-2 rounded-[var(--radius-md)] border border-[var(--color-border)] hover:border-[var(--color-accent)] text-xs text-left cursor-pointer"
                  >
                    <div className="font-medium">Plain Text (.txt)</div>
                    <div className="text-[10px] text-[var(--color-text-muted)]">All edited text page-by-page</div>
                  </button>
                </div>
              </div>

              {/* Convert TO PDF */}
              <div className="p-4 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--color-text-primary)]">
                  <FileText size={15} className="text-[var(--color-accent)]" />
                  <span>Convert To New PDF (Opens in Editor)</span>
                </div>

                <button
                  type="button"
                  onClick={() => imagesToPdfRef.current?.click()}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] bg-[var(--color-accent-light)] text-[var(--color-accent)] text-xs font-medium cursor-pointer"
                >
                  Convert PNG / JPG Images → New PDF
                </button>

                <textarea
                  value={textToPdfInput}
                  onChange={e => setTextToPdfInput(e.target.value)}
                  rows={4}
                  placeholder="Or paste text / notes here to create a fresh PDF document..."
                  className="w-full p-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-xs outline-none resize-none"
                />

                <button
                  type="button"
                  disabled={!textToPdfInput.trim() || busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const created = await convertFilesOrTextToPdf({ plainText: textToPdfInput });
                      onReplacePdfBuffer(created.buffer, created.totalPages, created.fileName);
                      toast.success('Created new PDF from text');
                      onClose();
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="w-full px-3 py-1.5 rounded-[var(--radius-md)] bg-[var(--color-accent)] text-white text-xs font-medium cursor-pointer disabled:opacity-40"
                >
                  Create PDF from Text
                </button>

                <input
                  ref={imagesToPdfRef}
                  type="file"
                  multiple
                  accept="image/png,image/jpeg"
                  className="hidden"
                  onChange={async e => {
                    const files = Array.from(e.target.files ?? []);
                    if (files.length === 0) return;
                    setBusy(true);
                    try {
                      const created = await convertFilesOrTextToPdf({ images: files });
                      onReplacePdfBuffer(created.buffer, created.totalPages, created.fileName);
                      toast.success(`Converted ${files.length} image(s) into PDF`);
                      onClose();
                    } catch {
                      toast.error('Could not convert images to PDF');
                    } finally {
                      setBusy(false);
                    }
                    e.target.value = '';
                  }}
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 px-4 py-3 border-t border-[var(--color-border)] bg-[var(--color-surface)] shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--color-border)] text-xs text-[var(--color-text-secondary)] cursor-pointer"
          >
            Done
          </button>
          {tab === 'organize' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void applyOrganizePlan()}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-[var(--radius-md)] bg-[var(--color-accent)] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
            >
              <Check size={13} />
              <span>Apply Page Changes ({plan.length} pages)</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
