-- STEP 25 — Year levels that move up by themselves every school year.
--   year_level  = the year level a person was set to (-1 = adult / not at school, 0 = Prep/Kindy, 1-12 = Year 1-12)
--   year_set_in = the school year that level was for. In later years the app adds one level per year,
--                 so Year 6 in 2026 shows as Year 7 in 2027 with nothing to do. Change it any time (e.g. repeating a year).
-- Only teachers and directors can change year levels; students cannot change their own.
-- Run in the Supabase SQL Editor after steps 1-24. Safe to run more than once.

alter table public.profiles add column if not exists year_level smallint;
alter table public.profiles add column if not exists year_set_in smallint;

create or replace function public._profiles_year_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_staff() or public.is_director() then return new; end if;
  new.year_level := old.year_level;
  new.year_set_in := old.year_set_in;
  return new;
end $$;
drop trigger if exists profiles_year_guard on public.profiles;
create trigger profiles_year_guard before update on public.profiles
  for each row execute function public._profiles_year_guard();

select 'Step 25 done — year levels ready' as result;
