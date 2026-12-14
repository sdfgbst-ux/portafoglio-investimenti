-- Miglioramenti 14 dic 2026 (tutti gratuiti): guardrail di costruzione del
-- portafoglio, obiettivi di risparmio, crescita dei dividendi a 5 anni,
-- piano di ribilanciamento con importi, avvisi sulla watchlist.
-- Eseguire in Supabase SQL Editor (progetto portafoglio-investimenti).

-- Guardrail: soglie per utente (peso max per posizione 25%, per settore 40%,
-- rendimento dividendo minimo 2%). Modificabili dalla home.
alter table public.profiles add column if not exists max_position_weight numeric(5,2) not null default 25;
alter table public.profiles add column if not exists max_sector_weight numeric(5,2) not null default 40;
alter table public.profiles add column if not exists min_yield numeric(5,2) not null default 2;

-- Settore per posizione (per il guardrail per settore). Valore libero
-- (es. Banche, Energia, Beni di consumo); se vuoto, il guardrail per settore
-- ignora la posizione.
alter table public.holdings add column if not exists sector text;

-- Obiettivi: valore del portafoglio o dividendo annuo da raggiungere entro
-- una data. Il versamento mensile richiesto è calcolato dall'app e mostrato
-- in home (ipotesi: rendimento annuo 6% per gli obiettivi di valore,
-- crescita dei dividendi 5% annuo per gli obiettivi di dividendo).
create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null check (type in ('valore', 'dividendo')),
  target_value numeric not null check (target_value > 0),
  target_date date,
  created_at timestamptz not null default now()
);
alter table public.goals enable row level security;
create policy "goals_select_own_or_admin" on public.goals
  for select using (user_id = auth.uid() or public.is_admin());
create policy "goals_insert_own" on public.goals
  for insert with check (user_id = auth.uid());
create policy "goals_update_own" on public.goals
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "goals_delete_own" on public.goals
  for delete using (user_id = auth.uid());
grant select, insert, update, delete on public.goals to authenticated;
grant select, insert, update, delete on public.goals to service_role;

-- Avvisi: nuovi tipi 'guardrail' (limite di costruzione superato) e
-- 'watchlist' (titolo seguito che si muove oltre il 5% o vicino al minimo
-- a 52 settimane).
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'alerts_type_check') then
    alter table public.alerts drop constraint alerts_type_check;
  end if;
end $$;
alter table public.alerts add constraint alerts_type_check
  check (type in ('movimento', 'target', 'dividendo', 'guardrail', 'watchlist'));
