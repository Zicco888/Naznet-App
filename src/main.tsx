import emailjs from '@emailjs/browser';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { isNativeAPK } from './utils/platform';

// Initialize EmailJS with public key
emailjs.init("35cxBEoLIzh5GeuKj");
if (typeof window !== 'undefined' && (window as any).emailjs) {
  (window as any).emailjs.init("35cxBEoLIzh5GeuKj");
}

// Register PWA Service Worker on Web (enables installability, offline shell, and PWABuilder APK packaging)
if (
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  !isNativeAPK() &&
  (window.location.protocol === 'https:' || window.location.hostname === 'localhost')
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      // Ignore SW registration issues in restricted iframe environments
    });
  });
}

createRoot(document.getElementById('root')!).render(<App />);
