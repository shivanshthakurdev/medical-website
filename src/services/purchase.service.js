import { requireSupabase } from '../config/supabase.js';

export async function fetchSuppliers() {
  const client = requireSupabase();
  const { data, error } = await client
    .from('suppliers')
    .select('*')
    .eq('is_active', true)
    .order('supplier_name', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function saveSupplier(payload) {
  const client = requireSupabase();
  const { data: userData } = await client.auth.getUser();
  const record = {
    supplier_name: String(payload.supplier_name || '').trim(),
    address: payload.address?.trim() || null,
    contact_number: payload.contact_number?.trim() || null,
    email: payload.email?.trim() || null,
    drug_license_number: payload.drug_license_number?.trim() || null,
    gst_number: payload.gst_number?.trim() || null,
    notes: payload.notes?.trim() || null,
  };

  if (payload.id) {
    const { data, error } = await client
      .from('suppliers')
      .update(record)
      .eq('id', payload.id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  record.created_by = userData?.user?.id || null;
  const { data, error } = await client
    .from('suppliers')
    .insert(record)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function fetchPurchases() {
  const client = requireSupabase();
  const { data, error } = await client
    .from('purchase_invoices')
    .select('*, suppliers(supplier_name, drug_license_number), purchase_invoice_items(*)')
    .order('purchase_date', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function uploadPrivateInvoiceFile(file) {
  const client = requireSupabase();
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
  const path = `invoices/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await client.storage.from('pharmacy-private').upload(path, file, {
    cacheControl: '0',
    upsert: false,
    contentType: file.type || 'application/octet-stream',
  });
  if (error) throw error;
  return { path, mime: file.type || 'application/octet-stream' };
}

export async function getPrivateFileSignedUrl(path) {
  const client = requireSupabase();
  const { data, error } = await client.storage
    .from('pharmacy-private')
    .createSignedUrl(path, 300); // 5-minute expiry
  if (error) throw error;
  return data.signedUrl;
}

export async function createPurchaseInvoiceWithItem({ invoice, item, file }) {
  const client = requireSupabase();
  const { data: userData } = await client.auth.getUser();

  let uploaded = null;
  if (file) {
    uploaded = await uploadPrivateInvoiceFile(file);
  }

  const { data: inv, error: invErr } = await client
    .from('purchase_invoices')
    .insert({
      supplier_id: invoice.supplier_id,
      invoice_number: String(invoice.invoice_number || '').trim(),
      purchase_date: invoice.purchase_date,
      total_amount: invoice.total_amount !== '' && invoice.total_amount != null ? Number(invoice.total_amount) : null,
      invoice_file_path: uploaded?.path || null,
      invoice_file_mime: uploaded?.mime || null,
      notes: invoice.notes?.trim() || null,
      created_by: userData?.user?.id || null,
    })
    .select()
    .single();
  if (invErr) throw invErr;

  // Create or update batch
  const qty = Number(item.quantity);
  const mrp = Number(item.mrp);
  const purchasePrice = item.purchase_price !== '' && item.purchase_price != null ? Number(item.purchase_price) : null;

  const { data: existingBatch } = await client
    .from('product_batches')
    .select('*')
    .eq('medicine_id', item.medicine_id)
    .eq('batch_number', String(item.batch_number).trim())
    .eq('mrp', mrp)
    .maybeSingle();

  let batchId = existingBatch?.id || null;
  if (existingBatch) {
    const { error: movErr } = await client.rpc('record_stock_movement', {
      p_batch_id: existingBatch.id,
      p_movement_type: 'receive_stock',
      p_quantity_change: qty,
      p_reason: `Purchase Invoice ${inv.invoice_number}`,
      p_set_exact_qty: false,
      p_exact_qty: null,
    });
    if (movErr) throw movErr;
  } else {
    const { data: newBatch, error: batchErr } = await client
      .from('product_batches')
      .insert({
        medicine_id: item.medicine_id,
        supplier_id: invoice.supplier_id,
        batch_number: String(item.batch_number).trim(),
        quantity_unit: item.quantity_unit || 'strips',
        manufacturer: item.manufacturer?.trim() || null,
        expiry_date: item.expiry_date,
        mrp,
        purchase_price: purchasePrice,
        initial_qty: qty,
        available_qty: qty,
        is_saleable: true,
        created_by: userData?.user?.id || null,
      })
      .select()
      .single();
    if (batchErr) throw batchErr;
    batchId = newBatch.id;

    await client.from('stock_movements').insert({
      medicine_id: item.medicine_id,
      batch_id: batchId,
      movement_type: 'receive_stock',
      quantity_change: qty,
      previous_qty: 0,
      new_qty: qty,
      unit_mrp: mrp,
      reference_invoice_id: inv.id,
      reason: `Purchase Invoice ${inv.invoice_number}`,
      performed_by: userData.user.id,
    });
  }

  const { error: itemErr } = await client.from('purchase_invoice_items').insert({
    invoice_id: inv.id,
    medicine_id: item.medicine_id,
    batch_id: batchId,
    medicine_name_snapshot: item.medicine_name_snapshot,
    manufacturer: item.manufacturer?.trim() || null,
    batch_number: String(item.batch_number).trim(),
    expiry_date: item.expiry_date,
    quantity: qty,
    quantity_unit: item.quantity_unit || 'strips',
    purchase_price: purchasePrice,
    mrp,
  });
  if (itemErr) throw itemErr;

  return inv;
}

// Private recordkeeping: Prescriptions & Schedule H1 Register
export async function fetchPrescriptions() {
  const client = requireSupabase();
  const { data, error } = await client
    .from('prescription_records')
    .select('*')
    .order('supply_date', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function savePrescription(payload, file = null) {
  const client = requireSupabase();
  const { data: userData } = await client.auth.getUser();
  let filePath = payload.prescription_file_path || null;
  if (file) {
    const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
    const path = `prescriptions/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error: upErr } = await client.storage.from('pharmacy-private').upload(path, file, {
      cacheControl: '0',
      upsert: false,
      contentType: file.type || 'application/octet-stream',
    });
    if (upErr) throw upErr;
    filePath = path;
  }

  const { data, error } = await client
    .from('prescription_records')
    .insert({
      supply_date: payload.supply_date,
      patient_name: String(payload.patient_name || '').trim(),
      patient_age: payload.patient_age?.trim() || null,
      patient_address: payload.patient_address?.trim() || null,
      prescriber_name: String(payload.prescriber_name || '').trim(),
      prescriber_reg_no: payload.prescriber_reg_no?.trim() || null,
      prescriber_address: payload.prescriber_address?.trim() || null,
      medicine_summary: String(payload.medicine_summary || '').trim(),
      quantity_supplied: String(payload.quantity_supplied || '').trim(),
      batch_reference: payload.batch_reference?.trim() || null,
      prescription_file_path: filePath,
      dispensed_by: userData?.user?.id || null,
      notes: payload.notes?.trim() || null,
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function fetchScheduleH1Register() {
  const client = requireSupabase();
  const { data, error } = await client
    .from('schedule_h1_register')
    .select('*')
    .order('supply_date', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function saveScheduleH1Entry(payload) {
  const client = requireSupabase();
  const { data: userData } = await client.auth.getUser();
  const { data, error } = await client
    .from('schedule_h1_register')
    .insert({
      supply_date: payload.supply_date,
      prescriber_name: String(payload.prescriber_name || '').trim(),
      prescriber_address: String(payload.prescriber_address || '').trim(),
      patient_name: String(payload.patient_name || '').trim(),
      drug_name: String(payload.drug_name || '').trim(),
      quantity_supplied: Number(payload.quantity_supplied),
      quantity_unit: payload.quantity_unit || 'strips',
      batch_number: payload.batch_number?.trim() || null,
      expiry_date: payload.expiry_date || null,
      recorded_by: userData?.user?.id || null,
      notes: payload.notes?.trim() || null,
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function fetchAuditLogs(limit = 50) {
  const client = requireSupabase();
  const { data, error } = await client
    .from('audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data || [];
}
