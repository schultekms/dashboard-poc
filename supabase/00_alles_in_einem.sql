-- Alle Skripte 01–04 in einem. Im Supabase SQL Editor komplett einfügen und ausführen.

-- ======== 01_schema.sql ========
-- 01_schema.sql
-- Grundtabellen für das Kommunal-Dashboard.
-- Im Supabase SQL-Editor in der Reihenfolge 01 → 04 ausführen.

-- Kommunen (Mandanten)
create table public.kommunen (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  ags         char(8) unique,            -- Amtlicher Gemeindeschlüssel
  created_at  timestamptz not null default now()
);

-- Katalog der Kennzahlen (für alle Kommunen gleich)
create table public.kennzahlen (
  id                 serial primary key,
  code               text not null unique,   -- technischer Schlüssel, z. B. 'einwohner'
  name               text not null,          -- Anzeigename
  einheit            text,                   -- 'Personen', '%', 'Anzahl', 'EUR' …
  thema              text not null,          -- Gruppierung im Dashboard
  aggregation        text not null default 'letzter'
                     check (aggregation in ('summe', 'mittel', 'letzter')),
  hoeher_ist_besser  boolean not null default true  -- steuert Grün/Rot bei Veränderungen
);

-- Messwerte: eine Zeile pro Kommune, Kennzahl und Stichtag
create table public.kennzahl_werte (
  id           bigint generated always as identity primary key,
  kommune_id   uuid not null references public.kommunen(id) on delete cascade,
  kennzahl_id  int  not null references public.kennzahlen(id),
  stichtag     date not null,
  wert         numeric not null,
  quelle       text,
  unique (kommune_id, kennzahl_id, stichtag)
);
create index kennzahl_werte_lookup on public.kennzahl_werte (kommune_id, kennzahl_id, stichtag);

-- Welcher Nutzer darf welche Kommune sehen?
create table public.nutzer_kommune (
  user_id     uuid not null references auth.users(id) on delete cascade,
  kommune_id  uuid not null references public.kommunen(id) on delete cascade,
  rolle       text not null default 'leser' check (rolle in ('leser', 'admin')),
  primary key (user_id, kommune_id)
);

-- ======== 02_rls.sql ========
-- 02_rls.sql
-- Row-Level Security: Jede Person sieht nur die Kommunen, die ihr in
-- nutzer_kommune zugeordnet sind. Das ist die EINZIGE Zugriffskontrolle,
-- weil das Dashboard direkt aus dem Browser auf die Datenbank zugreift.

alter table public.kommunen        enable row level security;
alter table public.kennzahlen      enable row level security;
alter table public.kennzahl_werte  enable row level security;
alter table public.nutzer_kommune  enable row level security;

-- Eigene Zuordnungen lesen
create policy "eigene Zuordnung lesen"
  on public.nutzer_kommune for select to authenticated
  using (user_id = (select auth.uid()));

-- Nur zugeordnete Kommunen lesen
create policy "zugeordnete Kommunen lesen"
  on public.kommunen for select to authenticated
  using (id in (select kommune_id from public.nutzer_kommune
                where user_id = (select auth.uid())));

-- Kennzahlen-Katalog ist für alle Angemeldeten lesbar
create policy "Kennzahlen-Katalog lesen"
  on public.kennzahlen for select to authenticated
  using (true);

-- Werte nur der eigenen Kommunen lesen
create policy "Werte der eigenen Kommunen lesen"
  on public.kennzahl_werte for select to authenticated
  using (kommune_id in (select kommune_id from public.nutzer_kommune
                        where user_id = (select auth.uid())));

-- Bewusst KEINE insert/update/delete-Policies:
-- Geschrieben wird nur über den Import mit dem service_role-Key (umgeht RLS).
-- Nicht angemeldete Besucher (Rolle anon) haben keine Policy und sehen nichts.

-- ======== 03_views.sql ========
-- 03_views.sql
-- Views für das Dashboard. WICHTIG: security_invoker = true, sonst würden
-- die Views mit den Rechten des Erstellers laufen und RLS umgehen.

-- Alle Werte mit Kennzahl-Infos (für Verlaufs-Charts)
create or replace view public.v_kennzahl_werte
with (security_invoker = true) as
select w.kommune_id,
       k.code, k.name, k.einheit, k.thema,
       w.stichtag, w.wert
from public.kennzahl_werte w
join public.kennzahlen k on k.id = w.kennzahl_id;

-- Jeweils letzter Wert pro Kommune und Kennzahl, plus Wert vor einem Jahr
-- (für KPI-Karten)
create or replace view public.v_kennzahl_aktuell
with (security_invoker = true) as
select distinct on (w.kommune_id, k.id)
       w.kommune_id,
       k.code, k.name, k.einheit, k.thema, k.hoeher_ist_besser,
       w.stichtag, w.wert,
       vj.wert as vorjahr_wert
from public.kennzahl_werte w
join public.kennzahlen k on k.id = w.kennzahl_id
left join public.kennzahl_werte vj
       on vj.kommune_id  = w.kommune_id
      and vj.kennzahl_id = w.kennzahl_id
      and vj.stichtag    = (w.stichtag - interval '1 year')::date
order by w.kommune_id, k.id, w.stichtag desc;

-- ======== 04_seed.sql ========
-- 04_seed.sql
-- Fiktive Beispieldaten zum Ausprobieren. Für echte Daten weglassen.

insert into public.kommunen (name, ags) values
  ('Musterstadt',    '99999001'),
  ('Beispielhausen', '99999002');

insert into public.kennzahlen (code, name, einheit, thema, aggregation, hoeher_ist_besser) values
  ('einwohner',   'Einwohner',               'Personen', 'Bevölkerung', 'letzter', true),
  ('alo_quote',   'Arbeitslosenquote',       '%',        'Arbeit',      'mittel',  false),
  ('kita_quote',  'Kita-Betreuungsquote U3', '%',        'Soziales',    'letzter', true),
  ('gewerbe_anm', 'Gewerbeanmeldungen',      'Anzahl',   'Wirtschaft',  'summe',   true);

-- Monatswerte Jan 2023 bis Nov 2026
insert into public.kennzahl_werte (kommune_id, kennzahl_id, stichtag, wert, quelle)
select ko.id, ke.id, g.m::date,
       round((case ke.code
                when 'einwohner'   then b.basis * (1 + 0.0005 * g.i) + (random() - 0.5) * 80
                when 'alo_quote'   then 5.5 + sin(g.i / 2.0) * 0.6 - g.i * 0.01 + (random() - 0.5) * 0.3
                when 'kita_quote'  then 32 + g.i * 0.15 + (random() - 0.5) * 0.5
                when 'gewerbe_anm' then b.basis / 1000.0 + random() * 20
              end)::numeric,
             case when ke.einheit = '%' then 1 else 0 end),
       'Demo-Daten'
from public.kommunen ko
cross join public.kennzahlen ke
cross join lateral (select case ko.name when 'Musterstadt' then 48000 else 21000 end as basis) b
cross join generate_series(date '2023-01-01', date '2026-11-01', interval '1 month')
           with ordinality as g(m, i);

-- Nutzer zuordnen: erst in Supabase unter Authentication → Users anlegen,
-- dann E-Mail unten eintragen und ausführen.
-- insert into public.nutzer_kommune (user_id, kommune_id, rolle)
-- select u.id, k.id, 'leser'
-- from auth.users u, public.kommunen k
-- where u.email = 'name@musterstadt.de' and k.name = 'Musterstadt';
