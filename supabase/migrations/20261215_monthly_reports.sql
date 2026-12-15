-- Report mensili automatici (stile JPM), 15 dic 2026 (tutti gratuiti).
-- La route /api/monthly-report (cron Vercel il giorno 1 di ogni mese alle
-- 06:50 UTC, dopo refresh 06:25 e news 06:43) salva uno snapshot del
-- portafoglio per utente in `reports`. La pagina /report mostra lo storico
-- per mese ("Corrente" = dati live, mese passato = snapshot salvato).
-- Eseguire in Supabase SQL Editor (progetto portafoglio-investimenti).

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  month text not null check (month ~ '^[0-9]{4}-[0-9]{2}$'),
  snapshot jsonb not null,
  created_at timestamptz not null default now(),
  unique (user_id, month)
);
alter table public.reports enable row level security;
create policy "reports_select_own_or_admin" on public.reports
  for select using (user_id = auth.uid() or public.is_admin());
create policy "reports_insert_own" on public.reports
  for insert with check (user_id = auth.uid());
create policy "reports_update_own" on public.reports
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "reports_delete_own" on public.reports
  for delete using (user_id = auth.uid());
grant select, insert, update, delete on public.reports to authenticated;
grant select, insert, update, delete on public.reports to service_role;
create index if not exists idx_reports_user_month on public.reports (user_id, month);

-- Avvisi: nuovo tipo 'report' — la route mensile segnala "report pronto"
-- in `alerts`, cosi' il cron avvisi esistente delle 07:45 lo mostra in home
-- (e lo inoltra su WhatsApp). Nessun nuovo canale di notifica.
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'alerts_type_check') then
    alter table public.alerts drop constraint alerts_type_check;
  end if;
end $$;
alter table public.alerts add constraint alerts_type_check
  check (type in ('movimento', 'target', 'dividendo', 'guardrail', 'watchlist', 'report'));
