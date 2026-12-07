-- 07_dashboard_stand.sql
-- Datenstände für das Finanz-Benchmarking-Dashboard.
-- Die Daten werden als unveränderter JSON-Text gespeichert (genau wie in der HTML-Datei),
-- damit das Dashboard sie 1:1 verarbeiten kann. Hochgeladen von scripts/dashboard_hochladen.py.

create table if not exists public.dashboard_stand (
  id              bigint generated always as identity primary key,
  hochgeladen_am  timestamptz not null default now(),
  erzeugt         text,     -- meta.erzeugt aus dem Dashboard-Build
  vermerk         text,     -- meta.vermerk, z. B. "Prototyp 3 (PR #66), Schnappschuss 28.11.2026"
  db_datei        text,     -- Schnappschuss-Datei der Projektdatenbank
  db_sha256       text,     -- Prüfsumme des Schnappschusses
  werte_gesamt    integer,
  daten_text      text not null  -- der komplette JSON-Block
);

alter table public.dashboard_stand enable row level security;

drop policy if exists "angemeldete lesen Dashboard-Stand" on public.dashboard_stand;
create policy "angemeldete lesen Dashboard-Stand"
  on public.dashboard_stand for select to authenticated
  using (true);

-- Übersicht ohne die großen Daten (für den SQL Editor)
create or replace view public.dashboard_staende
with (security_invoker = true) as
select id, hochgeladen_am, erzeugt, vermerk, db_datei, db_sha256, werte_gesamt,
       round(length(daten_text) / 1024.0 / 1024.0, 1) as mb
from public.dashboard_stand
order by id desc;
