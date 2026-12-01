'use client';

import React, { useRef, useState, useCallback, useEffect } from 'react';
import Link from 'next/link';
import { useTheme } from '@/frontend/contexts/ThemeProvider';
import { BrandLogo } from '@/frontend/components/ui/BrandLogo';
import { cn, generateId } from '@/shared/utils';
import {
  ArrowLeft,
  MousePointer2,
  Hand,
  Pencil,
  Highlighter,
  Square,
  Diamond,
  Circle,
  Minus,
  ArrowUpRight,
  Type,
  StickyNote,
  Image as ImageIcon,
  Eraser,
  Undo2,
  Redo2,
  Trash2,
  Download,
  Sun,
  Moon,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Grid,
  SlidersHorizontal,
  X,
  Copy,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { toast } from 'sonner';

/* ─── Types ──────────────────────────────────────────────────────── */

type Tool =
  | 'select'
  | 'hand'
  | 'pen'
  | 'highlighter'
  | 'rect'
  | 'diamond'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'text'
  | 'sticky'
  | 'eraser';

type StrokeStyle = 'solid' | 'dashed' | 'rough';
type FontKind = 'sans' | 'handwritten' | 'mono';
type GridStyle = 'dots' | 'grid' | 'none';

interface Point {
  x: number;
  y: number;
}

interface BoardElement {
  id: string;
  type: Exclude<Tool, 'select' | 'hand' | 'eraser'> | 'image';
  x: number;
  y: number;
  width: number;
  height: number;
  points: Point[];
  color: string;
  fillColor?: string;
  fillEnabled?: boolean;
  strokeWidth: number;
  strokeStyle: StrokeStyle;
  opacity: number;
  text?: string;
  font?: FontKind;
  fontSize?: number;
  src?: string;
}

/* ─── Constants ──────────────────────────────────────────────────── */

const STORAGE_KEY = 'scratchpen-whiteboard-v1';

const COLORS = [
  '#1a1a2e',
  '#475569',
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#06b6d4',
  '#3b82f6',
  '#4f46e5',
  '#a855f7',
  '#ec4899',
  '#ffffff',
];

const STICKY_COLORS = ['#fef08a', '#bbf7d0', '#bae6fd', '#e9d5ff', '#fecdd3', '#fed7aa'];

const STROKE_WIDTHS = [
  { label: 'Thin', value: 2 },
  { label: 'Medium', value: 4 },
  { label: 'Thick', value: 8 },
  { label: 'Marker', value: 16 },
];

const TOOL_GROUPS: {
  id: Tool;
  label: string;
  shortcut: string;
  icon: React.ReactNode;
  dividerAfter?: boolean;
}[] = [
  { id: 'select', label: 'Select & Move', shortcut: 'V', icon: <MousePointer2 size={15} /> },
  { id: 'hand', label: 'Hand / Pan', shortcut: 'H', icon: <Hand size={15} />, dividerAfter: true },
  { id: 'pen', label: 'Pen', shortcut: 'P', icon: <Pencil size={15} /> },
  { id: 'highlighter', label: 'Highlighter', shortcut: 'M', icon: <Highlighter size={15} /> },
  { id: 'line', label: 'Line', shortcut: 'L', icon: <Minus size={15} /> },
  { id: 'arrow', label: 'Arrow', shortcut: 'A', icon: <ArrowUpRight size={15} /> },
  { id: 'rect', label: 'Rectangle', shortcut: 'R', icon: <Square size={15} /> },
  { id: 'diamond', label: 'Diamond', shortcut: 'D', icon: <Diamond size={15} /> },
  { id: 'ellipse', label: 'Ellipse', shortcut: 'O', icon: <Circle size={15} />, dividerAfter: true },
  { id: 'text', label: 'Multi-line Text', shortcut: 'T', icon: <Type size={15} /> },
  { id: 'sticky', label: 'Sticky Note', shortcut: 'S', icon: <StickyNote size={15} /> },
  { id: 'eraser', label: 'Eraser', shortcut: 'E', icon: <Eraser size={15} /> },
];

const imageCache = new Map<string, HTMLImageElement>();

/* ─── Rendering Helpers ──────────────────────────────────────────── */

function getFontCss(font: FontKind | undefined, size: number): string {
  switch (font) {
    case 'handwritten':
      return `${size}px "Segoe Print", "Comic Sans MS", cursive`;
    case 'mono':
      return `${size}px "JetBrains Mono", "Fira Code", ui-monospace, monospace`;
    case 'sans':
    default:
      return `${size}px "Inter", system-ui, -apple-system, sans-serif`;
  }
}

function drawArrowhead(ctx: CanvasRenderingContext2D, from: Point, to: Point, width: number) {
  const headLen = Math.max(width * 3.2, 13);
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

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const rawLines = text.split('\n');
  const out: string[] = [];
  for (const raw of rawLines) {
    if (!raw) {
      out.push('');
      continue;
    }
    const words = raw.split(' ');
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (ctx.measureText(candidate).width > maxWidth && line) {
        out.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    out.push(line);
  }
  return out;
}

function renderElement(
  ctx: CanvasRenderingContext2D,
  el: BoardElement,
  onImgLoad?: () => void
) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const isHL = el.type === 'highlighter';
  ctx.globalAlpha = isHL ? Math.min(0.4, el.opacity / 100) : Math.max(0.05, el.opacity / 100);
  ctx.strokeStyle = el.color;
  ctx.fillStyle = el.color;
  ctx.lineWidth = isHL ? Math.max(el.strokeWidth * 3.5, 14) : el.strokeWidth;

  if (el.strokeStyle === 'dashed') {
    ctx.setLineDash([8, 6]);
  } else {
    ctx.setLineDash([]);
  }

  const x = Math.min(el.x, el.x + el.width);
  const y = Math.min(el.y, el.y + el.height);
  const w = Math.abs(el.width);
  const h = Math.abs(el.height);

  switch (el.type) {
    case 'pen':
    case 'highlighter': {
      if (el.points.length === 1) {
        ctx.beginPath();
        ctx.arc(el.points[0].x, el.points[0].y, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
      } else if (el.points.length > 1) {
        ctx.beginPath();
        ctx.moveTo(el.points[0].x, el.points[0].y);
        for (let i = 1; i < el.points.length - 1; i++) {
          const mx = (el.points[i].x + el.points[i + 1].x) / 2;
          const my = (el.points[i].y + el.points[i + 1].y) / 2;
          ctx.quadraticCurveTo(el.points[i].x, el.points[i].y, mx, my);
        }
        ctx.lineTo(el.points[el.points.length - 1].x, el.points[el.points.length - 1].y);
        ctx.stroke();
      }
      break;
    }

    case 'line':
    case 'arrow': {
      if (el.points.length >= 2) {
        const p0 = el.points[0];
        const p1 = el.points[el.points.length - 1];
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
        if (el.type === 'arrow') {
          ctx.setLineDash([]);
          drawArrowhead(ctx, p0, p1, ctx.lineWidth);
        }
      }
      break;
    }

    case 'rect': {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 8);
      if (el.fillEnabled) {
        ctx.save();
        ctx.fillStyle = el.fillColor || `${el.color}22`;
        ctx.fill();
        ctx.restore();
      }
      ctx.stroke();
      if (el.strokeStyle === 'rough') {
        ctx.lineWidth = Math.max(1, ctx.lineWidth * 0.65);
        ctx.beginPath();
        ctx.roundRect(x + 2, y - 1.5, w - 3, h + 3, 8);
        ctx.stroke();
      }
      break;
    }

    case 'diamond': {
      const cx = x + w / 2;
      const cy = y + h / 2;
      ctx.beginPath();
      ctx.moveTo(cx, y);
      ctx.lineTo(x + w, cy);
      ctx.lineTo(cx, y + h);
      ctx.lineTo(x, cy);
      ctx.closePath();
      if (el.fillEnabled) {
        ctx.save();
        ctx.fillStyle = el.fillColor || `${el.color}22`;
        ctx.fill();
        ctx.restore();
      }
      ctx.stroke();
      break;
    }

    case 'ellipse': {
      const cx = x + w / 2;
      const cy = y + h / 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(w / 2, 1), Math.max(h / 2, 1), 0, 0, Math.PI * 2);
      if (el.fillEnabled) {
        ctx.save();
        ctx.fillStyle = el.fillColor || `${el.color}22`;
        ctx.fill();
        ctx.restore();
      }
      ctx.stroke();
      break;
    }

    case 'text': {
      const fontSize = el.fontSize ?? 18;
      ctx.font = getFontCss(el.font, fontSize);
      ctx.fillStyle = el.color;
      ctx.textBaseline = 'top';
      const lines = (el.text ?? '').split('\n');
      lines.forEach((line, idx) => {
        ctx.fillText(line, el.x, el.y + idx * (fontSize * 1.4));
      });
      break;
    }

    case 'sticky': {
      const sw = Math.max(w, 160);
      const sh = Math.max(h, 120);
      ctx.save();
      ctx.shadowColor = 'rgba(15, 23, 42, 0.14)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 5;
      ctx.beginPath();
      ctx.roundRect(x, y, sw, sh, 8);
      ctx.fillStyle = el.fillColor || '#fef08a';
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(x, y, sw, sh, 8);
      ctx.stroke();

      const fontSize = el.fontSize ?? 15;
      ctx.font = getFontCss(el.font ?? 'handwritten', fontSize);
      ctx.fillStyle = '#1f2937';
      ctx.textBaseline = 'top';
      const wrapped = wrapLines(ctx, el.text || '', sw - 24);
      wrapped.forEach((line, idx) => {
        ctx.fillText(line, x + 12, y + 12 + idx * (fontSize * 1.4));
      });
      break;
    }

    case 'image': {
      if (!el.src) break;
      let img = imageCache.get(el.src);
      if (!img) {
        img = new Image();
        img.src = el.src;
        img.onload = () => onImgLoad?.();
        imageCache.set(el.src, img);
      }
      if (img.complete && img.naturalWidth > 0) {
        ctx.drawImage(img, x, y, w, h);
      }
      break;
    }
  }

  ctx.restore();
}

