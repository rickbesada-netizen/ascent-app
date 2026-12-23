-- STEP 27 — Invite links, student photos and parent accounts.
--   * Every class-list student gets two private links: one for the student, one for their parents.
--     The student opens theirs, makes an account (or logs in) and is joined to their name automatically:
--     their attendance, points, year level and photo move onto the account, and they are approved straight away.
--     A parent opens the parent link, makes an account and is linked to that child.
--   * Parents get a "parent" account: they only see their own children's progress (points, attendance, year level).
--   * Teachers and directors can set each student's photo. Photos are private: only staff, the student and
--     their linked parents can see them.
-- Run in the Supabase SQL Editor after steps 1-26. Safe to run more than once.

-- 1) invite codes and photos
alter table public.roster_students add column if not exists invite_code text;
alter table public.roster_students add column if not exists parent_code text;
alter table public.roster_students add column if not exists photo_path text;
update public.roster_students set invite_code = replace(gen_random_uuid()::text, '-', '') where invite_code is null;
update public.roster_students set parent_code = replace(gen_random_uuid()::text, '-', '') where parent_code is null;
alter table public.roster_students alter column invite_code set default replace(gen_random_uuid()::text, '-', '');
alter table public.roster_students alter column parent_code set default replace(gen_random_uuid()::text, '-', '');
create unique index if not exists roster_invite_code_key on public.roster_students (invite_code);
create unique index if not exists roster_parent_code_key on public.roster_students (parent_code);
alter table public.profiles add column if not exists photo_path text;

-- 2) allow a "parent" role (works whether role is a text column with a check, or an enum)
do $$
declare t text; c record;
begin
  select data_type into t from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'role';
  if t = 'USER-DEFINED' then
    execute (select format('alter type %s add value if not exists %L', atttypid::regtype, 'parent')
             from pg_attribute where attrelid = 'public.profiles'::regclass and attname = 'role');
  else
    for c in select conname from pg_constraint
             where conrelid = 'public.profiles'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%role%'
    loop execute format('alter table public.profiles drop constraint %I', c.conname); end loop;
    alter table public.profiles add constraint profiles_role_check check (role in ('student', 'teacher', 'director', 'parent'));
  end if;
end $$;

-- 3) which parent belongs to which child (child = class-list id, or their account once linked)
create table if not exists public.parent_links (
  parent_uid uuid not null references auth.users(id) on delete cascade,
  student_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (parent_uid, student_id)
);
alter table public.parent_links enable row level security;
drop policy if exists "parent_links_select" on public.parent_links;
create policy "parent_links_select" on public.parent_links for select to authenticated
  using (parent_uid = auth.uid() or public.is_staff() or public.is_director());
drop policy if exists "parent_links_delete_director" on public.parent_links;
create policy "parent_links_delete_director" on public.parent_links for delete to authenticated
  using (public.is_director());

-- parents can read their own children's records
drop policy if exists "attendance_select_parent" on public.class_attendance;
create policy "attendance_select_parent" on public.class_attendance for select to authenticated
  using (exists (select 1 from public.parent_links pl where pl.parent_uid = auth.uid() and pl.student_id = class_attendance.uid));
drop policy if exists "awards_select_parent" on public.point_awards;
create policy "awards_select_parent" on public.point_awards for select to authenticated
  using (exists (select 1 from public.parent_links pl where pl.parent_uid = auth.uid() and pl.student_id = point_awards.uid));
drop policy if exists "roster_select_parent" on public.roster_students;
create policy "roster_select_parent" on public.roster_students for select to authenticated
  using (exists (select 1 from public.parent_links pl where pl.parent_uid = auth.uid() and pl.student_id = roster_students.id));
drop policy if exists "profiles_select_parent" on public.profiles;
create policy "profiles_select_parent" on public.profiles for select to authenticated
  using (exists (select 1 from public.parent_links pl where pl.parent_uid = auth.uid() and pl.student_id = profiles.id));

