export type FontCategory = 'sans-serif' | 'serif' | 'monospace' | 'display';

export type EditorFontFamily = string;

export interface PdfTextBlock {
  id: string;
  pageNumber: number;
  /** Block top-left & dimensions in base PDF points (scale = 1) */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Baseline Y coordinate in PDF canvas pixels (top-down at scale = 1) */
  baselineY: number;
  /** Original detected typography from PDF.js */
  originalText: string;
  detectedRawFont: string;
  detectedFontFamily: EditorFontFamily;
  detectedFontCategory: FontCategory;
  detectedBold: boolean;
  detectedItalic: boolean;
  detectedSize: number;
  detectedColor: string;
  /** Editable typography & content */
  text: string;
  fontFamily: EditorFontFamily;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  fontSize: number;
  color: string;
  bgColor: string;
  isCustomAdded?: boolean;
  isModified: boolean;
  isDeleted?: boolean;
}

export interface DetectedFontSummary {
  key: string;
  rawFont: string;
  fontFamily: EditorFontFamily;
  category: FontCategory;
  bold: boolean;
  italic: boolean;
  fontSize: number;
  count: number;
  sampleText: string;
  pageNumbers: number[];
}

export type PdfLinkType = 'url' | 'email' | 'phone' | 'page';
export type PdfFormFieldType =
  | 'text'
  | 'multiline'
  | 'dropdown'
  | 'checkbox'
  | 'radio'
  | 'signature';
export type PdfShapeKind = 'rect' | 'ellipse' | 'line' | 'arrow';
export type PdfAnnotKind = 'highlight' | 'underline' | 'strikeout' | 'freehand' | 'comment';

export type PdfEditorElement =
  | {
      id: string;
      kind: 'image' | 'stamp' | 'signature';
      pageNumber: number;
      x: number;
      y: number;
      width: number;
      height: number;
      src: string;
      label?: string;
      opacity: number;
    }
  | {
      id: string;
      kind: 'link';
      pageNumber: number;
      x: number;
      y: number;
      width: number;
      height: number;
      linkType: PdfLinkType;
      target: string;
      label?: string;
      showBorder?: boolean;
    }
  | {
      id: string;
      kind: 'form';
      pageNumber: number;
      x: number;
      y: number;
      width: number;
      height: number;
      fieldType: PdfFormFieldType;
      name: string;
      value: string;
      options: string[];
      checked: boolean;
      required: boolean;
      tabOrder: number;
      fontSize: number;
    }
  | {
      id: string;
      kind: 'whiteout';
      pageNumber: number;
      x: number;
      y: number;
      width: number;
      height: number;
      fillColor: string;
      isRedact?: boolean;
    }
  | {
      id: string;
      kind: 'shape';
      pageNumber: number;
      shapeType: PdfShapeKind;
      x: number;
      y: number;
      width: number;
      height: number;
      start?: { x: number; y: number };
      end?: { x: number; y: number };
      strokeColor: string;
      fillColor?: string;
      strokeWidth: number;
      opacity: number;
    }
  | {
      id: string;
      kind: 'annotation';
      pageNumber: number;
      annotType: PdfAnnotKind;
      x: number;
      y: number;
      width: number;
      height: number;
      color: string;
      opacity: number;
      strokeWidth: number;
      points?: { x: number; y: number }[];
      commentText?: string;
    };

export interface PdfSavedSignature {
  id: string;
  name: string;
  dataUrl: string;
  createdAt: number;
}

export interface PdfWatermarkConfig {
  enabled: boolean;
  text: string;
  color: string;
  fontSize: number;
  opacity: number;
  rotation: number;
}

export interface PdfHeaderFooterConfig {
  enabled: boolean;
  headerText: string;
  footerText: string;
  includePageNumbers: boolean;
  batesPrefix: string;
  batesStart: number;
  fontSize: number;
  color: string;
}

export interface PdfMetadataConfig {
  title: string;
  author: string;
  subject: string;
  keywords: string;
}

export interface PdfEditSession {
  id: string;
  fileName: string;
  pdfData: ArrayBuffer;
  totalPages: number;
  /** Extracted & edited text blocks keyed by 1-based page number */
  blocksByPage: Record<number, PdfTextBlock[]>;
  /** Images, stamps, signatures, links, forms, whiteouts, shapes & annotations by page */
  elementsByPage?: Record<number, PdfEditorElement[]>;
  signatures?: PdfSavedSignature[];
  watermark?: PdfWatermarkConfig;
  headerFooter?: PdfHeaderFooterConfig;
  metadata?: PdfMetadataConfig;
  createdAt: number;
  updatedAt: number;
  isDeleted: boolean;
}
