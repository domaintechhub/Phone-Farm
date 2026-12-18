import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { AuthRole, ToastMessage } from '../types.ts';
import { api } from './api.ts';

export type ThemeMode = 'light' | 'dark';

export interface UndoableCommand {
  id: string;
  label: string;
  undo: () => Promise<void> | void;
  redo: () => Promise<void> | void;
}

interface WorkspaceContextValue {
  theme: ThemeMode;
  toggleTheme: () => void;
  highContrast: boolean;
  toggleHighContrast: () => void;
  toasts: ToastMessage[];
  pushToast: (
    type: ToastMessage['type'],
    message: string,
    action?: { label: string; onAction: () => void }
  ) => void;
  dismissToast: (id: string) => void;
  undoStack: UndoableCommand[];
  redoStack: UndoableCommand[];
  pushUndoable: (cmd: Omit<UndoableCommand, 'id'>) => void;
  undoLast: () => Promise<void>;
  redoLast: () => Promise<void>;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: React.Dispatch<React.SetStateAction<boolean>>;
  authRole: AuthRole;
  authRequired: boolean;
  refreshAuth: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

const THEME_STORAGE_KEY = 'phonefarm_theme';
const HC_STORAGE_KEY = 'phonefarm_high_contrast';

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const [highContrast, setHighContrast] = useState<boolean>(() => {
    try {
      return localStorage.getItem(HC_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [undoStack, setUndoStack] = useState<UndoableCommand[]>([]);
  const [redoStack, setRedoStack] = useState<UndoableCommand[]>([]);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [authRole, setAuthRole] = useState<AuthRole>('admin');
  const [authRequired, setAuthRequired] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('hc', highContrast);
    try {
      localStorage.setItem(HC_STORAGE_KEY, highContrast ? 'true' : 'false');
    } catch {
      // ignore
    }
  }, [highContrast]);

  const refreshAuth = useCallback(async () => {
    try {
      const session = await api.getAuthSession();
      setAuthRole(session.role);
      setAuthRequired(session.authRequired);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const toggleHighContrast = useCallback(() => {
    setHighContrast((prev) => !prev);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (
      type: ToastMessage['type'],
      message: string,
      action?: { label: string; onAction: () => void }
    ) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [
        ...prev.slice(-4),
        {
          id,
          type,
          message,
          ...(action ? { actionLabel: action.label, onAction: action.onAction } : {}),
        },
      ]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, action ? 6500 : 4000);
    },
    []
  );

  const pushUndoable = useCallback((cmd: Omit<UndoableCommand, 'id'>) => {
    const entry: UndoableCommand = {
      ...cmd,
      id: `undo-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    };
    setUndoStack((prev) => [entry, ...prev].slice(0, 20));
    setRedoStack([]);
  }, []);

  const undoLast = useCallback(async () => {
    const top = undoStack[0];
    if (!top) return;
    setUndoStack((prev) => prev.slice(1));
    try {
      await top.undo();
      setRedoStack((prev) => [top, ...prev].slice(0, 20));
      pushToast('info', `Undid: ${top.label}`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Undo failed.');
    }
  }, [undoStack, pushToast]);

  const redoLast = useCallback(async () => {
    const top = redoStack[0];
    if (!top) return;
    setRedoStack((prev) => prev.slice(1));
    try {
      await top.redo();
      setUndoStack((prev) => [top, ...prev].slice(0, 20));
      pushToast('info', `Redid: ${top.label}`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Redo failed.');
    }
  }, [redoStack, pushToast]);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      theme,
      toggleTheme,
      highContrast,
      toggleHighContrast,
      toasts,
      pushToast,
      dismissToast,
      undoStack,
      redoStack,
      pushUndoable,
      undoLast,
      redoLast,
      commandPaletteOpen,
      setCommandPaletteOpen,
      authRole,
      authRequired,
      refreshAuth,
    }),
    [
      theme,
      toggleTheme,
      highContrast,
      toggleHighContrast,
      toasts,
      pushToast,
      dismissToast,
      undoStack,
      redoStack,
      pushUndoable,
      undoLast,
      redoLast,
      commandPaletteOpen,
      authRole,
      authRequired,
      refreshAuth,
    ]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider.');
  return ctx;
}
