import {
  fetchInventorySummary,
  createBatchWithInitialStock,
  updateBatchMetadata,
  recordStockMovement,
  fetchStockMovements,
  publishWeeklyStock,
} from '../services/inventory.service.js';
import {
  QUANTITY_UNITS,
  DOSAGE_FORMS,
  DRUG_SCHEDULES,
  saveMedicine,
  setMedicineArchived,
  deleteMedicinePermanently,
} from '../services/medicine.service.js';
import { fetchSuppliers } from '../services/purchase.service.js';
import {
  escapeHtml,
  formatDate,
  formatDateTime,
  formatIndianCurrency,
  formatQuantityWithUnit,
  daysUntil,
  todayISO,
} from '../utils/format.js';
import { icon } from '../utils/icons.js';
import { openModal, closeModal, showToast } from '../utils/ui.js';

export function openQuickStockModal(actionType, medicines, onDone) {
  if (!medicines || medicines.length === 0) {
    showToast('Add a medicine first before managing stock.', 'error');
    return;
  }

  const labelMap = {
    receive: 'Receive New Batch Stock',
    update: 'Update Stock Quantity',
    adjustment: 'Record Stock Adjustment',
    damaged: 'Record Damaged Stock',
    expired: 'Record Expired Stock',
    supplier_return: 'Record Supplier Return',
  };

  if (actionType === 'receive') {
    openBatchModal({ medicineId: medicines[0].id, medicines, onDone });
    return;
  }

  const isExact = actionType === 'update';
  const defaultDecrease = ['damaged', 'expired', 'supplier_return'].includes(actionType);

  openModal({
    title: labelMap[actionType] || 'Update Stock',
    bodyHtml: `
      <form id="quick-stock-form" class="form-grid">
        <div class="field">
          <label for="qs-med">Medicine</label>
          <select id="qs-med" name="medicine_id" required>
            ${medicines.map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.medicine_name)} (${escapeHtml(m.quantity_unit)})</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="qs-batch">Batch</label>
          <select id="qs-batch" name="batch_id" required></select>
          <div class="field-hint" id="qs-batch-info"></div>
        </div>
        ${
          isExact
            ? `<div class="field">
                 <label for="qs-exact">New Current Quantity</label>
                 <input id="qs-exact" name="exact_qty" type="number" step="0.01" min="0" required placeholder="e.g. 15" />
                 <div class="field-hint">Owner saves the exact remaining stock count. Audit history is preserved.</div>
               </div>`
            : `<div class="field">
                 <label for="qs-change">${defaultDecrease ? 'Quantity to Remove' : 'Quantity Change (+ add / - deduct)'}</label>
                 <input id="qs-change" name="qty_change" type="number" step="0.01" ${defaultDecrease ? 'min="0.01"' : ''} required placeholder="${defaultDecrease ? 'e.g. 2' : 'e.g. -1 or 5'}" />
               </div>`
        }
        <div class="field">
          <label for="qs-reason">Reason / Note</label>
          <input id="qs-reason" name="reason" type="text" placeholder="e.g. Counted on shelf / Damaged strip" />
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
      <button type="submit" form="quick-stock-form" class="btn btn-primary" id="qs-submit">Save Update</button>
    `,
    onMount: (modal) => {
      const medSel = modal.querySelector('#qs-med');
      const batchSel = modal.querySelector('#qs-batch');
      const infoEl = modal.querySelector('#qs-batch-info');

      function populateBatches() {
        const med = medicines.find((m) => m.id === medSel.value);
        const batches = med?.batches || [];
        if (!batches.length) {
          batchSel.innerHTML = `<option value="">No batches yet — receive stock first</option>`;
          infoEl.textContent = '';
          return;
        }
        batchSel.innerHTML = batches
          .map(
            (b) =>
              `<option value="${escapeHtml(b.id)}">Batch ${escapeHtml(b.batch_number)} · Exp ${escapeHtml(formatDate(b.expiry_date))} · MRP ${escapeHtml(formatIndianCurrency(b.mrp))} (Qty: ${b.available_qty})</option>`
          )
          .join('');
        updateBatchHint();
      }

      function updateBatchHint() {
        const med = medicines.find((m) => m.id === medSel.value);
        const b = med?.batches?.find((x) => x.id === batchSel.value);
        if (b) {
          infoEl.textContent = `Current quantity: ${formatQuantityWithUnit(b.available_qty, b.quantity_unit || med.quantity_unit)}`;
          const exactInput = modal.querySelector('#qs-exact');
          if (exactInput) exactInput.value = b.available_qty;
        }
      }

      medSel.addEventListener('change', populateBatches);
      batchSel.addEventListener('change', updateBatchHint);
      populateBatches();

      modal.querySelector('#quick-stock-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const batchId = batchSel.value;
        if (!batchId) {
          showToast('Select a valid batch first.', 'error');
          return;
        }
        const submitBtn = modal.querySelector('#qs-submit');
        submitBtn.disabled = true;
        try {
          const reason = modal.querySelector('#qs-reason').value;
          if (isExact) {
            const exactQty = Number(modal.querySelector('#qs-exact').value);
            await recordStockMovement({
              batchId,
              movementType: 'quantity_update',
              setExactQty: true,
              exactQty,
              reason: reason || 'Direct quantity update',
            });
          } else {
            let change = Number(modal.querySelector('#qs-change').value);
            if (defaultDecrease) change = -Math.abs(change);
            await recordStockMovement({
              batchId,
              movementType: actionType === 'adjustment' ? 'adjustment' : actionType,
              quantityChange: change,
              reason: reason || labelMap[actionType],
            });
          }
          closeModal();
          showToast('Stock updated and movement saved.', 'success');
          if (typeof onDone === 'function') await onDone();
        } catch (err) {
          showToast(err.message || 'Could not update stock.', 'error');
          submitBtn.disabled = false;
        }
      });
    },
  });
}

