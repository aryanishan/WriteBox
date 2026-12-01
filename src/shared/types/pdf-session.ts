export type PdfTool =
  | 'pointer'
  | 'laser'
  | 'marker'
  | 'pen'
  | 'rect'
  | 'circle'
  | 'line'
  | 'arrow'
  | 'eraser';

export interface PdfPoint {
  /** Normalized X coordinate (0..1 relative to page width) */
  x: number;
  /** Normalized Y coordinate (0..1 relative to page height) */
  y: number;
}

export interface PdfStroke {
  id: string;
  tool: Exclude<PdfTool, 'pointer' | 'laser' | 'eraser'>;
  color: string;
  width: number;
  opacity: number;
  points: PdfPoint[];
  start?: PdfPoint;
  end?: PdfPoint;
}

export interface PdfNextPoint {
  id: string;
  text: string;
  done: boolean;
}

export interface PdfSession {
  id: string;
  fileName: string;
  /** Stored PDF bytes as ArrayBuffer */
  pdfData: ArrayBuffer;
  totalPages: number;
  /** Annotations keyed by 1-based page number */
  annotations: Record<number, PdfStroke[]>;
  /** Teacher explanation text keyed by 1-based page number */
  pageExplanations: Record<number, string>;
  /** Overall lesson notes */
  summaryNotes: string;
  /** Key points to explain checklist */
  keyPoints: PdfNextPoint[];
  createdAt: number;
  updatedAt: number;
  isDeleted: boolean;
}
