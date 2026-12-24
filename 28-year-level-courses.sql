-- STEP 28 — Year-level courses: a course can be set to "Year 4", "Year 5" and so on.
--   Every student whose year level matches is put in that course automatically, including class-list students.
--   When the school year changes they move up, so they leave the Year 4 course and join the Year 5 course by themselves.
--   Students you added to a course by hand are never removed by this.
-- Run in the Supabase SQL Editor after steps 1-27. Safe to run more than once.

alter table public.courses add column if not exists year_level smallint;
alter table public.course_memberships add column if not exists auto boolean not null default false;

-- the school year the app is showing: from 1 December it is already next year
create or replace function public.current_school_year()
returns int language sql stable as $$
  select (extract(year from (now() at time zone 'Australia/Sydney')) + case when extract(month from (now() at time zone 'Australia/Sydney')) = 12 then 1 else 0 end)::int;
$$;

-- put each account in the course for its year level, and take auto-added people out when they move up
create or replace function public._sync_year_courses_core()
returns jsonb language plpgsql security definer set search_path = public as $$
declare yr int := public.current_school_year(); added int := 0; removed int := 0;
begin
  with want as (
    select c.id as course_id, p.id as uid
    from public.courses c
    join public.profiles p on p.role = 'student' and p.approved and p.year_level is not null and p.year_level >= 0
      and p.year_level + (yr - coalesce(p.year_set_in, yr)) = c.year_level
    where c.year_level is not null
  ), ins as (
    insert into public.course_memberships (course_id, uid, role, approved, auto)
    select w.course_id, w.uid, 'student', true, true from want w
    where not exists (select 1 from public.course_memberships m where m.course_id = w.course_id and m.uid = w.uid)
    returning 1
  )
  select count(*) into added from ins;
  with gone as (
    delete from public.course_memberships m
    where m.auto and not exists (
      select 1 from public.courses c join public.profiles p on p.id = m.uid
      where c.id = m.course_id and c.year_level is not null and p.year_level is not null and p.year_level >= 0
        and p.year_level + (yr - coalesce(p.year_set_in, yr)) = c.year_level)
    returning 1
  )
  select count(*) into removed from gone;
  return jsonb_build_object('ok', true, 'added', added, 'removed', removed, 'school_year', yr);
end $$;
revoke all on function public._sync_year_courses_core() from public, anon, authenticated;

create or replace function public.sync_year_courses()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not (public.is_staff() or public.is_director()) then raise exception 'Only staff can do this.'; end if;
  return public._sync_year_courses_core();
end $$;
revoke all on function public.sync_year_courses() from public;
grant execute on function public.sync_year_courses() to authenticated;

-- run it whenever a year level or a course's year changes
create or replace function public._sync_year_courses_trg()
returns trigger language plpgsql security definer set search_path = public as $$
begin perform public._sync_year_courses_core(); return null; end $$;
drop trigger if exists profiles_year_sync on public.profiles;
create trigger profiles_year_sync after update of year_level, year_set_in, approved, role on public.profiles
  for each statement execute function public._sync_year_courses_trg();
drop trigger if exists courses_year_sync on public.courses;
create trigger courses_year_sync after insert or update of year_level on public.courses
  for each statement execute function public._sync_year_courses_trg();

-- and once a day, so everyone moves up on the first day of the new school year (needs the pg_cron extension;
-- if this line errors, turn on pg_cron in Database > Extensions and run it again, or ignore it: the app also syncs when you open Courses)
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('ascent-year-courses') where exists (select 1 from cron.job where jobname = 'ascent-year-courses');
    perform cron.schedule('ascent-year-courses', '5 13 * * *', 'select public._sync_year_courses_core()');
  end if;
end $$;

select public._sync_year_courses_core();
select 'Step 28 done — year-level courses ready' as result;
