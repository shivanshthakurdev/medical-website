import {
  fetchInventorySummary,
  publishWeeklyStock,
  fetchStockMovements,
} from '../services/inventory.service.js';
import {
  escapeHtml,
  formatDateTime,
  formatIndianCurrency,
  isOlderThanDays,
} from '../utils/format.js';
import { icon } from '../utils/icons.js';
import { openModal, closeModal, showToast } from '../utils/ui.js';

export function renderDashboardView(container, { onNavigate, openQuickAction }) {
  let summary = null;
  let loading = true;
  let error = null;

  async function load() {
    loading = true;
    error = null;
    draw();
    try {
      summary = await fetchInventorySummary();
    } catch (err) {
      error = err.message || 'Could not load dashboard metrics.';
    } finally {
      loading = false;
      draw();
    }
  }

  function openPublishModal() {
    const m = summary?.metrics;
    openModal({
      title: 'Publish Weekly Public Stock',
      bodyHtml: `
        <p style="font-size:14px;color:var(--ink-secondary);line-height:1.55;">
          This generates a fresh public snapshot for customers on your website using only active, non-expired, saleable batches. Different batch MRPs remain listed separately — prices are never averaged.
        </p>
        <div class="dl-grid" style="background:var(--bg-subtle);border:1px solid var(--border);border-radius:12px;padding:14px;">
          <div class="dl-item">
            <span class="dl-label">Available Medicines</span>
            <span class="dl-value tabular">${m?.availableMedicines ?? 0}</span>
          </div>
          <div class="dl-item">
            <span class="dl-label">Expired Batches Excluded</span>
            <span class="dl-value tabular">${m?.expiredBatchCount ?? 0}</span>
          </div>
        </div>
        <div class="field">
          <label for="publish-notes">Publication Note (optional)</label>
          <input id="publish-notes" type="text" placeholder="e.g. Weekly stock checked and confirmed" maxlength="200" />
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
        <button type="button" class="btn btn-green" id="confirm-publish-btn">
          ${icon('send', 16)} <span>Publish Now</span>
        </button>
      `,
      onMount: (modal) => {
        modal.querySelector('#confirm-publish-btn')?.addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          btn.textContent = 'Publishing…';
          try {
            const notes = modal.querySelector('#publish-notes')?.value || '';
            await publishWeeklyStock(notes);
            closeModal();
            showToast('Weekly public stock published!', 'success');
            await load();
          } catch (err) {
            showToast(err.message || 'Failed to publish stock.', 'error');
            btn.disabled = false;
            btn.textContent = 'Publish Now';
          }
        });
      },
    });
  }

  async function openHistoryModal() {
    openModal({
      title: 'Recent Stock History',
      bodyHtml: `<div class="state-panel"><div class="spinner"></div><p>Loading audit ledger…</p></div>`,
      footerHtml: `<button type="button" class="btn btn-secondary" data-modal-close>Close</button>`,
      onMount: async (modal) => {
        const body = modal.querySelector('.modal-body');
        try {
          const rows = await fetchStockMovements({ limit: 40 });
          if (!rows.length) {
            body.innerHTML = `<div class="state-panel"><p>No stock movements recorded yet.</p></div>`;
            return;
          }
          body.innerHTML = rows
            .map((r) => {
              const delta = Number(r.quantity_change);
              const label = r.movement_type.replace(/_/g, ' ');
              return `
                <div style="padding:10px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;gap:12px;">
                  <div>
                    <div style="font-weight:600;font-size:14px;">${escapeHtml(r.medicine_catalog?.medicine_name || 'Medicine')}</div>
                    <div style="font-size:12px;color:var(--ink-muted);">
                      ${escapeHtml(label)} · Batch ${escapeHtml(r.product_batches?.batch_number || '—')} · ${escapeHtml(formatDateTime(r.performed_at))}
                    </div>
                    ${r.reason ? `<div style="font-size:12px;color:var(--ink-secondary);margin-top:2px;">${escapeHtml(r.reason)}</div>` : ''}
                  </div>
                  <div class="tabular" style="font-weight:700;font-size:14px;white-space:nowrap;color:${delta >= 0 ? 'var(--green-700)' : 'var(--red-600)'};">
                    ${delta >= 0 ? `+${delta}` : delta} ${escapeHtml(r.medicine_catalog?.quantity_unit || '')}
                  </div>
                </div>
              `;
            })
            .join('');
        } catch (err) {
          body.innerHTML = `<div class="notice-banner notice-red">${escapeHtml(err.message)}</div>`;
        }
      },
    });
  }

  function draw() {
    if (loading) {
      container.innerHTML = `<div class="state-panel"><div class="spinner"></div><p>Loading pharmacy inventory overview…</p></div>`;
      return;
    }

    if (error) {
      container.innerHTML = `
        <div class="notice-banner notice-red">${icon('alertCircle', 18)}<span>${escapeHtml(error)}</span></div>
        <button type="button" class="btn btn-secondary" id="dash-retry">Retry</button>
      `;
      container.querySelector('#dash-retry')?.addEventListener('click', load);
      return;
    }

    const m = summary.metrics;
    const pubDate = m.latestPublication?.published_at || null;
    const needsWeeklyReminder = !pubDate || isOlderThanDays(pubDate, 7);

    container.innerHTML = `
      ${
        needsWeeklyReminder
          ? `<div class="notice-banner notice-amber" style="margin:0;align-items:center;justify-content:space-between;flex-wrap:wrap;">
               <div style="display:flex;align-items:flex-start;gap:10px;">
                 ${icon('clock', 18)}
                 <div>
                   <strong>Weekly Update Reminder:</strong>
                   ${pubDate ? `Last published on ${escapeHtml(formatDateTime(pubDate))}.` : 'You have not published your public medicine stock list yet.'}
                   Customers see a confirmation notice after 7 days.
                 </div>
               </div>
               <button type="button" class="btn btn-green btn-sm" id="reminder-publish-btn">Publish Weekly Stock</button>
             </div>`
          : ''
      }

      <!-- 2x2 KPI Grid (matches reference screenshot styling & colors) -->
      <section aria-label="Key inventory indicators">
        <div class="kpi-grid">
          <button type="button" class="kpi-card" data-dash-nav="inventory">
            <div class="kpi-top">
              <span class="kpi-label">Total Medicines</span>
              <span class="kpi-icon-badge kpi-icon-blue">${icon('package', 18)}</span>
            </div>
            <div class="kpi-value kpi-value-blue">${m.totalMedicines.toLocaleString('en-IN')}</div>
          </button>

          <button type="button" class="kpi-card" data-dash-nav="inventory-low">
            <div class="kpi-top">
              <span class="kpi-label">Low Stock Alert</span>
              <span class="kpi-icon-badge kpi-icon-amber">${icon('alertTriangle', 18)}</span>
            </div>
            <div class="kpi-value kpi-value-amber">${m.lowStockMedicines.toLocaleString('en-IN')}</div>
          </button>

          <button type="button" class="kpi-card" data-dash-nav="inventory-out">
            <div class="kpi-top">
              <span class="kpi-label">Out of Stock</span>
              <span class="kpi-icon-badge kpi-icon-red">${icon('alertCircle', 18)}</span>
            </div>
            <div class="kpi-value kpi-value-red">${m.unavailableMedicines.toLocaleString('en-IN')}</div>
          </button>

          <button type="button" class="kpi-card" data-dash-nav="expiry">
            <div class="kpi-top">
              <span class="kpi-label">Near Expiry (30d)</span>
              <span class="kpi-icon-badge kpi-icon-rose">${icon('clock', 18)}</span>
            </div>
            <div class="kpi-value kpi-value-rose">${m.nearExpiry30Count.toLocaleString('en-IN')}</div>
          </button>
        </div>

        <div class="kpi-summary-banner" style="margin-top:12px;">
          <span class="kpi-summary-label">Saleable Stock Value (at MRP)</span>
          <span class="kpi-summary-value">${escapeHtml(formatIndianCurrency(m.totalStockMrpValue))}</span>
        </div>
      </section>

      <!-- Secondary Counts -->
      <section class="stats-strip" aria-label="Additional metrics">
        <div class="stat-tile">
          <div class="stat-tile-label">Available Medicines</div>
          <div class="stat-tile-value" style="color:var(--green-700);">${m.availableMedicines.toLocaleString('en-IN')}</div>
        </div>
        <div class="stat-tile">
          <div class="stat-tile-label">Total Saleable Units</div>
          <div class="stat-tile-value">${m.totalSaleableUnits.toLocaleString('en-IN')}</div>
        </div>
        <div class="stat-tile">
          <div class="stat-tile-label">Expired Batches</div>
          <div class="stat-tile-value" style="color:${m.expiredBatchCount > 0 ? 'var(--red-600)' : 'var(--ink)'};">${m.expiredBatchCount.toLocaleString('en-IN')}</div>
        </div>
        <div class="stat-tile">
          <div class="stat-tile-label">Latest Published</div>
          <div class="stat-tile-value" style="font-size:13px;">${pubDate ? escapeHtml(formatDateTime(pubDate)) : 'Not yet'}</div>
        </div>
      </section>

      <!-- Large Android-Friendly Stock Action Buttons -->
      <section>
        <h2 style="font-size:17px;font-weight:700;margin-bottom:12px;">Quick Stock Actions</h2>
        <div class="quick-actions-grid">
          <button type="button" class="action-tile action-tile-primary" data-quick="receive">
            ${icon('plus', 20)}
            <span>Receive New Stock</span>
          </button>
          <button type="button" class="action-tile" data-quick="update">
            ${icon('edit', 20)}
            <span>Update Stock Quantity</span>
          </button>
          <button type="button" class="action-tile" data-quick="adjustment">
            ${icon('refresh', 20)}
            <span>Record Stock Adjustment</span>
          </button>
          <button type="button" class="action-tile" data-quick="damaged">
            ${icon('alertTriangle', 20)}
            <span>Record Damaged Stock</span>
          </button>
          <button type="button" class="action-tile" data-quick="expired">
            ${icon('clock', 20)}
            <span>Record Expired Stock</span>
          </button>
          <button type="button" class="action-tile" data-quick="supplier_return">
            ${icon('undo', 20)}
            <span>Record Supplier Return</span>
          </button>
          <button type="button" class="action-tile" id="dash-history-btn">
            ${icon('history', 20)}
            <span>View Stock History</span>
          </button>
          <button type="button" class="action-tile action-tile-green" id="dash-publish-btn">
            ${icon('send', 20)}
            <span>Publish Weekly Stock</span>
          </button>
        </div>
      </section>

      <!-- Latest update footer info -->
      <div class="card" style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;font-size:13px;color:var(--ink-muted);">
        <span>Latest stock movement: <strong class="tabular" style="color:var(--ink);">${escapeHtml(formatDateTime(m.latestStockUpdate))}</strong></span>
        <span>Damaged logged: <strong class="tabular" style="color:var(--ink);">${m.damagedUnits}</strong> · Expired logged: <strong class="tabular" style="color:var(--ink);">${m.expiredUnits}</strong></span>
      </div>
    `;

    container.querySelector('#reminder-publish-btn')?.addEventListener('click', openPublishModal);
    container.querySelector('#dash-publish-btn')?.addEventListener('click', openPublishModal);
    container.querySelector('#dash-history-btn')?.addEventListener('click', openHistoryModal);

    container.querySelectorAll('[data-dash-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-dash-nav');
        if (target === 'inventory-low') onNavigate('inventory', { filter: 'low' });
        else if (target === 'inventory-out') onNavigate('inventory', { filter: 'out' });
        else onNavigate(target);
      });
    });

    container.querySelectorAll('[data-quick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.getAttribute('data-quick');
        openQuickAction(action, summary.medicines, load);
      });
    });
  }

  load();
}
