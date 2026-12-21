/* Canopy — Supabase connection.
   Paste your project's URL and anon (public) key from Supabase → Project Settings → API.
   The anon key is meant to be public: row level security in supabase/schema.sql protects the data.
   Leave both empty to run the prototype on built-in demo data. */
window.CANOPY_CONFIG = {
  supabaseUrl: '',
  supabaseAnonKey: '',
  // Institution sign-in providers you have enabled in Supabase → Authentication → Providers.
  // Supported here: 'google', 'azure' (Microsoft). Leave empty to hide the buttons.
  oauthProviders: [],
  // Address of the Canopy analysis service (server/app.py), e.g. https://<user>-canopy-analysis.hf.space
  // Empty: uses http://localhost:7860 when the site itself runs on localhost, otherwise analysis is off.
  analysisUrl: 'https://confident-institutes-draw-reliable.trycloudflare.com',
};
