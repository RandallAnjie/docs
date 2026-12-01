import React from 'react';
import ReactDOM from 'react-dom/client';

import { App } from './App';
import { DialogHost } from './dialogs';
import { installDialogEscape } from './dialog-escape';
import { installScrollLock } from './scroll-lock';
import './styles.css';

installScrollLock();
installDialogEscape();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    <DialogHost />
  </React.StrictMode>,
);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
