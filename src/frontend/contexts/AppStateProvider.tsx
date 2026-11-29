'use client';

import React, { createContext, useContext, useState, useCallback, useSyncExternalStore } from 'react';
import type { EditorSettings } from '@/shared/types/settings';
import { DEFAULT_SETTINGS } from '@/shared/types/settings';
import { LS_KEYS } from '@/shared/constants';

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
export type RightPanelTab = 'rough' | 'sticky' | 'outline';

interface AppStateContextValue {
  selectedNoteId: string | null;
  setSelectedNoteId: (id: string | null) => void;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebarCollapsed: () => void;
  rightPanelOpen: boolean;
  setRightPanelOpen: (open: boolean) => void;
  toggleRightPanel: () => void;
  rightPanelTab: RightPanelTab;
  setRightPanelTab: (tab: RightPanelTab) => void;
  activeCollectionId: string | null;
  setActiveCollectionId: (id: string | null) => void;
  roughWorkOpen: boolean;
  setRoughWorkOpen: (open: boolean) => void;
  toggleRoughWork: () => void;
  saveStatus: SaveStatus;
  setSaveStatus: (status: SaveStatus) => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
  editorSettings: EditorSettings;
  setEditorSettings: (settings: EditorSettings) => void;
}

const AppStateContext = createContext<AppStateContextValue | undefined>(undefined);
const EDITOR_SETTINGS_EVENT = 'writebox-editor-settings-change';
const SIDEBAR_COLLAPSED_KEY = 'writebox-sidebar-collapsed';
const SIDEBAR_COLLAPSED_EVENT = 'writebox-sidebar-collapsed-change';
const RIGHT_PANEL_KEY = 'writebox-right-panel-open';
const RIGHT_PANEL_EVENT = 'writebox-right-panel-change';

let cachedEditorSettings = DEFAULT_SETTINGS.editor;
let cachedEditorSettingsRaw: string | null | undefined;

function getStoredEditorSettings(): EditorSettings {
  try {
    const saved = localStorage.getItem(LS_KEYS.SETTINGS);
    if (saved === cachedEditorSettingsRaw) return cachedEditorSettings;
    cachedEditorSettingsRaw = saved;
    if (saved) {
      const parsed = JSON.parse(saved) as Partial<EditorSettings>;
      if (typeof parsed.fontSize === 'number' && parsed.editorWidth) {
        cachedEditorSettings = parsed as EditorSettings;
        return cachedEditorSettings;
      }
    }
  } catch {
    // Use defaults when storage is unavailable or malformed.
  }
  cachedEditorSettings = DEFAULT_SETTINGS.editor;
  return cachedEditorSettings;
}

function subscribeToEditorSettings(callback: () => void) {
  window.addEventListener('storage', callback);
  window.addEventListener(EDITOR_SETTINGS_EVENT, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(EDITOR_SETTINGS_EVENT, callback);
  };
}

function getStoredSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
  } catch {
    return false;
  }
}

function subscribeToSidebarCollapsed(callback: () => void) {
  window.addEventListener('storage', callback);
  window.addEventListener(SIDEBAR_COLLAPSED_EVENT, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(SIDEBAR_COLLAPSED_EVENT, callback);
  };
}

function getStoredRightPanelOpen(): boolean {
  try {
    const saved = localStorage.getItem(RIGHT_PANEL_KEY);
    if (saved === 'false') return false;
    return true; // Open by default on desktop
  } catch {
    return true;
  }
}

function subscribeToRightPanelOpen(callback: () => void) {
  window.addEventListener('storage', callback);
  window.addEventListener(RIGHT_PANEL_EVENT, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(RIGHT_PANEL_EVENT, callback);
  };
}

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [rightPanelTab, setRightPanelTab] = useState<RightPanelTab>('rough');
  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [searchOpen, setSearchOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const editorSettings = useSyncExternalStore(
    subscribeToEditorSettings,
    getStoredEditorSettings,
    () => DEFAULT_SETTINGS.editor
  );

  const sidebarCollapsed = useSyncExternalStore(
    subscribeToSidebarCollapsed,
    getStoredSidebarCollapsed,
    () => false
  );

  const rightPanelOpen = useSyncExternalStore(
    subscribeToRightPanelOpen,
    getStoredRightPanelOpen,
    () => true
  );

  const setSidebarCollapsed = useCallback((collapsed: boolean) => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(collapsed));
      window.dispatchEvent(new Event(SIDEBAR_COLLAPSED_EVENT));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed(!getStoredSidebarCollapsed());
  }, [setSidebarCollapsed]);

  const setRightPanelOpen = useCallback((open: boolean) => {
    try {
      localStorage.setItem(RIGHT_PANEL_KEY, String(open));
      window.dispatchEvent(new Event(RIGHT_PANEL_EVENT));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleRightPanel = useCallback(() => {
    setRightPanelOpen(!getStoredRightPanelOpen());
  }, [setRightPanelOpen]);

  const toggleSidebar = useCallback(() => {
    setSidebarOpen(prev => !prev);
  }, []);

  const toggleRoughWork = useCallback(() => {
    setRightPanelTab('rough');
    setRightPanelOpen(!getStoredRightPanelOpen());
  }, [setRightPanelOpen]);

  const setEditorSettings = useCallback((settings: EditorSettings) => {
    const serialized = JSON.stringify(settings);
    cachedEditorSettings = settings;
    cachedEditorSettingsRaw = serialized;
    localStorage.setItem(LS_KEYS.SETTINGS, serialized);
    window.dispatchEvent(new Event(EDITOR_SETTINGS_EVENT));
  }, []);

  return (
    <AppStateContext.Provider
      value={{
        selectedNoteId,
        setSelectedNoteId,
        sidebarOpen,
        setSidebarOpen,
        toggleSidebar,
        sidebarCollapsed,
        setSidebarCollapsed,
        toggleSidebarCollapsed,
        rightPanelOpen,
        setRightPanelOpen,
        toggleRightPanel,
        rightPanelTab,
        setRightPanelTab,
        activeCollectionId,
        setActiveCollectionId,
        roughWorkOpen: rightPanelOpen && rightPanelTab === 'rough',
        setRoughWorkOpen: setRightPanelOpen,
        toggleRoughWork,
        saveStatus,
        setSaveStatus,
        searchOpen,
        setSearchOpen,
        shortcutsOpen,
        setShortcutsOpen,
        editorSettings,
        setEditorSettings,
      }}
    >
      {children}
    </AppStateContext.Provider>
  );
}

export function useAppState() {
  const ctx = useContext(AppStateContext);
  if (!ctx) throw new Error('useAppState must be used within AppStateProvider');
  return ctx;
}
