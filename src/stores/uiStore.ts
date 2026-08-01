import { create } from 'zustand';
import type { MonthKey, Uuid } from '@/domain/types';
import { monthKeyToday } from '@/domain/dates';
import { newId } from '@/lib/id';

export interface Toast {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'error';
  /** Optional single action, used for undo. */
  action?: { label: string; run: () => void };
}

interface UiState {
  /** The month the dashboard and budgets are looking at. */
  month: MonthKey;
  setMonth: (m: MonthKey) => void;

  /** Transaction list filters, kept out of the DB since they are ephemeral. */
  search: string;
  setSearch: (s: string) => void;
  filterCategoryIds: Uuid[];
  filterAccountIds: Uuid[];
  setFilterCategoryIds: (ids: Uuid[]) => void;
  setFilterAccountIds: (ids: Uuid[]) => void;
  clearFilters: () => void;

  quickAddOpen: boolean;
  setQuickAddOpen: (v: boolean) => void;

  editingTxnId: Uuid | null;
  setEditingTxnId: (id: Uuid | null) => void;

  toasts: Toast[];
  toast: (message: string, tone?: Toast['tone'], action?: Toast['action']) => string;
  dismissToast: (id: string) => void;
}

export const useUiStore = create<UiState>((set) => ({
  month: monthKeyToday(),
  setMonth: (month) => set({ month }),

  search: '',
  setSearch: (search) => set({ search }),
  filterCategoryIds: [],
  filterAccountIds: [],
  setFilterCategoryIds: (filterCategoryIds) => set({ filterCategoryIds }),
  setFilterAccountIds: (filterAccountIds) => set({ filterAccountIds }),
  clearFilters: () => set({ search: '', filterCategoryIds: [], filterAccountIds: [] }),

  quickAddOpen: false,
  setQuickAddOpen: (quickAddOpen) => set({ quickAddOpen }),

  editingTxnId: null,
  setEditingTxnId: (editingTxnId) => set({ editingTxnId }),

  toasts: [],
  toast: (message, tone = 'info', action) => {
    const id = newId();
    set((s) => ({ toasts: [...s.toasts, { id, message, tone, action }] }));
    return id;
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
