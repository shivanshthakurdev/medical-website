let deferredPrompt = null;
let isStandalone = false;
let isIOS = false;
const listeners = new Set();

export function initPWA() {
  isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;
  isIOS = /iphone|ipad|ipod/i.test(window.navigator.userAgent);

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    notify();
  });

  window.addEventListener('appinstalled', () => {
    isStandalone = true;
    deferredPrompt = null;
    notify();
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/service-worker.js').catch(() => {
        // Service worker registration skipped if blocked in embedded preview
      });
    });
  }

  initOnlineIndicator();
}

function notify() {
  for (const fn of listeners) fn(getPWAState());
}

export function subscribePWA(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getPWAState() {
  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled: isStandalone,
    isIOS,
  };
}

export async function triggerPWAInstall() {
  if (!deferredPrompt) return false;
  await deferredPrompt.prompt();
  const choice = await deferredPrompt.userChoice;
  if (choice.outcome === 'accepted') {
    isStandalone = true;
    deferredPrompt = null;
    notify();
    return true;
  }
  return false;
}

function initOnlineIndicator() {
  let banner = null;

  function render() {
    if (navigator.onLine) {
      if (banner) {
        banner.remove();
        banner = null;
      }
      return;
    }
    if (!banner) {
      banner = document.createElement('div');
      banner.className = 'offline-banner';
      banner.setAttribute('role', 'status');
      banner.textContent = 'Offline — Only cached public pages are available. Changes require internet.';
      document.body.appendChild(banner);
    }
  }

  window.addEventListener('online', render);
  window.addEventListener('offline', render);
  render();
}
