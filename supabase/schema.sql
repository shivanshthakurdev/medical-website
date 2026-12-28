-- =============================================================================
-- SINGLE RETAIL MEDICAL STORE WEBSITE & DIGITAL INVENTORY SYSTEM (UTTAR PRADESH)
-- Complete PostgreSQL Schema, RLS Policies, Public Views, Triggers & RPCs
-- Execute in Supabase SQL Editor. Idempotent & Non-Destructive.
-- =============================================================================

-- Required extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- UTILITY: Updated-at trigger & Immutable log guard
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Records in % are immutable and cannot be modified or deleted.', TG_TABLE_NAME;
END;
$$;

-- -----------------------------------------------------------------------------
-- 1. USER PROFILES (Owner / Authorized Staff linked to auth.users)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL CHECK (char_length(trim(full_name)) > 0),
  email text NOT NULL UNIQUE,
  phone text,
  role text NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'pharmacist', 'staff')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_user_profiles_updated_at ON public.user_profiles;
CREATE TRIGGER trg_user_profiles_updated_at
  BEFORE UPDATE ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Helper function: checks if caller is an active authorized owner/staff
CREATE OR REPLACE FUNCTION public.is_authorized_owner()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles up
    WHERE up.id = auth.uid()
      AND up.is_active = true
      AND up.role IN ('owner', 'pharmacist', 'staff')
  );
$$;

REVOKE ALL ON FUNCTION public.is_authorized_owner() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_authorized_owner() TO authenticated;

CREATE OR REPLACE FUNCTION public.is_store_owner()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles up
    WHERE up.id = auth.uid()
      AND up.is_active = true
      AND up.role = 'owner'
  );
$$;

