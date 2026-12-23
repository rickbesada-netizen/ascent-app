-- STEP 26 — Class-list students: students you add by name, before they have an account.
--   * They show in People, Attendance, Points and Grades straight away, so you can mark attendance and give points.
--   * When the student later makes an account, use "Link to their account" on the People page:
--     their attendance and points move onto the account and the class-list entry disappears.
--   * Only directors can add, link or remove class-list students. Teachers and directors can see them.
-- Run in the Supabase SQL Editor after steps 1-25. Safe to run more than once.

create table if not exists public.roster_students (
  id uuid primary key default gen_random_uuid(),
  course_key text not null default 'builtin',          -- 'builtin' = Self-Development School, otherwise a course id
  first_name text not null,
  last_name text not null default '',
  year_level smallint,                                   -- same meaning as profiles.year_level (step 25)
  year_set_in smallint,
  linked_uid uuid references auth.users(id) on delete set null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.roster_students enable row level security;

drop policy if exists "roster_select_staff" on public.roster_students;
create policy "roster_select_staff" on public.roster_students for select to authenticated
  using (public.is_staff() or public.is_director());
drop policy if exists "roster_insert_director" on public.roster_students;
create policy "roster_insert_director" on public.roster_students for insert to authenticated
  with check (public.is_director());
drop policy if exists "roster_update_director" on public.roster_students;
create policy "roster_update_director" on public.roster_students for update to authenticated
  using (public.is_director()) with check (public.is_director());
drop policy if exists "roster_delete_director" on public.roster_students;
create policy "roster_delete_director" on public.roster_students for delete to authenticated
  using (public.is_director());

-- Attendance and points used to accept only people with accounts. Let them also hold class-list students.
do $$
declare r record;
begin
  for r in
    select con.conname, rel.relname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace n on n.oid = rel.relnamespace
    where n.nspname = 'public' and rel.relname in ('class_attendance', 'point_awards') and con.contype = 'f'
      and exists (select 1 from unnest(con.conkey) k join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k where a.attname = 'uid')
  loop
    execute format('alter table public.%I drop constraint %I', r.relname, r.conname);
  end loop;
end $$;

-- Without those links, clean up by hand when an account or a class-list student is deleted.
create or replace function public._cleanup_student_records()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.class_attendance where uid = old.id;
  delete from public.point_awards where uid = old.id;
  return old;
end $$;
drop trigger if exists profiles_cleanup_records on public.profiles;
create trigger profiles_cleanup_records after delete on public.profiles
  for each row execute function public._cleanup_student_records();
drop trigger if exists roster_cleanup_records on public.roster_students;
create trigger roster_cleanup_records after delete on public.roster_students
  for each row execute function public._cleanup_student_records();

-- Move a class-list student's attendance and points onto their new account.
create or replace function public.link_roster_student(roster uuid, account uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a int; p int;
begin
  if auth.uid() is null or not public.is_director() then raise exception 'Only a director can link students.'; end if;
  if not exists (select 1 from public.roster_students where id = roster and linked_uid is null) then raise exception 'That class-list student is already linked or no longer exists.'; end if;
  if not exists (select 1 from public.profiles where id = account) then raise exception 'That account does not exist.'; end if;
  -- where both already have attendance for the same class and day, keep the account's
  delete from public.class_attendance r using public.class_attendance acc
    where r.uid = roster and acc.uid = account and acc.course_key = r.course_key and acc.att_date = r.att_date;
  update public.class_attendance set uid = account where uid = roster; get diagnostics a = row_count;
  update public.point_awards set uid = account where uid = roster; get diagnostics p = row_count;
  update public.profiles set year_level = coalesce(profiles.year_level, rs.year_level), year_set_in = coalesce(profiles.year_set_in, rs.year_set_in)
    from public.roster_students rs where rs.id = roster and profiles.id = account;
  update public.roster_students set linked_uid = account where id = roster;
  return jsonb_build_object('ok', true, 'attendance', a, 'points', p);
end $$;
revoke all on function public.link_roster_student(uuid, uuid) from public;
grant execute on function public.link_roster_student(uuid, uuid) to authenticated;

-- The students you sent on 23 Dec 2026 (Self-Development School). Year levels are set in the app.
insert into public.roster_students (course_key, first_name, last_name)
select 'builtin', v.f, v.l from (values
  ('Abenzer', ''), ('Anastasius', 'Awad'), ('Ayden', 'Ibrahim'), ('Christopher', 'Abdelmeseeh'), ('Daniel', ''),
  ('Daniel', 'Ghaly'), ('David', 'Sidhom'), ('David', 'Ibrahim'), ('Eyuel', 'Asgedom'), ('Gabriel', 'Henen'),
  ('George', 'Matta'), ('Hovig', 'Youssef'), ('Jayden', 'Moussa'), ('John', 'Hana'), ('John', 'Hanna'),
  ('Kirous', 'Masoud'), ('Mena', 'Hanna'), ('Mikel', 'Mehany'), ('Raphael', 'Yacoub')
) as v(f, l)
where not exists (select 1 from public.roster_students r where r.course_key = 'builtin' and r.first_name = v.f and r.last_name = v.l);

select 'Step 26 done — class-list students ready (' || (select count(*) from public.roster_students where linked_uid is null) || ' on the list)' as result;
