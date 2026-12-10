-- STEP 24 — Directors can remove people.
--   * Remove from a course: takes the person out of that course only (their account stays).
--   * Delete account: removes the person from the whole school, with everything linked to them.
-- Only a director can do either. Nobody can remove a director, and a director cannot remove themselves,
-- so the school is never left without one.
-- Run in the Supabase SQL Editor after steps 1-23. Safe to run more than once.

-- 1) remove someone from one course
drop policy if exists "memberships_delete_director" on public.course_memberships;
create policy "memberships_delete_director" on public.course_memberships for delete to authenticated
  using (public.is_director());

-- 2) delete someone's account from the school
create or replace function public.director_delete_account(target uuid)
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare r text;
begin
  if auth.uid() is null or not public.is_director() then raise exception 'Only a director can remove people.'; end if;
  if target = auth.uid() then raise exception 'You cannot remove your own account.'; end if;
  select role into r from public.profiles where id = target;
  if r is null then raise exception 'That person no longer exists.'; end if;
  if r = 'director' then raise exception 'Directors cannot be removed. Change their role first.'; end if;
  delete from auth.users where id = target;   -- linked rows go with it ("on delete cascade")
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.director_delete_account(uuid) from public;
grant execute on function public.director_delete_account(uuid) to authenticated;

select 'Step 24 done — directors can remove people' as result;
