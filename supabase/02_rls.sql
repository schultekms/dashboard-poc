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
