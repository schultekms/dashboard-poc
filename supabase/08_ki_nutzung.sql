-- 08_ki_nutzung.sql
-- Zählt KI-Anfragen pro Person und Tag (UTC) für die Edge Function "ki".
-- ki_zaehlen() prüft zugleich den Login: ohne gültige Anmeldung schlägt sie fehl.

create table if not exists public.ki_nutzung (
  user_id   uuid not null references auth.users(id) on delete cascade,
  tag       date not null default (now() at time zone 'utc')::date,
  anfragen  integer not null default 0,
  primary key (user_id, tag)
);
alter table public.ki_nutzung enable row level security;

drop policy if exists "eigene KI-Nutzung lesen" on public.ki_nutzung;
create policy "eigene KI-Nutzung lesen"
  on public.ki_nutzung for select to authenticated
  using (user_id = (select auth.uid()));
-- Keine insert/update-Policies: Gezählt wird nur über ki_zaehlen().

create or replace function public.ki_zaehlen()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user   uuid := auth.uid();
  v_anzahl integer;
begin
  if v_user is null then
    raise exception 'nicht angemeldet' using errcode = '28000';
  end if;
  insert into public.ki_nutzung (user_id, tag, anfragen)
  values (v_user, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, tag) do update set anfragen = public.ki_nutzung.anfragen + 1
  returning anfragen into v_anzahl;
  return v_anzahl;
end;
$$;
revoke all on function public.ki_zaehlen() from public, anon;
grant execute on function public.ki_zaehlen() to authenticated;

-- Übersicht im SQL Editor:
-- select u.email, n.tag, n.anfragen from public.ki_nutzung n
-- join auth.users u on u.id = n.user_id order by n.tag desc, n.anfragen desc;
