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
