import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont } from 'pdf-lib';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import JSZip from 'jszip';
import type {
  PdfEditorElement,
  PdfHeaderFooterConfig,
  PdfMetadataConfig,
  PdfTextBlock,
  PdfWatermarkConfig,
} from '@/shared/types/pdf-edit';
import { getEditorFontCss } from './pdfFontDetector';

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = (hex || '#111827').replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map(c => c + c)
          .join('')
      : clean.padEnd(6, '0');
  const n = parseInt(full.slice(0, 6), 16);
  if (Number.isNaN(n)) return { r: 0.07, g: 0.09, b: 0.15 };
  return {
    r: ((n >> 16) & 255) / 255,
    g: ((n >> 8) & 255) / 255,
    b: (n & 255) / 255,
  };
}

function isWinAnsiSafe(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code > 0xff && code !== 0x20ac) return false;
  }
  return true;
}

function toSafeWinAnsi(text: string): string {
  return text.replace(/[^\x09\x0A\x0D\x20-\xFF]/g, '?');
}

function triggerDownloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Generates a crisp PNG stamp image for stamps (APPROVED, CONFIDENTIAL, DRAFT, etc.).
 */
export function createStampDataUrl(label: string, color = '#dc2626', includeDate = false): string {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = includeDate ? 160 : 120;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = color;
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
  ctx.lineWidth = 2.5;
  ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 46px "Helvetica Neue", Arial, sans-serif';
  ctx.fillText(label.toUpperCase(), canvas.width / 2, includeDate ? 64 : canvas.height / 2 + 2);

  if (includeDate) {
    ctx.font = '600 20px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText(new Date().toLocaleDateString(), canvas.width / 2, 118);
  }

  return canvas.toDataURL('image/png');
}

/**
 * Renders any text block with exact CSS font & Unicode to a crisp transparent PNG for pdf-lib embedding.
 */
