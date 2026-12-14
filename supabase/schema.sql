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
-- Indici utili
-- ---------------------------------------------------------------------------
create index if not exists idx_holdings_user on public.holdings (user_id);
create index if not exists idx_holdings_ticker on public.holdings (ticker);
create index if not exists idx_dividends_user on public.dividends (user_id);
create index if not exists idx_scenarios_holding on public.scenarios (holding_id);
create index if not exists idx_company_data_ticker on public.company_data (ticker);
create index if not exists idx_news_ticker on public.news_items (ticker, published_at desc);
create index if not exists idx_documents_user on public.documents (user_id);

-- ---------------------------------------------------------------------------
-- Watchlist personale: titoli da seguire senza possederli (aggiunta 2026-12-14).
-- ---------------------------------------------------------------------------
create table if not exists public.watchlist (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  ticker text not null,
  name text,
  added_at timestamptz default now(),
  unique (user_id, ticker)
);

alter table public.watchlist enable row level security;

-- Le policy RLS della watchlist sono nella sezione RLS in fondo al file.

create index if not exists idx_watchlist_user on public.watchlist (user_id);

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
alter table public.holdings enable row level security;
alter table public.dividends enable row level security;
alter table public.scenarios enable row level security;
alter table public.documents enable row level security;
alter table public.snapshots enable row level security;
alter table public.company_data enable row level security;
alter table public.news_items enable row level security;
alter table public.fx_rates enable row level security;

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

-- dividends
create policy "dividends_select_own_or_admin" on public.dividends
  for select using (user_id = auth.uid() or public.is_admin());
create policy "dividends_insert_own" on public.dividends
  for insert with check (user_id = auth.uid());
create policy "dividends_update_own" on public.dividends
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "dividends_delete_own" on public.dividends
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

-- Policy company_data: scrittura per utenti autenticati (prima era in sola lettura).
create policy "company_data_insert_auth" on public.company_data for insert with check (auth.role() = 'authenticated');
create policy "company_data_update_auth" on public.company_data for update using (auth.role() = 'authenticated');
create policy "company_data_delete_auth" on public.company_data for delete using (auth.role() = 'authenticated');

-- watchlist
create policy watchlist_select_own_or_admin on public.watchlist for select using (user_id = auth.uid() or public.is_admin());
create policy watchlist_insert_own on public.watchlist for insert with check (user_id = auth.uid());
create policy watchlist_update_own on public.watchlist for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy watchlist_delete_own on public.watchlist for delete using (user_id = auth.uid());

grant select, insert, update, delete on public.watchlist to authenticated, service_role;
