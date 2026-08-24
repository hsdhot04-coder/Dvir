import { create } from 'zustand';
import { newId } from '@/lib/id';

export interface Toast {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'error';
  /** Optional single action, used for undo. */
  action?: { label: string; run: () => void };
}

/**
 * Ephemeral UI state only. Everything that should survive a reload — names,
 * theme, the data itself — lives in IndexedDB, not here.
 */
interface UiState {
  toasts: Toast[];
  toast: (message: string, tone?: Toast['tone'], action?: Toast['action']) => string;
  dismissToast: (id: string) => void;
}

export const useUiStore = create<UiState>((set) => ({
  toasts: [],
  toast: (message, tone = 'info', action) => {
    const id = newId();
    set((s) => ({ toasts: [...s.toasts, { id, message, tone, action }] }));
    return id;
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
