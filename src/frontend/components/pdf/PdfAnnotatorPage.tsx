'use client';

import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import type { PDFDocumentProxy, PDFDocumentLoadingTask } from 'pdfjs-dist';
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
  Maximize2,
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
import { toast } from 'sonner';
import { PdfRoughPad } from './PdfRoughPad';
import { PdfPageCanvas, renderPdfStroke } from './PdfPageCanvas';

const MARKER_COLORS = [
  '#facc15', // highlighter yellow
  '#4ade80', // highlighter green
  '#f472b6', // highlighter pink
  '#38bdf8', // sky blue
  '#fb923c', // orange
  '#ef4444', // red pen
  '#111827', // ink black
];

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 10.0;
const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 10];
const ZOOM_PRESETS = [0.5, 1, 1.5, 2, 3, 5, 7.5, 10];
const DEFAULT_BASE_SIZE = { width: 612, height: 792 };

interface ZoomAnchor {
  pageNum: number;
  normX: number;
  normY: number;
  offsetXInVp: number;
  offsetYInVp: number;
}

export function PdfAnnotatorPage() {
  const { resolvedTheme, setTheme } = useTheme();
  const sessions = useLiveQuery(async () => {
    const all = await db.pdfSessions.toArray();
    return all.filter(s => !s.isDeleted).sort((a, b) => b.updatedAt - a.updatedAt);
  });

  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [editingPageInput, setEditingPageInput] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1.1);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [tool, setTool] = useState<PdfTool>('marker');
  const [color, setColor] = useState('#facc15');
  const [strokeSize, setStrokeSize] = useState(4);
  const [rightOpen, setRightOpen] = useState(true);
  const [rightTab, setRightTab] = useState<'explain' | 'summary' | 'rough'>('explain');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [extractingText, setExtractingText] = useState(false);
  const [newPointText, setNewPointText] = useState('');
  const [redoMap, setRedoMap] = useState<Record<number, PdfStroke[]>>({});
  const [spacePressed, setSpacePressed] = useState(false);

  // Loaded PDF document + lazy page dimensions + near-viewport virtualization
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [defaultPageSize, setDefaultPageSize] = useState<{ width: number; height: number }>(
    DEFAULT_BASE_SIZE
  );
  const [pageSizes, setPageSizes] = useState<Record<number, { width: number; height: number }>>({});
  const [nearPages, setNearPages] = useState<Set<number>>(() => new Set([1, 2]));

  // Cross-page optimistic ink map keyed by `${sessionId}:${pageNum}`
  const [optimisticByPage, setOptimisticByPage] = useState<Record<string, PdfStroke[]>>({});
  const optimisticByPageRef = useRef<Record<string, PdfStroke[]>>({});

  // Local text draft for smooth typing in Explain Page
  const [explanationDraft, setExplanationDraft] = useState('');
  const explanationSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const viewportRef = useRef<HTMLElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const zoomMenuRef = useRef<HTMLDivElement>(null);
  const pageElementsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const observerRef = useRef<IntersectionObserver | null>(null);
  const pendingZoomAnchorRef = useRef<ZoomAnchor | null>(null);
  const suppressScrollSyncUntilRef = useRef(0);
  const scrollRafRef = useRef(0);

  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const loadedDocSessionIdRef = useRef<string | null>(null);
  const activePdfDataRef = useRef<ArrayBuffer | null>(null);

  const activeSession: PdfSession | null =
    sessions?.find(s => s.id === selectedSessionId) ?? sessions?.[0] ?? null;

  const activeSessionId = activeSession?.id ?? null;

  useEffect(() => {
    if (sessions && sessions.length > 0 && !selectedSessionId) {
      queueMicrotask(() => setSelectedSessionId(sessions[0].id));
    }
  }, [sessions, selectedSessionId]);

  useEffect(() => {
    activePdfDataRef.current = activeSession?.pdfData ?? null;
  }, [activeSessionId, activeSession?.pdfData]);

  // Sync explanationDraft when page or session switches
  const pageKey = `${activeSessionId ?? 'none'}:${currentPage}`;
  const syncedExplainKeyRef = useRef<string>('');
  useEffect(() => {
    if (syncedExplainKeyRef.current !== pageKey) {
      syncedExplainKeyRef.current = pageKey;
      queueMicrotask(() => {
        setExplanationDraft(activeSession?.pageExplanations[currentPage] ?? '');
      });
    }
  }, [pageKey, currentPage, activeSession?.pageExplanations]);

  // Close zoom preset menu on outside click
  useEffect(() => {
    if (!zoomMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (zoomMenuRef.current && !zoomMenuRef.current.contains(e.target as Node)) {
        setZoomMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [zoomMenuOpen]);

  // Cleanup timers and animation frames on unmount
  useEffect(() => {
    return () => {
      if (explanationSaveTimerRef.current) {
        clearTimeout(explanationSaveTimerRef.current);
      }
      cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  // Spacebar panning shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setSpacePressed(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Load PDF document once per session and measure page dimensions progressively
  useEffect(() => {
    if (!activeSessionId) {
      queueMicrotask(() => {
        pdfDocRef.current = null;
        loadedDocSessionIdRef.current = null;
        setPdfDoc(null);
        setPageSizes({});
      });
      return;
    }

    let cancelled = false;
    let loadingTask: PDFDocumentLoadingTask | null = null;

    const loadDocument = async () => {
      try {
        const pdfjsLib = await import('pdfjs-dist');
        pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

        let doc = pdfDocRef.current;
        if (loadedDocSessionIdRef.current !== activeSessionId || !doc) {
          let bytes = activePdfDataRef.current;
          if (!bytes) {
            const fresh = await db.pdfSessions.get(activeSessionId);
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

        // Measure Page 1 immediately for instant layout
        const p1 = await doc.getPage(1);
        if (cancelled) return;
        const vp1 = p1.getViewport({ scale: 1 });
        const base1 = { width: vp1.width, height: vp1.height };

        setPdfDoc(doc);
        setDefaultPageSize(base1);
        setPageSizes({ 1: base1 });
        setNearPages(new Set([1, 2, 3].filter(n => n <= doc!.numPages)));

        // Auto-fit Page 1 width nicely inside viewport on initial open
        if (viewportRef.current) {
          const avail = Math.max(320, viewportRef.current.clientWidth - 64);
          const autoZoom = Math.max(0.5, Math.min(1.6, Number((avail / base1.width).toFixed(2))));
          setZoom(autoZoom);
          viewportRef.current.scrollTop = 0;
          viewportRef.current.scrollLeft = 0;
        }

        // Progressively probe any pages with differing aspect ratios (slides/mixed layouts)
        const total = doc.numPages;
        if (total > 1) {
          const customSizes: Record<number, { width: number; height: number }> = { 1: base1 };
          const batchLimit = Math.min(total, 120);
          for (let p = 2; p <= batchLimit; p++) {
            if (cancelled) return;
            const pg = await doc.getPage(p);
            const vp = pg.getViewport({ scale: 1 });
            if (Math.abs(vp.width - base1.width) > 1 || Math.abs(vp.height - base1.height) > 1) {
              customSizes[p] = { width: vp.width, height: vp.height };
            }
            if (p % 15 === 0) {
              await new Promise(resolve => setTimeout(resolve, 0));
            }
          }
          if (!cancelled) {
            setPageSizes({ ...customSizes });
          }
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Failed to load PDF document:', err);
          toast.error('Could not load PDF document');
        }
      }
    };

    void loadDocument();
    return () => {
      cancelled = true;
      if (loadingTask) {
        void loadingTask.destroy().catch(() => {});
      }
    };
  }, [activeSessionId]);

  // IntersectionObserver for lazy canvas virtualization as user scrolls through PDF
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp || !activeSessionId) return;

    const observer = new IntersectionObserver(
      entries => {
        setNearPages(prev => {
          let changed = false;
          const next = new Set(prev);
          for (const entry of entries) {
            const raw = entry.target.getAttribute('data-pdf-page');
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
      {
        root: vp,
        rootMargin: '700px 0px',
        threshold: 0,
      }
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

  // Scroll-spy: update currentPage smoothly as user scrolls down or up through pages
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
          bestDist = 0;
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

  // Capture scroll anchor before zoom changes so user stays locked onto the same spot/letters up to 1000%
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

  // Restore scroll anchor synchronously before paint after zoom resize
  useLayoutEffect(() => {
    const anchor = pendingZoomAnchorRef.current;
    const vp = viewportRef.current;
    if (!anchor || !vp) return;
    pendingZoomAnchorRef.current = null;

    const pageEl = pageElementsRef.current.get(anchor.pageNum);
    if (!pageEl) return;

    const vpRect = vp.getBoundingClientRect();
    const pageRect = pageEl.getBoundingClientRect();
    const nextScrollLeft =
      vp.scrollLeft + (pageRect.left - vpRect.left) + anchor.normX * pageRect.width - anchor.offsetXInVp;
    const nextScrollTop =
      vp.scrollTop + (pageRect.top - vpRect.top) + anchor.normY * pageRect.height - anchor.offsetYInVp;

    vp.scrollLeft = Math.max(0, nextScrollLeft);
    vp.scrollTop = Math.max(0, nextScrollTop);
  }, [zoom]);

  const stepZoom = useCallback(
    (direction: 'in' | 'out') => {
      if (direction === 'in') {
        const next = ZOOM_STEPS.find(s => s > zoom + 0.01) ?? MAX_ZOOM;
        applyZoom(next);
      } else {
        const prev = [...ZOOM_STEPS].reverse().find(s => s < zoom - 0.01) ?? MIN_ZOOM;
        applyZoom(prev);
      }
    },
    [zoom, applyZoom]
  );

  // Fit current PDF page width cleanly inside available viewport
  const handleFitWidth = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const base = pageSizes[currentPage] ?? defaultPageSize;
    const availableW = Math.max(320, vp.clientWidth - 64);
    const nextScale = Math.max(MIN_ZOOM, Math.min(3.0, Number((availableW / base.width).toFixed(2))));
    applyZoom(nextScale);
  }, [pageSizes, defaultPageSize, currentPage, applyZoom]);

  // Smoothly scroll to a specific page when jumping via page input or arrows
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
      activePdfDataRef.current = buffer;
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

      const nextText = explanationDraft
        ? `${explanationDraft}\n\n--- Extracted from Page ${currentPage} ---\n${extracted}`
        : `Page ${currentPage} Key Text:\n${extracted}`;
      setExplanationDraft(nextText);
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

  // Smooth debounced explanation saving
  const handleExplanationChange = (val: string) => {
    setExplanationDraft(val);
    if (!activeSession) return;
    const sessionId = activeSession.id;
    const pageNum = currentPage;
    const mapSnapshot = activeSession.pageExplanations;
    if (explanationSaveTimerRef.current) clearTimeout(explanationSaveTimerRef.current);
    explanationSaveTimerRef.current = setTimeout(() => {
      void updatePdfSession(sessionId, {
        pageExplanations: {
          ...mapSnapshot,
          [pageNum]: val,
        },
      });
    }, 280);
  };

  // Annotations callbacks for PdfPageCanvas
  const getStrokesForPage = useCallback(
    (pageNum: number): PdfStroke[] => {
      if (!activeSessionId) return [];
      const key = `${activeSessionId}:${pageNum}`;
      return optimisticByPage[key] ?? activeSession?.annotations[pageNum] ?? [];
    },
    [activeSessionId, optimisticByPage, activeSession?.annotations]
  );

  const handlePageInteract = useCallback(
    (pageNumber: number) => {
      if (pageNumber !== currentPage) {
        setCurrentPage(pageNumber);
      }
    },
    [currentPage]
  );

  const handleUpdatePageStrokes = useCallback(
    (pageNumber: number, nextStrokes: PdfStroke[], commitToDb: boolean) => {
      if (!activeSession) return;
      const sessionId = activeSession.id;
      const key = `${sessionId}:${pageNumber}`;
      const nextMap = { ...optimisticByPageRef.current, [key]: nextStrokes };
      optimisticByPageRef.current = nextMap;
      setOptimisticByPage(nextMap);

      if (commitToDb) {
        const merged: Record<number, PdfStroke[]> = { ...activeSession.annotations };
        const prefix = `${sessionId}:`;
        for (const [k, v] of Object.entries(nextMap)) {
          if (k.startsWith(prefix)) {
            merged[Number(k.slice(prefix.length))] = v;
          }
        }
        merged[pageNumber] = nextStrokes;
        void updatePdfSession(sessionId, { annotations: merged });
      }
    },
    [activeSession]
  );

  const handleClearPageRedo = useCallback((pageNumber: number) => {
    setRedoMap(prev => (prev[pageNumber]?.length ? { ...prev, [pageNumber]: [] } : prev));
  }, []);

  const currentStrokes = useMemo(
    () => getStrokesForPage(currentPage),
    [getStrokesForPage, currentPage]
  );

  const pageRedo = redoMap[currentPage] ?? [];

  const handleUndo = () => {
    if (!activeSession || currentStrokes.length === 0) return;
    const last = currentStrokes[currentStrokes.length - 1];
    const next = currentStrokes.slice(0, -1);
    setRedoMap(prev => ({ ...prev, [currentPage]: [...(prev[currentPage] ?? []), last] }));
    handleUpdatePageStrokes(currentPage, next, true);
  };

  const handleRedo = () => {
    if (!activeSession || pageRedo.length === 0) return;
    const nextStroke = pageRedo[pageRedo.length - 1];
    const next = [...currentStrokes, nextStroke];
    setRedoMap(prev => ({
      ...prev,
      [currentPage]: pageRedo.slice(0, -1),
    }));
    handleUpdatePageStrokes(currentPage, next, true);
  };

  const handleClearPageInk = () => {
    if (!activeSession || currentStrokes.length === 0) return;
    handleUpdatePageStrokes(currentPage, [], true);
    toast.success(`Cleared annotations on page ${currentPage}`);
  };

  const handleExportAnnotatedPage = () => {
    const pageEl = pageElementsRef.current.get(currentPage);
    const pdfC = pageEl?.querySelector<HTMLCanvasElement>('canvas[data-pdf-layer="pdf"]');
    if (!pdfC || pdfC.width === 0) {
      toast.info('Scroll to the page first before exporting');
      return;
    }
    const base = pageSizes[currentPage] ?? defaultPageSize;
    const out = document.createElement('canvas');
    out.width = pdfC.width;
    out.height = pdfC.height;
    const ctx = out.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(pdfC, 0, 0);
    ctx.save();
    ctx.setTransform(
      out.width / Math.max(1, base.width),
      0,
      0,
      out.height / Math.max(1, base.height),
      0,
      0
    );
    for (const stroke of currentStrokes) {
      renderPdfStroke(ctx, stroke, base.width, base.height);
    }
    ctx.restore();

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
    { id: 'pointer', icon: <MousePointer2 size={15} />, label: 'Scroll / Pan' },
    { id: 'laser', icon: <Sparkles size={15} />, label: 'Laser Pointer' },
    { id: 'marker', icon: <Highlighter size={15} />, label: 'Marker' },
    { id: 'pen', icon: <Pencil size={15} />, label: 'Pen' },
    { id: 'rect', icon: <Square size={15} />, label: 'Rectangle' },
    { id: 'circle', icon: <Circle size={15} />, label: 'Circle' },
    { id: 'line', icon: <Minus size={15} />, label: 'Line' },
    { id: 'arrow', icon: <ArrowUpRight size={15} />, label: 'Arrow' },
    { id: 'eraser', icon: <Eraser size={15} />, label: 'Eraser' },
  ];

  const drawCursor = spacePressed
    ? 'grab'
    : tool === 'pointer'
      ? 'grab'
      : tool === 'laser'
        ? 'none'
        : tool === 'eraser'
          ? `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20' viewBox='0 0 20 20'><circle cx='10' cy='10' r='8' fill='rgba(255,255,255,0.6)' stroke='%23ef4444' stroke-width='1.5'/></svg>") 10 10, cell`
          : tool === 'pen' || tool === 'marker'
            ? `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='22' height='22' viewBox='0 0 24 24' fill='none' stroke='%231a1a2e' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z' fill='white'/></svg>") 2 20, crosshair`
            : 'crosshair';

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

        {/* Page Tracker & Zoom Controls (up to 1000%) */}
        {activeSession && (
          <div className="hidden md:flex items-center gap-2">
            {/* Scroll-synced Page Indicator with optional jump */}
            <div
              className="flex items-center gap-1 bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded-[var(--radius-md)] px-1 py-0.5"
              title="Scroll smoothly to read pages, or enter a page number to jump"
            >
              <button
                type="button"
                onClick={() => scrollToPage(currentPage - 1)}
                disabled={currentPage <= 1}
                className="p-1 rounded hover:bg-[var(--color-surface)] disabled:opacity-35 cursor-pointer"
                title="Scroll to previous page"
              >
                <ChevronLeft size={14} />
              </button>
              <div className="flex items-center gap-1 px-1 text-xs tabular-nums text-[var(--color-text-primary)]">
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="Current page number"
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
                title="Scroll to next page"
              >
                <ChevronRight size={14} />
              </button>
            </div>

            {/* Zoom Control Pill + 25%–1000% Presets & Slider */}
            <div ref={zoomMenuRef} className="relative">
              <div className="flex items-center gap-1 bg-[var(--color-bg-tertiary)] border border-[var(--color-border)] rounded-[var(--radius-md)] px-1 py-0.5">
                <button
                  type="button"
                  onClick={() => stepZoom('out')}
                  disabled={zoom <= MIN_ZOOM}
                  className="p-1 rounded hover:bg-[var(--color-surface)] disabled:opacity-35 cursor-pointer"
                  title="Zoom out"
                >
                  <ZoomOut size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomMenuOpen(v => !v)}
                  className="text-xs px-1.5 py-0.5 rounded hover:bg-[var(--color-surface)] tabular-nums font-medium text-[var(--color-text-primary)] cursor-pointer min-w-[46px] text-center"
                  title="Click to jump up to 1000% zoom (or use Ctrl+Scroll)"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => stepZoom('in')}
                  disabled={zoom >= MAX_ZOOM}
                  className="p-1 rounded hover:bg-[var(--color-surface)] disabled:opacity-35 cursor-pointer"
                  title="Zoom in (up to 1000%)"
                >
                  <ZoomIn size={14} />
                </button>
                <button
                  type="button"
                  onClick={handleFitWidth}
                  className="p-1 rounded hover:bg-[var(--color-surface)] text-[var(--color-text-secondary)] cursor-pointer"
                  title="Fit page to screen width"
                >
                  <Maximize2 size={13} />
                </button>
              </div>

              {zoomMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-60 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface-raised)] shadow-[var(--shadow-panel)] p-3 z-50 space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] font-medium text-[var(--color-text-secondary)]">
                    <span>Zoom Level</span>
                    <span className="tabular-nums text-[var(--color-accent)] font-semibold">
                      {Math.round(zoom * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={Math.round(MIN_ZOOM * 100)}
                    max={Math.round(MAX_ZOOM * 100)}
                    step={5}
                    value={Math.round(zoom * 100)}
                    onChange={e => applyZoom(Number(e.target.value) / 100)}
                    className="w-full accent-[var(--color-accent)] cursor-pointer"
                  />
                  <div className="grid grid-cols-4 gap-1">
                    {ZOOM_PRESETS.map(p => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => {
                          applyZoom(p);
                          setZoomMenuOpen(false);
                        }}
                        className={cn(
                          'px-1.5 py-1 rounded text-[11px] tabular-nums cursor-pointer transition-colors border',
                          Math.abs(zoom - p) < 0.04
                            ? 'bg-[var(--color-accent)] text-white border-[var(--color-accent)] font-medium'
                            : 'bg-[var(--color-bg-primary)] text-[var(--color-text-secondary)] border-[var(--color-border)] hover:bg-[var(--color-bg-hover)]'
                        )}
                      >
                        {Math.round(p * 100)}%
                      </button>
                    ))}
                  </div>
                </div>
              )}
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
            disabled={currentStrokes.length === 0}
            className="p-1.5 rounded text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] disabled:opacity-35 cursor-pointer"
            title={`Undo annotation on page ${currentPage}`}
          >
            <Undo2 size={15} />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={pageRedo.length === 0}
            className="p-1.5 rounded text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] disabled:opacity-35 cursor-pointer"
            title={`Redo annotation on page ${currentPage}`}
          >
            <Redo2 size={15} />
          </button>
          <button
            type="button"
            onClick={handleClearPageInk}
            disabled={currentStrokes.length === 0}
            className="p-1.5 rounded text-[var(--color-text-secondary)] hover:text-[var(--color-error)] hover:bg-[var(--color-error-bg)] disabled:opacity-35 cursor-pointer"
            title={`Clear annotations on page ${currentPage}`}
          >
            <Trash2 size={15} />
          </button>
          <button
            type="button"
            onClick={handleExportAnnotatedPage}
            className="flex items-center gap-1 px-2 py-1 rounded border border-[var(--color-border)] text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
            title={`Save annotated page ${currentPage} as PNG`}
          >
            <Download size={13} />
            <span className="hidden sm:inline">Save Page</span>
          </button>
        </div>
      )}

      {/* Main Split: Continuous Vertical PDF Reader + Right Explanation Sidebar */}
      <div className="flex-1 flex overflow-hidden relative">
        <main
          ref={viewportRef}
          onScroll={handleViewportScroll}
          className="flex-1 overflow-auto p-4 md:p-8 custom-scrollbar relative"
          onWheel={e => {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
              applyZoom(zoom * factor, { x: e.clientX, y: e.clientY });
            }
          }}
        >
          {!activeSession ? (
            <div className="min-h-full flex items-center justify-center">
              <div className="max-w-md w-full bg-[var(--color-surface-raised)] border border-[var(--color-border)] rounded-[var(--radius-lg)] shadow-[var(--shadow-panel)] p-8 text-center">
                <div className="w-12 h-12 rounded-[var(--radius-md)] bg-[var(--color-accent-light)] text-[var(--color-accent)] flex items-center justify-center mx-auto mb-4">
                  <Upload size={22} />
                </div>
                <h2 className="text-lg font-semibold text-[var(--color-text-primary)] mb-1.5">
                  Import a PDF to Teach &amp; Annotate
                </h2>
                <p className="text-sm text-[var(--color-text-tertiary)] mb-5">
                  Drop any lecture slides, textbook chapter, or worksheet here. Scroll continuously across pages, zoom up to 1000%, highlight with markers, and write explanations in the right sidebar.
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
                <PdfPageCanvas
                  key={`${activeSession.id}:${pageNum}`}
                  sessionId={activeSession.id}
                  pdfDoc={pdfDoc}
                  pageNumber={pageNum}
                  totalPages={totalPages}
                  baseSize={pageSizes[pageNum] ?? defaultPageSize}
                  zoom={zoom}
                  isNearViewport={nearPages.has(pageNum) || pageNum === currentPage}
                  strokes={getStrokesForPage(pageNum)}
                  tool={tool}
                  color={color}
                  strokeSize={strokeSize}
                  spacePressed={spacePressed}
                  drawCursor={drawCursor}
                  viewportRef={viewportRef}
                  onPageInteract={handlePageInteract}
                  onUpdatePageStrokes={handleUpdatePageStrokes}
                  onClearPageRedo={handleClearPageRedo}
                  registerPageElement={registerPageElement}
                />
              ))}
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

        {/* Right Collapsible Sidebar — Explain PDF Content + Key Points + Rough Work */}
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
                  value={explanationDraft}
                  onChange={e => handleExplanationChange(e.target.value)}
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
