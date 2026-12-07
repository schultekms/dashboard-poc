-- 06_alle_sehen_alles.sql
-- Es werden nur öffentlich zugängliche Informationen verarbeitet.
-- Deshalb: Jede angemeldete Person sieht alle Kommunen und alle Werte.
-- Nicht angemeldete Besucher sehen weiterhin nichts.
-- Schreiben bleibt wie bisher dem Secret-Key / SQL Editor vorbehalten.

drop policy if exists "zugeordnete Kommunen lesen" on public.kommunen;
drop policy if exists "alle Kommunen lesen" on public.kommunen;
create policy "alle Kommunen lesen"
  on public.kommunen for select to authenticated
  using (true);

drop policy if exists "Werte der eigenen Kommunen lesen" on public.kennzahl_werte;
drop policy if exists "alle Werte lesen" on public.kennzahl_werte;
create policy "alle Werte lesen"
  on public.kennzahl_werte for select to authenticated
  using (true);

-- Die Tabelle nutzer_kommune bleibt bestehen, wird für die Sichtbarkeit aber nicht
-- mehr gebraucht. Neue Nutzer müssen keiner Kommune mehr zugeordnet werden.