function renderTextBlockToPng(block: PdfTextBlock): {
  bytes: Uint8Array;
  widthPt: number;
  heightPt: number;
} {
  const scale = 3;
  const lines = (block.text || ' ').split('\n');
  const pxSize = block.fontSize * scale;
  const lineH = pxSize * 1.24;

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d')!;
  const fontWeight = block.bold ? 'bold' : 'normal';
  const fontStyle = block.italic ? 'italic' : 'normal';
  const fontSpec = `${fontStyle} ${fontWeight} ${pxSize}px ${getEditorFontCss(block.fontFamily)}`;
  mCtx.font = fontSpec;

  let maxLineW = 24 * scale;
  for (const l of lines) {
    maxLineW = Math.max(maxLineW, mCtx.measureText(l).width + 12 * scale);
  }
  const totalH = Math.max(block.height * scale, lines.length * lineH + 6 * scale);

  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(maxLineW);
  canvas.height = Math.ceil(totalH);
  const ctx = canvas.getContext('2d')!;
  ctx.font = fontSpec;
  ctx.fillStyle = block.color || '#111827';
  ctx.textBaseline = 'alphabetic';

  lines.forEach((line, idx) => {
    const drawY = pxSize * 0.92 + idx * lineH;
    ctx.fillText(line, 2 * scale, drawY);
    if (block.underline && line.length > 0) {
      const w = ctx.measureText(line).width;
      ctx.strokeStyle = block.color || '#111827';
      ctx.lineWidth = Math.max(1.5, pxSize * 0.06);
      ctx.beginPath();
      ctx.moveTo(2 * scale, drawY + pxSize * 0.1);
      ctx.lineTo(2 * scale + w, drawY + pxSize * 0.1);
      ctx.stroke();
    }
  });

  const dataUrl = canvas.toDataURL('image/png');
  const bin = atob(dataUrl.split(',')[1]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  canvas.width = 0;
  canvas.height = 0;

  return {
    bytes,
    widthPt: maxLineW / scale,
    heightPt: totalH / scale,
  };
}

function dataUrlToUint8Array(dataUrl: string): { bytes: Uint8Array; isPng: boolean } {
  const isPng = dataUrl.startsWith('data:image/png');
  const base64 = dataUrl.split(',')[1] || '';
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { bytes, isPng };
}

function isStandardVectorFont(family: string): boolean {
  return (
    family === 'Helvetica' ||
    family === 'Arial' ||
    family === 'Times New Roman' ||
    family === 'Courier New'
  );
}

/**
 * Exports true vector PDF using pdf-lib with all edits:
 * - Edited / added text (exact web font via high-DPI PNG or crisp vector StandardFont)
 * - Whiteout / Redact patches
 * - Images, Stamps, Signatures
 * - Clickable URI/Email/Phone/Internal Page Link annotations
 * - Real interactive AcroForm fields (Text, Multiline, Dropdown, Checkbox, Radio, Signature)
 * - Vector Shapes (rect, ellipse, line, arrow) & Annotations (highlight, underline, strikeout, freehand, comments)
 * - Watermark, Header/Footer, Page Numbers, Bates Numbering, Metadata
 * - Optional Flatten forms / Remove annotations / Grayscale export
 */
export async function exportEditedPdfWithPdfLib(params: {
  pdfData: ArrayBuffer;
  pdfJsDoc?: PDFDocumentProxy | null;
  fileName: string;
  blocksByPage: Record<number, PdfTextBlock[]>;
  elementsByPage: Record<number, PdfEditorElement[]>;
  watermark?: PdfWatermarkConfig;
  headerFooter?: PdfHeaderFooterConfig;
  metadata?: PdfMetadataConfig;
  flattenForms?: boolean;
  removeExistingAnnots?: boolean;
  grayscale?: boolean;
}): Promise<void> {
  const {
    pdfData,
    pdfJsDoc,
    fileName,
    blocksByPage,
    elementsByPage,
    watermark,
    headerFooter,
    metadata,
    flattenForms,
    removeExistingAnnots,
    grayscale,
  } = params;

  const pdfDoc = await PDFDocument.load(pdfData.slice(0), { ignoreEncryption: true });

  if (metadata) {
    if (metadata.title) pdfDoc.setTitle(metadata.title);
    if (metadata.author) pdfDoc.setAuthor(metadata.author);
    if (metadata.subject) pdfDoc.setSubject(metadata.subject);
    if (metadata.keywords) {
      pdfDoc.setKeywords(
        metadata.keywords
          .split(',')
          .map(s => s.trim())
          .filter(Boolean)
      );
    }
  }

  const fontCache = new Map<string, PDFFont>();
  const getVectorFont = async (
    family: string,
    bold: boolean,
    italic: boolean
  ): Promise<PDFFont> => {
    let std = StandardFonts.Helvetica;
    if (family === 'Times New Roman' || family === 'Georgia' || family === 'Garamond') {
      if (bold && italic) std = StandardFonts.TimesRomanBoldItalic;
      else if (bold) std = StandardFonts.TimesRomanBold;
      else if (italic) std = StandardFonts.TimesRomanItalic;
      else std = StandardFonts.TimesRoman;
    } else if (family === 'Courier New' || family === 'Consolas' || family === 'Monaco') {
      if (bold && italic) std = StandardFonts.CourierBoldOblique;
      else if (bold) std = StandardFonts.CourierBold;
      else if (italic) std = StandardFonts.CourierOblique;
      else std = StandardFonts.Courier;
    } else {
      if (bold && italic) std = StandardFonts.HelveticaBoldOblique;
      else if (bold) std = StandardFonts.HelveticaBold;
      else if (italic) std = StandardFonts.HelveticaOblique;
      else std = StandardFonts.Helvetica;
    }
    const existing = fontCache.get(std);
    if (existing) return existing;
    const embedded = await pdfDoc.embedFont(std);
    fontCache.set(std, embedded);
    return embedded;
  };

  const pages = pdfDoc.getPages();
  const totalPages = pages.length;
  const form = pdfDoc.getForm();
  const radioGroups = new Map<string, ReturnType<typeof form.createRadioGroup>>();

  for (let i = 0; i < totalPages; i++) {
    const pageNum = i + 1;
    const page = pages[i];
    const { width: pageW, height: pageH } = page.getSize();

    if (removeExistingAnnots) {
      page.node.delete(pdfDoc.context.obj('Annots') as unknown as never);
    }

    // 1. Modified, deleted & added Text Blocks
    const blocks = blocksByPage[pageNum] ?? [];
    for (const block of blocks) {
      if (block.isDeleted) {
        const bg = hexToRgb(block.bgColor || '#ffffff');
        page.drawRectangle({
          x: block.x - 1.5,
          y: pageH - (block.y + block.height + 1.5),
          width: block.width + 4,
          height: block.height + 3,
          color: rgb(bg.r, bg.g, bg.b),
        });
        continue;
      }

      if (!block.isModified && !block.isCustomAdded) continue;

      if (!block.isCustomAdded) {
        const bg = hexToRgb(block.bgColor || '#ffffff');
        page.drawRectangle({
          x: block.x - 2,
          y: pageH - (block.y + block.height + 2),
          width: block.width + 6,
          height: block.height + 4,
          color: rgb(bg.r, bg.g, bg.b),
        });
      }

      const useVector =
        isStandardVectorFont(block.fontFamily) &&
        !block.underline &&
        !block.text.includes('\n') &&
        isWinAnsiSafe(block.text);

      if (useVector) {
        const font = await getVectorFont(block.fontFamily, block.bold, block.italic);
        const col = hexToRgb(block.color);
        const pdfBaseline = block.isCustomAdded
          ? pageH - (block.y + block.fontSize * 0.9)
          : pageH - block.baselineY;
        page.drawText(block.text, {
          x: block.x,
          y: pdfBaseline,
          size: block.fontSize,
          font,
          color: rgb(col.r, col.g, col.b),
        });
      } else {
        const rendered = renderTextBlockToPng(block);
        const img = await pdfDoc.embedPng(rendered.bytes);
        const topY = block.isCustomAdded
          ? pageH - block.y - rendered.heightPt
          : pageH - block.baselineY + block.fontSize * 0.92 - rendered.heightPt;
        page.drawImage(img, {
          x: Math.max(0, block.x - 2),
          y: topY,
          width: rendered.widthPt,
          height: rendered.heightPt,
        });
      }
    }

    // 2. Elements (Whiteout, Shapes, Annotations, Images/Stamps/Signatures, Links, Forms)
    const elements = elementsByPage[pageNum] ?? [];
    for (const el of elements) {
      if (el.kind === 'whiteout') {
        const c = hexToRgb(el.fillColor || '#ffffff');
        page.drawRectangle({
          x: el.x,
          y: pageH - (el.y + el.height),
          width: el.width,
          height: el.height,
          color: rgb(c.r, c.g, c.b),
        });
      } else if (el.kind === 'image' || el.kind === 'stamp' || el.kind === 'signature') {
        const { bytes, isPng } = dataUrlToUint8Array(el.src);
        if (bytes.length > 0) {
          const embedded = isPng ? await pdfDoc.embedPng(bytes) : await pdfDoc.embedJpg(bytes);
          page.drawImage(embedded, {
            x: el.x,
            y: pageH - (el.y + el.height),
            width: el.width,
            height: el.height,
            opacity: el.opacity ?? 1,
          });
        }
      } else if (el.kind === 'shape') {
        const stroke = hexToRgb(el.strokeColor || '#2563eb');
        const fill = el.fillColor && el.fillColor !== 'transparent' ? hexToRgb(el.fillColor) : null;
        if (el.shapeType === 'rect') {
          page.drawRectangle({
            x: el.x,
            y: pageH - (el.y + el.height),
            width: el.width,
            height: el.height,
            borderColor: rgb(stroke.r, stroke.g, stroke.b),
            borderWidth: el.strokeWidth,
            borderOpacity: el.opacity,
            ...(fill ? { color: rgb(fill.r, fill.g, fill.b), opacity: el.opacity * 0.25 } : {}),
          });
        } else if (el.shapeType === 'ellipse') {
          page.drawEllipse({
            x: el.x + el.width / 2,
            y: pageH - (el.y + el.height / 2),
            xScale: el.width / 2,
            yScale: el.height / 2,
            borderColor: rgb(stroke.r, stroke.g, stroke.b),
            borderWidth: el.strokeWidth,
            borderOpacity: el.opacity,
            ...(fill ? { color: rgb(fill.r, fill.g, fill.b), opacity: el.opacity * 0.25 } : {}),
          });
        } else if (el.shapeType === 'line' || el.shapeType === 'arrow') {
          const x1 = el.start?.x ?? el.x;
          const y1 = pageH - (el.start?.y ?? el.y);
          const x2 = el.end?.x ?? el.x + el.width;
          const y2 = pageH - (el.end?.y ?? el.y + el.height);
          page.drawLine({
            start: { x: x1, y: y1 },
            end: { x: x2, y: y2 },
            thickness: el.strokeWidth,
            color: rgb(stroke.r, stroke.g, stroke.b),
            opacity: el.opacity,
          });
          if (el.shapeType === 'arrow') {
            const angle = Math.atan2(y2 - y1, x2 - x1);
            const headLen = Math.max(10, el.strokeWidth * 3.5);
            for (const dir of [-1, 1]) {
              page.drawLine({
                start: { x: x2, y: y2 },
                end: {
                  x: x2 - headLen * Math.cos(angle + dir * (Math.PI / 6)),
                  y: y2 - headLen * Math.sin(angle + dir * (Math.PI / 6)),
                },
                thickness: el.strokeWidth,
                color: rgb(stroke.r, stroke.g, stroke.b),
                opacity: el.opacity,
              });
            }
          }
        }
      } else if (el.kind === 'annotation') {
        const col = hexToRgb(el.color);
        if (el.annotType === 'highlight') {
          page.drawRectangle({
            x: el.x,
            y: pageH - (el.y + el.height),
            width: el.width,
            height: el.height,
            color: rgb(col.r, col.g, col.b),
            opacity: el.opacity ?? 0.35,
          });
        } else if (el.annotType === 'underline') {
          page.drawLine({
            start: { x: el.x, y: pageH - (el.y + el.height) },
            end: { x: el.x + el.width, y: pageH - (el.y + el.height) },
            thickness: Math.max(1.5, el.strokeWidth),
            color: rgb(col.r, col.g, col.b),
          });
        } else if (el.annotType === 'strikeout') {
          page.drawLine({
            start: { x: el.x, y: pageH - (el.y + el.height / 2) },
            end: { x: el.x + el.width, y: pageH - (el.y + el.height / 2) },
            thickness: Math.max(1.5, el.strokeWidth),
            color: rgb(col.r, col.g, col.b),
          });
        } else if (el.annotType === 'freehand' && el.points && el.points.length > 1) {
          for (let k = 1; k < el.points.length; k++) {
            const p0 = el.points[k - 1];
            const p1 = el.points[k];
            page.drawLine({
              start: { x: p0.x, y: pageH - p0.y },
              end: { x: p1.x, y: pageH - p1.y },
              thickness: el.strokeWidth,
              color: rgb(col.r, col.g, col.b),
              opacity: el.opacity ?? 1,
            });
          }
        } else if (el.annotType === 'comment' && el.commentText) {
          const badgeFont = await getVectorFont('Helvetica', true, false);
          page.drawRectangle({
            x: el.x,
            y: pageH - (el.y + 18),
            width: 18,
            height: 18,
            color: rgb(col.r, col.g, col.b),
          });
          page.drawText('!', {
            x: el.x + 6,
            y: pageH - (el.y + 14),
            size: 11,
            font: badgeFont,
            color: rgb(1, 1, 1),
          });
        }
      } else if (el.kind === 'link' && el.target) {
        const uri =
          el.linkType === 'email'
            ? `mailto:${el.target}`
            : el.linkType === 'phone'
              ? `tel:${el.target}`
              : el.target;
        const rectArr = [el.x, pageH - (el.y + el.height), el.x + el.width, pageH - el.y];

        if (el.linkType === 'page') {
          const targetIdx = Math.max(0, Math.min(totalPages - 1, Number(el.target) - 1));
          const targetRef = pages[targetIdx].ref;
          const linkRef = pdfDoc.context.register(
            pdfDoc.context.obj({
              Type: 'Annot',
              Subtype: 'Link',
              Rect: rectArr,
              Border: [0, 0, el.showBorder ? 1 : 0],
              Dest: [targetRef, 'Fit'],
            })
          );
          page.node.addAnnot(linkRef);
        } else {
          const linkRef = pdfDoc.context.register(
            pdfDoc.context.obj({
              Type: 'Annot',
              Subtype: 'Link',
              Rect: rectArr,
              Border: [0, 0, el.showBorder ? 1 : 0],
              A: {
                Type: 'Action',
                S: 'URI',
                URI: uri,
              },
            })
          );
          page.node.addAnnot(linkRef);
        }
      }
    }

    // 3. Real interactive AcroForm fields sorted by tabOrder
    const formElements = elements
      .filter((e): e is Extract<PdfEditorElement, { kind: 'form' }> => e.kind === 'form')
      .sort((a, b) => a.tabOrder - b.tabOrder);

    for (const f of formElements) {
      const safeName = `${f.name || 'field'}_${f.id.slice(0, 6)}`;
      const pdfY = pageH - (f.y + f.height);
      try {
        if (f.fieldType === 'text' || f.fieldType === 'multiline' || f.fieldType === 'signature') {
          const tf = form.createTextField(safeName);
          if (f.fieldType === 'multiline') tf.enableMultiline();
          tf.setText(toSafeWinAnsi(f.value || (f.fieldType === 'signature' ? 'Signature' : '')));
          tf.addToPage(page, {
            x: f.x,
            y: pdfY,
            width: Math.max(24, f.width),
            height: Math.max(16, f.height),
          });
          tf.setFontSize(Math.min(18, Math.max(8, f.fontSize)));
        } else if (f.fieldType === 'checkbox') {
          const cb = form.createCheckBox(safeName);
          if (f.checked) cb.check();
          cb.addToPage(page, {
            x: f.x,
            y: pdfY,
            width: Math.max(14, Math.min(28, f.width)),
            height: Math.max(14, Math.min(28, f.height)),
          });
        } else if (f.fieldType === 'dropdown') {
          const dd = form.createDropdown(safeName);
          const opts = f.options.length > 0 ? f.options : ['Option 1', 'Option 2'];
          dd.addOptions(opts);
          if (f.value && opts.includes(f.value)) dd.select(f.value);
          dd.addToPage(page, {
            x: f.x,
            y: pdfY,
            width: Math.max(40, f.width),
            height: Math.max(18, f.height),
          });
        } else if (f.fieldType === 'radio') {
          const groupKey = f.name || `radio_p${pageNum}`;
          let rg = radioGroups.get(groupKey);
          if (!rg) {
            rg = form.createRadioGroup(groupKey);
            radioGroups.set(groupKey, rg);
          }
          const optVal = toSafeWinAnsi(f.value || `opt_${f.id.slice(0, 4)}`);
          rg.addOptionToPage(optVal, page, {
            x: f.x,
            y: pdfY,
            width: Math.max(14, Math.min(26, f.width)),
            height: Math.max(14, Math.min(26, f.height)),
          });
          if (f.checked) rg.select(optVal);
        }
      } catch {
        // Fallback if duplicate name conflict occurs
      }
    }

    // 4. Watermark
    if (watermark?.enabled && watermark.text.trim()) {
      const wmFont = await getVectorFont('Helvetica', true, false);
      const col = hexToRgb(watermark.color || '#64748b');
      const label = toSafeWinAnsi(watermark.text);
      const textWidth = wmFont.widthOfTextAtSize(label, watermark.fontSize);
      page.drawText(label, {
        x: Math.max(24, (pageW - textWidth * 0.7) / 2),
        y: pageH * 0.45,
        size: watermark.fontSize,
        font: wmFont,
        color: rgb(col.r, col.g, col.b),
        opacity: Math.max(0.05, Math.min(0.8, watermark.opacity)),
        rotate: degrees(watermark.rotation ?? -35),
      });
    }

    // 5. Header / Footer / Page Numbers / Bates Numbering
    if (headerFooter?.enabled) {
      const hfFont = await getVectorFont('Helvetica', false, false);
      const col = hexToRgb(headerFooter.color || '#475569');
      const sz = Math.max(7, Math.min(18, headerFooter.fontSize || 10));

      if (headerFooter.headerText.trim()) {
        page.drawText(toSafeWinAnsi(headerFooter.headerText), {
          x: 32,
          y: pageH - 22,
          size: sz,
          font: hfFont,
          color: rgb(col.r, col.g, col.b),
        });
      }

      if (headerFooter.footerText.trim()) {
        page.drawText(toSafeWinAnsi(headerFooter.footerText), {
          x: 32,
          y: 14,
          size: sz,
          font: hfFont,
          color: rgb(col.r, col.g, col.b),
        });
      }

      if (headerFooter.includePageNumbers) {
        const pgLabel = `Page ${pageNum} of ${totalPages}`;
        const w = hfFont.widthOfTextAtSize(pgLabel, sz);
        page.drawText(pgLabel, {
          x: (pageW - w) / 2,
          y: 14,
          size: sz,
          font: hfFont,
          color: rgb(col.r, col.g, col.b),
        });
      }

      if (headerFooter.batesPrefix.trim()) {
        const num = String((headerFooter.batesStart || 1) + i).padStart(4, '0');
        const bates = toSafeWinAnsi(`${headerFooter.batesPrefix}-${num}`);
        const bw = hfFont.widthOfTextAtSize(bates, sz);
        page.drawText(bates, {
          x: pageW - bw - 32,
          y: 14,
          size: sz,
          font: hfFont,
          color: rgb(col.r, col.g, col.b),
        });
      }
    }
  }

  if (flattenForms) {
    try {
      form.flatten();
    } catch {
      // Ignore if no form widgets exist
    }
  }

  let finalBytes = await pdfDoc.save();

  // Optional true Grayscale export via PDF.js + grayscale canvas filter + pdf-lib re-assembly
  if (grayscale && pdfJsDoc) {
    const grayDoc = await PDFDocument.create();
    const loadedEdited = await (await import('pdfjs-dist')).getDocument({
      data: finalBytes.slice(0),
    }).promise;
    const gCanvas = document.createElement('canvas');

    for (let p = 1; p <= loadedEdited.numPages; p++) {
      const pg = await loadedEdited.getPage(p);
      const baseVp = pg.getViewport({ scale: 1 });
      const renderVp = pg.getViewport({ scale: 1.8 });
      gCanvas.width = Math.round(renderVp.width);
      gCanvas.height = Math.round(renderVp.height);
      const ctx = gCanvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) continue;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, gCanvas.width, gCanvas.height);
      await pg.render({ canvas: gCanvas, canvasContext: ctx, viewport: renderVp }).promise;

      const imgData = ctx.getImageData(0, 0, gCanvas.width, gCanvas.height);
      const d = imgData.data;
      for (let idx = 0; idx < d.length; idx += 4) {
        const luma = 0.299 * d[idx] + 0.587 * d[idx + 1] + 0.114 * d[idx + 2];
        d[idx] = d[idx + 1] = d[idx + 2] = luma;
      }
      ctx.putImageData(imgData, 0, 0);

      const jpgDataUrl = gCanvas.toDataURL('image/jpeg', 0.92);
      const jpgBin = atob(jpgDataUrl.split(',')[1]);
      const jpgBytes = new Uint8Array(jpgBin.length);
      for (let j = 0; j < jpgBin.length; j++) jpgBytes[j] = jpgBin.charCodeAt(j);

      const embeddedJpg = await grayDoc.embedJpg(jpgBytes);
      const newPage = grayDoc.addPage([baseVp.width, baseVp.height]);
      newPage.drawImage(embeddedJpg, { x: 0, y: 0, width: baseVp.width, height: baseVp.height });
    }
    gCanvas.width = 0;
    gCanvas.height = 0;
    finalBytes = await grayDoc.save();
  }

  const outArray = new Uint8Array(finalBytes);
  const cleanName = fileName.replace(/\.pdf$/i, '') || 'document';
  triggerDownloadBlob(new Blob([outArray.buffer], { type: 'application/pdf' }), `${cleanName}-edited.pdf`);
}

