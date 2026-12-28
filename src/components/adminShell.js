import { escapeHtml } from '../utils/format.js';
import { icon } from '../utils/icons.js';
import { getPWAState, triggerPWAInstall, subscribePWA } from '../utils/pwa.js';
import { showIOSInstallModal, navigate } from '../utils/ui.js';

const SIDEBAR_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', iconName: 'layoutGrid' },
  { id: 'inventory', label: 'Medicines & Stock', iconName: 'package' },
  { id: 'purchases', label: 'Purchases & Invoices', iconName: 'shoppingBag' },
  { id: 'suppliers', label: 'Suppliers', iconName: 'truck' },
  { id: 'expiry', label: 'Expiry & Records', iconName: 'clock' },
  { id: 'profile', label: 'Pharmacy & QR', iconName: 'store' },
];

const MOBILE_TABS = [
  { id: 'dashboard', label: 'Home', iconName: 'layoutGrid' },
  { id: 'inventory', label: 'Stock', iconName: 'package' },
  { id: 'purchases', label: 'Purchases', iconName: 'shoppingBag' },
  { id: 'expiry', label: 'Expiry', iconName: 'clock' },
  { id: 'profile', label: 'Store', iconName: 'store' },
];

export function renderAdminShell({ activePage, pageTitle, ownerProfile, pharmacyName, bodyHtml }) {
  const pwa = getPWAState();
  const showInstall = !pwa.isInstalled && (pwa.isInstallable || pwa.isIOS);

  return `
    <div class="admin-shell">
      <aside class="admin-sidebar no-print" aria-label="Admin navigation">
        <div class="sidebar-brand">
          <div class="sidebar-brand-mark">${icon('cross', 18)}</div>
          <div class="sidebar-brand-name">${escapeHtml(pharmacyName || 'Medical Store')}</div>
        </div>
        <nav class="sidebar-nav">
          ${SIDEBAR_ITEMS.map(
            (item) => `
              <button type="button" class="sidebar-link ${activePage === item.id ? 'active' : ''}" data-admin-nav="${item.id}">
                ${icon(item.iconName, 18)}
                <span>${escapeHtml(item.label)}</span>
              </button>
            `
          ).join('')}
        </nav>
        <div class="sidebar-footer">
          ${
            showInstall
              ? `<button type="button" class="btn btn-secondary btn-sm btn-block" data-pwa-install>
                   ${icon('download', 15)} <span>Install App</span>
                 </button>`
              : ''
          }
          <button type="button" class="sidebar-link" data-go-public>
            ${icon('externalLink', 17)}
            <span>Public Website</span>
          </button>
          <button type="button" class="sidebar-link" data-admin-logout>
            ${icon('logout', 17)}
            <span>Sign Out</span>
          </button>
          ${
            ownerProfile?.email
              ? `<div style="padding:4px 12px;font-size:11px;color:var(--ink-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(ownerProfile.full_name || ownerProfile.email)}</div>`
              : ''
          }
        </div>
      </aside>

      <div class="admin-main">
        <header class="admin-topbar no-print">
          <div class="admin-topbar-title">${escapeHtml(pageTitle)}</div>
          <div class="admin-topbar-actions">
            ${
              showInstall
                ? `<button type="button" class="btn btn-secondary btn-sm" data-pwa-install>
                     ${icon('download', 15)} <span>Install</span>
                   </button>`
                : ''
            }
            <button type="button" class="btn btn-ghost btn-sm" data-go-public title="View public customer website">
              ${icon('externalLink', 16)} <span>Public</span>
            </button>
            <button type="button" class="btn btn-ghost btn-sm" data-admin-logout title="Sign out" aria-label="Sign out">
              ${icon('logout', 16)}
            </button>
          </div>
        </header>

        <main class="admin-content" id="admin-page-content">
          ${bodyHtml}
        </main>
      </div>

      <nav class="admin-bottom-nav no-print" aria-label="Mobile navigation">
        ${MOBILE_TABS.map(
          (tab) => `
            <button type="button" class="bottom-tab ${activePage === tab.id || (tab.id === 'purchases' && activePage === 'suppliers') ? 'active' : ''}" data-admin-nav="${tab.id}">
              ${icon(tab.iconName, 20)}
              <span>${escapeHtml(tab.label)}</span>
            </button>
          `
        ).join('')}
      </nav>
    </div>
  `;
}

export function bindAdminShellEvents(container, { onNavigate, onLogout }) {
  container.querySelectorAll('[data-admin-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-admin-nav');
      if (target) onNavigate(target);
    });
  });

  container.querySelectorAll('[data-go-public]').forEach((btn) => {
    btn.addEventListener('click', () => navigate('/'));
  });

  container.querySelectorAll('[data-admin-logout]').forEach((btn) => {
    btn.addEventListener('click', () => onLogout());
  });

  container.querySelectorAll('[data-pwa-install]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const state = getPWAState();
      if (state.isInstallable) {
        await triggerPWAInstall();
      } else if (state.isIOS) {
        showIOSInstallModal();
      }
    });
  });

  return subscribePWA(() => {
    // Re-sync install buttons on next navigation automatically
  });
}
