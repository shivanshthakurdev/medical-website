import { createClient } from '@supabase/supabase-js';

export const APP_CONFIG = {
  supabaseUrl: (import.meta.env.VITE_SUPABASE_URL || '').trim(),
  supabasePublishableKey: (
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    import.meta.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim(),
  platformName: (import.meta.env.VITE_PLATFORM_NAME || 'Medical Store Manager').trim(),
  supportEmail: (import.meta.env.VITE_SUPPORT_EMAIL || '').trim(),
};

function looksLikePlaceholder(value) {
  if (!value) return true;
  return (
    value.includes('your-project-ref') ||
    value.includes('your-supabase-publishable') ||
    value.startsWith('MY_')
  );
}

export const missingSupabaseVars = [];
if (!APP_CONFIG.supabaseUrl || looksLikePlaceholder(APP_CONFIG.supabaseUrl) || !/^https?:\/\//i.test(APP_CONFIG.supabaseUrl)) {
  missingSupabaseVars.push('VITE_SUPABASE_URL');
}
if (!APP_CONFIG.supabasePublishableKey || looksLikePlaceholder(APP_CONFIG.supabasePublishableKey)) {
  missingSupabaseVars.push('VITE_SUPABASE_PUBLISHABLE_KEY');
}

export const isSupabaseConfigured = missingSupabaseVars.length === 0;

export const supabase = isSupabaseConfigured
  ? createClient(APP_CONFIG.supabaseUrl, APP_CONFIG.supabasePublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export function requireSupabase() {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to your environment variables.'
    );
  }
  return supabase;
}
