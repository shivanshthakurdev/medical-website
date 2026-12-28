import { requireSupabase } from '../config/supabase.js';
import { daysUntil } from '../utils/format.js';

export async function fetchAllBatches() {
  const client = requireSupabase();
  const { data, error } = await client
    .from('product_batches')
    .select('*, medicine_catalog(medicine_name, salt_composition, strength, quantity_unit, min_stock_qty), suppliers(supplier_name)')
    .eq('is_archived', false)
    .order('expiry_date', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function fetchInventorySummary() {
  const client = requireSupabase();
  const [medRes, batchRes, pubRes, movRes] = await Promise.all([
    client.from('medicine_catalog').select('*').eq('is_archived', false).order('medicine_name'),
    client.from('product_batches').select('*').eq('is_archived', false).order('expiry_date'),
    client.from('weekly_stock_publications').select('*').eq('is_current', true).order('published_at', { ascending: false }).limit(1).maybeSingle(),
    client.from('stock_movements').select('performed_at').order('performed_at', { ascending: false }).limit(1).maybeSingle(),
  ]);

  if (medRes.error) throw medRes.error;
  if (batchRes.error) throw batchRes.error;

  const medicines = medRes.data || [];
  const batches = batchRes.data || [];

  const batchesByMed = new Map();
  for (const b of batches) {
    if (!batchesByMed.has(b.medicine_id)) batchesByMed.set(b.medicine_id, []);
    batchesByMed.get(b.medicine_id).push(b);
  }

  let availableMeds = 0;
  let unavailableMeds = 0;
  let lowStockMeds = 0;
  let totalSaleableUnits = 0;
  let totalStockMrpValue = 0;
  let nearExpiry30Count = 0;
  let expiredBatchCount = 0;
  let expiredUnits = 0;
  let damagedUnits = 0;

  for (const b of batches) {
    const qty = Number(b.available_qty) || 0;
    damagedUnits += Number(b.damaged_qty) || 0;
    expiredUnits += Number(b.expired_qty) || 0;
    const d = daysUntil(b.expiry_date);
    if (d !== null && d < 0) {
      if (qty > 0) expiredBatchCount += 1;
    } else if (d !== null && d <= 30 && qty > 0 && b.is_saleable) {
      nearExpiry30Count += 1;
    }
  }

  const enrichedMedicines = medicines.map((m) => {
    const medBatches = batchesByMed.get(m.id) || [];
    let saleableQty = 0;
    let expiredQty = 0;
    let damagedQty = 0;
    const activeMrps = new Set();

    for (const b of medBatches) {
      const qty = Number(b.available_qty) || 0;
      const d = daysUntil(b.expiry_date);
      damagedQty += Number(b.damaged_qty) || 0;
      expiredQty += Number(b.expired_qty) || 0;

      if (d !== null && d < 0) {
        // Auto-exclude expired batches from public saleable stock
        expiredQty += qty;
      } else if (b.is_saleable && qty > 0) {
        saleableQty += qty;
        totalSaleableUnits += qty;
        totalStockMrpValue += qty * (Number(b.mrp) || 0);
        activeMrps.add(Number(b.mrp));
      }
    }

    const isLow = saleableQty > 0 && saleableQty <= Number(m.min_stock_qty || 0);
    if (saleableQty > 0) availableMeds += 1;
    else unavailableMeds += 1;
    if (isLow) lowStockMeds += 1;

    return {
      ...m,
      batches: medBatches,
      saleableQty,
      expiredQty,
      damagedQty,
      isLowStock: isLow,
      activeMrpCount: activeMrps.size,
    };
  });

  return {
    medicines: enrichedMedicines,
    batches,
    metrics: {
      totalMedicines: medicines.length,
      availableMedicines: availableMeds,
      unavailableMedicines: unavailableMeds,
      lowStockMedicines: lowStockMeds,
      totalSaleableUnits,
      totalStockMrpValue,
      nearExpiry30Count,
      expiredBatchCount,
      expiredUnits,
      damagedUnits,
      latestStockUpdate: movRes.data?.performed_at || null,
      latestPublication: pubRes.data || null,
    },
  };
}

export async function createBatchWithInitialStock(payload) {
  const client = requireSupabase();
  const { data: userData } = await client.auth.getUser();
  const qty = Number(payload.available_qty);
  const mrp = Number(payload.mrp);
  if (!Number.isFinite(qty) || qty < 0) throw new Error('Quantity must be 0 or greater.');
  if (!Number.isFinite(mrp) || mrp <= 0) throw new Error('MRP must be greater than ₹0.');

  const { data: batch, error } = await client
    .from('product_batches')
    .insert({
      medicine_id: payload.medicine_id,
      supplier_id: payload.supplier_id || null,
      batch_number: String(payload.batch_number || '').trim(),
      pack_size: payload.pack_size?.trim() || null,
      quantity_unit: payload.quantity_unit || 'strips',
      manufacturer: payload.manufacturer?.trim() || null,
      manufacturing_date: payload.manufacturing_date || null,
      expiry_date: payload.expiry_date,
      mrp,
      mrp_verified_date: payload.mrp_verified_date || null,
      mrp_source: payload.mrp_source?.trim() || null,
      purchase_price: payload.purchase_price !== '' && payload.purchase_price != null ? Number(payload.purchase_price) : null,
      initial_qty: qty,
      available_qty: qty,
      is_saleable: payload.is_saleable !== false,
      created_by: userData?.user?.id || null,
    })
    .select()
    .single();
  if (error) throw error;

  // Record opening movement ledger entry
  await client.from('stock_movements').insert({
    medicine_id: batch.medicine_id,
    batch_id: batch.id,
    movement_type: 'receive_stock',
    quantity_change: qty,
    previous_qty: 0,
    new_qty: qty,
    unit_mrp: batch.mrp,
    reason: payload.reason?.trim() || 'Initial batch stock received',
    performed_by: userData.user.id,
  });

  return batch;
}

export async function updateBatchMetadata(batchId, payload) {
  const client = requireSupabase();
  const mrp = Number(payload.mrp);
  if (!Number.isFinite(mrp) || mrp <= 0) throw new Error('MRP must be greater than ₹0.');

  const { data, error } = await client
    .from('product_batches')
    .update({
      mrp,
      pack_size: payload.pack_size?.trim() || null,
      manufacturer: payload.manufacturer?.trim() || null,
      mrp_verified_date: payload.mrp_verified_date || null,
      mrp_source: payload.mrp_source?.trim() || null,
      expiry_date: payload.expiry_date,
      purchase_price: payload.purchase_price !== '' && payload.purchase_price != null ? Number(payload.purchase_price) : null,
      is_saleable: payload.is_saleable !== false,
    })
    .eq('id', batchId)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function recordStockMovement({
  batchId,
  movementType,
  quantityChange = 0,
  setExactQty = false,
  exactQty = null,
  reason = '',
}) {
  const client = requireSupabase();
  const { data, error } = await client.rpc('record_stock_movement', {
    p_batch_id: batchId,
    p_movement_type: movementType,
    p_quantity_change: Number(quantityChange),
    p_reason: reason?.trim() || null,
    p_set_exact_qty: Boolean(setExactQty),
    p_exact_qty: exactQty !== null && exactQty !== '' ? Number(exactQty) : null,
  });
  if (error) throw error;
  return data;
}

export async function fetchStockMovements({ medicineId = null, limit = 100 } = {}) {
  const client = requireSupabase();
  let query = client
    .from('stock_movements')
    .select('*, medicine_catalog(medicine_name, quantity_unit), product_batches(batch_number, expiry_date)')
    .order('performed_at', { ascending: false })
    .limit(limit);
  if (medicineId) {
    query = query.eq('medicine_id', medicineId);
  }
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function publishWeeklyStock(notes = '') {
  const client = requireSupabase();
  const { data, error } = await client.rpc('publish_weekly_stock', {
    p_notes: notes?.trim() || null,
  });
  if (error) throw error;
  return data;
}

export async function fetchPublicationHistory(limit = 20) {
  const client = requireSupabase();
  const { data, error } = await client
    .from('weekly_stock_publications')
    .select('*')
    .order('published_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data || [];
}
