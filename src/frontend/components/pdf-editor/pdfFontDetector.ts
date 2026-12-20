import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import type {
  DetectedFontSummary,
  EditorFontFamily,
  FontCategory,
  PdfTextBlock,
} from '@/shared/types/pdf-edit';
import { generateId } from '@/shared/utils';

export const EDITOR_FONT_FAMILIES: {
  value: EditorFontFamily;
  label: string;
  category: FontCategory;
}[] = [
  { value: 'Helvetica', label: 'Helvetica', category: 'sans-serif' },
  { value: 'Arial', label: 'Arial', category: 'sans-serif' },
  { value: 'Calibri', label: 'Calibri', category: 'sans-serif' },
  { value: 'Inter', label: 'Inter', category: 'sans-serif' },
  { value: 'Verdana', label: 'Verdana', category: 'sans-serif' },
  { value: 'Trebuchet MS', label: 'Trebuchet MS', category: 'sans-serif' },
  { value: 'Times New Roman', label: 'Times New Roman', category: 'serif' },
  { value: 'Georgia', label: 'Georgia', category: 'serif' },
  { value: 'Garamond', label: 'Garamond', category: 'serif' },
  { value: 'Courier New', label: 'Courier New', category: 'monospace' },
];

export function getEditorFontCss(family: EditorFontFamily): string {
  switch (family) {
    case 'Times New Roman':
      return '"Times New Roman", Times, Georgia, serif';
    case 'Georgia':
      return 'Georgia, "Times New Roman", serif';
    case 'Garamond':
      return 'Garamond, "Times New Roman", serif';
    case 'Courier New':
      return '"Courier New", Consolas, monospace';
    case 'Calibri':
      return 'Calibri, "Segoe UI", Arial, sans-serif';
    case 'Arial':
      return 'Arial, Helvetica, sans-serif';
    case 'Verdana':
      return 'Verdana, Geneva, sans-serif';
    case 'Trebuchet MS':
      return '"Trebuchet MS", Arial, sans-serif';
    case 'Inter':
      return 'Inter, "Segoe UI", Arial, sans-serif';
    case 'Helvetica':
    default:
      return '"Helvetica Neue", Helvetica, Arial, sans-serif';
  }
}

function stripSubsetPrefix(rawName: string): string {
  // Embedded subset fonts in PDFs use a 6-uppercase-letter tag + '+' e.g. "BAAAAA+Calibri-Bold"
  return rawName.replace(/^[A-Z]{6}\+/, '').trim();
}

