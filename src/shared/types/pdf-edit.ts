export type EditorFontFamily =
  | 'Helvetica'
  | 'Arial'
  | 'Calibri'
  | 'Times New Roman'
  | 'Georgia'
  | 'Verdana'
  | 'Courier New'
  | 'Garamond'
  | 'Trebuchet MS'
  | 'Inter';

export type FontCategory = 'serif' | 'sans-serif' | 'monospace';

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

export interface PdfEditSession {
  id: string;
  fileName: string;
  pdfData: ArrayBuffer;
  totalPages: number;
  /** Extracted & edited text blocks keyed by 1-based page number */
  blocksByPage: Record<number, PdfTextBlock[]>;
  createdAt: number;
  updatedAt: number;
  isDeleted: boolean;
}
