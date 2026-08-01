import { useUiStore } from '@/stores/uiStore';
import { QuickAddSheet } from './QuickAddSheet';
import { TransactionEditSheet } from './TransactionEditSheet';

/**
 * Mounted once at the root, outside the router, so the add sheet and the edit
 * sheet are reachable from every screen without each route re-declaring them.
 */
export function QuickAddHost() {
  const quickAddOpen = useUiStore((s) => s.quickAddOpen);
  const setQuickAddOpen = useUiStore((s) => s.setQuickAddOpen);
  const editingTxnId = useUiStore((s) => s.editingTxnId);
  const setEditingTxnId = useUiStore((s) => s.setEditingTxnId);

  return (
    <>
      <QuickAddSheet open={quickAddOpen} onClose={() => setQuickAddOpen(false)} />
      <TransactionEditSheet id={editingTxnId} onClose={() => setEditingTxnId(null)} />
    </>
  );
}
