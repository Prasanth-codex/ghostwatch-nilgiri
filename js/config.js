/* GhostWatch AI — Supabase connection.
   Paste your project's URL and publishable (public) key from Supabase → Project Settings → API.
   The publishable key is meant to be public: row level security in supabase/schema.sql protects the data.
   Leave both empty to run the prototype on built-in demo data. */
window.CANOPY_CONFIG = {
  supabaseUrl: 'https://trilnzscaaxvarmtihkc.supabase.co',
  supabaseAnonKey: 'sb_publishable_k7OaGxz6Xtc7nsfeiEsxfA_Ld_iYwCh',
  // Institution sign-in providers you have enabled in Supabase → Authentication → Providers.
  // Supported here: 'google', 'azure' (Microsoft). Leave empty to hide the buttons.
  oauthProviders: [],
  // Address of the Canopy analysis service (server/app.py), as printed by: modal deploy server/modal_app.py
  // Empty: uses http://localhost:7860 when the site itself runs on localhost, otherwise analysis is off.
  analysisUrl: 'https://prasanthgobi01--ghostwatch-analysis-web.us-east.modal.run',
};
