import { fetchPublicPharmacyBundle } from '../services/pharmacy.service.js';
import {
  escapeHtml,
  formatPublicMRP,
  formatQuantityWithUnit,
  formatDate,
  formatDateTime,
  isOlderThanDays,
  sanitizeUrl,
  sanitizePhoneForHref,
  sanitizeWhatsappUrl,
  getInitials,
} from '../utils/format.js';
import { icon } from '../utils/icons.js';
import { navigate, t, showIOSInstallModal, showToast } from '../utils/ui.js';
import { renderQrToCanvas, downloadQrPng } from '../components/qr.js';
import { renderSupabaseSetupNotice } from '../components/setupBanner.js';
import { getPWAState, triggerPWAInstall } from '../utils/pwa.js';

export async function renderCustomerPage(root) {
  let state = {
    loading: true,
    error: null,
    configured: false,
    profile: null,
    licenses: [],
    pharmacists: [],
    publication: null,
    stock: [],
    search: '',
    filter: 'all', // 'all' | 'available' | 'unavailable'
    sort: 'asc',   // 'asc' | 'desc'
  };

  function getFilteredStock() {
    const q = state.search.trim().toLowerCase();
    let list = [...state.stock];
    if (q) {
      list = list.filter((row) => {
        const name = String(row.medicine_name || '').toLowerCase();
        const salt = String(row.salt_composition || '').toLowerCase();
        const strength = String(row.strength || '').toLowerCase();
        return name.includes(q) || salt.includes(q) || strength.includes(q);
      });
    }
    if (state.filter === 'available') {
      list = list.filter((r) => r.availability_status === 'Available' && Number(r.available_qty) > 0);
    } else if (state.filter === 'unavailable') {
      list = list.filter((r) => r.availability_status !== 'Available' || Number(r.available_qty) <= 0);
    }
    list.sort((a, b) => {
      const cmp = String(a.medicine_name || '').localeCompare(String(b.medicine_name || ''), 'en-IN');
      if (cmp !== 0) return state.sort === 'asc' ? cmp : -cmp;
      return Number(a.mrp) - Number(b.mrp);
    });
    return list;
  }

  function renderAddress(profile) {
    if (!profile) return 'Address not configured yet.';
    const parts = [
      profile.address_line1,
      profile.address_line2,
      profile.locality,
      profile.district,
      profile.state || 'Uttar Pradesh',
    ].filter(Boolean);
    const joined = parts.join(', ');
    return profile.pin_code ? `${joined} - ${profile.pin_code}` : joined || 'Address not provided yet.';
  }

  function getPublicUrl() {
    const configured = sanitizeUrl(state.profile?.website_url, ['http:', 'https:']);
    return configured || window.location.origin;
  }

  function renderStockRowsHtml(filtered) {
    if (state.loading) {
      return `
        <div class="state-panel">
          <div class="spinner" aria-hidden="true"></div>
          <p>Loading medicine stock from pharmacy database…</p>
        </div>
      `;
    }

    if (state.error) {
      return `
        <div class="state-panel">
          ${icon('alertCircle', 28)}
          <h3>Unable to load stock right now</h3>
          <p>${escapeHtml(state.error)}</p>
          <button type="button" class="btn btn-secondary btn-sm" id="retry-public-load">Try Again</button>
        </div>
      `;
    }

    if (!state.configured) {
      return `
        <div class="state-panel">
          ${icon('package', 28)}
          <h3>Live medicine stock awaits database setup</h3>
          <p>Once Supabase is connected and the owner publishes the weekly stock snapshot, customer search results will appear here.</p>
          <button type="button" class="btn btn-primary btn-sm" data-go-admin>Open Owner Setup</button>
        </div>
      `;
    }

    if (state.stock.length === 0) {
      return `
        <div class="state-panel">
          ${icon('package', 28)}
          <h3>No stock list published yet</h3>
          <p>The pharmacy has not published its first weekly medicine stock list. Please call or message the pharmacy to check availability.</p>
        </div>
      `;
    }

    if (filtered.length === 0) {
      return `
        <div class="state-panel">
          ${icon('search', 28)}
          <h3>No matching medicines found</h3>
          <p>Try searching by another brand name, salt/composition, or strength, or clear your active filter.</p>
          <button type="button" class="btn btn-secondary btn-sm" id="clear-search-btn">Clear Search</button>
        </div>
      `;
    }

    const desktopRows = filtered
      .map((row) => {
        const isAvailable = row.availability_status === 'Available' && Number(row.available_qty) > 0;
        const metaParts = [row.strength, row.pack_size].filter(Boolean).map(escapeHtml).join(' · ');
        // CRITICAL MRP RULE: strictly ₹<amount> with NO unit suffix ever!
        const mrpOnly = formatPublicMRP(row.mrp);
        const qtyDisplay = formatQuantityWithUnit(row.available_qty, row.quantity_unit);

        return `
          <tr>
            <td>
              <div class="med-name-primary">${escapeHtml(row.medicine_name)}</div>
              ${metaParts ? `<div class="med-name-sub">${metaParts}</div>` : ''}
            </td>
            <td>${escapeHtml(row.salt_composition)}</td>
            <td class="tabular">${escapeHtml(qtyDisplay)}</td>
            <td class="num mrp-cell">${escapeHtml(mrpOnly)}</td>
            <td class="num">
              <span class="${isAvailable ? 'avail-text-available' : 'avail-text-unavailable'}">
                ${isAvailable ? 'Available' : 'Unavailable'}
              </span>
            </td>
          </tr>
        `;
      })
      .join('');

    const mobileCards = filtered
      .map((row) => {
        const isAvailable = row.availability_status === 'Available' && Number(row.available_qty) > 0;
        const metaParts = [row.strength, row.pack_size].filter(Boolean).map(escapeHtml).join(' · ');
        const mrpOnly = formatPublicMRP(row.mrp);
        const qtyDisplay = formatQuantityWithUnit(row.available_qty, row.quantity_unit);

        return `
          <article class="med-mobile-card">
            <div class="med-mobile-top">
              <div>
                <div class="med-name-primary">${escapeHtml(row.medicine_name)}</div>
                <div class="med-name-sub">${escapeHtml(row.salt_composition)}${metaParts ? ` · ${metaParts}` : ''}</div>
              </div>
              <span class="${isAvailable ? 'avail-text-available' : 'avail-text-unavailable'}" style="font-size:13px;white-space:nowrap;">
                ${isAvailable ? 'Available' : 'Unavailable'}
              </span>
            </div>
            <div class="med-mobile-grid">
              <div>
                <div class="meta-label">Quantity</div>
                <div class="tabular" style="font-weight:600;">${escapeHtml(qtyDisplay)}</div>
              </div>
              <div>
                <div class="meta-label">MRP</div>
                <div class="mrp-cell">${escapeHtml(mrpOnly)}</div>
              </div>
              <div>
                <div class="meta-label">Updated</div>
                <div style="font-size:12px;color:var(--ink-muted);">${escapeHtml(formatDate(row.stock_updated_at || row.published_at))}</div>
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    return `
      <div class="med-table-desktop">
        <div class="table-scroll">
          <table class="med-table">
            <thead>
              <tr>
                <th>Medicine Name</th>
                <th>Salt / Composition</th>
                <th>Quantity</th>
                <th class="num">MRP</th>
                <th class="num">Availability</th>
              </tr>
            </thead>
            <tbody>${desktopRows}</tbody>
          </table>
        </div>
      </div>
      <div class="med-cards-mobile" style="padding:14px;">${mobileCards}</div>
    `;
  }

  function render() {
    const profile = state.profile;
    const storeName = profile?.pharmacy_name || 'Retail Medical Store';
    const phoneHref = sanitizePhoneForHref(profile?.contact_phone);
    const waHref = sanitizeWhatsappUrl(
      profile?.whatsapp_number || profile?.contact_phone,
      `Hello ${storeName}, I would like to confirm medicine availability.`
    );
    const mapsHref = sanitizeUrl(profile?.google_maps_url, ['http:', 'https:']);
    const logoUrl = sanitizeUrl(profile?.logo_url, ['http:', 'https:']);
    const photos = Array.isArray(profile?.store_photo_urls)
      ? profile.store_photo_urls.map((u) => sanitizeUrl(u, ['http:', 'https:'])).filter(Boolean)
      : [];
    const primaryPhoto = photos[0] || '';
    const pubDate = state.publication?.published_at || null;
    const isStale = Boolean(pubDate && isOlderThanDays(pubDate, 7));
    const filtered = getFilteredStock();
    const pwa = getPWAState();
    const showInstall = !pwa.isInstalled && (pwa.isInstallable || pwa.isIOS);

    const addressFull = renderAddress(profile);

    root.innerHTML = `
      <header class="site-header">
        <div class="container site-header-inner">
          <a href="#top" class="site-brand">${escapeHtml(storeName)}</a>
          <nav class="site-nav" aria-label="Primary">
            <a href="#medicines">Medicines</a>
            <a href="#pharmacy-info">Pharmacy Info</a>
            <a href="#contact">Contact</a>
            <a href="#qr-code">QR Code</a>
          </nav>
          <div class="site-header-actions">
            ${
              showInstall
                ? `<button type="button" class="btn btn-secondary btn-sm" id="public-pwa-install">${icon('download', 15)} <span>App</span></button>`
                : ''
            }
            <button type="button" class="btn btn-primary btn-sm" data-go-admin>Owner Login</button>
          </div>
        </div>
      </header>

      <main id="top">
        <section class="hero">
          <div class="container">
            ${!state.configured ? renderSupabaseSetupNotice(false) : ''}
            <div class="hero-grid">
              <div class="hero-content">
                <div class="hero-kicker">
                  <span>Retail Medical Store</span>
                  <span class="sep">·</span>
                  <span>${escapeHtml(profile?.district ? `${profile.district}, ` : '')}${escapeHtml(profile?.state || 'Uttar Pradesh')}</span>
                </div>
                <h1 class="hero-title">${escapeHtml(storeName)}</h1>
                <p class="hero-subtitle">
                  ${escapeHtml(
                    profile?.welcome_message ||
                      'Check current medicine availability, transparent MRP disclosure, drug licence details, and registered pharmacist information for our licensed retail premises.'
                  )}
                </p>
                <div class="hero-actions">
                  <a href="#medicines" class="btn btn-primary btn-lg">${icon('search', 18)} <span>Search Medicines</span></a>
                  ${
                    waHref
                      ? `<a href="${escapeHtml(waHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-green btn-lg">${icon('messageCircle', 18)} <span>WhatsApp</span></a>`
                      : ''
                  }
                  ${
                    mapsHref
                      ? `<a href="${escapeHtml(mapsHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-lg">${icon('mapPin', 18)} <span>Directions</span></a>`
                      : ''
                  }
                </div>
                <div class="hero-meta-row">
                  <div class="hero-meta-item">
                    <span class="hero-meta-label">Opening Hours</span>
                    <span class="hero-meta-value">${escapeHtml(profile?.opening_hours || 'Contact store for timings')}</span>
                  </div>
                  <div class="hero-meta-item">
                    <span class="hero-meta-label">Phone</span>
                    <span class="hero-meta-value tabular">${escapeHtml(profile?.contact_phone || 'Not provided yet')}</span>
                  </div>
                  <div class="hero-meta-item">
                    <span class="hero-meta-label">Stock Last Published</span>
                    <span class="hero-meta-value tabular">${pubDate ? escapeHtml(formatDate(pubDate)) : 'Awaiting first publish'}</span>
                  </div>
                </div>
              </div>

              <div class="hero-visual">
                ${
                  primaryPhoto
                    ? `<img src="${escapeHtml(primaryPhoto)}" alt="${escapeHtml(storeName)} storefront photograph" referrerpolicy="no-referrer" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" />
                       <div class="store-photo-fallback" style="display:none;">
                         ${icon('store', 40)}
                         <div class="fallback-title">${escapeHtml(storeName)}</div>
                         <div class="fallback-sub">${escapeHtml(addressFull)}</div>
                       </div>`
                    : `<div class="store-photo-fallback">
                         ${
                           logoUrl
                             ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(storeName)} logo" referrerpolicy="no-referrer" style="width:76px;height:76px;object-fit:contain;border-radius:14px;" />`
                             : `<div style="width:68px;height:68px;border-radius:18px;background:var(--blue-600);color:#fff;display:flex;align-items:center;justify-content:center;">${icon('cross', 34)}</div>`
                         }
                         <div class="fallback-title">${escapeHtml(storeName)}</div>
                         <div class="fallback-sub">Store photographs can be uploaded from the Owner Dashboard under Pharmacy &amp; QR.</div>
                       </div>`
                }
              </div>
            </div>

            ${
              photos.length > 1
                ? `<div class="photo-gallery">
                     ${photos
                       .slice(1, 5)
                       .map(
                         (u, i) =>
                           `<img src="${escapeHtml(u)}" alt="${escapeHtml(storeName)} photograph ${i + 2}" referrerpolicy="no-referrer" loading="lazy" />`
                       )
                       .join('')}
                   </div>`
                : ''
            }
          </div>
        </section>

        <!-- Medicine Availability & Public Stock -->
        <section id="medicines" class="section">
          <div class="container">
            <div class="section-header section-header-row">
              <div>
                <h2 class="section-title">Medicine Availability &amp; Stock</h2>
                <p class="section-desc">
                  Saleable, non-expired stock published by the pharmacy. MRP displays only the rupee amount. Separate pack sizes or batch MRPs are listed separately.
                </p>
              </div>
              <div style="font-size:13px;color:var(--ink-muted);white-space:nowrap;">
                ${pubDate ? `Last published: <strong class="tabular" style="color:var(--ink);">${escapeHtml(formatDateTime(pubDate))}</strong>` : 'No publication yet'}
              </div>
            </div>

            ${
              isStale
                ? `<div class="notice-banner notice-amber" role="status">
                     ${icon('clock', 18)}
                     <span>${escapeHtml(t('staleStockWarning'))}</span>
                   </div>`
                : ''
            }

            <div class="toolbar">
              <div class="search-box">
                <span class="search-icon">${icon('search', 18)}</span>
                <input
                  type="search"
                  id="public-med-search"
                  class="search-input"
                  placeholder="Search by medicine name, salt/composition, or strength…"
                  value="${escapeHtml(state.search)}"
                  autocomplete="off"
                />
              </div>
              <div class="filter-controls">
                <div class="segmented" role="tablist" aria-label="Filter medicine availability">
                  <button type="button" data-filter="all" class="${state.filter === 'all' ? 'active' : ''}">All</button>
                  <button type="button" data-filter="available" class="${state.filter === 'available' ? 'active' : ''}">Available</button>
                  <button type="button" data-filter="unavailable" class="${state.filter === 'unavailable' ? 'active' : ''}">Unavailable</button>
                </div>
                <select id="public-med-sort" class="select-control" aria-label="Sort medicines">
                  <option value="asc" ${state.sort === 'asc' ? 'selected' : ''}>Name: A to Z</option>
                  <option value="desc" ${state.sort === 'desc' ? 'selected' : ''}>Name: Z to A</option>
                </select>
              </div>
            </div>

            <div class="table-card" id="public-stock-container">
              ${renderStockRowsHtml(filtered)}
            </div>

            <div style="margin-top:16px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;font-size:13px;color:var(--ink-muted);">
              <span>Showing <strong class="tabular-sans" style="color:var(--ink);">${filtered.length}</strong> entries · Need confirmation on a medicine?</span>
              <div style="display:flex;flex-wrap:wrap;gap:8px;">
                ${phoneHref ? `<a href="${escapeHtml(phoneHref)}" class="btn btn-secondary btn-sm">${icon('phone', 15)} <span>Call Pharmacy</span></a>` : ''}
                ${waHref ? `<a href="${escapeHtml(waHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-green btn-sm">${icon('messageCircle', 15)} <span>Ask on WhatsApp</span></a>` : ''}
              </div>
            </div>
          </div>
        </section>

        <!-- Pharmacy & UP FSDA Licence Information -->
        <section id="pharmacy-info" class="section section-subtle">
          <div class="container">
            <div class="section-header">
              <h2 class="section-title">Pharmacy Information</h2>
              <p class="section-desc">
                Public disclosure of drug licence details, licence holder, licensed premises, and appointed registered pharmacist. Owner-entered entries are clearly distinguished from officially verified records.
              </p>
            </div>

            <div class="info-grid">
              <div class="card">
                <h3 class="card-title">Drug Licences &amp; Licensed Premises</h3>
                ${
                  state.licenses.length === 0
                    ? `<p style="font-size:14px;color:var(--ink-muted);">Drug licence information has not been entered yet. No placeholder licence numbers are shown.</p>`
                    : state.licenses
                        .map((lic) => {
                          const isVerified = lic.verification_status === 'officially_verified';
                          return `
                            <div class="licence-row">
                              <div class="dl-grid">
                                <div class="dl-item">
                                  <span class="dl-label">Licence Type</span>
                                  <span class="dl-value">${escapeHtml(lic.license_type)}</span>
                                </div>
                                <div class="dl-item">
                                  <span class="dl-label">Drug Licence Number</span>
                                  <span class="dl-value tabular">${escapeHtml(lic.license_number)}</span>
                                </div>
                                <div class="dl-item">
                                  <span class="dl-label">Licence Holder Name</span>
                                  <span class="dl-value">${escapeHtml(lic.license_holder_name)}</span>
                                </div>
                                <div class="dl-item">
                                  <span class="dl-label">Status</span>
                                  <span class="dl-value">${escapeHtml(lic.license_status || 'Active')}</span>
                                </div>
                                <div class="dl-item">
                                  <span class="dl-label">Issue Date</span>
                                  <span class="dl-value tabular">${escapeHtml(formatDate(lic.issue_date))}</span>
                                </div>
                                <div class="dl-item">
                                  <span class="dl-label">Rule 63 Retention Fee (5-Year Cycle)</span>
                                  <span class="dl-value tabular">
                                    ${
                                      lic.rule_63_applicable
                                        ? lic.next_retention_fee_due_date
                                          ? `Next due: ${escapeHtml(formatDate(lic.next_retention_fee_due_date))}`
                                          : 'Applicable (due date not entered)'
                                        : 'Not marked applicable'
                                    }
                                  </span>
                                </div>
                                <div class="dl-item" style="grid-column:1 / -1;">
                                  <span class="dl-label">Licensed Premises Address</span>
                                  <span class="dl-value">${escapeHtml(
                                    [lic.licensed_premises_address, lic.district, lic.state, lic.pin_code].filter(Boolean).join(', ') || addressFull
                                  )}</span>
                                </div>
                              </div>
                              <div class="verification-line ${isVerified ? 'verified' : ''}">
                                ${isVerified ? 'Officially verified information' : 'Owner-entered information (pending official verification)'}
                                · Pharmacy: ${escapeHtml(storeName)}
                              </div>
                            </div>
                          `;
                        })
                        .join('')
                }
              </div>

              <div class="card">
                <h3 class="card-title">Appointed Registered Pharmacist</h3>
                ${
                  state.pharmacists.length === 0
                    ? `<p style="font-size:14px;color:var(--ink-muted);">Registered pharmacist details have not been added yet. The owner and registered pharmacist are tracked separately.</p>`
                    : state.pharmacists
                        .map((ph) => {
                          const phPhoto = sanitizeUrl(ph.photo_url, ['http:', 'https:']);
                          const isVerified = ph.verification_status === 'officially_verified';
                          return `
                            <div class="pharmacist-card" style="${state.pharmacists.length > 1 ? 'padding-bottom:18px;margin-bottom:18px;border-bottom:1px solid var(--border);' : ''}">
                              <div class="pharmacist-header">
                                ${
                                  phPhoto
                                    ? `<img src="${escapeHtml(phPhoto)}" alt="Registered Pharmacist ${escapeHtml(ph.full_name)}" class="pharmacist-photo" referrerpolicy="no-referrer" />`
                                    : `<div class="pharmacist-avatar-fallback">${escapeHtml(getInitials(ph.full_name))}</div>`
                                }
                                <div>
                                  <div style="font-family:var(--font-display);font-size:17px;font-weight:700;">${escapeHtml(ph.full_name)}</div>
                                  <div style="font-size:13px;color:var(--ink-muted);margin-top:2px;">${escapeHtml(ph.qualification || 'Registered Pharmacist')}</div>
                                  <div class="verification-line ${isVerified ? 'verified' : ''}" style="margin-top:4px;">
                                    ${isVerified ? 'Officially verified' : 'Owner-entered'}
                                  </div>
                                </div>
                              </div>
                              <div class="dl-grid">
                                <div class="dl-item">
                                  <span class="dl-label">Registration Number</span>
                                  <span class="dl-value tabular">${escapeHtml(ph.registration_number)}</span>
                                </div>
                                <div class="dl-item">
                                  <span class="dl-label">State Council</span>
                                  <span class="dl-value">${escapeHtml(ph.state_council || 'Uttar Pradesh Pharmacy Council')}</span>
                                </div>
                                ${
                                  ph.contact_phone
                                    ? `<div class="dl-item">
                                         <span class="dl-label">Contact</span>
                                         <span class="dl-value tabular">${escapeHtml(ph.contact_phone)}</span>
                                       </div>`
                                    : ''
                                }
                                ${
                                  ph.appointment_date
                                    ? `<div class="dl-item">
                                         <span class="dl-label">Appointed On</span>
                                         <span class="dl-value tabular">${escapeHtml(formatDate(ph.appointment_date))}</span>
                                       </div>`
                                    : ''
                                }
                              </div>
                            </div>
                          `;
                        })
                        .join('')
                }
              </div>
            </div>
          </div>
        </section>

        <!-- Contact & Public QR Code -->
        <section id="contact" class="section">
          <div class="container">
            <div class="contact-qr-grid">
              <div class="card">
                <h2 class="card-title" style="font-size:20px;">Contact &amp; Directions</h2>
                <div class="dl-grid">
                  <div class="dl-item" style="grid-column:1 / -1;">
                    <span class="dl-label">Address</span>
                    <span class="dl-value">${escapeHtml(addressFull)}</span>
                  </div>
                  <div class="dl-item">
                    <span class="dl-label">Telephone</span>
                    <span class="dl-value tabular">${escapeHtml(profile?.contact_phone || 'Not provided')}</span>
                  </div>
                  <div class="dl-item">
                    <span class="dl-label">Opening Hours</span>
                    <span class="dl-value">${escapeHtml(profile?.opening_hours || 'Not provided')}</span>
                  </div>
                  ${
                    profile?.contact_email
                      ? `<div class="dl-item" style="grid-column:1 / -1;">
                           <span class="dl-label">Email</span>
                           <span class="dl-value">${escapeHtml(profile.contact_email)}</span>
                         </div>`
                      : ''
                  }
                </div>
                <div class="contact-actions">
                  ${
                    phoneHref
                      ? `<a href="${escapeHtml(phoneHref)}" class="btn btn-primary">${icon('phone', 16)} <span>Call Now</span></a>`
                      : `<button type="button" class="btn btn-secondary" disabled>${icon('phone', 16)} <span>No Phone Set</span></button>`
                  }
                  ${
                    waHref
                      ? `<a href="${escapeHtml(waHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-green">${icon('messageCircle', 16)} <span>WhatsApp</span></a>`
                      : `<button type="button" class="btn btn-secondary" disabled>${icon('messageCircle', 16)} <span>No WhatsApp</span></button>`
                  }
                  ${
                    mapsHref
                      ? `<a href="${escapeHtml(mapsHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary">${icon('mapPin', 16)} <span>Google Maps</span></a>`
                      : `<button type="button" class="btn btn-secondary" disabled>${icon('mapPin', 16)} <span>No Map Link</span></button>`
                  }
                </div>
              </div>

              <div class="card" id="qr-code">
                <div class="qr-preview-box">
                  <h2 class="card-title" style="font-size:20px;margin:0;">Scan Store QR Code</h2>
                  <p style="font-size:13px;color:var(--ink-muted);">
                    Open this pharmacy's public availability and disclosure page on any smartphone.
                  </p>
                  <div class="qr-canvas-wrap">
                    <canvas id="public-qr-canvas" width="200" height="200" aria-label="QR code for public pharmacy website"></canvas>
                  </div>
                  <div class="qr-url-text">${escapeHtml(getPublicUrl())}</div>
                  <button type="button" class="btn btn-secondary btn-sm" id="public-download-qr">
                    ${icon('download', 15)} <span>Download QR</span>
                  </button>
                </div>
              </div>
            </div>

            <div class="disclaimer-box" style="margin-top:28px;">
              <strong>Important Disclaimer:</strong> ${escapeHtml(t('disclaimer'))}
            </div>
          </div>
        </section>
      </main>

      <footer class="site-footer">
        <div class="container footer-inner">
          <div>&copy; ${new Date().getFullYear()} ${escapeHtml(storeName)} · ${escapeHtml(profile?.state || 'Uttar Pradesh')}, India</div>
          <div style="display:flex;gap:18px;align-items:center;">
            <a href="#pharmacy-info">Pharmacy Information</a>
            <a href="#medicines">Medicine Stock</a>
            <button type="button" class="btn btn-ghost btn-sm" data-go-admin>Owner Dashboard</button>
          </div>
        </div>
      </footer>
    `;

    // Bind interactive controls
    root.querySelectorAll('[data-go-admin]').forEach((btn) => {
      btn.addEventListener('click', () => navigate('/admin'));
    });

    const installBtn = root.querySelector('#public-pwa-install');
    if (installBtn) {
      installBtn.addEventListener('click', async () => {
        if (pwa.isInstallable) await triggerPWAInstall();
        else if (pwa.isIOS) showIOSInstallModal();
      });
    }

    const searchInput = root.querySelector('#public-med-search');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        state.search = e.target.value;
        const container = root.querySelector('#public-stock-container');
        if (container) container.innerHTML = renderStockRowsHtml(getFilteredStock());
        bindStockEmptyActions();
      });
    }

    root.querySelectorAll('[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filter = btn.getAttribute('data-filter');
        root.querySelectorAll('[data-filter]').forEach((b) => b.classList.toggle('active', b === btn));
        const container = root.querySelector('#public-stock-container');
        if (container) container.innerHTML = renderStockRowsHtml(getFilteredStock());
        bindStockEmptyActions();
      });
    });

    const sortSelect = root.querySelector('#public-med-sort');
    if (sortSelect) {
      sortSelect.addEventListener('change', (e) => {
        state.sort = e.target.value;
        const container = root.querySelector('#public-stock-container');
        if (container) container.innerHTML = renderStockRowsHtml(getFilteredStock());
      });
    }

    const dlQrBtn = root.querySelector('#public-download-qr');
    if (dlQrBtn) {
      dlQrBtn.addEventListener('click', async () => {
        try {
          await downloadQrPng(getPublicUrl(), 'pharmacy-qr-code.png');
          showToast('QR code downloaded.', 'success');
        } catch {
          showToast('Could not generate QR PNG.', 'error');
        }
      });
    }

    bindStockEmptyActions();

    const qrCanvas = root.querySelector('#public-qr-canvas');
    if (qrCanvas) {
      renderQrToCanvas(qrCanvas, getPublicUrl(), 200).catch(() => {});
    }
  }

  function bindStockEmptyActions() {
    const clearBtn = root.querySelector('#clear-search-btn');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        state.search = '';
        state.filter = 'all';
        render();
      });
    }
    const retryBtn = root.querySelector('#retry-public-load');
    if (retryBtn) {
      retryBtn.addEventListener('click', loadData);
    }
  }

  async function loadData() {
    state.loading = true;
    state.error = null;
    render();
    try {
      const bundle = await fetchPublicPharmacyBundle();
      state.configured = bundle.configured;
      state.profile = bundle.profile;
      state.licenses = bundle.licenses;
      state.pharmacists = bundle.pharmacists;
      state.publication = bundle.publication;
      state.stock = bundle.stock;
      if (bundle.profile?.pharmacy_name) {
        document.title = `${bundle.profile.pharmacy_name} — Medicine Availability & Pharmacy Info`;
      }
    } catch (err) {
      state.error = err.message || 'Please check your internet connection and Supabase configuration.';
    } finally {
      state.loading = false;
      render();
    }
  }

  await loadData();
}
