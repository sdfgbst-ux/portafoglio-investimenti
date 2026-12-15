'use client';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { parseFinecoCsv, type FinecoParseResult } from '@/lib/fineco';

// Import di posizioni da un CSV del broker (o dal modello scaricabile).
// Colonne riconosciute (intestazione, maiuscole/minuscole indifferenti):
// ticker (obbligatorio), quantity (obbligatorio), average_price (obbligatorio),
// currency (predefinita EUR), purchase_date, name, sector, notes.
// Separatore rilevato automaticamente (; o ,). I ticker già presenti nel
// portafoglio vengono saltati e segnalati, mai sovrascritti.
//
// Modalità "Transazioni Fineco": legge l'export "Ordini e contabili" /
// Lista Titoli di Fineco (salvato come CSV) e ricostruisce le posizioni
// aggregando le operazioni. Le righe sono identificate da ISIN: il ticker
// viene risolto con /api/search (Yahoo Search accetta ISIN) e mostrato in
// anteprima per conferma prima dell'import. Dettagli del formato in
// src/lib/fineco.ts e nel report di ricerca 2026-12-14 (sezione 1).
const ALIASES: Record<string, string[]> = {
  ticker: ['ticker', 'symbol', 'simbolo', 'titolo'],
  name: ['name', 'nome', 'società', 'societa', 'descrizione'],
  quantity: ['quantity', 'quantità', 'quantita', 'azioni', 'qty'],
  average_price: ['average_price', 'prezzo medio', 'prezzo_medio', 'prezzo', 'costo', 'averageprice', 'prezzo acquisto'],
  currency: ['currency', 'valuta', 'ccy'],
  purchase_date: ['purchase_date', 'data acquisto', 'data', 'data_acquisto'],
  sector: ['sector', 'settore'],
  notes: ['notes', 'note', 'tesi'],
};

function clean(s: string): string {
  return s.trim().replace(/^"|"$/g, '').trim();
}

function parseNumber(s: string, semicolon: boolean): number | null {
  const t = semicolon ? s.replace(',', '.') : s;
  const n = Number(clean(t));
  return Number.isFinite(n) ? n : null;
}

