import type { PDFPageProxy } from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import type {
  DetectedFontSummary,
  EditorFontFamily,
  FontCategory,
  PdfEditorElement,
  PdfTextBlock,
} from '@/shared/types/pdf-edit';
import { generateId } from '@/shared/utils';

export const EDITOR_FONT_FAMILIES: {
  value: EditorFontFamily;
  label: string;
  category: FontCategory;
}[] = [
  // Sans-Serif (18)
  { value: 'Helvetica', label: 'Helvetica', category: 'sans-serif' },
  { value: 'Arial', label: 'Arial', category: 'sans-serif' },
  { value: 'Arial Narrow', label: 'Arial Narrow', category: 'sans-serif' },
  { value: 'Calibri', label: 'Calibri', category: 'sans-serif' },
  { value: 'Candara', label: 'Candara', category: 'sans-serif' },
  { value: 'Century Gothic', label: 'Century Gothic', category: 'sans-serif' },
  { value: 'Franklin Gothic Medium', label: 'Franklin Gothic', category: 'sans-serif' },
  { value: 'Geneva', label: 'Geneva', category: 'sans-serif' },
  { value: 'Gill Sans', label: 'Gill Sans', category: 'sans-serif' },
  { value: 'Inter', label: 'Inter', category: 'sans-serif' },
  { value: 'Lato', label: 'Lato', category: 'sans-serif' },
  { value: 'Lucida Sans', label: 'Lucida Sans', category: 'sans-serif' },
  { value: 'Montserrat', label: 'Montserrat', category: 'sans-serif' },
  { value: 'Open Sans', label: 'Open Sans', category: 'sans-serif' },
  { value: 'Roboto', label: 'Roboto', category: 'sans-serif' },
  { value: 'Segoe UI', label: 'Segoe UI', category: 'sans-serif' },
  { value: 'Tahoma', label: 'Tahoma', category: 'sans-serif' },
  { value: 'Trebuchet MS', label: 'Trebuchet MS', category: 'sans-serif' },
  { value: 'Verdana', label: 'Verdana', category: 'sans-serif' },

  // Serif (12)
  { value: 'Times New Roman', label: 'Times New Roman', category: 'serif' },
  { value: 'Baskerville', label: 'Baskerville', category: 'serif' },
  { value: 'Book Antiqua', label: 'Book Antiqua', category: 'serif' },
  { value: 'Cambria', label: 'Cambria', category: 'serif' },
  { value: 'Constantia', label: 'Constantia', category: 'serif' },
  { value: 'Didot', label: 'Didot', category: 'serif' },
  { value: 'Garamond', label: 'Garamond', category: 'serif' },
  { value: 'Georgia', label: 'Georgia', category: 'serif' },
  { value: 'Palatino Linotype', label: 'Palatino', category: 'serif' },
  { value: 'Playfair Display', label: 'Playfair Display', category: 'serif' },
  { value: 'Rockwell', label: 'Rockwell', category: 'serif' },
  { value: 'Sitka Text', label: 'Sitka', category: 'serif' },

  // Monospace (6)
  { value: 'Courier New', label: 'Courier New', category: 'monospace' },
  { value: 'Consolas', label: 'Consolas', category: 'monospace' },
  { value: 'Fira Code', label: 'Fira Code', category: 'monospace' },
  { value: 'JetBrains Mono', label: 'JetBrains Mono', category: 'monospace' },
  { value: 'Lucida Console', label: 'Lucida Console', category: 'monospace' },
  { value: 'Monaco', label: 'Monaco', category: 'monospace' },

  // Display & Handwriting (4) -> Total 41 fonts
  { value: 'Brush Script MT', label: 'Brush Script', category: 'display' },
  { value: 'Comic Sans MS', label: 'Comic Sans MS', category: 'display' },
  { value: 'Copperplate', label: 'Copperplate', category: 'display' },
  { value: 'Impact', label: 'Impact', category: 'display' },
];

