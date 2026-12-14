-- Miglioramenti 14 dic 2026 (tutti gratuiti): avvisi giornalieri, note di tesi
-- e obiettivi di allocazione per posizione, scelta del benchmark per utente.
-- Eseguire in Supabase SQL Editor (progetto portafoglio-investimenti).

-- Avvisi: generati dal refresh delle 07:25 (movimento >5% in un giorno,
-- target raggiunto, dividendo atteso entro 7 giorni). L'utente li vede in home.
create table if not exists public.alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  ticker text not null,
  type text not null check (type in ('movimento', 'target', 'dividendo')),
  message text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.alerts enable row level security;
create policy "alerts_select_own_or_admin" on public.alerts
  for select using (user_id = auth.uid() or public.is_admin());
create policy "alerts_insert_own" on public.alerts
  for insert with check (user_id = auth.uid());
create policy "alerts_update_own" on public.alerts
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "alerts_delete_own" on public.alerts
  for delete using (user_id = auth.uid());
grant select, insert, update, delete on public.alerts to authenticated;
grant select, insert, update, delete on public.alerts to service_role;
create index if not exists idx_alerts_user on public.alerts (user_id, created_at desc);

-- Note di tesi e obiettivo di allocazione (%) per posizione.
alter table public.holdings add column if not exists notes text;
alter table public.holdings add column if not exists target_allocation numeric(5,2)
  check (target_allocation is null or (target_allocation >= 0 and target_allocation <= 100));

-- Benchmark scelto dall'utente (simbolo Yahoo): ^STOXX50E, ^GSPC o ^FTSE.MI.
alter table public.profiles add column if not exists benchmark text not null default '^STOXX50E';