function parseDate(s: string): string | null {
  const t = clean(s);
  if (!t) return null;
  const ddmmyyyy = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (ddmmyyyy) return `${ddmmyyyy[3]}-${ddmmyyyy[2].padStart(2, '0')}-${ddmmyyyy[1].padStart(2, '0')}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  return null;
}

interface ParsedRow {
  ticker: string;
  name: string;
  quantity: number;
  average_price: number;
  currency: string;
  purchase_date: string | null;
  sector: string | null;
  notes: string | null;
}

export default function ImportCsv() {
  const [mode, setMode] = useState<'posizioni' | 'fineco'>('posizioni');
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  // Stato modalità Fineco
  const [fineco, setFineco] = useState<FinecoParseResult | null>(null);
  const [finecoTickers, setFinecoTickers] = useState<Record<string, string>>({});
  const [finecoNames, setFinecoNames] = useState<Record<string, string>>({});
  const [resolving, setResolving] = useState(false);
  const supabase = createClient();

  function downloadTemplate() {
    const csv = 'ticker;name;quantity;average_price;currency;purchase_date;sector\nENEL.MI;Enel;100;9,90;EUR;2026-01-15;Energia\nPST.MI;Poste Italiane;50;23,50;EUR;2026-02-02;Banche\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'modello-import-portafoglio.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
    if (lines.length < 2) { setMessage('Il file sembra vuoto o senza righe di dati.'); return; }
    const headerLine = lines[0];
    const semicolon = (headerLine.match(/;/g) || []).length >= (headerLine.match(/,/g) || []).length;
    const sep = semicolon ? ';' : ',';
    const headers = headerLine.split(sep).map((h) => clean(h).toLowerCase());
    const colIndex: Record<string, number> = {};
    for (const [field, aliases] of Object.entries(ALIASES)) {
      for (const a of aliases) {
        const i = headers.indexOf(a);
        if (i >= 0) { colIndex[field] = i; break; }
      }
    }
    if (colIndex.ticker === undefined || colIndex.quantity === undefined || colIndex.average_price === undefined) {
      setMessage('Intestazione non riconosciuta: servono almeno le colonne ticker, quantity e average_price (o i loro sinonimi). Scarica il modello per il formato esatto.');
      return;
    }
    const parsed: ParsedRow[] = [];
    const bad: string[] = [];
    for (let r = 1; r < lines.length; r++) {
      const cells = lines[r].split(sep).map(clean);
      const get = (field: string): string => (colIndex[field] !== undefined ? cells[colIndex[field]] ?? '' : '');
      const ticker = get('ticker').toUpperCase();
      const quantity = parseNumber(get('quantity'), semicolon);
      const price = parseNumber(get('average_price'), semicolon);
      if (!ticker || quantity === null || quantity <= 0 || price === null || price < 0) {
        bad.push(`Riga ${r + 1}: dati mancanti o non validi (ticker, quantità o prezzo).`);
        continue;
      }
      parsed.push({
        ticker,
        name: get('name') || ticker,
        quantity,
        average_price: price,
        currency: (get('currency') || 'EUR').toUpperCase(),
        purchase_date: parseDate(get('purchase_date')),
        sector: get('sector') || null,
        notes: get('notes') || null,
      });
    }
    setRows(parsed);
    setSkipped(bad);
    setMessage(parsed.length > 0 ? `${parsed.length} righe pronte da importare.` : 'Nessuna riga valida trovata.');
  }

  async function doImport() {
    if (rows.length === 0) return;
    setBusy(true);
    setMessage('');
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setMessage('Effettua il login.'); setBusy(false); return; }
    const { data: existing } = await supabase.from('holdings').select('ticker').eq('user_id', user.id);
    const owned = new Set((existing || []).map((h: any) => String(h.ticker).toUpperCase()));
    const fresh = rows.filter((r) => !owned.has(r.ticker));
    const dups = rows.filter((r) => owned.has(r.ticker)).map((r) => r.ticker);
    if (fresh.length === 0) {
      setMessage(`Nessuna posizione nuova: ${dups.join(', ')} già nel portafoglio.`);
      setBusy(false);
      return;
    }
    const { error } = await supabase.from('holdings').insert(
      fresh.map((r) => ({ user_id: user.id, ticker: r.ticker, name: r.name, quantity: r.quantity, average_price: r.average_price, currency: r.currency, purchase_date: r.purchase_date, sector: r.sector, notes: r.notes })),
    );
    if (error) { setMessage(`Errore: ${error.message}`); setBusy(false); return; }
    setMessage(`Importate ${fresh.length} posizioni.${dups.length > 0 ? ` Saltate (già presenti): ${dups.join(', ')}.` : ''}`);
    setRows([]);
    window.location.reload();
  }

  // ---- Modalità Transazioni Fineco ----

  async function onFinecoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const result = parseFinecoCsv(text);
    if (!result.detected) {
      setFineco(null);
      setMessage('File non riconosciuto come export Fineco. Usa Fineco da desktop: PORTAFOGLIO → Reports → Ordini e contabili → scheda Titoli → Esporta excel, poi salva il file come CSV.');
      return;
    }
    setFineco(result);
    setSkipped(result.skipped);
    setMessage(result.positions.length > 0 || result.dividends.length > 0
      ? `${result.positions.length} posizioni e ${result.dividends.length} dividendi trovati. Verifica i ticker prima di importare.`
      : 'Nessuna posizione valida trovata nel file.');
    // Risoluzione ISIN -> ticker via /api/search (Yahoo Search accetta ISIN).
    const isins = [...new Set([...result.positions.map((p) => p.isin), ...result.dividends.map((d) => d.isin)])];
    setResolving(true);
    const tickers: Record<string, string> = {};
    const names: Record<string, string> = {};
    for (const isin of isins) {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(isin)}`);
        const json = await res.json();
        const first = (json?.results ?? [])[0];
        if (first?.symbol) {
          tickers[isin] = String(first.symbol).toUpperCase();
          names[isin] = String(first.name || '');
        } else {
          tickers[isin] = '';
        }
      } catch {
        tickers[isin] = '';
      }
    }
    setFinecoTickers(tickers);
    setFinecoNames(names);
    setResolving(false);
  }

  async function doFinecoImport() {
    if (!fineco) return;
    setBusy(true);
    setMessage('');
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setMessage('Effettua il login.'); setBusy(false); return; }
    const tickerOf = (isin: string) => (finecoTickers[isin] ?? '').trim().toUpperCase();
    const noTicker = fineco.positions.filter((p) => !tickerOf(p.isin)).map((p) => p.isin);
    const { data: existing } = await supabase.from('holdings').select('id,ticker').eq('user_id', user.id);
    const owned = new Map((existing || []).map((h: any) => [String(h.ticker).toUpperCase(), String(h.id)]));
    const fresh = fineco.positions.filter((p) => tickerOf(p.isin) && !owned.has(tickerOf(p.isin)));
    const dups = fineco.positions.filter((p) => tickerOf(p.isin) && owned.has(tickerOf(p.isin))).map((p) => tickerOf(p.isin));
    // Inserisce le posizioni nuove e recupera gli id per collegare i dividendi.
    const holdingIdByTicker = new Map<string, string>(owned);
    if (fresh.length > 0) {
      const { data: inserted, error } = await supabase.from('holdings').insert(
        fresh.map((p) => ({
          user_id: user.id,
          ticker: tickerOf(p.isin),
          name: finecoNames[p.isin] || p.name,
          quantity: p.quantity,
          average_price: p.averagePrice,
          currency: p.currency,
          purchase_date: p.firstPurchaseDate,
          sector: null,
          notes: `Import Fineco (ISIN ${p.isin})`,
        })),
      ).select('id,ticker');
      if (error) { setMessage(`Errore: ${error.message}`); setBusy(false); return; }
      for (const h of inserted || []) holdingIdByTicker.set(String(h.ticker).toUpperCase(), String(h.id));
    }
    // Dividendi: solo se il ticker è confermato e la holding esiste (nuova o già presente).
    // Evita duplicati sullo stesso (holding, data pagamento, importo).
    let divImported = 0;
    const divSkipped: string[] = [];
    if (fineco.dividends.length > 0) {
      const holdingIds = [...new Set([...holdingIdByTicker.values()])];
      const { data: existingDivs } = await supabase.from('dividends').select('holding_id,payment_date,amount').in('holding_id', holdingIds);
      const seen = new Set((existingDivs || []).map((d: any) => `${d.holding_id}|${d.payment_date}|${Number(d.amount)}`));
      const toInsert = [];
      for (const d of fineco.dividends) {
        const ticker = tickerOf(d.isin);
        const holdingId = ticker ? holdingIdByTicker.get(ticker) : undefined;
        if (!ticker) { divSkipped.push(`${d.isin} (${d.paymentDate}): ticker non confermato.`); continue; }
        if (!holdingId) { divSkipped.push(`${d.isin} (${d.paymentDate}): nessuna posizione in portafoglio per questo titolo.`); continue; }
        if (seen.has(`${holdingId}|${d.paymentDate}|${d.amount}`)) { divSkipped.push(`${ticker} (${d.paymentDate}): dividendo già presente.`); continue; }
        toInsert.push({ user_id: user.id, holding_id: holdingId, ticker, amount: d.amount, currency: d.currency, payment_date: d.paymentDate });
      }
      if (toInsert.length > 0) {
        const { error } = await supabase.from('dividends').insert(toInsert);
        if (error) { setMessage(`Posizioni importate, ma errore sui dividendi: ${error.message}`); setBusy(false); return; }
        divImported = toInsert.length;
      }
    }
    const parts = [];
    if (fresh.length > 0) parts.push(`Importate ${fresh.length} posizioni`);
    if (divImported > 0) parts.push(`${divImported} dividendi`);
    if (dups.length > 0) parts.push(`saltate (già presenti): ${dups.join(', ')}`);
    if (noTicker.length > 0) parts.push(`senza ticker confermato (ISIN ${noTicker.join(', ')})`);
    if (divSkipped.length > 0) parts.push(`dividendi non importati: ${divSkipped.join(' ')}`);
    setMessage(parts.length > 0 ? `${parts.join('. ')}.` : 'Niente da importare.');
    setFineco(null);
    setFinecoTickers({});
    window.location.reload();
  }

  return (
    <span>
      <span>
        <button type="button" onClick={() => setMode('posizioni')} disabled={mode === 'posizioni'}>Posizioni (CSV)</button>{' '}
        <button type="button" onClick={() => setMode('fineco')} disabled={mode === 'fineco'}>Transazioni Fineco</button>
      </span>{' '}
      {mode === 'posizioni' ? (
        <span>
          <button type="button" onClick={downloadTemplate}>Scarica il modello CSV</button>{' '}
          <input type="file" accept=".csv,text/csv" onChange={onFile} />
          {rows.length > 0 && (
            <span>
              <table className="mbb">
                <thead><tr><th>Ticker</th><th className="num">Quantità</th><th className="num">Prezzo medio</th><th>Valuta</th><th>Data</th></tr></thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={`${r.ticker}-${i}`}>
                      <td><strong>{r.ticker}</strong></td>
                      <td className="num">{r.quantity}</td>
                      <td className="num">{r.average_price}</td>
                      <td>{r.currency}</td>
                      <td>{r.purchase_date ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button type="button" onClick={doImport} disabled={busy}>Importa {rows.length} posizioni</button>
            </span>
          )}
        </span>
      ) : (
        <span>
          <input type="file" accept=".csv,text/csv" onChange={onFinecoFile} />
          <p className="small">Export Fineco: PORTAFOGLIO → Reports → Ordini e contabili → scheda Titoli → Esporta excel, poi salva come CSV. Le posizioni vengono ricostruite dalle operazioni; i ticker già presenti non vengono sovrascritti.</p>
          {resolving && <p>Risoluzione ISIN → ticker in corso…</p>}
          {fineco && fineco.positions.length > 0 && (
            <span>
              <table className="mbb">
                <thead><tr><th>ISIN</th><th>Titolo</th><th>Ticker</th><th className="num">Quantità</th><th className="num">Prezzo medio</th><th>Valuta</th><th>Primo acquisto</th></tr></thead>
                <tbody>
                  {fineco.positions.map((p) => (
                    <tr key={p.isin}>
                      <td>{p.isin}</td>
                      <td>{finecoNames[p.isin] || p.name}</td>
                      <td>
                        <input
                          value={finecoTickers[p.isin] ?? ''}
                          placeholder="ticker da confermare"
                          onChange={(e) => setFinecoTickers((prev) => ({ ...prev, [p.isin]: e.target.value }))}
                          style={{ width: '110px' }}
                        />
                      </td>
                      <td className="num">{p.quantity}</td>
                      <td className="num">{p.averagePrice}</td>
                      <td>{p.currency}</td>
                      <td>{p.firstPurchaseDate ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {fineco.dividends.length > 0 && (
                <table className="mbb">
                  <thead><tr><th>Titolo</th><th>Ticker</th><th className="num">Importo</th><th>Valuta</th><th>Data pagamento</th></tr></thead>
                  <tbody>
                    {fineco.dividends.map((d, i) => (
                      <tr key={`${d.isin}-${d.paymentDate}-${i}`}>
                        <td>{finecoNames[d.isin] || d.name}</td>
                        <td><strong>{finecoTickers[d.isin] || 'ticker da confermare'}</strong></td>
                        <td className="num">{d.amount}</td>
                        <td>{d.currency}</td>
                        <td>{d.paymentDate}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <button type="button" onClick={doFinecoImport} disabled={busy || resolving}>
                Importa {fineco.positions.length} posizioni{fineco.dividends.length > 0 ? ` e ${fineco.dividends.length} dividendi` : ''}
              </button>
            </span>
          )}
        </span>
      )}
      {skipped.length > 0 && <p className="small">{skipped.join(' ')}</p>}
      {message && <p>{message}</p>}
    </span>
  );
}