REVOKE ALL ON FUNCTION public.is_store_owner() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_store_owner() TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. PHARMACY PROFILE (Strictly ONE retail medical store via singleton_key)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pharmacy_profile (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  singleton_key boolean NOT NULL DEFAULT true UNIQUE CHECK (singleton_key = true),
  pharmacy_name text NOT NULL CHECK (char_length(trim(pharmacy_name)) > 0),
  tagline text,
  welcome_message text,
  logo_url text,
  store_photo_urls text[] NOT NULL DEFAULT '{}',
  address_line1 text NOT NULL DEFAULT '',
  address_line2 text,
  locality text,
  district text NOT NULL DEFAULT '',
  state text NOT NULL DEFAULT 'Uttar Pradesh',
  pin_code text CHECK (pin_code IS NULL OR pin_code = '' OR pin_code ~ '^[1-9][0-9]{5}$'),
  contact_phone text,
  whatsapp_number text,
  contact_email text,
  opening_hours text,
  google_maps_url text,
  website_url text,
  public_disclosure_enabled boolean NOT NULL DEFAULT true,
  verification_status text NOT NULL DEFAULT 'owner_entered' CHECK (verification_status IN ('owner_entered', 'officially_verified')),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_pharmacy_profile_updated_at ON public.pharmacy_profile;
CREATE TRIGGER trg_pharmacy_profile_updated_at
  BEFORE UPDATE ON public.pharmacy_profile
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. PHARMACY LICENSES (Form 20, Form 21, etc. + Rule 63 5-year retention fee)
--    No automatic annual expiry date invented.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pharmacy_licenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  license_type text NOT NULL CHECK (char_length(trim(license_type)) > 0),
  license_number text NOT NULL UNIQUE CHECK (char_length(trim(license_number)) > 0),
  license_holder_name text NOT NULL CHECK (char_length(trim(license_holder_name)) > 0),
  licensed_premises_address text NOT NULL DEFAULT '',
  district text,
  state text NOT NULL DEFAULT 'Uttar Pradesh',
  pin_code text CHECK (pin_code IS NULL OR pin_code = '' OR pin_code ~ '^[1-9][0-9]{5}$'),
  issue_date date,
  license_status text NOT NULL DEFAULT 'Active' CHECK (license_status IN ('Active', 'Pending Verification', 'Retention Fee Due', 'Suspended', 'Cancelled', 'Surrendered')),
  -- Rule 63 five-year licence retention-fee schedule (no automatic annual expiry)
  rule_63_applicable boolean NOT NULL DEFAULT true,
  retention_fee_cycle_years integer NOT NULL DEFAULT 5 CHECK (retention_fee_cycle_years > 0),
  last_retention_fee_paid_date date,
  next_retention_fee_due_date date,
  issuing_authority text,
  verification_status text NOT NULL DEFAULT 'owner_entered' CHECK (verification_status IN ('owner_entered', 'officially_verified')),
  verification_notes text,
  approved_for_public_display boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pharmacy_licenses_public ON public.pharmacy_licenses(approved_for_public_display);

DROP TRIGGER IF EXISTS trg_pharmacy_licenses_updated_at ON public.pharmacy_licenses;
CREATE TRIGGER trg_pharmacy_licenses_updated_at
  BEFORE UPDATE ON public.pharmacy_licenses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. REGISTERED PHARMACISTS (Distinct from Owner / Licence Holder)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pharmacists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL CHECK (char_length(trim(full_name)) > 0),
  registration_number text NOT NULL UNIQUE CHECK (char_length(trim(registration_number)) > 0),
  state_council text NOT NULL DEFAULT 'Uttar Pradesh Pharmacy Council',
  qualification text,
  contact_phone text,
  photo_url text,
  appointment_date date,
  registration_valid_upto date,
  is_primary_appointed boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  verification_status text NOT NULL DEFAULT 'owner_entered' CHECK (verification_status IN ('owner_entered', 'officially_verified')),
  approved_for_public_display boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_pharmacists_updated_at ON public.pharmacists;
CREATE TRIGGER trg_pharmacists_updated_at
  BEFORE UPDATE ON public.pharmacists
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. MEDICINE CATALOG (Master records; no auto drug schedule assignment)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.medicine_catalog (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  medicine_name text NOT NULL CHECK (char_length(trim(medicine_name)) > 0),
  generic_name text,
  salt_composition text NOT NULL CHECK (char_length(trim(salt_composition)) > 0),
  strength text,
  dosage_form text NOT NULL DEFAULT 'Tablet',
  pack_size text,
  quantity_unit text NOT NULL DEFAULT 'strips' CHECK (quantity_unit IN ('strips', 'tablets', 'capsules', 'bottles', 'vials', 'injections', 'tubes', 'sachets', 'packs', 'boxes', 'units', 'jars', 'drops')),
  manufacturer text,
  category text,
  -- Must be manually verified before setting; never auto-classified
  drug_schedule text CHECK (drug_schedule IS NULL OR drug_schedule IN ('Not Verified', 'OTC / Non-Rx', 'Schedule G', 'Schedule H', 'Schedule H1', 'Schedule X', 'Other')),
  schedule_verified boolean NOT NULL DEFAULT false,
  schedule_verification_notes text,
  min_stock_qty numeric(12,2) NOT NULL DEFAULT 5 CHECK (min_stock_qty >= 0),
  is_archived boolean NOT NULL DEFAULT false,
  public_visible boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_medicine_catalog_name ON public.medicine_catalog(lower(medicine_name));
CREATE INDEX IF NOT EXISTS idx_medicine_catalog_salt ON public.medicine_catalog(lower(salt_composition));
CREATE INDEX IF NOT EXISTS idx_medicine_catalog_active ON public.medicine_catalog(is_archived, public_visible);

DROP TRIGGER IF EXISTS trg_medicine_catalog_updated_at ON public.medicine_catalog;
CREATE TRIGGER trg_medicine_catalog_updated_at
  BEFORE UPDATE ON public.medicine_catalog
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. SUPPLIERS (Strictly Private)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_name text NOT NULL CHECK (char_length(trim(supplier_name)) > 0),
  address text,
  contact_number text,
  email text,
  drug_license_number text,
  gst_number text,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_suppliers_name ON public.suppliers(lower(supplier_name));

DROP TRIGGER IF EXISTS trg_suppliers_updated_at ON public.suppliers;
CREATE TRIGGER trg_suppliers_updated_at
  BEFORE UPDATE ON public.suppliers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 7. PRODUCT BATCHES (Batch-wise Inventory, MRP & Expiry; strictly private)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  medicine_id uuid NOT NULL REFERENCES public.medicine_catalog(id) ON DELETE RESTRICT,
  supplier_id uuid REFERENCES public.suppliers(id) ON DELETE SET NULL,
  batch_number text NOT NULL CHECK (char_length(trim(batch_number)) > 0),
  pack_size text,
  quantity_unit text NOT NULL DEFAULT 'strips',
  manufacturer text,
  manufacturing_date date,
  expiry_date date NOT NULL,
  mrp numeric(12,2) NOT NULL CHECK (mrp > 0),
  mrp_verified_date date,
  mrp_source text,
  purchase_price numeric(12,2) CHECK (purchase_price IS NULL OR purchase_price >= 0),
  initial_qty numeric(12,2) NOT NULL DEFAULT 0 CHECK (initial_qty >= 0),
  available_qty numeric(12,2) NOT NULL DEFAULT 0 CHECK (available_qty >= 0),
  damaged_qty numeric(12,2) NOT NULL DEFAULT 0 CHECK (damaged_qty >= 0),
  expired_qty numeric(12,2) NOT NULL DEFAULT 0 CHECK (expired_qty >= 0),
  returned_qty numeric(12,2) NOT NULL DEFAULT 0 CHECK (returned_qty >= 0),
  is_saleable boolean NOT NULL DEFAULT true,
  is_archived boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_medicine_batch_mrp UNIQUE (medicine_id, batch_number, mrp),
  CONSTRAINT chk_mfg_before_expiry CHECK (manufacturing_date IS NULL OR manufacturing_date <= expiry_date)
);

CREATE INDEX IF NOT EXISTS idx_product_batches_medicine ON public.product_batches(medicine_id);
CREATE INDEX IF NOT EXISTS idx_product_batches_expiry ON public.product_batches(expiry_date);
CREATE INDEX IF NOT EXISTS idx_product_batches_saleable ON public.product_batches(is_saleable, is_archived, expiry_date);

DROP TRIGGER IF EXISTS trg_product_batches_updated_at ON public.product_batches;
CREATE TRIGGER trg_product_batches_updated_at
  BEFORE UPDATE ON public.product_batches
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 8. PURCHASE INVOICES (Strictly Private)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.purchase_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  invoice_number text NOT NULL CHECK (char_length(trim(invoice_number)) > 0),
  purchase_date date NOT NULL,
  total_amount numeric(14,2) CHECK (total_amount IS NULL OR total_amount >= 0),
  invoice_file_path text,
  invoice_file_mime text,
  notes text,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_supplier_invoice UNIQUE (supplier_id, invoice_number)
);

