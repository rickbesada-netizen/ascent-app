-- STEP 19 — Adds "hide the bottom of the page" next to "hide the top" for rewards that play as a web page.
-- Run in the Supabase SQL Editor AFTER steps 16 and 18. Safe to run more than once.

alter table public.reward_videos add column if not exists crop_bottom int not null default 0;
alter table public.reward_videos drop constraint if exists reward_videos_crop_bottom_check;
alter table public.reward_videos add constraint reward_videos_crop_bottom_check check (crop_bottom between 0 and 400);

drop function if exists public.reward_list(text);
create function public.reward_list(p_key text)
returns table (id uuid, title text, description text, cost int, thumb text, kind text, play_as text,
               active boolean, unlocked boolean, created_at timestamptz, crop_top int, crop_bottom int)
language sql stable security definer set search_path = public as $$
  select v.id, v.title, v.description, v.cost, v.thumb, v.kind, v.play_as, v.active,
         (public.is_staff() or exists (select 1 from public.reward_unlocks u where u.video_id = v.id and u.uid = auth.uid())),
         v.created_at, v.crop_top, v.crop_bottom
    from public.reward_videos v
   where v.course_key = p_key and (v.active or public.is_staff())
   order by v.cost asc, v.created_at asc;
$$;
revoke all on function public.reward_list(text) from public;
grant execute on function public.reward_list(text) to authenticated;

create or replace function public.reward_play(p_video uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.reward_videos; sec text; exp bigint; k text; sig text; sep text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select * into v from public.reward_videos where id = p_video;
  if not found then raise exception 'Not found'; end if;
  if not (public.is_staff() or exists (select 1 from public.reward_unlocks where uid = auth.uid() and video_id = p_video)) then
    raise exception 'Locked: unlock this reward first';
  end if;
  if v.kind = 'storage' then
    return jsonb_build_object('kind', 'storage', 'path', v.source, 'play_as', v.play_as, 'crop_top', v.crop_top, 'crop_bottom', v.crop_bottom);
  end if;
  select secret into sec from public.reward_secret where id = 1;
  exp := extract(epoch from now())::bigint + 4 * 3600;
  k := regexp_replace(v.source, '^https?://[^/]+', '');
  sig := encode(extensions.hmac(auth.uid()::text || '|' || v.id::text || '|' || exp::text || '|' || k, sec, 'sha256'), 'hex');
  sep := case when position('?' in v.source) > 0 then '&' else '?' end;
  return jsonb_build_object('kind', 'site', 'play_as', v.play_as, 'exp', exp, 'crop_top', v.crop_top, 'crop_bottom', v.crop_bottom,
    'url', v.source || sep || 'u=' || auth.uid()::text || '&v=' || v.id::text || '&exp=' || exp::text || '&sig=' || sig);
end $$;
revoke all on function public.reward_play(uuid) from public;
grant execute on function public.reward_play(uuid) to authenticated;

select 'Step 19 done — hide bottom ready' as result;
