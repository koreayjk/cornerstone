// Supabase client for the Family Portal (project "cornerstone", created 2026-12-05; not loaded by any page yet).
// Both are public by design: every table is protected by Row Level Security
// (supabase/migrations). NEVER put the service-role key here or anywhere in this repo.
//
// Usage (step 4+):  const sb = await getSupabase();  const { data } = await sb.from('announcements').select();
window.CCA_SUPABASE = {
  url: 'https://ypownocwwezwgulhlyny.supabase.co',
  anonKey: 'sb_publishable_gpLAsFSsErIodS4CkKgqPQ_1nQk7tFL'   // publishable key (public by design)
};

let supabasePromise = null;
function getSupabase() {
  const { url, anonKey } = window.CCA_SUPABASE;
  if (!url || !anonKey) return Promise.reject(new Error('Supabase is not configured yet (js/supabase.js)'));
  // loaded on first use; version pinned
  if (!supabasePromise) {
    supabasePromise = import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm')
      .then(({ createClient }) => createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } }));
  }
  return supabasePromise;
}