export function classifyPdfFont(
  rawFontName: string,
  styleFontFamily?: string,
  fontObj?: { name?: string; bold?: boolean; italic?: boolean; black?: boolean }
): {
  rawFont: string;
  fontFamily: EditorFontFamily;
  category: FontCategory;
  bold: boolean;
  italic: boolean;
} {
  const cleanRaw = stripSubsetPrefix(fontObj?.name || rawFontName || 'Unknown');
  const lower = cleanRaw.toLowerCase();

  let category: FontCategory = 'sans-serif';
  if (
    styleFontFamily === 'monospace' ||
    /courier|consolas|mono|menlo|inconsolata|code|fixed/.test(lower)
  ) {
    category = 'monospace';
  } else if (
    styleFontFamily === 'serif' ||
    /times|georgia|garamond|cambria|palatino|serif|baskerville|book|century|minion/.test(lower)
  ) {
    category = 'serif';
  }

  let fontFamily: EditorFontFamily;
  if (/times/.test(lower)) fontFamily = 'Times New Roman';
  else if (/georgia/.test(lower)) fontFamily = 'Georgia';
  else if (/garamond/.test(lower)) fontFamily = 'Garamond';
  else if (/calibri/.test(lower)) fontFamily = 'Calibri';
  else if (/arial/.test(lower)) fontFamily = 'Arial';
  else if (/verdana|tahoma/.test(lower)) fontFamily = 'Verdana';
  else if (/trebuchet/.test(lower)) fontFamily = 'Trebuchet MS';
  else if (/inter|roboto|segoe|lato|opensans|open_sans|montserrat/.test(lower)) fontFamily = 'Inter';
  else if (/courier|consolas|mono|menlo/.test(lower) || category === 'monospace')
    fontFamily = 'Courier New';
  else if (category === 'serif') fontFamily = 'Times New Roman';
  else fontFamily = 'Helvetica';

  const bold = Boolean(
    fontObj?.bold ||
      fontObj?.black ||
      /bold|black|heavy|semibold|demibold|extrabold|medium|-bd\b/i.test(lower)
  );
  const italic = Boolean(
    fontObj?.italic || /italic|oblique|slant|-it\b|-obl\b/i.test(lower)
  );

  return {
    rawFont: cleanRaw || fontFamily,
    fontFamily,
    category,
    bold,
    italic,
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map(v => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

/**
 * Samples local background color around block perimeter and dominant glyph color inside block.
 */
function sampleBlockColorsFromCanvas(
  canvas: HTMLCanvasElement,
  scale: number,
  x: number,
  y: number,
  width: number,
  height: number
): { bgColor: string; textColor: string } {
  const fallback = { bgColor: '#ffffff', textColor: '#111827' };
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return fallback;

  const px = Math.max(0, Math.floor(x * scale));
  const py = Math.max(0, Math.floor(y * scale));
  const pw = Math.max(4, Math.min(canvas.width - px, Math.ceil(width * scale)));
  const ph = Math.max(4, Math.min(canvas.height - py, Math.ceil(height * scale)));
  if (pw <= 0 || ph <= 0) return fallback;

  try {
    const img = ctx.getImageData(px, py, pw, ph).data;
    // Track brightest pixels (likely paper/slide background) and darkest contrasting pixels (likely glyph ink)
    let brightestLuma = -1;
    let bgR = 255;
    let bgG = 255;
    let bgB = 255;

    // Sample perimeter strip for background
    const borderSamples: [number, number, number, number][] = [];
    for (let cx = 0; cx < pw; cx += Math.max(1, Math.floor(pw / 16))) {
      for (const cy of [0, ph - 1]) {
        const idx = (cy * pw + cx) * 4;
        const r = img[idx];
        const g = img[idx + 1];
        const b = img[idx + 2];
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        borderSamples.push([luma, r, g, b]);
        if (luma > brightestLuma) {
          brightestLuma = luma;
          bgR = r;
          bgG = g;
          bgB = b;
        }
      }
    }

    if (borderSamples.length > 0) {
      borderSamples.sort((a, b) => b[0] - a[0]);
      const mid = borderSamples[Math.floor(borderSamples.length * 0.25)];
      bgR = mid[1];
      bgG = mid[2];
      bgB = mid[3];
      brightestLuma = mid[0];
    }

    // Find contrasting glyph pixel most distinct from bg
    let maxContrast = 0;
    let fgR = 17;
    let fgG = 24;
    let fgB = 39;
    const stepX = Math.max(1, Math.floor(pw / 28));
    const stepY = Math.max(1, Math.floor(ph / 12));

    for (let cy = 0; cy < ph; cy += stepY) {
      for (let cx = 0; cx < pw; cx += stepX) {
        const idx = (cy * pw + cx) * 4;
        const r = img[idx];
        const g = img[idx + 1];
        const b = img[idx + 2];
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        const dist = Math.abs(brightestLuma - luma) + Math.abs(bgR - r) * 0.3;
        if (dist > maxContrast) {
          maxContrast = dist;
          fgR = r;
          fgG = g;
          fgB = b;
        }
      }
    }

    const bgColor = rgbToHex(bgR, bgG, bgB);
    const textColor = maxContrast > 45 ? rgbToHex(fgR, fgG, fgB) : '#111827';
    return { bgColor, textColor };
  } catch {
    return fallback;
  }
}

interface RawSpan {
  str: string;
  x: number;
  topY: number;
  baselineY: number;
  width: number;
  height: number;
  fontSize: number;
  rawFont: string;
  fontFamily: EditorFontFamily;
  category: FontCategory;
  bold: boolean;
  italic: boolean;
}

export async function extractPageTextBlocks(
  page: PDFPageProxy,
  pageNumber: number
): Promise<{
  blocks: PdfTextBlock[];
  pageWidth: number;
  pageHeight: number;
}> {
  const pdfjsLib = await import('pdfjs-dist');
  const viewport = page.getViewport({ scale: 1 });

  // Render onto a lightweight offscreen canvas so commonObjs fonts populate AND we can sample colors cleanly
  const sampleScale = 1.5;
  const sampleViewport = page.getViewport({ scale: sampleScale });
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = Math.max(1, Math.round(sampleViewport.width));
  sampleCanvas.height = Math.max(1, Math.round(sampleViewport.height));
  const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });

  if (sampleCtx) {
    try {
      const renderTask = page.render({
        canvas: sampleCanvas,
        canvasContext: sampleCtx,
        viewport: sampleViewport,
      });
      await renderTask.promise;
    } catch {
      // Fallback: populate operator list if render fails
      await page.getOperatorList().catch(() => {});
    }
  } else {
    await page.getOperatorList().catch(() => {});
  }

  const textContent = await page.getTextContent({ includeMarkedContent: false });
  const spans: RawSpan[] = [];

  for (const rawItem of textContent.items) {
    if (!('str' in rawItem)) continue;
    const item = rawItem as TextItem;
    if (!item.str || !item.str.trim()) continue;

    const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
    const fontSize = Math.max(
      5,
      Math.round(Math.max(Math.hypot(tx[0], tx[1]), Math.hypot(tx[2], tx[3])) * 10) / 10
    );
    const style = textContent.styles[item.fontName];

    let fontObj: { name?: string; bold?: boolean; italic?: boolean; black?: boolean } | undefined;
    try {
      if (page.commonObjs.has(item.fontName)) {
        fontObj = page.commonObjs.get(item.fontName) as {
          name?: string;
          bold?: boolean;
          italic?: boolean;
          black?: boolean;
        };
      }
    } catch {
      fontObj = undefined;
    }

    const classified = classifyPdfFont(item.fontName, style?.fontFamily, fontObj);
    const shearItalic = Math.abs(item.transform[2] || 0) > fontSize * 0.08;
    const italic = classified.italic || shearItalic;

    const ascentRatio = typeof style?.ascent === 'number' && style.ascent > 0 ? style.ascent : 0.85;
    const x = tx[4];
    const baselineY = tx[5];
    const topY = baselineY - fontSize * ascentRatio;
    const height = Math.max(fontSize * 1.18, item.height || fontSize * 1.15);
    const width = Math.max(fontSize * 0.4, item.width || item.str.length * fontSize * 0.5);

    spans.push({
      str: item.str,
      x,
      topY,
      baselineY,
      width,
      height,
      fontSize,
      rawFont: classified.rawFont,
      fontFamily: classified.fontFamily,
      category: classified.category,
      bold: classified.bold,
      italic,
    });
  }

  // Sort reading order (top-to-bottom, left-to-right) cleanly
  spans.sort((a, b) => {
    if (Math.abs(a.baselineY - b.baselineY) <= Math.min(a.fontSize, b.fontSize) * 0.4) {
      return a.x - b.x;
    }
    return a.baselineY - b.baselineY;
  });

  // Merge adjacent fragments on the same baseline sharing font type, style, and size
  const blocks: PdfTextBlock[] = [];
  let current: RawSpan | null = null;

  const flushCurrent = () => {
    if (!current) return;
    const colors = sampleBlockColorsFromCanvas(
      sampleCanvas,
      sampleScale,
      current.x,
      current.topY,
      current.width,
      current.height
    );
    blocks.push({
      id: generateId(),
      pageNumber,
      x: Math.max(0, current.x),
      y: Math.max(0, current.topY),
      width: current.width,
      height: current.height,
      baselineY: current.baselineY,
      originalText: current.str,
      detectedRawFont: current.rawFont,
      detectedFontFamily: current.fontFamily,
      detectedFontCategory: current.category,
      detectedBold: current.bold,
      detectedItalic: current.italic,
      detectedSize: current.fontSize,
      detectedColor: colors.textColor,
      text: current.str,
      fontFamily: current.fontFamily,
      bold: current.bold,
      italic: current.italic,
      underline: false,
      fontSize: current.fontSize,
      color: colors.textColor,
      bgColor: colors.bgColor,
      isModified: false,
    });
    current = null;
  };

  for (const sp of spans) {
    if (!current) {
      current = { ...sp };
      continue;
    }
    const sameBaseline = Math.abs(sp.baselineY - current.baselineY) <= current.fontSize * 0.36;
    const gap = sp.x - (current.x + current.width);
    const closeHorizontally = gap >= -current.fontSize * 0.45 && gap <= current.fontSize * 1.4;
    const sameStyle =
      sp.fontFamily === current.fontFamily &&
      sp.bold === current.bold &&
      sp.italic === current.italic &&
      Math.abs(sp.fontSize - current.fontSize) <= 0.75;

    if (sameBaseline && closeHorizontally && sameStyle) {
      const needsSpace = gap > current.fontSize * 0.16 && !current.str.endsWith(' ') && !sp.str.startsWith(' ');
      current.str = needsSpace ? `${current.str} ${sp.str}` : `${current.str}${sp.str}`;
      const newRight = Math.max(current.x + current.width, sp.x + sp.width);
      current.topY = Math.min(current.topY, sp.topY);
      current.width = newRight - current.x;
      current.height = Math.max(current.height, sp.height);
    } else {
      flushCurrent();
      current = { ...sp };
    }
  }
  flushCurrent();

  sampleCanvas.width = 0;
  sampleCanvas.height = 0;

  return {
    blocks,
    pageWidth: viewport.width,
    pageHeight: viewport.height,
  };
}

export function summarizeDetectedFonts(blocks: PdfTextBlock[]): DetectedFontSummary[] {
  const map = new Map<string, DetectedFontSummary>();
  for (const b of blocks) {
    if (b.isDeleted || b.isCustomAdded) continue;
    const roundedSize = Math.round(b.detectedSize * 2) / 2;
    const key = `${b.detectedFontFamily}|${b.detectedBold ? 'B' : 'R'}|${b.detectedItalic ? 'I' : 'N'}|${roundedSize}`;
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
      if (!existing.pageNumbers.includes(b.pageNumber)) {
        existing.pageNumbers.push(b.pageNumber);
      }
    } else {
      map.set(key, {
        key,
        rawFont: b.detectedRawFont,
        fontFamily: b.detectedFontFamily,
        category: b.detectedFontCategory,
        bold: b.detectedBold,
        italic: b.detectedItalic,
        fontSize: roundedSize,
        count: 1,
        sampleText: b.originalText.slice(0, 48),
        pageNumbers: [b.pageNumber],
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count);
}

/**
 * Renders a PdfTextBlock cleanly onto a 2D canvas scaled to `scale`, covering original glyphs when modified.
 */
export function drawEditedBlockOnCanvas(
  ctx: CanvasRenderingContext2D,
  block: PdfTextBlock,
  scale: number
) {
  if (block.isDeleted) {
    // Erase original text cleanly with background patch
    ctx.save();
    ctx.fillStyle = block.bgColor || '#ffffff';
    ctx.fillRect(
      (block.x - 1.5) * scale,
      (block.y - 1.5) * scale,
      (block.width + 4) * scale,
      (block.height + 3) * scale
    );
    ctx.restore();
    return;
  }

  if (!block.isModified && !block.isCustomAdded) return;

  ctx.save();

  // Cover original PDF text with background-matched patch before drawing replacement text
  if (!block.isCustomAdded) {
    ctx.fillStyle = block.bgColor || '#ffffff';
    ctx.fillRect(
      (block.x - 2) * scale,
      (block.y - 2) * scale,
      (block.width + 6) * scale,
      (block.height + 4) * scale
    );
  }

  const fontWeight = block.bold ? 'bold' : 'normal';
  const fontStyle = block.italic ? 'italic' : 'normal';
  const pxSize = Math.max(5, block.fontSize * scale);
  ctx.font = `${fontStyle} ${fontWeight} ${pxSize}px ${getEditorFontCss(block.fontFamily)}`;
  ctx.fillStyle = block.color || '#111827';
  ctx.textBaseline = 'alphabetic';

  const lines = (block.text || '').split('\n');
  const lineAdvance = pxSize * 1.2;
  const startX = block.x * scale;
  const firstBaselineY = (block.isCustomAdded ? block.y + block.fontSize * 0.85 : block.baselineY) * scale;

  lines.forEach((line, idx) => {
    const drawY = firstBaselineY + idx * lineAdvance;
    ctx.fillText(line, startX, drawY);
    if (block.underline && line.length > 0) {
      const measuredW = ctx.measureText(line).width;
      const ulY = drawY + Math.max(1, pxSize * 0.1);
      ctx.strokeStyle = block.color || '#111827';
      ctx.lineWidth = Math.max(1, pxSize * 0.06);
      ctx.beginPath();
      ctx.moveTo(startX, ulY);
      ctx.lineTo(startX + measuredW, ulY);
      ctx.stroke();
    }
  });

  ctx.restore();
}

/**
 * Exports all pages into a downloadable edited PDF using jsPDF.
 */
export async function exportEditedPdf(params: {
  pdfDoc: PDFDocumentProxy;
  totalPages: number;
  blocksByPage: Record<number, PdfTextBlock[]>;
  fileName: string;
}): Promise<void> {
  const { pdfDoc, totalPages, blocksByPage, fileName } = params;
  const { jsPDF } = await import('jspdf');

  let outDoc: InstanceType<typeof jsPDF> | null = null;
  const canvas = document.createElement('canvas');

  for (let p = 1; p <= totalPages; p++) {
    const page = await pdfDoc.getPage(p);
    const baseVp = page.getViewport({ scale: 1 });
    const orientation = baseVp.width >= baseVp.height ? 'landscape' : 'portrait';

    if (!outDoc) {
      outDoc = new jsPDF({
        orientation,
        unit: 'pt',
        format: [baseVp.width, baseVp.height],
        compress: true,
      });
    } else {
      outDoc.addPage([baseVp.width, baseVp.height], orientation);
    }

    // High-resolution export render capped cleanly to protect browser memory
    const maxDim = 3200;
    const exportScale = Math.min(
      2.2,
      maxDim / Math.max(1, baseVp.width),
      maxDim / Math.max(1, baseVp.height)
    );
    const renderVp = page.getViewport({ scale: exportScale });
    canvas.width = Math.max(1, Math.round(renderVp.width));
    canvas.height = Math.max(1, Math.round(renderVp.height));

    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const task = page.render({
      canvas,
      canvasContext: ctx,
      viewport: renderVp,
    });
    await task.promise;

    const blocks = blocksByPage[p] ?? [];
    for (const block of blocks) {
      drawEditedBlockOnCanvas(ctx, block, exportScale);
    }

    const imgData = canvas.toDataURL('image/jpeg', 0.94);
    outDoc.addImage(imgData, 'JPEG', 0, 0, baseVp.width, baseVp.height, undefined, 'FAST');
  }

  canvas.width = 0;
  canvas.height = 0;

  if (outDoc) {
    const cleanName = fileName.replace(/\.pdf$/i, '') || 'document';
    outDoc.save(`${cleanName}-edited.pdf`);
  }
}
