-- STEP 23 — "My websites" list: sites you own that Ascent may show through the protected relay
-- (blocks right-click, link-dragging and open-in-new-tab on your pages WITHOUT changing your website).
-- Run in the Supabase SQL Editor AFTER steps 16-22 (it needs step 17's secret). Safe to run more than once.
create table if not exists public.own_sites (
  host text primary key,
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.own_sites enable row level security;
drop policy if exists "own_sites_select" on public.own_sites;
create policy "own_sites_select" on public.own_sites for select to authenticated using (public.is_staff());
drop policy if exists "own_sites_insert" on public.own_sites;
create policy "own_sites_insert" on public.own_sites for insert to authenticated with check (public.is_staff() and added_by = auth.uid());
drop policy if exists "own_sites_delete" on public.own_sites;
create policy "own_sites_delete" on public.own_sites for delete to authenticated using (public.is_director());

-- Big third-party platforms can never be on the list (they are not your websites; use their own embed links instead).
delete from public.own_sites where host ~* '(^|\.)(youtube\.com|youtu\.be|googlevideo\.com|google\.com|netflix\.com|disneyplus\.com|hulu\.com|primevideo\.com|amazon\.com|vimeo\.com|facebook\.com|instagram\.com|tiktok\.com|twitter\.com|x\.com|spotify\.com|twitch\.tv|reddit\.com|wikipedia\.org)$';

-- Returns a signed 4-hour relay ticket, but only for websites on your list.
create or replace function public.own_site_relay(p_url text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare h text; sec text; exp bigint; sig text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  h := lower(substring(p_url from '^https://([^/:?#]+)'));
  if h is null then raise exception 'Only https addresses can be protected'; end if;
  if h ~* '(^|\.)(youtube\.com|youtu\.be|googlevideo\.com|google\.com|netflix\.com|disneyplus\.com|hulu\.com|primevideo\.com|amazon\.com|vimeo\.com|facebook\.com|instagram\.com|tiktok\.com|twitter\.com|x\.com|spotify\.com|twitch\.tv|reddit\.com|wikipedia\.org)$' then raise exception 'The protected relay is only for your own websites'; end if;
  if not exists (select 1 from public.own_sites s where h = s.host or h like '%.' || s.host) then
    raise exception 'This website is not on your list';
  end if;
  select secret into sec from public.reward_secret where id = 1;
  exp := extract(epoch from now())::bigint + 4 * 3600;
  sig := encode(extensions.hmac('relay|' || p_url || '|' || exp::text, sec, 'sha256'), 'hex');
  return jsonb_build_object('u', p_url, 'exp', exp, 'sig', sig);
end $$;
revoke all on function public.own_site_relay(text) from public;
grant execute on function public.own_site_relay(text) to authenticated;
select 'Step 23 done — my websites list ready' as result;
