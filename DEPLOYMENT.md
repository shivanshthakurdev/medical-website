# Supabase, GitHub & Vercel Deployment Guide

## 1. Set Up Supabase Database
1. Create a new project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** and run the full contents of `supabase/schema.sql`.
   - This creates all 15 tables, Row Level Security (RLS), immutable audit triggers, atomic stock RPCs, public read-only disclosure views, and storage buckets (`pharmacy-public`, `pharmacy-private`).
   - For existing databases, inspect existing tables first and use `supabase/migrations/001_initial_schema.sql` instead of dropping tables.

## 2. Create First Owner Account (Disable Public Registration)
1. Go to **Authentication → Providers → Email** and ensure **Enable Sign Ups** is turned **OFF**.
2. Go to **Authentication → Users → Add User** and create the store owner's email & password.
3. Copy the newly created **User UID** and run in SQL Editor:
   ```sql
   INSERT INTO public.user_profiles (id, full_name, email, role, is_active)
   VALUES ('<AUTH_USER_UUID>', '<OWNER_FULL_NAME>', '<OWNER_EMAIL>', 'owner', true);
   ```

## 3. Environment Variables
Configure these exact variables in `.env` (local) and **Vercel → Project Settings → Environment Variables**:
- `VITE_SUPABASE_URL` — Project URL from Supabase Settings → API
- `VITE_SUPABASE_PUBLISHABLE_KEY` — Public `anon` / publishable key (never the `service_role` key)
- `VITE_PLATFORM_NAME` — e.g. `Medical Store Manager`
- `VITE_SUPPORT_EMAIL` — Your store support email

## 4. Deploy to Vercel via GitHub
1. Push this repository to a private or public GitHub repository.
2. In Vercel, click **Add New → Project** and import the GitHub repository.
3. Framework Preset: **Vite** · Build Command: `npm run build` · Output Directory: `dist`.
4. Add the 4 environment variables above and click **Deploy**.
5. Connect your custom domain under **Settings → Domains** (HTTPS is provisioned automatically).
6. `vercel.json` handles SPA routing for `/` and `/admin` plus Service Worker headers.

## 5. Android PWA Verification
1. Open `https://yourdomain.in/admin` in Chrome on Android.
2. Tap **Install App** (or Chrome menu → **Add to Home screen**).
3. Only public static assets are cached by `service-worker.js`; authenticated inventory and API calls always require a live connection.
