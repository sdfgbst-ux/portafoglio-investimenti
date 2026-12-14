import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { formatMoney, formatPct, currencyMismatch } from '@/lib/format';
import { holdingCost, holdingValue, holdingReturnPct } from '@/lib/calculations';
import HoldingForm from '@/components/HoldingForm';
import ScenarioForm from '@/components/ScenarioForm';
import UploadBilancio from '@/components/UploadBilancio';
import DividendForm from '@/components/DividendForm';

export default async function Dashboard() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).single();
  const { data: holdings } = await supabase.from('holdings').select('*').eq('user_id', user.id).order('ticker');
  const { data: dividends } = await supabase.from('dividends').select('*').eq('user_id', user.id).order('payment_date', { ascending: false });
  const { data: scenarios } = await supabase.from('scenarios').select('*').eq('user_id', user.id);
  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const { data: snapshots } = await supabase.from('snapshots').select('*').eq('user_id', user.id).gte('snapshot_date', ninetyDaysAgo).order('snapshot_date');
  const { data: documents } = await supabase.from('documents').select('*').eq('user_id', user.id).order('created_at', { ascending: false });

  const holdingsList = holdings ?? [];
  const tickers = holdingsList.map((h: any) => h.ticker);
  let companyData: any[] = [];
  let newsItems: any[] = [];
  if (tickers.length > 0) {
    const { data: cd } = await supabase.from('company_data').select('*').in('ticker', tickers);
    companyData = cd ?? [];
    const { data: news } = await supabase.from('news_items').select('*').in('ticker', tickers).order('published_at', { ascending: false }).limit(20);
    newsItems = news ?? [];
  }

  const rows = holdingsList.map((h: any) => {
    const divs = (dividends ?? []).filter((d: any) => d.holding_id === h.id).reduce((s: number, d: any) => s + Number(d.amount || 0), 0);
    const calc = { ticker: h.ticker, quantity: Number(h.quantity), averagePrice: Number(h.average_price), currency: h.currency, currentPrice: h.current_price == null ? null : Number(h.current_price), currentPriceCurrency: h.current_price_currency ?? h.currency, priceSource: h.price_source ?? '', priceAsOf: h.price_as_of ?? '', dividendsReceived: divs };
    return { h, divs, cost: holdingCost(calc), value: holdingValue(calc), ret: holdingReturnPct(calc), mismatch: currencyMismatch(h.currency, h.current_price_currency) };
  });
  const totalCost = rows.reduce((s, r) => s + r.cost, 0);
  const totalValue = rows.reduce((s, r) => s + (r.value ?? 0), 0);
  const totalDividends = (dividends ?? []).reduce((s: number, d: any) => s + Number(d.amount || 0), 0);

  const snapshotList = snapshots ?? [];
  const values = snapshotList.map((s: any) => Number(s.total_value_eur));
  const minValue = values.length ? Math.min(...values) : 0;
  const maxValue = values.length ? Math.max(...values) : 0;
  const chartPoints = snapshotList.map((s: any, i: number) => {
    const x = snapshotList.length > 1 ? 10 + (i / (snapshotList.length - 1)) * 580 : 300;
    const y = maxValue > minValue ? 190 - ((Number(s.total_value_eur) - minValue) / (maxValue - minValue)) * 170 : 100;
    return `${x},${y}`;
  }).join(' ');

  return (
    <div>
      <h1>Il mio portafoglio</h1>
      <p>Utente: {profile?.email ?? user.email} — Ruolo: {profile?.role ?? 'user'}{profile?.role === 'admin' ? ' — puoi vedere i portafogli di tutti gli utenti dalla sezione admin.' : ''}</p>
      <p><a href="/admin">Pannello admin</a> | <a href="/auth/signout">Esci</a></p>
      <div className="card">
        <p>Costo totale: <strong>{formatMoney(totalCost, 'EUR')}</strong></p>
        <p>Valore attuale (solo posizioni con prezzo verificato): <strong>{formatMoney(totalValue, 'EUR')}</strong></p>
        <p>Rendimento totale: <strong>{totalCost ? formatPct((totalValue - totalCost) / totalCost) : 'n.d.'}</strong></p>
        <p>Dividendi totali registrati: <strong>{formatMoney(totalDividends, 'EUR')}</strong></p>
        <p style={{ color: '#666' }}>I valori in valuta estera sono convertiti in euro al cambio corrente. Le posizioni senza prezzo verificato non entrano nel valore attuale.</p>
      </div>
      <section>
        <h2>Andamento nel tempo</h2>
        {snapshotList.length >= 2 ? (
          <svg viewBox="0 0 600 200" width="100%" height="200" role="img" aria-label="Andamento del valore del portafoglio negli ultimi 90 giorni">
            <polyline fill="none" stroke="#2563eb" strokeWidth="2" points={chartPoints} />
          </svg>
        ) : (
          <p>Non ci sono ancora abbastanza snapshot per disegnare il grafico (servono almeno 2 snapshot negli ultimi 90 giorni).</p>
        )}
      </section>
      <table>
        <thead><tr><th>Titolo</th><th>Quantità</th><th>Prezzo medio</th><th>Prezzo attuale</th><th>Valore</th><th>Rendimento</th><th>Dividendi</th><th>Valuta</th></tr></thead>
        <tbody>
          {rows.map(({ h, value, ret, divs, mismatch }) => (
            <tr key={h.id}>
              <td>{h.ticker} — {h.name}</td>
              <td>{h.quantity}</td>
              <td>{formatMoney(Number(h.average_price), h.currency)}</td>
              <td>{h.current_price == null ? 'n.d.' : formatMoney(Number(h.current_price), h.current_price_currency ?? h.currency)}</td>
              <td>{value == null ? 'n.d.' : formatMoney(value, h.currency)}</td>
              <td>{formatPct(ret)}</td>
              <td>{formatMoney(divs, h.currency)}</td>
              <td>{h.currency}{mismatch ? ' — prezzo in valuta diversa' : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <HoldingForm />
      {rows.map(({ h, cost, value, ret }) => {
        const holdingScenarios = (scenarios ?? []).filter((s: any) => s.holding_id === h.id);
        const company = companyData.find((c: any) => c.ticker === h.ticker);
        return (
          <section key={h.id} className="card">
            <h3>{h.ticker} — {h.name}</h3>
            <p>Costo: {formatMoney(cost, h.currency)} — Valore: {value == null ? 'n.d.' : formatMoney(value, h.currency)} — Rendimento: {formatPct(ret)}</p>
            <ScenarioForm holdingId={h.id} currentPrice={h.current_price} currency={h.currency} />
            {holdingScenarios.length > 0 ? (
              <table>
                <thead><tr><th>Scenario</th><th>Target</th><th>Probabilità</th><th>Orizzonte (mesi)</th><th>Fonte</th></tr></thead>
                <tbody>
                  {holdingScenarios.map((s: any) => (
                    <tr key={s.id}>
                      <td>{s.scenario}</td>
                      <td>{formatMoney(Number(s.target_price), s.target_currency ?? h.currency)}</td>
                      <td>{formatPct(Number(s.probability))}</td>
                      <td>{s.horizon_months ?? '—'}</td>
                      <td>{s.source ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p>Nessuno scenario salvato per questa posizione.</p>
            )}
            <DividendForm holdingId={h.id} ticker={h.ticker} />
            <UploadBilancio holdingId={h.id} ticker={h.ticker} />
            {company ? (
              <div>
                <h4>Dati compagnia</h4>
                <p>Free cash flow: {company.fcf == null ? 'n.d.' : formatMoney(Number(company.fcf), company.fcf_currency ?? 'EUR')}</p>
                <p>EPS: {company.eps == null ? 'n.d.' : formatMoney(Number(company.eps), company.eps_currency ?? 'EUR')}</p>
                <p>Debito totale: {company.total_debt == null ? 'n.d.' : formatMoney(Number(company.total_debt), company.debt_currency ?? 'EUR')}</p>
                <p>Target di consenso: {company.consensus_target == null ? 'n.d.' : formatMoney(Number(company.consensus_target), company.consensus_target_currency ?? 'EUR')}{company.consensus_analysts ? ` (${company.consensus_analysts} analisti)` : ''}</p>
                <p>Fonte: {company.source_url ? <a href={company.source_url}>{company.source_name ?? company.source_url}</a> : (company.source_name ?? 'n.d.')}{company.verified_at ? ` — verificato il ${company.verified_at}` : ''}</p>
              </div>
            ) : (
              <p>Dati compagnia non ancora disponibili da fonti ufficiali verificate.</p>
            )}
          </section>
        );
      })}
      <section>
        <h2>Dividendi</h2>
        <p>Totale dividendi registrati: <strong>{formatMoney(totalDividends, 'EUR')}</strong></p>
        {(dividends ?? []).length === 0 ? (
          <p>Nessun dividendo registrato.</p>
        ) : (
          <table>
            <thead><tr><th>Ticker</th><th>Importo</th><th>Data pagamento</th><th>Fonte</th></tr></thead>
            <tbody>
              {(dividends ?? []).map((d: any) => (
                <tr key={d.id}>
                  <td>{d.ticker}</td>
                  <td>{formatMoney(Number(d.amount), d.currency)}</td>
                  <td>{d.payment_date}</td>
                  <td>{d.source ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section>
        <h2>Bilanci caricati</h2>
        {(documents ?? []).length === 0 ? (
          <p>Nessun bilancio caricato.</p>
        ) : (
          <table>
            <thead><tr><th>File</th><th>Ticker</th><th>FCF estratto</th><th>EPS estratto</th><th>Debito estratto</th><th>Note</th></tr></thead>
            <tbody>
              {(documents ?? []).map((doc: any) => (
                <tr key={doc.id}>
                  <td>{doc.file_name}</td>
                  <td>{doc.ticker}</td>
                  <td>{doc.extracted_fcf ?? '—'}</td>
                  <td>{doc.extracted_eps ?? '—'}</td>
                  <td>{doc.extracted_debt ?? '—'}</td>
                  <td>{doc.extracted_notes ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section>
        <h2>Notizie</h2>
        <p>Solo notizie da fonti ufficiali.</p>
        {newsItems.length === 0 ? (
          <p>Non ci sono ancora notizie da fonti ufficiali per i ticker in portafoglio.</p>
        ) : (
          <ul>
            {newsItems.map((n: any) => (
              <li key={n.id}>
                <a href={n.source_url}>{n.title}</a> — {n.source_name}{n.published_at ? ` (${n.published_at})` : ''}
                {n.summary ? <p>{n.summary}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
