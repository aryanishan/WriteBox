'use client';

import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
  useMemo,
} from 'react';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import type { PDFDocumentProxy, PDFDocumentLoadingTask } from 'pdfjs-dist';
import { db } from '@/lib/db/dexie';
import {
  createPdfEditSession,
  updatePdfEditSession,
  deletePdfEditSession,
} from '@/lib/db/pdf-edits';
import { useTheme } from '@/frontend/contexts/ThemeProvider';
import { BrandLogo } from '@/frontend/components/ui/BrandLogo';
import type {
  DetectedFontSummary,
  EditorFontFamily,
  PdfEditSession,
  PdfTextBlock,
} from '@/shared/types/pdf-edit';
import { cn, generateId } from '@/shared/utils';
import {
  ArrowLeft,
  Upload,
  Type,
  Bold,
  Italic,
  Underline,
  Plus,
  Minus,
  Trash2,
  RotateCcw,
  Download,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Maximize2,
  PanelRightClose,
  PanelRightOpen,
  Sun,
  Moon,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  ScanText,
  Eye,
  EyeOff,
  Check,
  Wand2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  EDITOR_FONT_FAMILIES,
  extractPageTextBlocks,
  summarizeDetectedFonts,
  exportEditedPdf,
  getEditorFontCss,
} from './pdfFontDetector';
import { PdfEditPageCanvas } from './PdfEditPageCanvas';

const TEXT_COLORS = ['#111827', '#1d4ed8', '#dc2626', '#15803d', '#7c3aed', '#b45309', '#475569'];
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3.0;
const DEFAULT_BASE_SIZE = { width: 612, height: 792 };

interface ZoomAnchor {
  pageNum: number;
  normX: number;
  normY: number;
  offsetXInVp: number;
  offsetYInVp: number;
}

function checkBlockModified(b: PdfTextBlock): boolean {
  if (b.isCustomAdded) return true;
  if (b.isDeleted) return true;
  return (
    b.text !== b.originalText ||
    b.fontFamily !== b.detectedFontFamily ||
    b.bold !== b.detectedBold ||
    b.italic !== b.detectedItalic ||
    b.underline ||
    Math.abs(b.fontSize - b.detectedSize) > 0.1 ||
    b.color.toLowerCase() !== b.detectedColor.toLowerCase()
  );
}

