import { lazy } from 'react';
import { createBrowserRouter, createHashRouter } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';

// Route modules are lazy so the heavier screens stay off the entry chunk —
// cold start lands on the dashboard, not on the full checklist form.
const Home = lazy(() => import('./home/HomePage'));
const DvirList = lazy(() => import('./dvirs/DvirListPage'));
const NewDvir = lazy(() => import('./dvirs/NewDvirPage'));
const DvirDetail = lazy(() => import('./dvirs/DvirDetailPage'));
const Tickets = lazy(() => import('./tickets/TicketsPage'));
const TicketDetail = lazy(() => import('./tickets/TicketDetailPage'));
const Vehicles = lazy(() => import('./vehicles/VehiclesPage'));
const SettingsPage = lazy(() => import('./settings/SettingsPage'));

/*
 * Path routing normally, hash routing for the single-file build.
 *
 * A browser router needs the host to rewrite unknown paths back to index.html.
 * The single-file build is one page pasted at a URL nobody controls the routing
 * of, so there is nothing to do the rewriting and /tickets would simply 404.
 * Hash routes cost a `#` in the URL and need no server cooperation at all.
 */
const create = import.meta.env.VITE_HASH_ROUTER === '1' ? createHashRouter : createBrowserRouter;

/*
 * The basename comes from Vite's BASE_URL, which is set at build time from the
 * same value the manifest and the service worker use. Hardcoding '/' here would
 * make every route 404 the moment the app is served from a subpath.
 */
export const router = create(
  [
    {
      path: '/',
      element: <AppShell />,
      children: [
        { index: true, element: <Home /> },
        { path: 'dvirs', element: <DvirList /> },
        { path: 'dvirs/new', element: <NewDvir /> },
        { path: 'dvirs/:id', element: <DvirDetail /> },
        { path: 'tickets', element: <Tickets /> },
        { path: 'tickets/:id', element: <TicketDetail /> },
        { path: 'vehicles', element: <Vehicles /> },
        { path: 'settings', element: <SettingsPage /> },
        { path: '*', element: <Home /> },
      ],
    },
  ],
  { basename: import.meta.env.VITE_HASH_ROUTER === '1' ? '/' : import.meta.env.BASE_URL },
);
