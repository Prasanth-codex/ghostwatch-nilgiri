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
