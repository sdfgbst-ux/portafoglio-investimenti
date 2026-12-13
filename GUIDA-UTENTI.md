# Guida utenti — Portafoglio Investimenti

## Per Luca (amministratore)

### 1. Come creo il mio account admin?
1. Apri l'app all'URL Vercel.
2. Registrati con la tua email e una password (vedi sotto come attivare la registrazione).
3. In Supabase **SQL Editor** esegui:
   ```sql
   update public.profiles set role = 'admin' where email = 'luca@tua-email.it';
   ```
4. Ricarica l'app: ora hai accesso a `/admin`.

### 2. Come attivo la registrazione?
In Supabase: **Authentication > Providers > Email** — assicurati che **Email** sia attivo.
- Per un gruppo chiuso, lascia **Confirm email** attivo: l'utente riceve un'email di conferma prima di poter entrare.
- Per invitare una persona senza farla registrare da sola: **Authentication > Users > Add user** — inserisci email e password temporanea, spunta "Send invitation" se vuoi che riceva l'email. Al primo accesso l'utente cambia la password: **tu non la conosci e non la vedi**.

### 3. Come invito un nuovo utente?
Opzione A (consigliata): in Supabase **Authentication > Users > Add user**, crea l'account con la sua email e invia l'invito. L'utente imposta la sua password al primo accesso.
Opzione B: l'utente si registra da solo dalla pagina `/login` (se la registrazione è attiva), poi tu verifichi che il profilo sia in `profiles` e che sia attivo.

### 4. Come vedo i portafogli degli altri?
Apri `/admin` (menu "Pannello admin"). Vedi la lista utenti e, per ciascuno, le posizioni in **sola lettura**: puoi leggerle, non modificarle né cancellarle. Le policy RLS nel database bloccano le modifiche ai dati altrui anche se qualcuno provasse a chiamare le API direttamente.

### 5. Come disattivo un utente o resetto la sua password?
- Disattivare: in Supabase **SQL Editor**: `update public.profiles set is_active = false where email = 'utente@email.it';`
- Reset password: in Supabase **Authentication > Users** > seleziona l'utente > **Send password reset** (l'utente riceve l'email e sceglie la nuova password; tu non la conosci).
- Se dimentichi la password admin: usa **Forgot password** nella pagina di login con la tua email, oppure reimpostala da Supabase **Authentication > Users**.

### 6. Cosa vedo se un utente inserisce un ticker sbagliato?
Se un utente inserisce `PST` invece di `PST.MI`, il modulo mostra un avviso: Poste Italiane è `PST.MI` (Borsa Italiana, EUR). Se un prezzo arriva in valuta diversa dalla valuta della posizione, la riga è segnalata con ⚠️ e la posizione non entra nei totali finché non è corretta.

---

## Per gli altri utenti

### 1. Come accedo?
1. Ricevi l'invito da Luca via email (o il link all'app).
2. Al primo accesso imposti la tua password personale. **Solo tu la conosci**: Luca non la vede e non può leggerla.
3. Accedi con email e password dalla pagina di login.

### 2. Cosa vedo?
Solo il tuo portafoglio: le tue posizioni, i tuoi dividendi, i tuoi scenari e i tuoi bilanci caricati. Non vedi i portafogli degli altri utenti e non vedi il pannello admin.

### 3. Come aggiungo una posizione?
- Ticker con il suffisso di borsa: es. `PST.MI`, `ENEL.MI` per Borsa Italiana; `JNJ`, `KO` per NYSE.
- Valuta: quella della borsa — **EUR** per i titoli italiani, **USD** per NYSE, **GBP** per Londra, **CHF** per Zurigo.
- Quantità, prezzo medio di acquisto, data di acquisto.
- Il prezzo attuale compare solo quando è verificato da una fonte citata; finché non lo è, vedi `n.d.`.

### 4. Come registro un dividendo?
Dalla sezione dividendi: titolo, importo, valuta, data di pagamento. Il rendimento "dividendi sul costo" si aggiorna da solo.

### 5. Come uso gli scenari?
Per ogni titolo imposta tre target: bear, base e bull, con la probabilità di ciascuno (es. 25% / 50% / 25%). L'app calcola upside/downside rispetto al prezzo attuale e il valore atteso ponderato, nella valuta del target.

### 6. Come carico un bilancio?
Dalla scheda del titolo: carica il PDF, il testo o il CSV del bilancio. Dopo la lettura, inserisci FCF, EPS e debito letti dal documento: quei valori alimentano il modello con priorità sui dati presi dal web.

### 7. Ho dimenticato la password
Usa "Password dimenticata" nella pagina di login, oppure chiedi a Luca di inviarti il reset da Supabase. Luca non può vedere la tua password attuale.
