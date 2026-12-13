# Portafoglio Investimenti — deploy gratuito su Vercel + Supabase

App Next.js per gestire un portafoglio multi-utente, in italiano.

**Cosa fa**
- Login con email e password (Supabase Auth), un account per persona.
- Luca è amministratore: vede i portafogli di tutti **in sola lettura**; ogni altro utente vede e modifica solo il suo.
- Posizioni: azioni, ETF, obbligazioni, liquidità, con quantità, prezzo medio, **valuta ISO della borsa di quotazione** (EUR per Borsa Italiana, USD per NYSE, GBP per LSE, CHF per SIX), data di acquisto.
- Dividendi incassati, valore totale in euro, rendimento totale e giornaliero, dividendi sul costo, allocazione per settore / tipo / valuta, andamento nel tempo.
- Dati compagnia da fonti online affidabili e citate (FCF, EPS, debito, target di consenso), scenari bear / base / bull con probabilità, upside/downside e valore atteso ponderato.
- Sezione notizie per i titoli in portafoglio, con fonte e data.
- Upload del bilancio (PDF / testo / CSV) in Storage privato: i valori estratti alimentano il modello con priorità sui dati web.
- Aggiornamento giornaliero prezzi e notizie via Vercel Cron (piano Hobby: 1 cron al giorno per job — qui sono impostati due job giornalieri, vedi nota al passo 6).

**Cosa NON fa**
- Non è consulenza finanziaria e non contiene prezzi o dati di mercato inventati: un dato non verificato resta `n.d.`.
- Non è un documento JPMorgan e non è revisionato da Jamie Dimon.
- Non collega il broker: le posizioni si inseriscono a mano.

**Piani gratuiti usati (nessun costo)**
- Vercel **Hobby** (gratuito): hosting, dominio `*.vercel.app`, deploy da GitHub.
- Supabase **Free** (gratuito): Postgres, Auth, Storage. Limiti indicativi del piano Free: database fino a 500 MB, 50.000 utenti attivi al mese. Per un piccolo gruppo è più che sufficiente.
- Se in futuro superi i limiti, Supabase e Vercel ti avvisano prima di addebitare alcunché: non inserire una carta se vuoi restare gratis.

---

## Passo 0 — Prerequisiti (10 minuti)

1. Un account GitHub gratuito: https://github.com/signup
2. Un account Supabase gratuito: https://supabase.com/dashboard/sign-up
3. Un account Vercel gratuito: https://vercel.com/signup (accedi con GitHub, così il collegamento è immediato)

## Passo 1 — Metti il codice su GitHub

```bash
cd portafoglio-vercel-supabase
git init
git add .
git commit -m "Portafoglio investimenti — Vercel + Supabase"
# Su GitHub crea un repository vuoto (es. portafoglio-investimenti), poi:
git remote add origin https://github.com/TUO-USERNAME/portafoglio-investimenti.git
git branch -M main
git push -u origin main
```

Non committare mai `.env.local` o chiavi reali: `.gitignore` le esclude già.

## Passo 2 — Crea il progetto Supabase gratuito

1. Vai su https://supabase.com/dashboard e clicca **New project**.
2. Nome: `portafoglio-investimenti`. Password del database: scegline una lunga e salvala in un password manager (serve solo a te).
3. Region: scegli la più vicina, es. **West EU (Ireland)** o **Central EU (Frankfurt)**.
4. Piano: **Free**. Clicca **Create new project** e attendi 1-2 minuti.

## Passo 3 — Esegui lo schema SQL

1. In Supabase: menu a sinistra **SQL Editor** > **New query**.
2. Apri il file `supabase/schema.sql` di questo pacchetto, copia tutto il contenuto, incollalo e clicca **Run**.
3. Se non ci sono errori, le tabelle sono create con Row Level Security attiva:
   - `profiles`, `holdings`, `dividends`, `scenarios`, `documents`, `snapshots`
   - `company_data`, `news_items`, `fx_rates` (dati condivisi, lettura per utenti autenticati)
   - Funzione `is_admin()` e trigger `handle_new_user()` (crea il profilo alla registrazione).
4. Crea il bucket Storage per i bilanci: **Storage** > **New bucket**, nome `bilanci`, **Private: sì**. Poi in **Storage > Policies** imposta lettura/scrittura solo per il proprietario (le policy RLS delle tabelle non coprono da sole lo Storage).

## Passo 4 — Prendi le chiavi Supabase

In Supabase: **Project Settings** (icona ingranaggio) > **API**.
Copia e conserva:
- **Project URL** → `NEXT_PUBLIC_SUPABASE_URL`
- **anon public** → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- **service_role** (secret) → `SUPABASE_SERVICE_ROLE_KEY` — solo lato server, mai nel browser.

## Passo 5 — Crea il progetto su Vercel (Hobby, gratuito)

1. Vai su https://vercel.com/new e scegli **Import** del repository GitHub creato al passo 1.
2. Framework Preset: **Next.js** (rilevato in automatico).
3. Piano: **Hobby**.
4. Prima del deploy, in **Environment Variables** aggiungi:
   - `NEXT_PUBLIC_SUPABASE_URL` = URL del passo 4
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = chiave anon del passo 4
   - `SUPABASE_SERVICE_ROLE_KEY` = chiave service_role del passo 4
   - `NEXT_PUBLIC_APP_URL` = `https://portafoglio-investimenti.vercel.app` (o il dominio che Vercel ti assegna; puoi correggerlo dopo il primo deploy)
   - `CRON_SECRET` = una stringa lunga e casuale che scegli tu (es. 32 caratteri)