export async function openBatchModal({ medicineId, medicines = [], existingBatch = null, onDone }) {
  let suppliers = [];
  try {
    suppliers = await fetchSuppliers();
  } catch {
    suppliers = [];
  }

  const isEdit = Boolean(existingBatch);
  const selectedMed = medicines.find((m) => m.id === (existingBatch?.medicine_id || medicineId));

  openModal({
    title: isEdit ? `Edit Batch ${existingBatch.batch_number}` : 'Receive New Batch Stock',
    bodyHtml: `
      <form id="batch-form" class="form-grid form-grid-2">
        ${
          !isEdit
            ? `<div class="field" style="grid-column:1/-1;">
                 <label for="b-med">Medicine</label>
                 <select id="b-med" name="medicine_id" required>
                   ${medicines.map((m) => `<option value="${escapeHtml(m.id)}" ${m.id === medicineId ? 'selected' : ''}>${escapeHtml(m.medicine_name)} (${escapeHtml(m.salt_composition)})</option>`).join('')}
                 </select>
               </div>`
            : ''
        }
        <div class="field">
          <label for="b-num">Batch Number</label>
          <input id="b-num" name="batch_number" required ${isEdit ? 'disabled' : ''} value="${escapeHtml(existingBatch?.batch_number || '')}" placeholder="e.g. A001" />
        </div>
        <div class="field">
          <label for="b-exp">Expiry Date</label>
          <input id="b-exp" name="expiry_date" type="date" required value="${escapeHtml(existingBatch?.expiry_date || '')}" />
        </div>
        <div class="field">
          <label for="b-mrp">Printed MRP (₹)</label>
          <input id="b-mrp" name="mrp" type="number" step="0.01" min="0.01" required value="${escapeHtml(existingBatch?.mrp ?? '')}" placeholder="e.g. 30.00" />
          <div class="field-hint">Public website displays only ₹ amount.</div>
        </div>
        ${
          !isEdit
            ? `<div class="field">
                 <label for="b-qty">Quantity Received</label>
                 <input id="b-qty" name="available_qty" type="number" step="0.01" min="0" required placeholder="e.g. 20" />
               </div>`
            : `<div class="field">
                 <label>Current Quantity</label>
                 <input type="text" disabled value="${escapeHtml(formatQuantityWithUnit(existingBatch.available_qty, existingBatch.quantity_unit))}" />
               </div>`
        }
        <div class="field">
          <label for="b-unit">Quantity Unit</label>
          <select id="b-unit" name="quantity_unit" ${isEdit ? 'disabled' : ''}>
            ${QUANTITY_UNITS.map((u) => `<option value="${u}" ${(existingBatch?.quantity_unit || selectedMed?.quantity_unit) === u ? 'selected' : ''}>${u}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="b-pack">Pack Size (internal / detail)</label>
          <input id="b-pack" name="pack_size" value="${escapeHtml(existingBatch?.pack_size || selectedMed?.pack_size || '')}" placeholder="e.g. 15 tablets" />
        </div>
        <div class="field">
          <label for="b-cost">Purchase Price ₹ (Private)</label>
          <input id="b-cost" name="purchase_price" type="number" step="0.01" min="0" value="${escapeHtml(existingBatch?.purchase_price ?? '')}" placeholder="Never shown publicly" />
        </div>
        <div class="field">
          <label for="b-mfg">Manufacturer</label>
          <input id="b-mfg" name="manufacturer" value="${escapeHtml(existingBatch?.manufacturer || selectedMed?.manufacturer || '')}" />
        </div>
        ${
          !isEdit && suppliers.length
            ? `<div class="field">
                 <label for="b-sup">Supplier (Private)</label>
                 <select id="b-sup" name="supplier_id">
                   <option value="">Not selected</option>
                   ${suppliers.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.supplier_name)}</option>`).join('')}
                 </select>
               </div>`
            : ''
        }
        <div class="field">
          <label for="b-mrp-date">MRP Verification Date</label>
          <input id="b-mrp-date" name="mrp_verified_date" type="date" value="${escapeHtml(existingBatch?.mrp_verified_date || todayISO())}" />
        </div>
        <div class="field" style="grid-column:1/-1;">
          <label for="b-mrp-src">MRP Source / Reference</label>
          <input id="b-mrp-src" name="mrp_source" value="${escapeHtml(existingBatch?.mrp_source || '')}" placeholder="e.g. Manufacturer printed strip packaging" />
        </div>
        <div class="checkbox-row" style="grid-column:1/-1;">
          <input id="b-saleable" name="is_saleable" type="checkbox" ${existingBatch ? (existingBatch.is_saleable ? 'checked' : '') : 'checked'} />
          <label for="b-saleable">Saleable batch (eligible for public stock if non-expired)</label>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
      <button type="submit" form="batch-form" class="btn btn-primary" id="b-submit">${isEdit ? 'Save Batch' : 'Add Batch'}</button>
    `,
    onMount: (modal) => {
      modal.querySelector('#batch-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const submitBtn = modal.querySelector('#b-submit');
        submitBtn.disabled = true;
        try {
          if (isEdit) {
            await updateBatchMetadata(existingBatch.id, {
              mrp: fd.get('mrp'),
              pack_size: fd.get('pack_size'),
              manufacturer: fd.get('manufacturer'),
              mrp_verified_date: fd.get('mrp_verified_date'),
              mrp_source: fd.get('mrp_source'),
              expiry_date: fd.get('expiry_date'),
              purchase_price: fd.get('purchase_price'),
              is_saleable: fd.get('is_saleable') === 'on',
            });
            showToast('Batch updated.', 'success');
          } else {
            await createBatchWithInitialStock({
              medicine_id: fd.get('medicine_id'),
              supplier_id: fd.get('supplier_id') || null,
              batch_number: fd.get('batch_number'),
              expiry_date: fd.get('expiry_date'),
              mrp: fd.get('mrp'),
              available_qty: fd.get('available_qty'),
              quantity_unit: fd.get('quantity_unit'),
              pack_size: fd.get('pack_size'),
              manufacturer: fd.get('manufacturer'),
              purchase_price: fd.get('purchase_price'),
              mrp_verified_date: fd.get('mrp_verified_date'),
              mrp_source: fd.get('mrp_source'),
              is_saleable: fd.get('is_saleable') === 'on',
            });
            showToast('New batch received.', 'success');
          }
          closeModal();
          if (typeof onDone === 'function') await onDone();
        } catch (err) {
          showToast(err.message || 'Could not save batch.', 'error');
          submitBtn.disabled = false;
        }
      });
    },
  });
}

