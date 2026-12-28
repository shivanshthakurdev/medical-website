import {
  fetchPurchases,
  fetchSuppliers,
  createPurchaseInvoiceWithItem,
  getPrivateFileSignedUrl,
} from '../services/purchase.service.js';
import { fetchMedicines, QUANTITY_UNITS } from '../services/medicine.service.js';
import {
  escapeHtml,
  formatDate,
  formatIndianCurrency,
  todayISO,
  downloadCsv,
} from '../utils/format.js';
import { icon } from '../utils/icons.js';
import { openModal, closeModal, showToast } from '../utils/ui.js';

export function renderPurchasesView(container, { onNavigate }) {
  let purchases = [];
  let suppliers = [];
  let medicines = [];
  let loading = true;
  let error = null;

  async function load() {
    loading = true;
    error = null;
    draw();
    try {
      const [p, s, m] = await Promise.all([
        fetchPurchases(),
        fetchSuppliers(),
        fetchMedicines(),
      ]);
      purchases = p;
      suppliers = s;
      medicines = m;
    } catch (err) {
      error = err.message || 'Could not load purchases.';
    } finally {
      loading = false;
      draw();
    }
  }

  function openNewPurchaseModal() {
    if (!suppliers.length) {
      showToast('Add a supplier first before recording a purchase invoice.', 'error');
      onNavigate('suppliers');
      return;
    }
    if (!medicines.length) {
      showToast('Add a medicine in Inventory first.', 'error');
      onNavigate('inventory');
      return;
    }

    openModal({
      title: 'Record Purchase Invoice & Stock',
      bodyHtml: `
        <form id="purchase-form" class="form-grid form-grid-2">
          <div class="field" style="grid-column:1/-1;">
            <label for="p-sup">Supplier</label>
            <select id="p-sup" name="supplier_id" required>
              ${suppliers.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.supplier_name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="p-inv">Invoice Number</label>
            <input id="p-inv" name="invoice_number" required placeholder="e.g. INV-2026-041" />
          </div>
          <div class="field">
            <label for="p-date">Purchase Date</label>
            <input id="p-date" name="purchase_date" type="date" required value="${todayISO()}" />
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label for="p-med">Medicine Received</label>
            <select id="p-med" name="medicine_id" required>
              ${medicines.map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.medicine_name)} (${escapeHtml(m.salt_composition)})</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="p-batch">Batch Number</label>
            <input id="p-batch" name="batch_number" required />
          </div>
          <div class="field">
            <label for="p-exp">Expiry Date</label>
            <input id="p-exp" name="expiry_date" type="date" required />
          </div>
          <div class="field">
            <label for="p-qty">Quantity</label>
            <input id="p-qty" name="quantity" type="number" step="0.01" min="0.01" required />
          </div>
          <div class="field">
            <label for="p-unit">Unit</label>
            <select id="p-unit" name="quantity_unit">
              ${QUANTITY_UNITS.map((u) => `<option value="${u}">${u}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="p-cost">Purchase Price ₹ (Private)</label>
            <input id="p-cost" name="purchase_price" type="number" step="0.01" min="0" />
          </div>
          <div class="field">
            <label for="p-mrp">Printed MRP ₹</label>
            <input id="p-mrp" name="mrp" type="number" step="0.01" min="0.01" required />
          </div>
          <div class="field">
            <label for="p-mfg">Manufacturer</label>
            <input id="p-mfg" name="manufacturer" />
          </div>
          <div class="field">
            <label for="p-total">Invoice Total ₹ (optional)</label>
            <input id="p-total" name="total_amount" type="number" step="0.01" min="0" />
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label for="p-file">Invoice Photo or PDF (Mobile Camera Supported)</label>
            <input id="p-file" name="invoice_file" type="file" accept="image/*,application/pdf" capture="environment" />
            <div class="field-hint">Stored privately in encrypted Supabase Storage (never public).</div>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="submit" form="purchase-form" class="btn btn-primary" id="p-save">Save Purchase</button>
      `,
      onMount: (modal) => {
        const medSel = modal.querySelector('#p-med');
        const unitSel = modal.querySelector('#p-unit');
        const mfgInput = modal.querySelector('#p-mfg');
        function syncMed() {
          const m = medicines.find((x) => x.id === medSel.value);
          if (m) {
            unitSel.value = m.quantity_unit || 'strips';
            if (!mfgInput.value && m.manufacturer) mfgInput.value = m.manufacturer;
          }
        }
        medSel.addEventListener('change', syncMed);
        syncMed();

        modal.querySelector('#purchase-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const med = medicines.find((x) => x.id === fd.get('medicine_id'));
          const fileInput = modal.querySelector('#p-file');
          const file = fileInput.files?.[0] || null;
          modal.querySelector('#p-save').disabled = true;
          try {
            await createPurchaseInvoiceWithItem({
              invoice: {
                supplier_id: fd.get('supplier_id'),
                invoice_number: fd.get('invoice_number'),
                purchase_date: fd.get('purchase_date'),
                total_amount: fd.get('total_amount'),
              },
              item: {
                medicine_id: fd.get('medicine_id'),
                medicine_name_snapshot: med?.medicine_name || 'Medicine',
                manufacturer: fd.get('manufacturer'),
                batch_number: fd.get('batch_number'),
                expiry_date: fd.get('expiry_date'),
                quantity: fd.get('quantity'),
                quantity_unit: fd.get('quantity_unit'),
                purchase_price: fd.get('purchase_price'),
                mrp: fd.get('mrp'),
              },
              file,
            });
            closeModal();
            showToast('Purchase invoice recorded and batch stock updated.', 'success');
            await load();
          } catch (err) {
            showToast(err.message || 'Could not record purchase.', 'error');
            modal.querySelector('#p-save').disabled = false;
          }
        });
      },
    });
  }

  function exportCsv() {
    const rows = [];
    for (const inv of purchases) {
      for (const item of inv.purchase_invoice_items || []) {
        rows.push([
          inv.purchase_date,
          inv.invoice_number,
          inv.suppliers?.supplier_name || '',
          item.medicine_name_snapshot,
          item.batch_number,
          item.expiry_date,
          item.quantity,
          item.quantity_unit,
          item.purchase_price ?? '',
          item.mrp,
        ]);
      }
    }
    downloadCsv(
      `purchase-register-${todayISO()}.csv`,
      ['Purchase Date', 'Invoice No', 'Supplier', 'Medicine', 'Batch', 'Expiry', 'Qty', 'Unit', 'Purchase Price', 'MRP'],
      rows
    );
    showToast('Purchase register exported.', 'success');
  }

  function draw() {
    if (loading) {
      container.innerHTML = `<div class="state-panel"><div class="spinner"></div><p>Loading purchase register…</p></div>`;
      return;
    }
    if (error) {
      container.innerHTML = `<div class="notice-banner notice-red">${escapeHtml(error)}</div>`;
      return;
    }

    container.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
        <div>
          <h2 style="font-size:20px;font-weight:700;">Purchase Invoices &amp; Register</h2>
          <p style="font-size:13px;color:var(--ink-muted);">Chronological private purchase records with mobile invoice photo uploads.</p>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          <button type="button" class="btn btn-secondary btn-sm" id="go-suppliers-btn">${icon('truck', 15)} <span>Suppliers</span></button>
          <button type="button" class="btn btn-secondary btn-sm" id="export-purchases-btn" ${purchases.length ? '' : 'disabled'}>${icon('download', 15)} <span>Export CSV</span></button>
          <button type="button" class="btn btn-primary btn-sm" id="add-purchase-btn">${icon('plus', 15)} <span>Record Purchase</span></button>
        </div>
      </div>

      <div class="list-card">
        ${
          purchases.length === 0
            ? `<div class="state-panel">
                 ${icon('shoppingBag', 28)}
                 <h3>No purchase invoices yet</h3>
                 <p>Capture supplier invoice details and photos directly from your Android phone camera.</p>
               </div>`
            : purchases
                .map((inv) => {
                  const items = inv.purchase_invoice_items || [];
                  return `
                    <div class="list-row">
                      <div class="list-row list-row-inline" style="padding:0;border:none;">
                        <div>
                          <div class="row-title tabular">Invoice ${escapeHtml(inv.invoice_number)} · ${escapeHtml(inv.suppliers?.supplier_name || 'Supplier')}</div>
                          <div class="row-meta">
                            <span class="tabular">${escapeHtml(formatDate(inv.purchase_date))}</span>
                            ${inv.total_amount != null ? `<span>·</span><span class="tabular">Total: ${escapeHtml(formatIndianCurrency(inv.total_amount))}</span>` : ''}
                            <span>·</span>
                            <span>${items.length} item${items.length === 1 ? '' : 's'}</span>
                          </div>
                        </div>
                        ${
                          inv.invoice_file_path
                            ? `<button type="button" class="btn btn-secondary btn-sm" data-view-file="${escapeHtml(inv.invoice_file_path)}">${icon('fileText', 14)} <span>View Invoice</span></button>`
                            : ''
                        }
                      </div>
                      ${
                        items.length
                          ? `<div class="batch-subtable">
                               ${items
                                 .map(
                                   (it) => `
                                     <div class="batch-item">
                                       <div style="font-size:13px;">
                                         <strong>${escapeHtml(it.medicine_name_snapshot)}</strong> · Batch <span class="tabular">${escapeHtml(it.batch_number)}</span> · Exp <span class="tabular">${escapeHtml(formatDate(it.expiry_date))}</span>
                                       </div>
                                       <div class="tabular" style="font-size:12px;color:var(--ink-secondary);">
                                         ${it.quantity} ${escapeHtml(it.quantity_unit)} · MRP ${escapeHtml(formatIndianCurrency(it.mrp))} ${it.purchase_price != null ? `· Cost ${escapeHtml(formatIndianCurrency(it.purchase_price))}` : ''}
                                       </div>
                                     </div>
                                   `
                                 )
                                 .join('')}
                             </div>`
                          : ''
                      }
                    </div>
                  `;
                })
                .join('')
        }
      </div>
    `;

    container.querySelector('#go-suppliers-btn')?.addEventListener('click', () => onNavigate('suppliers'));
    container.querySelector('#export-purchases-btn')?.addEventListener('click', exportCsv);
    container.querySelector('#add-purchase-btn')?.addEventListener('click', openNewPurchaseModal);

    container.querySelectorAll('[data-view-file]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const signedUrl = await getPrivateFileSignedUrl(btn.getAttribute('data-view-file'));
          openModal({
            title: 'Private Invoice Document',
            bodyHtml: signedUrl.toLowerCase().includes('.pdf')
              ? `<p style="font-size:14px;">Secure signed link (expires in 5 minutes):</p><a href="${escapeHtml(signedUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">Open PDF Document</a>`
              : `<img src="${escapeHtml(signedUrl)}" alt="Purchase invoice scan" style="width:100%;border-radius:10px;border:1px solid var(--border);" />`,
            footerHtml: `<button type="button" class="btn btn-secondary" data-modal-close>Close</button>`,
          });
        } catch (err) {
          showToast(err.message || 'Could not open invoice file.', 'error');
        }
      });
    });
  }

  load();
}
