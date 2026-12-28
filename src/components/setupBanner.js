import { icon } from '../utils/icons.js';
import { missingSupabaseVars } from '../config/supabase.js';
import { escapeHtml } from '../utils/format.js';

export function renderSupabaseSetupNotice(compact = false) {
  const missingText = missingSupabaseVars.length
    ? missingSupabaseVars.map((v) => `<code>${escapeHtml(v)}</code>`).join(' and ')
    : '<code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code>';

  if (compact) {
    return `
      <div class="notice-banner notice-amber" role="status">
        ${icon('alertTriangle', 18)}
        <div>
          <strong>Missing in this build:</strong> ${missingText}. Add them in Vercel &rarr; Settings &rarr; Environment Variables (Production), then click <strong>Redeploy</strong>.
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
          Missing in this build: ${missingText}. No placeholder licence or medicine data is displayed on this website.
        </p>
        <ol style="margin:0;padding-left:18px;font-size:13px;line-height:1.7;">
          <li>Run <code>supabase/schema.sql</code> in your Supabase SQL Editor.</li>
          <li>Disable public sign-ups in Supabase Authentication and add your owner email &amp; password.</li>
          <li>Insert your owner user UID into <code>public.user_profiles</code>.</li>
          <li>Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> in Vercel &rarr; Settings &rarr; Environment Variables (check <strong>Production</strong>), then <strong>Redeploy</strong>.</li>
        </ol>
      </div>
    </div>
  `;
}