export function getEditorFontCss(family: EditorFontFamily): string {
  switch (family) {
    case 'Times New Roman':
      return '"Times New Roman", Times, Georgia, serif';
    case 'Georgia':
      return 'Georgia, "Times New Roman", serif';
    case 'Garamond':
      return 'Garamond, "Times New Roman", serif';
    case 'Cambria':
      return 'Cambria, Georgia, serif';
    case 'Palatino Linotype':
      return '"Palatino Linotype", "Book Antiqua", Palatino, serif';
    case 'Book Antiqua':
      return '"Book Antiqua", Palatino, Georgia, serif';
    case 'Baskerville':
      return 'Baskerville, "Times New Roman", serif';
    case 'Constantia':
      return 'Constantia, Georgia, serif';
    case 'Didot':
      return 'Didot, "Times New Roman", serif';
    case 'Playfair Display':
      return '"Playfair Display", Georgia, serif';
    case 'Rockwell':
      return 'Rockwell, Georgia, serif';
    case 'Sitka Text':
      return '"Sitka Text", Georgia, serif';
    case 'Courier New':
      return '"Courier New", Courier, monospace';
    case 'Consolas':
      return 'Consolas, "Courier New", monospace';
    case 'Monaco':
      return 'Monaco, Consolas, monospace';
    case 'Lucida Console':
      return '"Lucida Console", Monaco, monospace';
    case 'Fira Code':
      return '"Fira Code", Consolas, monospace';
    case 'JetBrains Mono':
      return '"JetBrains Mono", Consolas, monospace';
    case 'Calibri':
      return 'Calibri, "Segoe UI", Arial, sans-serif';
    case 'Arial':
      return 'Arial, Helvetica, sans-serif';
    case 'Arial Narrow':
      return '"Arial Narrow", Arial, sans-serif';
    case 'Candara':
      return 'Candara, Calibri, sans-serif';
    case 'Century Gothic':
      return '"Century Gothic", Futura, sans-serif';
    case 'Franklin Gothic Medium':
      return '"Franklin Gothic Medium", Arial, sans-serif';
    case 'Geneva':
      return 'Geneva, Verdana, sans-serif';
    case 'Gill Sans':
      return '"Gill Sans", Calibri, sans-serif';
    case 'Segoe UI':
      return '"Segoe UI", Inter, Arial, sans-serif';
    case 'Tahoma':
      return 'Tahoma, Verdana, sans-serif';
    case 'Trebuchet MS':
      return '"Trebuchet MS", Arial, sans-serif';
    case 'Verdana':
      return 'Verdana, Geneva, sans-serif';
    case 'Inter':
      return 'Inter, "Segoe UI", Arial, sans-serif';
    case 'Roboto':
      return 'Roboto, Arial, sans-serif';
    case 'Open Sans':
      return '"Open Sans", Arial, sans-serif';
    case 'Lato':
      return 'Lato, Arial, sans-serif';
    case 'Montserrat':
      return 'Montserrat, Arial, sans-serif';
    case 'Lucida Sans':
      return '"Lucida Sans Unicode", "Lucida Grande", sans-serif';
    case 'Brush Script MT':
      return '"Brush Script MT", "Segoe Script", cursive';
    case 'Comic Sans MS':
      return '"Comic Sans MS", cursive, sans-serif';
    case 'Copperplate':
      return 'Copperplate, "Times New Roman", serif';
    case 'Impact':
      return 'Impact, Charcoal, sans-serif';
    case 'Helvetica':
    default:
      return '"Helvetica Neue", Helvetica, Arial, sans-serif';
  }
}

