import { isSupabaseConfigured, supabase, requireSupabase } from '../config/supabase.js';

/**
 * Public read-only disclosure fetches (queries public views ONLY — never private tables)
 */
export async function fetchPublicPharmacyBundle() {
  if (!isSupabaseConfigured || !supabase) {
    return { configured: false, profile: null, licenses: [], pharmacists: [], publication: null, stock: [] };
  }

  const [profileRes, licensesRes, pharmacistsRes, pubRes, stockRes] = await Promise.all([
    supabase.from('public_pharmacy_info').select('*').maybeSingle(),
    supabase.from('public_pharmacy_licenses').select('*'),
    supabase.from('public_pharmacists').select('*'),
    supabase.from('public_latest_publication').select('*').maybeSingle(),
    supabase.from('public_medicine_stock').select('*').order('medicine_name', { ascending: true }),
  ]);

  if (profileRes.error && profileRes.error.code !== 'PGRST116') throw profileRes.error;
  if (licensesRes.error) throw licensesRes.error;
  if (pharmacistsRes.error) throw pharmacistsRes.error;
  if (pubRes.error && pubRes.error.code !== 'PGRST116') throw pubRes.error;
  if (stockRes.error) throw stockRes.error;

  return {
    configured: true,
    profile: profileRes.data || null,
    licenses: licensesRes.data || [],
    pharmacists: pharmacistsRes.data || [],
    publication: pubRes.data || null,
    stock: stockRes.data || [],
  };
}

/**
 * Private owner CRUD for Pharmacy Profile (singleton row)
 */
export async function fetchOwnerPharmacyProfile() {
  const client = requireSupabase();
  const { data, error } = await client
    .from('pharmacy_profile')
    .select('*')
    .eq('singleton_key', true)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function savePharmacyProfile(payload) {
  const client = requireSupabase();
  const record = {
    singleton_key: true,
    pharmacy_name: payload.pharmacy_name,
    tagline: payload.tagline || null,
    welcome_message: payload.welcome_message || null,
    logo_url: payload.logo_url || null,
    store_photo_urls: Array.isArray(payload.store_photo_urls) ? payload.store_photo_urls : [],
    address_line1: payload.address_line1 || '',
    address_line2: payload.address_line2 || null,
    locality: payload.locality || null,
    district: payload.district || '',
    state: payload.state || 'Uttar Pradesh',
    pin_code: payload.pin_code || null,
    contact_phone: payload.contact_phone || null,
    whatsapp_number: payload.whatsapp_number || null,
    contact_email: payload.contact_email || null,
    opening_hours: payload.opening_hours || null,
    google_maps_url: payload.google_maps_url || null,
    website_url: payload.website_url || null,
    public_disclosure_enabled: payload.public_disclosure_enabled !== false,
    verification_status: payload.verification_status === 'officially_verified' ? 'officially_verified' : 'owner_entered',
  };

  if (payload.id) {
    const { data, error } = await client
      .from('pharmacy_profile')
      .update(record)
      .eq('id', payload.id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  const { data, error } = await client
    .from('pharmacy_profile')
    .upsert(record, { onConflict: 'singleton_key' })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function fetchOwnerLicenses() {
  const client = requireSupabase();
  const { data, error } = await client
    .from('pharmacy_licenses')
    .select('*')
    .order('license_type', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function saveLicense(payload) {
  const client = requireSupabase();
  const record = {
    license_type: payload.license_type,
    license_number: payload.license_number,
    license_holder_name: payload.license_holder_name,
    licensed_premises_address: payload.licensed_premises_address || '',
    district: payload.district || null,
    state: payload.state || 'Uttar Pradesh',
    pin_code: payload.pin_code || null,
    issue_date: payload.issue_date || null,
    license_status: payload.license_status || 'Active',
    rule_63_applicable: Boolean(payload.rule_63_applicable),
    retention_fee_cycle_years: Number(payload.retention_fee_cycle_years) || 5,
    last_retention_fee_paid_date: payload.last_retention_fee_paid_date || null,
    next_retention_fee_due_date: payload.next_retention_fee_due_date || null,
    issuing_authority: payload.issuing_authority || null,
    verification_status: payload.verification_status === 'officially_verified' ? 'officially_verified' : 'owner_entered',
    verification_notes: payload.verification_notes || null,
    approved_for_public_display: payload.approved_for_public_display !== false,
  };

  if (payload.id) {
    const { data, error } = await client
      .from('pharmacy_licenses')
      .update(record)
      .eq('id', payload.id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  const { data, error } = await client
    .from('pharmacy_licenses')
    .insert(record)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteLicense(id) {
  const client = requireSupabase();
  const { error } = await client.from('pharmacy_licenses').delete().eq('id', id);
  if (error) throw error;
}

export async function fetchOwnerPharmacists() {
  const client = requireSupabase();
  const { data, error } = await client
    .from('pharmacists')
    .select('*')
    .order('is_primary_appointed', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function savePharmacist(payload) {
  const client = requireSupabase();
  const record = {
    full_name: payload.full_name,
    registration_number: payload.registration_number,
    state_council: payload.state_council || 'Uttar Pradesh Pharmacy Council',
    qualification: payload.qualification || null,
    contact_phone: payload.contact_phone || null,
    photo_url: payload.photo_url || null,
    appointment_date: payload.appointment_date || null,
    registration_valid_upto: payload.registration_valid_upto || null,
    is_primary_appointed: Boolean(payload.is_primary_appointed),
    is_active: payload.is_active !== false,
    verification_status: payload.verification_status === 'officially_verified' ? 'officially_verified' : 'owner_entered',
    approved_for_public_display: payload.approved_for_public_display !== false,
  };

  if (payload.id) {
    const { data, error } = await client
      .from('pharmacists')
      .update(record)
      .eq('id', payload.id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  const { data, error } = await client
    .from('pharmacists')
    .insert(record)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deletePharmacist(id) {
  const client = requireSupabase();
  const { error } = await client.from('pharmacists').delete().eq('id', id);
  if (error) throw error;
}

export async function uploadPublicImage(file, folder = 'store') {
  const client = requireSupabase();
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await client.storage.from('pharmacy-public').upload(path, file, {
    cacheControl: '3600',
    upsert: false,
    contentType: file.type || 'image/jpeg',
  });
  if (error) throw error;
  const { data } = client.storage.from('pharmacy-public').getPublicUrl(path);
  return data.publicUrl;
}

export async function deletePublicImageByUrl(url) {
  if (!url) return;
  const marker = '/object/public/pharmacy-public/';
  const idx = String(url).indexOf(marker);
  if (idx === -1) return;
  const objectPath = decodeURIComponent(String(url).slice(idx + marker.length).split('?')[0]);
  if (!objectPath || objectPath.includes('..') || objectPath.startsWith('/')) return;
  const client = requireSupabase();
  // Best-effort storage cleanup; profile update still proceeds if file was already removed
  await client.storage.from('pharmacy-public').remove([objectPath]).catch(() => {});
}
