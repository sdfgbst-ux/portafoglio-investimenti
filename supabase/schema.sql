-- Portafoglio Investimenti — schema Supabase (Postgres)
-- Eseguire in Supabase Dashboard > SQL Editor > New query, incollare e Run.
-- Piano gratuito: nessuna estensione a pagamento richiesta.
-- NON contiene dati di mercato: prezzi, FCF, EPS e target vanno verificati
-- da fonti pubbliche citate (vedi src/lib/sources.ts) o caricati dall'utente.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Ruoli
-- ---------------------------------------------------------------------------
do $$ begin
  create type app_role as enum ('user', 'admin');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Profili: un profilo per ogni utente di Supabase Auth (auth.users)
-- Luca = primo admin. Gli altri utenti nascono come 'user'.
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text,
  role app_role not null default 'user',
  is_active boolean not null default true,
  benchmark text not null default '^STOXX50E',
  max_position_weight numeric(5,2) not null default 25,
  max_sector_weight numeric(5,2) not null default 40,
  min_yield numeric(5,2) not null default 2,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Posizioni in portafoglio
-- currency è il codice ISO della valuta di quotazione (EUR, USD, GBP, CHF...).
-- NON dedurla dal simbolo: un titolo in euro deve riportare EUR, non USD.
-- exchange_mic / ticker_verificato servono a evitare gli errori di abbinamento
-- (es. PST in USD contro PST.MI in EUR per Poste Italiane).
-- current_price e current_price_currency possono restare NULL finché il prezzo
-- non è verificato da una fonte affidabile: mai inventare un prezzo.
-- ---------------------------------------------------------------------------
create table if not exists public.holdings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  ticker text not null,
  name text not null,
  asset_type text not null default 'azione'
    check (asset_type in ('azione', 'etf', 'obbligazione', 'liquidita', 'altro')),
  exchange text,
  exchange_mic text,
  quantity numeric(18,6) not null check (quantity >= 0),
  average_price numeric(18,6) not null check (average_price >= 0),
  currency text not null default 'EUR',
  purchase_date date,
  current_price numeric(18,6),
  current_price_currency text,
  price_source text,
  price_as_of timestamptz,
  sector text,
  notes text,
  target_allocation numeric(5,2)
    check (target_allocation is null or (target_allocation >= 0 and target_allocation <= 100)),
  -- Avvisi intelligenti (Fase 2, punto 4): ultimo punteggio qualita' del
  -- dividendo verificato dal refresh, per il confronto con il run successivo.
  -- Tutti nullable: il primo refresh dopo la migration salva la baseline.
  last_quality_score numeric(6,2),
  last_quality_verdict text,
  last_payout_eps numeric(10,4),
  last_dividend_cut_year integer,
  quality_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Dividendi incassati
