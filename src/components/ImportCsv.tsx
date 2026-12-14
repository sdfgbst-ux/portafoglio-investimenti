'use client';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';

// Import di posizioni da un CSV del broker (o dal modello scaricabile).
// Colonne riconosciute (intestazione, maiuscole/minuscole indifferenti):
// ticker (obbligatorio), quantity (obbligatorio), average_price (obbligatorio),
// currency (predefinita EUR), purchase_date, name, sector, notes.
// Separatore rilevato automaticamente (; o ,). I ticker già presenti nel
// portafoglio vengono saltati e segnalati, mai sovrascritti.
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
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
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

  return (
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
      {skipped.length > 0 && <p className="small">{skipped.join(' ')}</p>}
      {message && <p>{message}</p>}
    </span>
  );
}
