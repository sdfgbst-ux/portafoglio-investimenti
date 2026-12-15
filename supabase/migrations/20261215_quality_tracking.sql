-- Avvisi intelligenti (Fase 2, punto 4), 15 dic 2026.
-- Il refresh delle 07:25 ricalcola il punteggio qualita' del dividendo di ogni
-- holding e lo confronta con l'ultimo valore salvato qui: se il punteggio
-- scende di >=15 punti, se il payout su EPS supera l'80%, se il giudizio
-- peggiora o se il dividendo viene tagliato, genera un avviso di tipo
-- 'qualita' (stessa tabella alerts, stessa dedup giornaliera degli altri
-- avvisi, stesso cron avvisi delle 07:45). Le colonne sono tutte nullable:
-- il primo refresh dopo questa migration salva solo la baseline, senza
-- avvisi (tranne payout sopra soglia e taglio dividendo, che sono soglie
-- assolute). last_dividend_cut_year evita che l'avviso di taglio si ripeta
-- ogni giorno finche' il taglio resta l'ultimo anno completo confrontabile.
-- Eseguire in Supabase SQL Editor (progetto portafoglio-investimenti).

alter table public.holdings add column if not exists last_quality_score numeric(6,2);
alter table public.holdings add column if not exists last_quality_verdict text;
alter table public.holdings add column if not exists last_payout_eps numeric(10,4);
alter table public.holdings add column if not exists last_dividend_cut_year integer;
alter table public.holdings add column if not exists quality_checked_at timestamptz;

-- Avvisi: nuovo tipo 'qualita' (stesso pattern della migration
-- 20261215_monthly_reports.sql per il tipo 'report').
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'alerts_type_check') then
    alter table public.alerts drop constraint alerts_type_check;
  end if;
end $$;
alter table public.alerts add constraint alerts_type_check
  check (type in ('movimento', 'target', 'dividendo', 'guardrail', 'watchlist', 'report', 'qualita'));