5. Clicca **Deploy**. Al termine ottieni l'URL pubblico, es. `https://portafoglio-investimenti.vercel.app`.

## Passo 6 — Aggiornamento giornaliero (Cron)

Il file `vercel.json` dichiara due job giornalieri:
- `/api/refresh` alle 06:25 UTC (prezzi e cambi)
- `/api/news` alle 06:43 UTC (notizie)

Nota sui piani gratuiti Vercel: il piano Hobby consente cron giornalieri. Se Vercel segnala un limite, unisci i due job in uno solo o usa un solo orario al giorno.

Per far funzionare i job, le route controllano `CRON_SECRET`: imposta lo stesso valore in Vercel (passo 5) e verifica i log in **Vercel > Deployments > Functions > Cron**.

Attenzione: le route `/api/refresh` e `/api/news` in questo pacchetto sono uno **scheletro sicuro**: registrano l'esecuzione e aggiornano un prezzo solo se verificato da fonte citata. Non inventano prezzi. Per il fetch reale verso Stooq / feed RSS ufficiali, completa la mappatura ticker → simbolo (es. `PST.MI` → `pst.mi`) seguendo i commenti nel codice.

## Passo 7 — Crea l'account admin di Luca

1. Apri l'app all'URL Vercel e registrati con la tua email (vedi `GUIDA-UTENTI.md` per come attivare la registrazione in Supabase).
2. In Supabase **SQL Editor** esegui, con la TUA email:

```sql
update public.profiles
set role = 'admin'
where email = 'luca@tua-email.it';
```

3. Ricarica l'app: ora vedi il pannello **/admin** con utenti e portafogli in sola lettura.
4. Il portafoglio che avevi nello Space Muse non si trasferisce da solo: inserisci le posizioni a mano nel nuovo sito (o esportale dallo Space e ricaricale).

## Passo 8 — Verifica che tutto funzioni

- Login con l'account admin: dashboard vuota, nessun errore.
- Aggiungi una posizione di prova, es. `PST.MI` — Poste Italiane, valuta **EUR** (non USD).
- Verifica che il prezzo attuale resti `n.d.` finché non è verificato, e che un prezzo in valuta diversa venga segnalato.
- Apri `/admin`: vedi gli utenti e le posizioni in sola lettura.
- Prova il login di un utente normale: vede solo il suo portafoglio e non vede `/admin`.

## Sviluppo locale (facoltativo)

```bash
cp .env.example .env.local
# compila .env.local con le chiavi del passo 4
npm install
npm run dev
# apri http://localhost:3000
```

## Struttura dei file

```
package.json / next.config.mjs / tsconfig.json / vercel.json
.env.example / .gitignore
supabase/schema.sql          — tabelle + RLS (utente solo i suoi dati, admin tutti in lettura)
src/lib/supabase/client.ts   — client browser (anon key)
src/lib/supabase/server.ts   — client server + client service_role (solo server)
src/lib/format.ts            — valuta ISO, controllo coerenza valuta
src/lib/calculations.ts      — costo, valore, rendimento, scenari, upside/downside
src/lib/sources.ts           — fonti affidabili citate + ticker ambigui (PST, KO, JPM, ENEL)
src/app/page.tsx             — dashboard portafoglio
src/app/login/page.tsx       — login email + password
src/app/admin/page.tsx       — pannello admin, sola lettura
src/app/api/refresh/route.ts — job giornaliero prezzi/cambi (scheletro sicuro)
src/app/api/news/route.ts    — job giornaliero notizie (scheletro sicuro)
src/components/HoldingForm.tsx    — aggiungi posizione (con avviso ticker ambiguo)
src/components/ScenarioForm.tsx   — scenari bear/base/bull
src/components/UploadBilancio.tsx — upload bilancio in Storage privato
middleware.ts                — refresh sessione Supabase
README.md / GUIDA-UTENTI.md
```

## Risoluzione problemi

- **"Non autorizzato" su /api/refresh**: `CRON_SECRET` su Vercel è diverso da quello atteso, o manca. Allinealo in Vercel > Settings > Environment Variables e rifai il deploy.
- **Prezzo in $ per un titolo in euro**: controlla `currency` e `current_price_currency` nella riga in `holdings`. Un titolo in euro deve avere `currency = 'EUR'` e il prezzo in EUR; se la fonte restituisce USD, il dato va segnalato, non convertito in silenzio.
- **Ticker non risolto (es. KO, PST)**: usa il simbolo completo con suffisso di borsa (`PST.MI`, `ENEL.MI`, `KO` su NYSE) e verifica nome, borsa e valuta in `src/lib/sources.ts`.
- **Utente non vede i suoi dati**: verifica che il profilo esista in `profiles` (trigger `handle_new_user`) e che `user_id` nelle righe sia l'id dell'utente loggato.
- **Admin non vede /admin**: esegui di nuovo l'UPDATE del passo 7 con l'email esatta e ricarica la pagina.
