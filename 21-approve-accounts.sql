-- STEP 21 — Account approval: new students AND teachers wait to be admitted.
--   * New student  -> approved by any approved teacher or a director
--   * New teacher  -> approved by a director only
--   * Existing accounts stay approved (nobody is locked out).
-- ALSO FIXES a security gap: before this, a user could edit their own profile row and make
-- themselves a director/approved. Now role and approved can only be changed by the people above.
-- Run in the Supabase SQL Editor after steps 1-20. Safe to run more than once.

-- 1) new students start unapproved
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare requested_role text; supplied_code text; final_role text;
        teacher_code constant text := 'ASCENT-TEACH-2026';
begin
  requested_role := coalesce(new.raw_user_meta_data->>'role', 'student');
  supplied_code := new.raw_user_meta_data->>'teacher_code';
  if requested_role = 'teacher' and supplied_code = teacher_code then final_role := 'teacher';
  else final_role := 'student'; end if;
  insert into public.profiles (id, email, display_name, role, approved)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'display_name', new.email), final_role, false)
  on conflict (id) do nothing;
  return new;
end $$;

-- 2) who may edit whose profile
drop policy if exists "profiles_update_staff" on public.profiles;
create policy "profiles_update_staff" on public.profiles for update to authenticated
  using (public.is_director() or (public.is_staff() and role = 'student'))
  with check (public.is_director() or (public.is_staff() and role = 'student'));

create or replace function public._profiles_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_director() then return new; end if;   -- server / director: allowed
  new.role := old.role;                                                       -- nobody else changes roles
  new.email := old.email;
  if auth.uid() = old.id then new.approved := old.approved; end if;           -- nobody approves themselves
  return new;
end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles
  for each row execute function public._profiles_guard();

select 'Step 21 done — students and teachers now need approval' as result;