function stripSubsetPrefix(rawName: string): string {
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
    /courier|consolas|mono|menlo|inconsolata|code|fixed|fira|jetbrains/.test(lower)
  ) {
    category = 'monospace';
  } else if (
    styleFontFamily === 'serif' ||
    /times|georgia|garamond|cambria|palatino|serif|baskerville|book|century|minion|didot|rockwell|sitka|constantia/.test(
      lower
    )
  ) {
    category = 'serif';
  } else if (/script|comic|brush|copper|impact|cursive/.test(lower)) {
    category = 'display';
  }

  let fontFamily: EditorFontFamily;
  if (/times/.test(lower)) fontFamily = 'Times New Roman';
  else if (/georgia/.test(lower)) fontFamily = 'Georgia';
  else if (/garamond/.test(lower)) fontFamily = 'Garamond';
  else if (/cambria/.test(lower)) fontFamily = 'Cambria';
  else if (/palatino/.test(lower)) fontFamily = 'Palatino Linotype';
  else if (/baskerville/.test(lower)) fontFamily = 'Baskerville';
  else if (/calibri/.test(lower)) fontFamily = 'Calibri';
  else if (/candara/.test(lower)) fontFamily = 'Candara';
  else if (/arial.*narrow/.test(lower)) fontFamily = 'Arial Narrow';
  else if (/arial/.test(lower)) fontFamily = 'Arial';
  else if (/verdana/.test(lower)) fontFamily = 'Verdana';
  else if (/tahoma/.test(lower)) fontFamily = 'Tahoma';
  else if (/trebuchet/.test(lower)) fontFamily = 'Trebuchet MS';
  else if (/segoe/.test(lower)) fontFamily = 'Segoe UI';
  else if (/roboto/.test(lower)) fontFamily = 'Roboto';
  else if (/open.*sans|opensans/.test(lower)) fontFamily = 'Open Sans';
  else if (/lato/.test(lower)) fontFamily = 'Lato';
  else if (/montserrat/.test(lower)) fontFamily = 'Montserrat';
  else if (/inter/.test(lower)) fontFamily = 'Inter';
  else if (/consolas/.test(lower)) fontFamily = 'Consolas';
  else if (/fira/.test(lower)) fontFamily = 'Fira Code';
  else if (/jetbrains/.test(lower)) fontFamily = 'JetBrains Mono';
  else if (/courier|mono|menlo/.test(lower) || category === 'monospace') fontFamily = 'Courier New';
  else if (/comic/.test(lower)) fontFamily = 'Comic Sans MS';
  else if (/impact/.test(lower)) fontFamily = 'Impact';
  else if (/brush|script/.test(lower)) fontFamily = 'Brush Script MT';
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
  if (!ctx || canvas.width === 0 || canvas.height === 0) return fallback;

  const px = Math.max(0, Math.floor(x * scale));
  const py = Math.max(0, Math.floor(y * scale));
  const pw = Math.max(3, Math.min(canvas.width - px, Math.ceil(width * scale)));
  const ph = Math.max(3, Math.min(canvas.height - py, Math.ceil(height * scale)));
  if (pw <= 0 || ph <= 0) return fallback;

  try {
    const img = ctx.getImageData(px, py, pw, ph).data;
    let brightestLuma = -1;
    let bgR = 255;
    let bgG = 255;
    let bgB = 255;

    const borderSamples: [number, number, number, number][] = [];
    for (let cx = 0; cx < pw; cx += Math.max(1, Math.floor(pw / 10))) {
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

    let maxContrast = 0;
    let fgR = 17;
    let fgG = 24;
    let fgB = 39;
    const stepX = Math.max(1, Math.floor(pw / 18));
    const stepY = Math.max(1, Math.floor(ph / 8));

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

/**
 * Extracts text blocks (with detected font family, style, size & colors) PLUS existing PDF links and form fields.
 */
export async function extractPageTextAndAnnotations(
  page: PDFPageProxy,
  pageNumber: number
): Promise<{
  blocks: PdfTextBlock[];
  detectedElements: PdfEditorElement[];
  pageWidth: number;
  pageHeight: number;
}> {
  const pdfjsLib = await import('pdfjs-dist');
  const viewport = page.getViewport({ scale: 1 });

  // Fast 0.65x offscreen sample canvas to populate commonObjs fonts AND sample colors quickly
  const sampleScale = 0.65;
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

  spans.sort((a, b) => {
    if (Math.abs(a.baselineY - b.baselineY) <= Math.min(a.fontSize, b.fontSize) * 0.4) {
      return a.x - b.x;
    }
    return a.baselineY - b.baselineY;
  });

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
    const closeHorizontally = gap >= -current.fontSize * 0.45 && gap <= current.fontSize * 1.1;
    const sameStyle =
      sp.fontFamily === current.fontFamily &&
      sp.bold === current.bold &&
      sp.italic === current.italic &&
      Math.abs(sp.fontSize - current.fontSize) <= 0.75;

    if (sameBaseline && closeHorizontally && sameStyle) {
      const needsSpace =
        gap > current.fontSize * 0.16 && !current.str.endsWith(' ') && !sp.str.startsWith(' ');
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

  // Detect existing PDF link & AcroForm widget annotations on this page
  const detectedElements: PdfEditorElement[] = [];
  try {
    const annots = await page.getAnnotations({ intent: 'display' });
    let tabCounter = 1;
    for (const rawAnnot of annots) {
      const rect = rawAnnot.rect;
      if (!Array.isArray(rect) || rect.length < 4) continue;
      const p1 = viewport.convertToViewportPoint(rect[0], rect[1]);
      const p2 = viewport.convertToViewportPoint(rect[2], rect[3]);
      const x = Math.min(p1[0], p2[0]);
      const y = Math.min(p1[1], p2[1]);
      const width = Math.max(16, Math.abs(p2[0] - p1[0]));
      const height = Math.max(12, Math.abs(p2[1] - p1[1]));

      if (rawAnnot.subtype === 'Link') {
        const urlStr = typeof rawAnnot.url === 'string' ? rawAnnot.url : '';
        if (urlStr) {
          const linkType = urlStr.startsWith('mailto:')
            ? 'email'
            : urlStr.startsWith('tel:')
              ? 'phone'
              : 'url';
          detectedElements.push({
            id: generateId(),
            kind: 'link',
            pageNumber,
            x,
            y,
            width,
            height,
            linkType,
            target: urlStr.replace(/^(mailto:|tel:)/, ''),
            showBorder: false,
          });
        }
      } else if (rawAnnot.subtype === 'Widget') {
        const ft = rawAnnot.fieldType;
        const fieldName = rawAnnot.fieldName || `field_${pageNumber}_${tabCounter}`;
        if (ft === 'Tx') {
          detectedElements.push({
            id: generateId(),
            kind: 'form',
            pageNumber,
            x,
            y,
            width,
            height,
            fieldType: rawAnnot.multiLine ? 'multiline' : 'text',
            name: fieldName,
            value: typeof rawAnnot.fieldValue === 'string' ? rawAnnot.fieldValue : '',
            options: [],
            checked: false,
            required: false,
            tabOrder: tabCounter++,
            fontSize: 11,
          });
        } else if (ft === 'Btn') {
          const isRadio = Boolean(rawAnnot.radioButton);
          detectedElements.push({
            id: generateId(),
            kind: 'form',
            pageNumber,
            x,
            y,
            width,
            height,
            fieldType: isRadio ? 'radio' : 'checkbox',
            name: fieldName,
            value: rawAnnot.buttonValue || 'Option',
            options: [],
            checked: Boolean(rawAnnot.fieldValue && rawAnnot.fieldValue !== 'Off'),
            required: false,
            tabOrder: tabCounter++,
            fontSize: 11,
          });
        } else if (ft === 'Ch') {
          const opts = Array.isArray(rawAnnot.options)
            ? rawAnnot.options.map((o: { displayValue?: string; exportValue?: string }) =>
                String(o.displayValue || o.exportValue || '')
              )
            : ['Option 1', 'Option 2'];
          detectedElements.push({
            id: generateId(),
            kind: 'form',
            pageNumber,
            x,
            y,
            width,
            height,
            fieldType: 'dropdown',
            name: fieldName,
            value: typeof rawAnnot.fieldValue === 'string' ? rawAnnot.fieldValue : opts[0] ?? '',
            options: opts.length > 0 ? opts : ['Option 1', 'Option 2'],
            checked: false,
            required: false,
            tabOrder: tabCounter++,
            fontSize: 11,
          });
        } else if (ft === 'Sig') {
          detectedElements.push({
            id: generateId(),
            kind: 'form',
            pageNumber,
            x,
            y,
            width,
            height,
            fieldType: 'signature',
            name: fieldName,
            value: '',
            options: [],
            checked: false,
            required: false,
            tabOrder: tabCounter++,
            fontSize: 11,
          });
        }
      }
    }
  } catch {
    // Ignore annotation parse failures cleanly
  }

  sampleCanvas.width = 0;
  sampleCanvas.height = 0;

  return {
    blocks,
    detectedElements,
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
