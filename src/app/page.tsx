import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { formatMoney, formatPct, currencyMismatch } from '@/lib/format';
import { holdingCost, holdingValue, holdingReturnPct } from '@/lib/calculations';

export default async function Dashboard() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).single();
  const { data: holdings } = await supabase.from('holdings').select('*').eq('user_id', user.id).order('ticker');
  const { data: dividends } = await supabase.from('dividends').select('*').eq('user_id', user.id);

  const rows = (holdings ?? []).map((h: any) => {
    const divs = (dividends ?? []).filter((d: any) => d.holding_id === h.id).reduce((s: number, d: any) => s + Number(d.amount), 0);
    const calc = { ticker: h.ticker, quantity: Number(h.quantity), averagePrice: Number(h.average_price), currency: h.currency, currentPrice: h.current_price ? Number(h.current_price) : null, dividendsReceived: divs };
    return { h, cost: holdingCost(calc), value: holdingValue(calc), ret: holdingReturnPct(calc), mismatch: currencyMismatch(h.currency, h.current_price_currency) };
  });
  const totalCost = rows.reduce((s, r) => s + r.cost, 0);
  const totalValue = rows.reduce((s, r) => s + (r.value ?? 0), 0);

  return (
    <div>
      <h1>Il mio portafoglio</h1>
      <p>Utente: {profile?.email} — Ruolo: {profile?.role}{profile?.role === 'admin' ? ' — puoi vedere i portafogli di tutti in sola lettura da /admin' : ''}</p>
      <div className="card">
        <p>Costo totale: <strong>{formatMoney(totalCost, 'EUR')}</strong></p>
        <p>Valore attuale (solo posizioni con prezzo verificato): <strong>{formatMoney(totalValue, 'EUR')}</strong></p>
        <p>Rendimento totale: <strong>{totalCost ? formatPct((totalValue - totalCost) / totalCost) : 'n.d.'}</strong></p>
        <p style={{ color: '#666' }}>I valori in valuta estera sono convertiti in euro al cambio corrente. Le posizioni senza prezzo verificato non entrano nel valore totale.</p>
      </div>
      <table>
        <thead><tr><th>Titolo</th><th>Quantità</th><th>Prezzo medio</th><th>Prezzo attuale</th><th>Valore</th><th>Rendimento</th></tr></thead>
        <tbody>
          {rows.map(({ h, value, ret, mismatch }) => (
            <tr key={h.id}>
              <td>{h.ticker} — {h.name}{mismatch ? ' ⚠️ valuta prezzo diversa dalla valuta della posizione' : ''}</td>
              <td>{h.quantity}</td>
              <td>{formatMoney(Number(h.average_price), h.currency)}</td>
              <td>{h.current_price ? formatMoney(Number(h.current_price), h.current_price_currency || h.currency) : 'n.d.'}</td>
              <td>{value !== null ? formatMoney(value, h.current_price_currency || h.currency) : 'n.d.'}</td>
              <td>{formatPct(ret)}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={6}>Portafoglio vuoto: aggiungi la prima posizione dal modulo qui sotto.</td></tr>}
        </tbody>
      </table>
      <p><a href="/admin">Pannello admin (solo admin)</a> · <a href="/login">Esci / cambia utente</a></p>
      <p style={{ color: '#666' }}>Per aggiungere posizioni, dividendi, scenari e upload del bilancio usa i componenti in src/components (HoldingForm, ScenarioForm, UploadBilancio) collegati alle tabelle holdings, dividends, scenarios e documents.</p>
    </div>
  );
}