-- ---------------------------------------------------------------------------
create table if not exists public.dividends (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  holding_id uuid references public.holdings (id) on delete set null,
  ticker text not null,
  amount numeric(18,6) not null check (amount >= 0),
  currency text not null default 'EUR',
  payment_date date not null,
  source text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Scenari bear / base / bull per titolo, con probabilità e target price
-- expected_value = somma(probabilita * target) — calcolata anche in app.
-- target_currency è la valuta del target, di norma uguale a currency.
-- ---------------------------------------------------------------------------
create table if not exists public.scenarios (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  holding_id uuid references public.holdings (id) on delete cascade,
  scenario text not null check (scenario in ('bear', 'base', 'bull')),
  target_price numeric(18,6) not null check (target_price >= 0),
  target_currency text not null default 'EUR',
  probability numeric(5,4) not null check (probability >= 0 and probability <= 1),
  horizon_months integer,
  rationale text,
  source text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (holding_id, scenario)
);

-- ---------------------------------------------------------------------------
-- Watchlist: titoli seguiti senza possederli.
-- ---------------------------------------------------------------------------
create table if not exists public.watchlist (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  ticker text not null,
  name text,
  target_price numeric(18,6),
  added_at timestamptz not null default now(),
  unique (user_id, ticker)
);

-- ---------------------------------------------------------------------------
-- Avvisi giornalieri: generati dal refresh delle 07:25.
-- ---------------------------------------------------------------------------
create table if not exists public.alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  ticker text not null,
  type text not null check (type in ('movimento', 'target', 'dividendo', 'guardrail', 'watchlist', 'report', 'qualita')),
  message text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Obiettivi: valore del portafoglio o dividendo annuo da raggiungere entro
-- una data. Il versamento mensile richiesto è calcolato dall'app.
-- ---------------------------------------------------------------------------
create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null check (type in ('valore', 'dividendo')),
  target_value numeric not null check (target_value > 0),
  target_date date,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Dati compagnia da fonti online affidabili (FCF, EPS, debito, target consenso)
-- Ogni riga cita la fonte e la data di verifica. Valori NULL = non verificati.
-- ---------------------------------------------------------------------------
create table if not exists public.company_data (
  id uuid primary key default gen_random_uuid(),
  ticker text not null,
  name text,
  fcf numeric(18,2),
  fcf_currency text,
  eps numeric(18,6),
  eps_currency text,
  total_debt numeric(18,2),
  debt_currency text,
  consensus_target numeric(18,6),
  consensus_target_currency text,
  consensus_analysts integer,
  source_name text not null,
  source_url text,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Documenti caricati dall'utente (bilanci PDF / testo / CSV)
-- Il file va in Supabase Storage (bucket 'bilanci', privato); qui si salvano
-- solo i metadati e i valori estratti, con priorità sui dati web nel modello.
-- ---------------------------------------------------------------------------
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  holding_id uuid references public.holdings (id) on delete set null,
  ticker text,
  file_name text not null,
  storage_path text not null,
  mime_type text,
  extracted_fcf numeric(18,2),
  extracted_eps numeric(18,6),
  extracted_debt numeric(18,2),
  extracted_notes text,
  uploaded_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Notizie per titolo (titolo, fonte, data, URL). Nessun testo inventato:
-- se la notizia non è verificabile, non va inserita.
-- ---------------------------------------------------------------------------
create table if not exists public.news_items (
  id uuid primary key default gen_random_uuid(),
  ticker text not null,
  title text not null,
  source_name text,
  source_url text,
  published_at timestamptz,
  summary text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Snapshot giornalieri e cambi (per andamento nel tempo e conversioni in EUR)
-- ---------------------------------------------------------------------------
create table if not exists public.snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  snapshot_date date not null,
  total_value_eur numeric(18,2),
  total_return_pct numeric(10,4),
  created_at timestamptz not null default now(),
  unique (user_id, snapshot_date)
);

create table if not exists public.fx_rates (
  id uuid primary key default gen_random_uuid(),
  base_currency text not null,
  quote_currency text not null default 'EUR',
  rate numeric(18,6) not null,
  source text,
  as_of timestamptz not null default now(),
  unique (base_currency, quote_currency, as_of)
);

-- ---------------------------------------------------------------------------
-- Posizioni passate (già vendute/chiuse), salvate dallo storico dell'utente.
-- Il rendimento realizzato è (sell_price - average_price) * quantity
-- + dividends_received. La valuta è quella di quotazione.
-- ---------------------------------------------------------------------------
create table if not exists public.closed_holdings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  ticker text not null,
  name text not null,
  quantity numeric(18,6) not null check (quantity >= 0),
  average_price numeric(18,6) not null check (average_price >= 0),
  sell_price numeric(18,6) not null check (sell_price >= 0),
  currency text not null default 'EUR',
  purchase_date date,
  sell_date date,
  dividends_received numeric(18,6) not null default 0 check (dividends_received >= 0),
  notes text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Report mensili: snapshot del portafoglio salvato il giorno 1 di ogni mese
-- dalla route /api/monthly-report (cron 06:50 UTC). month = 'YYYY-MM'.
-- Lo snapshot JSON contiene posizioni (ticker, quantita, prezzo medio,
-- prezzo corrente, valore EUR) e KPI (valore totale, costo, rendimento,
-- dividendi 12 mesi, numero posizioni). La pagina /report mostra lo storico.
-- ---------------------------------------------------------------------------
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  month text not null check (month ~ '^[0-9]{4}-[0-9]{2}$'),
  snapshot jsonb not null,
  created_at timestamptz not null default now(),
  unique (user_id, month)
);

-- Permessi PostgREST: senza questi GRANT le policy RLS non bastano e gli
-- insert dal browser danno "permission denied for table holdings".
-- Eseguiti in Supabase il 14 dic 2026 durante il popolamento dell'account
-- di prova; da qui in poi fanno parte dello schema.
grant usage on schema public to authenticated, anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on all tables in schema public to anon;

-- ---------------------------------------------------------------------------
-- Indici utili
-- ---------------------------------------------------------------------------
create index if not exists idx_holdings_user on public.holdings (user_id);
create index if not exists idx_holdings_ticker on public.holdings (ticker);
create index if not exists idx_dividends_user on public.dividends (user_id);
create index if not exists idx_scenarios_holding on public.scenarios (holding_id);
create index if not exists idx_company_data_ticker on public.company_data (ticker);
create index if not exists idx_news_ticker on public.news_items (ticker, published_at desc);
create index if not exists idx_documents_user on public.documents (user_id);
create index if not exists idx_reports_user_month on public.reports (user_id, month);

-- ---------------------------------------------------------------------------
-- Funzione helper: l'utente corrente è admin?
-- ---------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and is_active = true
  );
