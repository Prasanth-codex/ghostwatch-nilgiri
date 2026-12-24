-- Closes a leak: students could not see a leopard observation, but could still read its camera-trap photo, recording,
-- notes, queue entry and stored files, which name the site.
-- For a database that is already set up: Supabase > SQL Editor > Run. Keeps all data, safe to run twice.
-- (setup.sql already includes this, but setup.sql deletes and rebuilds every table.)
begin;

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

revoke execute on function public.hidden_observation(text), public.hidden_frame(text, text), public.hidden_recording(text, jsonb) from public, anon, authenticated;
grant execute on function public.hidden_observation(text), public.hidden_frame(text, text), public.hidden_recording(text, jsonb) to authenticated;

drop policy if exists "read" on public.recordings;
create policy "read" on public.recordings       for select to authenticated using (not public.hidden_recording(id, events));
drop policy if exists "read" on public.frames;
create policy "read" on public.frames           for select to authenticated using (not public.hidden_frame(id, label));
drop policy if exists "read" on public.queue_items;
create policy "read" on public.queue_items      for select to authenticated using (not public.hidden_observation(id));
drop policy if exists "read" on public.notes;
create policy "read" on public.notes            for select to authenticated using (not public.hidden_observation(observation_id));
drop policy if exists "read" on public.status_changes;
create policy "read" on public.status_changes   for select to authenticated using (not public.hidden_observation(observation_id));
drop policy if exists "read" on public.range_flag_votes;
create policy "read" on public.range_flag_votes for select to authenticated using (not public.hidden_observation(observation_id));
drop policy if exists "write own" on public.notes;
create policy "write own" on public.notes for insert to authenticated
  with check (public.is_approved() and author_id = auth.uid() and not public.hidden_observation(observation_id));
drop policy if exists "canopy read media" on storage.objects;
create policy "canopy read media" on storage.objects for select to authenticated
  using ((bucket_id in ('recordings', 'frames') and public.can_review())
         -- other accounts: only files behind a photo or recording they can see (the policies above apply inside these checks)
         or (bucket_id = 'frames' and exists (select 1 from public.frames f where f.image_path = name))
         or (bucket_id = 'recordings' and exists (select 1 from public.recordings r where r.audio_path = name)));

commit;
