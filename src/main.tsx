import './frame-bust';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import './i18n';
import './index.css';
import { router } from './routes';
import { installJobGuard } from './lib/jobs';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

installJobGuard();

createRoot(root).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
