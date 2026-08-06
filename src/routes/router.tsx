import { lazy } from 'react';
import { createBrowserRouter } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';

// Route modules are lazy so the heavier screens stay off the entry chunk —
// cold start lands on the dashboard, not on the import wizard or the Sankey.
const Dashboard = lazy(() => import('./dashboard/DashboardPage'));
const Transactions = lazy(() => import('./transactions/TransactionsPage'));
const Budgets = lazy(() => import('./budgets/BudgetsPage'));
const Recurring = lazy(() => import('./recurring/RecurringPage'));
const Import = lazy(() => import('./import/ImportPage'));
const Reports = lazy(() => import('./reports/ReportsPage'));
const More = lazy(() => import('./more/MorePage'));
const SettingsPage = lazy(() => import('./settings/SettingsPage'));

export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: <Dashboard /> },
      { path: 'transactions', element: <Transactions /> },
      { path: 'budgets', element: <Budgets /> },
      { path: 'recurring', element: <Recurring /> },
      { path: 'import', element: <Import /> },
      { path: 'reports', element: <Reports /> },
      { path: 'more', element: <More /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: '*', element: <Dashboard /> },
    ],
  },
]);
