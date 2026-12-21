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
  PdfEditorElement,
  PdfFormFieldType,
  PdfHeaderFooterConfig,
  PdfLinkType,
  PdfMetadataConfig,
  PdfSavedSignature,
  PdfShapeKind,
  PdfTextBlock,
  PdfWatermarkConfig,
} from '@/shared/types/pdf-edit';
import { cn, generateId } from '@/shared/utils';
import {
  ArrowLeft,
  Upload,
  Type,
  Plus,
  Minus,
  Bold,
  Italic,
  Underline,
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
  MousePointer,
  Link2,
  ImagePlus,
  Stamp,
  PenTool,
  Eraser,
  ShieldAlert,
  Shapes,
  Highlighter,
  Strikethrough,
  MessageSquare,
  Pencil,
  CheckSquare,
  Search,
  LayoutGrid,
  Wrench,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  EDITOR_FONT_FAMILIES,
  extractPageTextAndAnnotations,
  summarizeDetectedFonts,
  getEditorFontCss,
} from './pdfFontDetector';
import {
  createStampDataUrl,
  exportEditedPdfWithPdfLib,
} from './pdfTools';
import { PdfEditPageCanvas, type PdfEditorMode } from './PdfEditPageCanvas';
import { PdfSignatureModal } from './PdfSignatureModal';
import { PdfOrganizeAndToolsModal } from './PdfOrganizeAndToolsModal';

const COLORS = ['#111827', '#1d4ed8', '#dc2626', '#15803d', '#7c3aed', '#f59e0b', '#facc15'];
const STAMP_PRESETS = ['APPROVED', 'CONFIDENTIAL', 'DRAFT', 'REVIEWED', 'VERIFIED', 'FINAL'];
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

interface EditorSnapshot {
  blocksByPage: Record<number, PdfTextBlock[]>;
  elementsByPage: Record<number, PdfEditorElement[]>;
}

