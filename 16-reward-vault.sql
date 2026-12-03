-- STEP 16 — Reward Vault: videos students unlock with points.
-- Run in Supabase SQL Editor AFTER steps 1-15. Safe to run more than once.
--
-- How it keeps rewards safe:
--  * The video address/file is stored in a table students cannot read.
--  * Unlocking is done by the server: it works out the student's points itself
--    (marked assignments + quizzes + attendance + teacher-awarded points, same rules as the Points page),
--    subtracts what they already spent, and records the unlock.
--  * Uploaded videos live in a PRIVATE storage bucket; a student can only get a short-lived link
--    for a video they have unlocked.
--  * Videos on a website you own get a signed link that expires after 4 hours and is tied to one student.
--    Your website checks the signature (see the verifier files).

create extension if not exists pgcrypto with schema extensions;

-- ---------- the rewards ----------
create table if not exists public.reward_videos (
  id uuid primary key default gen_random_uuid(),
  course_key text not null default 'builtin',
  title text not null,
  description text,
  cost int not null default 0 check (cost >= 0),
  kind text not null check (kind in ('storage','site')),          -- storage = uploaded file, site = your own website
  play_as text not null default 'video' check (play_as in ('video','page')),
  source text not null,                                           -- storage path, or full https:// address on your website
  thumb text,
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists reward_videos_course_idx on public.reward_videos (course_key);
alter table public.reward_videos enable row level security;
drop policy if exists "reward_videos_staff" on public.reward_videos;
create policy "reward_videos_staff" on public.reward_videos for all to authenticated
  using (public.is_staff()) with check (public.is_staff());
-- (no student policy on purpose: students only ever see what reward_list() returns)

-- ---------- who unlocked what (written only by reward_unlock) ----------
create table if not exists public.reward_unlocks (
  id uuid primary key default gen_random_uuid(),
  uid uuid not null references auth.users(id) on delete cascade,
  video_id uuid not null references public.reward_videos(id) on delete cascade,
  course_key text not null,
  cost int not null,
  created_at timestamptz not null default now(),
  unique (uid, video_id)
);
alter table public.reward_unlocks enable row level security;
drop policy if exists "reward_unlocks_select" on public.reward_unlocks;
create policy "reward_unlocks_select" on public.reward_unlocks for select to authenticated
  using (uid = auth.uid() or public.is_staff());
-- (no insert/update/delete policy: only the functions below can write)

-- ---------- secret used to sign links for your own website ----------
create table if not exists public.reward_secret (
  id int primary key default 1 check (id = 1),
  secret text not null
);
alter table public.reward_secret enable row level security;   -- no policies: nobody can read it directly
insert into public.reward_secret (id, secret) values (1, encode(extensions.gen_random_bytes(32), 'hex'))
  on conflict (id) do nothing;

create or replace function public.reward_get_secret()
returns text language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  return (select secret from public.reward_secret where id = 1);
end $$;
revoke all on function public.reward_get_secret() from public;
grant execute on function public.reward_get_secret() to authenticated;

-- ---------- points a student has EARNED in a class (matches the Points page) ----------
create or replace function public._reward_earned(p_key text, p_uid uuid)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare
  rules jsonb; r_auto boolean; r_assign numeric; r_quiz numeric;
  total numeric := 0; x record; v numeric;
begin
  select coalesce(data->'points_rules', '{}'::jsonb) into rules from public.course_settings where course_key = p_key;
  rules := coalesce(rules, '{}'::jsonb);
  r_auto   := coalesce((rules->>'auto')::boolean, true);
  r_assign := coalesce((rules->>'assign')::numeric, 1);
  r_quiz   := coalesce((rules->>'quiz')::numeric, 1);

  select coalesce(sum(value), 0) into total from public.point_awards where course_key = p_key and uid = p_uid;

  if r_auto then
    for x in select * from public.auto_points(p_key) a where a.uid = p_uid loop
      v := 0;
      if x.kind = 'assignment' then v := x.amount * r_assign;
      elsif x.kind = 'quiz' then v := x.amount * r_quiz;
      elsif x.kind = 'attendance' then
        v := coalesce((rules->>x.label)::numeric,
                      case x.label when 'present' then 1 else 0 end);
      end if;
      total := total + round(v, 2);
    end loop;
  end if;
  return round(total, 2);
end $$;
revoke all on function public._reward_earned(text, uuid) from public;

create or replace function public.reward_balance(p_key text)
returns numeric language sql stable security definer set search_path = public as $$
  select public._reward_earned(p_key, auth.uid())
       - coalesce((select sum(cost) from public.reward_unlocks where uid = auth.uid() and course_key = p_key), 0);
$$;
revoke all on function public.reward_balance(text) from public;
grant execute on function public.reward_balance(text) to authenticated;

-- ---------- what a student may see (never the address/file) ----------
create or replace function public.reward_list(p_key text)
returns table (id uuid, title text, description text, cost int, thumb text, kind text, play_as text,
               active boolean, unlocked boolean, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select v.id, v.title, v.description, v.cost, v.thumb, v.kind, v.play_as, v.active,
         (public.is_staff() or exists (select 1 from public.reward_unlocks u where u.video_id = v.id and u.uid = auth.uid())),
         v.created_at
    from public.reward_videos v
   where v.course_key = p_key and (v.active or public.is_staff())
   order by v.cost asc, v.created_at asc;
$$;
revoke all on function public.reward_list(text) from public;
grant execute on function public.reward_list(text) to authenticated;

-- ---------- spend points to unlock ----------
create or replace function public.reward_unlock(p_video uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.reward_videos; bal numeric;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  select * into v from public.reward_videos where id = p_video and active;
  if not found then raise exception 'That reward is not available'; end if;
  if exists (select 1 from public.reward_unlocks where uid = auth.uid() and video_id = p_video) then
    return jsonb_build_object('ok', true, 'already', true, 'balance', public.reward_balance(v.course_key));
  end if;
  if not public.is_staff() then
    bal := public.reward_balance(v.course_key);
    if bal < v.cost then raise exception 'Not enough points: you have % and need %', bal, v.cost; end if;
  end if;
  insert into public.reward_unlocks (uid, video_id, course_key, cost)
    values (auth.uid(), p_video, v.course_key, case when public.is_staff() then 0 else v.cost end);
  return jsonb_build_object('ok', true, 'balance', public.reward_balance(v.course_key));
end $$;
revoke all on function public.reward_unlock(uuid) from public;
grant execute on function public.reward_unlock(uuid) to authenticated;

-- ---------- get permission to watch ----------
-- Uploaded file  -> returns the private path (the site then asks Storage for a 4-hour link).
-- Your website   -> returns the address with a signed, 4-hour, per-student token added.
create or replace function public.reward_play(p_video uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.reward_videos; sec text; exp bigint; k text; sig text; sep text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select * into v from public.reward_videos where id = p_video;
  if not found then raise exception 'Not found'; end if;
  if not (public.is_staff() or exists (select 1 from public.reward_unlocks where uid = auth.uid() and video_id = p_video)) then
    raise exception 'Locked: unlock this reward first';
  end if;
  if v.kind = 'storage' then
    return jsonb_build_object('kind', 'storage', 'path', v.source, 'play_as', v.play_as);
  end if;
  select secret into sec from public.reward_secret where id = 1;
  exp := extract(epoch from now())::bigint + 4 * 3600;
  k := regexp_replace(v.source, '^https?://[^/]+', '');            -- path + query of your address, without the domain
  sig := encode(extensions.hmac(auth.uid()::text || '|' || v.id::text || '|' || exp::text || '|' || k, sec, 'sha256'), 'hex');
  sep := case when position('?' in v.source) > 0 then '&' else '?' end;
  return jsonb_build_object('kind', 'site', 'play_as', v.play_as, 'exp', exp,
    'url', v.source || sep || 'u=' || auth.uid()::text || '&v=' || v.id::text || '&exp=' || exp::text || '&sig=' || sig);
end $$;
revoke all on function public.reward_play(uuid) from public;
grant execute on function public.reward_play(uuid) to authenticated;

-- ---------- private storage bucket for uploaded videos ----------
insert into storage.buckets (id, name, public)
  values ('reward-videos', 'reward-videos', false)
  on conflict (id) do update set public = false;

drop policy if exists "reward_videos_obj_staff_write" on storage.objects;
create policy "reward_videos_obj_staff_write" on storage.objects for insert to authenticated
  with check (bucket_id = 'reward-videos' and public.is_staff());
drop policy if exists "reward_videos_obj_staff_update" on storage.objects;
create policy "reward_videos_obj_staff_update" on storage.objects for update to authenticated
  using (bucket_id = 'reward-videos' and public.is_staff());
drop policy if exists "reward_videos_obj_staff_delete" on storage.objects;
create policy "reward_videos_obj_staff_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'reward-videos' and public.is_staff());
drop policy if exists "reward_videos_obj_read" on storage.objects;
create policy "reward_videos_obj_read" on storage.objects for select to authenticated
  using (
    bucket_id = 'reward-videos' and (
      public.is_staff() or exists (
        select 1 from public.reward_videos v
          join public.reward_unlocks u on u.video_id = v.id
         where v.kind = 'storage' and v.source = storage.objects.name and u.uid = auth.uid()
      )
    )
  );

select 'Step 16 done — reward vault ready' as result;
