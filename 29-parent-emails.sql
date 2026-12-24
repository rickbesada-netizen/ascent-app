-- STEP 29 — Email announcements to parents.
-- Lets teachers and directors get the email addresses of the parents linked to a set of students,
-- so an announcement can be emailed to them. Nobody else can call it.
-- Run in the Supabase SQL Editor after steps 1-28. Safe to run more than once.

create or replace function public.parent_emails(students uuid[])
returns table (email text, name text)
language plpgsql security definer set search_path = public stable as $$
begin
  if auth.uid() is null or not (public.is_staff() or public.is_director()) then raise exception 'Only staff can email parents.'; end if;
  return query
    select distinct p.email::text, coalesce(p.display_name, p.email)::text
    from public.parent_links pl
    join public.profiles p on p.id = pl.parent_uid
    where pl.student_id = any(students) and p.email is not null and p.email <> '';
end $$;
revoke all on function public.parent_emails(uuid[]) from public;
grant execute on function public.parent_emails(uuid[]) to authenticated;

select 'Step 29 done — parent emails ready' as result;
