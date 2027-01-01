import {
  fetchOwnerPharmacyProfile,
  savePharmacyProfile,
  fetchOwnerLicenses,
  saveLicense,
  deleteLicense,
  fetchOwnerPharmacists,
  savePharmacist,
  deletePharmacist,
  uploadPublicImage,
  deletePublicImageByUrl,
} from '../services/pharmacy.service.js';
import {
  fetchPublicationHistory,
  publishWeeklyStock,
} from '../services/inventory.service.js';
import {
  escapeHtml,
  formatDate,
  formatDateTime,
  sanitizeUrl,
  getInitials,
} from '../utils/format.js';
import { icon } from '../utils/icons.js';
import { openModal, closeModal, showToast } from '../utils/ui.js';
import { renderQrToCanvas, downloadQrPng } from '../components/qr.js';

export function renderProfileView(container, { onProfileUpdated }) {
  let state = {
    tab: 'store', // 'store' | 'licenses' | 'pharmacists' | 'qr'
    loading: true,
    error: null,
    profile: null,
    licenses: [],
    pharmacists: [],
    publications: [],
  };

  async function load() {
    state.loading = true;
    state.error = null;
    draw();
    try {
      const [profile, licenses, pharmacists, publications] = await Promise.all([
        fetchOwnerPharmacyProfile(),
        fetchOwnerLicenses(),
        fetchOwnerPharmacists(),
        fetchPublicationHistory(10),
      ]);
      state.profile = profile;
      state.licenses = licenses;
      state.pharmacists = pharmacists;
      state.publications = publications;
    } catch (err) {
      state.error = err.message || 'Could not load pharmacy profile.';
    } finally {
      state.loading = false;
      draw();
    }
  }

  function getPublicUrl() {
    return sanitizeUrl(state.profile?.website_url, ['http:', 'https:']) || window.location.origin;
  }

  function openLicenseModal(existing = null) {
    openModal({
      title: existing ? `Edit ${existing.license_type}` : 'Add Drug Licence',
      bodyHtml: `
        <form id="lic-form" class="form-grid form-grid-2">
          <div class="field">
            <label for="l-type">Licence Type</label>
            <input id="l-type" name="license_type" required value="${escapeHtml(existing?.license_type || '')}" placeholder="e.g. Form 20 or Form 21" />
          </div>
          <div class="field">
            <label for="l-num">Drug Licence Number</label>
            <input id="l-num" name="license_number" required value="${escapeHtml(existing?.license_number || '')}" />
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label for="l-holder">Licence Holder's Full Name</label>
            <input id="l-holder" name="license_holder_name" required value="${escapeHtml(existing?.license_holder_name || '')}" />
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label for="l-addr">Licensed Premises Address</label>
            <textarea id="l-addr" name="licensed_premises_address">${escapeHtml(existing?.licensed_premises_address || state.profile?.address_line1 || '')}</textarea>
          </div>
          <div class="field">
            <label for="l-dist">District</label>
            <input id="l-dist" name="district" value="${escapeHtml(existing?.district || state.profile?.district || '')}" />
          </div>
          <div class="field">
            <label for="l-pin">PIN Code</label>
            <input id="l-pin" name="pin_code" pattern="[1-9][0-9]{5}" value="${escapeHtml(existing?.pin_code || state.profile?.pin_code || '')}" />
          </div>
          <div class="field">
            <label for="l-issue">Licence Issue Date</label>
            <input id="l-issue" name="issue_date" type="date" value="${escapeHtml(existing?.issue_date || '')}" />
          </div>
          <div class="field">
            <label for="l-status">Status</label>
            <select id="l-status" name="license_status">
              ${['Active', 'Pending Verification', 'Retention Fee Due', 'Suspended', 'Cancelled', 'Surrendered']
                .map((s) => `<option value="${s}" ${(existing?.license_status || 'Active') === s ? 'selected' : ''}>${s}</option>`)
                .join('')}
            </select>
          </div>
          <div class="checkbox-row" style="grid-column:1/-1;">
            <input id="l-r63" name="rule_63_applicable" type="checkbox" ${existing ? (existing.rule_63_applicable ? 'checked' : '') : 'checked'} />
            <label for="l-r63">Rule 63 five-year retention-fee schedule applies (no auto annual expiry)</label>
          </div>
          <div class="field">
            <label for="l-paid">Last Retention Fee Paid Date</label>
            <input id="l-paid" name="last_retention_fee_paid_date" type="date" value="${escapeHtml(existing?.last_retention_fee_paid_date || '')}" />
          </div>
          <div class="field">
            <label for="l-due">Next Retention Fee Due Date</label>
            <input id="l-due" name="next_retention_fee_due_date" type="date" value="${escapeHtml(existing?.next_retention_fee_due_date || '')}" />
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label for="l-ver">Verification Status</label>
            <select id="l-ver" name="verification_status">
              <option value="owner_entered" ${(existing?.verification_status || 'owner_entered') === 'owner_entered' ? 'selected' : ''}>Owner-entered (pending official verification)</option>
              <option value="officially_verified" ${existing?.verification_status === 'officially_verified' ? 'selected' : ''}>Officially verified</option>
            </select>
          </div>
          <div class="checkbox-row" style="grid-column:1/-1;">
            <input id="l-pub" name="approved_for_public_display" type="checkbox" ${existing ? (existing.approved_for_public_display ? 'checked' : '') : 'checked'} />
            <label for="l-pub">Approved for public display on Pharmacy Information page</label>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="submit" form="lic-form" class="btn btn-primary" id="l-save">Save Licence</button>
      `,
      onMount: (modal) => {
        modal.querySelector('#lic-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          modal.querySelector('#l-save').disabled = true;
          try {
            await saveLicense({
              id: existing?.id,
              license_type: fd.get('license_type'),
              license_number: fd.get('license_number'),
              license_holder_name: fd.get('license_holder_name'),
              licensed_premises_address: fd.get('licensed_premises_address'),
              district: fd.get('district'),
              state: 'Uttar Pradesh',
              pin_code: fd.get('pin_code') || null,
              issue_date: fd.get('issue_date') || null,
              license_status: fd.get('license_status'),
              rule_63_applicable: fd.get('rule_63_applicable') === 'on',
              retention_fee_cycle_years: 5,
              last_retention_fee_paid_date: fd.get('last_retention_fee_paid_date') || null,
              next_retention_fee_due_date: fd.get('next_retention_fee_due_date') || null,
              verification_status: fd.get('verification_status'),
              approved_for_public_display: fd.get('approved_for_public_display') === 'on',
            });
            closeModal();
            showToast('Licence saved.', 'success');
            await load();
          } catch (err) {
            showToast(err.message || 'Could not save licence.', 'error');
            modal.querySelector('#l-save').disabled = false;
          }
        });
      },
    });
  }

  function openPharmacistModal(existing = null) {
    openModal({
      title: existing ? 'Edit Registered Pharmacist' : 'Add Registered Pharmacist',
      bodyHtml: `
        <form id="ph-form" class="form-grid form-grid-2">
          <div class="field" style="grid-column:1/-1;">
            <label for="ph-name">Full Name</label>
            <input id="ph-name" name="full_name" required value="${escapeHtml(existing?.full_name || '')}" />
          </div>
          <div class="field">
            <label for="ph-reg">Registration Number</label>
            <input id="ph-reg" name="registration_number" required value="${escapeHtml(existing?.registration_number || '')}" />
          </div>
          <div class="field">
            <label for="ph-council">State Pharmacy Council</label>
            <input id="ph-council" name="state_council" value="${escapeHtml(existing?.state_council || 'Uttar Pradesh Pharmacy Council')}" />
          </div>
          <div class="field">
            <label for="ph-qual">Qualification</label>
            <input id="ph-qual" name="qualification" value="${escapeHtml(existing?.qualification || '')}" placeholder="e.g. D.Pharm / B.Pharm" />
          </div>
          <div class="field">
            <label for="ph-phone">Contact Phone</label>
            <input id="ph-phone" name="contact_phone" type="tel" value="${escapeHtml(existing?.contact_phone || '')}" />
          </div>
          <div class="field">
            <label for="ph-app">Appointment Date</label>
            <input id="ph-app" name="appointment_date" type="date" value="${escapeHtml(existing?.appointment_date || '')}" />
          </div>
          <div class="field">
            <label for="ph-ver">Verification Status</label>
            <select id="ph-ver" name="verification_status">
              <option value="owner_entered" ${(existing?.verification_status || 'owner_entered') === 'owner_entered' ? 'selected' : ''}>Owner-entered</option>
              <option value="officially_verified" ${existing?.verification_status === 'officially_verified' ? 'selected' : ''}>Officially verified</option>
            </select>
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label for="ph-photo">Pharmacist Photograph (Public Storage)</label>
            ${(() => {
              const safePhPhoto = sanitizeUrl(existing?.photo_url, ['http:', 'https:']);
              return safePhPhoto
                ? `<div style="display:flex;align-items:center;gap:12px;margin-bottom:6px;">
                     <img src="${escapeHtml(safePhPhoto)}" alt="Current pharmacist photo" style="width:64px;height:64px;border-radius:10px;object-fit:cover;border:1px solid var(--border);" referrerpolicy="no-referrer" />
                     <label class="checkbox-row" style="min-height:auto;font-size:13px;color:var(--red-600);cursor:pointer;">
                       <input id="ph-remove-photo" type="checkbox" />
                       <span>Remove current photo</span>
                     </label>
                   </div>`
                : '';
            })()}
            <input id="ph-photo" type="file" accept="image/*" capture="user" />
          </div>
          <div class="checkbox-row" style="grid-column:1/-1;">
            <input id="ph-primary" name="is_primary_appointed" type="checkbox" ${existing ? (existing.is_primary_appointed ? 'checked' : '') : 'checked'} />
            <label for="ph-primary">Primary appointed registered pharmacist</label>
          </div>
          <div class="checkbox-row" style="grid-column:1/-1;">
            <input id="ph-pub" name="approved_for_public_display" type="checkbox" ${existing ? (existing.approved_for_public_display ? 'checked' : '') : 'checked'} />
            <label for="ph-pub">Display publicly on Pharmacy Information page</label>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="submit" form="ph-form" class="btn btn-primary" id="ph-save">Save Pharmacist</button>
      `,
      onMount: (modal) => {
        modal.querySelector('#ph-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const photoFile = modal.querySelector('#ph-photo').files?.[0] || null;
          const removePhoto = Boolean(modal.querySelector('#ph-remove-photo')?.checked);
          modal.querySelector('#ph-save').disabled = true;
          try {
            let photoUrl = existing?.photo_url || null;
            if (removePhoto && !photoFile) {
              await deletePublicImageByUrl(photoUrl);
              photoUrl = null;
            } else if (photoFile) {
              if (photoUrl) await deletePublicImageByUrl(photoUrl);
              photoUrl = await uploadPublicImage(photoFile, 'pharmacists');
            }
            await savePharmacist({
              id: existing?.id,
              full_name: fd.get('full_name'),
              registration_number: fd.get('registration_number'),
              state_council: fd.get('state_council'),
              qualification: fd.get('qualification'),
              contact_phone: fd.get('contact_phone'),
              appointment_date: fd.get('appointment_date') || null,
              photo_url: photoUrl,
              is_primary_appointed: fd.get('is_primary_appointed') === 'on',
              verification_status: fd.get('verification_status'),
              approved_for_public_display: fd.get('approved_for_public_display') === 'on',
            });
            closeModal();
            showToast('Pharmacist details saved.', 'success');
            await load();
          } catch (err) {
            showToast(err.message || 'Could not save pharmacist.', 'error');
            modal.querySelector('#ph-save').disabled = false;
          }
        });
      },
    });
  }

  function drawTabBody() {
    if (state.loading) {
      return `<div class="state-panel"><div class="spinner"></div><p>Loading store configuration…</p></div>`;
    }
    if (state.error) {
      return `<div class="notice-banner notice-red">${escapeHtml(state.error)}</div>`;
    }

    const p = state.profile;

    if (state.tab === 'store') {
      return `
        <form id="store-profile-form" class="card form-grid form-grid-2">
          <div class="field" style="grid-column:1/-1;">
            <label for="sp-name">Medical Store Name (Single Licensed Premises)</label>
            <input id="sp-name" name="pharmacy_name" required value="${escapeHtml(p?.pharmacy_name || '')}" placeholder="e.g. Sharma Medical Store" />
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label for="sp-welcome">Welcome Message</label>
            <textarea id="sp-welcome" name="welcome_message" placeholder="Brief introduction shown to customers on your homepage.">${escapeHtml(p?.welcome_message || '')}</textarea>
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label for="sp-addr1">Address Line 1</label>
            <input id="sp-addr1" name="address_line1" required value="${escapeHtml(p?.address_line1 || '')}" />
          </div>
          <div class="field">
            <label for="sp-addr2">Address Line 2 / Landmark</label>
            <input id="sp-addr2" name="address_line2" value="${escapeHtml(p?.address_line2 || '')}" />
          </div>
          <div class="field">
            <label for="sp-dist">District</label>
            <input id="sp-dist" name="district" required value="${escapeHtml(p?.district || '')}" />
          </div>
          <div class="field">
            <label for="sp-state">State</label>
            <input id="sp-state" name="state" value="${escapeHtml(p?.state || 'Uttar Pradesh')}" />
          </div>
          <div class="field">
            <label for="sp-pin">PIN Code</label>
            <input id="sp-pin" name="pin_code" pattern="[1-9][0-9]{5}" value="${escapeHtml(p?.pin_code || '')}" />
          </div>
          <div class="field">
            <label for="sp-phone">Telephone Number</label>
            <input id="sp-phone" name="contact_phone" type="tel" value="${escapeHtml(p?.contact_phone || '')}" />
          </div>
          <div class="field">
            <label for="sp-wa">WhatsApp Number</label>
            <input id="sp-wa" name="whatsapp_number" type="tel" value="${escapeHtml(p?.whatsapp_number || '')}" />
          </div>
          <div class="field">
            <label for="sp-hours">Opening Hours</label>
            <input id="sp-hours" name="opening_hours" value="${escapeHtml(p?.opening_hours || '')}" placeholder="e.g. Mon–Sun, 8:30 AM – 10:00 PM" />
          </div>
          <div class="field">
            <label for="sp-email">Public Email (optional)</label>
            <input id="sp-email" name="contact_email" type="email" value="${escapeHtml(p?.contact_email || '')}" />
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label for="sp-maps">Google Maps Directions URL</label>
            <input id="sp-maps" name="google_maps_url" type="url" value="${escapeHtml(p?.google_maps_url || '')}" placeholder="https://maps.google.com/..." />
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label for="sp-web">Public Website URL (used for QR Code)</label>
            <input id="sp-web" name="website_url" type="url" value="${escapeHtml(p?.website_url || window.location.origin)}" />
          </div>
          <div class="field">
            <label for="sp-logo">Upload Store Logo</label>
            <input id="sp-logo" type="file" accept="image/*" />
            ${(() => {
              const safeLogo = sanitizeUrl(p?.logo_url, ['http:', 'https:']);
              return safeLogo
                ? `<div style="display:flex;align-items:center;gap:12px;margin-top:8px;">
                     <img src="${escapeHtml(safeLogo)}" alt="Current store logo" style="width:64px;height:64px;border-radius:10px;object-fit:contain;border:1px solid var(--border);background:#fff;padding:4px;" referrerpolicy="no-referrer" />
                     <button type="button" class="btn btn-secondary btn-sm" style="color:var(--red-600);" id="sp-remove-logo">${icon('trash', 14)} <span>Remove Logo</span></button>
                   </div>`
                : '';
            })()}
          </div>
          <div class="field">
            <label for="sp-photo">Add Storefront Photograph</label>
            <input id="sp-photo" type="file" accept="image/*" capture="environment" />
          </div>
          ${(() => {
            const safePhotos = Array.isArray(p?.store_photo_urls)
              ? p.store_photo_urls.map((u, idx) => ({ url: sanitizeUrl(u, ['http:', 'https:']), raw: u, idx })).filter((x) => x.url)
              : [];
            if (!safePhotos.length) return '';
            return `
              <div class="field" style="grid-column:1/-1;">
                <label>Uploaded Storefront Photographs (${safePhotos.length})</label>
                <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;margin-top:4px;">
                  ${safePhotos
                    .map(
                      (item) => `
                        <div style="border:1px solid var(--border);border-radius:12px;overflow:hidden;background:#fff;display:flex;flex-direction:column;">
                          <img src="${escapeHtml(item.url)}" alt="Store photo ${item.idx + 1}" style="width:100%;aspect-ratio:4/3;object-fit:cover;" referrerpolicy="no-referrer" />
                          <button type="button" class="btn btn-ghost btn-sm" style="color:var(--red-600);border-top:1px solid var(--border);border-radius:0;width:100%;" data-remove-store-photo="${item.idx}">
                            ${icon('trash', 14)} <span>Delete</span>
                          </button>
                        </div>
                      `
                    )
                    .join('')}
                </div>
              </div>
            `;
          })()}
          <div style="grid-column:1/-1;display:flex;justify-content:flex-end;gap:10px;padding-top:8px;">
            <button type="submit" class="btn btn-primary" id="sp-save">Save Pharmacy Profile</button>
          </div>
        </form>
      `;
    }

    if (state.tab === 'licenses') {
      return `
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
          <p style="font-size:13px;color:var(--ink-muted);">Supports Form 20, Form 21, and Rule 63 five-year retention-fee schedule. No annual expiry invented.</p>
          <button type="button" class="btn btn-primary btn-sm" id="add-lic-btn">${icon('plus', 14)} <span>Add Licence</span></button>
        </div>
        <div class="list-card">
          ${
            state.licenses.length === 0
              ? `<div class="state-panel"><p>No drug licences added yet.</p></div>`
              : state.licenses
                  .map(
                    (lic) => `
                      <div class="list-row list-row-inline">
                        <div>
                          <div class="row-title">${escapeHtml(lic.license_type)} · <span class="tabular">${escapeHtml(lic.license_number)}</span></div>
                          <div class="row-meta">
                            <span>Holder: ${escapeHtml(lic.license_holder_name)}</span>
                            <span>·</span>
                            <span>${escapeHtml(lic.license_status)}</span>
                            <span>·</span>
                            <span>${lic.verification_status === 'officially_verified' ? 'Officially verified' : 'Owner-entered'}</span>
                          </div>
                          ${lic.next_retention_fee_due_date ? `<div style="font-size:12px;color:var(--ink-muted);margin-top:2px;">Rule 63 next retention fee due: <span class="tabular">${escapeHtml(formatDate(lic.next_retention_fee_due_date))}</span></div>` : ''}
                        </div>
                        <div class="row-actions">
                          <button type="button" class="btn btn-secondary btn-sm" data-edit-lic="${lic.id}">Edit</button>
                          <button type="button" class="btn btn-ghost btn-sm" style="color:var(--red-600);" data-del-lic="${lic.id}">Delete</button>
                        </div>
                      </div>
                    `
                  )
                  .join('')
          }
        </div>
      `;
    }

    if (state.tab === 'pharmacists') {
      return `
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
          <p style="font-size:13px;color:var(--ink-muted);">Appointed registered pharmacist is tracked separately from the store owner and licence holder.</p>
          <button type="button" class="btn btn-primary btn-sm" id="add-ph-btn">${icon('plus', 14)} <span>Add Pharmacist</span></button>
        </div>
        <div class="list-card">
          ${
            state.pharmacists.length === 0
              ? `<div class="state-panel"><p>No registered pharmacist added yet.</p></div>`
              : state.pharmacists
                  .map(
                    (ph) => `
                      <div class="list-row list-row-inline">
                        <div style="display:flex;align-items:center;gap:12px;">
                          ${(() => {
                            const safePhoto = sanitizeUrl(ph.photo_url, ['http:', 'https:']);
                            return safePhoto
                              ? `<img src="${escapeHtml(safePhoto)}" alt="${escapeHtml(ph.full_name)}" style="width:48px;height:48px;border-radius:10px;object-fit:cover;border:1px solid var(--border);" referrerpolicy="no-referrer" />`
                              : `<div class="pharmacist-avatar-fallback" style="width:48px;height:48px;font-size:16px;">${escapeHtml(getInitials(ph.full_name))}</div>`;
                          })()}
                          <div>
                            <div class="row-title">${escapeHtml(ph.full_name)}</div>
                            <div class="row-meta">
                              <span class="tabular">Reg: ${escapeHtml(ph.registration_number)}</span>
                              <span>·</span>
                              <span>${ph.verification_status === 'officially_verified' ? 'Officially verified' : 'Owner-entered'}</span>
                            </div>
                          </div>
                        </div>
                        <div class="row-actions">
                          <button type="button" class="btn btn-secondary btn-sm" data-edit-ph="${ph.id}">Edit</button>
                          <button type="button" class="btn btn-ghost btn-sm" style="color:var(--red-600);" data-del-ph="${ph.id}">Remove</button>
                        </div>
                      </div>
                    `
                  )
                  .join('')
          }
        </div>
      `;
    }

    // QR Code, Counter Poster & Publication History tab
    const url = getPublicUrl();
    const storeName = state.profile?.pharmacy_name || 'Your Medical Store';
    return `
      <div class="poster-preview">
        <div class="poster-store-name">${escapeHtml(storeName)}</div>
        <div class="poster-tagline">Scan to Check Medicine Availability &amp; Pharmacy Information</div>
        <div class="qr-canvas-wrap">
          <canvas id="admin-qr-canvas" width="220" height="220"></canvas>
        </div>
        <div class="qr-url-text">${escapeHtml(url)}</div>
        ${state.profile?.contact_phone ? `<div class="tabular" style="font-size:14px;font-weight:600;color:var(--ink);">Phone: ${escapeHtml(state.profile.contact_phone)}</div>` : ''}
      </div>

      <div class="no-print" style="display:flex;flex-wrap:wrap;justify-content:center;gap:10px;">
        <button type="button" class="btn btn-primary" id="admin-dl-qr">${icon('download', 16)} <span>Download QR PNG</span></button>
        <button type="button" class="btn btn-secondary" id="admin-print-poster">${icon('printer', 16)} <span>Print Counter Poster</span></button>
      </div>

      <div class="card no-print">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:12px;">
          <h3 class="card-title" style="margin:0;">Weekly Stock Publication Log</h3>
          <button type="button" class="btn btn-green btn-sm" id="profile-pub-btn">${icon('send', 14)} <span>Publish Weekly Stock</span></button>
        </div>
        ${
          state.publications.length === 0
            ? `<p style="font-size:13px;color:var(--ink-muted);">No weekly stock snapshots published yet.</p>`
            : state.publications
                .map(
                  (pub) => `
                    <div style="padding:10px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;gap:12px;font-size:13px;">
                      <div>
                        <strong class="tabular">${escapeHtml(formatDateTime(pub.published_at))}</strong>
                        ${pub.is_current ? ' · <span class="text-ok">Current</span>' : ''}
                        ${pub.notes ? `<div style="font-size:12px;color:var(--ink-muted);">${escapeHtml(pub.notes)}</div>` : ''}
                      </div>
                      <div class="tabular" style="color:var(--ink-secondary);white-space:nowrap;">${pub.available_products} / ${pub.total_products} available</div>
                    </div>
                  `
                )
                .join('')
        }
      </div>
    `;
  }

  function draw() {
    container.innerHTML = `
      <div class="no-print">
        <h2 style="font-size:20px;font-weight:700;">Pharmacy Profile, Licences &amp; QR Poster</h2>
        <p style="font-size:13px;color:var(--ink-muted);">Manage your single licensed retail premises disclosure details and counter QR code.</p>
      </div>

      <div class="subtabs no-print">
        <button type="button" class="subtab-btn ${state.tab === 'store' ? 'active' : ''}" data-p-tab="store">Store Profile</button>
        <button type="button" class="subtab-btn ${state.tab === 'licenses' ? 'active' : ''}" data-p-tab="licenses">Drug Licences</button>
        <button type="button" class="subtab-btn ${state.tab === 'pharmacists' ? 'active' : ''}" data-p-tab="pharmacists">Pharmacist</button>
        <button type="button" class="subtab-btn ${state.tab === 'qr' ? 'active' : ''}" data-p-tab="qr">QR Poster &amp; Publish</button>
      </div>

      ${drawTabBody()}
    `;

    container.querySelectorAll('[data-p-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tab = btn.getAttribute('data-p-tab');
        draw();
      });
    });

    container.querySelector('#store-profile-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const saveBtn = container.querySelector('#sp-save');
      saveBtn.disabled = true;
      try {
        let logoUrl = state.profile?.logo_url || null;
        let photos = Array.isArray(state.profile?.store_photo_urls) ? [...state.profile.store_photo_urls] : [];

        const logoFile = container.querySelector('#sp-logo').files?.[0];
        if (logoFile) logoUrl = await uploadPublicImage(logoFile, 'logo');

        const photoFile = container.querySelector('#sp-photo').files?.[0];
        if (photoFile) {
          const newUrl = await uploadPublicImage(photoFile, 'store');
          photos = [newUrl, ...photos].slice(0, 6);
        }

        const saved = await savePharmacyProfile({
          id: state.profile?.id,
          pharmacy_name: fd.get('pharmacy_name'),
          welcome_message: fd.get('welcome_message'),
          address_line1: fd.get('address_line1'),
          address_line2: fd.get('address_line2'),
          district: fd.get('district'),
          state: fd.get('state'),
          pin_code: fd.get('pin_code') || null,
          contact_phone: fd.get('contact_phone'),
          whatsapp_number: fd.get('whatsapp_number'),
          opening_hours: fd.get('opening_hours'),
          contact_email: fd.get('contact_email'),
          google_maps_url: fd.get('google_maps_url'),
          website_url: fd.get('website_url'),
          logo_url: logoUrl,
          store_photo_urls: photos,
        });
        state.profile = saved;
        if (typeof onProfileUpdated === 'function') onProfileUpdated(saved);
        showToast('Pharmacy profile saved.', 'success');
        draw();
      } catch (err) {
        showToast(err.message || 'Could not save profile.', 'error');
        saveBtn.disabled = false;
      }
    });

    container.querySelector('#sp-remove-logo')?.addEventListener('click', async (e) => {
      if (!state.profile) return;
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const oldUrl = state.profile.logo_url;
        const saved = await savePharmacyProfile({ ...state.profile, logo_url: null });
        await deletePublicImageByUrl(oldUrl);
        state.profile = saved;
        if (typeof onProfileUpdated === 'function') onProfileUpdated(saved);
        showToast('Store logo removed.', 'success');
        draw();
      } catch (err) {
        showToast(err.message || 'Could not remove logo.', 'error');
        btn.disabled = false;
      }
    });

    container.querySelectorAll('[data-remove-store-photo]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!state.profile) return;
        const idx = Number(btn.getAttribute('data-remove-store-photo'));
        const current = Array.isArray(state.profile.store_photo_urls) ? [...state.profile.store_photo_urls] : [];
        if (idx < 0 || idx >= current.length) return;
        btn.disabled = true;
        try {
          const [removedUrl] = current.splice(idx, 1);
          const saved = await savePharmacyProfile({ ...state.profile, store_photo_urls: current });
          await deletePublicImageByUrl(removedUrl);
          state.profile = saved;
          if (typeof onProfileUpdated === 'function') onProfileUpdated(saved);
          showToast('Store photo deleted.', 'success');
          draw();
        } catch (err) {
          showToast(err.message || 'Could not delete photo.', 'error');
          btn.disabled = false;
        }
      });
    });

    container.querySelector('#add-lic-btn')?.addEventListener('click', () => openLicenseModal(null));
    container.querySelectorAll('[data-edit-lic]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lic = state.licenses.find((x) => x.id === btn.getAttribute('data-edit-lic'));
        if (lic) openLicenseModal(lic);
      });
    });
    container.querySelectorAll('[data-del-lic]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await deleteLicense(btn.getAttribute('data-del-lic'));
          showToast('Licence removed.', 'success');
          await load();
        } catch (err) {
          showToast(err.message || 'Could not delete licence.', 'error');
        }
      });
    });

    container.querySelector('#add-ph-btn')?.addEventListener('click', () => openPharmacistModal(null));
    container.querySelectorAll('[data-edit-ph]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ph = state.pharmacists.find((x) => x.id === btn.getAttribute('data-edit-ph'));
        if (ph) openPharmacistModal(ph);
      });
    });
    container.querySelectorAll('[data-del-ph]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await deletePharmacist(btn.getAttribute('data-del-ph'));
          showToast('Pharmacist removed.', 'success');
          await load();
        } catch (err) {
          showToast(err.message || 'Could not remove pharmacist.', 'error');
        }
      });
    });

    if (state.tab === 'qr') {
      const canvas = container.querySelector('#admin-qr-canvas');
      if (canvas) renderQrToCanvas(canvas, getPublicUrl(), 220).catch(() => {});
      container.querySelector('#admin-dl-qr')?.addEventListener('click', async () => {
        try {
          await downloadQrPng(getPublicUrl(), 'pharmacy-counter-qr.png');
          showToast('QR code downloaded.', 'success');
        } catch {
          showToast('Could not download QR.', 'error');
        }
      });
      container.querySelector('#admin-print-poster')?.addEventListener('click', () => window.print());
      container.querySelector('#profile-pub-btn')?.addEventListener('click', async () => {
        try {
          await publishWeeklyStock('Published from QR & Publish screen');
          showToast('Weekly public stock published!', 'success');
          await load();
        } catch (err) {
          showToast(err.message || 'Could not publish stock.', 'error');
        }
      });
    }
  }

  load();
}
