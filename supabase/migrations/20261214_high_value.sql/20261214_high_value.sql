-- Miglioramenti 14 dic 2026 (alto valore): prezzo obiettivo d'acquisto
-- per i titoli in watchlist (avviso al mattino quando il prezzo lo raggiunge).
-- Eseguire in Supabase SQL Editor (progetto portafoglio-investimenti).
-- L'import CSV non richiede nuove tabelle (inserisce in holdings);
-- qualità del dividendo, risparmio PIR e proiezione sono calcolati dall'app.

alter table public.watchlist add column if not exists target_price numeric(18,6);
