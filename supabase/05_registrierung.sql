-- 05_registrierung.sql
-- Selbst-Registrierung per Domain (z. B. *@nottuln.de) und Zuordnungs-Funktion
-- für das Einladungs-Skript. Im Supabase SQL Editor einmal ausführen.

-- Kommune Nottuln anlegen (AGS bei Bedarf ergänzen)
insert into public.kommunen (name)
select 'Nottuln' where not exists (select 1 from public.kommunen where name = 'Nottuln');

-- Welche E-Mail-Domain gehört zu welcher Kommune?
create table if not exists public.kommune_domains (
  domain      text primary key check (domain = lower(domain)),
  kommune_id  uuid not null references public.kommunen(id) on delete cascade
);
alter table public.kommune_domains enable row level security;
-- Keine Policies: Die Liste ist aus dem Browser nicht lesbar.

insert into public.kommune_domains (domain, kommune_id)
select 'nottuln.de', id from public.kommunen where name = 'Nottuln'
on conflict (domain) do nothing;

-- Neue Konten automatisch der Kommune ihrer E-Mail-Domain zuordnen.
-- Konten mit unbekannter Domain bekommen keine Zuordnung und sehen damit keine Daten.
create or replace function public.ordne_nach_domain_zu()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.nutzer_kommune (user_id, kommune_id, rolle)
  select new.id, d.kommune_id, 'leser'
  from public.kommune_domains d
  where d.domain = lower(split_part(new.email, '@', 2))
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists nach_registrierung on auth.users;
create trigger nach_registrierung
  after insert on auth.users
  for each row execute function public.ordne_nach_domain_zu();

-- Prüft vor der Registrierung, ob die Domain zugelassen ist (für die Registrieren-Maske).
-- Gibt nur ja/nein zurück, nicht die Liste.
create or replace function public.domain_erlaubt(email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.kommune_domains
                 where domain = lower(split_part(email, '@', 2)));
$$;
revoke all on function public.domain_erlaubt(text) from public;
grant execute on function public.domain_erlaubt(text) to anon, authenticated;

-- Für das Einladungs-Skript: Nutzer per E-Mail einer Kommune zuordnen.
-- Nur mit dem Secret-Key (service_role) aufrufbar.
create or replace function public.nutzer_zuordnen(p_email text, p_kommune text, p_rolle text default 'leser')
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_kommune uuid;
begin
  select id into v_user from auth.users where lower(email) = lower(p_email);
  if v_user is null then raise exception 'Nutzer % nicht gefunden', p_email; end if;
  select id into v_kommune from public.kommunen where name = p_kommune;
  if v_kommune is null then raise exception 'Kommune % nicht gefunden', p_kommune; end if;
  insert into public.nutzer_kommune (user_id, kommune_id, rolle)
  values (v_user, v_kommune, p_rolle)
  on conflict (user_id, kommune_id) do update set rolle = excluded.rolle;
  return 'ok';
end;
$$;
revoke all on function public.nutzer_zuordnen(text, text, text) from public, anon, authenticated;
grant execute on function public.nutzer_zuordnen(text, text, text) to service_role;

-- Domains später ergänzen:
-- insert into public.kommune_domains (domain, kommune_id)
-- select 'beispielhausen.de', id from public.kommunen where name = 'Beispielhausen';