export interface PagePlanItem {
  sourcePage: number; // 1-based original page index
  rotateDelta: number; // multiple of 90
}

/**
 * Reorganizes, rotates, duplicates, or deletes PDF pages and returns updated ArrayBuffer.
 */
export async function rebuildOrganizedPdf(
  pdfData: ArrayBuffer,
  plan: PagePlanItem[]
): Promise<ArrayBuffer> {
  const srcDoc = await PDFDocument.load(pdfData.slice(0), { ignoreEncryption: true });
  const dstDoc = await PDFDocument.create();

  for (const item of plan) {
    const [copied] = await dstDoc.copyPages(srcDoc, [item.sourcePage - 1]);
    if (item.rotateDelta % 360 !== 0) {
      const curr = copied.getRotation().angle;
      copied.setRotation(degrees((curr + item.rotateDelta + 360) % 360));
    }
    dstDoc.addPage(copied);
  }

  const saved = await dstDoc.save();
  const out = new Uint8Array(saved);
  return out.buffer;
}

/**
 * Merges base PDF with another PDF (append or alternate/interleave pages).
 */
export async function mergeTwoPdfs(
  primaryData: ArrayBuffer,
  secondaryData: ArrayBuffer,
  alternateMix = false
): Promise<{ buffer: ArrayBuffer; totalPages: number }> {
  const docA = await PDFDocument.load(primaryData.slice(0), { ignoreEncryption: true });
  const docB = await PDFDocument.load(secondaryData.slice(0), { ignoreEncryption: true });
  const outDoc = await PDFDocument.create();

  const countA = docA.getPageCount();
  const countB = docB.getPageCount();

  if (alternateMix) {
    const max = Math.max(countA, countB);
    for (let i = 0; i < max; i++) {
      if (i < countA) {
        const [pA] = await outDoc.copyPages(docA, [i]);
        outDoc.addPage(pA);
      }
      if (i < countB) {
        const [pB] = await outDoc.copyPages(docB, [i]);
        outDoc.addPage(pB);
      }
    }
  } else {
    const copiedA = await outDoc.copyPages(docA, docA.getPageIndices());
    copiedA.forEach(p => outDoc.addPage(p));
    const copiedB = await outDoc.copyPages(docB, docB.getPageIndices());
    copiedB.forEach(p => outDoc.addPage(p));
  }

  const saved = await outDoc.save();
  const out = new Uint8Array(saved);
  return { buffer: out.buffer, totalPages: outDoc.getPageCount() };
}

