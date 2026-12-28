import { isSupabaseConfigured, APP_CONFIG } from '../config/supabase.js';
import { signInOwner, sendPasswordReset } from '../services/auth.service.js';
import { escapeHtml } from '../utils/format.js';
import { icon } from '../utils/icons.js';
import { navigate, showToast } from '../utils/ui.js';
import { renderSupabaseSetupNotice } from '../components/setupBanner.js';

export function renderLoginPage(root, { onSuccess }) {
  let resetMode = false;
  let errorMsg = '';
  let infoMsg = '';
  let submitting = false;

  function render() {
    root.innerHTML = `
      <div class="login-page">
        <div class="login-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
            <div style="display:flex;align-items:center;gap:10px;">
              <div class="sidebar-brand-mark">${icon('cross', 18)}</div>
              <span style="font-family:var(--font-display);font-weight:700;font-size:15px;">${escapeHtml(APP_CONFIG.platformName)}</span>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" id="login-back-home">Public Site</button>
          </div>

          <div class="login-header">
            <h1>${resetMode ? 'Reset Owner Password' : 'Owner Sign In'}</h1>
            <p>${
              resetMode
                ? 'Enter your registered owner email address to receive a password reset link.'
                : 'Sign in with your authorized pharmacy owner account to manage stock, batches, suppliers, and licence details.'
            }</p>
          </div>

          ${!isSupabaseConfigured ? renderSupabaseSetupNotice(true) : ''}

          ${
            errorMsg
              ? `<div class="notice-banner notice-red" style="margin:0;">${icon('alertCircle', 18)}<span>${escapeHtml(errorMsg)}</span></div>`
              : ''
          }
          ${
            infoMsg
              ? `<div class="notice-banner notice-green" style="margin:0;">${icon('checkCircle', 18)}<span>${escapeHtml(infoMsg)}</span></div>`
              : ''
          }

          <form id="owner-auth-form" class="form-grid" novalidate>
            <div class="field">
              <label for="auth-email">Email Address</label>
              <input id="auth-email" name="email" type="email" autocomplete="email" required placeholder="owner@pharmacy.in" ${!isSupabaseConfigured ? 'disabled' : ''} />
            </div>
            ${
              resetMode
                ? ''
                : `<div class="field">
                     <label for="auth-password">Password</label>
                     <input id="auth-password" name="password" type="password" autocomplete="current-password" required placeholder="Enter your password" ${!isSupabaseConfigured ? 'disabled' : ''} />
                   </div>`
            }
            <button type="submit" class="btn btn-primary btn-lg btn-block" ${submitting || !isSupabaseConfigured ? 'disabled' : ''}>
              ${submitting ? 'Please wait…' : resetMode ? 'Send Reset Link' : 'Sign In'}
            </button>
          </form>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:13px;">
            <button type="button" class="btn btn-ghost btn-sm" id="toggle-reset-mode" style="padding:0 6px;">
              ${resetMode ? 'Back to Sign In' : 'Forgot password?'}
            </button>
            <span style="color:var(--ink-muted);">Public signup disabled</span>
          </div>

          <div style="padding-top:12px;border-top:1px solid var(--border);font-size:12px;color:var(--ink-muted);line-height:1.55;">
            First-time owner accounts must be created inside Supabase Authentication &rarr; Users, and linked in <code>public.user_profiles</code> with role <code>owner</code>.
          </div>
        </div>
      </div>
    `;

    root.querySelector('#login-back-home')?.addEventListener('click', () => navigate('/'));
    root.querySelector('#toggle-reset-mode')?.addEventListener('click', () => {
      resetMode = !resetMode;
      errorMsg = '';
      infoMsg = '';
      render();
    });

    root.querySelector('#owner-auth-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      errorMsg = '';
      infoMsg = '';
      const form = new FormData(e.target);
      const email = String(form.get('email') || '').trim();
      const password = String(form.get('password') || '');

      if (!email) {
        errorMsg = 'Please enter your email address.';
        render();
        return;
      }

      submitting = true;
      render();

      try {
        if (resetMode) {
          await sendPasswordReset(email);
          infoMsg = 'If this email is registered, a password reset link has been sent.';
          submitting = false;
          render();
        } else {
          if (!password) {
            errorMsg = 'Please enter your password.';
            submitting = false;
            render();
            return;
          }
          const result = await signInOwner(email, password);
          showToast('Signed in successfully.', 'success');
          onSuccess(result);
        }
      } catch (err) {
        errorMsg = err.message || 'Authentication failed. Check your email and password.';
        submitting = false;
        render();
      }
    });
  }

  render();
}
