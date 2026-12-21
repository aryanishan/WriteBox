'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { PdfSavedSignature } from '@/shared/types/pdf-edit';
import { cn, generateId } from '@/shared/utils';
import { X, PenTool, Type, Upload, Camera, Trash2, Check, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';

interface PdfSignatureModalProps {
  open: boolean;
  savedSignatures: PdfSavedSignature[];
  onClose: () => void;
  onSelectSignature: (dataUrl: string, name: string) => void;
  onSaveSignature: (sig: PdfSavedSignature) => void;
  onDeleteSignature: (id: string) => void;
}

const SIGNATURE_FONTS = [
  { label: 'Brush Script', css: '"Brush Script MT", "Segoe Script", cursive' },
  { label: 'Dancing / Cursive', css: 'cursive' },
  { label: 'Georgia Italic', css: 'italic 44px Georgia, serif' },
  { label: 'Times Classic', css: 'italic 42px "Times New Roman", serif' },
];

export function PdfSignatureModal({
  open,
  savedSignatures,
  onClose,
  onSelectSignature,
  onSaveSignature,
  onDeleteSignature,
}: PdfSignatureModalProps) {
  const [tab, setTab] = useState<'draw' | 'type' | 'upload' | 'camera'>('draw');
  const [inkColor, setInkColor] = useState('#111827');
  const [typedName, setTypedName] = useState('');
  const [fontIdx, setFontIdx] = useState(0);
  const [uploadPreview, setUploadPreview] = useState<string | null>(null);
  const [removeBg, setRemoveBg] = useState(true);
  const [cameraActive, setCameraActive] = useState(false);

  const drawCanvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (!open || tab !== 'camera') {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
        streamRef.current = null;
      }
      queueMicrotask(() => setCameraActive(false));
    }
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
        streamRef.current = null;
      }
    };
  }, [open, tab]);

  if (!open) return null;

  const clearDraw = () => {
    const c = drawCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    ctx?.clearRect(0, 0, c.width, c.height);
  };

  const handleDrawPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = drawCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const r = c.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * c.width;
    const y = ((e.clientY - r.top) / r.height) * c.height;
    drawingRef.current = true;
    c.setPointerCapture(e.pointerId);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const handleDrawPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !drawCanvasRef.current) return;
    const c = drawCanvasRef.current;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const r = c.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * c.width;
    const y = ((e.clientY - r.top) / r.height) * c.height;
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handleDrawPointerUp = () => {
    drawingRef.current = false;
  };

  const createTypedSignatureDataUrl = (): string => {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 140;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const chosen = SIGNATURE_FONTS[fontIdx];
    ctx.font = chosen.css.includes('italic') ? chosen.css : `48px ${chosen.css}`;
    ctx.fillStyle = inkColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(typedName.trim() || 'Signature', canvas.width / 2, canvas.height / 2);
    return canvas.toDataURL('image/png');
  };

  const handleUploadImage = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxW = 460;
        const scale = Math.min(1, maxW / img.width);
        canvas.width = Math.max(40, Math.round(img.width * scale));
        canvas.height = Math.max(20, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        if (removeBg) {
          const id = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const d = id.data;
          for (let i = 0; i < d.length; i += 4) {
            if (d[i] > 218 && d[i + 1] > 218 && d[i + 2] > 218) {
              d[i + 3] = 0;
            }
          }
          ctx.putImageData(id, 0, 0);
        }
        setUploadPreview(canvas.toDataURL('image/png'));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      streamRef.current = stream;
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch {
      toast.error('Camera access unavailable or denied');
    }
  };

  const captureCamera = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const canvas = document.createElement('canvas');
    canvas.width = 440;
    canvas.height = 180;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
    // Boost contrast slightly for photographed ink signatures
    const id = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = id.data;
    for (let i = 0; i < d.length; i += 4) {
      const luma = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      if (luma > 165) {
        d[i + 3] = 0;
      } else {
        d[i] = 17;
        d[i + 1] = 24;
        d[i + 2] = 39;
      }
    }
    ctx.putImageData(id, 0, 0);
    setUploadPreview(canvas.toDataURL('image/png'));
    stopCamera();
    setTab('upload');
    toast.success('Captured signature from camera');
  };

  const handleUseSignature = () => {
    let dataUrl = '';
    let label = 'Signature';

    if (tab === 'draw' && drawCanvasRef.current) {
      dataUrl = drawCanvasRef.current.toDataURL('image/png');
      label = 'Drawn Signature';
    } else if (tab === 'type') {
      if (!typedName.trim()) {
        toast.info('Type your signature first');
        return;
      }
      dataUrl = createTypedSignatureDataUrl();
      label = typedName.trim();
    } else if (tab === 'upload' && uploadPreview) {
      dataUrl = uploadPreview;
      label = 'Uploaded Signature';
    } else {
      toast.info('Create or capture a signature first');
      return;
    }

    onSaveSignature({
      id: generateId(),
      name: label,
      dataUrl,
      createdAt: Date.now(),
    });
    onSelectSignature(dataUrl, label);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-[var(--radius-lg)] bg-[var(--color-surface-raised)] border border-[var(--color-border)] shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--color-border)]">
          <div className="flex items-center gap-2">
            <PenTool size={16} className="text-[var(--color-accent)]" />
            <h2 className="text-sm font-semibold text-[var(--color-text-primary)]">
              Create or Insert Signature
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex border-b border-[var(--color-border)] px-4 pt-2 gap-1 bg-[var(--color-surface)]">
          {[
            { id: 'draw' as const, label: 'Draw', icon: <PenTool size={13} /> },
            { id: 'type' as const, label: 'Type', icon: <Type size={13} /> },
            { id: 'upload' as const, label: 'Upload', icon: <Upload size={13} /> },
            { id: 'camera' as const, label: 'Camera', icon: <Camera size={13} /> },
          ].map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                'flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer',
                tab === t.id
                  ? 'border-[var(--color-accent)] text-[var(--color-accent)]'
                  : 'border-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              )}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        <div className="p-4 space-y-3">
          {/* Ink Color Picker */}
          {(tab === 'draw' || tab === 'type') && (
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span className="text-xs text-[var(--color-text-secondary)]">Ink:</span>
                {['#111827', '#1d4ed8', '#dc2626'].map(c => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setInkColor(c)}
                    className={cn(
                      'w-5 h-5 rounded-full border cursor-pointer',
                      inkColor === c ? 'ring-2 ring-offset-1 ring-[var(--color-accent)] border-white' : 'border-black/20'
                    )}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              {tab === 'draw' && (
                <button
                  type="button"
                  onClick={clearDraw}
                  className="flex items-center gap-1 text-xs text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] cursor-pointer"
                >
                  <RotateCcw size={12} />
                  <span>Clear</span>
                </button>
              )}
            </div>
          )}

          {tab === 'draw' && (
            <canvas
              ref={drawCanvasRef}
              width={460}
              height={150}
              onPointerDown={handleDrawPointerDown}
              onPointerMove={handleDrawPointerMove}
              onPointerUp={handleDrawPointerUp}
              onPointerLeave={handleDrawPointerUp}
              className="w-full h-[150px] rounded-[var(--radius-md)] border border-dashed border-[var(--color-border)] bg-white cursor-crosshair touch-none"
            />
          )}

          {tab === 'type' && (
            <div className="space-y-2.5">
              <input
                type="text"
                value={typedName}
                onChange={e => setTypedName(e.target.value)}
                placeholder="Type your full name or initials..."
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] text-sm text-[var(--color-text-primary)] outline-none focus:border-[var(--color-accent)]"
              />
              <div className="grid grid-cols-2 gap-2">
                {SIGNATURE_FONTS.map((f, idx) => (
                  <button
                    key={f.label}
                    type="button"
                    onClick={() => setFontIdx(idx)}
                    className={cn(
                      'p-2.5 rounded-[var(--radius-md)] border bg-white text-center cursor-pointer transition-colors overflow-hidden',
                      fontIdx === idx
                        ? 'border-[var(--color-accent)] ring-1 ring-[var(--color-accent)]'
                        : 'border-[var(--color-border)]'
                    )}
                  >
                    <div
                      className="text-2xl truncate"
                      style={{
                        fontFamily: f.css.includes('italic') ? undefined : f.css,
                        fontStyle: f.css.includes('italic') ? 'italic' : 'normal',
                        color: inkColor,
                      }}
                    >
                      {typedName.trim() || 'Your Signature'}
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5">{f.label}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {tab === 'upload' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-1.5 text-xs text-[var(--color-text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={removeBg}
                    onChange={e => setRemoveBg(e.target.checked)}
                  />
                  <span>Make white background transparent</span>
                </label>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--color-accent-light)] text-[var(--color-accent)] text-xs font-medium cursor-pointer"
                >
                  Choose Image
                </button>
              </div>
              <div className="h-[130px] rounded-[var(--radius-md)] border border-dashed border-[var(--color-border)] bg-white flex items-center justify-center overflow-hidden p-2">
                {uploadPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={uploadPreview} alt="Signature preview" className="max-h-full object-contain" />
                ) : (
                  <span className="text-xs text-slate-400">Upload a PNG or JPG signature image</span>
                )}
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg"
                className="hidden"
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) handleUploadImage(file);
                }}
              />
            </div>
          )}

          {tab === 'camera' && (
            <div className="space-y-2.5">
              <div className="h-[160px] rounded-[var(--radius-md)] border border-[var(--color-border)] bg-black flex items-center justify-center overflow-hidden">
                <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
              </div>
              <div className="flex justify-center gap-2">
                {!cameraActive ? (
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    className="px-3 py-1.5 rounded-[var(--radius-md)] bg-[var(--color-accent)] text-white text-xs font-medium cursor-pointer"
                  >
                    Start Camera
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={captureCamera}
                    className="px-3 py-1.5 rounded-[var(--radius-md)] bg-emerald-600 text-white text-xs font-medium cursor-pointer"
                  >
                    Capture Signature
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Saved Signatures */}
          {savedSignatures.length > 0 && (
            <div className="border-t border-[var(--color-border)] pt-2.5 space-y-1.5">
              <div className="text-[11px] font-medium text-[var(--color-text-secondary)]">
                Saved Signatures (click to place)
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {savedSignatures.map(sig => (
                  <div
                    key={sig.id}
                    className="relative group shrink-0 border border-[var(--color-border)] rounded bg-white p-1.5 cursor-pointer hover:border-[var(--color-accent)]"
                    onClick={() => {
                      onSelectSignature(sig.dataUrl, sig.name);
                      onClose();
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={sig.dataUrl} alt={sig.name} className="h-9 w-24 object-contain" />
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onDeleteSignature(sig.id);
                      }}
                      className="opacity-0 group-hover:opacity-100 absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-red-500 text-white flex items-center justify-center"
                    >
                      <Trash2 size={9} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="text-[10px] text-[var(--color-text-muted)]">
            Note: Electronic signatures placed here are for convenience and are not certified as legally binding.
          </p>
        </div>

        <div className="flex justify-end gap-2 px-4 py-3 border-t border-[var(--color-border)] bg-[var(--color-surface)]">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--color-border)] text-xs text-[var(--color-text-secondary)] cursor-pointer"
          >
            Cancel
          </button>
          {tab !== 'camera' && (
            <button
              type="button"
              onClick={handleUseSignature}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-[var(--radius-md)] bg-[var(--color-accent)] text-white text-xs font-medium cursor-pointer"
            >
              <Check size={13} />
              <span>Save &amp; Insert Signature</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
