'use client';

import React, { useCallback, useEffect, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTheme } from '@/frontend/contexts/ThemeProvider';
import {
  FileText,
  PenLine,
  BookOpen,
  FileUp,
  ScanText,
  Sun,
  Moon,
  ChevronRight,
} from 'lucide-react';
import { BrandLogo } from '@/frontend/components/ui/BrandLogo';

const emptySubscribe = () => () => {};

export default function Home() {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const router = useRouter();

  const toggleTheme = useCallback(() => {
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
  }, [resolvedTheme, setTheme]);

  // Keyboard shortcuts: N -> Notes, B -> Book, P -> PDF Annotator, E -> PDF Editor, D -> Draw
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'n') router.push('/notes');
      if (key === 'b') router.push('/book');
      if (key === 'p') router.push('/pdf');
      if (key === 'e') router.push('/pdf-editor');
      if (key === 'd') router.push('/draw');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router]);

  if (!mounted) return null;

  return (
    <div className="launcher wb-dotted-bg">
      <header className="launcher-header">
        <button
          type="button"
          onClick={toggleTheme}
          className="launcher-theme-btn"
          aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} mode`}
        >
          {resolvedTheme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </header>

      <main className="launcher-main">
        <div className="flex items-center gap-3">
          <BrandLogo size="lg" />
          <div>
            <h1 className="launcher-brand">ScratchPen</h1>
            <p className="text-xs text-[var(--color-text-tertiary)]">
              Infinite canvas &amp; structured notes
            </p>
          </div>
        </div>

        {/* Simple 2 Columns x 2 Rows Workspace Grid */}
        <nav className="launcher-nav-grid" aria-label="Choose workspace">
          <Link href="/notes" className="launcher-option launcher-card" id="launcher-notes">
            <FileText size={20} className="launcher-option-icon" strokeWidth={1.6} />
            <div className="launcher-option-body">
              <span className="launcher-option-title">Creative Workspace</span>
              <span className="launcher-option-desc">
                Rich documents, books, collections &amp; rough pad
              </span>
            </div>
            <kbd className="launcher-kbd">N</kbd>
            <ChevronRight size={16} className="launcher-option-arrow" />
          </Link>

          <Link href="/book" className="launcher-option launcher-card" id="launcher-book">
            <BookOpen size={20} className="launcher-option-icon" strokeWidth={1.6} />
            <div className="launcher-option-body">
              <span className="launcher-option-title">Book Writing</span>
              <span className="launcher-option-desc">
                Two-page open book spreads with spine &amp; page turning
              </span>
            </div>
            <kbd className="launcher-kbd">B</kbd>
            <ChevronRight size={16} className="launcher-option-arrow" />
          </Link>

          <Link href="/pdf" className="launcher-option launcher-card" id="launcher-pdf">
            <FileUp size={20} className="launcher-option-icon" strokeWidth={1.6} />
            <div className="launcher-option-body">
              <span className="launcher-option-title">PDF Annotator</span>
              <span className="launcher-option-desc">
                Import PDFs, draw with markers &amp; explain in sidebar
              </span>
            </div>
            <kbd className="launcher-kbd">P</kbd>
            <ChevronRight size={16} className="launcher-option-arrow" />
          </Link>

          <Link href="/draw" className="launcher-option launcher-card" id="launcher-draw">
            <PenLine size={20} className="launcher-option-icon" strokeWidth={1.6} />
            <div className="launcher-option-body">
              <span className="launcher-option-title">Quick Whiteboard</span>
              <span className="launcher-option-desc">
                Standalone freehand canvas for sketches &amp; diagrams
              </span>
            </div>
            <kbd className="launcher-kbd">D</kbd>
            <ChevronRight size={16} className="launcher-option-arrow" />
          </Link>

          <Link
            href="/pdf-editor"
            className="launcher-option launcher-card sm:col-span-2"
            id="launcher-pdf-editor"
          >
            <ScanText size={20} className="launcher-option-icon" strokeWidth={1.6} />
            <div className="launcher-option-body">
              <span className="launcher-option-title">PDF Editor</span>
              <span className="launcher-option-desc">
                Import PDFs, identify font family, style &amp; size, and edit or export changes
              </span>
            </div>
            <kbd className="launcher-kbd">E</kbd>
            <ChevronRight size={16} className="launcher-option-arrow" />
          </Link>
        </nav>

        <p className="launcher-footnote">
          Offline-first &middot; Local IndexedDB &middot; Optional Google Drive &amp; Cloud sync
        </p>
      </main>
    </div>
  );
}