$$;

-- Trigger: crea il profilo alla registrazione in Auth (ruolo di default 'user').
-- L'admin viene promosso a mano da Luca, vedi README (passo 7).
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name, role)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'display_name', new.email), 'user')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- Regola base: ogni utente vede e modifica SOLO i propri dati.
-- L'admin vede TUTTI i dati in SOLA LETTURA (select), non può modificarli
-- tramite RLS: update/delete/insert restano limitati al proprietario.
-- company_data, news_items e fx_rates sono dati di mercato condivisi:
-- lettura per tutti gli utenti autenticati, scrittura solo via service_role.
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.closed_holdings enable row level security;
alter table public.holdings enable row level security;
alter table public.dividends enable row level security;
alter table public.scenarios enable row level security;
alter table public.documents enable row level security;
alter table public.snapshots enable row level security;
alter table public.company_data enable row level security;
alter table public.news_items enable row level security;
alter table public.fx_rates enable row level security;
alter table public.watchlist enable row level security;
alter table public.reports enable row level security;

-- profiles: ognuno vede il proprio; l'admin vede tutti (sola lettura).
create policy "profiles_select_own_or_admin" on public.profiles
  for select using (id = auth.uid() or public.is_admin());
create policy "profiles_update_own" on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- holdings
create policy "holdings_select_own_or_admin" on public.holdings
  for select using (user_id = auth.uid() or public.is_admin());
create policy "holdings_insert_own" on public.holdings
  for insert with check (user_id = auth.uid());
create policy "holdings_update_own" on public.holdings
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "holdings_delete_own" on public.holdings
  for delete using (user_id = auth.uid());

-- closed_holdings: ognuno vede/modifica solo le proprie; l'admin vede tutti in lettura.
create policy "closed_holdings_select_own_or_admin" on public.closed_holdings
  for select using (user_id = auth.uid() or public.is_admin());
create policy "closed_holdings_insert_own" on public.closed_holdings
  for insert with check (user_id = auth.uid());
create policy "closed_holdings_update_own" on public.closed_holdings
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "closed_holdings_delete_own" on public.closed_holdings
  for delete using (user_id = auth.uid());

-- dividends
create policy "dividends_select_own_or_admin" on public.dividends
  for select using (user_id = auth.uid() or public.is_admin());
create policy "dividends_insert_own" on public.dividends
  for insert with check (user_id = auth.uid());
create policy "dividends_update_own" on public.dividends
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "dividends_delete_own" on public.dividends
  for delete using (user_id = auth.uid());

