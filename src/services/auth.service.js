import { isSupabaseConfigured, supabase, requireSupabase } from '../config/supabase.js';

export async function getSession() {
  if (!isSupabaseConfigured || !supabase) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error) return null;
  return data.session || null;
}

export async function getCurrentUserProfile() {
  if (!isSupabaseConfigured || !supabase) return null;
  const session = await getSession();
  if (!session?.user) return null;

  const { data, error } = await supabase
    .from('user_profiles')
    .select('id, full_name, email, phone, role, is_active')
    .eq('id', session.user.id)
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function signInOwner(email, password) {
  const client = requireSupabase();
  const { data, error } = await client.auth.signInWithPassword({
    email: String(email).trim(),
    password: String(password),
  });
  if (error) throw error;

  // Verify authorized owner profile row exists and is active
  const { data: profile, error: profileError } = await client
    .from('user_profiles')
    .select('id, full_name, email, role, is_active')
    .eq('id', data.user.id)
    .maybeSingle();

  if (profileError) {
    await client.auth.signOut();
    throw new Error(
      `Could not verify owner profile (${profileError.code || 'error'}): ${profileError.message}`
    );
  }

  if (!profile) {
    await client.auth.signOut();
    throw new Error(
      `No row found in public.user_profiles for signed-in user (${data.user.email}, UID: ${data.user.id}). Run the owner setup SQL in Supabase SQL Editor.`
    );
  }

  if (!profile.is_active) {
    await client.auth.signOut();
    throw new Error(
      `Your account (${data.user.email}) is marked inactive in public.user_profiles. Set is_active = true in Supabase.`
    );
  }

  return { session: data.session, profile };
}

export async function signOutOwner() {
  if (!isSupabaseConfigured || !supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function sendPasswordReset(email) {
  const client = requireSupabase();
  const redirectTo = `${window.location.origin}/admin`;
  const { error } = await client.auth.resetPasswordForEmail(String(email).trim(), {
    redirectTo,
  });
  if (error) throw error;
}

export function onAuthStateChange(callback) {
  if (!isSupabaseConfigured || !supabase) return () => {};
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    callback(event, session);
  });
  return () => data.subscription.unsubscribe();
}
