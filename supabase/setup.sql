-- Canopy: full setup. Paste this whole file into Supabase → SQL Editor → Run.

-- =============================================================================
-- GhostWatch AI — Supabase schema
-- Run once in Supabase → SQL Editor (or use setup.sql, which is this file plus seed data).
-- Safe to re-run: drops and recreates Canopy's own objects in the public schema.
-- =============================================================================

create extension if not exists postgis with schema extensions;

-- ---------- clean slate (Canopy objects only) ----------
drop table if exists public.uploads, public.status_changes, public.notes, public.range_flag_votes,
  public.queue_items, public.cluster_names, public.observations, public.clusters, public.frames,
  public.recordings, public.species, public.season_stats, public.profiles, public.sites cascade;
drop type if exists public.obs_status, public.review_status, public.user_role, public.obs_source cascade;
drop function if exists public.handle_new_user, public.my_role, public.is_approved, public.can_review, public.is_coordinator, public.hidden_observation, public.hidden_frame, public.hidden_recording, public.log_status_change, public.guard_observation_update, public.guard_profile_update cascade;

-- ---------- enums ----------
create type public.user_role as enum ('field', 'taxonomist', 'forest', 'student', 'coordinator');
create type public.obs_status as enum ('known', 'unknown', 'ambiguous', 'noise');
create type public.review_status as enum ('New', 'Under review', 'Confirmed', 'Dismissed');
create type public.obs_source as enum ('audio', 'image', 'both');

-- ---------- sites ----------
create table public.sites (
  id          text primary key,
  name        text not null,
  lat         double precision not null,
  lon         double precision not null,
  elev_m      integer not null,
  habitat     text,
  recorders   text[] not null default '{}',
  cams        text[] not null default '{}',
  geom        extensions.geography(point, 4326)
              generated always as (extensions.st_setsrid(extensions.st_makepoint(lon, lat), 4326)::extensions.geography) stored
);

-- ---------- people ----------
-- One row per auth user. Role is what they chose at sign-up. Accounts work straight away;
-- setting approved = false makes one read-only.
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  full_name    text not null default '',
  initials     text generated always as (
                 upper(left(split_part(full_name, ' ', 1), 1) || coalesce(nullif(left(split_part(full_name, ' ', 2), 1), ''), ''))
               ) stored,
  role         public.user_role not null default 'student',
  institution  text,
  region       text references public.sites (id),
  approved     boolean not null default true,
  agreed_data_sharing_at timestamptz,
  created_at   timestamptz not null default now()
);

-- ---------- reference ----------
create table public.species (
  id        text primary key,
  common    text not null,
  sci       text not null,
  sil       text not null default 'bird',      -- silhouette key used by the UI
  cluster   text,                               -- set when the "species" is an unknown cluster
  sensitive boolean not null default false      -- exact coordinates hidden from students
);

-- ---------- sensor data ----------
create table public.recordings (
  id          text primary key,
  site_id     text not null references public.sites (id),
  recorder    text not null,
  device      text,
  sample_rate text,
  started_at  timestamptz not null,
  duration_s  real not null,
  fmax_khz    real not null default 10,
  seed        integer,                          -- prototype spectrogram synthesis
  events      jsonb not null default '[]',      -- detected calls: t0,t1,f0,f1,species,status,conf
  noise       jsonb not null default '[]',      -- noise regions: kind,label,t0,t1,f0,f1
  audio_path  text,                             -- object in the 'recordings' storage bucket
  created_at  timestamptz not null default now()
);

create table public.frames (
  id          text primary key,
  site_id     text not null references public.sites (id),
  cam         text not null,
  taken_at    timestamptz not null,
  status      public.obs_status not null,
  label       text not null,
  conf        real not null check (conf between 0 and 1),
  low_quality boolean not null default false,
  meta        jsonb not null default '{}',      -- box, scene, drawing hints for the prototype
  image_path  text,                             -- object in the 'frames' storage bucket
  created_at  timestamptz not null default now()
);

create table public.clusters (
  id          text primary key,
  likely_group text not null,
  level       text not null,
  group_conf  real not null,
  detections  integer not null default 0,
  site_ids    text[] not null default '{}',
  first_seen  text, last_seen text, hours text, freq text,
  nearest     text, nearest_sim real,
  taxa        text,
  note        text,
  status      public.review_status not null default 'New',
  map_x real, map_y real, map_n integer,         -- embedding-map placement for the prototype
  recording_id text references public.recordings (id)
);

create table public.observations (
  id            text primary key,
  observed_at   timestamptz not null,
  site_id       text not null references public.sites (id),
  species_id    text not null references public.species (id),
  model_status  public.obs_status not null,     -- what the model said
  status        public.obs_status not null,     -- current status after review
  source        public.obs_source not null,
  conf          real not null check (conf between 0 and 1),
  recording_id  text references public.recordings (id),
  event_id      text,
  frame_id      text references public.frames (id),
  cluster_id    text references public.clusters (id),
  evidence      jsonb not null default '{}',     -- audio/image/habitat breakdown, explanation, taxonomy
  out_of_range  boolean not null default false,
  updated_at    timestamptz not null default now(),
  updated_by    uuid references public.profiles (id)
);
create index on public.observations (observed_at desc);
create index on public.observations (site_id);
create index on public.observations (cluster_id);

-- ---------- review work ----------
create table public.queue_items (
  id            text primary key,              -- cluster id or observation id
  rank          integer not null default 100,
  kind          text not null check (kind in ('cluster', 'obs')),
  likely_group  text not null,
  novelty       real not null,
  times_heard   integer not null,
  site_count    integer not null,
  eco_fit       real not null,
  status        public.review_status not null default 'New',
  reviewer_id   uuid references public.profiles (id),
  reviewer_name text,                          -- seed reviewers who have no account yet
  reason        text,
  site_ids      text[] not null default '{}',
  updated_at    timestamptz not null default now()
);

create table public.cluster_names (
  id          bigint generated always as identity primary key,
  cluster_id  text not null references public.clusters (id) on delete cascade,
  name        text not null check (length(name) between 2 and 120),
  proposed_by uuid not null default auth.uid() references public.profiles (id),
  confirmed   boolean not null default false,
  created_at  timestamptz not null default now()
);

create table public.notes (
  id             bigint generated always as identity primary key,
  observation_id text not null references public.observations (id) on delete cascade,
  author_id      uuid default auth.uid() references public.profiles (id),
  author_name    text,                          -- seed notes only
  author_meta    text,
  body           text not null check (length(body) between 1 and 4000),
  created_at     timestamptz not null default now()
);
create index on public.notes (observation_id, created_at);

