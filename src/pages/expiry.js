import {
  fetchAllBatches,
  recordStockMovement,
} from '../services/inventory.service.js';
import {
  fetchPrescriptions,
  savePrescription,
  fetchScheduleH1Register,
  saveScheduleH1Entry,
  fetchAuditLogs,
  getPrivateFileSignedUrl,
} from '../services/purchase.service.js';
import { QUANTITY_UNITS } from '../services/medicine.service.js';
import {
  escapeHtml,
  formatDate,
  formatDateTime,
  formatIndianCurrency,
  formatQuantityWithUnit,
  daysUntil,
  todayISO,
  downloadCsv,
} from '../utils/format.js';
import { icon } from '../utils/icons.js';
import { openModal, closeModal, showToast } from '../utils/ui.js';

export function renderExpiryAndRecordsView(container) {
  let state = {
    tab: 'expiry', // 'expiry' | 'h1' | 'prescriptions' | 'audit'
    expiryFilter: '30', // '30' | '60' | '90' | 'expired'
    loading: true,
    error: null,
    batches: [],
    h1Rows: [],
    rxRows: [],
    auditRows: [],
  };

  async function loadTab() {
    state.loading = true;
    state.error = null;
    draw();
    try {
      if (state.tab === 'expiry') state.batches = await fetchAllBatches();
      else if (state.tab === 'h1') state.h1Rows = await fetchScheduleH1Register();
      else if (state.tab === 'prescriptions') state.rxRows = await fetchPrescriptions();
      else if (state.tab === 'audit') state.auditRows = await fetchAuditLogs(60);
    } catch (err) {
      state.error = err.message || 'Failed to load records.';
    } finally {
      state.loading = false;
      draw();
    }
  }

  function getFilteredBatches() {
    return state.batches.filter((b) => {
      const qty = Number(b.available_qty) || 0;
      if (qty <= 0) return false;
      const d = daysUntil(b.expiry_date);
      if (d === null) return false;
      if (state.expiryFilter === 'expired') return d < 0;
      const limit = Number(state.expiryFilter);
      return d >= 0 && d <= limit;
    });
  }

  function openRemovalModal(batch, type) {
    const label = type === 'expired' ? 'Record Expired Stock Removal' : 'Record Damaged Stock Removal';
    openModal({
      title: label,
      bodyHtml: `
        <form id="remove-batch-form" class="form-grid">
          <div style="font-size:13px;color:var(--ink-secondary);">
            <strong>${escapeHtml(batch.medicine_catalog?.medicine_name || 'Medicine')}</strong> · Batch <span class="tabular">${escapeHtml(batch.batch_number)}</span>
            · Current Qty: <span class="tabular">${escapeHtml(formatQuantityWithUnit(batch.available_qty, batch.quantity_unit))}</span>
          </div>
          <div class="field">
            <label for="rb-qty">Quantity to Remove</label>
            <input id="rb-qty" type="number" step="0.01" min="0.01" max="${escapeHtml(batch.available_qty)}" required value="${escapeHtml(batch.available_qty)}" />
          </div>
          <div class="field">
            <label for="rb-reason">Reason / Disposal Reference</label>
            <input id="rb-reason" type="text" placeholder="e.g. Segregated for return/disposal" />
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="submit" form="remove-batch-form" class="btn btn-danger" id="rb-save">Confirm Removal</button>
      `,
      onMount: (modal) => {
        modal.querySelector('#remove-batch-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          modal.querySelector('#rb-save').disabled = true;
          try {
            const qty = Math.abs(Number(modal.querySelector('#rb-qty').value));
            await recordStockMovement({
              batchId: batch.id,
              movementType: type,
              quantityChange: -qty,
              reason: modal.querySelector('#rb-reason').value || `${type} stock removed`,
            });
            closeModal();
            showToast('Stock removal logged. Historical record preserved.', 'success');
            await loadTab();
          } catch (err) {
            showToast(err.message || 'Could not remove stock.', 'error');
            modal.querySelector('#rb-save').disabled = false;
          }
        });
      },
    });
  }

  function openH1Modal() {
    openModal({
      title: 'Add Schedule H1 Register Entry',
      bodyHtml: `
        <form id="h1-form" class="form-grid form-grid-2">
          <div class="field">
            <label for="h1-date">Supply Date</label>
            <input id="h1-date" name="supply_date" type="date" required value="${todayISO()}" />
          </div>
          <div class="field">
            <label for="h1-patient">Patient Name</label>
            <input id="h1-patient" name="patient_name" required />
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label for="h1-prescriber">Prescriber Name</label>
            <input id="h1-prescriber" name="prescriber_name" required />
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label for="h1-addr">Prescriber Address</label>
            <textarea id="h1-addr" name="prescriber_address" required></textarea>
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label for="h1-drug">Drug Name &amp; Strength</label>
            <input id="h1-drug" name="drug_name" required />
          </div>
          <div class="field">
            <label for="h1-qty">Quantity Supplied</label>
            <input id="h1-qty" name="quantity_supplied" type="number" step="0.01" min="0.01" required />
          </div>
          <div class="field">
            <label for="h1-unit">Unit</label>
            <select id="h1-unit" name="quantity_unit">
              ${QUANTITY_UNITS.map((u) => `<option value="${u}">${u}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="h1-batch">Batch Number (optional)</label>
            <input id="h1-batch" name="batch_number" />
          </div>
          <div class="field">
            <label for="h1-exp">Expiry Date (optional)</label>
            <input id="h1-exp" name="expiry_date" type="date" />
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="submit" form="h1-form" class="btn btn-primary" id="h1-save">Save Entry</button>
      `,
      onMount: (modal) => {
        modal.querySelector('#h1-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          modal.querySelector('#h1-save').disabled = true;
          try {
            await saveScheduleH1Entry(Object.fromEntries(fd.entries()));
            closeModal();
            showToast('Schedule H1 entry saved (3-year retention).', 'success');
            await loadTab();
          } catch (err) {
            showToast(err.message || 'Could not save entry.', 'error');
            modal.querySelector('#h1-save').disabled = false;
          }
        });
      },
    });
  }

  function openRxModal() {
    openModal({
      title: 'Add Private Prescription Record',
      bodyHtml: `
        <form id="rx-form" class="form-grid form-grid-2">
          <div class="field">
            <label for="rx-date">Supply Date</label>
            <input id="rx-date" name="supply_date" type="date" required value="${todayISO()}" />
          </div>
          <div class="field">
            <label for="rx-patient">Patient Name</label>
            <input id="rx-patient" name="patient_name" required />
          </div>
          <div class="field">
            <label for="rx-prescriber">Prescriber Name</label>
            <input id="rx-prescriber" name="prescriber_name" required />
          </div>
          <div class="field">
            <label for="rx-reg">Prescriber Reg. No. (optional)</label>
            <input id="rx-reg" name="prescriber_reg_no" />
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label for="rx-med">Medicine(s) Supplied</label>
            <input id="rx-med" name="medicine_summary" required />
          </div>
          <div class="field">
            <label for="rx-qty">Quantity Supplied</label>
            <input id="rx-qty" name="quantity_supplied" required placeholder="e.g. 10 tablets" />
          </div>
          <div class="field">
            <label for="rx-batch">Batch Ref. (optional)</label>
            <input id="rx-batch" name="batch_reference" />
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label for="rx-file">Prescription Photo / PDF (Private Storage)</label>
            <input id="rx-file" type="file" accept="image/*,application/pdf" capture="environment" />
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="submit" form="rx-form" class="btn btn-primary" id="rx-save">Save Record</button>
      `,
      onMount: (modal) => {
        modal.querySelector('#rx-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const file = modal.querySelector('#rx-file').files?.[0] || null;
          modal.querySelector('#rx-save').disabled = true;
          try {
            await savePrescription(Object.fromEntries(fd.entries()), file);
            closeModal();
            showToast('Prescription record saved privately.', 'success');
            await loadTab();
          } catch (err) {
            showToast(err.message || 'Could not save prescription.', 'error');
            modal.querySelector('#rx-save').disabled = false;
          }
        });
      },
    });
  }

  function drawContent() {
    if (state.loading) {
      return `<div class="state-panel"><div class="spinner"></div><p>Loading records…</p></div>`;
    }
    if (state.error) {
      return `<div class="notice-banner notice-red">${escapeHtml(state.error)}</div>`;
    }

    if (state.tab === 'expiry') {
      const list = getFilteredBatches();
      return `
        <div class="segmented" style="align-self:flex-start;">
          <button type="button" data-exp-filter="30" class="${state.expiryFilter === '30' ? 'active' : ''}">Within 30 days</button>
          <button type="button" data-exp-filter="60" class="${state.expiryFilter === '60' ? 'active' : ''}">Within 60 days</button>
          <button type="button" data-exp-filter="90" class="${state.expiryFilter === '90' ? 'active' : ''}">Within 90 days</button>
          <button type="button" data-exp-filter="expired" class="${state.expiryFilter === 'expired' ? 'active' : ''}">Already Expired</button>
        </div>

        <div class="list-card">
          ${
            list.length === 0
              ? `<div class="state-panel">
                   ${icon('checkCircle', 28)}
                   <h3>No batches in this expiry window</h3>
                   <p>Expired batches are automatically excluded from public saleable stock calculations.</p>
                 </div>`
              : list
                  .map((b) => {
                    const d = daysUntil(b.expiry_date);
                    return `
                      <div class="list-row list-row-inline">
                        <div>
                          <div class="row-title">${escapeHtml(b.medicine_catalog?.medicine_name || 'Medicine')}</div>
                          <div class="row-meta">
                            <span class="tabular">Batch ${escapeHtml(b.batch_number)}</span>
                            <span>·</span>
                            <span class="tabular ${d < 0 ? 'text-danger' : 'text-warn'}">Exp ${escapeHtml(formatDate(b.expiry_date))} (${d < 0 ? `${Math.abs(d)}d overdue` : `${d}d left`})</span>
                            <span>·</span>
                            <span class="tabular">${escapeHtml(formatQuantityWithUnit(b.available_qty, b.quantity_unit))}</span>
                            <span>·</span>
                            <span class="tabular">MRP ${escapeHtml(formatIndianCurrency(b.mrp))}</span>
                          </div>
                        </div>
                        <div class="row-actions">
                          <button type="button" class="btn btn-danger btn-sm" data-exp-remove="${b.id}" data-exp-type="${d < 0 ? 'expired' : 'damaged'}">
                            ${d < 0 ? 'Remove Expired' : 'Mark Damaged'}
                          </button>
                        </div>
                      </div>
                    `;
                  })
                  .join('')
          }
        </div>
      `;
    }

    if (state.tab === 'h1') {
      return `
        <div class="notice-banner notice-blue" style="margin:0;">
          ${icon('shield', 18)}
          <span><strong>Private Schedule H1 Register:</strong> Maintain supply date, prescriber name &amp; address, patient name, drug name, and quantity supplied for 3-year retention. Digital records support recordkeeping and do not replace statutory registers or original prescriptions unless confirmed by your licensing authority.</span>
        </div>
        <div style="display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;">
          <button type="button" class="btn btn-secondary btn-sm" id="export-h1-btn" ${state.h1Rows.length ? '' : 'disabled'}>${icon('download', 14)} <span>Export CSV</span></button>
          <button type="button" class="btn btn-primary btn-sm" id="add-h1-btn">${icon('plus', 14)} <span>Add H1 Entry</span></button>
        </div>
        <div class="list-card">
          ${
            state.h1Rows.length === 0
              ? `<div class="state-panel"><p>No Schedule H1 entries logged yet.</p></div>`
              : state.h1Rows
                  .map(
                    (r) => `
                      <div class="list-row">
                        <div class="row-title">${escapeHtml(r.drug_name)} · ${escapeHtml(formatQuantityWithUnit(r.quantity_supplied, r.quantity_unit))}</div>
                        <div class="row-meta">
                          <span class="tabular">Date: ${escapeHtml(formatDate(r.supply_date))}</span>
                          <span>·</span>
                          <span>Patient: ${escapeHtml(r.patient_name)}</span>
                          <span>·</span>
                          <span>Prescriber: ${escapeHtml(r.prescriber_name)} (${escapeHtml(r.prescriber_address)})</span>
                          ${r.batch_number ? `<span>·</span><span class="tabular">Batch: ${escapeHtml(r.batch_number)}</span>` : ''}
                        </div>
                        <div style="font-size:11px;color:var(--ink-muted);">Retain until: <span class="tabular">${escapeHtml(formatDate(r.retention_until))}</span></div>
                      </div>
                    `
                  )
                  .join('')
          }
        </div>
      `;
    }

    if (state.tab === 'prescriptions') {
      return `
        <div class="notice-banner notice-blue" style="margin:0;">
          ${icon('shield', 18)}
          <span><strong>Strictly Private:</strong> Patient and prescription records are never exposed through public views or APIs.</span>
        </div>
        <div style="display:flex;justify-content:flex-end;">
          <button type="button" class="btn btn-primary btn-sm" id="add-rx-btn">${icon('plus', 14)} <span>Add Prescription Record</span></button>
        </div>
        <div class="list-card">
          ${
            state.rxRows.length === 0
              ? `<div class="state-panel"><p>No prescription records added yet.</p></div>`
              : state.rxRows
                  .map(
                    (r) => `
                      <div class="list-row list-row-inline">
                        <div>
                          <div class="row-title">${escapeHtml(r.patient_name)} — ${escapeHtml(r.medicine_summary)}</div>
                          <div class="row-meta">
                            <span class="tabular">${escapeHtml(formatDate(r.supply_date))}</span>
                            <span>·</span>
                            <span>Qty: ${escapeHtml(r.quantity_supplied)}</span>
                            <span>·</span>
                            <span>Dr. ${escapeHtml(r.prescriber_name)}</span>
                          </div>
                        </div>
                        ${
                          r.prescription_file_path
                            ? `<button type="button" class="btn btn-secondary btn-sm" data-rx-file="${escapeHtml(r.prescription_file_path)}">${icon('fileText', 14)} <span>View Scan</span></button>`
                            : ''
                        }
                      </div>
                    `
                  )
                  .join('')
          }
        </div>
      `;
    }

    // audit tab
    return `
      <div class="list-card">
        ${
          state.auditRows.length === 0
            ? `<div class="state-panel"><p>No audit log entries recorded yet.</p></div>`
            : state.auditRows
                .map(
                  (a) => `
                    <div class="list-row">
                      <div class="row-title">${escapeHtml(a.action.replace(/_/g, ' '))} · ${escapeHtml(a.entity_type)}</div>
                      <div class="row-meta">
                        <span class="tabular">${escapeHtml(formatDateTime(a.created_at))}</span>
                        ${a.entity_id ? `<span>·</span><span class="tabular">ID: ${escapeHtml(a.entity_id.slice(0, 8))}</span>` : ''}
                      </div>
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
      <div>
        <h2 style="font-size:20px;font-weight:700;">Expiry Management &amp; Private Records</h2>
        <p style="font-size:13px;color:var(--ink-muted);">Track near-expiry batches, Schedule H1 register, prescription records, and immutable audit logs.</p>
      </div>

      <div class="subtabs">
        <button type="button" class="subtab-btn ${state.tab === 'expiry' ? 'active' : ''}" data-rec-tab="expiry">Expiry Alerts</button>
        <button type="button" class="subtab-btn ${state.tab === 'h1' ? 'active' : ''}" data-rec-tab="h1">Schedule H1 Register</button>
        <button type="button" class="subtab-btn ${state.tab === 'prescriptions' ? 'active' : ''}" data-rec-tab="prescriptions">Prescriptions</button>
        <button type="button" class="subtab-btn ${state.tab === 'audit' ? 'active' : ''}" data-rec-tab="audit">Audit Logs</button>
      </div>

      ${drawContent()}
    `;

    container.querySelectorAll('[data-rec-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tab = btn.getAttribute('data-rec-tab');
        loadTab();
      });
    });

    container.querySelectorAll('[data-exp-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.expiryFilter = btn.getAttribute('data-exp-filter');
        draw();
      });
    });

    container.querySelectorAll('[data-exp-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const b = state.batches.find((x) => x.id === btn.getAttribute('data-exp-remove'));
        if (b) openRemovalModal(b, btn.getAttribute('data-exp-type'));
      });
    });

    container.querySelector('#add-h1-btn')?.addEventListener('click', openH1Modal);
    container.querySelector('#export-h1-btn')?.addEventListener('click', () => {
      downloadCsv(
        `schedule-h1-register-${todayISO()}.csv`,
        ['Supply Date', 'Patient', 'Prescriber', 'Prescriber Address', 'Drug', 'Quantity', 'Unit', 'Batch', 'Retain Until'],
        state.h1Rows.map((r) => [
          r.supply_date,
          r.patient_name,
          r.prescriber_name,
          r.prescriber_address,
          r.drug_name,
          r.quantity_supplied,
          r.quantity_unit,
          r.batch_number || '',
          r.retention_until,
        ])
      );
      showToast('Schedule H1 register exported.', 'success');
    });

    container.querySelector('#add-rx-btn')?.addEventListener('click', openRxModal);
    container.querySelectorAll('[data-rx-file]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const url = await getPrivateFileSignedUrl(btn.getAttribute('data-rx-file'));
          openModal({
            title: 'Private Prescription Scan',
            bodyHtml: `<img src="${escapeHtml(url)}" alt="Prescription scan" style="width:100%;border-radius:10px;border:1px solid var(--border);" />`,
            footerHtml: `<button type="button" class="btn btn-secondary" data-modal-close>Close</button>`,
          });
        } catch (err) {
          showToast(err.message || 'Could not load prescription scan.', 'error');
        }
      });
    });
  }

  loadTab();
}