function getBounds(el: BoardElement): { x: number; y: number; width: number; height: number } {
  if ((el.type === 'pen' || el.type === 'highlighter' || el.type === 'line' || el.type === 'arrow') && el.points.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of el.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return {
      x: minX - 6,
      y: minY - 6,
      width: Math.max(maxX - minX + 12, 18),
      height: Math.max(maxY - minY + 12, 18),
    };
  }

  if (el.type === 'text') {
    const fontSize = el.fontSize ?? 18;
    const lines = (el.text ?? 'Text').split('\n');
    const longest = Math.max(...lines.map(l => l.length), 4);
    return {
      x: el.x - 4,
      y: el.y - 4,
      width: Math.max(el.width, longest * fontSize * 0.58 + 16),
      height: Math.max(el.height, lines.length * fontSize * 1.4 + 10),
    };
  }

  return {
    x: Math.min(el.x, el.x + el.width),
    y: Math.min(el.y, el.y + el.height),
    width: Math.max(Math.abs(el.width), el.type === 'sticky' ? 160 : 20),
    height: Math.max(Math.abs(el.height), el.type === 'sticky' ? 120 : 20),
  };
}

function hitTest(el: BoardElement, px: number, py: number): boolean {
  const b = getBounds(el);
  const pad = 10;
  return px >= b.x - pad && px <= b.x + b.width + pad && py >= b.y - pad && py <= b.y + b.height + pad;
}

