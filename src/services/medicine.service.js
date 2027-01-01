import { requireSupabase } from '../config/supabase.js';

export const QUANTITY_UNITS = [
  'strips',
  'tablets',
  'capsules',
  'bottles',
  'vials',
  'injections',
  'tubes',
  'sachets',
  'packs',
  'boxes',
  'units',
  'jars',
  'drops',
];

export const DOSAGE_FORMS = [
  'Tablet',
  'Capsule',
  'Syrup / Suspension',
  'Injection',
  'Ointment / Cream / Gel',
  'Eye / Ear / Nasal Drops',
  'Powder / Sachet',
  'Inhaler / Respule',
  'Soap / Solution',
  'Device / Consumable',
  'Other',
];

export const DRUG_SCHEDULES = [
  'Not Verified',
  'OTC / Non-Rx',
  'Schedule G',
  'Schedule H',
  'Schedule H1',
  'Schedule X',
  'Other',
];

export async function fetchMedicines({ includeArchived = false } = {}) {
  const client = requireSupabase();
  let query = client
    .from('medicine_catalog')
    .select('*')
    .order('medicine_name', { ascending: true });
  if (!includeArchived) {
    query = query.eq('is_archived', false);
  }
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function saveMedicine(payload) {
  const client = requireSupabase();
  const { data: userData } = await client.auth.getUser();
  const verified = Boolean(payload.schedule_verified);
  const record = {
    medicine_name: String(payload.medicine_name || '').trim(),
    generic_name: payload.generic_name?.trim() || null,
    salt_composition: String(payload.salt_composition || '').trim(),
    strength: payload.strength?.trim() || null,
    dosage_form: payload.dosage_form || 'Tablet',
    pack_size: payload.pack_size?.trim() || null,
    quantity_unit: payload.quantity_unit || 'strips',
    manufacturer: payload.manufacturer?.trim() || null,
    category: payload.category?.trim() || null,
    // Do not assign a schedule without manual verification flag
    drug_schedule: verified ? payload.drug_schedule || 'Not Verified' : 'Not Verified',
    schedule_verified: verified,
    schedule_verification_notes: payload.schedule_verification_notes?.trim() || null,
    min_stock_qty:
      payload.min_stock_qty !== undefined && payload.min_stock_qty !== null && payload.min_stock_qty !== ''
        ? Math.max(0, Number(payload.min_stock_qty) || 0)
        : 0,
    public_visible: payload.public_visible !== false,
  };

  if (payload.id) {
    const { data, error } = await client
      .from('medicine_catalog')
      .update(record)
      .eq('id', payload.id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  record.created_by = userData?.user?.id || null;
  const { data, error } = await client
    .from('medicine_catalog')
    .insert(record)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function setMedicineArchived(id, isArchived) {
  const client = requireSupabase();
  const { error } = await client
    .from('medicine_catalog')
    .update({
      is_archived: Boolean(isArchived),
      public_visible: isArchived ? false : true,
    })
    .eq('id', id);
  if (error) throw error;
}

export async function deleteMedicinePermanently(id) {
  const client = requireSupabase();
  const { error } = await client
    .from('medicine_catalog')
    .delete()
    .eq('id', id);
  if (error) {
    if (error.code === '23503') {
      throw new Error(
        'This medicine has saved batch, purchase, or stock history records so it cannot be permanently erased. Use "Remove from Stock" instead to hide it safely.'
      );
    }
    throw error;
  }
}
