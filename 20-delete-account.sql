-- STEP 20 — Let a signed-in person delete their own account (required by Google Play and the App Store).
-- Run in the Supabase SQL Editor after steps 1-19. Safe to run more than once.
-- Everything linked to the account is removed by the existing "on delete cascade" links.
-- Directors cannot delete themselves here (so the school is never left without one).
create or replace function public.delete_my_account()
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare me uuid := auth.uid(); r text;
begin
  if me is null then raise exception 'Not signed in'; end if;
  select role into r from public.profiles where id = me;
  if r = 'director' then
    raise exception 'Directors cannot delete their account here. Ask Ascent Academy support to transfer the director role first.';
  end if;
  delete from auth.users where id = me;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.delete_my_account() from public;
grant execute on function public.delete_my_account() to authenticated;
select 'Step 20 done — account deletion ready' as result;