/* ─── Component ──────────────────────────────────────────────────── */

export function DrawPage() {
  const { resolvedTheme, setTheme } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Persistent board state
  const [boardTitle, setBoardTitle] = useState('Quick Whiteboard');
  const [elements, setElements] = useState<BoardElement[]>([]);
  const [undoStack, setUndoStack] = useState<BoardElement[][]>([]);
  const [redoStack, setRedoStack] = useState<BoardElement[][]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Active tool & style
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState('#1a1a2e');
  const [fillColor, setFillColor] = useState('#fef08a');
  const [fillEnabled, setFillEnabled] = useState(false);
  const [strokeWidth, setStrokeWidth] = useState(4);
  const [strokeStyle, setStrokeStyle] = useState<StrokeStyle>('solid');
  const [opacity, setOpacity] = useState(100);
  const [font, setFont] = useState<FontKind>('sans');
  const [fontSize, setFontSize] = useState(18);
  const [gridStyle, setGridStyle] = useState<GridStyle>('dots');
  const [showInspector, setShowInspector] = useState(true);

  // Pan & Zoom
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });

  // Multi-line Text / Sticky Note live editor overlay
  const [textDraft, setTextDraft] = useState<{
    existingId?: string;
    isSticky: boolean;
    x: number;
    y: number;
    width: number;
    height: number;
    value: string;
    color: string;
    fillColor: string;
    font: FontKind;
    fontSize: number;
  } | null>(null);

  // Live drawing / dragging refs
  const draftRef = useRef<BoardElement | null>(null);
  const isDrawingRef = useRef(false);
  const isPanningRef = useRef(false);
  const panStartRef = useRef({ clientX: 0, clientY: 0, panX: 0, panY: 0 });
  const dragMoveRef = useRef<{
    id: string;
    mode: 'move' | 'resize';
    startWorld: Point;
    orig: BoardElement;
  } | null>(null);
  const redrawRef = useRef<() => void>(() => {});
  const hydratedRef = useRef(false);

  // Load saved board on client mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { title?: string; elements?: BoardElement[] };
        if (parsed.title) queueMicrotask(() => setBoardTitle(parsed.title!));
        if (Array.isArray(parsed.elements)) queueMicrotask(() => setElements(parsed.elements!));
      }
    } catch {
      // Ignore corrupt storage
    } finally {
      hydratedRef.current = true;
    }
  }, []);

  // Auto-save board to localStorage
  useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ title: boardTitle, elements }));
    } catch {
      // Ignore quota errors
    }
  }, [boardTitle, elements]);

  const commitElements = useCallback(
    (next: BoardElement[]) => {
      setUndoStack(prev => [...prev, elements]);
      setRedoStack([]);
      setElements(next);
    },
    [elements]
  );

  // Canvas backing buffer + full redraw
  const redrawAll = useCallback(() => {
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

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    ctx.translate(pan.x, pan.y);
    ctx.scale(zoom, zoom);

    for (const el of elements) {
      renderElement(ctx, el, () => redrawRef.current());
    }

    if (draftRef.current) {
      renderElement(ctx, draftRef.current);
    }

    if (selectedId) {
      const sel = elements.find(e => e.id === selectedId);
      if (sel) {
        const b = getBounds(sel);
        ctx.save();
        ctx.strokeStyle = '#4f46e5';
        ctx.lineWidth = 1.5 / zoom;
        ctx.setLineDash([5 / zoom, 4 / zoom]);
        ctx.strokeRect(b.x - 4, b.y - 4, b.width + 8, b.height + 8);
        ctx.setLineDash([]);
        // Bottom-right resize handle
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#4f46e5';
        ctx.lineWidth = 1.5 / zoom;
        ctx.fillRect(b.x + b.width - 1, b.y + b.height - 1, 9 / zoom, 9 / zoom);
        ctx.strokeRect(b.x + b.width - 1, b.y + b.height - 1, 9 / zoom, 9 / zoom);
        ctx.restore();
      }
    }

    ctx.restore();
  }, [elements, pan, zoom, selectedId]);

  useEffect(() => {
    redrawRef.current = redrawAll;
    redrawAll();
  }, [redrawAll]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(() => redrawRef.current());
    obs.observe(container);
    return () => obs.disconnect();
  }, []);

  const clientToWorld = useCallback(
    (clientX: number, clientY: number): Point => {
      const canvas = canvasRef.current!;
      const rect = canvas.getBoundingClientRect();
      return {
        x: (clientX - rect.left - pan.x) / zoom,
        y: (clientY - rect.top - pan.y) / zoom,
      };
    },
    [pan, zoom]
  );

  // Commit multi-line text / sticky textarea back into elements
  const commitTextDraft = useCallback(() => {
    if (!textDraft) return;
    const content = textDraft.value;
    if (!content.trim() && !textDraft.isSticky) {
      if (textDraft.existingId) {
        commitElements(elements.filter(e => e.id !== textDraft.existingId));
      }
      setTextDraft(null);
      return;
    }

    if (textDraft.existingId) {
      commitElements(
        elements.map(e =>
          e.id === textDraft.existingId
            ? {
                ...e,
                text: content,
                color: textDraft.color,
                fillColor: textDraft.fillColor,
                font: textDraft.font,
                fontSize: textDraft.fontSize,
              }
            : e
        )
      );
    } else {
      const el: BoardElement = {
        id: generateId(),
        type: textDraft.isSticky ? 'sticky' : 'text',
        x: textDraft.x,
        y: textDraft.y,
        width: textDraft.isSticky ? 200 : 220,
        height: textDraft.isSticky ? 140 : 40,
        points: [],
        color: textDraft.color,
        fillColor: textDraft.fillColor,
        fillEnabled: textDraft.isSticky,
        strokeWidth,
        strokeStyle,
        opacity,
        text: content,
        font: textDraft.font,
        fontSize: textDraft.fontSize,
      };
      commitElements([...elements, el]);
      setSelectedId(el.id);
    }
    setTextDraft(null);
  }, [textDraft, commitElements, elements, strokeWidth, strokeStyle, opacity]);

  // Pointer handlers
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (textDraft) {
      commitTextDraft();
    }

    const pt = clientToWorld(e.clientX, e.clientY);

    // Pan with Hand tool or middle mouse button
    if (tool === 'hand' || e.button === 1) {
      isPanningRef.current = true;
      panStartRef.current = {
        clientX: e.clientX,
        clientY: e.clientY,
        panX: pan.x,
        panY: pan.y,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    // Select / Move / Resize
    if (tool === 'select') {
      if (selectedId) {
        const currentSel = elements.find(el => el.id === selectedId);
        if (currentSel) {
          const b = getBounds(currentSel);
          if (
            Math.abs(pt.x - (b.x + b.width + 4)) < 14 / zoom &&
            Math.abs(pt.y - (b.y + b.height + 4)) < 14 / zoom
          ) {
            dragMoveRef.current = {
              id: currentSel.id,
              mode: 'resize',
              startWorld: pt,
              orig: structuredClone(currentSel),
            };
            e.currentTarget.setPointerCapture(e.pointerId);
            return;
          }
        }
      }

      const hit = [...elements].reverse().find(el => hitTest(el, pt.x, pt.y));
      if (hit) {
        setSelectedId(hit.id);
        dragMoveRef.current = {
          id: hit.id,
          mode: 'move',
          startWorld: pt,
          orig: structuredClone(hit),
        };
        e.currentTarget.setPointerCapture(e.pointerId);
      } else {
        setSelectedId(null);
      }
      return;
    }

    // Multi-line Text or Sticky Note
    if (tool === 'text' || tool === 'sticky') {
      const isSticky = tool === 'sticky';
      setTextDraft({
        isSticky,
        x: pt.x,
        y: pt.y,
        width: isSticky ? 200 : 240,
        height: isSticky ? 140 : 88,
        value: '',
        color,
        fillColor: isSticky ? (STICKY_COLORS.includes(fillColor) ? fillColor : '#fef08a') : fillColor,
        font: isSticky ? 'handwritten' : font,
        fontSize: isSticky ? 15 : fontSize,
      });
      return;
    }

    // Eraser
    if (tool === 'eraser') {
      isDrawingRef.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      const hit = [...elements].reverse().find(el => hitTest(el, pt.x, pt.y));
      if (hit) {
        commitElements(elements.filter(el => el.id !== hit.id));
        if (selectedId === hit.id) setSelectedId(null);
      }
      return;
    }

    // Freehand / Shapes
    isDrawingRef.current = true;
    setSelectedId(null);
    e.currentTarget.setPointerCapture(e.pointerId);

    draftRef.current = {
      id: generateId(),
      type: tool,
      x: pt.x,
      y: pt.y,
      width: 0,
      height: 0,
      points: [pt],
      color,
      fillColor,
      fillEnabled,
      strokeWidth,
      strokeStyle,
      opacity,
    };
    redrawAll();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isPanningRef.current) {
      setPan({
        x: panStartRef.current.panX + (e.clientX - panStartRef.current.clientX),
        y: panStartRef.current.panY + (e.clientY - panStartRef.current.clientY),
      });
      return;
    }

    const pt = clientToWorld(e.clientX, e.clientY);

    if (dragMoveRef.current) {
      const { id, mode, startWorld, orig } = dragMoveRef.current;
      const dx = pt.x - startWorld.x;
      const dy = pt.y - startWorld.y;
      setElements(prev =>
        prev.map(el => {
          if (el.id !== id) return el;
          if (mode === 'move') {
            return {
              ...orig,
              x: orig.x + dx,
              y: orig.y + dy,
              points: orig.points.map(p => ({ x: p.x + dx, y: p.y + dy })),
            };
          }
          return {
            ...orig,
            width: Math.max(24, orig.width + dx),
            height: Math.max(24, orig.height + dy),
          };
        })
      );
      return;
    }

    if (tool === 'eraser' && isDrawingRef.current) {
      const hit = [...elements].reverse().find(el => hitTest(el, pt.x, pt.y));
      if (hit) {
        commitElements(elements.filter(el => el.id !== hit.id));
      }
      return;
    }

    if (!isDrawingRef.current || !draftRef.current) return;
    const d = draftRef.current;
    if (d.type === 'pen' || d.type === 'highlighter') {
      d.points.push(pt);
    } else if (d.type === 'line' || d.type === 'arrow') {
      d.points = [d.points[0], pt];
    } else {
      d.width = pt.x - d.x;
      d.height = pt.y - d.y;
    }
    redrawAll();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    if (isPanningRef.current) {
      isPanningRef.current = false;
      return;
    }

    if (dragMoveRef.current) {
      setUndoStack(prev => [...prev, elements]);
      setRedoStack([]);
      dragMoveRef.current = null;
      return;
    }

    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;

    if (tool === 'eraser') return;
    const d = draftRef.current;
    draftRef.current = null;
    if (!d) return;

    if (d.type === 'rect' || d.type === 'diamond' || d.type === 'ellipse') {
      const nx = Math.min(d.x, d.x + d.width);
      const ny = Math.min(d.y, d.y + d.height);
      const nw = Math.abs(d.width);
      const nh = Math.abs(d.height);
      if (nw < 3 && nh < 3) {
        redrawAll();
        return;
      }
      d.x = nx;
      d.y = ny;
      d.width = nw;
      d.height = nh;
    }

    commitElements([...elements, d]);
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pt = clientToWorld(e.clientX, e.clientY);
    const hit = [...elements].reverse().find(el => hitTest(el, pt.x, pt.y));
    if (hit && (hit.type === 'text' || hit.type === 'sticky')) {
      const b = getBounds(hit);
      setTextDraft({
        existingId: hit.id,
        isSticky: hit.type === 'sticky',
        x: hit.x,
        y: hit.y,
        width: Math.max(b.width, 200),
        height: Math.max(b.height, 96),
        value: hit.text ?? '',
        color: hit.color,
        fillColor: hit.fillColor ?? '#fef08a',
        font: hit.font ?? 'sans',
        fontSize: hit.fontSize ?? 18,
      });
    }
  };

  // Undo / Redo / Clear / Image Upload / Export
  const undo = useCallback(() => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack(r => [...r, elements]);
    setUndoStack(u => u.slice(0, -1));
    setElements(prev);
    setSelectedId(null);
  }, [undoStack, elements]);

  const redo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack(u => [...u, elements]);
    setRedoStack(r => r.slice(0, -1));
    setElements(next);
    setSelectedId(null);
  }, [redoStack, elements]);

  const clearBoard = useCallback(() => {
    if (elements.length === 0) return;
    if (window.confirm('Clear all items on the whiteboard?')) {
      commitElements([]);
      setSelectedId(null);
      toast.success('Whiteboard cleared');
    }
  }, [elements.length, commitElements]);

  const handleImageInsert = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      const src = ev.target?.result as string;
      if (!src) return;
      const img = new Image();
      img.onload = () => {
        const maxW = 360;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const rect = containerRef.current?.getBoundingClientRect();
        const cx = ((rect?.width ?? 800) / 2 - pan.x) / zoom - w / 2;
        const cy = ((rect?.height ?? 600) / 2 - pan.y) / zoom - h / 2;
        const el: BoardElement = {
          id: generateId(),
          type: 'image',
          x: cx,
          y: cy,
          width: w,
          height: h,
          points: [],
          color,
          strokeWidth,
          strokeStyle,
          opacity,
          src,
        };
        commitElements([...elements, el]);
        setSelectedId(el.id);
        setTool('select');
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const exportPNG = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const tmp = document.createElement('canvas');
    tmp.width = canvas.width;
    tmp.height = canvas.height;
    const ctx = tmp.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = resolvedTheme === 'dark' ? '#0f0f13' : '#ffffff';
    ctx.fillRect(0, 0, tmp.width, tmp.height);
    ctx.drawImage(canvas, 0, 0);
    const link = document.createElement('a');
    link.download = `scratchpen-whiteboard-${Date.now()}.png`;
    link.href = tmp.toDataURL('image/png');
    link.click();
    toast.success('Exported whiteboard as PNG');
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
        return;
      }
      if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        redo();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        commitElements(elements.filter(el => el.id !== selectedId));
        setSelectedId(null);
        return;
      }
      if (!mod) {
        const map: Record<string, Tool> = {
          v: 'select',
          h: 'hand',
          p: 'pen',
          m: 'highlighter',
          l: 'line',
          a: 'arrow',
          r: 'rect',
          d: 'diamond',
          o: 'ellipse',
          t: 'text',
          s: 'sticky',
          e: 'eraser',
        };
        const mapped = map[e.key.toLowerCase()];
        if (mapped) setTool(mapped);
        if (e.key.toLowerCase() === 'i') fileInputRef.current?.click();
        if (e.key.toLowerCase() === 'g') {
          setGridStyle(g => (g === 'dots' ? 'grid' : g === 'grid' ? 'none' : 'dots'));
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, selectedId, elements, commitElements]);

  // Apply style changes to currently selected element too
  const applyStylePatch = (patch: Partial<BoardElement>) => {
    if (!selectedId) return;
    commitElements(elements.map(el => (el.id === selectedId ? { ...el, ...patch } : el)));
  };

  const selectedElement = selectedId ? elements.find(el => el.id === selectedId) ?? null : null;

  const canvasCursor =
    tool === 'hand'
      ? 'grab'
      : tool === 'select'
        ? 'default'
        : tool === 'text'
          ? 'text'
          : tool === 'eraser'
            ? `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20' viewBox='0 0 20 20'><circle cx='10' cy='10' r='8' fill='rgba(255,255,255,0.6)' stroke='%23ef4444' stroke-width='1.5'/></svg>") 10 10, cell`
            : `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='22' height='22' viewBox='0 0 24 24' fill='none' stroke='%231a1a2e' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z' fill='white'/></svg>") 2 20, crosshair`;

  return (
    <div className="h-screen flex flex-col bg-[var(--color-bg-primary)] overflow-hidden">
      {/* Top Navbar */}
      <header className="flex items-center justify-between px-4 py-2 border-b border-[var(--color-border)] bg-[var(--color-surface)] shrink-0 z-30 gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/"
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] transition-colors"
            title="Back to Home"
          >
            <ArrowLeft size={18} />
          </Link>
          <BrandLogo size="sm" />
          <input
            type="text"
            value={boardTitle}
            onChange={e => setBoardTitle(e.target.value)}
            className="text-sm font-semibold bg-transparent text-[var(--color-text-primary)] outline-none border-b border-transparent focus:border-[var(--color-accent)] px-1 py-0.5 max-w-[180px] truncate"
            placeholder="Whiteboard Title"
          />
        </div>

        {/* Center Floating-Style Tool Pill */}
        <div className="hidden lg:flex items-center gap-0.5 bg-[var(--color-bg-secondary)] border border-[var(--color-border)] rounded-[var(--radius-lg)] px-1.5 py-1 shadow-xs">
          {TOOL_GROUPS.map(t => (
            <React.Fragment key={t.id}>
              <button
                type="button"
                onClick={() => setTool(t.id)}
                title={`${t.label} (${t.shortcut})`}
                className={cn(
                  'relative flex items-center justify-center w-8 h-8 rounded-[var(--radius-sm)] transition-colors cursor-pointer',
                  tool === t.id
                    ? 'bg-[var(--color-accent)] text-white shadow-xs'
                    : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)]'
                )}
              >
                {t.icon}
              </button>
              {t.dividerAfter && <div className="w-px h-5 bg-[var(--color-border)] mx-0.5" />}
            </React.Fragment>
          ))}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Insert Image (I)"
            className="flex items-center justify-center w-8 h-8 rounded-[var(--radius-sm)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] hover:text-[var(--color-text-primary)] cursor-pointer"
          >
            <ImageIcon size={15} />
          </button>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowInspector(v => !v)}
            className={cn(
              'p-1.5 rounded-[var(--radius-sm)] transition-colors cursor-pointer',
              showInspector
                ? 'bg-[var(--color-accent-light)] text-[var(--color-accent)]'
                : 'text-[var(--color-text-tertiary)] hover:bg-[var(--color-bg-hover)]'
            )}
            title="Toggle style panel"
          >
            <SlidersHorizontal size={16} />
          </button>

          <button
            type="button"
            onClick={clearBoard}
            disabled={elements.length === 0}
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-tertiary)] hover:text-[var(--color-error)] hover:bg-[var(--color-error-bg)] disabled:opacity-35 cursor-pointer"
            title="Clear whiteboard"
          >
            <Trash2 size={16} />
          </button>

          <button
            type="button"
            onClick={exportPNG}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--color-border)] text-xs font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
            title="Export as PNG"
          >
            <Download size={14} />
            <span className="hidden sm:inline">Export</span>
          </button>

          <button
            type="button"
            onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
            title="Toggle theme"
          >
            {resolvedTheme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        </div>
      </header>

      {/* Mobile / Tablet Tool Strip */}
      <div className="flex lg:hidden items-center gap-1 px-3 py-1.5 border-b border-[var(--color-border)] bg-[var(--color-surface)] overflow-x-auto no-scrollbar shrink-0">
        {TOOL_GROUPS.map(t => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTool(t.id)}
            title={t.label}
            className={cn(
              'p-1.5 rounded-[var(--radius-sm)] shrink-0 cursor-pointer',
              tool === t.id
                ? 'bg-[var(--color-accent)] text-white'
                : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
            )}
          >
            {t.icon}
          </button>
        ))}
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="p-1.5 rounded-[var(--radius-sm)] shrink-0 text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
          title="Insert Image"
        >
          <ImageIcon size={15} />
        </button>
      </div>

      {/* Main Whiteboard Stage */}
      <div
        ref={containerRef}
        className={cn('flex-1 relative overflow-hidden', gridStyle === 'dots' && 'wb-dotted-bg')}
        style={
          gridStyle === 'grid'
            ? {
                backgroundImage:
                  'linear-gradient(to right, rgba(148,163,184,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.12) 1px, transparent 1px)',
                backgroundSize: '24px 24px',
              }
            : undefined
        }
        onWheel={e => {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.1 : -0.1;
            setZoom(z => Math.min(2.5, Math.max(0.4, Number((z + delta).toFixed(2)))));
          }
        }}
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={handleDoubleClick}
          className="absolute inset-0 w-full h-full block touch-none"
          style={{ cursor: canvasCursor }}
        />

        {/* Floating Style & Properties Panel */}
        {showInspector && (
          <div className="absolute left-3 top-3 z-20 w-[215px] bg-[var(--color-surface-raised)] border border-[var(--color-border)] rounded-[var(--radius-lg)] shadow-[var(--shadow-panel)] p-3 text-xs space-y-3 max-h-[calc(100%-80px)] overflow-y-auto custom-scrollbar">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--color-text-primary)]">
                {selectedElement ? 'Selected Element' : 'Brush & Style'}
              </span>
              <button
                type="button"
                onClick={() => setShowInspector(false)}
                className="p-0.5 rounded text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] cursor-pointer"
              >
                <X size={13} />
              </button>
            </div>

            {/* Colors */}
            <div>
              <p className="text-[11px] text-[var(--color-text-secondary)] mb-1.5">Color</p>
              <div className="grid grid-cols-6 gap-1.5">
                {COLORS.map(c => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      setColor(c);
                      applyStylePatch({ color: c });
                    }}
                    className={cn(
                      'w-6 h-6 rounded-[var(--radius-sm)] border cursor-pointer transition-transform hover:scale-110',
                      (selectedElement?.color ?? color) === c
                        ? 'ring-2 ring-[var(--color-accent)] border-white'
                        : 'border-black/15'
                    )}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            {/* Sticky / Shape Fill */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] text-[var(--color-text-secondary)]">Shape Fill</span>
                <button
                  type="button"
                  onClick={() => {
                    const next = !(selectedElement?.fillEnabled ?? fillEnabled);
                    setFillEnabled(next);
                    applyStylePatch({ fillEnabled: next });
                  }}
                  className={cn(
                    'px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer border',
                    (selectedElement?.fillEnabled ?? fillEnabled)
                      ? 'bg-[var(--color-accent-light)] text-[var(--color-accent)] border-[var(--color-accent)]'
                      : 'border-[var(--color-border)] text-[var(--color-text-muted)]'
                  )}
                >
                  {(selectedElement?.fillEnabled ?? fillEnabled) ? 'On' : 'Off'}
                </button>
              </div>
              <div className="flex items-center gap-1">
                {STICKY_COLORS.map(c => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      setFillColor(c);
                      setFillEnabled(true);
                      applyStylePatch({ fillColor: c, fillEnabled: true });
                    }}
                    className={cn(
                      'w-5 h-5 rounded-full border cursor-pointer hover:scale-110',
                      (selectedElement?.fillColor ?? fillColor) === c ? 'ring-2 ring-[var(--color-accent)]' : 'border-black/15'
                    )}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            {/* Stroke Width */}
            <div>
              <p className="text-[11px] text-[var(--color-text-secondary)] mb-1.5">Stroke Width</p>
              <div className="grid grid-cols-4 gap-1">
                {STROKE_WIDTHS.map(w => (
                  <button
                    key={w.value}
                    type="button"
                    onClick={() => {
                      setStrokeWidth(w.value);
                      applyStylePatch({ strokeWidth: w.value });
                    }}
                    className={cn(
                      'py-1 rounded border text-[10px] font-medium cursor-pointer',
                      (selectedElement?.strokeWidth ?? strokeWidth) === w.value
                        ? 'bg-[var(--color-accent-light)] border-[var(--color-accent)] text-[var(--color-accent)]'
                        : 'border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
                    )}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Stroke Style */}
            <div>
              <p className="text-[11px] text-[var(--color-text-secondary)] mb-1.5">Stroke Style</p>
              <div className="grid grid-cols-3 gap-1">
                {(['solid', 'dashed', 'rough'] as const).map(s => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setStrokeStyle(s);
                      applyStylePatch({ strokeStyle: s });
                    }}
                    className={cn(
                      'py-1 rounded border text-[10px] capitalize font-medium cursor-pointer',
                      (selectedElement?.strokeStyle ?? strokeStyle) === s
                        ? 'bg-[var(--color-accent-light)] border-[var(--color-accent)] text-[var(--color-accent)]'
                        : 'border-[var(--color-border)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
                    )}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            {/* Font & Size (especially helpful for multi-line text & stickies) */}
            <div>
              <p className="text-[11px] text-[var(--color-text-secondary)] mb-1.5">Text Font &amp; Size</p>
              <div className="grid grid-cols-3 gap-1 mb-1.5">
                {(['sans', 'handwritten', 'mono'] as const).map(f => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => {
                      setFont(f);
                      applyStylePatch({ font: f });
                    }}
                    className={cn(
                      'py-1 rounded border text-[10px] capitalize cursor-pointer',
                      (selectedElement?.font ?? font) === f
                        ? 'bg-[var(--color-accent-light)] border-[var(--color-accent)] text-[var(--color-accent)]'
                        : 'border-[var(--color-border)] text-[var(--color-text-secondary)]'
                    )}
                  >
                    {f === 'handwritten' ? 'Hand' : f}
                  </button>
                ))}
              </div>
              <select
                value={selectedElement?.fontSize ?? fontSize}
                onChange={e => {
                  const sz = Number(e.target.value);
                  setFontSize(sz);
                  applyStylePatch({ fontSize: sz });
                }}
                className="w-full px-2 py-1 rounded border border-[var(--color-border)] bg-[var(--color-bg-primary)] text-[11px] text-[var(--color-text-primary)] outline-none"
              >
                {[14, 16, 18, 22, 28, 36, 48].map(sz => (
                  <option key={sz} value={sz}>
                    Font Size: {sz}px
                  </option>
                ))}
              </select>
            </div>

            {/* Opacity */}
            <div>
              <div className="flex justify-between text-[11px] text-[var(--color-text-secondary)] mb-1">
                <span>Opacity</span>
                <span>{selectedElement?.opacity ?? opacity}%</span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                step={5}
                value={selectedElement?.opacity ?? opacity}
                onChange={e => {
                  const op = Number(e.target.value);
                  setOpacity(op);
                  applyStylePatch({ opacity: op });
                }}
                className="w-full accent-[var(--color-accent)] cursor-pointer"
              />
            </div>

            {/* Layer & Duplicate / Delete when selected */}
            {selectedElement && (
              <div className="pt-2 border-t border-[var(--color-border)] flex items-center justify-between">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const idx = elements.findIndex(e => e.id === selectedElement.id);
                      if (idx < elements.length - 1) {
                        const copy = [...elements];
                        [copy[idx], copy[idx + 1]] = [copy[idx + 1], copy[idx]];
                        commitElements(copy);
                      }
                    }}
                    className="p-1.5 rounded border border-[var(--color-border)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
                    title="Bring forward"
                  >
                    <ArrowUp size={12} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const idx = elements.findIndex(e => e.id === selectedElement.id);
                      if (idx > 0) {
                        const copy = [...elements];
                        [copy[idx], copy[idx - 1]] = [copy[idx - 1], copy[idx]];
                        commitElements(copy);
                      }
                    }}
                    className="p-1.5 rounded border border-[var(--color-border)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
                    title="Send backward"
                  >
                    <ArrowDown size={12} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const dup: BoardElement = {
                        ...structuredClone(selectedElement),
                        id: generateId(),
                        x: selectedElement.x + 24,
                        y: selectedElement.y + 24,
                        points: selectedElement.points.map(p => ({ x: p.x + 24, y: p.y + 24 })),
                      };
                      commitElements([...elements, dup]);
                      setSelectedId(dup.id);
                    }}
                    className="p-1.5 rounded border border-[var(--color-border)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
                    title="Duplicate"
                  >
                    <Copy size={12} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    commitElements(elements.filter(e => e.id !== selectedElement.id));
                    setSelectedId(null);
                  }}
                  className="p-1.5 rounded border border-[var(--color-border)] text-[var(--color-error)] hover:bg-[var(--color-error-bg)] cursor-pointer"
                  title="Delete"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Multi-Line Textarea Overlay (supports Enter for new lines!) */}
        {textDraft && (
          <div
            className="absolute z-30 flex flex-col gap-1"
            style={{
              left: textDraft.x * zoom + pan.x,
              top: textDraft.y * zoom + pan.y,
            }}
          >
            <textarea
              autoFocus
              value={textDraft.value}
              onChange={e => setTextDraft({ ...textDraft, value: e.target.value })}
              onKeyDown={e => {
                if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
                  e.preventDefault();
                  commitTextDraft();
                }
              }}
              placeholder={
                textDraft.isSticky
                  ? 'Write multi-line sticky note...\n(Click Done or outside to place)'
                  : 'Type multi-line text...\nPress Enter for new line'
              }
              rows={4}
              style={{
                width: Math.max(textDraft.width * zoom, 220),
                minHeight: Math.max(textDraft.height * zoom, 96),
                backgroundColor: textDraft.isSticky
                  ? textDraft.fillColor
                  : 'var(--color-surface-raised)',
                color: textDraft.isSticky ? '#1f2937' : textDraft.color,
                fontFamily: getFontCss(textDraft.font, textDraft.fontSize * zoom).replace(/^\d+(\.\d+)?px\s*/, ''),
                fontSize: `${textDraft.fontSize * zoom}px`,
                lineHeight: 1.4,
              }}
              className="p-2.5 rounded-[var(--radius-md)] border-2 border-[var(--color-accent)] shadow-lg outline-none resize"
            />
            <div className="flex items-center justify-end gap-1">
              <span className="text-[10px] text-[var(--color-text-muted)] bg-[var(--color-surface-raised)]/90 px-1.5 py-0.5 rounded border border-[var(--color-border)]">
                Enter = newline · Ctrl+Enter = save
              </span>
              <button
                type="button"
                onClick={commitTextDraft}
                className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--color-accent)] text-white text-[11px] font-medium hover:bg-[var(--color-accent-hover)] cursor-pointer shadow-xs"
              >
                Done
              </button>
            </div>
          </div>
        )}

        {/* Bottom-Left Floating Zoom, Undo/Redo, Fit, Grid Controls */}
        <div className="absolute bottom-3 left-3 z-20 flex items-center gap-1.5">
          <div className="flex items-center bg-[var(--color-surface-raised)] border border-[var(--color-border)] rounded-[var(--radius-md)] shadow-[var(--shadow-pill)] p-1">
            <button
              type="button"
              onClick={() => setZoom(z => Math.max(0.4, Number((z - 0.1).toFixed(2))))}
              className="p-1.5 rounded text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
              title="Zoom out"
            >
              <ZoomOut size={14} />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className="px-2 text-xs font-medium text-[var(--color-text-primary)] tabular-nums hover:bg-[var(--color-bg-hover)] rounded py-1 cursor-pointer"
              title="Reset zoom & pan"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom(z => Math.min(2.5, Number((z + 0.1).toFixed(2))))}
              className="p-1.5 rounded text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
              title="Zoom in"
            >
              <ZoomIn size={14} />
            </button>
          </div>

          <div className="flex items-center bg-[var(--color-surface-raised)] border border-[var(--color-border)] rounded-[var(--radius-md)] shadow-[var(--shadow-pill)] p-1">
            <button
              type="button"
              onClick={undo}
              disabled={undoStack.length === 0}
              className="p-1.5 rounded text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] disabled:opacity-35 cursor-pointer"
              title="Undo (Ctrl+Z)"
            >
              <Undo2 size={14} />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={redoStack.length === 0}
              className="p-1.5 rounded text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] disabled:opacity-35 cursor-pointer"
              title="Redo (Ctrl+Y)"
            >
              <Redo2 size={14} />
            </button>
            <div className="w-px h-4 bg-[var(--color-border)] mx-0.5" />
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className="p-1.5 rounded text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)] cursor-pointer"
              title="Center / Reset view"
            >
              <Maximize2 size={14} />
            </button>
            <button
              type="button"
              onClick={() =>
                setGridStyle(g => (g === 'dots' ? 'grid' : g === 'grid' ? 'none' : 'dots'))
              }
              className={cn(
                'p-1.5 rounded cursor-pointer',
                gridStyle !== 'none'
                  ? 'bg-[var(--color-accent-light)] text-[var(--color-accent)]'
                  : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
              )}
              title={`Background: ${gridStyle} (G)`}
            >
              <Grid size={14} />
            </button>
          </div>
        </div>

        {/* Bottom-Right Element Count & Hint */}
        <div className="hidden sm:flex absolute bottom-3 right-3 z-20 items-center gap-2 bg-[var(--color-surface-raised)]/90 border border-[var(--color-border)] rounded-[var(--radius-md)] px-2.5 py-1 text-[11px] text-[var(--color-text-muted)] shadow-xs">
          <span>{elements.length} item{elements.length === 1 ? '' : 's'}</span>
          <span>&middot;</span>
          <span>Double-click text/sticky to edit</span>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleImageInsert}
      />
    </div>
  );
}