-- 4) linking a class-list student to an account also moves parents and the photo (replaces step 26's version)
create or replace function public._link_roster(roster uuid, account uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a int; p int;
begin
  delete from public.class_attendance r using public.class_attendance acc
    where r.uid = roster and acc.uid = account and acc.course_key = r.course_key and acc.att_date = r.att_date;
  update public.class_attendance set uid = account where uid = roster; get diagnostics a = row_count;
  update public.point_awards set uid = account where uid = roster; get diagnostics p = row_count;
  insert into public.parent_links (parent_uid, student_id) select parent_uid, account from public.parent_links where student_id = roster on conflict do nothing;
  delete from public.parent_links where student_id = roster;
  update public.profiles set year_level = coalesce(profiles.year_level, rs.year_level), year_set_in = coalesce(profiles.year_set_in, rs.year_set_in),
         photo_path = coalesce(profiles.photo_path, rs.photo_path)
    from public.roster_students rs where rs.id = roster and profiles.id = account;
  update public.roster_students set linked_uid = account where id = roster;
  return jsonb_build_object('ok', true, 'attendance', a, 'points', p);
end $$;
revoke all on function public._link_roster(uuid, uuid) from public, anon, authenticated;

create or replace function public.link_roster_student(roster uuid, account uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_director() then raise exception 'Only a director can link students.'; end if;
  if not exists (select 1 from public.roster_students where id = roster and linked_uid is null) then raise exception 'That class-list student is already linked or no longer exists.'; end if;
  if not exists (select 1 from public.profiles where id = account) then raise exception 'That account does not exist.'; end if;
  return public._link_roster(roster, account);
end $$;
grant execute on function public.link_roster_student(uuid, uuid) to authenticated;

-- 5) what an invite link is for (shown before signing up: first name only)
create or replace function public.invite_info(code text)
returns jsonb language sql security definer set search_path = public stable as $$
  select coalesce(
    (select jsonb_build_object('kind', 'student', 'name', first_name, 'used', linked_uid is not null) from public.roster_students where invite_code = code),
    (select jsonb_build_object('kind', 'parent', 'name', first_name, 'used', false) from public.roster_students where parent_code = code),
    jsonb_build_object('kind', null));
$$;
grant execute on function public.invite_info(text) to anon, authenticated;

-- 6) use an invite link once signed in
create or replace function public.claim_invite(code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rs public.roster_students; myrole text;
begin
  if me is null then raise exception 'Please log in first.'; end if;
  select role into myrole from public.profiles where id = me;
  select * into rs from public.roster_students where invite_code = code;
  if found then
    if rs.linked_uid = me then return jsonb_build_object('ok', true, 'kind', 'student', 'name', rs.first_name, 'already', true); end if;
    if rs.linked_uid is not null then raise exception 'This invite has already been used. Ask your teacher for a new one.'; end if;
    if myrole in ('teacher', 'director', 'parent') then raise exception 'This is a student invite. Log in with the student''s own account.'; end if;
    perform public._link_roster(rs.id, me);
    update public.profiles set approved = true where id = me;
    return jsonb_build_object('ok', true, 'kind', 'student', 'name', rs.first_name);
  end if;
  select * into rs from public.roster_students where parent_code = code;
  if found then
    if myrole in ('teacher', 'director') then raise exception 'Staff accounts cannot be parent accounts. Use a separate account.'; end if;
    if myrole = 'student' and exists (select 1 from public.roster_students where linked_uid = me) then raise exception 'This is a student''s account. Parents need their own account.'; end if;
    insert into public.parent_links (parent_uid, student_id) values (me, coalesce(rs.linked_uid, rs.id)) on conflict do nothing;
    update public.profiles set role = 'parent', approved = true where id = me;
    return jsonb_build_object('ok', true, 'kind', 'parent', 'name', rs.first_name);
  end if;
  raise exception 'This invite link is not valid. Ask your teacher for a new one.';
end $$;
revoke all on function public.claim_invite(text) from public;
grant execute on function public.claim_invite(text) to authenticated;

-- 7) a parent's children (for the parent home page)
create or replace function public.my_children()
returns table (id uuid, name text, year_level smallint, year_set_in smallint, photo_path text, has_account boolean)
language sql security definer set search_path = public stable as $$
  select r.id, trim(r.first_name || ' ' || r.last_name), r.year_level, r.year_set_in, r.photo_path, false
    from public.parent_links pl join public.roster_students r on r.id = pl.student_id
    where pl.parent_uid = auth.uid() and r.linked_uid is null
  union all
  select p.id, p.display_name, p.year_level, p.year_set_in, p.photo_path, true
    from public.parent_links pl join public.profiles p on p.id = pl.student_id
    where pl.parent_uid = auth.uid();
$$;
grant execute on function public.my_children() to authenticated;

-- 8) private photo storage
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', false) on conflict (id) do nothing;
drop policy if exists "avatars_staff_write" on storage.objects;
create policy "avatars_staff_write" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (public.is_staff() or public.is_director()));
drop policy if exists "avatars_staff_update" on storage.objects;
create policy "avatars_staff_update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (public.is_staff() or public.is_director()));
drop policy if exists "avatars_staff_delete" on storage.objects;
create policy "avatars_staff_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (public.is_staff() or public.is_director()));
drop policy if exists "avatars_read" on storage.objects;
create policy "avatars_read" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (
    public.is_staff() or public.is_director()
    or name = (select photo_path from public.profiles where id = auth.uid())
    or name in (select r.photo_path from public.parent_links pl join public.roster_students r on r.id = pl.student_id where pl.parent_uid = auth.uid())
    or name in (select p.photo_path from public.parent_links pl join public.profiles p on p.id = pl.student_id where pl.parent_uid = auth.uid())
  ));

select 'Step 27 done — invite links, photos and parent accounts ready' as result;