create table public.status_changes (
  id             bigint generated always as identity primary key,
  observation_id text not null references public.observations (id) on delete cascade,
  from_status    public.obs_status,
  to_status      public.obs_status not null,
  changed_by     uuid default auth.uid() references public.profiles (id),
  changed_at     timestamptz not null default now()
);

create table public.range_flag_votes (
  observation_id text not null references public.observations (id) on delete cascade,
  voter_id       uuid not null default auth.uid() references public.profiles (id),
  verdict        text not null check (verdict in ('error', 'expansion')),
  created_at     timestamptz not null default now(),
  primary key (observation_id, voter_id)
);

create table public.uploads (
  id           bigint generated always as identity primary key,
  site_id      text not null references public.sites (id),
  kind         text not null check (kind in ('audio', 'image')),
  storage_path text not null,
  file_name    text not null,
  size_bytes   bigint,
  state        text not null default 'queued' check (state in ('queued', 'processing', 'done', 'failed')),
  uploaded_by  uuid not null default auth.uid() references public.profiles (id),
  created_at   timestamptz not null default now()
);

-- Season aggregates shown on the trends panel (richness by week, activity, correlations).
-- In production these would be materialised views refreshed by the processing pipeline.
create table public.season_stats (
  key   text primary key,
  value jsonb not null
);

-- =============================================================================
-- Helper functions (security definer so policies can read the caller's profile)
-- =============================================================================
create or replace function public.my_role() returns public.user_role
language sql stable security definer set search_path = public as
$$ select role from public.profiles where id = auth.uid() $$;

create or replace function public.is_approved() returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce((select approved from public.profiles where id = auth.uid()), false) $$;

-- Approved people other than students may change review state.
create or replace function public.can_review() returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce((select approved and role <> 'student' from public.profiles where id = auth.uid()), false) $$;

create or replace function public.is_coordinator() returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce((select approved and role = 'coordinator' from public.profiles where id = auth.uid()), false) $$;

-- [sensitive-access:functions]
-- Is this record about a sensitive species (e.g. leopard), and is the caller someone who may not see where it is?
-- Everything that points at such an observation is hidden with it: its photo, recording, notes, queue entry and files.
-- Security definer: under the caller's own rights the observation is invisible, so the check would find nothing to hide.
create or replace function public.hidden_observation(obs text) returns boolean
language sql stable security definer set search_path = public as
$$ select not public.can_review() and exists (
     select 1 from public.observations o join public.species s on s.id = o.species_id where o.id = obs and s.sensitive) $$;

-- A photo is also hidden by its own label, in case it has no observation yet.
create or replace function public.hidden_frame(frame text, label text) returns boolean
language sql stable security definer set search_path = public as
$$ select not public.can_review() and (
     exists (select 1 from public.observations o join public.species s on s.id = o.species_id where o.frame_id = frame and s.sensitive)
     or exists (select 1 from public.species s where s.sensitive and (strpos(lower(label), lower(s.common)) > 0 or strpos(lower(label), lower(s.sci)) > 0))) $$;

-- A recording is also hidden by the calls marked in it.
create or replace function public.hidden_recording(rec text, events jsonb) returns boolean
language sql stable security definer set search_path = public as
$$ select not public.can_review() and (
     exists (select 1 from public.observations o join public.species s on s.id = o.species_id where o.recording_id = rec and s.sensitive)
     or exists (select 1 from public.species s where s.sensitive
                and (strpos(lower(events::text), lower(s.common)) > 0 or strpos(events::text, '"' || s.id || '"') > 0))) $$;
-- [/sensitive-access:functions]

-- New auth user → profile, from the sign-up form's metadata.
-- 'coordinator' can never be self-assigned.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as
$$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}');
  r text := m ->> 'role';
begin
  insert into public.profiles (id, full_name, role, institution, region, agreed_data_sharing_at)
  values (
    new.id,
    left(coalesce(nullif(trim(m ->> 'full_name'), ''), nullif(trim(m ->> 'name'), ''), split_part(new.email, '@', 1)), 120),
    case when r in ('field', 'taxonomist', 'forest', 'student') then r::public.user_role else 'student' end,
    left(nullif(trim(m ->> 'institution'), ''), 160),
    (select id from public.sites where id = m ->> 'region'),
    case when (m ->> 'agreed')::boolean then now() end
  );
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep an audit trail and the "updated_by" stamp whenever a reviewer changes a status.
create or replace function public.log_status_change() returns trigger
language plpgsql security definer set search_path = public as
$$
begin
  if new.status is distinct from old.status then
    insert into public.status_changes (observation_id, from_status, to_status, changed_by)
    values (new.id, old.status, new.status, coalesce(auth.uid(), new.updated_by));
  end if;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end $$;
create trigger observations_status_log before update on public.observations
  for each row execute function public.log_status_change();

-- Reviewers may only change status; everything else on an observation is pipeline-owned.
create or replace function public.guard_observation_update() returns trigger
language plpgsql set search_path = public as
$$
begin
  if auth.uid() is not null and not public.is_coordinator() then
    if (new.id, new.observed_at, new.site_id, new.species_id, new.model_status, new.source, new.conf,
        new.recording_id, new.event_id, new.frame_id, new.cluster_id, new.evidence, new.out_of_range)
       is distinct from
       (old.id, old.observed_at, old.site_id, old.species_id, old.model_status, old.source, old.conf,
        old.recording_id, old.event_id, old.frame_id, old.cluster_id, old.evidence, old.out_of_range) then
      raise exception 'Only the review status of an observation can be changed';
    end if;
  end if;
  return new;
end $$;
create trigger observations_guard before update on public.observations
  for each row execute function public.guard_observation_update();

-- People may edit their own name/institution/region, but not their role or approval.
create or replace function public.guard_profile_update() returns trigger
language plpgsql set search_path = public as
$$
begin
  if auth.uid() is not null and not public.is_coordinator()
     and (new.role is distinct from old.role or new.approved is distinct from old.approved or new.id is distinct from old.id) then
    raise exception 'Role and approval are set by the station coordinator';
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_update();

-- =============================================================================
-- Row level security
-- Everything requires a signed-in user. Reads are open to signed-in users,
-- writes depend on role and approval.
-- =============================================================================
alter table public.sites            enable row level security;
alter table public.profiles         enable row level security;
alter table public.species          enable row level security;
alter table public.recordings       enable row level security;
alter table public.frames           enable row level security;
alter table public.clusters         enable row level security;
alter table public.observations     enable row level security;
alter table public.queue_items      enable row level security;
alter table public.cluster_names    enable row level security;
alter table public.notes            enable row level security;
alter table public.status_changes   enable row level security;
alter table public.range_flag_votes enable row level security;
alter table public.uploads          enable row level security;
alter table public.season_stats     enable row level security;

