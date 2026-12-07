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