function openMedicineModal(existingMed, onDone) {
  const isEdit = Boolean(existingMed);
  const activeBatches = (existingMed?.batches || []).filter((b) => {
    const d = daysUntil(b.expiry_date);
    return !b.is_archived && b.is_saleable && (d === null || d >= 0);
  });
  const currentQty = existingMed ? Number(existingMed.saleableQty || 0) : '';
  const hasActiveBatch = activeBatches.length > 0;

  openModal({
    title: isEdit ? `Edit ${existingMed.medicine_name}` : 'Add New Medicine',
    bodyHtml: `
      <form id="med-form" class="form-grid form-grid-2">
        <div class="field" style="grid-column:1/-1;">
          <label for="m-name">Medicine Brand Name</label>
          <input id="m-name" name="medicine_name" required value="${escapeHtml(existingMed?.medicine_name || '')}" placeholder="e.g. Dolo 650" />
        </div>
        <div class="field">
          <label for="m-salt">Salt / Composition</label>
          <input id="m-salt" name="salt_composition" required value="${escapeHtml(existingMed?.salt_composition || '')}" placeholder="e.g. Paracetamol" />
        </div>
        <div class="field">
          <label for="m-gen">Generic Name (optional)</label>
          <input id="m-gen" name="generic_name" value="${escapeHtml(existingMed?.generic_name || '')}" />
        </div>
        <div class="field">
          <label for="m-str">Strength</label>
          <input id="m-str" name="strength" value="${escapeHtml(existingMed?.strength || '')}" placeholder="e.g. 650 mg" />
        </div>
        <div class="field">
          <label for="m-form">Dosage Form</label>
          <select id="m-form" name="dosage_form">
            ${DOSAGE_FORMS.map((f) => `<option value="${escapeHtml(f)}" ${existingMed?.dosage_form === f ? 'selected' : ''}>${escapeHtml(f)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="m-pack">Pack Size</label>
          <input id="m-pack" name="pack_size" value="${escapeHtml(existingMed?.pack_size || '')}" placeholder="e.g. 15 tablets" />
        </div>
        <div class="field">
          <label for="m-unit">Default Quantity Unit</label>
          <select id="m-unit" name="quantity_unit">
            ${QUANTITY_UNITS.map((u) => `<option value="${u}" ${(existingMed?.quantity_unit || 'strips') === u ? 'selected' : ''}>${u}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="m-mfg">Manufacturer</label>
          <input id="m-mfg" name="manufacturer" value="${escapeHtml(existingMed?.manufacturer || '')}" />
        </div>
        <div class="field">
          <label for="m-cat">Category</label>
          <input id="m-cat" name="category" value="${escapeHtml(existingMed?.category || '')}" placeholder="e.g. Antipyretic" />
        </div>
        <div class="field">
          <label for="m-qty">Quantity (shown to customers)</label>
          <input id="m-qty" name="quantity" type="number" step="0.01" min="0" value="${escapeHtml(currentQty)}" placeholder="e.g. 25" />
          <div class="field-hint">${
            hasActiveBatch && activeBatches.length > 1
              ? `Synced across ${activeBatches.length} active batches (updates latest batch).`
              : 'Automatically synced to the public customer stock table.'
          }</div>
        </div>
        <div class="field">
          <label for="m-sched">Drug Schedule (only if verified)</label>
          <select id="m-sched" name="drug_schedule">
            ${DRUG_SCHEDULES.map((s) => `<option value="${escapeHtml(s)}" ${(existingMed?.drug_schedule || 'Not Verified') === s ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
          </select>
        </div>

        <div id="m-init-batch-fields" class="form-grid form-grid-2" style="grid-column:1/-1;display:none;padding:12px;background:var(--bg-subtle);border:1px solid var(--border);border-radius:12px;">
          <div style="grid-column:1/-1;font-size:12px;color:var(--ink-secondary);font-weight:600;">
            Enter printed MRP &amp; expiry so this quantity can appear on the customer website:
          </div>
          <div class="field">
            <label for="m-mrp">Printed MRP (₹)</label>
            <input id="m-mrp" name="mrp" type="number" step="0.01" min="0.01" placeholder="e.g. 30" />
          </div>
          <div class="field">
            <label for="m-exp">Expiry Date</label>
            <input id="m-exp" name="expiry_date" type="date" />
          </div>
          <div class="field" style="grid-column:1/-1;">
            <label for="m-batch">Batch Number (optional)</label>
            <input id="m-batch" name="batch_number" placeholder="e.g. A001 (auto-numbered if blank)" />
          </div>
        </div>

        <div class="checkbox-row" style="grid-column:1/-1;">
          <input id="m-sched-ver" name="schedule_verified" type="checkbox" ${existingMed?.schedule_verified ? 'checked' : ''} />
          <label for="m-sched-ver">I have verified the drug schedule from packaging / regulatory list</label>
        </div>
        <div class="checkbox-row" style="grid-column:1/-1;">
          <input id="m-pub" name="public_visible" type="checkbox" ${existingMed ? (existingMed.public_visible ? 'checked' : '') : 'checked'} />
          <label for="m-pub">Show on public customer website</label>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
      <button type="submit" form="med-form" class="btn btn-primary" id="m-submit">${isEdit ? 'Save Changes' : 'Save Medicine'}</button>
    `,
    onMount: (modal) => {
      const qtyInput = modal.querySelector('#m-qty');
      const initBox = modal.querySelector('#m-init-batch-fields');
      const mrpInput = modal.querySelector('#m-mrp');
      const expInput = modal.querySelector('#m-exp');

      function toggleInitBatchFields() {
        const qtyVal = Number(qtyInput.value);
        const needNewBatch = !hasActiveBatch && Number.isFinite(qtyVal) && qtyVal > 0;
        initBox.style.display = needNewBatch ? 'grid' : 'none';
        mrpInput.required = needNewBatch;
        expInput.required = needNewBatch;
      }

      qtyInput.addEventListener('input', toggleInitBatchFields);
      toggleInitBatchFields();

      modal.querySelector('#med-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const submitBtn = modal.querySelector('#m-submit');
        submitBtn.disabled = true;

        try {
          const publicVisible = fd.get('public_visible') === 'on';
          const rawQty = String(fd.get('quantity') ?? '').trim();
          const hasQtyInput = rawQty !== '';
          const targetQty = hasQtyInput ? Number(rawQty) : null;

          if (hasQtyInput && (!Number.isFinite(targetQty) || targetQty < 0)) {
            throw new Error('Quantity must be 0 or greater.');
          }

          if (!hasActiveBatch && targetQty !== null && targetQty > 0) {
            const mrpCheck = Number(fd.get('mrp'));
            const expCheck = String(fd.get('expiry_date') || '').trim();
            if (!Number.isFinite(mrpCheck) || mrpCheck <= 0) {
              throw new Error('Enter the printed MRP (₹) to save quantity.');
            }
            if (!expCheck) {
              throw new Error('Enter the expiry date to save quantity.');
            }
          }

          const savedMed = await saveMedicine({
            id: existingMed?.id,
            medicine_name: fd.get('medicine_name'),
            generic_name: fd.get('generic_name'),
            salt_composition: fd.get('salt_composition'),
            strength: fd.get('strength'),
            dosage_form: fd.get('dosage_form'),
            pack_size: fd.get('pack_size'),
            quantity_unit: fd.get('quantity_unit'),
            manufacturer: fd.get('manufacturer'),
            category: fd.get('category'),
            min_stock_qty: existingMed?.min_stock_qty ?? 0,
            drug_schedule: fd.get('drug_schedule'),
            schedule_verified: fd.get('schedule_verified') === 'on',
            public_visible: publicVisible,
          });

          let stockChanged = false;

          if (!hasActiveBatch && targetQty !== null && targetQty > 0) {
            const mrpVal = Number(fd.get('mrp'));
            const expVal = String(fd.get('expiry_date') || '').trim();
            const batchNum = String(fd.get('batch_number') || '').trim() || `OPEN-${todayISO().replace(/-/g, '')}`;
            await createBatchWithInitialStock({
              medicine_id: savedMed.id,
              batch_number: batchNum,
              expiry_date: expVal,
              mrp: mrpVal,
              available_qty: targetQty,
              quantity_unit: savedMed.quantity_unit,
              pack_size: savedMed.pack_size,
              manufacturer: savedMed.manufacturer,
              is_saleable: true,
              reason: 'Initial quantity added with medicine',
            });
            stockChanged = true;
          } else if (hasActiveBatch && targetQty !== null && Math.abs(targetQty - Number(existingMed.saleableQty || 0)) > 0.0001) {
            // Update the latest active saleable batch so total saleable qty matches targetQty
            const sorted = [...activeBatches].sort((a, b) => new Date(b.expiry_date) - new Date(a.expiry_date));
            const targetBatch = sorted[0];
            const otherTotal = sorted.slice(1).reduce((sum, b) => sum + Number(b.available_qty || 0), 0);
            const newBatchQty = Math.max(0, Number((targetQty - otherTotal).toFixed(2)));
            await recordStockMovement({
              batchId: targetBatch.id,
              movementType: 'quantity_update',
              setExactQty: true,
              exactQty: newBatchQty,
              reason: 'Updated quantity from Medicine form',
            });
            stockChanged = true;
          }

          if (stockChanged || (isEdit && existingMed.public_visible !== publicVisible)) {
            try {
              await publishWeeklyStock('Auto-synced from medicine quantity update');
            } catch {
              // Non-fatal: owner can still click Publish Stock manually
            }
          }

          closeModal();
          showToast(
            stockChanged
              ? 'Medicine & quantity saved and synced to customer site.'
              : isEdit
                ? 'Medicine updated.'
                : 'Medicine added.',
            'success'
          );
          if (typeof onDone === 'function') await onDone();
        } catch (err) {
          showToast(err.message || 'Could not save medicine.', 'error');
          submitBtn.disabled = false;
        }
      });
    },
  });
}

export function renderInventoryView(container, initialOpts = {}) {
  let state = {
    loading: true,
    error: null,
    medicines: [],
    search: '',
    filter: initialOpts.filter || 'all', // 'all' | 'available' | 'low' | 'out'
    expandedId: null,
  };

  async function load() {
    state.loading = true;
    state.error = null;
    draw();
    try {
      const summary = await fetchInventorySummary();
      state.medicines = summary.medicines;
    } catch (err) {
      state.error = err.message || 'Failed to load inventory.';
    } finally {
      state.loading = false;
      draw();
    }
  }

  function getFiltered() {
    const q = state.search.trim().toLowerCase();
    return state.medicines.filter((m) => {
      if (state.filter === 'available' && m.saleableQty <= 0) return false;
      if (state.filter === 'low' && !m.isLowStock) return false;
      if (state.filter === 'out' && m.saleableQty > 0) return false;
      if (!q) return true;
      return (
        String(m.medicine_name || '').toLowerCase().includes(q) ||
        String(m.salt_composition || '').toLowerCase().includes(q) ||
        String(m.strength || '').toLowerCase().includes(q)
      );
    });
  }

  function draw() {
    if (state.loading) {
      container.innerHTML = `<div class="state-panel"><div class="spinner"></div><p>Loading medicine catalogue and batches…</p></div>`;
      return;
    }
    if (state.error) {
      container.innerHTML = `<div class="notice-banner notice-red">${escapeHtml(state.error)}</div><button type="button" class="btn btn-secondary" id="inv-retry">Retry</button>`;
      container.querySelector('#inv-retry')?.addEventListener('click', load);
      return;
    }

    const filtered = getFiltered();

    container.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
        <div>
          <h2 style="font-size:20px;font-weight:700;">Medicines &amp; Batch Inventory</h2>
          <p style="font-size:13px;color:var(--ink-muted);">Batch-wise MRP &amp; expiry tracking. Only non-expired saleable stock is published to customers.</p>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          <button type="button" class="btn btn-primary btn-sm" id="add-med-btn">${icon('plus', 15)} <span>Add Medicine</span></button>
          <button type="button" class="btn btn-green btn-sm" id="inv-publish-btn">${icon('send', 15)} <span>Publish Stock</span></button>
        </div>
      </div>

      <div class="toolbar" style="margin:0;">
        <div class="search-box">
          <span class="search-icon">${icon('search', 18)}</span>
          <input id="inv-search" type="search" class="search-input" placeholder="Search medicine name, salt, strength…" value="${escapeHtml(state.search)}" />
        </div>
        <div class="segmented">
          <button type="button" data-inv-filter="all" class="${state.filter === 'all' ? 'active' : ''}">All (${state.medicines.length})</button>
          <button type="button" data-inv-filter="available" class="${state.filter === 'available' ? 'active' : ''}">Available</button>
          <button type="button" data-inv-filter="low" class="${state.filter === 'low' ? 'active' : ''}">Low Stock</button>
          <button type="button" data-inv-filter="out" class="${state.filter === 'out' ? 'active' : ''}">Out</button>
        </div>
      </div>

      <div class="list-card" id="inv-list-card">
        ${
          filtered.length === 0
            ? `<div class="state-panel">
                 ${icon('package', 28)}
                 <h3>${state.medicines.length === 0 ? 'No medicines added yet' : 'No matching medicines'}</h3>
                 <p>${state.medicines.length === 0 ? 'Tap "Add Medicine" to create your first catalogue entry and receive batch stock.' : 'Try changing your search term or filter.'}</p>
               </div>`
            : filtered
                .map((m) => {
                  const isOpen = state.expandedId === m.id;
                  const statusClass = m.saleableQty <= 0 ? 'text-danger' : m.isLowStock ? 'text-warn' : 'text-ok';
                  const statusLabel = m.saleableQty <= 0 ? 'Unavailable' : m.isLowStock ? 'LOW STOCK' : 'Available';

                  return `
                    <div class="list-row">
                      <div class="list-row list-row-inline" style="padding:0;border:none;">
                        <div style="min-width:0;">
                          <div class="row-title">${escapeHtml(m.medicine_name)}${m.strength ? ` <span style="font-weight:500;color:var(--ink-muted);">${escapeHtml(m.strength)}</span>` : ''}</div>
                          <div class="row-meta">
                            <span>${escapeHtml(m.salt_composition)}</span>
                            <span>·</span>
                            <span class="tabular ${statusClass}">${escapeHtml(formatQuantityWithUnit(m.saleableQty, m.quantity_unit))} (${statusLabel})</span>
                            ${m.activeMrpCount > 1 ? `<span>·</span><span style="color:var(--blue-600);font-weight:600;">${m.activeMrpCount} active MRPs</span>` : ''}
                          </div>
                        </div>
                        <div class="row-actions">
                          <button type="button" class="btn btn-primary btn-sm" data-receive-batch="${m.id}">${icon('plus', 14)} <span>Batch</span></button>
                          <button type="button" class="btn btn-secondary btn-sm" data-toggle-batches="${m.id}">${isOpen ? 'Hide Batches' : `Batches (${m.batches.length})`}</button>
                          <button type="button" class="btn btn-ghost btn-sm" data-edit-med="${m.id}" aria-label="Edit ${escapeHtml(m.medicine_name)}">${icon('edit', 15)}</button>
                          <button type="button" class="btn btn-ghost btn-sm" data-history-med="${m.id}" aria-label="History">${icon('history', 15)}</button>
                          <button type="button" class="btn btn-ghost btn-sm" style="color:var(--red-600);" data-archive-med="${m.id}" aria-label="Remove ${escapeHtml(m.medicine_name)} from stock" title="Remove from stock">${icon('trash', 15)}</button>
                        </div>
                      </div>

                      ${
                        isOpen
                          ? `<div class="batch-subtable">
                               ${
                                 m.batches.length === 0
                                   ? `<div style="font-size:13px;color:var(--ink-muted);">No batches recorded yet. Tap "+ Batch" to receive stock.</div>`
                                   : m.batches
                                       .map((b) => {
                                         const d = daysUntil(b.expiry_date);
                                         const expired = d !== null && d < 0;
                                         const nearExp = d !== null && d >= 0 && d <= 30;
                                         return `
                                           <div class="batch-item">
                                             <div>
                                               <div style="font-weight:700;font-size:13px;" class="tabular">
                                                 Batch ${escapeHtml(b.batch_number)} · MRP ${escapeHtml(formatIndianCurrency(b.mrp))}
                                               </div>
                                               <div style="font-size:12px;color:var(--ink-muted);">
                                                 Qty: <strong class="tabular" style="color:var(--ink);">${escapeHtml(formatQuantityWithUnit(b.available_qty, b.quantity_unit || m.quantity_unit))}</strong>
                                                 · Exp: <span class="tabular ${expired ? 'text-danger' : nearExp ? 'text-warn' : ''}">${escapeHtml(formatDate(b.expiry_date))}${expired ? ' (EXPIRED)' : nearExp ? ` (${d}d)` : ''}</span>
                                                 ${b.purchase_price != null ? `· Cost: <span class="tabular">${escapeHtml(formatIndianCurrency(b.purchase_price))}</span>` : ''}
                                                 ${!b.is_saleable ? ' · Not saleable' : ''}
                                               </div>
                                             </div>
                                             <div style="display:flex;flex-wrap:wrap;gap:6px;">
                                               <button type="button" class="btn btn-secondary btn-sm" data-quick-qty="${b.id}" data-med-id="${m.id}">Update Qty</button>
                                               <button type="button" class="btn btn-ghost btn-sm" data-edit-batch="${b.id}" data-med-id="${m.id}">Edit / MRP</button>
                                             </div>
                                           </div>
                                         `;
                                       })
                                       .join('')
                               }
                               <div style="display:flex;justify-content:flex-end;padding-top:4px;">
                                 <button type="button" class="btn btn-ghost btn-sm" style="color:var(--red-600);" data-archive-med="${m.id}">${icon('archive', 14)} <span>Archive Medicine</span></button>
                               </div>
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

    container.querySelector('#add-med-btn')?.addEventListener('click', () => openMedicineModal(null, load));
    container.querySelector('#inv-publish-btn')?.addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try {
        await publishWeeklyStock('Published from inventory screen');
        showToast('Public medicine stock updated!', 'success');
      } catch (err) {
        showToast(err.message || 'Publish failed.', 'error');
      } finally {
        e.currentTarget.disabled = false;
      }
    });

    container.querySelector('#inv-search')?.addEventListener('input', (e) => {
      state.search = e.target.value;
      const listCard = container.querySelector('#inv-list-card');
      const cursorPos = e.target.selectionStart;
      draw();
      const refocused = container.querySelector('#inv-search');
      if (refocused) {
        refocused.focus();
        if (cursorPos != null) refocused.setSelectionRange(cursorPos, cursorPos);
      }
      void listCard;
    });

    container.querySelectorAll('[data-inv-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filter = btn.getAttribute('data-inv-filter');
        draw();
      });
    });

    container.querySelectorAll('[data-toggle-batches]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-toggle-batches');
        state.expandedId = state.expandedId === id ? null : id;
        draw();
      });
    });

    container.querySelectorAll('[data-receive-batch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-receive-batch');
        openBatchModal({ medicineId: id, medicines: state.medicines, onDone: load });
      });
    });

    container.querySelectorAll('[data-edit-med]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const med = state.medicines.find((m) => m.id === btn.getAttribute('data-edit-med'));
        if (med) openMedicineModal(med, load);
      });
    });

    container.querySelectorAll('[data-history-med]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const medId = btn.getAttribute('data-history-med');
        const med = state.medicines.find((m) => m.id === medId);
        openModal({
          title: `History — ${med?.medicine_name || 'Medicine'}`,
          bodyHtml: `<div class="state-panel"><div class="spinner"></div></div>`,
          footerHtml: `<button type="button" class="btn btn-secondary" data-modal-close>Close</button>`,
          onMount: async (modal) => {
            const rows = await fetchStockMovements({ medicineId: medId, limit: 30 }).catch(() => []);
            const body = modal.querySelector('.modal-body');
            if (!rows.length) {
              body.innerHTML = `<p style="font-size:14px;color:var(--ink-muted);">No movements logged for this medicine yet.</p>`;
              return;
            }
            body.innerHTML = rows
              .map(
                (r) => `
                  <div style="padding:10px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;gap:12px;">
                    <div>
                      <div style="font-weight:600;font-size:13px;">${escapeHtml(r.movement_type.replace(/_/g, ' '))} · Batch ${escapeHtml(r.product_batches?.batch_number || '—')}</div>
                      <div style="font-size:12px;color:var(--ink-muted);">${escapeHtml(formatDateTime(r.performed_at))}${r.reason ? ` · ${escapeHtml(r.reason)}` : ''}</div>
                    </div>
                    <div class="tabular" style="font-weight:700;color:${Number(r.quantity_change) >= 0 ? 'var(--green-700)' : 'var(--red-600)'};">
                      ${Number(r.quantity_change) >= 0 ? `+${r.quantity_change}` : r.quantity_change}
                    </div>
                  </div>
                `
              )
              .join('');
          },
        });
      });
    });

    container.querySelectorAll('[data-edit-batch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const med = state.medicines.find((m) => m.id === btn.getAttribute('data-med-id'));
        const batch = med?.batches?.find((b) => b.id === btn.getAttribute('data-edit-batch'));
        if (batch) openBatchModal({ medicineId: med.id, medicines: state.medicines, existingBatch: batch, onDone: load });
      });
    });

    container.querySelectorAll('[data-quick-qty]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const med = state.medicines.find((m) => m.id === btn.getAttribute('data-med-id'));
        const batch = med?.batches?.find((b) => b.id === btn.getAttribute('data-quick-qty'));
        if (!batch || !med) return;
        openModal({
          title: `Update Quantity — ${med.medicine_name}`,
          bodyHtml: `
            <form id="direct-qty-form" class="form-grid">
              <div style="font-size:13px;color:var(--ink-muted);">
                Batch <strong class="tabular" style="color:var(--ink);">${escapeHtml(batch.batch_number)}</strong>
                · Current quantity: <strong class="tabular" style="color:var(--ink);">${escapeHtml(formatQuantityWithUnit(batch.available_qty, batch.quantity_unit || med.quantity_unit))}</strong>
              </div>
              <div class="field">
                <label for="dq-val">New Quantity (${escapeHtml(batch.quantity_unit || med.quantity_unit)})</label>
                <input id="dq-val" type="number" step="0.01" min="0" required value="${escapeHtml(batch.available_qty)}" />
              </div>
              <div class="field">
                <label for="dq-reason">Note (optional)</label>
                <input id="dq-reason" type="text" placeholder="e.g. Physical shelf count" />
              </div>
            </form>
          `,
          footerHtml: `
            <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
            <button type="submit" form="direct-qty-form" class="btn btn-primary" id="dq-save">Save Update</button>
          `,
          onMount: (modal) => {
            modal.querySelector('#direct-qty-form').addEventListener('submit', async (e) => {
              e.preventDefault();
              modal.querySelector('#dq-save').disabled = true;
              try {
                await recordStockMovement({
                  batchId: batch.id,
                  movementType: 'quantity_update',
                  setExactQty: true,
                  exactQty: Number(modal.querySelector('#dq-val').value),
                  reason: modal.querySelector('#dq-reason').value || 'Direct quantity update',
                });
                closeModal();
                showToast('Quantity updated and history recorded.', 'success');
                await load();
              } catch (err) {
                showToast(err.message || 'Update failed.', 'error');
                modal.querySelector('#dq-save').disabled = false;
              }
            });
          },
        });
      });
    });

    container.querySelectorAll('[data-archive-med]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const medId = btn.getAttribute('data-archive-med');
        const med = state.medicines.find((m) => m.id === medId);
        if (!med) return;
        const hasBatches = (med.batches || []).length > 0;

        openModal({
          title: `Remove "${med.medicine_name}" from Stock`,
          bodyHtml: `
            <p style="font-size:14px;color:var(--ink-secondary);line-height:1.55;">
              Choose how to remove <strong>${escapeHtml(med.medicine_name)}</strong>.
              ${
                hasBatches
                  ? 'Because this medicine has saved batch history, <strong>Remove from Stock</strong> will hide it from your inventory and immediately update the public customer website while keeping past records intact.'
                  : 'This medicine has no saved batches yet, so you can either hide it or delete it permanently.'
              }
            </p>
          `,
          footerHtml: `
            <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
            ${
              !hasBatches
                ? `<button type="button" class="btn btn-danger" id="confirm-perm-delete">Delete Permanently</button>`
                : ''
            }
            <button type="button" class="btn btn-primary" id="confirm-archive-med">Remove from Stock</button>
          `,
          onMount: (modal) => {
            modal.querySelector('#confirm-archive-med')?.addEventListener('click', async (e) => {
              const actionBtn = e.currentTarget;
              actionBtn.disabled = true;
              actionBtn.textContent = 'Removing…';
              try {
                await setMedicineArchived(medId, true);
                try {
                  await publishWeeklyStock(`Removed ${med.medicine_name} from public stock`);
                } catch {
                  // Non-fatal: owner can still click Publish Stock manually
                }
                closeModal();
                showToast('Medicine removed from stock and public website updated.', 'success');
                await load();
              } catch (err) {
                showToast(err.message || 'Could not remove medicine.', 'error');
                actionBtn.disabled = false;
                actionBtn.textContent = 'Remove from Stock';
              }
            });

            modal.querySelector('#confirm-perm-delete')?.addEventListener('click', async (e) => {
              const actionBtn = e.currentTarget;
              actionBtn.disabled = true;
              actionBtn.textContent = 'Deleting…';
              try {
                await deleteMedicinePermanently(medId);
                closeModal();
                showToast('Medicine deleted permanently.', 'success');
                await load();
              } catch (err) {
                showToast(err.message || 'Could not delete medicine.', 'error');
                actionBtn.disabled = false;
                actionBtn.textContent = 'Delete Permanently';
              }
            });
          },
        });
      });
    });
  }

  load();
}
