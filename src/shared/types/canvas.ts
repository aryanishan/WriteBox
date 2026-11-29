export type CanvasTool =
  | 'select'
  | 'hand'
  | 'rect'
  | 'diamond'
  | 'ellipse'
  | 'arrow'
  | 'line'
  | 'pencil'
  | 'text'
  | 'sticky'
  | 'eraser';

export type StrokeStyle = 'solid' | 'dashed' | 'rough';
export type FillStyle = 'none' | 'solid' | 'cross-hatch' | 'hachure';
export type CanvasFont = 'handwritten' | 'sans' | 'mono';
export type StrokeWidthPreset = 1 | 2 | 4;

export interface CanvasPoint {
  x: number;
  y: number;
}

export interface CanvasElement {
  id: string;
  type: 'rect' | 'diamond' | 'ellipse' | 'arrow' | 'line' | 'pencil' | 'text' | 'sticky' | 'image';
  x: number;
  y: number;
  width: number;
  height: number;
  strokeColor: string;
  fillColor?: string;
  fillStyle: FillStyle;
  strokeWidth: StrokeWidthPreset;
  strokeStyle: StrokeStyle;
  roughness: number; // 0 (architect) to 2 (hand-drawn)
  opacity: number; // 10 to 100
  cornerRadius?: number;
  font?: CanvasFont;
  fontSize?: number;
  textAlign?: 'left' | 'center' | 'right';
  text?: string;
  points?: CanvasPoint[]; // for pencil, line, arrow (relative to x,y or absolute)
  src?: string; // for image element
  zIndex: number;
}
