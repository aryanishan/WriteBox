'use client';

import React, { useCallback, useEffect, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTheme } from '@/frontend/contexts/ThemeProvider';
import { FileText, PenLine, Sun, Moon, ChevronRight } from 'lucide-react';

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

  // Keyboard shortcuts: N -> Notes, D -> Draw
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'n' || e.key === 'N') router.push('/notes');
      if (e.key === 'd' || e.key === 'D') router.push('/draw');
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
          <div className="w-10 h-10 rounded-[var(--radius-md)] bg-[var(--color-accent)] flex items-center justify-center shadow-sm">
            <PenLine size={20} className="text-white" />
          </div>
          <div>
            <h1 className="launcher-brand">WriteBox</h1>
            <p className="text-xs text-[var(--color-text-tertiary)]">
              Infinite canvas &amp; structured notes
            </p>
          </div>
        </div>

        <nav className="launcher-nav" aria-label="Choose workspace">
          <Link href="/notes" className="launcher-option" id="launcher-notes">
            <FileText size={20} className="launcher-option-icon" strokeWidth={1.5} />
            <div className="launcher-option-body">
              <span className="launcher-option-title">Creative Workspace</span>
              <span className="launcher-option-desc">
                Rich documents, infinite canvas sketching, books &amp; collections
              </span>
            </div>
            <kbd className="launcher-kbd">N</kbd>
            <ChevronRight size={16} className="launcher-option-arrow" />
          </Link>

          <Link href="/draw" className="launcher-option" id="launcher-draw">
            <PenLine size={20} className="launcher-option-icon" strokeWidth={1.5} />
            <div className="launcher-option-body">
              <span className="launcher-option-title">Quick Whiteboard</span>
              <span className="launcher-option-desc">
                Standalone freehand canvas for sketches &amp; diagrams
              </span>
            </div>
            <kbd className="launcher-kbd">D</kbd>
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
