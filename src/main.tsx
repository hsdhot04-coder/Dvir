import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { router } from './routes/router';
import { ensureSeeded } from './db/seed';
import { applyStoredTheme } from './lib/theme';
import './index.css';

applyStoredTheme();

// Seeding is idempotent, so running it on every boot is safe and means a
// restored backup that is missing its settings row repairs itself.
void ensureSeeded().catch((err) => {
  console.error('Failed to initialise the database', err);
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