export function PdfEditorPage() {
  const { resolvedTheme, setTheme } = useTheme();
  const sessions = useLiveQuery(async () => {
    const all = await db.pdfEditSessions.toArray();
    return all.filter(s => !s.isDeleted).sort((a, b) => b.updatedAt - a.updatedAt);
  });

  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [editingPageInput, setEditingPageInput] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1.1);
  const [rightOpen, setRightOpen] = useState(true);
  const [rightTab, setRightTab] = useState<'inspector' | 'fonts'>('inspector');
  const [showDetectedOutlines, setShowDetectedOutlines] = useState(true);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Selected & inline editing block state
  const [selectedBlockRef, setSelectedBlockRef] = useState<{
    blockId: string;
    pageNumber: number;
  } | null>(null);
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);

  // Batch font editor state in Detected Fonts tab
  const [expandedFontKey, setExpandedFontKey] = useState<string | null>(null);
  const [batchFontFamily, setBatchFontFamily] = useState<EditorFontFamily>('Helvetica');
  const [batchBold, setBatchBold] = useState(false);
  const [batchItalic, setBatchItalic] = useState(false);
  const [batchSize, setBatchSize] = useState(12);
  const [batchColor, setBatchColor] = useState('#111827');
  const [batchScope, setBatchScope] = useState<'page' | 'all'>('all');

  // PDF document + page sizes + virtualization
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [defaultPageSize, setDefaultPageSize] = useState<{ width: number; height: number }>(
    DEFAULT_BASE_SIZE
  );
  const [pageSizes, setPageSizes] = useState<Record<number, { width: number; height: number }>>({});
  const [nearPages, setNearPages] = useState<Set<number>>(() => new Set([1, 2]));
  const [extractingPages, setExtractingPages] = useState<Set<number>>(() => new Set());

  // Undo / Redo history for blocksByPage snapshots
  const [undoStack, setUndoStack] = useState<Record<number, PdfTextBlock[]>[]>([]);
  const [redoStack, setRedoStack] = useState<Record<number, PdfTextBlock[]>[]>([]);
  const [optimisticBlocksBySession, setOptimisticBlocksBySession] = useState<
    Record<string, Record<number, PdfTextBlock[]>>
  >({});

  const viewportRef = useRef<HTMLElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pageElementsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const observerRef = useRef<IntersectionObserver | null>(null);
  const pendingZoomAnchorRef = useRef<ZoomAnchor | null>(null);
  const suppressScrollSyncUntilRef = useRef(0);
  const scrollRafRef = useRef(0);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const loadedDocSessionIdRef = useRef<string | null>(null);
  const activePdfDataRef = useRef<ArrayBuffer | null>(null);
  const extractingPagesRef = useRef<Set<number>>(new Set());
  const blocksSnapshotRef = useRef<Record<number, PdfTextBlock[]>>({});

  const activeSession: PdfEditSession | null =
    sessions?.find(s => s.id === selectedSessionId) ?? sessions?.[0] ?? null;
  const activeSessionId = activeSession?.id ?? null;

  const activeBlocksByPage = useMemo(() => {
    if (!activeSessionId) return {};
    return optimisticBlocksBySession[activeSessionId] ?? activeSession?.blocksByPage ?? {};
  }, [activeSessionId, optimisticBlocksBySession, activeSession?.blocksByPage]);

  useEffect(() => {
    blocksSnapshotRef.current = activeBlocksByPage;
  }, [activeBlocksByPage]);

  useEffect(() => {
    if (sessions && sessions.length > 0 && !selectedSessionId) {
      queueMicrotask(() => setSelectedSessionId(sessions[0].id));
    }
  }, [sessions, selectedSessionId]);

  useEffect(() => {
    activePdfDataRef.current = activeSession?.pdfData ?? null;
  }, [activeSessionId, activeSession?.pdfData]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  // Commit blocksByPage with optional undo snapshot and debounced Dexie persistence
  const commitBlocksUpdate = useCallback(
    (
      updater: (prev: Record<number, PdfTextBlock[]>) => Record<number, PdfTextBlock[]>,
      options?: { pushUndo?: boolean; immediate?: boolean }
    ) => {
      if (!activeSessionId) return;
      const prevMap = blocksSnapshotRef.current;
      const nextMap = updater(prevMap);
      blocksSnapshotRef.current = nextMap;

      if (options?.pushUndo !== false) {
        setUndoStack(s => [...s.slice(-39), prevMap]);
        setRedoStack([]);
      }

      setOptimisticBlocksBySession(prev => ({
        ...prev,
        [activeSessionId]: nextMap,
      }));

      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (options?.immediate) {
        void updatePdfEditSession(activeSessionId, { blocksByPage: nextMap });
      } else {
        const sid = activeSessionId;
        saveTimerRef.current = setTimeout(() => {
          void updatePdfEditSession(sid, { blocksByPage: nextMap });
        }, 250);
      }
    },
    [activeSessionId]
  );

  // Load PDF document when session switches
  useEffect(() => {
    if (!activeSessionId) {
      queueMicrotask(() => {
        pdfDocRef.current = null;
        loadedDocSessionIdRef.current = null;
        extractingPagesRef.current.clear();
        setPdfDoc(null);
        setPageSizes({});
        setSelectedBlockRef(null);
        setEditingBlockId(null);
        setUndoStack([]);
        setRedoStack([]);
      });
      return;
    }

    let cancelled = false;
    let loadingTask: PDFDocumentLoadingTask | null = null;

    const loadDoc = async () => {
      try {
        const pdfjsLib = await import('pdfjs-dist');
        pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

        let doc = pdfDocRef.current;
        if (loadedDocSessionIdRef.current !== activeSessionId || !doc) {
          let bytes = activePdfDataRef.current;
          if (!bytes) {
            const fresh = await db.pdfEditSessions.get(activeSessionId);
            bytes = fresh?.pdfData ?? null;
          }
          if (!bytes || cancelled) return;

          loadingTask = pdfjsLib.getDocument({ data: bytes.slice(0) });
          doc = await loadingTask.promise;
          if (cancelled) {
            void loadingTask.destroy().catch(() => {});
            return;
          }
          pdfDocRef.current = doc;
          loadedDocSessionIdRef.current = activeSessionId;
        }

        extractingPagesRef.current.clear();
        const p1 = await doc.getPage(1);
        if (cancelled) return;
        const vp1 = p1.getViewport({ scale: 1 });
        const base1 = { width: vp1.width, height: vp1.height };

        setPdfDoc(doc);
        setDefaultPageSize(base1);
        setPageSizes({ 1: base1 });
        setNearPages(new Set([1, 2].filter(n => n <= doc!.numPages)));
        setSelectedBlockRef(null);
        setEditingBlockId(null);
        setUndoStack([]);
        setRedoStack([]);

        if (viewportRef.current) {
          const avail = Math.max(320, viewportRef.current.clientWidth - 64);
          const autoZoom = Math.max(0.6, Math.min(1.5, Number((avail / base1.width).toFixed(2))));
          setZoom(autoZoom);
          viewportRef.current.scrollTop = 0;
          viewportRef.current.scrollLeft = 0;
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Failed to open PDF for editing:', err);
          toast.error('Could not load PDF document');
        }
      }
    };

    void loadDoc();
    return () => {
      cancelled = true;
      if (loadingTask) {
        void loadingTask.destroy().catch(() => {});
      }
    };
  }, [activeSessionId]);

  // Extract fonts + text blocks automatically for pages as they load/become visible (plus background scan)
  useEffect(() => {
    if (!pdfDoc || !activeSessionId) return;
    let cancelled = false;

    const total = pdfDoc.numPages;
    const candidates = Array.from(
      new Set([
        currentPage,
        ...Array.from(nearPages),
        ...Array.from({ length: Math.min(total, 20) }, (_, i) => i + 1),
      ])
    ).filter(p => p >= 1 && p <= total);

    const runExtraction = async () => {
      for (const pageNum of candidates) {
        if (cancelled) return;
        if (blocksSnapshotRef.current[pageNum]) continue;
        if (extractingPagesRef.current.has(pageNum)) continue;

        extractingPagesRef.current.add(pageNum);
        setExtractingPages(prev => new Set(prev).add(pageNum));

        try {
          const page = await pdfDoc.getPage(pageNum);
          if (cancelled) return;
          const result = await extractPageTextBlocks(page, pageNum);
          if (cancelled) return;

          setPageSizes(prev => ({
            ...prev,
            [pageNum]: { width: result.pageWidth, height: result.pageHeight },
          }));

          commitBlocksUpdate(
            prev => {
              if (prev[pageNum]) return prev;
              return { ...prev, [pageNum]: result.blocks };
            },
            { pushUndo: false, immediate: true }
          );
        } catch (err) {
          console.error(`Font detection failed on page ${pageNum}:`, err);
        } finally {
          extractingPagesRef.current.delete(pageNum);
          if (!cancelled) {
            setExtractingPages(prev => {
              const next = new Set(prev);
              next.delete(pageNum);
              return next;
            });
          }
        }
      }
    };

    void runExtraction();
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, activeSessionId, nearPages, currentPage, commitBlocksUpdate]);

  // IntersectionObserver for smooth lazy page rendering
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp || !activeSessionId) return;

    const observer = new IntersectionObserver(
      entries => {
        setNearPages(prev => {
          let changed = false;
          const next = new Set(prev);
          for (const entry of entries) {
            const raw = entry.target.getAttribute('data-pdf-edit-page');
            const pageNum = raw ? Number(raw) : NaN;
            if (!Number.isFinite(pageNum)) continue;
            if (entry.isIntersecting) {
              if (!next.has(pageNum)) {
                next.add(pageNum);
                changed = true;
              }
            } else if (next.has(pageNum)) {
              next.delete(pageNum);
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      },
      { root: vp, rootMargin: '600px 0px', threshold: 0 }
    );

    observerRef.current = observer;
    for (const el of pageElementsRef.current.values()) {
      observer.observe(el);
    }
    return () => {
      observer.disconnect();
      observerRef.current = null;
    };
  }, [activeSessionId, pdfDoc?.numPages]);

  const registerPageElement = useCallback((pageNumber: number, el: HTMLDivElement | null) => {
    const prev = pageElementsRef.current.get(pageNumber);
    if (prev && prev !== el && observerRef.current) {
      observerRef.current.unobserve(prev);
    }
    if (el) {
      pageElementsRef.current.set(pageNumber, el);
      if (observerRef.current) {
        observerRef.current.observe(el);
      }
    } else {
      pageElementsRef.current.delete(pageNumber);
    }
  }, []);

  const handleViewportScroll = useCallback(() => {
    if (Date.now() < suppressScrollSyncUntilRef.current) return;
    cancelAnimationFrame(scrollRafRef.current);
    scrollRafRef.current = requestAnimationFrame(() => {
      const vp = viewportRef.current;
      if (!vp || pageElementsRef.current.size === 0) return;
      const vpRect = vp.getBoundingClientRect();
      const focusY = vpRect.top + vpRect.height * 0.35;

      let bestPage = currentPage;
      let bestDist = Number.POSITIVE_INFINITY;
      for (const [pageNum, el] of pageElementsRef.current.entries()) {
        const rect = el.getBoundingClientRect();
        if (rect.top <= focusY && rect.bottom >= focusY) {
          bestPage = pageNum;
          break;
        }
        const dist = Math.min(Math.abs(rect.top - focusY), Math.abs(rect.bottom - focusY));
        if (dist < bestDist) {
          bestDist = dist;
          bestPage = pageNum;
        }
      }
      if (bestPage !== currentPage) {
        setCurrentPage(bestPage);
      }
    });
  }, [currentPage]);

  const applyZoom = useCallback(
    (nextZoomRaw: number, clientPoint?: { x: number; y: number }) => {
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(nextZoomRaw.toFixed(2))));
      if (nextZoom === zoom) return;

      const vp = viewportRef.current;
      if (vp) {
        const vpRect = vp.getBoundingClientRect();
        const cx = clientPoint ? clientPoint.x : vpRect.left + vpRect.width / 2;
        const cy = clientPoint ? clientPoint.y : vpRect.top + vpRect.height / 2;
        let targetPage = currentPage;
        let targetEl = pageElementsRef.current.get(currentPage);

        for (const [pNum, el] of pageElementsRef.current.entries()) {
          const r = el.getBoundingClientRect();
          if (cy >= r.top - 16 && cy <= r.bottom + 16) {
            targetPage = pNum;
            targetEl = el;
            break;
          }
        }
        if (targetEl) {
          const r = targetEl.getBoundingClientRect();
          pendingZoomAnchorRef.current = {
            pageNum: targetPage,
            normX: (cx - r.left) / Math.max(1, r.width),
            normY: (cy - r.top) / Math.max(1, r.height),
            offsetXInVp: cx - vpRect.left,
            offsetYInVp: cy - vpRect.top,
          };
        }
      }
      suppressScrollSyncUntilRef.current = Date.now() + 250;
      setZoom(nextZoom);
    },
    [zoom, currentPage]
  );

  useLayoutEffect(() => {
    const anchor = pendingZoomAnchorRef.current;
    const vp = viewportRef.current;
    if (!anchor || !vp) return;
    pendingZoomAnchorRef.current = null;
    const pageEl = pageElementsRef.current.get(anchor.pageNum);
    if (!pageEl) return;

    const vpRect = vp.getBoundingClientRect();
    const pageRect = pageEl.getBoundingClientRect();
    vp.scrollLeft = Math.max(
      0,
      vp.scrollLeft + (pageRect.left - vpRect.left) + anchor.normX * pageRect.width - anchor.offsetXInVp
    );
    vp.scrollTop = Math.max(
      0,
      vp.scrollTop + (pageRect.top - vpRect.top) + anchor.normY * pageRect.height - anchor.offsetYInVp
    );
  }, [zoom]);

  const handleFitWidth = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const base = pageSizes[currentPage] ?? defaultPageSize;
    const availableW = Math.max(320, vp.clientWidth - 64);
    applyZoom(availableW / base.width);
  }, [pageSizes, defaultPageSize, currentPage, applyZoom]);

  const scrollToPage = useCallback(
    (targetPage: number) => {
      const total = pdfDoc?.numPages ?? activeSession?.totalPages ?? 1;
      const clamped = Math.max(1, Math.min(total, targetPage));
      const el = pageElementsRef.current.get(clamped);
      const vp = viewportRef.current;
      suppressScrollSyncUntilRef.current = Date.now() + 500;
      setCurrentPage(clamped);
      setEditingPageInput(null);
      if (el && vp) {
        const vpRect = vp.getBoundingClientRect();
        const elRect = el.getBoundingClientRect();
        vp.scrollTo({
          top: Math.max(0, vp.scrollTop + (elRect.top - vpRect.top) - 16),
          behavior: 'smooth',
        });
      }
    },
    [pdfDoc?.numPages, activeSession?.totalPages]
  );

  // Import PDF and detect Page 1 fonts immediately
  const importPdfFile = async (file: File) => {
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      toast.error('Please select a valid .pdf file');
      return;
    }
    const toastId = toast.loading(`Importing & analyzing fonts in "${file.name}"…`);
    try {
      const buffer = await file.arrayBuffer();
      const pdfjsLib = await import('pdfjs-dist');
      pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
      const doc = await pdfjsLib.getDocument({ data: buffer.slice(0) }).promise;

      const p1 = await doc.getPage(1);
      const extracted1 = await extractPageTextBlocks(p1, 1);

      const session = await createPdfEditSession(file.name, buffer, doc.numPages, {
        1: extracted1.blocks,
      });

      pdfDocRef.current = doc;
      loadedDocSessionIdRef.current = session.id;
      activePdfDataRef.current = buffer;
      setSelectedSessionId(session.id);
      setCurrentPage(1);
      toast.success(
        `Imported "${file.name}" (${doc.numPages} pages, ${extracted1.blocks.length} text blocks detected on page 1)`,
        { id: toastId }
      );
    } catch (err) {
      console.error('PDF Editor import failed:', err);
      toast.error('Failed to read PDF file', { id: toastId });
    }
  };

  // Block selection & mutation handlers
  const handleSelectBlock = useCallback((blockId: string | null, pageNumber: number) => {
    setCurrentPage(pageNumber);
    setSelectedBlockRef(blockId ? { blockId, pageNumber } : null);
    if (!blockId) {
      setEditingBlockId(null);
    }
  }, []);

  const handleStartInlineEdit = useCallback((blockId: string, pageNumber: number) => {
    setCurrentPage(pageNumber);
    setSelectedBlockRef({ blockId, pageNumber });
    setEditingBlockId(blockId);
  }, []);

  const handleEndInlineEdit = useCallback(() => {
    setEditingBlockId(null);
  }, []);

  const updateSingleBlock = useCallback(
    (
      blockId: string,
      pageNumber: number,
      patch: Partial<PdfTextBlock>,
      options?: { pushUndo?: boolean }
    ) => {
      commitBlocksUpdate(
        prev => {
          const list = prev[pageNumber] ?? [];
          const nextList = list.map(b => {
            if (b.id !== blockId) return b;
            const merged = { ...b, ...patch };
            return { ...merged, isModified: checkBlockModified(merged) };
          });
          return { ...prev, [pageNumber]: nextList };
        },
        options
      );
    },
    [commitBlocksUpdate]
  );

  const handleUpdateBlockText = useCallback(
    (blockId: string, pageNumber: number, nextText: string) => {
      updateSingleBlock(blockId, pageNumber, { text: nextText }, { pushUndo: false });
    },
    [updateSingleBlock]
  );

  const handleMoveBlock = useCallback(
    (blockId: string, pageNumber: number, x: number, y: number, baselineY: number) => {
      updateSingleBlock(blockId, pageNumber, { x, y, baselineY }, { pushUndo: false });
    },
    [updateSingleBlock]
  );

  // Add new custom text box onto current page
  const handleAddTextBox = () => {
    if (!activeSession) return;
    const base = pageSizes[currentPage] ?? defaultPageSize;
    const newBlock: PdfTextBlock = {
      id: generateId(),
      pageNumber: currentPage,
      x: Math.round(base.width * 0.14),
      y: Math.round(base.height * 0.16),
      width: 180,
      height: 24,
      baselineY: Math.round(base.height * 0.16) + 14,
      originalText: '',
      detectedRawFont: 'Custom Text',
      detectedFontFamily: 'Helvetica',
      detectedFontCategory: 'sans-serif',
      detectedBold: false,
      detectedItalic: false,
      detectedSize: 16,
      detectedColor: '#111827',
      text: 'New Text Block',
      fontFamily: 'Helvetica',
      bold: false,
      italic: false,
      underline: false,
      fontSize: 16,
      color: '#111827',
      bgColor: '#ffffff',
      isCustomAdded: true,
      isModified: true,
    };

    commitBlocksUpdate(prev => ({
      ...prev,
      [currentPage]: [...(prev[currentPage] ?? []), newBlock],
    }));
    setSelectedBlockRef({ blockId: newBlock.id, pageNumber: currentPage });
    setEditingBlockId(newBlock.id);
    setRightTab('inspector');
    setRightOpen(true);
    toast.success(`Added new text box on page ${currentPage}`);
  };

  // Undo / Redo handlers
  const handleUndo = () => {
    if (!activeSessionId || undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack(s => s.slice(0, -1));
    setRedoStack(r => [...r, blocksSnapshotRef.current]);
    blocksSnapshotRef.current = previous;
    setOptimisticBlocksBySession(prev => ({ ...prev, [activeSessionId]: previous }));
    void updatePdfEditSession(activeSessionId, { blocksByPage: previous });
  };

  const handleRedo = () => {
    if (!activeSessionId || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack(r => r.slice(0, -1));
    setUndoStack(u => [...u, blocksSnapshotRef.current]);
    blocksSnapshotRef.current = next;
    setOptimisticBlocksBySession(prev => ({ ...prev, [activeSessionId]: next }));
    void updatePdfEditSession(activeSessionId, { blocksByPage: next });
  };

  const selectedBlock: PdfTextBlock | null = useMemo(() => {
    if (!selectedBlockRef) return null;
    const pageList = activeBlocksByPage[selectedBlockRef.pageNumber] ?? [];
    return pageList.find(b => b.id === selectedBlockRef.blockId) ?? null;
  }, [selectedBlockRef, activeBlocksByPage]);

  // All extracted blocks across document & detected font summary
  const allBlocks = useMemo(
    () => Object.values(activeBlocksByPage).flat(),
    [activeBlocksByPage]
  );

  const detectedFonts: DetectedFontSummary[] = useMemo(
    () => summarizeDetectedFonts(allBlocks),
    [allBlocks]
  );

  const modifiedCount = useMemo(
    () => allBlocks.filter(b => b.isModified && !b.isDeleted).length + allBlocks.filter(b => b.isDeleted).length,
    [allBlocks]
  );

  // Batch replace matching font family/style/size across page or whole document
  const applyStyleToMatchingBlocks = (
    sourceDetected: {
      fontFamily: EditorFontFamily;
      bold: boolean;
      italic: boolean;
      size: number;
    },
    targetStyle: {
      fontFamily: EditorFontFamily;
      bold: boolean;
      italic: boolean;
      fontSize: number;
      color?: string;
    },
    scope: 'page' | 'all'
  ) => {
    let changedCount = 0;
    commitBlocksUpdate(prev => {
      const next: Record<number, PdfTextBlock[]> = { ...prev };
      const pageKeys =
        scope === 'page' ? [currentPage] : Object.keys(prev).map(Number);

      for (const pNum of pageKeys) {
        const list = prev[pNum];
        if (!list) continue;
        next[pNum] = list.map(b => {
          if (b.isCustomAdded || b.isDeleted) return b;
          const sameSize = Math.abs(Math.round(b.detectedSize * 2) / 2 - Math.round(sourceDetected.size * 2) / 2) < 0.1;
          const matches =
            b.detectedFontFamily === sourceDetected.fontFamily &&
            b.detectedBold === sourceDetected.bold &&
            b.detectedItalic === sourceDetected.italic &&
            sameSize;
          if (!matches) return b;
          changedCount += 1;
          const merged: PdfTextBlock = {
            ...b,
            fontFamily: targetStyle.fontFamily,
            bold: targetStyle.bold,
            italic: targetStyle.italic,
            fontSize: targetStyle.fontSize,
            ...(targetStyle.color ? { color: targetStyle.color } : {}),
          };
          return { ...merged, isModified: checkBlockModified(merged) };
        });
      }
      return next;
    });

    if (changedCount > 0) {
      toast.success(
        `Updated ${changedCount} matching text block${changedCount === 1 ? '' : 's'} to ${targetStyle.fontFamily} ${targetStyle.fontSize}pt`
      );
    } else {
      toast.info('No matching text blocks found in the selected scope');
    }
  };

  const handleExportPdf = async () => {
    if (!pdfDoc || !activeSession) return;
    setExporting(true);
    const toastId = toast.loading('Generating edited PDF…');
    try {
      await exportEditedPdf({
        pdfDoc,
        totalPages: pdfDoc.numPages,
        blocksByPage: activeBlocksByPage,
        fileName: activeSession.fileName,
      });
      toast.success('Exported edited PDF', { id: toastId });
    } catch (err) {
      console.error('Export edited PDF failed:', err);
      toast.error('Failed to export edited PDF', { id: toastId });
    } finally {
      setExporting(false);
    }
  };

  const totalPages = pdfDoc?.numPages ?? activeSession?.totalPages ?? 0;
  const pageNumbers = useMemo(
    () => Array.from({ length: totalPages }, (_, i) => i + 1),
    [totalPages]
  );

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
            PDF Editor
          </span>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[var(--radius-md)] bg-[var(--color-accent)] text-white text-xs font-medium hover:bg-[var(--color-accent-hover)] transition-colors cursor-pointer shrink-0"
          >
            <Upload size={13} />
            <span>Import PDF</span>
          </button>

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
                    if (window.confirm(`Remove "${activeSession.fileName}" from PDF Editor?`)) {
                      void deletePdfEditSession(activeSession.id);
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

        {/* Center: Page Jump & Zoom */}
        {activeSession && (
          <div className="hidden md:flex items-center gap-2">
            <div className="flex items-center gap-1 bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded-[var(--radius-md)] px-1 py-0.5">
              <button
                type="button"
                onClick={() => scrollToPage(currentPage - 1)}
                disabled={currentPage <= 1}
                className="p-1 rounded hover:bg-[var(--color-surface)] disabled:opacity-35 cursor-pointer"
                title="Previous page"
              >
                <ChevronLeft size={14} />
              </button>
              <div className="flex items-center gap-1 px-1 text-xs tabular-nums text-[var(--color-text-primary)]">
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="Current page"
                  value={editingPageInput ?? String(currentPage)}
                  onFocus={() => setEditingPageInput(String(currentPage))}
                  onChange={e => setEditingPageInput(e.target.value.replace(/[^0-9]/g, ''))}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      const n = Number(editingPageInput ?? currentPage);
                      if (n >= 1) scrollToPage(n);
                      setEditingPageInput(null);
                      (e.currentTarget as HTMLInputElement).blur();
                    }
                  }}
                  onBlur={() => {
                    const n = Number(editingPageInput ?? currentPage);
                    if (editingPageInput !== null && n >= 1 && n !== currentPage) {
                      scrollToPage(n);
                    }
                    setEditingPageInput(null);
                  }}
                  className="w-7 text-center bg-transparent border-b border-transparent focus:border-[var(--color-accent)] outline-none font-medium"
                />
                <span className="text-[var(--color-text-muted)]">/ {totalPages}</span>
              </div>
              <button
                type="button"
                onClick={() => scrollToPage(currentPage + 1)}
                disabled={currentPage >= totalPages}
                className="p-1 rounded hover:bg-[var(--color-surface)] disabled:opacity-35 cursor-pointer"
                title="Next page"
              >
                <ChevronRight size={14} />
              </button>
            </div>

            <div className="flex items-center gap-1 bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded-[var(--radius-md)] px-1 py-0.5">
              <button
                type="button"
                onClick={() => applyZoom(zoom - 0.15)}
                disabled={zoom <= MIN_ZOOM}
                className="p-1 rounded hover:bg-[var(--color-surface)] disabled:opacity-35 cursor-pointer"
                title="Zoom out"
              >
                <ZoomOut size={14} />
              </button>
              <span className="text-xs px-1.5 tabular-nums font-medium text-[var(--color-text-primary)] min-w-[44px] text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => applyZoom(zoom + 0.15)}
                disabled={zoom >= MAX_ZOOM}
                className="p-1 rounded hover:bg-[var(--color-surface)] disabled:opacity-35 cursor-pointer"
                title="Zoom in"
              >
                <ZoomIn size={14} />
              </button>
              <button
                type="button"
                onClick={handleFitWidth}
                className="p-1 rounded hover:bg-[var(--color-surface)] text-[var(--color-text-secondary)] cursor-pointer"
                title="Fit page width"
              >
                <Maximize2 size={13} />
              </button>
            </div>
          </div>
        )}

        {/* Right Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {activeSession && (
            <button
              type="button"
              onClick={() => void handleExportPdf()}
              disabled={exporting}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[var(--radius-md)] bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
              title="Download edited PDF"
            >
              <Download size={13} />
              <span className="hidden sm:inline">Export PDF</span>
            </button>
          )}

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
            title={rightOpen ? 'Collapse inspector sidebar' : 'Expand inspector sidebar'}
          >
            {rightOpen ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}
          </button>
        </div>
      </header>

      {/* Secondary Typography & Block Editing Toolbar */}
      {activeSession && (
        <div className="flex items-center justify-between gap-2 px-4 py-1.5 border-b border-[var(--color-border)] bg-[var(--color-surface)] flex-wrap shrink-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={handleAddTextBox}
              className="flex items-center gap-1 px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--color-accent-light)] text-[var(--color-accent)] text-xs font-medium hover:brightness-95 cursor-pointer"
              title="Insert new formatted text block on current page"
            >
              <Plus size={13} />
              <span>Add Text</span>
            </button>

            <button
              type="button"
              onClick={() => setShowDetectedOutlines(v => !v)}
              className={cn(
                'flex items-center gap-1 px-2 py-1 rounded-[var(--radius-sm)] border text-xs cursor-pointer transition-colors',
                showDetectedOutlines
                  ? 'border-[var(--color-accent)]/40 bg-[var(--color-accent-light)]/60 text-[var(--color-accent)]'
                  : 'border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
              )}
              title="Toggle subtle outlines around detected text blocks"
            >
              {showDetectedOutlines ? <Eye size={13} /> : <EyeOff size={13} />}
              <span className="hidden sm:inline">Text Boxes</span>
            </button>

            <div className="w-px h-4 bg-[var(--color-border)] mx-1" />

            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              className="p-1.5 rounded text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] disabled:opacity-35 cursor-pointer"
              title="Undo"
            >
              <Undo2 size={15} />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              className="p-1.5 rounded text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] disabled:opacity-35 cursor-pointer"
              title="Redo"
            >
              <Redo2 size={15} />
            </button>

            {/* Quick Inline Font Bar when a block is selected */}
            {selectedBlock && !selectedBlock.isDeleted && (
              <>
                <div className="w-px h-4 bg-[var(--color-border)] mx-1" />

                <select
                  value={selectedBlock.fontFamily}
                  onChange={e =>
                    updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                      fontFamily: e.target.value as EditorFontFamily,
                    })
                  }
                  className="text-xs px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-[var(--color-text-primary)] outline-none cursor-pointer"
                  title="Change font family"
                >
                  {EDITOR_FONT_FAMILIES.map(f => (
                    <option
                      key={f.value}
                      value={f.value}
                      style={{ fontFamily: getEditorFontCss(f.value) }}
                    >
                      {f.label}
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-0.5 bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded-[var(--radius-sm)] p-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                        bold: !selectedBlock.bold,
                      })
                    }
                    className={cn(
                      'p-1 rounded text-xs cursor-pointer',
                      selectedBlock.bold
                        ? 'bg-[var(--color-accent)] text-white'
                        : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)]'
                    )}
                    title="Bold"
                  >
                    <Bold size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                        italic: !selectedBlock.italic,
                      })
                    }
                    className={cn(
                      'p-1 rounded text-xs cursor-pointer',
                      selectedBlock.italic
                        ? 'bg-[var(--color-accent)] text-white'
                        : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)]'
                    )}
                    title="Italic"
                  >
                    <Italic size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                        underline: !selectedBlock.underline,
                      })
                    }
                    className={cn(
                      'p-1 rounded text-xs cursor-pointer',
                      selectedBlock.underline
                        ? 'bg-[var(--color-accent)] text-white'
                        : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)]'
                    )}
                    title="Underline"
                  >
                    <Underline size={13} />
                  </button>
                </div>

                {/* Quick Size */}
                <div className="flex items-center gap-0.5 bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded-[var(--radius-sm)] px-1 py-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                        fontSize: Math.max(6, Number((selectedBlock.fontSize - 1).toFixed(1))),
                      })
                    }
                    className="p-0.5 rounded hover:bg-[var(--color-surface)] cursor-pointer"
                    title="Decrease font size"
                  >
                    <Minus size={12} />
                  </button>
                  <span className="text-xs px-1 tabular-nums font-medium text-[var(--color-text-primary)]">
                    {selectedBlock.fontSize}pt
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                        fontSize: Math.min(96, Number((selectedBlock.fontSize + 1).toFixed(1))),
                      })
                    }
                    className="p-0.5 rounded hover:bg-[var(--color-surface)] cursor-pointer"
                    title="Increase font size"
                  >
                    <Plus size={12} />
                  </button>
                </div>

                <input
                  type="color"
                  value={selectedBlock.color}
                  onChange={e =>
                    updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                      color: e.target.value,
                    })
                  }
                  className="w-6 h-6 p-0 border border-[var(--color-border)] rounded cursor-pointer"
                  title="Text color"
                />
              </>
            )}
          </div>

          {/* Status Summary Pill */}
          <div className="hidden lg:flex items-center gap-2 text-[11px] text-[var(--color-text-muted)]">
            <span>{detectedFonts.length} font styles detected</span>
            {modifiedCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[var(--color-accent-light)] text-[var(--color-accent)] font-medium">
                {modifiedCount} edited
              </span>
            )}
          </div>
        </div>
      )}

      {/* Main Split: Interactive PDF Canvas + Right Font & Text Inspector */}
      <div className="flex-1 flex overflow-hidden relative">
        <main
          ref={viewportRef}
          onScroll={handleViewportScroll}
          className="flex-1 overflow-auto p-4 md:p-8 custom-scrollbar relative"
          onWheel={e => {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              const delta = e.deltaY < 0 ? 0.14 : -0.14;
              applyZoom(zoom + delta, { x: e.clientX, y: e.clientY });
            }
          }}
        >
          {!activeSession ? (
            <div className="min-h-full flex items-center justify-center">
              <div className="max-w-md w-full bg-[var(--color-surface-raised)] border border-[var(--color-border)] rounded-[var(--radius-lg)] shadow-[var(--shadow-panel)] p-8 text-center">
                <div className="w-12 h-12 rounded-[var(--radius-md)] bg-[var(--color-accent-light)] text-[var(--color-accent)] flex items-center justify-center mx-auto mb-4">
                  <ScanText size={22} />
                </div>
                <h2 className="text-lg font-semibold text-[var(--color-text-primary)] mb-1.5">
                  Import a PDF to Inspect Fonts &amp; Edit Text
                </h2>
                <p className="text-sm text-[var(--color-text-tertiary)] mb-5">
                  Automatically identifies each block&apos;s font family, style (Bold/Italic), size, and color. Click any text to modify it directly or batch-change matching fonts across pages, then export your edited PDF.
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
            </div>
          ) : (
            <div className="min-w-full w-max min-h-full flex flex-col items-start gap-6">
              {pageNumbers.map(pageNum => (
                <PdfEditPageCanvas
                  key={`${activeSession.id}:${pageNum}`}
                  sessionId={activeSession.id}
                  pdfDoc={pdfDoc}
                  pageNumber={pageNum}
                  totalPages={totalPages}
                  baseSize={pageSizes[pageNum] ?? defaultPageSize}
                  zoom={zoom}
                  isNearViewport={nearPages.has(pageNum) || pageNum === currentPage}
                  blocks={activeBlocksByPage[pageNum] ?? []}
                  selectedBlockId={selectedBlockRef?.pageNumber === pageNum ? selectedBlockRef.blockId : null}
                  editingBlockId={selectedBlockRef?.pageNumber === pageNum ? editingBlockId : null}
                  showDetectedOutlines={showDetectedOutlines}
                  isExtractingPage={extractingPages.has(pageNum)}
                  onSelectBlock={handleSelectBlock}
                  onStartInlineEdit={handleStartInlineEdit}
                  onEndInlineEdit={handleEndInlineEdit}
                  onUpdateBlockText={handleUpdateBlockText}
                  onMoveBlock={handleMoveBlock}
                  registerPageElement={registerPageElement}
                />
              ))}
            </div>
          )}

          {isDraggingFile && (
            <div className="fixed inset-0 z-50 bg-[var(--color-accent)]/10 backdrop-blur-[2px] border-2 border-dashed border-[var(--color-accent)] flex items-center justify-center pointer-events-none">
              <div className="bg-[var(--color-surface-raised)] px-6 py-4 rounded-[var(--radius-lg)] shadow-lg text-sm font-medium text-[var(--color-text-primary)]">
                Drop PDF file to detect fonts &amp; edit
              </div>
            </div>
          )}
        </main>

        {/* Right Collapsible Sidebar: Selected Block Inspector & Detected Fonts Overview */}
        {rightOpen ? (
          <aside className="w-[330px] lg:w-[370px] h-full bg-[var(--sidebar-bg)] border-l border-[var(--color-border)] flex flex-col shrink-0 absolute right-0 md:relative z-30 shadow-[-8px_0_20px_-4px_rgba(0,0,0,0.08)] md:shadow-none">
            <div className="flex items-center justify-between px-3 py-2 border-b border-[var(--color-border)] bg-[var(--color-surface)]">
              <div className="flex items-center gap-0.5 bg-[var(--color-bg-tertiary)] p-0.5 rounded-[var(--radius-md)]">
                <button
                  type="button"
                  onClick={() => setRightTab('inspector')}
                  className={cn(
                    'flex items-center gap-1 px-2.5 py-1 rounded-[var(--radius-sm)] text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap',
                    rightTab === 'inspector'
                      ? 'bg-[var(--color-surface)] text-[var(--color-accent)] shadow-xs'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  )}
                >
                  <Type size={12} />
                  <span>Text &amp; Style</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('fonts')}
                  className={cn(
                    'flex items-center gap-1 px-2.5 py-1 rounded-[var(--radius-sm)] text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap',
                    rightTab === 'fonts'
                      ? 'bg-[var(--color-surface)] text-[var(--color-accent)] shadow-xs'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
                  )}
                >
                  <Sparkles size={12} />
                  <span>Detected Fonts ({detectedFonts.length})</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setRightOpen(false)}
                className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
                title="Collapse sidebar"
              >
                <PanelRightClose size={16} />
              </button>
            </div>

            {!activeSession ? (
              <div className="flex-1 flex items-center justify-center p-6 text-center text-xs text-[var(--color-text-muted)]">
                Import a PDF to inspect detected fonts, styles, and sizes or edit text blocks.
              </div>
            ) : rightTab === 'inspector' ? (
              <div className="flex-1 overflow-y-auto p-3.5 space-y-4 custom-scrollbar">
                {!selectedBlock ? (
                  <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--color-border)] bg-[var(--color-surface)] p-5 text-center space-y-2">
                    <Type size={20} className="mx-auto text-[var(--color-accent)]" />
                    <p className="text-xs font-medium text-[var(--color-text-primary)]">
                      Select any text on the PDF
                    </p>
                    <p className="text-[11px] text-[var(--color-text-muted)] leading-relaxed">
                      Click any text line to identify its exact font family, style, and size, or double-click directly on the page to edit inline.
                    </p>
                    <button
                      type="button"
                      onClick={() => setRightTab('fonts')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--color-accent-light)] text-[var(--color-accent)] text-[11px] font-medium cursor-pointer"
                    >
                      <Sparkles size={11} />
                      <span>View All Detected Fonts</span>
                    </button>
                  </div>
                ) : selectedBlock.isDeleted ? (
                  <div className="rounded-[var(--radius-md)] border border-red-300/60 bg-red-50/40 dark:bg-red-950/20 p-4 space-y-3 text-center">
                    <p className="text-xs font-medium text-[var(--color-text-primary)]">
                      Text block removed from page {selectedBlock.pageNumber}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                          isDeleted: false,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-md)] bg-[var(--color-accent)] text-white text-xs font-medium cursor-pointer"
                    >
                      <RotateCcw size={13} />
                      <span>Restore Original Text</span>
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Detected Typography Fingerprint Card */}
                    <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                          Identified PDF Font
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--color-bg-tertiary)] text-[var(--color-text-secondary)] uppercase">
                          {selectedBlock.detectedFontCategory}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 text-center">
                        <div className="p-1.5 rounded bg-[var(--color-bg-primary)] border border-[var(--color-border)]">
                          <div className="text-[10px] text-[var(--color-text-muted)]">Font Type</div>
                          <div className="text-[11px] font-semibold text-[var(--color-text-primary)] truncate" title={selectedBlock.detectedRawFont}>
                            {selectedBlock.detectedFontFamily}
                          </div>
                        </div>
                        <div className="p-1.5 rounded bg-[var(--color-bg-primary)] border border-[var(--color-border)]">
                          <div className="text-[10px] text-[var(--color-text-muted)]">Style</div>
                          <div className="text-[11px] font-semibold text-[var(--color-text-primary)]">
                            {selectedBlock.detectedBold && selectedBlock.detectedItalic
                              ? 'Bold Italic'
                              : selectedBlock.detectedBold
                                ? 'Bold'
                                : selectedBlock.detectedItalic
                                  ? 'Italic'
                                  : 'Regular'}
                          </div>
                        </div>
                        <div className="p-1.5 rounded bg-[var(--color-bg-primary)] border border-[var(--color-border)]">
                          <div className="text-[10px] text-[var(--color-text-muted)]">Size</div>
                          <div className="text-[11px] font-semibold tabular-nums text-[var(--color-text-primary)]">
                            {selectedBlock.detectedSize} pt
                          </div>
                        </div>
                      </div>

                      <div className="text-[10px] text-[var(--color-text-muted)] truncate">
                        Embedded PDF descriptor:{' '}
                        <code className="text-[var(--color-text-secondary)]">
                          {selectedBlock.detectedRawFont}
                        </code>
                      </div>
                    </div>

                    {/* Text Content Editor */}
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                        Text Content
                      </label>
                      <textarea
                        value={selectedBlock.text}
                        onChange={e =>
                          updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                            text: e.target.value,
                          })
                        }
                        rows={3}
                        className="w-full p-2.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] text-xs text-[var(--color-text-primary)] leading-relaxed outline-none focus:border-[var(--color-accent)] resize-y"
                      />
                    </div>

                    {/* Change Font Type, Style & Size */}
                    <div className="space-y-3 border-t border-[var(--color-border)] pt-3">
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                          Font Family
                        </label>
                        <select
                          value={selectedBlock.fontFamily}
                          onChange={e =>
                            updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                              fontFamily: e.target.value as EditorFontFamily,
                            })
                          }
                          className="w-full px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] text-xs text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)] cursor-pointer"
                        >
                          {EDITOR_FONT_FAMILIES.map(f => (
                            <option
                              key={f.value}
                              value={f.value}
                              style={{ fontFamily: getEditorFontCss(f.value) }}
                            >
                              {f.label} ({f.category})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                            Style
                          </label>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                                  bold: !selectedBlock.bold,
                                })
                              }
                              className={cn(
                                'flex-1 py-1.5 rounded-[var(--radius-sm)] border flex items-center justify-center cursor-pointer',
                                selectedBlock.bold
                                  ? 'bg-[var(--color-accent)] border-[var(--color-accent)] text-white'
                                  : 'bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-text-secondary)]'
                              )}
                              title="Bold"
                            >
                              <Bold size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                                  italic: !selectedBlock.italic,
                                })
                              }
                              className={cn(
                                'flex-1 py-1.5 rounded-[var(--radius-sm)] border flex items-center justify-center cursor-pointer',
                                selectedBlock.italic
                                  ? 'bg-[var(--color-accent)] border-[var(--color-accent)] text-white'
                                  : 'bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-text-secondary)]'
                              )}
                              title="Italic"
                            >
                              <Italic size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                                  underline: !selectedBlock.underline,
                                })
                              }
                              className={cn(
                                'flex-1 py-1.5 rounded-[var(--radius-sm)] border flex items-center justify-center cursor-pointer',
                                selectedBlock.underline
                                  ? 'bg-[var(--color-accent)] border-[var(--color-accent)] text-white'
                                  : 'bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-text-secondary)]'
                              )}
                              title="Underline"
                            >
                              <Underline size={13} />
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                            Size (pt)
                          </label>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                                  fontSize: Math.max(6, Number((selectedBlock.fontSize - 1).toFixed(1))),
                                })
                              }
                              className="p-1.5 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] cursor-pointer"
                            >
                              <Minus size={12} />
                            </button>
                            <input
                              type="number"
                              min={6}
                              max={96}
                              step={0.5}
                              value={selectedBlock.fontSize}
                              onChange={e => {
                                const val = Number(e.target.value);
                                if (val >= 6 && val <= 96) {
                                  updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                                    fontSize: val,
                                  });
                                }
                              }}
                              className="w-full px-1.5 py-1 text-center rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] text-xs tabular-nums text-[var(--color-text-primary)] outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                                  fontSize: Math.min(96, Number((selectedBlock.fontSize + 1).toFixed(1))),
                                })
                              }
                              className="p-1.5 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] cursor-pointer"
                            >
                              <Plus size={12} />
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Colors */}
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                          Text Color &amp; Background Patch
                        </label>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1">
                            {TEXT_COLORS.map(c => (
                              <button
                                key={c}
                                type="button"
                                onClick={() =>
                                  updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                                    color: c,
                                  })
                                }
                                className={cn(
                                  'w-5 h-5 rounded-full border cursor-pointer transition-transform hover:scale-110',
                                  selectedBlock.color.toLowerCase() === c
                                    ? 'ring-2 ring-offset-1 ring-[var(--color-accent)] border-white'
                                    : 'border-black/15'
                                )}
                                style={{ backgroundColor: c }}
                              />
                            ))}
                            <input
                              type="color"
                              value={selectedBlock.color}
                              onChange={e =>
                                updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                                  color: e.target.value,
                                })
                              }
                              className="w-5 h-5 p-0 border border-[var(--color-border)] rounded cursor-pointer"
                              title="Custom text color"
                            />
                          </div>

                          <div className="flex items-center gap-1" title="Background cover color behind edited text">
                            <span className="text-[10px] text-[var(--color-text-muted)]">Patch:</span>
                            <input
                              type="color"
                              value={selectedBlock.bgColor || '#ffffff'}
                              onChange={e =>
                                updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                                  bgColor: e.target.value,
                                })
                              }
                              className="w-5 h-5 p-0 border border-[var(--color-border)] rounded cursor-pointer"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Batch Apply & Block Actions */}
                    <div className="space-y-2 border-t border-[var(--color-border)] pt-3">
                      {!selectedBlock.isCustomAdded && (
                        <button
                          type="button"
                          onClick={() =>
                            applyStyleToMatchingBlocks(
                              {
                                fontFamily: selectedBlock.detectedFontFamily,
                                bold: selectedBlock.detectedBold,
                                italic: selectedBlock.detectedItalic,
                                size: selectedBlock.detectedSize,
                              },
                              {
                                fontFamily: selectedBlock.fontFamily,
                                bold: selectedBlock.bold,
                                italic: selectedBlock.italic,
                                fontSize: selectedBlock.fontSize,
                                color: selectedBlock.color,
                              },
                              'all'
                            )
                          }
                          className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-md)] bg-[var(--color-accent-light)] text-[var(--color-accent)] text-xs font-medium hover:brightness-95 cursor-pointer"
                        >
                          <Wand2 size={13} />
                          <span>Apply This Style to All Matching Font</span>
                        </button>
                      )}

                      <div className="flex items-center gap-2">
                        {!selectedBlock.isCustomAdded && selectedBlock.isModified && (
                          <button
                            type="button"
                            onClick={() =>
                              updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                                text: selectedBlock.originalText,
                                fontFamily: selectedBlock.detectedFontFamily,
                                bold: selectedBlock.detectedBold,
                                italic: selectedBlock.detectedItalic,
                                underline: false,
                                fontSize: selectedBlock.detectedSize,
                                color: selectedBlock.detectedColor,
                                isDeleted: false,
                              })
                            }
                            className="flex-1 flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--color-border)] text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
                          >
                            <RotateCcw size={12} />
                            <span>Reset Original</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            if (selectedBlock.isCustomAdded) {
                              commitBlocksUpdate(prev => ({
                                ...prev,
                                [selectedBlock.pageNumber]: (
                                  prev[selectedBlock.pageNumber] ?? []
                                ).filter(b => b.id !== selectedBlock.id),
                              }));
                              setSelectedBlockRef(null);
                            } else {
                              updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                                isDeleted: true,
                              });
                            }
                          }}
                          className="flex-1 flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--color-border)] text-xs text-[var(--color-error)] hover:bg-[var(--color-error-bg)] cursor-pointer"
                        >
                          <Trash2 size={12} />
                          <span>Delete Block</span>
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            ) : (
              /* Detected Fonts Tab: Overview + Batch Change Any Font Type/Style/Size */
              <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 custom-scrollbar">
                <p className="text-[11px] text-[var(--color-text-muted)] leading-relaxed">
                  Fonts identified across scanned pages. Click any group to batch-change its font type, style, size, or color everywhere in the PDF.
                </p>

                {detectedFonts.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[var(--color-text-muted)]">
                    No selectable text fonts found yet (scroll pages or check if PDF is scanned images).
                  </div>
                ) : (
                  detectedFonts.map(fontGroup => {
                    const isExpanded = expandedFontKey === fontGroup.key;
                    return (
                      <div
                        key={fontGroup.key}
                        className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div
                              className="text-xs font-semibold text-[var(--color-text-primary)] truncate"
                              style={{
                                fontFamily: getEditorFontCss(fontGroup.fontFamily),
                                fontWeight: fontGroup.bold ? 700 : 400,
                                fontStyle: fontGroup.italic ? 'italic' : 'normal',
                              }}
                            >
                              {fontGroup.fontFamily} · {fontGroup.bold ? 'Bold ' : ''}
                              {fontGroup.italic ? 'Italic ' : ''}
                              {!fontGroup.bold && !fontGroup.italic ? 'Regular ' : ''}·{' '}
                              {fontGroup.fontSize}pt
                            </div>
                            <div className="text-[10px] text-[var(--color-text-muted)] truncate mt-0.5">
                              {fontGroup.rawFont} · {fontGroup.count} block{fontGroup.count === 1 ? '' : 's'}
                            </div>
                            <div className="text-[11px] text-[var(--color-text-secondary)] truncate italic mt-1">
                              &ldquo;{fontGroup.sampleText}&rdquo;
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              if (isExpanded) {
                                setExpandedFontKey(null);
                              } else {
                                setExpandedFontKey(fontGroup.key);
                                setBatchFontFamily(fontGroup.fontFamily);
                                setBatchBold(fontGroup.bold);
                                setBatchItalic(fontGroup.italic);
                                setBatchSize(fontGroup.fontSize);
                              }
                            }}
                            className="px-2 py-1 rounded-[var(--radius-sm)] bg-[var(--color-accent-light)] text-[var(--color-accent)] text-[11px] font-medium shrink-0 cursor-pointer hover:brightness-95"
                          >
                            {isExpanded ? 'Close' : 'Change'}
                          </button>
                        </div>

                        {isExpanded && (
                          <div className="pt-2 border-t border-[var(--color-border)] space-y-2">
                            <select
                              value={batchFontFamily}
                              onChange={e => setBatchFontFamily(e.target.value as EditorFontFamily)}
                              className="w-full px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-xs text-[var(--color-text-primary)] outline-none cursor-pointer"
                            >
                              {EDITOR_FONT_FAMILIES.map(f => (
                                <option key={f.value} value={f.value}>
                                  {f.label} ({f.category})
                                </option>
                              ))}
                            </select>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setBatchBold(v => !v)}
                                className={cn(
                                  'px-2 py-1 rounded-[var(--radius-sm)] border text-xs cursor-pointer',
                                  batchBold
                                    ? 'bg-[var(--color-accent)] border-[var(--color-accent)] text-white'
                                    : 'border-[var(--color-border)] text-[var(--color-text-secondary)]'
                                )}
                              >
                                <Bold size={12} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setBatchItalic(v => !v)}
                                className={cn(
                                  'px-2 py-1 rounded-[var(--radius-sm)] border text-xs cursor-pointer',
                                  batchItalic
                                    ? 'bg-[var(--color-accent)] border-[var(--color-accent)] text-white'
                                    : 'border-[var(--color-border)] text-[var(--color-text-secondary)]'
                                )}
                              >
                                <Italic size={12} />
                              </button>
                              <input
                                type="number"
                                min={6}
                                max={96}
                                step={0.5}
                                value={batchSize}
                                onChange={e => {
                                  const v = Number(e.target.value);
                                  if (v >= 6 && v <= 96) setBatchSize(v);
                                }}
                                className="w-16 px-1.5 py-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-xs text-center tabular-nums outline-none"
                              />
                              <span className="text-[11px] text-[var(--color-text-muted)]">pt</span>
                              <input
                                type="color"
                                value={batchColor}
                                onChange={e => setBatchColor(e.target.value)}
                                className="w-6 h-6 p-0 border border-[var(--color-border)] rounded cursor-pointer ml-auto"
                                title="Target color"
                              />
                            </div>

                            <div className="flex items-center gap-1.5">
                              <select
                                value={batchScope}
                                onChange={e => setBatchScope(e.target.value as 'page' | 'all')}
                                className="px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-[11px] text-[var(--color-text-secondary)] outline-none cursor-pointer"
                              >
                                <option value="all">All Scanned Pages</option>
                                <option value="page">Page {currentPage} Only</option>
                              </select>
                              <button
                                type="button"
                                onClick={() =>
                                  applyStyleToMatchingBlocks(
                                    {
                                      fontFamily: fontGroup.fontFamily,
                                      bold: fontGroup.bold,
                                      italic: fontGroup.italic,
                                      size: fontGroup.fontSize,
                                    },
                                    {
                                      fontFamily: batchFontFamily,
                                      bold: batchBold,
                                      italic: batchItalic,
                                      fontSize: batchSize,
                                      color: batchColor,
                                    },
                                    batchScope
                                  )
                                }
                                className="flex-1 flex items-center justify-center gap-1 px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--color-accent)] text-white text-xs font-medium cursor-pointer hover:bg-[var(--color-accent-hover)]"
                              >
                                <Check size={12} />
                                <span>Apply</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </aside>
        ) : (
          <aside className="hidden md:flex flex-col items-center py-3 gap-2 w-11 border-l border-[var(--color-border)] bg-[var(--sidebar-bg)] shrink-0">
            <button
              type="button"
              onClick={() => setRightOpen(true)}
              className="w-8 h-8 rounded-[var(--radius-md)] flex items-center justify-center text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
              title="Expand Font & Text Inspector"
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
