-- STEP 30 — Absence messages to parents (email and SMS) and "away" students.
--   * Parent mobile numbers: on student contacts (set by staff) and on parent accounts (set by the parent).
--   * "Away until": a student who is away (e.g. overseas for 4 weeks) gets no absence messages until that date.
--   * Works for class-list students too (they have no account yet).
-- Run in the Supabase SQL Editor after steps 1-29. Safe to run more than once.

alter table public.student_contacts add column if not exists parent_phone text;
alter table public.student_contacts add column if not exists away_until date;
alter table public.student_contacts add column if not exists away_note text;
alter table public.profiles add column if not exists phone text;

-- let contacts and the absence log hold class-list students as well as accounts
do $$
declare r record;
begin
  for r in
    select con.conname, rel.relname
    from pg_constraint con join pg_class rel on rel.oid = con.conrelid join pg_namespace n on n.oid = rel.relnamespace
    where n.nspname = 'public' and rel.relname in ('student_contacts', 'absence_emails') and con.contype = 'f'
      and exists (select 1 from unnest(con.conkey) k join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k where a.attname = 'uid')
  loop execute format('alter table public.%I drop constraint %I', r.relname, r.conname); end loop;
end $$;

-- everyone to tell about each student: the contact on file plus linked parent accounts (staff only)
create or replace function public.absence_contacts(students uuid[])
returns table (student_id uuid, email text, phone text, name text, away_until date)
language plpgsql security definer set search_path = public stable as $$
begin
  if auth.uid() is null or not (public.is_staff() or public.is_director()) then raise exception 'Only staff can message parents.'; end if;
  return query
    select sc.uid, nullif(sc.parent_email, '')::text, nullif(sc.parent_phone, '')::text, sc.parent_name::text, sc.away_until
      from public.student_contacts sc where sc.uid = any(students)
    union all
    select pl.student_id, nullif(p.email, '')::text, nullif(p.phone, '')::text, p.display_name::text,
           (select sc2.away_until from public.student_contacts sc2 where sc2.uid = pl.student_id)
      from public.parent_links pl join public.profiles p on p.id = pl.parent_uid where pl.student_id = any(students);
end $$;
revoke all on function public.absence_contacts(uuid[]) from public;
grant execute on function public.absence_contacts(uuid[]) to authenticated;

select 'Step 30 done — absence messages ready' as result;
