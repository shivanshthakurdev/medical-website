-- Non-destructive migration for existing databases
-- Safely applies schema additions without dropping tables or losing data.
-- Verify current tables before running:
-- SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;

-- Ensure singleton pharmacy_profile guard exists
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'pharmacy_profile') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'pharmacy_profile' AND column_name = 'singleton_key') THEN
      ALTER TABLE public.pharmacy_profile ADD COLUMN singleton_key boolean NOT NULL DEFAULT true;
      ALTER TABLE public.pharmacy_profile ADD CONSTRAINT chk_pharmacy_singleton CHECK (singleton_key = true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'pharmacy_profile' AND column_name = 'verification_status') THEN
      ALTER TABLE public.pharmacy_profile ADD COLUMN verification_status text NOT NULL DEFAULT 'owner_entered';
    END IF;
  END IF;
END $$;

-- Ensure Rule 63 retention-fee schedule columns exist on pharmacy_licenses
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'pharmacy_licenses') THEN
    ALTER TABLE public.pharmacy_licenses ADD COLUMN IF NOT EXISTS rule_63_applicable boolean NOT NULL DEFAULT true;
    ALTER TABLE public.pharmacy_licenses ADD COLUMN IF NOT EXISTS retention_fee_cycle_years integer NOT NULL DEFAULT 5;
    ALTER TABLE public.pharmacy_licenses ADD COLUMN IF NOT EXISTS last_retention_fee_paid_date date;
    ALTER TABLE public.pharmacy_licenses ADD COLUMN IF NOT EXISTS next_retention_fee_due_date date;
    ALTER TABLE public.pharmacy_licenses ADD COLUMN IF NOT EXISTS verification_status text NOT NULL DEFAULT 'owner_entered';
  END IF;
END $$;

-- Ensure schedule verification flags exist on medicine_catalog
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'medicine_catalog') THEN
    ALTER TABLE public.medicine_catalog ADD COLUMN IF NOT EXISTS schedule_verified boolean NOT NULL DEFAULT false;
    ALTER TABLE public.medicine_catalog ADD COLUMN IF NOT EXISTS schedule_verification_notes text;
  END IF;
END $$;
