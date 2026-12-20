import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { startStackingTables } from './lib/stackTables';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

// Wide tables turn into stacked cards on phones (see index.css).
startStackingTables(document.getElementById('root')!);

// The service worker makes the portal installable and lets it open offline.
// It is skipped during development so code changes always show up immediately.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => console.error('Service worker registration failed', err));
  });
}
