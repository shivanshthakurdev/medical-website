import './styles/main.css';
import './styles/admin.css';
import './styles/print.css';

import { isSupabaseConfigured } from './config/supabase.js';
import { getSession, getCurrentUserProfile, signOutOwner, onAuthStateChange } from './services/auth.service.js';
import { fetchOwnerPharmacyProfile } from './services/pharmacy.service.js';
import { renderCustomerPage } from './pages/customer.js';
import { renderLoginPage } from './pages/login.js';
import { renderAdminShell, bindAdminShellEvents } from './components/adminShell.js';
import { renderDashboardView } from './pages/dashboard.js';
import { renderInventoryView, openQuickStockModal } from './pages/inventory.js';
import { renderPurchasesView } from './pages/purchases.js';
import { renderSuppliersView } from './pages/suppliers.js';
import { renderExpiryAndRecordsView } from './pages/expiry.js';
import { renderProfileView } from './pages/profile.js';
import { initPWA } from './utils/pwa.js';
import { showToast, navigate } from './utils/ui.js';

const root = document.getElementById('app');

let adminPage = 'dashboard';
let adminOpts = {};
let ownerProfile = null;
let pharmacyName = 'Medical Store Manager';
let unsubPWA = null;

function isAdminRoute() {
  return window.location.pathname.startsWith('/admin');
}

function getPageTitle(page) {
  const titles = {
    dashboard: 'Dashboard',
    inventory: 'Medicines & Stock',
    purchases: 'Purchases & Invoices',
    suppliers: 'Suppliers',
    expiry: 'Expiry & Records',
    profile: 'Pharmacy & QR Poster',
  };
  return titles[page] || 'Dashboard';
}

async function handleLogout() {
  try {
    await signOutOwner();
    ownerProfile = null;
    showToast('Signed out.', 'info');
    navigate('/');
  } catch (err) {
    showToast(err.message || 'Sign out failed.', 'error');
  }
}

function renderAdminArea() {
  if (unsubPWA) {
    unsubPWA();
    unsubPWA = null;
  }

  root.innerHTML = renderAdminShell({
    activePage: adminPage,
    pageTitle: getPageTitle(adminPage),
    ownerProfile,
    pharmacyName,
    bodyHtml: '<div class="state-panel"><div class="spinner"></div></div>',
  });

  unsubPWA = bindAdminShellEvents(root, {
    onNavigate: (page, opts = {}) => {
      adminPage = page;
      adminOpts = opts;
      renderAdminArea();
      window.scrollTo({ top: 0 });
    },
    onLogout: handleLogout,
  });

  const content = root.querySelector('#admin-page-content');
  if (!content) return;

  const navFn = (page, opts = {}) => {
    adminPage = page;
    adminOpts = opts;
    renderAdminArea();
    window.scrollTo({ top: 0 });
  };

  if (adminPage === 'dashboard') {
    renderDashboardView(content, {
      onNavigate: navFn,
      openQuickAction: (action, medicines, onDone) => openQuickStockModal(action, medicines, onDone),
    });
  } else if (adminPage === 'inventory') {
    renderInventoryView(content, adminOpts);
  } else if (adminPage === 'purchases') {
    renderPurchasesView(content, { onNavigate: navFn });
  } else if (adminPage === 'suppliers') {
    renderSuppliersView(content);
  } else if (adminPage === 'expiry') {
    renderExpiryAndRecordsView(content);
  } else if (adminPage === 'profile') {
    renderProfileView(content, {
      onProfileUpdated: (saved) => {
        if (saved?.pharmacy_name) pharmacyName = saved.pharmacy_name;
        const brandEl = root.querySelector('.sidebar-brand-name');
        if (brandEl && saved?.pharmacy_name) brandEl.textContent = saved.pharmacy_name;
      },
    });
  }
}

async function route() {
  if (unsubPWA) {
    unsubPWA();
    unsubPWA = null;
  }

  if (!isAdminRoute()) {
    await renderCustomerPage(root);
    return;
  }

  if (!isSupabaseConfigured) {
    renderLoginPage(root, { onSuccess: () => route() });
    return;
  }

  const session = await getSession();
  if (!session) {
    renderLoginPage(root, {
      onSuccess: ({ profile }) => {
        ownerProfile = profile;
        adminPage = 'dashboard';
        route();
      },
    });
    return;
  }

  try {
    if (!ownerProfile) {
      ownerProfile = await getCurrentUserProfile();
    }
    if (!ownerProfile || !ownerProfile.is_active) {
      await signOutOwner();
      ownerProfile = null;
      renderLoginPage(root, {
        onSuccess: ({ profile }) => {
          ownerProfile = profile;
          route();
        },
      });
      return;
    }

    const store = await fetchOwnerPharmacyProfile().catch(() => null);
    if (store?.pharmacy_name) pharmacyName = store.pharmacy_name;
  } catch {
    renderLoginPage(root, {
      onSuccess: ({ profile }) => {
        ownerProfile = profile;
        route();
      },
    });
    return;
  }

  renderAdminArea();
}

initPWA();
window.addEventListener('popstate', route);
window.addEventListener('app:navigate', route);
onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT' && isAdminRoute()) {
    ownerProfile = null;
    route();
  }
});

route();