/**
 * Splits PDF into N-page chunks and downloads as a ZIP (or single PDF if extracting selected pages).
 */
export async function extractOrSplitPdf(params: {
  pdfData: ArrayBuffer;
  fileName: string;
  mode: 'extract-selected' | 'split-every-n' | 'split-half';
  selectedPages?: number[];
  chunkSize?: number;
}): Promise<void> {
  const src = await PDFDocument.load(params.pdfData.slice(0), { ignoreEncryption: true });
  const total = src.getPageCount();
  const baseName = params.fileName.replace(/\.pdf$/i, '') || 'document';

  if (params.mode === 'extract-selected') {
    const picks = (params.selectedPages ?? []).filter(p => p >= 1 && p <= total);
    if (picks.length === 0) return;
    const out = await PDFDocument.create();
    const pages = await out.copyPages(src, picks.map(p => p - 1));
    pages.forEach(p => out.addPage(p));
    const bytes = new Uint8Array(await out.save());
    triggerDownloadBlob(new Blob([bytes.buffer], { type: 'application/pdf' }), `${baseName}-extracted.pdf`);
    return;
  }

  const zip = new JSZip();
  if (params.mode === 'split-half') {
    const mid = Math.max(1, Math.ceil(total / 2));
    const ranges = [
      Array.from({ length: mid }, (_, i) => i),
      Array.from({ length: total - mid }, (_, i) => mid + i),
    ].filter(r => r.length > 0);
    for (let idx = 0; idx < ranges.length; idx++) {
      const part = await PDFDocument.create();
      const pages = await part.copyPages(src, ranges[idx]);
      pages.forEach(p => part.addPage(p));
      zip.file(`${baseName}-part-${idx + 1}.pdf`, await part.save());
    }
  } else {
    const step = Math.max(1, params.chunkSize || 1);
    let partIdx = 1;
    for (let start = 0; start < total; start += step) {
      const indices = Array.from({ length: Math.min(step, total - start) }, (_, i) => start + i);
      const part = await PDFDocument.create();
      const pages = await part.copyPages(src, indices);
      pages.forEach(p => part.addPage(p));
      zip.file(`${baseName}-part-${partIdx++}.pdf`, await part.save());
    }
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  triggerDownloadBlob(zipBlob, `${baseName}-split.zip`);
}

/**
 * Exports all PDF pages rendered to PNG or JPG inside a ZIP archive.
 */
export async function exportPdfAsImagesZip(
  pdfJsDoc: PDFDocumentProxy,
  fileName: string,
  format: 'png' | 'jpeg'
): Promise<void> {
  const zip = new JSZip();
  const canvas = document.createElement('canvas');
  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const ext = format === 'png' ? 'png' : 'jpg';
  const baseName = fileName.replace(/\.pdf$/i, '') || 'document';

  for (let p = 1; p <= pdfJsDoc.numPages; p++) {
    const page = await pdfJsDoc.getPage(p);
    const vp = page.getViewport({ scale: 2 });
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;

    const dataUrl = canvas.toDataURL(mime, 0.92);
    zip.file(`${baseName}-page-${p}.${ext}`, dataUrl.split(',')[1], { base64: true });
  }
  canvas.width = 0;
  canvas.height = 0;

  const blob = await zip.generateAsync({ type: 'blob' });
  triggerDownloadBlob(blob, `${baseName}-${ext}-pages.zip`);
}

/**
 * Converts extracted & edited text blocks to TXT, CSV, or Word-compatible .doc HTML.
 */
export function exportDocumentTextFormat(
  fileName: string,
  totalPages: number,
  blocksByPage: Record<number, PdfTextBlock[]>,
  format: 'txt' | 'csv' | 'doc'
) {
  const baseName = fileName.replace(/\.pdf$/i, '') || 'document';

  if (format === 'txt') {
    const parts: string[] = [];
    for (let p = 1; p <= totalPages; p++) {
      const blocks = (blocksByPage[p] ?? []).filter(b => !b.isDeleted);
      if (blocks.length === 0) continue;
      parts.push(`=== Page ${p} ===\n${blocks.map(b => b.text).join('\n')}`);
    }
    triggerDownloadBlob(
      new Blob([parts.join('\n\n')], { type: 'text/plain;charset=utf-8' }),
      `${baseName}.txt`
    );
  } else if (format === 'csv') {
    const rows = ['Page,FontFamily,Style,SizePt,Color,Text'];
    for (let p = 1; p <= totalPages; p++) {
      for (const b of (blocksByPage[p] ?? []).filter(x => !x.isDeleted)) {
        const style = `${b.bold ? 'Bold' : ''}${b.italic ? ' Italic' : ''}`.trim() || 'Regular';
        const esc = `"${b.text.replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
        rows.push(`${p},"${b.fontFamily}","${style}",${b.fontSize},"${b.color}",${esc}`);
      }
    }
    triggerDownloadBlob(
      new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' }),
      `${baseName}.csv`
    );
  } else {
    const bodyParts: string[] = [];
    for (let p = 1; p <= totalPages; p++) {
      const blocks = (blocksByPage[p] ?? []).filter(b => !b.isDeleted);
      if (blocks.length === 0) continue;
      bodyParts.push(`<h3>Page ${p}</h3>`);
      for (const b of blocks) {
        const escaped = b.text
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/\n/g, '<br/>');
        bodyParts.push(
          `<p style="font-family:${getEditorFontCss(b.fontFamily)};font-size:${b.fontSize}pt;font-weight:${b.bold ? 'bold' : 'normal'};font-style:${b.italic ? 'italic' : 'normal'};color:${b.color};margin:4pt 0;">${escaped}</p>`
        );
      }
    }
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${baseName}</title></head><body>${bodyParts.join('')}</body></html>`;
    triggerDownloadBlob(
      new Blob([html], { type: 'application/msword;charset=utf-8' }),
      `${baseName}.doc`
    );
  }
}

/**
 * Converts uploaded PNG/JPG images OR plain text/HTML into a brand-new PDF ArrayBuffer.
 */
export async function convertFilesOrTextToPdf(params: {
  images?: File[];
  plainText?: string;
}): Promise<{ buffer: ArrayBuffer; fileName: string; totalPages: number }> {
  const doc = await PDFDocument.create();

  if (params.images && params.images.length > 0) {
    for (const file of params.images) {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const isPng = file.type === 'image/png' || file.name.toLowerCase().endsWith('.png');
      const img = isPng ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
      const page = doc.addPage([Math.max(200, img.width), Math.max(200, img.height)]);
      page.drawImage(img, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
    }
    const saved = await doc.save();
    return {
      buffer: new Uint8Array(saved).buffer,
      fileName: 'converted-images.pdf',
      totalPages: doc.getPageCount(),
    };
  }

  const font = await doc.embedFont(StandardFonts.Helvetica);
  const text = toSafeWinAnsi(params.plainText || 'Blank ScratchPen PDF Document');
  const pageW = 612;
  const pageH = 792;
  const margin = 52;
  const fontSize = 12;
  const lineH = 18;
  const maxW = pageW - margin * 2;

  const lines: string[] = [];
  for (const para of text.split('\n')) {
    const words = para.split(/\s+/);
    let curr = '';
    for (const w of words) {
      const test = curr ? `${curr} ${w}` : w;
      if (font.widthOfTextAtSize(test, fontSize) <= maxW) {
        curr = test;
      } else {
        if (curr) lines.push(curr);
        curr = w;
      }
    }
    lines.push(curr);
  }

  let page = doc.addPage([pageW, pageH]);
  let y = pageH - margin;
  for (const line of lines) {
    if (y < margin) {
      page = doc.addPage([pageW, pageH]);
      y = pageH - margin;
    }
    if (line) {
      page.drawText(line, { x: margin, y, size: fontSize, font, color: rgb(0.08, 0.09, 0.12) });
    }
    y -= lineH;
  }

  const saved = await doc.save();
  return {
    buffer: new Uint8Array(saved).buffer,
    fileName: 'converted-text.pdf',
    totalPages: doc.getPageCount(),
  };
}
