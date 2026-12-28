import { fetchSuppliers, saveSupplier } from '../services/purchase.service.js';
import { escapeHtml } from '../utils/format.js';
import { icon } from '../utils/icons.js';
import { openModal, closeModal, showToast } from '../utils/ui.js';

export function renderSuppliersView(container) {
  let suppliers = [];
  let loading = true;
  let error = null;

  async function load() {
    loading = true;
    error = null;
    draw();
    try {
      suppliers = await fetchSuppliers();
    } catch (err) {
      error = err.message || 'Could not load suppliers.';
    } finally {
      loading = false;
      draw();
    }
  }

  function openSupplierModal(existing = null) {
    openModal({
      title: existing ? 'Edit Supplier' : 'Add Supplier',
      bodyHtml: `
        <form id="sup-form" class="form-grid form-grid-2">
          <div class="field" style="grid-column:1/-1;">
            <label for="s-name">Supplier / Distributor Name</label>
            <input id="s-name" name="supplier_name" required value="${escapeHtml(existing?.supplier_name || '')}" />
          </div>
          <div class="field">
            <label for="s-phone">Contact Number</label>
            <input id="s-phone" name="contact_number" type="tel" value="${escapeHtml(existing?.contact_number || '')}" />
          </div>
          <div class="field">
            <label for="s-email">Email (optional)</label>
            <input id="s-email" name="email" type="email" value="${escapeHtml(existing?.email || '')}" />
          </div>
          <div class="field">
            <label for="s-dl">Drug Licence Number</label>
            <input id="s-dl" name="drug_license_number" value="${escapeHtml(existing?.drug_license_number || '')}" />
          </div>
          <div class="field">
            <label for="s-gst">GST Number (if applicable)</label>
            <input id="s-gst" name="gst_number" value="${escapeHtml(existing?.gst_number || '')}" />
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label for="s-addr">Address</label>
            <textarea id="s-addr" name="address">${escapeHtml(existing?.address || '')}</textarea>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="submit" form="sup-form" class="btn btn-primary" id="s-save">Save Supplier</button>
      `,
      onMount: (modal) => {
        modal.querySelector('#sup-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          modal.querySelector('#s-save').disabled = true;
          try {
            await saveSupplier({
              id: existing?.id,
              supplier_name: fd.get('supplier_name'),
              contact_number: fd.get('contact_number'),
              email: fd.get('email'),
              drug_license_number: fd.get('drug_license_number'),
              gst_number: fd.get('gst_number'),
              address: fd.get('address'),
            });
            closeModal();
            showToast(existing ? 'Supplier updated.' : 'Supplier added.', 'success');
            await load();
          } catch (err) {
            showToast(err.message || 'Could not save supplier.', 'error');
            modal.querySelector('#s-save').disabled = false;
          }
        });
      },
    });
  }

  function draw() {
    if (loading) {
      container.innerHTML = `<div class="state-panel"><div class="spinner"></div><p>Loading suppliers…</p></div>`;
      return;
    }
    if (error) {
      container.innerHTML = `<div class="notice-banner notice-red">${escapeHtml(error)}</div>`;
      return;
    }

    container.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
        <div>
          <h2 style="font-size:20px;font-weight:700;">Private Suppliers</h2>
          <p style="font-size:13px;color:var(--ink-muted);">Strictly private — supplier details are never exposed on the public website.</p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="add-sup-btn">${icon('plus', 15)} <span>Add Supplier</span></button>
      </div>

      <div class="list-card">
        ${
          suppliers.length === 0
            ? `<div class="state-panel">
                 ${icon('truck', 28)}
                 <h3>No suppliers added yet</h3>
                 <p>Add your licensed wholesale medicine suppliers before recording purchase invoices.</p>
               </div>`
            : suppliers
                .map(
                  (s) => `
                    <div class="list-row list-row-inline">
                      <div>
                        <div class="row-title">${escapeHtml(s.supplier_name)}</div>
                        <div class="row-meta">
                          ${s.drug_license_number ? `<span class="tabular">DL: ${escapeHtml(s.drug_license_number)}</span>` : ''}
                          ${s.contact_number ? `<span>·</span><span class="tabular">${escapeHtml(s.contact_number)}</span>` : ''}
                          ${s.gst_number ? `<span>·</span><span class="tabular">GST: ${escapeHtml(s.gst_number)}</span>` : ''}
                        </div>
                        ${s.address ? `<div style="font-size:12px;color:var(--ink-muted);margin-top:3px;">${escapeHtml(s.address)}</div>` : ''}
                      </div>
                      <button type="button" class="btn btn-secondary btn-sm" data-edit-sup="${s.id}">${icon('edit', 14)} <span>Edit</span></button>
                    </div>
                  `
                )
                .join('')
        }
      </div>
    `;

    container.querySelector('#add-sup-btn')?.addEventListener('click', () => openSupplierModal(null));
    container.querySelectorAll('[data-edit-sup]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = suppliers.find((x) => x.id === btn.getAttribute('data-edit-sup'));
        if (s) openSupplierModal(s);
      });
    });
  }

  load();
}
