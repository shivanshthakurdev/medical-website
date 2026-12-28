import { icon } from '../utils/icons.js';

export function renderSupabaseSetupNotice(compact = false) {
  if (compact) {
    return `
      <div class="notice-banner notice-amber" role="status">
        ${icon('alertTriangle', 18)}
        <div>
          <strong>Database connection pending.</strong> Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> in your environment variables and execute <code>supabase/schema.sql</code> in the Supabase SQL Editor to load live pharmacy records.
        </div>
      </div>
    `;
  }

  return `
    <div class="notice-banner notice-blue" role="status">
      ${icon('shield', 20)}
      <div style="display:flex;flex-direction:column;gap:8px;width:100%;">
        <strong>Connect Supabase to Activate Live Pharmacy Records</strong>
        <p style="font-size:13px;line-height:1.55;">
          No placeholder or invented licence/medicine data is displayed on this website. To go live:
        </p>
        <ol style="margin:0;padding-left:18px;font-size:13px;line-height:1.7;">
          <li>Create a Supabase project and run <code>supabase/schema.sql</code> in the SQL Editor.</li>
          <li>In Supabase Authentication, disable public sign-ups and add your owner email &amp; password.</li>
          <li>Insert your owner user UID into <code>public.user_profiles</code>.</li>
          <li>Configure <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> in <code>.env</code> / Vercel Environment Variables.</li>
        </ol>
      </div>
    </div>
  `;
}
