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