function checkBlockModified(b: PdfTextBlock): boolean {
  if (b.isCustomAdded || b.isDeleted) return true;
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

  // Active Sejda-style Editing Tool Mode & Subtools
  const [activeMode, setActiveMode] = useState<PdfEditorMode>('select');
  const [activeShapeKind, setActiveShapeKind] = useState<PdfShapeKind>('rect');
  const [activeFormKind, setActiveFormKind] = useState<PdfFormFieldType>('text');
  const [drawColor, setDrawColor] = useState('#1d4ed8');
  const [strokeWidth, setStrokeWidth] = useState(2);
  const [stampMenuOpen, setStampMenuOpen] = useState(false);

  // Modals & Find/Replace
  const [signModalOpen, setSignModalOpen] = useState(false);
  const [toolsModalOpen, setToolsModalOpen] = useState(false);
  const [toolsModalTab, setToolsModalTab] = useState<'organize' | 'utilities' | 'convert'>(
    'organize'
  );
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceValue, setReplaceValue] = useState('');
  const [findMatchCase, setFindMatchCase] = useState(false);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  // Utilities & export options
  const [flattenForms, setFlattenForms] = useState(false);
  const [removeExistingAnnots, setRemoveExistingAnnots] = useState(false);
  const [grayscaleExport, setGrayscaleExport] = useState(false);

  // Selection & Inline editing
  const [selectedItem, setSelectedItem] = useState<{
    kind: 'block' | 'element';
    id: string;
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

  // PDF doc + sizes + lazy viewport tracking
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [defaultPageSize, setDefaultPageSize] = useState<{ width: number; height: number }>(
    DEFAULT_BASE_SIZE
  );
  const [pageSizes, setPageSizes] = useState<Record<number, { width: number; height: number }>>({});
  const [nearPages, setNearPages] = useState<Set<number>>(() => new Set([1, 2]));
  const [extractingPages, setExtractingPages] = useState<Set<number>>(() => new Set());

  // Undo / Redo & optimistic document maps
  const [undoStack, setUndoStack] = useState<EditorSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<EditorSnapshot[]>([]);
  const [optimisticBySession, setOptimisticBySession] = useState<Record<string, EditorSnapshot>>(
    {}
  );
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);

  const viewportRef = useRef<HTMLElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const insertImageInputRef = useRef<HTMLInputElement>(null);
  const stampMenuRef = useRef<HTMLDivElement>(null);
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
  const snapshotRef = useRef<EditorSnapshot>({ blocksByPage: {}, elementsByPage: {} });

  const activeSession: PdfEditSession | null =
    sessions?.find(s => s.id === selectedSessionId) ?? sessions?.[0] ?? null;
  const activeSessionId = activeSession?.id ?? null;

  const activeSnapshot: EditorSnapshot = useMemo(() => {
    if (!activeSessionId) return { blocksByPage: {}, elementsByPage: {} };
    return (
      optimisticBySession[activeSessionId] ?? {
        blocksByPage: activeSession?.blocksByPage ?? {},
        elementsByPage: activeSession?.elementsByPage ?? {},
      }
    );
  }, [
    activeSessionId,
    optimisticBySession,
    activeSession?.blocksByPage,
    activeSession?.elementsByPage,
  ]);

  const activeBlocksByPage = activeSnapshot.blocksByPage;
  const activeElementsByPage = activeSnapshot.elementsByPage;

  useEffect(() => {
    snapshotRef.current = activeSnapshot;
  }, [activeSnapshot]);

  useEffect(() => {
    if (sessions && sessions.length > 0 && !selectedSessionId) {
      queueMicrotask(() => setSelectedSessionId(sessions[0].id));
    }
  }, [sessions, selectedSessionId]);

  useEffect(() => {
    activePdfDataRef.current = activeSession?.pdfData ?? null;
  }, [activeSessionId, activeSession?.pdfData]);

  useEffect(() => {
    if (!stampMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (stampMenuRef.current && !stampMenuRef.current.contains(e.target as Node)) {
        setStampMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [stampMenuOpen]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  const commitSnapshotUpdate = useCallback(
    (
      updater: (prev: EditorSnapshot) => EditorSnapshot,
      options?: { pushUndo?: boolean; immediate?: boolean }
    ) => {
      if (!activeSessionId) return;
      const prevSnap = snapshotRef.current;
      const nextSnap = updater(prevSnap);
      snapshotRef.current = nextSnap;

      if (options?.pushUndo !== false) {
        setUndoStack(s => [...s.slice(-39), prevSnap]);
        setRedoStack([]);
      }

      setOptimisticBySession(prev => ({
        ...prev,
        [activeSessionId]: nextSnap,
      }));

      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      const persist = () => {
        void updatePdfEditSession(activeSessionId, {
          blocksByPage: nextSnap.blocksByPage,
          elementsByPage: nextSnap.elementsByPage,
        }).then(() => setLastSavedAt(Date.now()));
      };

      if (options?.immediate) {
        persist();
      } else {
        saveTimerRef.current = setTimeout(persist, 260);
      }
    },
    [activeSessionId]
  );

  // Keyboard shortcuts (Ctrl+F Find, Ctrl+Z Undo, Ctrl+Y Redo, Escape Select mode)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFindOpen(true);
      } else if (e.key === 'Escape') {
        setEditingBlockId(null);
        setActiveMode('select');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Load PDF document on session change
  useEffect(() => {
    if (!activeSessionId) {
      queueMicrotask(() => {
        pdfDocRef.current = null;
        loadedDocSessionIdRef.current = null;
        extractingPagesRef.current.clear();
        setPdfDoc(null);
        setPageSizes({});
        setSelectedItem(null);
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
        setSelectedItem(null);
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

  // Progressive extraction of fonts, text blocks, existing links & form widgets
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
        if (snapshotRef.current.blocksByPage[pageNum]) continue;
        if (extractingPagesRef.current.has(pageNum)) continue;

        extractingPagesRef.current.add(pageNum);
        setExtractingPages(prev => new Set(prev).add(pageNum));

        try {
          const page = await pdfDoc.getPage(pageNum);
          if (cancelled) return;
          const result = await extractPageTextAndAnnotations(page, pageNum);
          if (cancelled) return;

          setPageSizes(prev => ({
            ...prev,
            [pageNum]: { width: result.pageWidth, height: result.pageHeight },
          }));

          commitSnapshotUpdate(
            prev => {
              if (prev.blocksByPage[pageNum]) return prev;
              const existingEls = prev.elementsByPage[pageNum] ?? [];
              return {
                blocksByPage: { ...prev.blocksByPage, [pageNum]: result.blocks },
                elementsByPage: {
                  ...prev.elementsByPage,
                  [pageNum]:
                    existingEls.length > 0 ? existingEls : result.detectedElements,
                },
              };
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
  }, [pdfDoc, activeSessionId, nearPages, currentPage, commitSnapshotUpdate]);

  // IntersectionObserver for smooth lazy page virtualization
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
      if (observerRef.current) observerRef.current.observe(el);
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
      if (bestPage !== currentPage) setCurrentPage(bestPage);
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
      const res1 = await extractPageTextAndAnnotations(p1, 1);

      const session = await createPdfEditSession(file.name, buffer, doc.numPages, {
        1: res1.blocks,
      });
      if (res1.detectedElements.length > 0) {
        await updatePdfEditSession(session.id, {
          elementsByPage: { 1: res1.detectedElements },
        });
      }

      pdfDocRef.current = doc;
      loadedDocSessionIdRef.current = session.id;
      activePdfDataRef.current = buffer;
      setSelectedSessionId(session.id);
      setCurrentPage(1);
      toast.success(
        `Imported "${file.name}" (${doc.numPages} pages, ${res1.blocks.length} text blocks identified on page 1)`,
        { id: toastId }
      );
    } catch (err) {
      console.error('PDF Editor import failed:', err);
      toast.error('Failed to read PDF file', { id: toastId });
    }
  };

  // Block & Element Mutation Callbacks
  const handleSelectBlock = useCallback((blockId: string | null, pageNumber: number) => {
    setCurrentPage(pageNumber);
    setSelectedItem(blockId ? { kind: 'block', id: blockId, pageNumber } : null);
    if (!blockId) setEditingBlockId(null);
  }, []);

  const handleStartInlineEdit = useCallback((blockId: string, pageNumber: number) => {
    setCurrentPage(pageNumber);
    setSelectedItem({ kind: 'block', id: blockId, pageNumber });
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
      commitSnapshotUpdate(
        prev => {
          const list = prev.blocksByPage[pageNumber] ?? [];
          const nextList = list.map(b => {
            if (b.id !== blockId) return b;
            const merged = { ...b, ...patch };
            return { ...merged, isModified: checkBlockModified(merged) };
          });
          return {
            ...prev,
            blocksByPage: { ...prev.blocksByPage, [pageNumber]: nextList },
          };
        },
        options
      );
    },
    [commitSnapshotUpdate]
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

  const handleAddTextAtPoint = useCallback(
    (pageNumber: number, x: number, y: number) => {
      const newBlock: PdfTextBlock = {
        id: generateId(),
        pageNumber,
        x,
        y,
        width: 140,
        height: 22,
        baselineY: y + 14,
        originalText: '',
        detectedRawFont: 'Custom Text',
        detectedFontFamily: 'Helvetica',
        detectedFontCategory: 'sans-serif',
        detectedBold: false,
        detectedItalic: false,
        detectedSize: 14,
        detectedColor: '#111827',
        text: 'Type here...',
        fontFamily: 'Helvetica',
        bold: false,
        italic: false,
        underline: false,
        fontSize: 14,
        color: drawColor,
        bgColor: '#ffffff',
        isCustomAdded: true,
        isModified: true,
      };
      commitSnapshotUpdate(prev => ({
        ...prev,
        blocksByPage: {
          ...prev.blocksByPage,
          [pageNumber]: [...(prev.blocksByPage[pageNumber] ?? []), newBlock],
        },
      }));
      setSelectedItem({ kind: 'block', id: newBlock.id, pageNumber });
      setEditingBlockId(newBlock.id);
      setActiveMode('select');
      setRightTab('inspector');
      setRightOpen(true);
    },
    [commitSnapshotUpdate, drawColor]
  );

  const handleSelectElement = useCallback((elementId: string | null, pageNumber: number) => {
    setCurrentPage(pageNumber);
    setEditingBlockId(null);
    setSelectedItem(elementId ? { kind: 'element', id: elementId, pageNumber } : null);
    if (elementId) {
      setRightTab('inspector');
      setRightOpen(true);
    }
  }, []);

  const handleAddElement = useCallback(
    (pageNumber: number, element: PdfEditorElement) => {
      commitSnapshotUpdate(prev => ({
        ...prev,
        elementsByPage: {
          ...prev.elementsByPage,
          [pageNumber]: [...(prev.elementsByPage[pageNumber] ?? []), element],
        },
      }));
      setSelectedItem({ kind: 'element', id: element.id, pageNumber });
      if (element.kind === 'link' || element.kind === 'form' || (element.kind === 'annotation' && element.annotType === 'comment')) {
        setActiveMode('select');
        setRightTab('inspector');
        setRightOpen(true);
      }
    },
    [commitSnapshotUpdate]
  );

  const handleUpdateElement = useCallback(
    (pageNumber: number, elementId: string, patch: Partial<PdfEditorElement>) => {
      commitSnapshotUpdate(
        prev => {
          const list = prev.elementsByPage[pageNumber] ?? [];
          return {
            ...prev,
            elementsByPage: {
              ...prev.elementsByPage,
              [pageNumber]: list.map(e =>
                e.id === elementId ? ({ ...e, ...patch } as PdfEditorElement) : e
              ),
            },
          };
        },
        { pushUndo: false }
      );
    },
    [commitSnapshotUpdate]
  );

  const handleDeleteElement = (pageNumber: number, elementId: string) => {
    commitSnapshotUpdate(prev => ({
      ...prev,
      elementsByPage: {
        ...prev.elementsByPage,
        [pageNumber]: (prev.elementsByPage[pageNumber] ?? []).filter(e => e.id !== elementId),
      },
    }));
    setSelectedItem(null);
  };

  // Image / Stamp / Signature helpers
  const handleInsertImageFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const base = pageSizes[currentPage] ?? defaultPageSize;
        const maxW = Math.min(220, base.width * 0.4);
        const ratio = Math.min(1, maxW / img.width);
        const w = Math.round(img.width * ratio);
        const h = Math.round(img.height * ratio);
        handleAddElement(currentPage, {
          id: generateId(),
          kind: 'image',
          pageNumber: currentPage,
          x: Math.round((base.width - w) / 2),
          y: Math.round(base.height * 0.25),
          width: w,
          height: h,
          src: String(reader.result),
          label: file.name,
          opacity: 1,
        });
        setActiveMode('select');
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleInsertStamp = (label: string, color = '#dc2626') => {
    const src = createStampDataUrl(label, color, true);
    if (!src) return;
    const base = pageSizes[currentPage] ?? defaultPageSize;
    handleAddElement(currentPage, {
      id: generateId(),
      kind: 'stamp',
      pageNumber: currentPage,
      x: Math.round(base.width * 0.34),
      y: Math.round(base.height * 0.2),
      width: 170,
      height: 58,
      src,
      label,
      opacity: 0.92,
    });
    setStampMenuOpen(false);
    setActiveMode('select');
  };

  const handleInsertSignature = (dataUrl: string, name: string) => {
    const base = pageSizes[currentPage] ?? defaultPageSize;
    handleAddElement(currentPage, {
      id: generateId(),
      kind: 'signature',
      pageNumber: currentPage,
      x: Math.round(base.width * 0.32),
      y: Math.round(base.height * 0.55),
      width: 180,
      height: 62,
      src: dataUrl,
      label: name,
      opacity: 1,
    });
    setActiveMode('select');
  };

  // Undo / Redo
  const handleUndo = () => {
    if (!activeSessionId || undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack(s => s.slice(0, -1));
    setRedoStack(r => [...r, snapshotRef.current]);
    snapshotRef.current = previous;
    setOptimisticBySession(prev => ({ ...prev, [activeSessionId]: previous }));
    void updatePdfEditSession(activeSessionId, {
      blocksByPage: previous.blocksByPage,
      elementsByPage: previous.elementsByPage,
    });
  };

  const handleRedo = () => {
    if (!activeSessionId || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack(r => r.slice(0, -1));
    setUndoStack(u => [...u, snapshotRef.current]);
    snapshotRef.current = next;
    setOptimisticBySession(prev => ({ ...prev, [activeSessionId]: next }));
    void updatePdfEditSession(activeSessionId, {
      blocksByPage: next.blocksByPage,
      elementsByPage: next.elementsByPage,
    });
  };

  // Derived selection & summaries
  const selectedBlock: PdfTextBlock | null = useMemo(() => {
    if (!selectedItem || selectedItem.kind !== 'block') return null;
    return (
      (activeBlocksByPage[selectedItem.pageNumber] ?? []).find(b => b.id === selectedItem.id) ??
      null
    );
  }, [selectedItem, activeBlocksByPage]);

  const selectedElement: PdfEditorElement | null = useMemo(() => {
    if (!selectedItem || selectedItem.kind !== 'element') return null;
    return (
      (activeElementsByPage[selectedItem.pageNumber] ?? []).find(
        e => e.id === selectedItem.id
      ) ?? null
    );
  }, [selectedItem, activeElementsByPage]);

  const allBlocks = useMemo(() => Object.values(activeBlocksByPage).flat(), [activeBlocksByPage]);
  const detectedFonts: DetectedFontSummary[] = useMemo(
    () => summarizeDetectedFonts(allBlocks),
    [allBlocks]
  );

  // Find & Replace matching
  const findMatches = useMemo(() => {
    const q = findMatchCase ? findQuery : findQuery.toLowerCase();
    if (!q.trim()) return [];
    return allBlocks.filter(b => {
      if (b.isDeleted) return false;
      const hay = findMatchCase ? b.text : b.text.toLowerCase();
      return hay.includes(q);
    });
  }, [allBlocks, findQuery, findMatchCase]);

  const jumpToMatch = (idx: number) => {
    if (findMatches.length === 0) return;
    const wrapped = (idx + findMatches.length) % findMatches.length;
    setActiveMatchIdx(wrapped);
    const target = findMatches[wrapped];
    scrollToPage(target.pageNumber);
    setSelectedItem({ kind: 'block', id: target.id, pageNumber: target.pageNumber });
  };

  const replaceCurrentMatch = () => {
    if (findMatches.length === 0 || !findQuery) return;
    const target = findMatches[activeMatchIdx % findMatches.length];
    const regex = new RegExp(
      findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      findMatchCase ? 'g' : 'gi'
    );
    const nextText = target.text.replace(regex, replaceValue);
    updateSingleBlock(target.id, target.pageNumber, { text: nextText });
    toast.success('Replaced match');
  };

  const replaceAllMatches = () => {
    if (findMatches.length === 0 || !findQuery) return;
    const regex = new RegExp(
      findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      findMatchCase ? 'g' : 'gi'
    );
    let count = 0;
    commitSnapshotUpdate(prev => {
      const nextBlocks: Record<number, PdfTextBlock[]> = { ...prev.blocksByPage };
      for (const [pStr, list] of Object.entries(prev.blocksByPage)) {
        const pNum = Number(pStr);
        nextBlocks[pNum] = list.map(b => {
          if (b.isDeleted) return b;
          const replaced = b.text.replace(regex, replaceValue);
          if (replaced === b.text) return b;
          count += 1;
          const merged = { ...b, text: replaced };
          return { ...merged, isModified: checkBlockModified(merged) };
        });
      }
      return { ...prev, blocksByPage: nextBlocks };
    });
    toast.success(`Replaced text across ${count} block${count === 1 ? '' : 's'}`);
  };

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
    commitSnapshotUpdate(prev => {
      const nextBlocks: Record<number, PdfTextBlock[]> = { ...prev.blocksByPage };
      const pageKeys =
        scope === 'page' ? [currentPage] : Object.keys(prev.blocksByPage).map(Number);

      for (const pNum of pageKeys) {
        const list = prev.blocksByPage[pNum];
        if (!list) continue;
        nextBlocks[pNum] = list.map(b => {
          if (b.isCustomAdded || b.isDeleted) return b;
          const sameSize =
            Math.abs(Math.round(b.detectedSize * 2) / 2 - Math.round(sourceDetected.size * 2) / 2) <
            0.1;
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
      return { ...prev, blocksByPage: nextBlocks };
    });

    if (changedCount > 0) {
      toast.success(
        `Updated ${changedCount} matching text block${changedCount === 1 ? '' : 's'} to ${targetStyle.fontFamily} ${targetStyle.fontSize}pt`
      );
    } else {
      toast.info('No matching blocks found in selected scope');
    }
  };

  const handleExportPdf = async () => {
    if (!activeSession) return;
    setExporting(true);
    const toastId = toast.loading('Building edited vector PDF…');
    try {
      await exportEditedPdfWithPdfLib({
        pdfData: activeSession.pdfData,
        pdfJsDoc: pdfDoc,
        fileName: activeSession.fileName,
        blocksByPage: activeBlocksByPage,
        elementsByPage: activeElementsByPage,
        watermark: activeSession.watermark,
        headerFooter: activeSession.headerFooter,
        metadata: activeSession.metadata,
        flattenForms,
        removeExistingAnnots,
        grayscale: grayscaleExport,
      });
      toast.success('Downloaded edited PDF', { id: toastId });
    } catch (err) {
      console.error('Export edited PDF failed:', err);
      toast.error('Failed to export edited PDF', { id: toastId });
    } finally {
      setExporting(false);
    }
  };

  const handleReplacePdfBuffer = async (
    nextBuffer: ArrayBuffer,
    nextTotalPages: number,
    nextName?: string
  ) => {
    if (!activeSession) {
      const created = await createPdfEditSession(
        nextName || 'new-document.pdf',
        nextBuffer,
        nextTotalPages,
        {}
      );
      loadedDocSessionIdRef.current = null;
      setSelectedSessionId(created.id);
      setCurrentPage(1);
      return;
    }

    await updatePdfEditSession(activeSession.id, {
      ...(nextName ? { fileName: nextName } : {}),
      pdfData: nextBuffer,
      totalPages: nextTotalPages,
      blocksByPage: {},
      elementsByPage: {},
    });
    extractingPagesRef.current.clear();
    loadedDocSessionIdRef.current = null;
    setOptimisticBySession(prev => {
      const copy = { ...prev };
      delete copy[activeSession.id];
      return copy;
    });
    setCurrentPage(1);
    setSelectedItem(null);

    // Reload PDF.js document
    const pdfjsLib = await import('pdfjs-dist');
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
    const nextDoc = await pdfjsLib.getDocument({ data: nextBuffer.slice(0) }).promise;
    pdfDocRef.current = nextDoc;
    loadedDocSessionIdRef.current = activeSession.id;
    setPdfDoc(nextDoc);
  };

  const defaultWatermark: PdfWatermarkConfig = activeSession?.watermark ?? {
    enabled: false,
    text: 'CONFIDENTIAL',
    color: '#64748b',
    fontSize: 48,
    opacity: 0.22,
    rotation: -35,
  };
  const defaultHeaderFooter: PdfHeaderFooterConfig = activeSession?.headerFooter ?? {
    enabled: false,
    headerText: '',
    footerText: '',
    includePageNumbers: true,
    batesPrefix: '',
    batesStart: 1,
    fontSize: 10,
    color: '#475569',
  };
  const defaultMetadata: PdfMetadataConfig = activeSession?.metadata ?? {
    title: activeSession?.fileName.replace(/\.pdf$/i, '') ?? '',
    author: '',
    subject: '',
    keywords: '',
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
      {/* Top Header */}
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
          <div className="hidden sm:flex items-center gap-1.5">
            <span className="text-sm font-semibold text-[var(--color-text-primary)]">
              PDF Editor
            </span>
            {lastSavedAt && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                Auto-saved
              </span>
            )}
          </div>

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
                className="text-xs px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-[var(--color-text-primary)] max-w-[140px] truncate outline-none cursor-pointer"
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
                      void deletePdfEditSession(activeSession.id);
                      setSelectedSessionId(null);
                    }
                  }}
                  className="p-1 rounded text-[var(--color-text-muted)] hover:text-[var(--color-error)] cursor-pointer"
                  title="Remove PDF"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Center Page & Zoom Controls */}
        {activeSession && (
          <div className="hidden lg:flex items-center gap-2">
            <div className="flex items-center gap-1 bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded-[var(--radius-md)] px-1 py-0.5">
              <button
                type="button"
                onClick={() => scrollToPage(currentPage - 1)}
                disabled={currentPage <= 1}
                className="p-1 rounded hover:bg-[var(--color-surface)] disabled:opacity-35 cursor-pointer"
              >
                <ChevronLeft size={14} />
              </button>
              <div className="flex items-center gap-1 px-1 text-xs tabular-nums">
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
                    if (editingPageInput !== null && n >= 1 && n !== currentPage) scrollToPage(n);
                    setEditingPageInput(null);
                  }}
                  className="w-7 text-center bg-transparent outline-none font-medium"
                />
                <span className="text-[var(--color-text-muted)]">/ {totalPages}</span>
              </div>
              <button
                type="button"
                onClick={() => scrollToPage(currentPage + 1)}
                disabled={currentPage >= totalPages}
                className="p-1 rounded hover:bg-[var(--color-surface)] disabled:opacity-35 cursor-pointer"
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
              >
                <ZoomOut size={14} />
              </button>
              <span className="text-xs px-1 tabular-nums font-medium min-w-[40px] text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => applyZoom(zoom + 0.15)}
                disabled={zoom >= MAX_ZOOM}
                className="p-1 rounded hover:bg-[var(--color-surface)] disabled:opacity-35 cursor-pointer"
              >
                <ZoomIn size={14} />
              </button>
              <button
                type="button"
                onClick={handleFitWidth}
                className="p-1 rounded hover:bg-[var(--color-surface)] cursor-pointer"
                title="Fit width"
              >
                <Maximize2 size={13} />
              </button>
            </div>
          </div>
        )}

        {/* Right Header Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {activeSession && (
            <>
              <button
                type="button"
                onClick={() => {
                  setToolsModalTab('organize');
                  setToolsModalOpen(true);
                }}
                className="flex items-center gap-1 px-2 py-1.5 rounded-[var(--radius-md)] border border-[var(--color-border)] text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
                title="Organize, Merge, Split, Rotate & Extract Pages"
              >
                <LayoutGrid size={13} />
                <span className="hidden md:inline">Organize</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setToolsModalTab('utilities');
                  setToolsModalOpen(true);
                }}
                className="flex items-center gap-1 px-2 py-1.5 rounded-[var(--radius-md)] border border-[var(--color-border)] text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
                title="Watermark, Bates, Metadata, Convert & Export"
              >
                <Wrench size={13} />
                <span className="hidden md:inline">Tools &amp; Convert</span>
              </button>

              <button
                type="button"
                onClick={() => void handleExportPdf()}
                disabled={exporting}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[var(--radius-md)] bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
                title="Apply changes & download edited PDF"
              >
                <Download size={13} />
                <span className="hidden sm:inline">Apply &amp; Download</span>
              </button>
            </>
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
            title="Toggle Inspector Sidebar"
          >
            {rightOpen ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}
          </button>
        </div>
      </header>

      {/* Full Sejda-Style Editing Mode Toolbar */}
      {activeSession && (
        <div className="flex items-center justify-center gap-1 px-3 py-1.5 border-b border-[var(--color-border)] bg-[var(--color-surface)] flex-wrap shrink-0">
          {/* Text & Selection */}
          <button
            type="button"
            onClick={() => setActiveMode('select')}
            className={cn(
              'flex items-center gap-1 px-2 py-1 rounded-[var(--radius-sm)] text-xs cursor-pointer',
              activeMode === 'select'
                ? 'bg-[var(--color-accent)] text-white'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Select & edit existing PDF text or move items"
          >
            <MousePointer size={13} />
            <span className="hidden xl:inline">Edit Text</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveMode('addText')}
            className={cn(
              'flex items-center gap-1 px-2 py-1 rounded-[var(--radius-sm)] text-xs cursor-pointer',
              activeMode === 'addText'
                ? 'bg-[var(--color-accent)] text-white'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Click anywhere on PDF to add new text"
          >
            <Type size={13} />
            <span className="hidden xl:inline">Add Text</span>
          </button>

          <button
            type="button"
            onClick={() => setFindOpen(v => !v)}
            className={cn(
              'flex items-center gap-1 px-2 py-1 rounded-[var(--radius-sm)] text-xs cursor-pointer',
              findOpen
                ? 'bg-[var(--color-accent-light)] text-[var(--color-accent)]'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Find & Replace text (Ctrl+F)"
          >
            <Search size={13} />
            <span className="hidden xl:inline">Find</span>
          </button>

          <div className="w-px h-4 bg-[var(--color-border)] mx-0.5" />

          {/* Links */}
          <button
            type="button"
            onClick={() => setActiveMode('link')}
            className={cn(
              'flex items-center gap-1 px-2 py-1 rounded-[var(--radius-sm)] text-xs cursor-pointer',
              activeMode === 'link'
                ? 'bg-[var(--color-accent)] text-white'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Drag on PDF to create clickable link (URL, Email, Phone, or Page)"
          >
            <Link2 size={13} />
            <span className="hidden xl:inline">Links</span>
          </button>

          {/* Forms */}
          <div className="flex items-center rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg-primary)]">
            <button
              type="button"
              onClick={() => setActiveMode('form')}
              className={cn(
                'flex items-center gap-1 px-2 py-1 text-xs cursor-pointer rounded-l-[var(--radius-sm)]',
                activeMode === 'form'
                  ? 'bg-[var(--color-accent)] text-white'
                  : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
              )}
              title="Drag on PDF to insert fillable form field"
            >
              <CheckSquare size={13} />
              <span className="hidden lg:inline">Forms</span>
            </button>
            <select
              value={activeFormKind}
              onChange={e => {
                setActiveFormKind(e.target.value as PdfFormFieldType);
                setActiveMode('form');
              }}
              className="text-[11px] px-1 py-1 bg-transparent text-[var(--color-text-primary)] outline-none cursor-pointer"
              title="Choose PDF Form Field Type"
            >
              <option value="text">Text Field</option>
              <option value="multiline">Multiline</option>
              <option value="dropdown">Dropdown</option>
              <option value="checkbox">Checkbox</option>
              <option value="radio">Radio</option>
              <option value="signature">Signature Box</option>
            </select>
          </div>

          <div className="w-px h-4 bg-[var(--color-border)] mx-0.5" />

          {/* Images, Stamps, Sign */}
          <button
            type="button"
            onClick={() => insertImageInputRef.current?.click()}
            className="flex items-center gap-1 px-2 py-1 rounded-[var(--radius-sm)] text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
            title="Insert PNG or JPG image"
          >
            <ImagePlus size={13} />
            <span className="hidden xl:inline">Image</span>
          </button>

          <div ref={stampMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setStampMenuOpen(v => !v)}
              className="flex items-center gap-1 px-2 py-1 rounded-[var(--radius-sm)] text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
              title="Insert Stamp"
            >
              <Stamp size={13} />
              <span className="hidden xl:inline">Stamp</span>
            </button>
            {stampMenuOpen && (
              <div className="absolute left-0 mt-1 w-44 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface-raised)] shadow-lg p-1.5 z-50 space-y-1">
                {STAMP_PRESETS.map(st => (
                  <button
                    key={st}
                    type="button"
                    onClick={() =>
                      handleInsertStamp(
                        st,
                        st === 'APPROVED' || st === 'VERIFIED' ? '#15803d' : '#dc2626'
                      )
                    }
                    className="w-full text-left px-2 py-1 rounded text-xs font-semibold hover:bg-[var(--color-bg-hover)] cursor-pointer"
                    style={{
                      color: st === 'APPROVED' || st === 'VERIFIED' ? '#15803d' : '#dc2626',
                    }}
                  >
                    {st}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSignModalOpen(true)}
            className="flex items-center gap-1 px-2 py-1 rounded-[var(--radius-sm)] text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
            title="Sign PDF (Draw, Type, Upload, Camera)"
          >
            <PenTool size={13} />
            <span className="hidden xl:inline">Sign</span>
          </button>

          <div className="w-px h-4 bg-[var(--color-border)] mx-0.5" />

          {/* Whiteout, Redact, Shapes & Annotations */}
          <button
            type="button"
            onClick={() => setActiveMode('whiteout')}
            className={cn(
              'flex items-center gap-1 px-2 py-1 rounded-[var(--radius-sm)] text-xs cursor-pointer',
              activeMode === 'whiteout'
                ? 'bg-[var(--color-accent)] text-white'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Whiteout area"
          >
            <Eraser size={13} />
            <span className="hidden xl:inline">Whiteout</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveMode('redact')}
            className={cn(
              'flex items-center gap-1 px-2 py-1 rounded-[var(--radius-sm)] text-xs cursor-pointer',
              activeMode === 'redact'
                ? 'bg-slate-900 text-white'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Black-box Redact sensitive info"
          >
            <ShieldAlert size={13} />
            <span className="hidden xl:inline">Redact</span>
          </button>

          <div className="flex items-center rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-bg-primary)]">
            <button
              type="button"
              onClick={() => setActiveMode('shape')}
              className={cn(
                'flex items-center gap-1 px-2 py-1 text-xs cursor-pointer rounded-l-[var(--radius-sm)]',
                activeMode === 'shape'
                  ? 'bg-[var(--color-accent)] text-white'
                  : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
              )}
              title="Draw vector shape"
            >
              <Shapes size={13} />
            </button>
            <select
              value={activeShapeKind}
              onChange={e => {
                setActiveShapeKind(e.target.value as PdfShapeKind);
                setActiveMode('shape');
              }}
              className="text-[11px] px-1 py-1 bg-transparent text-[var(--color-text-primary)] outline-none cursor-pointer"
              title="Shape Type"
            >
              <option value="rect">Rectangle</option>
              <option value="ellipse">Ellipse</option>
              <option value="line">Line</option>
              <option value="arrow">Arrow</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => setActiveMode('highlight')}
            className={cn(
              'p-1.5 rounded-[var(--radius-sm)] text-xs cursor-pointer',
              activeMode === 'highlight'
                ? 'bg-amber-400 text-slate-900'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Highlight"
          >
            <Highlighter size={13} />
          </button>
          <button
            type="button"
            onClick={() => setActiveMode('underline')}
            className={cn(
              'p-1.5 rounded-[var(--radius-sm)] text-xs cursor-pointer',
              activeMode === 'underline'
                ? 'bg-[var(--color-accent)] text-white'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Underline Annotation"
          >
            <Underline size={13} />
          </button>
          <button
            type="button"
            onClick={() => setActiveMode('strikeout')}
            className={cn(
              'p-1.5 rounded-[var(--radius-sm)] text-xs cursor-pointer',
              activeMode === 'strikeout'
                ? 'bg-[var(--color-accent)] text-white'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Strikeout Annotation"
          >
            <Strikethrough size={13} />
          </button>
          <button
            type="button"
            onClick={() => setActiveMode('freehand')}
            className={cn(
              'p-1.5 rounded-[var(--radius-sm)] text-xs cursor-pointer',
              activeMode === 'freehand'
                ? 'bg-[var(--color-accent)] text-white'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Freehand Draw"
          >
            <Pencil size={13} />
          </button>
          <button
            type="button"
            onClick={() => setActiveMode('comment')}
            className={cn(
              'p-1.5 rounded-[var(--radius-sm)] text-xs cursor-pointer',
              activeMode === 'comment'
                ? 'bg-amber-500 text-white'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Add Comment Pin"
          >
            <MessageSquare size={13} />
          </button>

          <input
            type="color"
            value={drawColor}
            onChange={e => setDrawColor(e.target.value)}
            className="w-5 h-5 p-0 border border-[var(--color-border)] rounded cursor-pointer ml-0.5"
            title="Active tool color"
          />

          <select
            value={strokeWidth}
            onChange={e => setStrokeWidth(Number(e.target.value))}
            className="text-[11px] px-1 py-0.5 rounded border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-[var(--color-text-secondary)] outline-none cursor-pointer"
            title="Shape & freehand stroke thickness"
          >
            <option value={1}>1px</option>
            <option value={2}>2px</option>
            <option value={4}>4px</option>
            <option value={6}>6px</option>
          </select>

          <div className="w-px h-4 bg-[var(--color-border)] mx-0.5" />

          <button
            type="button"
            onClick={() => setShowDetectedOutlines(v => !v)}
            className={cn(
              'p-1.5 rounded-[var(--radius-sm)] cursor-pointer',
              showDetectedOutlines
                ? 'text-[var(--color-accent)] bg-[var(--color-accent-light)]/60'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Toggle detected text boxes outline"
          >
            {showDetectedOutlines ? <Eye size={13} /> : <EyeOff size={13} />}
          </button>

          <button
            type="button"
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            className="p-1.5 rounded text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] disabled:opacity-35 cursor-pointer"
            title="Undo"
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            className="p-1.5 rounded text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] disabled:opacity-35 cursor-pointer"
            title="Redo"
          >
            <Redo2 size={14} />
          </button>
        </div>
      )}

      {/* Find & Replace Strip */}
      {activeSession && findOpen && (
        <div className="flex flex-wrap items-center justify-center gap-2 px-4 py-2 border-b border-[var(--color-border)] bg-[var(--color-surface-raised)] shrink-0">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              autoFocus
              value={findQuery}
              onChange={e => {
                setFindQuery(e.target.value);
                setActiveMatchIdx(0);
              }}
              placeholder="Find text in PDF..."
              className="px-2.5 py-1 rounded border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-xs outline-none focus:border-[var(--color-accent)] w-44"
            />
            <span className="text-[11px] tabular-nums text-[var(--color-text-muted)] min-w-[60px]">
              {findMatches.length > 0
                ? `${(activeMatchIdx % findMatches.length) + 1} / ${findMatches.length}`
                : findQuery
                  ? '0 matches'
                  : ''}
            </span>
            <button
              type="button"
              onClick={() => jumpToMatch(activeMatchIdx - 1)}
              disabled={findMatches.length === 0}
              className="p-1 rounded border border-[var(--color-border)] disabled:opacity-35 cursor-pointer"
            >
              <ChevronLeft size={12} />
            </button>
            <button
              type="button"
              onClick={() => jumpToMatch(activeMatchIdx + 1)}
              disabled={findMatches.length === 0}
              className="p-1 rounded border border-[var(--color-border)] disabled:opacity-35 cursor-pointer"
            >
              <ChevronRight size={12} />
            </button>
          </div>

          <input
            type="text"
            value={replaceValue}
            onChange={e => setReplaceValue(e.target.value)}
            placeholder="Replace with..."
            className="px-2.5 py-1 rounded border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-xs outline-none focus:border-[var(--color-accent)] w-40"
          />

          <label className="flex items-center gap-1 text-[11px] text-[var(--color-text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={findMatchCase}
              onChange={e => setFindMatchCase(e.target.checked)}
            />
            <span>Match case</span>
          </label>

          <button
            type="button"
            disabled={findMatches.length === 0}
            onClick={replaceCurrentMatch}
            className="px-2.5 py-1 rounded bg-[var(--color-accent-light)] text-[var(--color-accent)] text-xs font-medium cursor-pointer disabled:opacity-40"
          >
            Replace
          </button>
          <button
            type="button"
            disabled={findMatches.length === 0}
            onClick={replaceAllMatches}
            className="px-2.5 py-1 rounded bg-[var(--color-accent)] text-white text-xs font-medium cursor-pointer disabled:opacity-40"
          >
            Replace All
          </button>

          <button
            type="button"
            onClick={() => setFindOpen(false)}
            className="p-1 rounded text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Main Split Workspace */}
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
              <div className="max-w-lg w-full bg-[var(--color-surface-raised)] border border-[var(--color-border)] rounded-[var(--radius-lg)] shadow-[var(--shadow-panel)] p-8 text-center">
                <div className="w-12 h-12 rounded-[var(--radius-md)] bg-[var(--color-accent-light)] text-[var(--color-accent)] flex items-center justify-center mx-auto mb-4">
                  <ScanText size={22} />
                </div>
                <h2 className="text-lg font-semibold text-[var(--color-text-primary)] mb-1.5">
                  ScratchPen PDF Editor
                </h2>
                <p className="text-sm text-[var(--color-text-tertiary)] mb-5">
                  Import any PDF to inspect detected fonts, styles &amp; sizes, edit text or find &amp; replace, insert images, links, signatures, form fields, whiteouts, shapes &amp; watermarks, reorganize pages, or convert formats.
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-[var(--radius-md)] bg-[var(--color-accent)] text-white text-sm font-medium hover:bg-[var(--color-accent-hover)] cursor-pointer"
                  >
                    <Upload size={15} />
                    <span>Choose PDF File</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setToolsModalTab('convert');
                      setToolsModalOpen(true);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-[var(--radius-md)] border border-[var(--color-border)] text-sm font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
                  >
                    <Plus size={15} />
                    <span>Create from Images / Text</span>
                  </button>
                </div>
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
                  elements={activeElementsByPage[pageNum] ?? []}
                  activeMode={activeMode}
                  activeShapeKind={activeShapeKind}
                  activeFormKind={activeFormKind}
                  drawColor={drawColor}
                  strokeWidth={strokeWidth}
                  selectedItem={selectedItem}
                  editingBlockId={selectedItem?.pageNumber === pageNum ? editingBlockId : null}
                  showDetectedOutlines={showDetectedOutlines}
                  isExtractingPage={extractingPages.has(pageNum)}
                  searchQuery={findQuery}
                  onSelectBlock={handleSelectBlock}
                  onStartInlineEdit={handleStartInlineEdit}
                  onEndInlineEdit={handleEndInlineEdit}
                  onUpdateBlockText={handleUpdateBlockText}
                  onMoveBlock={handleMoveBlock}
                  onAddTextAtPoint={handleAddTextAtPoint}
                  onSelectElement={handleSelectElement}
                  onAddElement={handleAddElement}
                  onUpdateElement={handleUpdateElement}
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

        {/* Right Contextual Inspector & Detected Fonts Sidebar */}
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
                  <span>Inspector</span>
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
                  <span>Document Fonts ({detectedFonts.length})</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setRightOpen(false)}
                className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
              >
                <PanelRightClose size={16} />
              </button>
            </div>

            {!activeSession ? (
              <div className="flex-1 flex items-center justify-center p-6 text-center text-xs text-[var(--color-text-muted)]">
                Import a PDF to inspect detected fonts, styles, links, form fields, and edits.
              </div>
            ) : rightTab === 'inspector' ? (
              <div className="flex-1 overflow-y-auto p-3.5 space-y-4 custom-scrollbar">
                {/* 1. Selected Text Block Inspector */}
                {selectedBlock ? (
                  selectedBlock.isDeleted ? (
                    <div className="rounded-[var(--radius-md)] border border-red-300/60 bg-red-50/40 dark:bg-red-950/20 p-4 space-y-3 text-center">
                      <p className="text-xs font-medium text-[var(--color-text-primary)]">
                        Text block deleted from page {selectedBlock.pageNumber}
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
                      {/* Identified PDF Typography Card */}
                      <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                            Identified Original Font
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--color-bg-tertiary)] text-[var(--color-text-secondary)] uppercase">
                            {selectedBlock.detectedFontCategory}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5 text-center">
                          <div className="p-1.5 rounded bg-[var(--color-bg-primary)] border border-[var(--color-border)]">
                            <div className="text-[10px] text-[var(--color-text-muted)]">Type</div>
                            <div className="text-[11px] font-semibold truncate">
                              {selectedBlock.detectedFontFamily}
                            </div>
                          </div>
                          <div className="p-1.5 rounded bg-[var(--color-bg-primary)] border border-[var(--color-border)]">
                            <div className="text-[10px] text-[var(--color-text-muted)]">Style</div>
                            <div className="text-[11px] font-semibold">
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
                            <div className="text-[11px] font-semibold tabular-nums">
                              {selectedBlock.detectedSize} pt
                            </div>
                          </div>
                        </div>
                        <div className="text-[10px] text-[var(--color-text-muted)] truncate">
                          Descriptor: <code>{selectedBlock.detectedRawFont}</code>
                        </div>
                      </div>

                      <div className="space-y-1">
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
                          className="w-full p-2.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] text-xs text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)] resize-y"
                        />
                      </div>

                      <div className="space-y-3 border-t border-[var(--color-border)] pt-3">
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                            Font Family (41 Fonts)
                          </label>
                          <select
                            value={selectedBlock.fontFamily}
                            onChange={e =>
                              updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                                fontFamily: e.target.value as EditorFontFamily,
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] text-xs outline-none cursor-pointer"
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
                                    : 'bg-[var(--color-surface)] border-[var(--color-border)]'
                                )}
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
                                    : 'bg-[var(--color-surface)] border-[var(--color-border)]'
                                )}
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
                                    : 'bg-[var(--color-surface)] border-[var(--color-border)]'
                                )}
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
                                    fontSize: Math.max(
                                      6,
                                      Number((selectedBlock.fontSize - 1).toFixed(1))
                                    ),
                                  })
                                }
                                className="p-1.5 rounded border border-[var(--color-border)] bg-[var(--color-surface)] cursor-pointer"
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
                                  const v = Number(e.target.value);
                                  if (v >= 6 && v <= 96) {
                                    updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                                      fontSize: v,
                                    });
                                  }
                                }}
                                className="w-full px-1 py-1 text-center rounded border border-[var(--color-border)] bg-[var(--color-surface)] text-xs tabular-nums outline-none"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                                    fontSize: Math.min(
                                      96,
                                      Number((selectedBlock.fontSize + 1).toFixed(1))
                                    ),
                                  })
                                }
                                className="p-1.5 rounded border border-[var(--color-border)] bg-[var(--color-surface)] cursor-pointer"
                              >
                                <Plus size={12} />
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1">
                            {COLORS.map(c => (
                              <button
                                key={c}
                                type="button"
                                onClick={() =>
                                  updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                                    color: c,
                                  })
                                }
                                className={cn(
                                  'w-5 h-5 rounded-full border cursor-pointer',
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
                            />
                          </div>

                          <div className="flex items-center gap-1">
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
                            className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-md)] bg-[var(--color-accent-light)] text-[var(--color-accent)] text-xs font-medium cursor-pointer"
                          >
                            <Wand2 size={13} />
                            <span>Apply Style to All Matching Font</span>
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
                              className="flex-1 flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--color-border)] text-xs cursor-pointer"
                            >
                              <RotateCcw size={12} />
                              <span>Reset</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (selectedBlock.isCustomAdded) {
                                commitSnapshotUpdate(prev => ({
                                  ...prev,
                                  blocksByPage: {
                                    ...prev.blocksByPage,
                                    [selectedBlock.pageNumber]: (
                                      prev.blocksByPage[selectedBlock.pageNumber] ?? []
                                    ).filter(b => b.id !== selectedBlock.id),
                                  },
                                }));
                                setSelectedItem(null);
                              } else {
                                updateSingleBlock(selectedBlock.id, selectedBlock.pageNumber, {
                                  isDeleted: true,
                                });
                              }
                            }}
                            className="flex-1 flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--color-border)] text-xs text-[var(--color-error)] cursor-pointer"
                          >
                            <Trash2 size={12} />
                            <span>Delete Block</span>
                          </button>
                        </div>
                      </div>
                    </>
                  )
                ) : selectedElement ? (
                  /* 2. Selected Link, Form, Image/Stamp/Signature, Shape, Whiteout, or Annotation Inspector */
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-accent)]">
                        {selectedElement.kind} Properties
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleDeleteElement(selectedElement.pageNumber, selectedElement.id)
                        }
                        className="flex items-center gap-1 px-2 py-1 rounded text-xs text-[var(--color-error)] hover:bg-[var(--color-error-bg)] cursor-pointer"
                      >
                        <Trash2 size={12} />
                        <span>Delete</span>
                      </button>
                    </div>

                    {selectedElement.kind === 'link' && (
                      <div className="space-y-2.5">
                        <label className="block space-y-1">
                          <span className="text-[11px] text-[var(--color-text-muted)]">Link Type</span>
                          <select
                            value={selectedElement.linkType}
                            onChange={e =>
                              handleUpdateElement(selectedElement.pageNumber, selectedElement.id, {
                                linkType: e.target.value as PdfLinkType,
                              })
                            }
                            className="w-full px-2 py-1.5 rounded border border-[var(--color-border)] bg-[var(--color-surface)] text-xs"
                          >
                            <option value="url">External Website URL</option>
                            <option value="email">Email Address (mailto:)</option>
                            <option value="phone">Phone Number (tel:)</option>
                            <option value="page">Internal PDF Page (#)</option>
                          </select>
                        </label>
                        <label className="block space-y-1">
                          <span className="text-[11px] text-[var(--color-text-muted)]">
                            {selectedElement.linkType === 'page' ? 'Page Number' : 'Destination'}
                          </span>
                          <input
                            type={selectedElement.linkType === 'page' ? 'number' : 'text'}
                            min={1}
                            max={totalPages}
                            value={selectedElement.target}
                            onChange={e =>
                              handleUpdateElement(selectedElement.pageNumber, selectedElement.id, {
                                target: e.target.value,
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded border border-[var(--color-border)] bg-[var(--color-surface)] text-xs"
                          />
                        </label>
                        <label className="flex items-center gap-2 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(selectedElement.showBorder)}
                            onChange={e =>
                              handleUpdateElement(selectedElement.pageNumber, selectedElement.id, {
                                showBorder: e.target.checked,
                              })
                            }
                          />
                          <span>Show link border box in PDF</span>
                        </label>
                      </div>
                    )}

                    {selectedElement.kind === 'form' && (
                      <div className="space-y-2.5">
                        <label className="block space-y-1">
                          <span className="text-[11px] text-[var(--color-text-muted)]">
                            Field Name ({selectedElement.fieldType})
                          </span>
                          <input
                            type="text"
                            value={selectedElement.name}
                            onChange={e =>
                              handleUpdateElement(selectedElement.pageNumber, selectedElement.id, {
                                name: e.target.value,
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded border border-[var(--color-border)] bg-[var(--color-surface)] text-xs"
                          />
                        </label>

                        {(selectedElement.fieldType === 'checkbox' ||
                          selectedElement.fieldType === 'radio') ? (
                          <label className="flex items-center gap-2 text-xs cursor-pointer">
                            <input
                              type="checkbox"
                              checked={selectedElement.checked}
                              onChange={e =>
                                handleUpdateElement(
                                  selectedElement.pageNumber,
                                  selectedElement.id,
                                  { checked: e.target.checked }
                                )
                              }
                            />
                            <span>Checked by default</span>
                          </label>
                        ) : (
                          <label className="block space-y-1">
                            <span className="text-[11px] text-[var(--color-text-muted)]">
                              Default Value / Text
                            </span>
                            <input
                              type="text"
                              value={selectedElement.value}
                              onChange={e =>
                                handleUpdateElement(
                                  selectedElement.pageNumber,
                                  selectedElement.id,
                                  { value: e.target.value }
                                )
                              }
                              className="w-full px-2.5 py-1.5 rounded border border-[var(--color-border)] bg-[var(--color-surface)] text-xs"
                            />
                          </label>
                        )}

                        {selectedElement.fieldType === 'dropdown' && (
                          <label className="block space-y-1">
                            <span className="text-[11px] text-[var(--color-text-muted)]">
                              Dropdown Options (comma-separated)
                            </span>
                            <input
                              type="text"
                              value={selectedElement.options.join(', ')}
                              onChange={e =>
                                handleUpdateElement(
                                  selectedElement.pageNumber,
                                  selectedElement.id,
                                  {
                                    options: e.target.value
                                      .split(',')
                                      .map(s => s.trim())
                                      .filter(Boolean),
                                  }
                                )
                              }
                              className="w-full px-2.5 py-1.5 rounded border border-[var(--color-border)] bg-[var(--color-surface)] text-xs"
                            />
                          </label>
                        )}

                        <div className="grid grid-cols-2 gap-2">
                          <label className="block space-y-1">
                            <span className="text-[11px] text-[var(--color-text-muted)]">Tab Order</span>
                            <input
                              type="number"
                              min={1}
                              value={selectedElement.tabOrder}
                              onChange={e =>
                                handleUpdateElement(
                                  selectedElement.pageNumber,
                                  selectedElement.id,
                                  { tabOrder: Math.max(1, Number(e.target.value) || 1) }
                                )
                              }
                              className="w-full px-2 py-1 rounded border border-[var(--color-border)] bg-[var(--color-surface)] text-xs"
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-[11px] text-[var(--color-text-muted)]">Font Size</span>
                            <input
                              type="number"
                              min={8}
                              max={24}
                              value={selectedElement.fontSize}
                              onChange={e =>
                                handleUpdateElement(
                                  selectedElement.pageNumber,
                                  selectedElement.id,
                                  { fontSize: Math.max(8, Number(e.target.value) || 11) }
                                )
                              }
                              className="w-full px-2 py-1 rounded border border-[var(--color-border)] bg-[var(--color-surface)] text-xs"
                            />
                          </label>
                        </div>
                      </div>
                    )}

                    {(selectedElement.kind === 'image' ||
                      selectedElement.kind === 'stamp' ||
                      selectedElement.kind === 'signature') && (
                      <div className="space-y-2.5">
                        <label className="block space-y-1">
                          <span className="text-[11px] text-[var(--color-text-muted)]">
                            Opacity ({Math.round(selectedElement.opacity * 100)}%)
                          </span>
                          <input
                            type="range"
                            min={0.2}
                            max={1}
                            step={0.05}
                            value={selectedElement.opacity}
                            onChange={e =>
                              handleUpdateElement(selectedElement.pageNumber, selectedElement.id, {
                                opacity: Number(e.target.value),
                              })
                            }
                            className="w-full"
                          />
                        </label>
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <label className="space-y-1">
                            <span className="text-[10px] text-[var(--color-text-muted)]">Width (pt)</span>
                            <input
                              type="number"
                              value={Math.round(selectedElement.width)}
                              onChange={e =>
                                handleUpdateElement(selectedElement.pageNumber, selectedElement.id, {
                                  width: Math.max(20, Number(e.target.value) || 40),
                                })
                              }
                              className="w-full px-2 py-1 rounded border border-[var(--color-border)] bg-[var(--color-surface)]"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[10px] text-[var(--color-text-muted)]">Height (pt)</span>
                            <input
                              type="number"
                              value={Math.round(selectedElement.height)}
                              onChange={e =>
                                handleUpdateElement(selectedElement.pageNumber, selectedElement.id, {
                                  height: Math.max(16, Number(e.target.value) || 30),
                                })
                              }
                              className="w-full px-2 py-1 rounded border border-[var(--color-border)] bg-[var(--color-surface)]"
                            />
                          </label>
                        </div>
                      </div>
                    )}

                    {selectedElement.kind === 'whiteout' && (
                      <label className="block space-y-1">
                        <span className="text-[11px] text-[var(--color-text-muted)]">Patch Color</span>
                        <input
                          type="color"
                          value={selectedElement.fillColor}
                          onChange={e =>
                            handleUpdateElement(selectedElement.pageNumber, selectedElement.id, {
                              fillColor: e.target.value,
                            })
                          }
                          className="w-10 h-7 p-0 rounded border border-[var(--color-border)] cursor-pointer"
                        />
                      </label>
                    )}

                    {selectedElement.kind === 'shape' && (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-2 gap-2">
                          <label className="space-y-1 text-xs">
                            <span className="text-[10px] text-[var(--color-text-muted)]">Stroke</span>
                            <input
                              type="color"
                              value={selectedElement.strokeColor}
                              onChange={e =>
                                handleUpdateElement(selectedElement.pageNumber, selectedElement.id, {
                                  strokeColor: e.target.value,
                                })
                              }
                              className="w-full h-7 p-0 rounded border border-[var(--color-border)] cursor-pointer"
                            />
                          </label>
                          <label className="space-y-1 text-xs">
                            <span className="text-[10px] text-[var(--color-text-muted)]">Width</span>
                            <input
                              type="number"
                              min={1}
                              max={12}
                              value={selectedElement.strokeWidth}
                              onChange={e =>
                                handleUpdateElement(selectedElement.pageNumber, selectedElement.id, {
                                  strokeWidth: Math.max(1, Number(e.target.value) || 2),
                                })
                              }
                              className="w-full px-2 py-1 rounded border border-[var(--color-border)] bg-[var(--color-surface)]"
                            />
                          </label>
                        </div>
                      </div>
                    )}

                    {selectedElement.kind === 'annotation' && (
                      <div className="space-y-2.5">
                        {selectedElement.annotType === 'comment' && (
                          <label className="block space-y-1">
                            <span className="text-[11px] text-[var(--color-text-muted)]">
                              Comment Note
                            </span>
                            <textarea
                              value={selectedElement.commentText || ''}
                              onChange={e =>
                                handleUpdateElement(selectedElement.pageNumber, selectedElement.id, {
                                  commentText: e.target.value,
                                })
                              }
                              rows={4}
                              className="w-full p-2 rounded border border-[var(--color-border)] bg-[var(--color-surface)] text-xs outline-none"
                            />
                          </label>
                        )}
                        <label className="block space-y-1">
                          <span className="text-[11px] text-[var(--color-text-muted)]">Color</span>
                          <input
                            type="color"
                            value={selectedElement.color}
                            onChange={e =>
                              handleUpdateElement(selectedElement.pageNumber, selectedElement.id, {
                                color: e.target.value,
                              })
                            }
                            className="w-10 h-7 p-0 rounded border border-[var(--color-border)] cursor-pointer"
                          />
                        </label>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--color-border)] bg-[var(--color-surface)] p-5 text-center space-y-2">
                    <Type size={20} className="mx-auto text-[var(--color-accent)]" />
                    <p className="text-xs font-medium text-[var(--color-text-primary)]">
                      Select any text, link, image, or form field
                    </p>
                    <p className="text-[11px] text-[var(--color-text-muted)] leading-relaxed">
                      Click any PDF text line to view its detected font type, style &amp; size, click again to edit inline, or pick a tool from the top bar.
                    </p>
                    <button
                      type="button"
                      onClick={() => setRightTab('fonts')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--color-accent-light)] text-[var(--color-accent)] text-[11px] font-medium cursor-pointer"
                    >
                      <Sparkles size={11} />
                      <span>Browse Detected Fonts ({detectedFonts.length})</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              /* Document Fonts Overview + Batch Updater */
              <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 custom-scrollbar">
                <p className="text-[11px] text-[var(--color-text-muted)] leading-relaxed">
                  Fonts automatically detected across your PDF. Click &ldquo;Change&rdquo; to update all blocks sharing that font style at once.
                </p>

                {detectedFonts.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[var(--color-text-muted)]">
                    No selectable text fonts found yet.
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
                              {fontGroup.rawFont} · {fontGroup.count} block
                              {fontGroup.count === 1 ? '' : 's'}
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
                            className="px-2 py-1 rounded-[var(--radius-sm)] bg-[var(--color-accent-light)] text-[var(--color-accent)] text-[11px] font-medium shrink-0 cursor-pointer"
                          >
                            {isExpanded ? 'Close' : 'Change'}
                          </button>
                        </div>

                        {isExpanded && (
                          <div className="pt-2 border-t border-[var(--color-border)] space-y-2">
                            <select
                              value={batchFontFamily}
                              onChange={e => setBatchFontFamily(e.target.value as EditorFontFamily)}
                              className="w-full px-2 py-1 rounded border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-xs outline-none cursor-pointer"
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
                                  'px-2 py-1 rounded border text-xs cursor-pointer',
                                  batchBold
                                    ? 'bg-[var(--color-accent)] border-[var(--color-accent)] text-white'
                                    : 'border-[var(--color-border)]'
                                )}
                              >
                                <Bold size={12} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setBatchItalic(v => !v)}
                                className={cn(
                                  'px-2 py-1 rounded border text-xs cursor-pointer',
                                  batchItalic
                                    ? 'bg-[var(--color-accent)] border-[var(--color-accent)] text-white'
                                    : 'border-[var(--color-border)]'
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
                                className="w-16 px-1.5 py-1 rounded border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-xs text-center tabular-nums"
                              />
                              <span className="text-[11px] text-[var(--color-text-muted)]">pt</span>
                              <input
                                type="color"
                                value={batchColor}
                                onChange={e => setBatchColor(e.target.value)}
                                className="w-6 h-6 p-0 border border-[var(--color-border)] rounded cursor-pointer ml-auto"
                              />
                            </div>

                            <div className="flex items-center gap-1.5">
                              <select
                                value={batchScope}
                                onChange={e => setBatchScope(e.target.value as 'page' | 'all')}
                                className="px-2 py-1 rounded border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-[11px] outline-none cursor-pointer"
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
                                className="flex-1 flex items-center justify-center gap-1 px-2.5 py-1 rounded bg-[var(--color-accent)] text-white text-xs font-medium cursor-pointer"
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
            >
              <PanelRightOpen size={16} />
            </button>
          </aside>
        )}
      </div>

      {/* Signature Modal */}
      <PdfSignatureModal
        open={signModalOpen}
        savedSignatures={activeSession?.signatures ?? []}
        onClose={() => setSignModalOpen(false)}
        onSelectSignature={(dataUrl, name) => handleInsertSignature(dataUrl, name)}
        onSaveSignature={(sig: PdfSavedSignature) => {
          if (!activeSession) return;
          void updatePdfEditSession(activeSession.id, {
            signatures: [...(activeSession.signatures ?? []), sig],
          });
        }}
        onDeleteSignature={id => {
          if (!activeSession) return;
          void updatePdfEditSession(activeSession.id, {
            signatures: (activeSession.signatures ?? []).filter(s => s.id !== id),
          });
        }}
      />

      {/* Organize, Security & Convert Modal */}
      {toolsModalOpen && pdfDoc && activeSession ? (
        <PdfOrganizeAndToolsModal
          key={`${activeSession.id}:${toolsModalTab}:${totalPages}`}
          open={toolsModalOpen}
          initialTab={toolsModalTab}
          pdfData={activeSession.pdfData}
          pdfDoc={pdfDoc}
          fileName={activeSession.fileName}
          totalPages={totalPages}
          blocksByPage={activeBlocksByPage}
          watermark={defaultWatermark}
          headerFooter={defaultHeaderFooter}
          metadata={defaultMetadata}
          flattenForms={flattenForms}
          removeExistingAnnots={removeExistingAnnots}
          grayscaleExport={grayscaleExport}
          onClose={() => setToolsModalOpen(false)}
          onReplacePdfBuffer={(buf, tp, name) => void handleReplacePdfBuffer(buf, tp, name)}
          onUpdateWatermark={wm => {
            if (activeSession) void updatePdfEditSession(activeSession.id, { watermark: wm });
          }}
          onUpdateHeaderFooter={hf => {
            if (activeSession) void updatePdfEditSession(activeSession.id, { headerFooter: hf });
          }}
          onUpdateMetadata={meta => {
            if (activeSession) void updatePdfEditSession(activeSession.id, { metadata: meta });
          }}
          onUpdateExportFlags={flags => {
            if (flags.flattenForms !== undefined) setFlattenForms(flags.flattenForms);
            if (flags.removeExistingAnnots !== undefined)
              setRemoveExistingAnnots(flags.removeExistingAnnots);
            if (flags.grayscaleExport !== undefined) setGrayscaleExport(flags.grayscaleExport);
          }}
        />
      ) : (
        toolsModalOpen && (
          <PdfOrganizeAndToolsModal
            open={toolsModalOpen}
            initialTab="convert"
            pdfData={new ArrayBuffer(0)}
            pdfDoc={{} as PDFDocumentProxy}
            fileName="new-document.pdf"
            totalPages={0}
            blocksByPage={{}}
            watermark={defaultWatermark}
            headerFooter={defaultHeaderFooter}
            metadata={defaultMetadata}
            flattenForms={flattenForms}
            removeExistingAnnots={removeExistingAnnots}
            grayscaleExport={grayscaleExport}
            onClose={() => setToolsModalOpen(false)}
            onReplacePdfBuffer={(buf, tp, name) => void handleReplacePdfBuffer(buf, tp, name)}
            onUpdateWatermark={() => {}}
            onUpdateHeaderFooter={() => {}}
            onUpdateMetadata={() => {}}
            onUpdateExportFlags={() => {}}
          />
        )
      )}

      {/* Hidden File Pickers */}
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
      <input
        ref={insertImageInputRef}
        type="file"
        accept="image/png,image/jpeg"
        className="hidden"
        onChange={e => {
          const file = e.target.files?.[0];
          if (file) handleInsertImageFile(file);
          e.target.value = '';
        }}
      />
    </div>
  );
}