CREATE INDEX IF NOT EXISTS idx_purchase_invoices_date ON public.purchase_invoices(purchase_date DESC);

DROP TRIGGER IF EXISTS trg_purchase_invoices_updated_at ON public.purchase_invoices;
CREATE TRIGGER trg_purchase_invoices_updated_at
  BEFORE UPDATE ON public.purchase_invoices
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 9. PURCHASE INVOICE ITEMS (Strictly Private)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.purchase_invoice_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.purchase_invoices(id) ON DELETE CASCADE,
  medicine_id uuid NOT NULL REFERENCES public.medicine_catalog(id) ON DELETE RESTRICT,
  batch_id uuid REFERENCES public.product_batches(id) ON DELETE SET NULL,
  medicine_name_snapshot text NOT NULL,
  manufacturer text,
  batch_number text NOT NULL,
  expiry_date date NOT NULL,
  quantity numeric(12,2) NOT NULL CHECK (quantity > 0),
  quantity_unit text NOT NULL DEFAULT 'strips',
  purchase_price numeric(12,2) CHECK (purchase_price IS NULL OR purchase_price >= 0),
  mrp numeric(12,2) NOT NULL CHECK (mrp > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_purchase_items_invoice ON public.purchase_invoice_items(invoice_id);
CREATE INDEX IF NOT EXISTS idx_purchase_items_medicine ON public.purchase_invoice_items(medicine_id);

-- -----------------------------------------------------------------------------
-- 10. STOCK MOVEMENTS (Append-Only Audit Ledger; Strictly Private)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  medicine_id uuid NOT NULL REFERENCES public.medicine_catalog(id) ON DELETE RESTRICT,
  batch_id uuid NOT NULL REFERENCES public.product_batches(id) ON DELETE RESTRICT,
  movement_type text NOT NULL CHECK (movement_type IN (
    'receive_stock',
    'quantity_update',
    'sale_deduction',
    'adjustment',
    'damaged',
    'expired',
    'supplier_return'
  )),
  quantity_change numeric(12,2) NOT NULL,
  previous_qty numeric(12,2) NOT NULL CHECK (previous_qty >= 0),
  new_qty numeric(12,2) NOT NULL CHECK (new_qty >= 0),
  unit_mrp numeric(12,2),
  reference_invoice_id uuid REFERENCES public.purchase_invoices(id) ON DELETE SET NULL,
  reason text,
  performed_by uuid NOT NULL REFERENCES auth.users(id),
  performed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_medicine ON public.stock_movements(medicine_id, performed_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_batch ON public.stock_movements(batch_id, performed_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_time ON public.stock_movements(performed_at DESC);

DROP TRIGGER IF EXISTS trg_stock_movements_immutable ON public.stock_movements;
CREATE TRIGGER trg_stock_movements_immutable
  BEFORE UPDATE OR DELETE ON public.stock_movements
  FOR EACH ROW EXECUTE FUNCTION public.prevent_mutation();

-- -----------------------------------------------------------------------------
-- 11. WEEKLY STOCK PUBLICATIONS (Snapshot header)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.weekly_stock_publications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  published_at timestamptz NOT NULL DEFAULT now(),
  published_by uuid NOT NULL REFERENCES auth.users(id),
  total_products integer NOT NULL DEFAULT 0 CHECK (total_products >= 0),
  available_products integer NOT NULL DEFAULT 0 CHECK (available_products >= 0),
  notes text,
  is_current boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_weekly_pub_current ON public.weekly_stock_publications(is_current, published_at DESC);

-- -----------------------------------------------------------------------------
-- 12. WEEKLY STOCK PUBLICATION ITEMS (Public Snapshot — NO batch/supplier/cost)
--     Grouped by (medicine_id, pack_size, mrp) so different MRPs remain separate.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.weekly_stock_publication_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publication_id uuid NOT NULL REFERENCES public.weekly_stock_publications(id) ON DELETE CASCADE,
  medicine_id uuid NOT NULL REFERENCES public.medicine_catalog(id) ON DELETE CASCADE,
  medicine_name text NOT NULL,
  salt_composition text NOT NULL,
  strength text,
  dosage_form text,
  pack_size text,
  quantity_unit text NOT NULL,
  available_qty numeric(12,2) NOT NULL CHECK (available_qty >= 0),
  mrp numeric(12,2) NOT NULL CHECK (mrp > 0),
  availability_status text NOT NULL CHECK (availability_status IN ('Available', 'Unavailable')),
  stock_updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pub_items_publication ON public.weekly_stock_publication_items(publication_id);
CREATE INDEX IF NOT EXISTS idx_pub_items_name ON public.weekly_stock_publication_items(lower(medicine_name));

-- -----------------------------------------------------------------------------
-- 13. PRESCRIPTION RECORDS (Strictly Private — 3-year retention support)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.prescription_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supply_date date NOT NULL,
  patient_name text NOT NULL CHECK (char_length(trim(patient_name)) > 0),
  patient_age text,
  patient_address text,
  prescriber_name text NOT NULL CHECK (char_length(trim(prescriber_name)) > 0),
  prescriber_reg_no text,
  prescriber_address text,
  medicine_summary text NOT NULL,
  quantity_supplied text NOT NULL,
  batch_reference text,
  prescription_file_path text,
  dispensed_by uuid REFERENCES auth.users(id),
  retention_until date NOT NULL DEFAULT (current_date + interval '3 years')::date,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prescription_records_date ON public.prescription_records(supply_date DESC);

DROP TRIGGER IF EXISTS trg_prescription_records_updated_at ON public.prescription_records;
CREATE TRIGGER trg_prescription_records_updated_at
  BEFORE UPDATE ON public.prescription_records
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 14. SCHEDULE H1 REGISTER (Strictly Private — 3-year retention support)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.schedule_h1_register (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supply_date date NOT NULL,
  prescriber_name text NOT NULL CHECK (char_length(trim(prescriber_name)) > 0),
  prescriber_address text NOT NULL CHECK (char_length(trim(prescriber_address)) > 0),
  patient_name text NOT NULL CHECK (char_length(trim(patient_name)) > 0),
  drug_name text NOT NULL CHECK (char_length(trim(drug_name)) > 0),
  quantity_supplied numeric(12,2) NOT NULL CHECK (quantity_supplied > 0),
  quantity_unit text NOT NULL DEFAULT 'strips',
  batch_number text,
  expiry_date date,
  prescription_record_id uuid REFERENCES public.prescription_records(id) ON DELETE SET NULL,
  retention_until date NOT NULL DEFAULT (current_date + interval '3 years')::date,
  recorded_by uuid REFERENCES auth.users(id),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_schedule_h1_date ON public.schedule_h1_register(supply_date DESC);

-- -----------------------------------------------------------------------------
-- 15. AUDIT LOGS (Immutable; Strictly Private)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES auth.users(id),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  before_state jsonb,
  after_state jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs(created_at DESC);

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_mutation();

-- -----------------------------------------------------------------------------
-- ATOMIC RPC FUNCTIONS
-- -----------------------------------------------------------------------------

-- Record stock movement & update batch safely (prevents negative stock)
CREATE OR REPLACE FUNCTION public.record_stock_movement(
  p_batch_id uuid,
  p_movement_type text,
  p_quantity_change numeric,
  p_reason text DEFAULT NULL,
  p_set_exact_qty boolean DEFAULT false,
  p_exact_qty numeric DEFAULT NULL
)
RETURNS public.product_batches
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_batch public.product_batches;
  v_prev_qty numeric(12,2);
  v_new_qty numeric(12,2);
  v_delta numeric(12,2);
BEGIN
  IF NOT public.is_authorized_owner() THEN
    RAISE EXCEPTION 'Unauthorized: owner sign-in required.';
  END IF;

  IF p_movement_type NOT IN ('receive_stock','quantity_update','sale_deduction','adjustment','damaged','expired','supplier_return') THEN
    RAISE EXCEPTION 'Invalid movement type: %', p_movement_type;
  END IF;

  SELECT * INTO v_batch
  FROM public.product_batches
  WHERE id = p_batch_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Batch not found.';
  END IF;

  v_prev_qty := v_batch.available_qty;

  IF p_set_exact_qty THEN
    IF p_exact_qty IS NULL OR p_exact_qty < 0 THEN
      RAISE EXCEPTION 'Stock quantity cannot be negative.';
    END IF;
    v_new_qty := p_exact_qty;
    v_delta := v_new_qty - v_prev_qty;
  ELSE
    v_delta := COALESCE(p_quantity_change, 0);
    v_new_qty := v_prev_qty + v_delta;
    IF v_new_qty < 0 THEN
      RAISE EXCEPTION 'Insufficient stock: cannot reduce below zero (current: %, change: %).', v_prev_qty, v_delta;
    END IF;
  END IF;

  UPDATE public.product_batches
  SET
    available_qty = v_new_qty,
    damaged_qty = CASE WHEN p_movement_type = 'damaged' AND v_delta < 0 THEN damaged_qty + abs(v_delta) ELSE damaged_qty END,
    expired_qty = CASE WHEN p_movement_type = 'expired' AND v_delta < 0 THEN expired_qty + abs(v_delta) ELSE expired_qty END,
    returned_qty = CASE WHEN p_movement_type = 'supplier_return' AND v_delta < 0 THEN returned_qty + abs(v_delta) ELSE returned_qty END,
    initial_qty = CASE WHEN p_movement_type = 'receive_stock' AND v_delta > 0 THEN initial_qty + v_delta ELSE initial_qty END,
    updated_at = now()
  WHERE id = p_batch_id
  RETURNING * INTO v_batch;

  INSERT INTO public.stock_movements (
    medicine_id, batch_id, movement_type, quantity_change,
    previous_qty, new_qty, unit_mrp, reason, performed_by
  ) VALUES (
    v_batch.medicine_id, v_batch.id, p_movement_type, v_delta,
    v_prev_qty, v_new_qty, v_batch.mrp, p_reason, auth.uid()
  );

  INSERT INTO public.audit_logs (
    actor_id, action, entity_type, entity_id, before_state, after_state
  ) VALUES (
    auth.uid(), p_movement_type, 'product_batches', v_batch.id::text,
    jsonb_build_object('available_qty', v_prev_qty),
    jsonb_build_object('available_qty', v_new_qty, 'reason', p_reason)
  );

  RETURN v_batch;
END;
$$;

REVOKE ALL ON FUNCTION public.record_stock_movement(uuid, text, numeric, text, boolean, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_stock_movement(uuid, text, numeric, text, boolean, numeric) TO authenticated;

-- Publish weekly public stock snapshot (groups by medicine + pack_size + MRP; NEVER averages MRP)
CREATE OR REPLACE FUNCTION public.publish_weekly_stock(p_notes text DEFAULT NULL)
RETURNS public.weekly_stock_publications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pub public.weekly_stock_publications;
  v_total integer := 0;
  v_avail integer := 0;
BEGIN
  IF NOT public.is_authorized_owner() THEN
    RAISE EXCEPTION 'Unauthorized: owner sign-in required.';
  END IF;

  -- Mark previous snapshot as non-current
  UPDATE public.weekly_stock_publications SET is_current = false WHERE is_current = true;

  INSERT INTO public.weekly_stock_publications (published_by, notes, is_current, published_at)
  VALUES (auth.uid(), p_notes, true, now())
  RETURNING * INTO v_pub;

  -- Insert grouped active non-expired saleable batches (distinct MRP per medicine creates separate rows)
  INSERT INTO public.weekly_stock_publication_items (
    publication_id, medicine_id, medicine_name, salt_composition,
    strength, dosage_form, pack_size, quantity_unit,
    available_qty, mrp, availability_status, stock_updated_at
  )
  SELECT
    v_pub.id,
    mc.id,
    mc.medicine_name,
    mc.salt_composition,
    mc.strength,
    mc.dosage_form,
    COALESCE(NULLIF(trim(pb.pack_size), ''), mc.pack_size),
    COALESCE(NULLIF(trim(pb.quantity_unit), ''), mc.quantity_unit),
    SUM(CASE WHEN pb.is_saleable AND NOT pb.is_archived AND pb.expiry_date >= current_date THEN pb.available_qty ELSE 0 END) AS avail_qty,
    pb.mrp,
    CASE
      WHEN SUM(CASE WHEN pb.is_saleable AND NOT pb.is_archived AND pb.expiry_date >= current_date THEN pb.available_qty ELSE 0 END) > 0
      THEN 'Available'
      ELSE 'Unavailable'
    END,
    MAX(pb.updated_at)
  FROM public.medicine_catalog mc
  INNER JOIN public.product_batches pb ON pb.medicine_id = mc.id
  WHERE mc.is_archived = false
    AND mc.public_visible = true
    AND pb.is_archived = false
  GROUP BY
    mc.id, mc.medicine_name, mc.salt_composition, mc.strength, mc.dosage_form,
    COALESCE(NULLIF(trim(pb.pack_size), ''), mc.pack_size),
    COALESCE(NULLIF(trim(pb.quantity_unit), ''), mc.quantity_unit),
    pb.mrp
  HAVING SUM(CASE WHEN pb.is_saleable AND NOT pb.is_archived AND pb.expiry_date >= current_date THEN pb.available_qty ELSE 0 END) > 0
     OR bool_or(pb.updated_at >= now() - interval '90 days');

  SELECT
    COUNT(*)::integer,
    COUNT(*) FILTER (WHERE availability_status = 'Available')::integer
  INTO v_total, v_avail
  FROM public.weekly_stock_publication_items
  WHERE publication_id = v_pub.id;

  UPDATE public.weekly_stock_publications
  SET total_products = v_total, available_products = v_avail
  WHERE id = v_pub.id
  RETURNING * INTO v_pub;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, after_state)
  VALUES (
    auth.uid(), 'publish_weekly_stock', 'weekly_stock_publications', v_pub.id::text,
    jsonb_build_object('total_products', v_total, 'available_products', v_avail, 'notes', p_notes)
  );

  RETURN v_pub;
END;
$$;

REVOKE ALL ON FUNCTION public.publish_weekly_stock(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.publish_weekly_stock(text) TO authenticated;

-- -----------------------------------------------------------------------------
-- ENABLE ROW LEVEL SECURITY ON ALL TABLES
-- -----------------------------------------------------------------------------
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pharmacy_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pharmacy_licenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pharmacists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicine_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weekly_stock_publications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weekly_stock_publication_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prescription_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_h1_register ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Revoke direct anonymous access to ALL private base tables
REVOKE ALL ON public.user_profiles FROM anon;
REVOKE ALL ON public.pharmacy_profile FROM anon;
REVOKE ALL ON public.pharmacy_licenses FROM anon;
REVOKE ALL ON public.pharmacists FROM anon;
REVOKE ALL ON public.medicine_catalog FROM anon;
REVOKE ALL ON public.suppliers FROM anon;
REVOKE ALL ON public.product_batches FROM anon;
REVOKE ALL ON public.purchase_invoices FROM anon;
REVOKE ALL ON public.purchase_invoice_items FROM anon;
REVOKE ALL ON public.stock_movements FROM anon;
REVOKE ALL ON public.weekly_stock_publications FROM anon;
REVOKE ALL ON public.weekly_stock_publication_items FROM anon;
REVOKE ALL ON public.prescription_records FROM anon;
REVOKE ALL ON public.schedule_h1_register FROM anon;
REVOKE ALL ON public.audit_logs FROM anon;

-- Ensure authenticated role has table privileges (RLS policies enforce row access)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pharmacy_profile TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pharmacy_licenses TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pharmacists TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.medicine_catalog TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.suppliers TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_batches TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.purchase_invoices TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.purchase_invoice_items TO authenticated;
GRANT SELECT, INSERT ON public.stock_movements TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.weekly_stock_publications TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.weekly_stock_publication_items TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.prescription_records TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.schedule_h1_register TO authenticated;
GRANT SELECT, INSERT ON public.audit_logs TO authenticated;

-- Owner/authorized policies
DROP POLICY IF EXISTS user_profiles_self_or_owner ON public.user_profiles;
CREATE POLICY user_profiles_self_or_owner ON public.user_profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_store_owner());

DROP POLICY IF EXISTS user_profiles_owner_manage ON public.user_profiles;
CREATE POLICY user_profiles_owner_manage ON public.user_profiles
  FOR ALL TO authenticated
  USING (public.is_store_owner())
  WITH CHECK (public.is_store_owner());

DROP POLICY IF EXISTS pharmacy_profile_owner_all ON public.pharmacy_profile;
CREATE POLICY pharmacy_profile_owner_all ON public.pharmacy_profile
  FOR ALL TO authenticated
  USING (public.is_authorized_owner())
  WITH CHECK (public.is_authorized_owner());

DROP POLICY IF EXISTS pharmacy_licenses_owner_all ON public.pharmacy_licenses;
CREATE POLICY pharmacy_licenses_owner_all ON public.pharmacy_licenses
  FOR ALL TO authenticated
  USING (public.is_authorized_owner())
  WITH CHECK (public.is_authorized_owner());

DROP POLICY IF EXISTS pharmacists_owner_all ON public.pharmacists;
CREATE POLICY pharmacists_owner_all ON public.pharmacists
  FOR ALL TO authenticated
  USING (public.is_authorized_owner())
  WITH CHECK (public.is_authorized_owner());

DROP POLICY IF EXISTS medicine_catalog_owner_all ON public.medicine_catalog;
CREATE POLICY medicine_catalog_owner_all ON public.medicine_catalog
  FOR ALL TO authenticated
  USING (public.is_authorized_owner())
  WITH CHECK (public.is_authorized_owner());

DROP POLICY IF EXISTS suppliers_owner_all ON public.suppliers;
CREATE POLICY suppliers_owner_all ON public.suppliers
  FOR ALL TO authenticated
  USING (public.is_authorized_owner())
  WITH CHECK (public.is_authorized_owner());

DROP POLICY IF EXISTS product_batches_owner_all ON public.product_batches;
CREATE POLICY product_batches_owner_all ON public.product_batches
  FOR ALL TO authenticated
  USING (public.is_authorized_owner())
  WITH CHECK (public.is_authorized_owner());

DROP POLICY IF EXISTS purchase_invoices_owner_all ON public.purchase_invoices;
CREATE POLICY purchase_invoices_owner_all ON public.purchase_invoices
  FOR ALL TO authenticated
  USING (public.is_authorized_owner())
  WITH CHECK (public.is_authorized_owner());

DROP POLICY IF EXISTS purchase_invoice_items_owner_all ON public.purchase_invoice_items;
CREATE POLICY purchase_invoice_items_owner_all ON public.purchase_invoice_items
  FOR ALL TO authenticated
  USING (public.is_authorized_owner())
  WITH CHECK (public.is_authorized_owner());

DROP POLICY IF EXISTS stock_movements_owner_select ON public.stock_movements;
CREATE POLICY stock_movements_owner_select ON public.stock_movements
  FOR SELECT TO authenticated
  USING (public.is_authorized_owner());

DROP POLICY IF EXISTS stock_movements_owner_insert ON public.stock_movements;
CREATE POLICY stock_movements_owner_insert ON public.stock_movements
  FOR INSERT TO authenticated
  WITH CHECK (public.is_authorized_owner() AND performed_by = auth.uid());

DROP POLICY IF EXISTS weekly_pub_owner_all ON public.weekly_stock_publications;
CREATE POLICY weekly_pub_owner_all ON public.weekly_stock_publications
  FOR ALL TO authenticated
  USING (public.is_authorized_owner())
  WITH CHECK (public.is_authorized_owner());

DROP POLICY IF EXISTS weekly_pub_items_owner_all ON public.weekly_stock_publication_items;
CREATE POLICY weekly_pub_items_owner_all ON public.weekly_stock_publication_items
  FOR ALL TO authenticated
  USING (public.is_authorized_owner())
  WITH CHECK (public.is_authorized_owner());

DROP POLICY IF EXISTS prescription_records_owner_all ON public.prescription_records;
CREATE POLICY prescription_records_owner_all ON public.prescription_records
  FOR ALL TO authenticated
  USING (public.is_authorized_owner())
  WITH CHECK (public.is_authorized_owner());

DROP POLICY IF EXISTS schedule_h1_owner_all ON public.schedule_h1_register;
CREATE POLICY schedule_h1_owner_all ON public.schedule_h1_register
  FOR ALL TO authenticated
  USING (public.is_authorized_owner())
  WITH CHECK (public.is_authorized_owner());

DROP POLICY IF EXISTS audit_logs_owner_select ON public.audit_logs;
CREATE POLICY audit_logs_owner_select ON public.audit_logs
  FOR SELECT TO authenticated
  USING (public.is_store_owner());

DROP POLICY IF EXISTS audit_logs_owner_insert ON public.audit_logs;
CREATE POLICY audit_logs_owner_insert ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_authorized_owner() AND actor_id = auth.uid());

-- -----------------------------------------------------------------------------
-- PUBLIC READ-ONLY VIEWS (Safe Disclosure Only — No Private Data Exposed)
-- Note: Views run with owner privileges to expose only approved columns from
--       base tables without opening base tables to anonymous access.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.public_pharmacy_info AS
SELECT
  pharmacy_name,
  tagline,
  welcome_message,
  logo_url,
  store_photo_urls,
  address_line1,
  address_line2,
  locality,
  district,
  state,
  pin_code,
  contact_phone,
  whatsapp_number,
  contact_email,
  opening_hours,
  google_maps_url,
  website_url,
  verification_status,
  verified_at,
  updated_at
FROM public.pharmacy_profile
WHERE public_disclosure_enabled = true
LIMIT 1;

CREATE OR REPLACE VIEW public.public_pharmacy_licenses AS
SELECT
  id,
  license_type,
  license_number,
  license_holder_name,
  licensed_premises_address,
  district,
  state,
  pin_code,
  issue_date,
  license_status,
  rule_63_applicable,
  retention_fee_cycle_years,
  last_retention_fee_paid_date,
  next_retention_fee_due_date,
  issuing_authority,
  verification_status,
  updated_at
FROM public.pharmacy_licenses
WHERE approved_for_public_display = true
ORDER BY license_type ASC;

CREATE OR REPLACE VIEW public.public_pharmacists AS
SELECT
  id,
  full_name,
  registration_number,
  state_council,
  qualification,
  contact_phone,
  photo_url,
  appointment_date,
  is_primary_appointed,
  verification_status,
  updated_at
FROM public.pharmacists
WHERE is_active = true
  AND approved_for_public_display = true
ORDER BY is_primary_appointed DESC, full_name ASC;

CREATE OR REPLACE VIEW public.public_latest_publication AS
SELECT
  id,
  published_at,
  total_products,
  available_products,
  notes
FROM public.weekly_stock_publications
WHERE is_current = true
ORDER BY published_at DESC
LIMIT 1;

CREATE OR REPLACE VIEW public.public_medicine_stock AS
SELECT
  i.id,
  i.medicine_id,
  i.medicine_name,
  i.salt_composition,
  i.strength,
  i.dosage_form,
  i.pack_size,
  i.quantity_unit,
  i.available_qty,
  i.mrp,
  i.availability_status,
  i.stock_updated_at,
  p.published_at
FROM public.weekly_stock_publication_items i
INNER JOIN public.weekly_stock_publications p ON p.id = i.publication_id
WHERE p.is_current = true
ORDER BY lower(i.medicine_name) ASC, i.mrp ASC;

GRANT SELECT ON public.public_pharmacy_info TO anon, authenticated;
GRANT SELECT ON public.public_pharmacy_licenses TO anon, authenticated;
GRANT SELECT ON public.public_pharmacists TO anon, authenticated;
GRANT SELECT ON public.public_latest_publication TO anon, authenticated;
GRANT SELECT ON public.public_medicine_stock TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- SUPABASE STORAGE BUCKETS (Public images vs Private invoices/prescriptions)
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('pharmacy-public', 'pharmacy-public', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public)
VALUES ('pharmacy-private', 'pharmacy-private', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS public_images_read ON storage.objects;
CREATE POLICY public_images_read ON storage.objects
  FOR SELECT TO public
  USING (bucket_id = 'pharmacy-public');

DROP POLICY IF EXISTS public_images_owner_write ON storage.objects;
CREATE POLICY public_images_owner_write ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'pharmacy-public' AND public.is_authorized_owner())
  WITH CHECK (bucket_id = 'pharmacy-public' AND public.is_authorized_owner());

DROP POLICY IF EXISTS private_docs_owner_all ON storage.objects;
CREATE POLICY private_docs_owner_all ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'pharmacy-private' AND public.is_authorized_owner())
  WITH CHECK (bucket_id = 'pharmacy-private' AND public.is_authorized_owner());

-- =============================================================================
-- FIRST OWNER ACCOUNT SETUP (RUN AFTER CREATING USER IN SUPABASE AUTH)
-- 1. In Supabase Dashboard > Authentication > Settings: DISABLE "Enable sign ups"
-- 2. In Authentication > Users > Add User: create your owner email & password
-- 3. Copy the created User UID and run:
--    INSERT INTO public.user_profiles (id, full_name, email, role, is_active)
--    VALUES ('<AUTH_USER_UUID>', '<OWNER_FULL_NAME>', '<OWNER_EMAIL>', 'owner', true);
-- =============================================================================
