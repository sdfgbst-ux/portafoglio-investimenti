import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { formatMoney, formatPct, currencyMismatch } from '@/lib/format';
import { holdingCost, holdingValue, holdingReturnPct } from '@/lib/calculations';
import HoldingForm from '@/components/HoldingForm';
import ScenarioForm from '@/components/ScenarioForm';
import UploadBilancio from '@/components/UploadBilancio';
import DividendForm from '@/components/DividendForm';
import ClosedHoldingForm from '@/components/ClosedHoldingForm';
import DividendExport from '@/components/DividendExport';
import SignOutButton from '@/components/SignOutButton';

export default async function Dashboard() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).single();
  const { data: holdings } = await supabase.from('holdings').select('*').eq('user_id', user.id).order('ticker', { ascending: true });
  const { data: dividends } = await supabase.from('dividends').select('*').eq('user_id', user.id).order('payment_date', { ascending: false });
  const { data: scenarios } = await supabase.from('scenarios').select('*').eq('user_id', user.id);
  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const { data: snapshots } = await supabase.from('snapshots').select('*').eq('user_id', user.id).gte('snapshot_date', ninetyDaysAgo).order('snapshot_date', { ascending: true });
  const { data: documents } = await supabase.from('documents').select('*').eq('user_id', user.id).order('uploaded_at', { ascending: false });
  const { data: closedHoldings } = await supabase.from('closed_holdings').select('*').eq('user_id', user.id).order('sell_date', { ascending: false });

  const holdingsList = holdings ?? [];
  const tickers = holdingsList.map((h: any) => h.ticker);
  let companyData: any[] = [];
  let newsItems: any[] = [];
  if (tickers.length > 0) {
    const { data: cd } = await supabase.from('company_data').select('*').in('ticker', tickers);
    companyData = cd ?? [];
    const { data: news } = await supabase.from('news_items').select('*').in('ticker', tickers).order('published_at', { ascending: false }).limit(10);
    newsItems = news ?? [];
  }
  const rows = holdingsList.map((h: any) => {
    const divs = (dividends ?? []).filter((d: any) => d.holding_id === h.id).reduce((s: number, d: any) => s + Number(d.amount ?? 0), 0);
    const calc = { ticker: h.ticker, quantity: Number(h.quantity), averagePrice: Number(h.average_price), currency: h.currency, currentPrice: h.current_price === null ? null : Number(h.current_price), currentPriceCurrency: h.current_price_currency, dividendsReceived: divs };
    return { ...h, divs, cost: holdingCost(calc), value: holdingValue(calc), ret: holdingReturnPct(calc), mismatch: currencyMismatch(h.currency, h.current_price_currency) };
  });
  const totalCost = rows.reduce((s: number, r: any) => s + r.cost, 0);
  const hasVerifiedPrice = rows.some((r: any) => r.value !== null);
  const totalValue = rows.reduce((s: number, r: any) => s + (r.value ?? 0), 0);
  const totalDivs = rows.reduce((s: number, r: any) => s + r.divs, 0);
  const totalRet = hasVerifiedPrice && totalCost > 0 ? (totalValue + totalDivs - totalCost) / totalCost : null;
  const chartData = (snapshots ?? []).map((s: any) => ({ date: s.snapshot_date, value: Number(s.total_value_eur) }));
  const chartMin = chartData.length ? Math.min(...chartData.map((p: any) => p.value)) : 0;
  const chartMax = chartData.length ? Math.max(...chartData.map((p: any) => p.value)) : 0;
  const chartRange = chartMax - chartMin || 1;
  const chartPoints = chartData.map((p: any, i: number) => { const x = chartData.length > 1 ? (i / (chartData.length - 1)) * 100 : 50; const y = 100 - ((p.value - chartMin) / chartRange) * 90; return `${x.toFixed(1)},${y.toFixed(1)}`; }).join(' ');
  const closedList = closedHoldings ?? [];
  const dividendsByYear = new Map<string, { year: string; currency: string; total: number; count: number }>();
  for (const d of dividends ?? []) {
    const year = String(d.payment_date ?? '').slice(0, 4) || '-';
    const key = `${year}|${d.currency}`;
    const entry = dividendsByYear.get(key) ?? { year, currency: d.currency, total: 0, count: 0 };
    entry.total += Number(d.amount ?? 0);
    entry.count += 1;
    dividendsByYear.set(key, entry);
  }
  const dividendsByYearList = [...dividendsByYear.values()].sort((a, b) => b.year.localeCompare(a.year) || a.currency.localeCompare(b.currency));
  const dividendsTotalByYear = new Map<string, number>();
  for (const d of dividends ?? []) {
    const year = String(d.payment_date ?? '').slice(0, 4);
    if (!year) continue;
    dividendsTotalByYear.set(year, (dividendsTotalByYear.get(year) ?? 0) + Number(d.amount ?? 0));
  }
  const closedWithGain = closedList.map((c: any) => {
    const cost = Number(c.quantity ?? 0) * Number(c.average_price ?? 0);
    const gain = (Number(c.sell_price ?? 0) - Number(c.average_price ?? 0)) * Number(c.quantity ?? 0) + Number(c.dividends_received ?? 0);
    return { ...c, cost, gain, ret: cost > 0 ? gain / cost : null };
  });
  const realizedByYear = new Map<string, { year: string; currency: string; gain: number; count: number }>();
  for (const c of closedWithGain) {
    const year = String(c.sell_date ?? '').slice(0, 4) || '-';
    const key = `${year}|${c.currency}`;
    const entry = realizedByYear.get(key) ?? { year, currency: c.currency, gain: 0, count: 0 };
    entry.gain += c.gain;
    entry.count += 1;
    realizedByYear.set(key, entry);
  }
  const realizedByYearList = [...realizedByYear.values()].sort((a, b) => b.year.localeCompare(a.year) || a.currency.localeCompare(b.currency));
  const snapshotByYear = new Map<string, { first: number; last: number }>();
  for (const s of snapshots ?? []) {
    const year = String(s.snapshot_date ?? '').slice(0, 4);
    if (!year) continue;
    const value = Number(s.total_value_eur ?? 0);
    const entry = snapshotByYear.get(year);
    if (!entry) snapshotByYear.set(year, { first: value, last: value });
    else entry.last = value;
  }
  const yearlyReturn: { year: string; first: number; last: number; dividends: number; ret: number | null }[] = [];
  const snapshotYears = [...snapshotByYear.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  for (const entry of snapshotYears) {
    const year = entry[0];
    const s = entry[1];
    const divs = dividendsTotalByYear.get(year) ?? 0;
    yearlyReturn.push({ year, first: s.first, last: s.last, dividends: divs, ret: s.first > 0 ? (s.last - s.first + divs) / s.first : null });
  }
  return (
    <main>
      <h1>Portafoglio investimenti</h1>
      <p>Benvenuto, {user.email} — Ruolo: {profile?.role ?? 'user'}</p>
      {profile?.role === 'admin' && <p><a href="/admin">Area admin</a></p>}
      <SignOutButton />
      <section>
        <h2>Riepilogo</h2>
        <p>Valore totale: {hasVerifiedPrice ? formatMoney(totalValue, 'EUR') : 'n.d. (nessun prezzo attuale verificato)'}</p>
        <p>Costo totale: {formatMoney(totalCost, 'EUR')}</p>
        <p>Rendimento totale: {totalRet === null ? 'n.d.' : formatPct(totalRet)}</p>
        <p>Dividendi incassati: {formatMoney(totalDivs, 'EUR')}</p>
      </section>
      <section>
        <h2>Andamento</h2>
        {chartData.length === 0 ? <p>Nessuno snapshot ancora.</p> : <svg width="100%" height="180" viewBox="0 0 100 100" preserveAspectRatio="none"><polyline fill="none" stroke="currentColor" strokeWidth="1.5" points={chartPoints} /></svg>}
        <table>
          <thead><tr><th>Data</th><th>Valore totale</th></tr></thead>
          <tbody>{(snapshots ?? []).map((s: any) => (<tr key={s.id}><td>{s.snapshot_date}</td><td>{formatMoney(Number(s.total_value_eur), 'EUR')}</td></tr>))}</tbody>
        </table>
      </section>
      <section>
        <h2>Posizioni</h2>
        <table>
          <thead><tr><th>Ticker</th><th>Nome</th><th>Quantità</th><th>Prezzo medio</th><th>Prezzo attuale</th><th>Valore</th><th>Rendimento</th><th>Dividendi</th><th>Valuta</th></tr></thead>
          <tbody>{rows.map((r: any) => (<tr key={r.id}><td>{r.ticker}</td><td>{r.name}</td><td>{r.quantity}</td><td>{formatMoney(Number(r.average_price), r.currency)}</td><td>{r.current_price === null ? '—' : formatMoney(Number(r.current_price), r.current_price_currency ?? r.currency)}</td><td>{formatMoney(r.value, r.current_price_currency ?? r.currency)}</td><td>{r.ret === null ? '—' : formatPct(r.ret)}</td><td>{formatMoney(r.divs, r.currency)}</td><td>{r.currency}</td></tr>))}</tbody>
        </table>
        <HoldingForm />
      </section>
      <section>
        <h2>Scenari</h2>
        {(scenarios ?? []).length === 0 ? <p>Nessuno scenario salvato ancora.</p> : (
          <table>
            <thead><tr><th>Titolo</th><th>Scenario</th><th>Target</th><th>Probabilità</th><th>Fonte</th></tr></thead>
            <tbody>
              {(scenarios ?? []).map((s: any) => {
                const holding = holdingsList.find((x: any) => x.id === s.holding_id);
                return (
                  <tr key={s.id}>
                    <td>{holding ? holding.ticker : ''}</td>
                    <td>{s.scenario}</td>
                    <td>{formatMoney(Number(s.target_price), s.target_currency)}</td>
                    <td>{(Number(s.probability) * 100).toFixed(0) + ' %'}</td>
                    <td>{s.source}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {holdingsList.map((h: any) => (<div key={h.id}><h3>{h.ticker} - {h.name}</h3><ScenarioForm holdingId={h.id} currentPrice={h.current_price === null ? null : Number(h.current_price)} currency={h.currency} /></div>))}
      </section>
      <section>
        <h2>Dividendi</h2>
        <table>
          <thead><tr><th>Ticker</th><th>Importo</th><th>Valuta</th><th>Data pagamento</th><th>Fonte</th></tr></thead>
          <tbody>{(dividends ?? []).map((d: any) => (<tr key={d.id}><td>{d.ticker}</td><td>{formatMoney(Number(d.amount), d.currency)}</td><td>{d.currency}</td><td>{d.payment_date}</td><td>{d.source}</td></tr>))}</tbody>
        </table>
        {holdingsList.map((h: any) => (<div key={h.id}><h3>{h.ticker} - {h.name}</h3><DividendForm holdingId={h.id} ticker={h.ticker} /></div>))}
      </section>
      <section>
        <h2>Dividendi incassati per anno</h2>
        <DividendExport dividends={(dividends ?? []).map((d: any) => ({ ticker: d.ticker, amount: Number(d.amount ?? 0), currency: d.currency, payment_date: String(d.payment_date ?? '') }))} />
        <table>
          <thead><tr><th>Anno</th><th>Valuta</th><th>Totale</th><th>N. pagamenti</th></tr></thead>
          <tbody>{dividendsByYearList.map((row) => (<tr key={`${row.year}-${row.currency}`}><td>{row.year}</td><td>{row.currency}</td><td>{formatMoney(row.total, row.currency)}</td><td>{row.count}</td></tr>))}</tbody>
        </table>
      </section>
      <section>
        <h2>Rendimento per anno</h2>
        <table>
          <thead><tr><th>Anno</th><th>Valore a inizio anno</th><th>Valore a fine anno</th><th>Dividendi dell'anno</th><th>Rendimento</th></tr></thead>
          <tbody>{yearlyReturn.map((row) => (<tr key={row.year}><td>{row.year}</td><td>{formatMoney(row.first, 'EUR')}</td><td>{formatMoney(row.last, 'EUR')}</td><td>{formatMoney(row.dividends, 'EUR')}</td><td>{row.ret === null ? '—' : formatPct(row.ret)}</td></tr>))}</tbody>
        </table>
        <h3>Guadagno realizzato posizioni passate per anno di vendita</h3>
        <table>
          <thead><tr><th>Anno di vendita</th><th>Valuta</th><th>Guadagno realizzato</th><th>N. posizioni</th></tr></thead>
          <tbody>{realizedByYearList.map((row) => (<tr key={`${row.year}-${row.currency}`}><td>{row.year}</td><td>{row.currency}</td><td>{formatMoney(row.gain, row.currency)}</td><td>{row.count}</td></tr>))}</tbody>
        </table>
      </section>
      <section>
        <h2>Posizioni passate (vendute)</h2>
        <ClosedHoldingForm />
        <table>
          <thead><tr><th>Ticker</th><th>Nome</th><th>Quantità</th><th>Prezzo medio</th><th>Prezzo di vendita</th><th>Dividendi</th><th>Guadagno realizzato</th><th>Rendimento</th><th>Data acquisto</th><th>Data vendita</th></tr></thead>
          <tbody>{closedWithGain.map((c: any) => (<tr key={c.id}><td>{c.ticker}</td><td>{c.name}</td><td>{c.quantity}</td><td>{formatMoney(Number(c.average_price ?? 0), c.currency)}</td><td>{formatMoney(Number(c.sell_price ?? 0), c.currency)}</td><td>{formatMoney(Number(c.dividends_received ?? 0), c.currency)}</td><td>{formatMoney(c.gain, c.currency)}</td><td>{c.ret === null ? '—' : formatPct(c.ret)}</td><td>{c.purchase_date ?? '—'}</td><td>{c.sell_date ?? '—'}</td></tr>))}</tbody>
        </table>
      </section>
      <section>
        <h2>Bilanci caricati</h2>
        {(documents ?? []).length === 0 ? <p>Nessun bilancio caricato ancora.</p> : (
          <table>
            <thead><tr><th>File</th><th>Ticker</th><th>FCF</th><th>EPS</th><th>Debito</th><th>Caricato il</th></tr></thead>
            <tbody>
              {(documents ?? []).map((b: any) => (
                <tr key={b.id}>
                  <td>{b.file_name}</td>
                  <td>{b.ticker}</td>
                  <td>{b.extracted_fcf ?? 'n.d.'}</td>
                  <td>{b.extracted_eps ?? 'n.d.'}</td>
                  <td>{b.extracted_debt ?? 'n.d.'}</td>
                  <td>{b.uploaded_at ? new Date(b.uploaded_at).toLocaleDateString('it-IT') : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {holdingsList.map((h: any) => (<div key={h.id}><h3>{h.ticker} - {h.name}</h3><UploadBilancio holdingId={h.id} ticker={h.ticker} /></div>)}
        <p>Per caricare un bilancio vai alla pagina <Link href="/bilanci">Bilanci</Link>.</p>
      </section>
      <section>
        <h2>Dati compagnia</h2>
        {companyData.length === 0 ? <p>Nessun dato compagnia verificato ancora.</p> : companyData.map((c: any) => (
          <div key={c.ticker}>
            <h3>{c.ticker} - {c.name}</h3>
            <p>FCF: {c.fcf != null ? formatMoney(c.fcf, c.fcf_currency ?? 'EUR') : 'n.d.'}</p>
            <p>EPS: {c.eps ?? 'n.d.'}</p>
            <p>Debito: {c.total_debt != null ? formatMoney(c.total_debt, c.fcf_currency ?? 'EUR') : 'n.d.'}</p>
            <p>Target consenso: {c.consensus_target != null ? formatMoney(c.consensus_target, c.consensus_target_currency ?? 'EUR') : 'n.d.'}</p>
            <p>Fonte: {c.source_url ? <a href={c.source_url} target="_blank" rel="noreferrer">{c.source_name ?? c.source_url}</a> : (c.source_name ?? 'n.d.')}</p>
            <p>Verificato il: {c.verified_at ? new Date(c.verified_at).toLocaleDateString('it-IT') : 'n.d.'}</p>
          </div>
        ))}
      </section>
      <section>
        <h2>Notizie</h2>
        {newsItems.length === 0 ? <p>Nessuna notizia verificata ancora per i tuoi titoli.</p> : newsItems.map((n: any) => (<article key={n.id}><h3><a href={n.source_url} target="_blank" rel="noreferrer">{n.title}</a></h3><p>{n.ticker} - {n.source_name} - {new Date(n.published_at).toLocaleDateString('it-IT')}</p><p>{n.summary}</p></article>))}
      </section>
    </main>
  );
}