-- read access for any signed-in user
create policy "read" on public.sites          for select to authenticated using (true);
create policy "read" on public.species        for select to authenticated using (true);
create policy "read" on public.clusters       for select to authenticated using (true);
create policy "read" on public.cluster_names  for select to authenticated using (true);
create policy "read" on public.season_stats   for select to authenticated using (true);

-- Sensitive species (e.g. leopard) are hidden from students and from read-only accounts.
create policy "read" on public.observations for select to authenticated
  using (public.can_review()
         or not exists (select 1 from public.species s where s.id = species_id and s.sensitive));
-- ... and so is everything that would give the place away
create policy "read" on public.recordings       for select to authenticated using (not public.hidden_recording(id, events));
create policy "read" on public.frames           for select to authenticated using (not public.hidden_frame(id, label));
create policy "read" on public.queue_items      for select to authenticated using (not public.hidden_observation(id));
create policy "read" on public.notes            for select to authenticated using (not public.hidden_observation(observation_id));
create policy "read" on public.status_changes   for select to authenticated using (not public.hidden_observation(observation_id));
create policy "read" on public.range_flag_votes for select to authenticated using (not public.hidden_observation(observation_id));

-- profiles: see colleagues' names; edit only yourself (guard trigger blocks role/approval)
create policy "read" on public.profiles for select to authenticated using (true);
create policy "update self" on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_coordinator()) with check (id = auth.uid() or public.is_coordinator());

-- reviewer actions
create policy "review" on public.observations for update to authenticated
  using (public.can_review()) with check (public.can_review());
create policy "review" on public.queue_items for update to authenticated
  using (public.can_review()) with check (public.can_review());
create policy "review" on public.clusters for update to authenticated
  using (public.my_role() in ('taxonomist', 'coordinator') and public.is_approved())
  with check (public.my_role() in ('taxonomist', 'coordinator') and public.is_approved());

-- proposing a cluster name: any approved reviewer; confirming: taxonomists only
create policy "propose" on public.cluster_names for insert to authenticated
  with check (public.can_review() and proposed_by = auth.uid() and confirmed = false);
create policy "confirm" on public.cluster_names for update to authenticated
  using (public.my_role() in ('taxonomist', 'coordinator') and public.is_approved())
  with check (public.my_role() in ('taxonomist', 'coordinator') and public.is_approved());

-- notes: any approved user, students included; edit/delete your own
create policy "write own" on public.notes for insert to authenticated
  with check (public.is_approved() and author_id = auth.uid() and not public.hidden_observation(observation_id));
create policy "edit own" on public.notes for update to authenticated
  using (author_id = auth.uid()) with check (author_id = auth.uid());
create policy "delete own" on public.notes for delete to authenticated using (author_id = auth.uid());

create policy "vote" on public.range_flag_votes for insert to authenticated
  with check (public.can_review() and voter_id = auth.uid());
create policy "change vote" on public.range_flag_votes for update to authenticated
  using (voter_id = auth.uid()) with check (voter_id = auth.uid());

-- uploads: approved non-students; everyone sees their own, reviewers see all
create policy "upload" on public.uploads for insert to authenticated
  with check (public.can_review() and uploaded_by = auth.uid());
create policy "read" on public.uploads for select to authenticated
  using (uploaded_by = auth.uid() or public.can_review());

-- status_changes rows are written by the trigger only (security definer)

-- =============================================================================
-- Table permissions, stated explicitly: nothing for visitors who aren't signed in;
-- signed-in users get only the operations the policies above can allow.
-- =============================================================================
revoke all on all tables in schema public from anon, authenticated;
grant select on public.sites, public.profiles, public.species, public.recordings, public.frames, public.clusters,
  public.observations, public.queue_items, public.cluster_names, public.notes, public.status_changes,
  public.range_flag_votes, public.uploads, public.season_stats to authenticated;
-- updates are limited to the columns people may change
grant update (full_name, institution, region) on public.profiles to authenticated;
grant update (status) on public.observations to authenticated;
grant update (status, updated_at) on public.queue_items to authenticated;
grant update (confirmed) on public.cluster_names to authenticated;
grant update (body) on public.notes to authenticated;
grant update (observation_id, voter_id, verdict) on public.range_flag_votes to authenticated;
grant insert on public.cluster_names, public.notes, public.range_flag_votes, public.uploads to authenticated;
grant delete on public.notes to authenticated;
revoke execute on function public.handle_new_user(), public.log_status_change(), public.guard_observation_update(),
  public.guard_profile_update(), public.my_role(), public.is_approved(), public.can_review(), public.is_coordinator(),
  public.hidden_observation(text), public.hidden_frame(text, text), public.hidden_recording(text, jsonb) from public, anon, authenticated;
grant execute on function public.my_role(), public.is_approved(), public.can_review(), public.is_coordinator(),
  public.hidden_observation(text), public.hidden_frame(text, text), public.hidden_recording(text, jsonb) to authenticated;

