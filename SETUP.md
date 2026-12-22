# Connecting GhostWatch AI to Supabase

Until `js/config.js` has your project's details, Canopy runs on built-in demo data and nothing is saved.

## 1. Create the project
1. Sign in at https://supabase.com and create a project (region: **Mumbai (ap-south-1)** is closest to the Nilgiris).
2. Wait for it to finish provisioning.

## 2. Create the tables and load the Nilgiri data
1. Open **SQL Editor → New query**.
2. Paste the whole of `supabase/setup.sql` and press **Run**.
   - It creates the tables, access rules, storage buckets and the season's seed data.
   - Re-running it resets Canopy's tables, **including everyone's profiles**. Don't re-run it once real people use it.

## 3. Point the site at your project
1. **Project Settings → API**: copy the **Project URL** and the **anon public** key.
2. Put them in `js/config.js`:
   ```js
   supabaseUrl: 'https://abcd1234.supabase.co',
   supabaseAnonKey: 'eyJhbGciOi...',
   ```
   The anon key is designed to be public. Never put the `service_role` key in this file.

## 4. Auth settings
**Authentication → URL Configuration**
- Site URL: `https://canopy-nilgiri.vercel.app`
- Redirect URLs: add `https://canopy-nilgiri.vercel.app/**` and `http://localhost:5173/**`

**Authentication → Providers → Email**: leave on. Switch "Confirm email" off so people can use the site as soon as they sign up; leaving it on requires your own SMTP (below).

Supabase's built-in email sender is rate-limited (a few emails an hour) and meant for testing. Before inviting a team, add your own SMTP under **Authentication → Emails → SMTP settings**.

## 5. Manage accounts (optional)
New accounts work straight away. To make an account read-only, run in the SQL Editor:
```sql
update public.profiles set approved = false
where id = (select id from auth.users where email = 'someone@example.org');
```

## 6. Institution sign-in (optional)
1. **Authentication → Providers**: enable **Google** and/or **Azure** (Microsoft) with the client ID and secret from Google Cloud / Azure.
2. In `js/config.js` set `oauthProviders: ['google']`, `['azure']` or both.

People who sign in this way start as students.

## What each role can do
| | Read | Mark noise / unknown, vote on range flags, propose cluster names, upload | Notes | Confirm cluster names |
|---|---|---|---|---|
| Read-only (`approved = false`) | yes, sensitive species hidden | — | — | — |
| Student | yes, sensitive species hidden | — | yes | — |
| Field researcher, forest department | yes | yes | yes | — |
| Taxonomist | yes | yes | yes | yes |
| Coordinator | yes | yes | yes | yes |

These rules are enforced by the database (row level security), not just the page.

## Regenerating the seed
`supabase/setup.sql` is built from `supabase/schema.sql` and `js/data.js`:
```
node scripts/build-seed.mjs
```