-- alerts
alter table public.alerts enable row level security;
create policy "alerts_select_own_or_admin" on public.alerts
  for select using (user_id = auth.uid() or public.is_admin());
create policy "alerts_insert_own" on public.alerts
  for insert with check (user_id = auth.uid());
create policy "alerts_update_own" on public.alerts
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "alerts_delete_own" on public.alerts
  for delete using (user_id = auth.uid());

-- goals
alter table public.goals enable row level security;
create policy "goals_select_own_or_admin" on public.goals
  for select using (user_id = auth.uid() or public.is_admin());
create policy "goals_insert_own" on public.goals
  for insert with check (user_id = auth.uid());
create policy "goals_update_own" on public.goals
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "goals_delete_own" on public.goals
  for delete using (user_id = auth.uid());

-- watchlist
create policy "watchlist_select_own_or_admin" on public.watchlist
  for select using (user_id = auth.uid() or public.is_admin());
create policy "watchlist_insert_own" on public.watchlist
  for insert with check (user_id = auth.uid());
create policy "watchlist_update_own" on public.watchlist
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "watchlist_delete_own" on public.watchlist
  for delete using (user_id = auth.uid());

-- scenarios
create policy "scenarios_select_own_or_admin" on public.scenarios
  for select using (user_id = auth.uid() or public.is_admin());
create policy "scenarios_insert_own" on public.scenarios
  for insert with check (user_id = auth.uid());
create policy "scenarios_update_own" on public.scenarios
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "scenarios_delete_own" on public.scenarios
  for delete using (user_id = auth.uid());

-- documents
create policy "documents_select_own_or_admin" on public.documents
  for select using (user_id = auth.uid() or public.is_admin());
create policy "documents_insert_own" on public.documents
  for insert with check (user_id = auth.uid());
create policy "documents_delete_own" on public.documents
  for delete using (user_id = auth.uid());

-- reports: ognuno vede/modifica solo i propri; l'admin vede tutti in lettura.
create policy "reports_select_own_or_admin" on public.reports
  for select using (user_id = auth.uid() or public.is_admin());
create policy "reports_insert_own" on public.reports
  for insert with check (user_id = auth.uid());
create policy "reports_update_own" on public.reports
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "reports_delete_own" on public.reports
  for delete using (user_id = auth.uid());

-- snapshots
create policy "snapshots_select_own_or_admin" on public.snapshots
  for select using (user_id = auth.uid() or public.is_admin());
create policy "snapshots_insert_own" on public.snapshots
  for insert with check (user_id = auth.uid());

-- Dati condivisi (lettura per autenticati; scrittura solo service_role / job)
create policy "company_data_select_auth" on public.company_data
  for select using (auth.role() = 'authenticated');
create policy "news_select_auth" on public.news_items
  for select using (auth.role() = 'authenticated');
create policy "fx_select_auth" on public.fx_rates
  for select using (auth.role() = 'authenticated');

-- ---------------------------------------------------------------------------
-- Migrazione 14 dic 2026 (miglioramenti: dati compagnia da interfaccia).
-- company_data era in sola lettura per gli utenti autenticati: il form
-- "Dati compagnia" e l'upload del bilancio non potevano scriverci.
-- ---------------------------------------------------------------------------
create policy "company_data_insert_auth" on public.company_data
  for insert with check (auth.role() = 'authenticated');
create policy "company_data_update_auth" on public.company_data
  for update using (auth.role() = 'authenticated');
create policy "company_data_delete_auth" on public.company_data
  for delete using (auth.role() = 'authenticated');

-- ---------------------------------------------------------------------------
-- Migrazione 14 dic 2026 (verifica miglioramenti): il ruolo service_role
-- aveva solo REFERENCES/TRIGGER/TRUNCATE sulle tabelle, quindi il client
-- service_role dell'app non vedeva alcuna posizione e non poteva scrivere
-- in fx_rates. Eseguiti live in SQL Editor il 14 dic 2026.
-- ---------------------------------------------------------------------------
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
