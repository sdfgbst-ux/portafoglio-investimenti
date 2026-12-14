-- Eseguire in Supabase SQL Editor (progetto portafoglio-investimenti):
-- company_data era in sola lettura per gli utenti autenticati.
create policy "company_data_insert_auth" on public.company_data
  for insert with check (auth.role() = 'authenticated');
create policy "company_data_update_auth" on public.company_data
  for update using (auth.role() = 'authenticated');
create policy "company_data_delete_auth" on public.company_data
  for delete using (auth.role() = 'authenticated');

-- service_role: senza questi GRANT il job di aggiornamento non vede le
-- posizioni e non può scrivere cambi/snapshot (eseguiti live il 14 dic 2026).
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
