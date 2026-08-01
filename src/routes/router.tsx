import { lazy } from 'react';
import { createBrowserRouter } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';

// Route modules are lazy so the charting library and the import wizard stay off
// the entry chunk — cold start lands on the dashboard, not on Recharts.
const Dashboard = lazy(() => import('./dashboard/DashboardPage'));
const Transactions = lazy(() => import('./transactions/TransactionsPage'));
const Budgets = lazy(() => import('./budgets/BudgetsPage'));
const Recurring = lazy(() => import('./recurring/RecurringPage'));
const Import = lazy(() => import('./import/ImportPage'));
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
      { path: 'settings', element: <SettingsPage /> },
      { path: '*', element: <Dashboard /> },
    ],
  },
]);
