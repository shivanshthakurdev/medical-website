import { escapeHtml } from './format.js';
import { icon } from './icons.js';

let toastContainer = null;

export function showToast(message, type = 'info') {
  if (!toastContainer) {
    toastContainer = document.createElement('div');
    toastContainer.className = 'toast-container';
    toastContainer.setAttribute('aria-live', 'polite');
    document.body.appendChild(toastContainer);
  }
  const el = document.createElement('div');
  el.className = `toast ${type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : ''}`;
  el.textContent = message;
  toastContainer.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3800);
}

let activeModal = null;

export function closeModal() {
  if (activeModal) {
    activeModal.remove();
    activeModal = null;
    document.body.style.overflow = '';
  }
}

export function openModal({ title, bodyHtml, footerHtml = '', onMount }) {
  closeModal();
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.innerHTML = `
    <div class="modal-panel">
      <div class="modal-header">
        <h3 class="modal-title">${escapeHtml(title)}</h3>
        <button type="button" class="btn btn-ghost btn-sm" data-modal-close aria-label="Close">
          ${icon('x', 18)}
        </button>
      </div>
      <div class="modal-body">${bodyHtml}</div>
      ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ''}
    </div>
  `;

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop || e.target.closest('[data-modal-close]')) {
      closeModal();
    }
  });

  document.body.appendChild(backdrop);
  document.body.style.overflow = 'hidden';
  activeModal = backdrop;

  if (typeof onMount === 'function') {
    onMount(backdrop);
  }
  return backdrop;
}

export function showIOSInstallModal() {
  openModal({
    title: 'Install on iPhone or iPad',
    bodyHtml: `
      <p style="font-size:14px;color:var(--ink-secondary);line-height:1.6;">
        To add <strong>Medical Store Manager</strong> to your Home Screen:
      </p>
      <ol style="margin:0;padding-left:20px;font-size:14px;color:var(--ink-secondary);line-height:1.8;">
        <li>Tap the <strong>Share</strong> button in Safari.</li>
        <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
        <li>Tap <strong>Add</strong> in the top-right corner.</li>
      </ol>
    `,
    footerHtml: `<button type="button" class="btn btn-primary" data-modal-close>Done</button>`,
  });
}

export function navigate(path) {
  if (window.location.pathname + window.location.search + window.location.hash === path) {
    return;
  }
  window.history.pushState({}, '', path);
  window.dispatchEvent(new Event('app:navigate'));
}

// Future-ready language dictionary (English default, structured for Hindi expansion)
const MESSAGES = {
  en: {
    disclaimer:
      'Medicine availability and stock information may change. Please contact the pharmacy to confirm current availability and applicable medicine details. Sale of prescription medicines is subject to applicable laws and registered pharmacist supervision.',
    staleStockWarning:
      'Stock information has not recently been confirmed. Please contact the pharmacy.',
  },
};

export function t(key, lang = 'en') {
  return MESSAGES[lang]?.[key] || MESSAGES.en[key] || key;
}