-- =============================================================================
-- Storage: private buckets for raw audio and camera-trap images
-- =============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('recordings', 'recordings', false, 209715200, array['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/flac', 'audio/x-flac', 'audio/mpeg', 'audio/ogg']),
  ('frames',     'frames',     false,  52428800, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "canopy read media" on storage.objects;
drop policy if exists "canopy upload media" on storage.objects;
create policy "canopy read media" on storage.objects for select to authenticated
  using ((bucket_id in ('recordings', 'frames') and public.can_review())
         -- other accounts: only files behind a photo or recording they can see (the policies above apply inside these checks)
         or (bucket_id = 'frames' and exists (select 1 from public.frames f where f.image_path = name))
         or (bucket_id = 'recordings' and exists (select 1 from public.recordings r where r.audio_path = name)));
create policy "canopy upload media" on storage.objects for insert to authenticated
  with check (bucket_id in ('recordings', 'frames') and public.can_review());


-- Generated by scripts/build-seed.mjs from js/data.js. Do not edit by hand.
begin;
insert into public.sites (id, name, lat, lon, elev_m, habitat, recorders, cams) values
  ('avalanche', 'Avalanche', 11.2906, 76.5893, 2036, 'Shola–grassland edge', array['AV-03']::text[], array['CT-AV-04']::text[]),
  ('mukurthi', 'Mukurthi', 11.2712, 76.5126, 2450, 'Montane grassland, ridge shola', array['MK-01']::text[], array['CT-MK-02']::text[]),
  ('upperbhavani', 'Upper Bhavani', 11.2245, 76.553, 2105, 'Reservoir margin, shola stream', array['UB-02']::text[], array['CT-UB-01']::text[]),
  ('doddabetta', 'Doddabetta', 11.4022, 76.7364, 2637, 'Summit shola, wattle edge', '{}'::text[], array['CT-DB-02','CT-DB-03']::text[]),
  ('bangitappal', 'Bangitappal', 11.231, 76.4705, 2210, 'Shola stream, grassland', array['BT-02']::text[], array['CT-BT-01']::text[]),
  ('western', 'Western Catchment', 11.315, 76.556, 2180, 'Grassland, wet seepage', '{}'::text[], '{}'::text[]);
insert into public.species (id, common, sci, sil, cluster, sensitive) values
  ('nlt', 'Nilgiri laughingthrush', 'Montecincla cachinnans', 'bird', null, false),
  ('nlp', 'Nilgiri pipit', 'Anthus nilghiriensis', 'bird', null, false),
  ('pfp', 'Paddyfield pipit', 'Anthus rufulus', 'bird', null, false),
  ('tahr', 'Nilgiri tahr', 'Nilgiritragus hylocrius', 'bovid', null, false),
  ('mwt', 'Malabar whistling thrush', 'Myophonus horsfieldii', 'bird', null, false),
  ('gaur', 'Indian gaur', 'Bos gaurus', 'bovid', null, false),
  ('rtin', 'Nilgiri bush frog', 'Raorchestes tinniens', 'frog', null, false),
  ('nfc', 'Nilgiri flycatcher', 'Eumyias albicaudatus', 'bird', null, false),
  ('wbs', 'White-bellied sholakili', 'Sholicola albiventris', 'bird', null, false),
  ('nwp', 'Nilgiri wood pigeon', 'Columba elphinstonii', 'bird', null, false),
  ('gjf', 'Grey junglefowl', 'Gallus sonneratii', 'bird', null, false),
  ('sambar', 'Sambar', 'Rusa unicolor', 'deer', null, false),
  ('leopard', 'Indian leopard', 'Panthera pardus fusca', 'cat', null, true),
  ('u07', 'Raorchestes sp.', 'cluster U-07', 'frog', 'U-07', false),
  ('u12', 'Leiothrichidae sp.', 'cluster U-12', 'bird', 'U-12', false),
  ('rain', 'Rain', 'on recorder housing', 'noise', null, false),
  ('vehicle', 'Vehicle', 'Avalanche–Emerald road', 'noise', null, false),
  ('trigger', 'False trigger', 'vegetation movement', 'noise', null, false);
insert into public.recordings (id, site_id, recorder, device, sample_rate, started_at, duration_s, fmax_khz, seed, events, noise) values
  ('R-AV03-0614', 'avalanche', 'AV-03', 'AudioMoth 1.2', '48 kHz', '2026-12-19T06:14:20+05:30', 30, 10, 11, '[{"id":"e1","sp":"nlt","status":"known","conf":0.91,"kind":"laugh","t0":2.1,"t1":5.8,"f0":2.1,"f1":3.4,"obs":"OBS-1219-0412"},{"id":"e2","sp":"mwt","status":"known","conf":0.87,"kind":"whistle","t0":8.4,"t1":13.6,"f0":1.4,"f1":2.8,"obs":"OBS-1219-0413","labelPos":"below"},{"id":"e3","sp":"nfc","status":"known","conf":0.74,"kind":"trill","t0":10.6,"t1":13.1,"f0":2.5,"f1":5.6,"tint":2,"labelPos":"right"},{"id":"e4","sp":"u12","status":"unknown","conf":0.41,"kind":"laugh","t0":17.6,"t1":21.2,"f0":3.9,"f1":5.2,"obs":"OBS-1219-0415"},{"id":"e5","sp":"nlp","status":"ambiguous","conf":0.58,"kind":"pipit","t0":23.6,"t1":26.2,"f0":5.2,"f1":7.1,"obs":"OBS-1219-0416"}]'::jsonb, '[{"kind":"vehicle","label":"Vehicle","t0":0,"t1":4.4,"f0":0,"f1":1.5},{"kind":"rain","label":"Rain","t0":14.2,"t1":16.9,"f0":0,"f1":10},{"kind":"insect","label":"Insect chorus","t0":0,"t1":30,"f0":7.6,"f1":8.7,"band":true},{"kind":"wind","label":"Wind","t0":26.4,"t1":30,"f0":0,"f1":1.3}]'::jsonb),
  ('R-MK01-0541', 'mukurthi', 'MK-01', 'AudioMoth 1.2', '48 kHz', '2026-12-19T05:41:10+05:30', 30, 10, 23, '[{"id":"m1","sp":"nlp","status":"ambiguous","conf":0.62,"kind":"pipit","t0":7,"t1":10.6,"f0":4.9,"f1":7,"obs":"OBS-1219-0391"},{"id":"m2","sp":"nlt","status":"known","conf":0.83,"kind":"laugh","t0":17.5,"t1":21,"f0":2.2,"f1":3.3}]'::jsonb, '[{"kind":"wind","label":"Wind","t0":0,"t1":30,"f0":0,"f1":1.7,"band":true}]'::jsonb),
  ('R-UB02-0452', 'upperbhavani', 'UB-02', 'Song Meter Mini 2', '48 kHz', '2026-12-19T04:52:00+05:30', 30, 10, 37, '[{"id":"u1","sp":"u07","status":"unknown","conf":0.38,"kind":"frog","t0":9,"t1":27.5,"f0":3.6,"f1":4.6,"obs":"OBS-1219-0377"}]'::jsonb, '[{"kind":"insect","label":"Insect chorus","t0":0,"t1":30,"f0":5.6,"f1":6.8,"band":true},{"kind":"rain","label":"Drizzle","t0":19.5,"t1":24.5,"f0":0,"f1":10}]'::jsonb),
  ('R-UB02-0430', 'upperbhavani', 'UB-02', 'Song Meter Mini 2', '48 kHz', '2026-12-19T04:30:40+05:30', 30, 10, 41, '[]'::jsonb, '[{"kind":"rain","label":"Rain","t0":0,"t1":30,"f0":0,"f1":10,"obs":"OBS-1219-0371"}]'::jsonb),
  ('R-UB02-0247', 'upperbhavani', 'UB-02', 'Song Meter Mini 2', '48 kHz', '2026-12-19T02:47:05+05:30', 30, 10, 53, '[{"id":"k1","sp":"rtin","status":"known","conf":0.79,"kind":"frog","t0":7,"t1":24,"f0":2.6,"f1":3.3,"obs":"OBS-1219-0360"}]'::jsonb, '[{"kind":"insect","label":"Insect chorus","t0":0,"t1":30,"f0":5.6,"f1":6.9,"band":true}]'::jsonb),
  ('R-AV03-0022', 'avalanche', 'AV-03', 'AudioMoth 1.2', '48 kHz', '2026-12-19T00:22:00+05:30', 30, 10, 61, '[{"id":"v1","sp":"rtin","status":"known","conf":0.66,"kind":"frog","t0":20,"t1":29,"f0":2.6,"f1":3.3}]'::jsonb, '[{"kind":"vehicle","label":"Vehicle","t0":6,"t1":22,"f0":0,"f1":2,"obs":"OBS-1219-0349"},{"kind":"insect","label":"Insect chorus","t0":0,"t1":30,"f0":5.4,"f1":6.6,"band":true}]'::jsonb),
  ('R-BT02-1952', 'bangitappal', 'BT-02', 'AudioMoth 1.2', '48 kHz', '2026-12-18T19:52:30+05:30', 30, 10, 71, '[{"id":"b1","sp":"u07","status":"unknown","conf":0.44,"kind":"frog","t0":6,"t1":26,"f0":3.7,"f1":4.7,"obs":"OBS-1218-0330"}]'::jsonb, '[{"kind":"insect","label":"Insect chorus","t0":0,"t1":30,"f0":5.8,"f1":7,"band":true}]'::jsonb),
  ('R-MK01-1648', 'mukurthi', 'MK-01', 'AudioMoth 1.2', '48 kHz', '2026-12-18T16:48:14+05:30', 30, 10, 83, '[{"id":"s1","sp":"wbs","status":"known","conf":0.84,"kind":"sholakili","t0":5,"t1":14,"f0":2.6,"f1":6.2,"obs":"OBS-1218-0311"}]'::jsonb, '[{"kind":"wind","label":"Wind","t0":0,"t1":30,"f0":0,"f1":1.4,"band":true}]'::jsonb);
insert into public.frames (id, site_id, cam, taken_at, status, label, conf, low_quality, meta) values
  ('F-AV04-0614', 'avalanche', 'CT-AV-04', '2026-12-19T06:14:22+05:30', 'known', 'Nilgiri laughingthrush', 0.78, false, '{"scene":"dawn","animal":"bird","box":[148,116,50,38],"blur":false,"occluded":false,"dir":1,"seed":5,"temp":"9°C","obs":"OBS-1219-0412","match":{"obs":"OBS-1219-0412","time":"06:14:22"}}'::jsonb),
  ('F-MK02-0558', 'mukurthi', 'CT-MK-02', '2026-12-19T05:58:03+05:30', 'known', 'Nilgiri tahr', 0.94, false, '{"scene":"dawn","animal":"tahr","box":[92,66,132,106],"blur":false,"occluded":false,"dir":1,"seed":8,"temp":"6°C","obs":"OBS-1219-0398","match":null}'::jsonb),
  ('F-MK02-0541', 'mukurthi', 'CT-MK-02', '2026-12-19T05:41:17+05:30', 'ambiguous', 'Paddyfield pipit', 0.55, true, '{"scene":"dawn","animal":"bird","box":[196,122,44,32],"blur":true,"occluded":false,"dir":1,"seed":9,"temp":"6°C","obs":"OBS-1219-0391","match":{"obs":"OBS-1219-0391","time":"05:41:17"}}'::jsonb),
  ('F-BT01-0318', 'bangitappal', 'CT-BT-01', '2026-12-19T03:18:30+05:30', 'known', 'Indian gaur', 0.89, false, '{"scene":"ir","animal":"gaur","box":[60,50,196,126],"blur":false,"occluded":false,"dir":1,"seed":12,"temp":"8°C","obs":"OBS-1219-0366","match":null}'::jsonb),
  ('F-DB03-0105', 'doddabetta', 'CT-DB-03', '2026-12-19T01:05:55+05:30', 'known', 'Sambar', 0.83, false, '{"scene":"ir","animal":"sambar","box":[118,50,150,128],"blur":false,"occluded":false,"dir":-1,"seed":14,"temp":"5°C","obs":"OBS-1219-0352","match":null}'::jsonb),
  ('F-DB03-2341', 'doddabetta', 'CT-DB-03', '2026-12-18T23:41:07+05:30', 'ambiguous', 'Indian leopard', 0.52, true, '{"scene":"ir","animal":"leopard","box":[34,98,164,72],"blur":false,"occluded":true,"dir":1,"seed":16,"temp":"6°C","obs":"OBS-1218-0341","match":null}'::jsonb),
  ('F-DB02-1726', 'doddabetta', 'CT-DB-02', '2026-12-18T17:26:40+05:30', 'ambiguous', 'Nilgiri tahr', 0.71, false, '{"scene":"day","animal":"tahr","box":[206,98,62,48],"blur":false,"occluded":false,"dir":-1,"seed":18,"temp":"11°C","obs":"OBS-1218-0302","match":null}'::jsonb),
  ('F-UB01-1402', 'upperbhavani', 'CT-UB-01', '2026-12-18T14:02:48+05:30', 'noise', 'False trigger', 0.97, false, '{"scene":"day","animal":null,"box":null,"blur":false,"occluded":false,"dir":1,"seed":21,"temp":"15°C","obs":"OBS-1218-0296","match":null}'::jsonb);
insert into public.clusters (id, likely_group, level, group_conf, detections, site_ids, first_seen, last_seen, hours, freq, nearest, nearest_sim, taxa, note, status, map_x, map_y, map_n, recording_id) values
  ('U-07', 'Raorchestes sp.', 'genus', 0.71, 214, array['upperbhavani','avalanche','bangitappal']::text[], '28 Nov 2026', '19 Dec 04:52', '19:40–02:10', '3.6–4.6 kHz', 'Raorchestes tinniens', 0.34, 'Amphibia · Rhacophoridae', 'No image for this cluster yet. Bush frogs are rarely caught on camera traps — a hand-held survey along the Upper Bhavani stream would help.', 'New', 27, 80, 34, 'R-UB02-0452'),
  ('U-12', 'Leiothrichidae sp.', 'family', 0.64, 37, array['avalanche','mukurthi']::text[], '7 Dec 2026', '19 Dec 06:14', '05:50–07:20', '3.9–5.2 kHz', 'Montecincla cachinnans', 0.29, 'Aves · Passeriformes', 'No image for this cluster yet. CT-AV-04 faces the right edge; move it 20 m toward the shola at dawn.', 'Under review', 57, 39, 20, 'R-AV03-0614'),
  ('U-15', 'Rhacophoridae ?', 'family', 0.52, 19, array['bangitappal']::text[], '2 Dec 2026', '17 Dec 21:30', '20:10–23:40', '1.8–2.4 kHz', 'Raorchestes tinniens', 0.51, 'Amphibia · Anura', 'Only heard after rain above 12 mm.', 'Under review', 13, 58, 14, 'R-BT02-1952'),
  ('U-03', 'Gryllidae ?', 'family', 0.58, 506, array['upperbhavani','avalanche','mukurthi','bangitappal']::text[], '14 Oct 2026', '19 Dec 03:02', '18:30–05:10', '6.0–7.2 kHz', 'Insect chorus (unresolved)', 0.22, 'Insecta · Orthoptera', '61% overlap with the insect chorus band. Likely a cricket, outside our target taxa.', 'Under review', 86, 76, 28, 'R-UB02-0247'),
  ('U-18', 'Unresolved', 'none', 0.31, 12, array['avalanche','upperbhavani']::text[], '30 Nov 2026', '9 Dec 11:20', 'any', '0.05–0.3 kHz', 'Electrical hum', 0.08, '—', 'Dismissed by A. Kurian on 10 Dec: matches AV-03 power-supply hum at 50 Hz harmonics.', 'Dismissed', 74, 11, 10, 'R-AV03-0022');
insert into public.observations (id, observed_at, site_id, species_id, model_status, status, source, conf, recording_id, event_id, frame_id, cluster_id, evidence, out_of_range) values
  ('OBS-1219-0416', '2026-12-19T06:14:43+05:30', 'avalanche', 'nlp', 'ambiguous', 'ambiguous', 'audio', 0.58, 'R-AV03-0614', 'e5', null, null, '{"audio":{"label":"Nilgiri pipit","conf":0.58},"image":null,"habitat":{"text":"Grassland edge, 2,036 m — fits","conf":0.81},"uncertainty":0.42,"explain":"Short buzzy notes match pipit structure, but the clip is 2.6 s long and partly masked by the insect chorus band.","whyNot":{"sp":"pfp","thisF":[5.2,7.1],"refF":[4.6,6.2],"delta":"+0.6 kHz · notes 30% shorter"},"tax":[["Aves",0.99],["Passeriformes",0.96],["Motacillidae",0.88],["Anthus",0.74],["?",0.58]],"conflict":false}'::jsonb, false),
  ('OBS-1219-0415', '2026-12-19T06:14:37+05:30', 'avalanche', 'u12', 'unknown', 'unknown', 'audio', 0.41, 'R-AV03-0614', 'e4', null, 'U-12', '{"audio":{"label":"Leiothrichidae sp. (U-12)","conf":0.41},"image":null,"habitat":{"text":"Shola edge, dawn — fits laughingthrush niche","conf":0.77},"uncertainty":0.59,"explain":"Call is <span class=\"mono\">1.8 kHz</span> higher than the Nilgiri laughingthrush reference, with the same chevron shape and note rhythm. Recurs at dawn on 9 of the last 12 days.","whyNot":{"sp":"nlt","thisF":[3.9,5.2],"refF":[2.1,3.4],"delta":"+1.8 kHz peak · same note rate"},"tax":[["Aves",0.99],["Passeriformes",0.97],["Leiothrichidae",0.82],["?",0.41]],"conflict":false}'::jsonb, false),
  ('OBS-1219-0413', '2026-12-19T06:14:28+05:30', 'avalanche', 'mwt', 'known', 'known', 'audio', 0.87, 'R-AV03-0614', 'e2', null, null, '{"audio":{"label":"Malabar whistling thrush","conf":0.87},"image":null,"habitat":{"text":"Shola stream within 120 m — fits","conf":0.9},"uncertainty":0.13,"explain":"Rambling whistled phrases between 1.4 and 2.8 kHz. A Nilgiri flycatcher overlaps from 06:14:30; the two are separated cleanly.","whyNot":{"sp":"wbs","thisF":[1.4,2.8],"refF":[2.6,6.2],"delta":"−1.9 kHz · longer, smoother notes"},"tax":[["Aves",0.99],["Passeriformes",0.98],["Muscicapidae",0.93],["Myophonus",0.9],["M. horsfieldii",0.87]],"conflict":false}'::jsonb, false),
  ('OBS-1219-0412', '2026-12-19T06:14:22+05:30', 'avalanche', 'nlt', 'known', 'known', 'both', 0.91, 'R-AV03-0614', 'e1', 'F-AV04-0614', null, '{"audio":{"label":"Nilgiri laughingthrush","conf":0.91},"image":{"label":"Nilgiri laughingthrush","conf":0.78},"habitat":{"text":"Shola–grassland edge, 2,036 m — fits","conf":0.93},"uncertainty":0.07,"explain":"Audio and camera trap CT-AV-04 agree within the same 10-second window. Chevron notes peak at <span class=\"mono\">2.9 kHz</span>, inside the reference range.","whyNot":{"sp":"u12","thisF":[2.1,3.4],"refF":[3.9,5.2],"delta":"−1.8 kHz vs cluster U-12"},"tax":[["Aves",0.99],["Passeriformes",0.98],["Leiothrichidae",0.95],["Montecincla",0.93],["M. cachinnans",0.91]],"conflict":false}'::jsonb, false),
  ('OBS-1219-0398', '2026-12-19T05:58:03+05:30', 'mukurthi', 'tahr', 'known', 'known', 'image', 0.94, null, null, 'F-MK02-0558', null, '{"audio":null,"image":{"label":"Nilgiri tahr","conf":0.94},"habitat":{"text":"Montane grassland cliff, 2,450 m — fits","conf":0.96},"uncertainty":0.05,"explain":"Adult saddleback profile with backswept horns. No recorder within 300 m of CT-MK-02.","whyNot":{"sp":"sambar","delta":"horn shape and body proportions"},"tax":[["Mammalia",0.99],["Artiodactyla",0.99],["Bovidae",0.97],["Nilgiritragus",0.95],["N. hylocrius",0.94]],"conflict":false}'::jsonb, false),
  ('OBS-1219-0391', '2026-12-19T05:41:17+05:30', 'mukurthi', 'nlp', 'ambiguous', 'ambiguous', 'both', 0.55, 'R-MK01-0541', 'm1', 'F-MK02-0541', null, '{"audio":{"label":"Nilgiri pipit","conf":0.62},"image":{"label":"Paddyfield pipit","conf":0.55,"lowq":true},"habitat":{"text":"Montane grassland above 2,000 m — favours Nilgiri pipit","conf":0.84},"uncertainty":0.45,"explain":"The frame is motion-blurred, so plumage streaking cannot be read. The call is 0.4 kHz above paddyfield pipit reference songs. Habitat leans towards Nilgiri pipit.","whyNot":{"sp":"pfp","thisF":[4.9,7],"refF":[4.5,6.4],"delta":"+0.4 kHz · buzzier notes"},"tax":[["Aves",0.99],["Passeriformes",0.97],["Motacillidae",0.9],["Anthus",0.86],["?",0.55]],"conflict":true}'::jsonb, false),
  ('OBS-1219-0377', '2026-12-19T04:52:09+05:30', 'upperbhavani', 'u07', 'unknown', 'unknown', 'audio', 0.38, 'R-UB02-0452', 'u1', null, 'U-07', '{"audio":{"label":"Raorchestes sp. (U-07)","conf":0.38},"image":null,"habitat":{"text":"Stream-side shola, night — fits bush frogs","conf":0.88},"uncertainty":0.62,"explain":"Metallic pulses in groups of 3–6, <span class=\"mono\">0.9 kHz</span> higher and 20% faster than Raorchestes tinniens. No match in the reference library.","whyNot":{"sp":"rtin","thisF":[3.6,4.6],"refF":[2.6,3.3],"delta":"+0.9 kHz · faster pulse rate"},"tax":[["Amphibia",0.99],["Anura",0.98],["Rhacophoridae",0.9],["Raorchestes",0.71],["?",0.38]],"conflict":false}'::jsonb, false),
  ('OBS-1219-0371', '2026-12-19T04:30:44+05:30', 'upperbhavani', 'rain', 'noise', 'noise', 'audio', 0.96, 'R-UB02-0430', null, null, null, '{"audio":{"label":"Rain on recorder housing","conf":0.96},"image":null,"habitat":{"text":"Not applicable","conf":0},"uncertainty":0.04,"explain":"Broadband drop impulses across the full 0–10 kHz range for the whole clip. Filtered before species detection.","whyNot":null,"tax":[["Noise",0.96],["Weather",0.96],["Rain",0.96]],"conflict":false}'::jsonb, false),
  ('OBS-1219-0366', '2026-12-19T03:18:30+05:30', 'bangitappal', 'gaur', 'known', 'known', 'image', 0.89, null, null, 'F-BT01-0318', null, '{"audio":null,"image":{"label":"Indian gaur","conf":0.89},"habitat":{"text":"Shola stream crossing — fits","conf":0.9},"uncertainty":0.11,"explain":"Dorsal ridge, white stockings and upturned horns visible under infrared.","whyNot":{"sp":"sambar","delta":"dorsal hump and stockings"},"tax":[["Mammalia",0.99],["Artiodactyla",0.99],["Bovidae",0.96],["Bos",0.92],["B. gaurus",0.89]],"conflict":false}'::jsonb, false),
  ('OBS-1219-0360', '2026-12-19T02:47:12+05:30', 'upperbhavani', 'rtin', 'known', 'known', 'audio', 0.79, 'R-UB02-0247', 'k1', null, null, '{"audio":{"label":"Nilgiri bush frog","conf":0.79},"image":null,"habitat":{"text":"Stream-side shola — fits","conf":0.9},"uncertainty":0.21,"explain":"Pulse groups at 2.6–3.3 kHz match R. tinniens reference recordings from Avalanche (2019).","whyNot":{"sp":"u07","thisF":[2.6,3.3],"refF":[3.6,4.6],"delta":"−0.9 kHz vs cluster U-07"},"tax":[["Amphibia",0.99],["Anura",0.98],["Rhacophoridae",0.95],["Raorchestes",0.88],["R. tinniens",0.79]],"conflict":false}'::jsonb, false),
  ('OBS-1219-0352', '2026-12-19T01:05:55+05:30', 'doddabetta', 'sambar', 'known', 'known', 'image', 0.83, null, null, 'F-DB03-0105', null, '{"audio":null,"image":{"label":"Sambar","conf":0.83},"habitat":{"text":"Summit shola — fits","conf":0.86},"uncertainty":0.17,"explain":"Stag with three-tined antlers, walking left. Doddabetta has no acoustic recorder.","whyNot":{"sp":"gaur","delta":"antlers, no dorsal ridge"},"tax":[["Mammalia",0.99],["Artiodactyla",0.99],["Cervidae",0.93],["Rusa",0.87],["R. unicolor",0.83]],"conflict":false}'::jsonb, false),
  ('OBS-1219-0349', '2026-12-19T00:22:10+05:30', 'avalanche', 'vehicle', 'noise', 'noise', 'audio', 0.93, 'R-AV03-0022', null, null, null, '{"audio":{"label":"Vehicle — engine harmonics","conf":0.93},"image":null,"habitat":{"text":"Not applicable","conf":0},"uncertainty":0.07,"explain":"Harmonic stack rising from 160 Hz, 16 s long. Road lies 340 m from AV-03.","whyNot":null,"tax":[["Noise",0.93],["Anthropogenic",0.93],["Vehicle",0.93]],"conflict":false}'::jsonb, false),
  ('OBS-1218-0341', '2026-12-18T23:41:07+05:30', 'doddabetta', 'leopard', 'ambiguous', 'ambiguous', 'image', 0.52, null, null, 'F-DB03-2341', null, '{"audio":null,"image":{"label":"Indian leopard","conf":0.52,"lowq":true},"habitat":{"text":"Summit shola — fits","conf":0.8},"uncertainty":0.48,"explain":"Subject is half behind a trunk; only hindquarters and tail are visible. Rosettes cannot be confirmed under IR.","whyNot":{"sp":"sambar","delta":"long tail, low body"},"tax":[["Mammalia",0.99],["Carnivora",0.9],["Felidae",0.72],["Panthera",0.55],["?",0.52]],"conflict":false}'::jsonb, false),
  ('OBS-1218-0330', '2026-12-18T19:52:36+05:30', 'bangitappal', 'u07', 'unknown', 'unknown', 'audio', 0.44, 'R-BT02-1952', 'b1', null, 'U-07', '{"audio":{"label":"Raorchestes sp. (U-07)","conf":0.44},"image":null,"habitat":{"text":"Shola stream, dusk — fits","conf":0.86},"uncertainty":0.56,"explain":"Same pulse structure as U-07 at Upper Bhavani, 9 km away. Third site this month.","whyNot":{"sp":"rtin","thisF":[3.7,4.7],"refF":[2.6,3.3],"delta":"+1.0 kHz · faster pulse rate"},"tax":[["Amphibia",0.99],["Anura",0.98],["Rhacophoridae",0.9],["Raorchestes",0.71],["?",0.44]],"conflict":false}'::jsonb, false),
  ('OBS-1218-0311', '2026-12-18T16:48:19+05:30', 'mukurthi', 'wbs', 'known', 'known', 'audio', 0.84, 'R-MK01-1648', 's1', null, null, '{"audio":{"label":"White-bellied sholakili","conf":0.84},"image":null,"habitat":{"text":"Ridge shola — fits","conf":0.9},"uncertainty":0.16,"explain":"Scratchy, wide-ranging phrases of 3–6 notes. Endemic to shola above 1,800 m.","whyNot":{"sp":"mwt","thisF":[2.6,6.2],"refF":[1.4,2.8],"delta":"+1.9 kHz · scratchier"},"tax":[["Aves",0.99],["Passeriformes",0.98],["Muscicapidae",0.94],["Sholicola",0.88],["S. albiventris",0.84]],"conflict":false}'::jsonb, false),
  ('OBS-1218-0302', '2026-12-18T17:26:40+05:30', 'doddabetta', 'tahr', 'ambiguous', 'ambiguous', 'image', 0.71, null, null, 'F-DB02-1726', null, '{"audio":null,"image":{"label":"Nilgiri tahr","conf":0.71},"habitat":{"text":"Summit, 2,637 m — 4.2 km outside known range","conf":0.38},"uncertainty":0.29,"explain":"Image model is fairly sure, but habitat model flags this as outside the 2025 range. Could be a dispersing animal, or a feral goat.","whyNot":{"sp":"sambar","delta":"horn curve, size"},"tax":[["Mammalia",0.99],["Artiodactyla",0.98],["Bovidae",0.9],["Nilgiritragus",0.74],["N. hylocrius",0.71]],"conflict":false}'::jsonb, true),
  ('OBS-1218-0296', '2026-12-18T14:02:48+05:30', 'upperbhavani', 'trigger', 'noise', 'noise', 'image', 0.97, null, null, 'F-UB01-1402', null, '{"audio":null,"image":{"label":"Empty frame","conf":0.97},"habitat":{"text":"Not applicable","conf":0},"uncertainty":0.03,"explain":"Grass movement triggered the sensor in wind. No animal in any of the 3 burst frames.","whyNot":null,"tax":[["Noise",0.97],["False trigger",0.97]],"conflict":false}'::jsonb, false);
insert into public.queue_items (id, rank, kind, likely_group, novelty, times_heard, site_count, eco_fit, status, reviewer_name, reason, site_ids) values
  ('U-07', 1, 'cluster', 'Raorchestes sp.', 0.88, 214, 3, 0.81, 'New', 'S. Menon', 'Recurs nightly at 3 sites, no match in reference library', array['upperbhavani','avalanche','bangitappal']::text[]),
  ('U-12', 2, 'cluster', 'Leiothrichidae sp.', 0.79, 37, 2, 0.74, 'Under review', 'N. Thomas', 'Dawn only; +1.8 kHz vs M. cachinnans, stable across 9 days', array['avalanche','mukurthi']::text[]),
  ('OBS-1218-0302', 3, 'obs', 'Nilgiri tahr — range', 0.66, 1, 1, 0.38, 'New', 'A. Kurian', 'Image at Doddabetta 2,637 m, 4.2 km outside 2025 range', array['doddabetta']::text[]),
  ('U-15', 4, 'cluster', 'Rhacophoridae ?', 0.61, 19, 1, 0.69, 'Under review', 'S. Menon', 'Only after rain >12 mm; single stream at Bangitappal', array['bangitappal']::text[]),
  ('OBS-1219-0391', 5, 'obs', 'Anthus sp. — conflict', 0.42, 3, 1, 0.77, 'New', 'N. Thomas', 'Audio and image disagree: A. nilghiriensis vs A. rufulus', array['mukurthi']::text[]),
  ('U-03', 6, 'cluster', 'Gryllidae ?', 0.47, 506, 4, 0.55, 'Under review', null, 'Broadband trill, likely insect; 61% overlap with chorus band', array['upperbhavani','avalanche','mukurthi','bangitappal']::text[]),
  ('U-18', 7, 'cluster', 'Unresolved', 0.39, 12, 2, 0.12, 'Dismissed', 'A. Kurian', 'Matches recorder AV-03 power-supply hum, 50 Hz harmonics', array['avalanche','upperbhavani']::text[]);
insert into public.notes (observation_id, author_name, author_meta, created_at, body) values
  ('OBS-1219-0415', 'A. Kurian', 'Forest department', '2026-12-19T08:05:00+05:30', 'Range staff walked the Avalanche shola edge at 07:30. Heard laughingthrush groups; nothing that stood out by ear. Drizzle until 06:15.'),
  ('OBS-1219-0415', 'S. Menon', 'Taxonomist', '2026-12-19T09:40:00+05:30', 'Pitch shift is consistent across 37 detections, which argues against a recorder artefact. Want a directional recording before we name anything.'),
  ('OBS-1219-0415', 'N. Thomas', 'Field researcher', '2026-12-19T10:12:00+05:30', 'Moved CT-AV-04 20 m towards the shola so it covers the dawn perch. Next card pull on 23 Dec.'),
  ('OBS-1219-0391', 'S. Menon', 'Taxonomist', '2026-12-19T09:52:00+05:30', 'Sources disagree and the frame is too blurred to settle it. Leaning on the call and habitat for now; I would not confirm without a second recording.'),
  ('OBS-1219-0377', 'S. Menon', 'Taxonomist', '2026-12-19T09:31:00+05:30', 'Third site for U-07 this month. Pulse rate is outside anything in our Raorchestes library.');
insert into public.season_stats (key, value) values
  ('known_clusters', '[["nlt",[47,30],46],["mwt",[31,47],40],["nfc",[64,21],34],["nlp",[70,55],30],["rtin",[21,71],42],["wbs",[42,61],32],["nwp",[83,36],26],["gjf",[56,74],30]]'::jsonb),
  ('noise_clouds', '[["Rain",[10,15]],["Wind",[26,8]],["Insect chorus",[95,60]],["Vehicle",[93,93]]]'::jsonb);
commit;
