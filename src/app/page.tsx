import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { formatMoney, formatPct, currencyMismatch } from '@/lib/format';
import { holdingCost, holdingValue, holdingReturnPct } from '@/lib/calculations';
import HoldingForm from '@/components/HoldingForm';
import ScenarioForm from '@/components/ScenarioForm';
import UploadBilancio from '@/components/UploadBilancio';
import DividendForm from '@/components/DividendForm';
import ClosedHoldingForm from '@/components/ClosedHoldingForm';
import DividendExport from '@/components/DividendExport';
import SignOutButton from '@/components/SignOutButton';
import HoldingActions from '@/components/HoldingActions';
import DeleteButton from '@/components/DeleteButton';
import CompanyDataForm from '@/components/CompanyDataForm';
import RefreshButton from '@/components/RefreshButton';

export default async function Dashboard() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  let { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (!profile) {
    const admin = createAdminClient();
    await admin.from('profiles').upsert({ id: user.id, email: user.email, role: 'user' }, { onConflict: 'id' });
    const reread = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
    profile = reread.data;
  }
  const { data: holdings } = await supabase.from('holdings').select('*').eq('user_id', user.id).order('ticker');
  const { data: dividends } = await supabase.from('dividends').select('*').eq('user_id', user.id).order('payment_date', { ascending: false });
  const { data: scenarios } = await supabase.from('scenarios').select('*').eq('user_id', user.id);
  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const { data: snapshots } = await supabase.from('snapshots').select('*').eq('user_id', user.id).gte('snapshot_date', ninetyDaysAgo).order('snapshot_date');
  const { data: documents } = await supabase.from('documents').select('*').eq('user_id', user.id).order('uploaded_at', { ascending: false });
  const { data: closedHoldings } = await supabase.from('closed_holdings').select('*').eq('user_id', user.id).order('sell_date', { ascending: false });
  const holdingsList = holdings ?? [];
  const tickers = holdingsList.map((h: any) => h.ticker);
  let companyData: any[] = [];
  let newsItems: any[] = [];
  if (tickers.length > 0) {
    const { data: cd } = await supabase.from('company_data').select('*').in('ticker', tickers);
    companyData = cd ?? [];
    const { data: news } = await supabase.from('news_items').select('*').in('ticker', tickers).order('published_at', { ascending: false });
    newsItems = news ?? [];
  }
  const dividendsByYear: Record<string, { year: number; currency: string; total: number; count: number }> = {};
  for (const d of dividends ?? []) {
    const year = new Date(d.payment_date).getFullYear();
    const key = `${year}-${d.currency}`;
    if (!dividendsByYear[key]) dividendsByYear[key] = { year, currency: d.currency, total: 0, count: 0 };
    dividendsByYear[key].total += Number(d.amount ?? 0);
    dividendsByYear[key].count += 1;
  }
  const dividendsByYearList = Object.values(dividendsByYear).sort((a, b) => b.year - a.year);
  const closedWithGain = (closedHoldings ?? []).map((c: any) => ({ ...c, gain: c.quantity * c.sell_price - c.quantity * c.average_price, ret: c.average_price ? (c.sell_price - c.average_price) / c.average_price : null }));
  const realizedByYear: Record<string, { year: number; currency: string; gain: number; count: number }> = {};
  for (const c of closedWithGain) {
    const year = new Date(c.sell_date).getFullYear();
    const key = `${year}-${c.currency}`;
    if (!realizedByYear[key]) realizedByYear[key] = { year, currency: c.currency, gain: 0, count: 0 };
    realizedByYear[key].gain += c.gain;
    realizedByYear[key].count += 1;
  }
  const realizedByYearList = Object.values(realizedByYear).sort((a, b) => b.year - a.year);
  const snapshotByYear: Record<number, { year: number; first: number; last: number }> = {};
  for (const s of snapshots ?? []) {
    const year = new Date(s.snapshot_date).getFullYear();
    if (!snapshotByYear[year]) snapshotByYear[year] = { year, first: Number(s.total_value_eur), last: Number(s.total_value_eur) };
    snapshotByYear[year].last = Number(s.total_value_eur);
  }
  const yearlyReturn = Object.values(snapshotByYear).sort((a, b) => a.year - b.year).map((s) => {
    const divs = (dividends ?? []).filter((d: any) => new Date(d.payment_date).getFullYear() === s.year).reduce((sum: number, d: any) => sum + Number(d.amount ?? 0), 0);
    return { ...s, dividends: divs, ret: s.first > 0 ? (s.last + divs - s.first) / s.first : null };
  });
  const holdingTickerById: Record<string, string> = {};
  for (const h of holdingsList) holdingTickerById[h.id] = h.ticker;
  const rows = holdingsList.map((h: any) => {
    const dividendsForHolding = (dividends ?? []).filter((d: any) => d.holding_id === h.id);
    const dividendsReceived = dividendsForHolding.reduce((s: number, d: any) => s + Number(d.amount ?? 0), 0);
    const calc = { ticker: h.ticker, quantity: h.quantity, averagePrice: h.average_price, currency: h.currency, currentPrice: h.current_price ?? null, dividendsReceived };
    const cost = holdingCost(calc);
    const value = holdingValue(calc);
    const ret = holdingReturnPct(calc);
    return { ...h, cost, value, ret, divs: dividendsReceived };
  });
  // Totali in EUR con i cambi da fx_rates (EUR = 1, cambio piu recente per valuta).
  const { data: fxRows } = await supabase.from('fx_rates').select('base_currency, rate, as_of').order('as_of', { ascending: false });
  const fxMap: Record<string, number> = { EUR: 1 };
  for (const row of fxRows || []) {
    if (!(row.base_currency in fxMap)) fxMap[row.base_currency] = Number(row.rate);
  }
  function toEur(amount: number, currency: string) {
    const rate = fxMap[currency];
    if (rate === undefined) return null;
    return amount * rate;
  }
  let totalCost = 0;
  let totalValue = 0;
  let totalDivs = 0;
  let totalsPartial = false;
  const hasVerifiedPrice = rows.some((r: any) => r.value !== null);
  for (const r of rows) {
    const costEur = toEur(r.cost, r.currency);
    if (costEur === null) totalsPartial = true;
    else totalCost += costEur;
    if (r.value !== null) {
      const valueEur = toEur(r.value, r.current_price_currency ?? r.currency);
      if (valueEur === null) totalsPartial = true;
      else totalValue += valueEur;
    }
  }
  for (const d of dividends ?? []) {
    const divEur = toEur(Number(d.amount ?? 0), d.currency);
    if (divEur === null) totalsPartial = true;
    else totalDivs += divEur;
  }
  const totalRet = hasVerifiedPrice && totalCost > 0 ? (totalValue + totalDivs - totalCost) / totalCost : null;
  const chartData = (snapshots ?? []).map((s: any) => ({ date: s.snapshot_date, value: Number(s.total_value_eur) }));
  const chartMin = chartData.length ? Math.min(...chartData.map((p: any) => p.value)) : 0;
  const chartMax = chartData.length ? Math.max(...chartData.map((p: any) => p.value)) : 0;
  const chartRange = chartMax - chartMin || 1;
  const chartPoints = chartData.map((p: any, i: number) => { const x = chartData.length > 1 ? (i / (chartData.length - 1)) * 100 : 50; const y = 100 - ((p.value - chartMin) / chartRange) * 100; return { x, y }; });
  return (
    <main>
      <h1>Portafoglio investimenti</h1>
      <p>Benvenuto {user.email} — Ruolo: {profile?.role ?? 'user'}</p>
      {profile?.role === 'admin' ? <p><Link href="/admin">Vai al pannello admin</Link></p> : null}
      <SignOutButton />
      <section>
        <h2>Riepilogo</h2>
        <p>Valore totale: {hasVerifiedPrice ? formatMoney(totalValue, 'EUR') : 'n.d. (nessun prezzo attuale)'}</p>
        <p>Costo totale: {formatMoney(totalCost, 'EUR')}</p>
        <p>Rendimento totale: {totalRet === null ? 'n.d.' : formatPct(totalRet)}</p>
        <p>Dividendi incassati: {formatMoney(totalDivs, 'EUR')}</p>
        <p><RefreshButton /></p>
        <p>Prezzi da Yahoo Finance, cambi da Frankfurter (BCE); aggiornamento automatico ogni giorno alle 07:25.</p>
        {totalsPartial ? <p>Nota: alcuni totali sono parziali perché manca il cambio per una valuta.</p> : null}
      </section>
      <section>
        <h2>Andamento</h2>
        {chartData.length === 0 ? <p>Nessuno snapshot ancora.</p> : <svg width="100%" height="180" viewBox="0 0 100 100" preserveAspectRatio="none"><polyline fill="none" stroke="black" strokeWidth="1" points={chartPoints.map((p: any) => `${p.x},${p.y}`).join(' ')} /></svg>}
        <table>
          <thead><tr><th>Data</th><th>Valore totale</th></tr></thead>
          <tbody>{(snapshots ?? []).map((s: any) => (<tr key={s.id}><td>{s.snapshot_date}</td><td>{formatMoney(Number(s.total_value_eur), 'EUR')}</td></tr>))}</tbody>
        </table>
      </section>
      <section>
        <h2>Posizioni</h2>
        <table>
          <thead><tr><th>Ticker</th><th>Nome</th><th>Quantità</th><th>Prezzo medio</th><th>Prezzo attuale</th><th>Valore</th><th>Costo</th><th>Rendimento</th><th>Dividendi</th><th>Azioni</th></tr></thead>
          <tbody>{rows.map((r: any) => (<tr key={r.id}><td>{r.ticker}</td><td>{r.name}</td><td>{r.quantity}</td><td>{formatMoney(Number(r.average_price), r.currency)}</td><td>{r.current_price === null ? '—' : formatMoney(Number(r.current_price), r.current_price_currency ?? r.currency)}</td><td>{r.value === null ? '—' : formatMoney(r.value, r.current_price_currency ?? r.currency)}</td><td>{formatMoney(r.cost, r.currency)}</td><td>{r.ret === null ? '—' : formatPct(r.ret)}</td><td>{formatMoney(r.divs, r.currency)}</td><td><HoldingActions holding={{ id: r.id, ticker: r.ticker, quantity: r.quantity, average_price: r.average_price }} /></td></tr>))}</tbody>
        </table>
        <HoldingForm />
      </section>
      <section>
        <h2>Scenari</h2>
        {holdingsList.map((h: any) => (<div key={h.id}><h3>{h.ticker} - {h.name}</h3><ScenarioForm holdingId={h.id} currentPrice={h.current_price} currency={h.currency} /></div>))}
        <table>
          <thead><tr><th>Ticker</th><th>Nome scenario</th><th>Prezzo scenario</th><th>EPS</th><th>Note</th></tr></thead>
          <tbody>{(scenarios ?? []).map((s: any) => (<tr key={s.id}><td>{holdingTickerById[s.holding_id] ?? '—'}</td><td>{s.scenario_name}</td><td>{s.price_scenario}</td><td>{s.eps}</td><td>{s.note}</td></tr>))}</tbody>
        </table>
      </section>
      <section>
        <h2>Dividendi</h2>
        {holdingsList.map((h: any) => (<div key={h.id}><h3>{h.ticker} - {h.name}</h3><DividendForm holdingId={h.id} ticker={h.ticker} /></div>))}
        <table>
          <thead><tr><th>Ticker</th><th>Importo</th><th>Valuta</th><th>Data pagamento</th><th>Fonte</th><th>Azioni</th></tr></thead>
          <tbody>{(dividends ?? []).map((d: any) => (<tr key={d.id}><td>{d.ticker}</td><td>{formatMoney(Number(d.amount), d.currency)}</td><td>{d.currency}</td><td>{d.payment_date}</td><td>{d.source}</td><td><DeleteButton table="dividends" id={d.id} label={`il dividendo ${d.ticker} del ${d.payment_date}`} /></td></tr>))}</tbody>
        </table>
        <h3>Dividendi incassati per anno</h3>
        <DividendExport dividends={(dividends ?? []).map((d: any) => ({ ticker: d.ticker, amount: Number(d.amount), currency: d.currency, payment_date: d.payment_date }))} />
        <table>
          <thead><tr><th>Anno</th><th>Valuta</th><th>Totale</th><th>Numero</th></tr></thead>
          <tbody>{dividendsByYearList.map((row) => (<tr key={`${row.year}-${row.currency}`}><td>{row.year}</td><td>{row.currency}</td><td>{formatMoney(row.total, row.currency)}</td><td>{row.count}</td></tr>))}</tbody>
        </table>
        <h3>Rendimento per anno</h3>
        <table>
          <thead><tr><th>Anno</th><th>Valore iniziale</th><th>Valore finale</th><th>Dividendi</th><th>Rendimento</th></tr></thead>
          <tbody>{yearlyReturn.map((row) => (<tr key={row.year}><td>{row.year}</td><td>{formatMoney(row.first, 'EUR')}</td><td>{formatMoney(row.last, 'EUR')}</td><td>{formatMoney(row.dividends, 'EUR')}</td><td>{row.ret === null ? '—' : formatPct(row.ret)}</td></tr>))}</tbody>
        </table>
      </section>
      <section>
        <h2>Posizioni passate</h2>
        <ClosedHoldingForm />
        <table>
          <thead><tr><th>Ticker</th><th>Nome</th><th>Quantità</th><th>Prezzo medio</th><th>Prezzo di vendita</th><th>Guadagno</th><th>Rendimento</th><th>Data vendita</th><th>Azioni</th></tr></thead>
          <tbody>{closedWithGain.map((c: any) => (<tr key={c.id}><td>{c.ticker}</td><td>{c.name}</td><td>{c.quantity}</td><td>{formatMoney(Number(c.average_price), c.currency)}</td><td>{formatMoney(Number(c.sell_price), c.currency)}</td><td>{formatMoney(c.gain, c.currency)}</td><td>{c.ret === null ? '—' : formatPct(c.ret)}</td><td>{c.sell_date}</td><td><DeleteButton table="closed_holdings" id={c.id} label={`la posizione passata ${c.ticker}`} /></td></tr>))}</tbody>
        </table>
      </section>
      <section>
        <h2>Bilanci caricati</h2>
        <table>
          <thead><tr><th>File</th><th>Ticker</th><th>FCF</th><th>EPS</th><th>Debito</th><th>Caricato il</th><th>Azioni</th></tr></thead>
          <tbody>{(documents ?? []).map((b: any) => (<tr key={b.id}><td>{b.file_name}</td><td>{b.ticker}</td><td>{b.extracted_fcf}</td><td>{b.extracted_eps}</td><td>{b.extracted_debt}</td><td>{b.uploaded_at ? new Date(b.uploaded_at).toLocaleDateString('it-IT') : '—'}</td><td><DeleteButton table="documents" id={b.id} label={`il bilancio ${b.file_name}`} /></td></tr>))}</tbody>
        </table>
        {holdingsList.map((h: any) => (<div key={h.id}><h3>{h.ticker} - {h.name}</h3><UploadBilancio holdingId={h.id} ticker={h.ticker} /></div>))}
        <p>Per caricare un bilancio vai alla pagina <Link href="/bilanci">Bilanci</Link>.</p>
      </section>
      <section>
        <h2>Dati compagnia</h2>
        {companyData.length === 0 ? <p>Nessun dato compagnia verificato ancora.</p> : companyData.map((c: any) => (
          <div key={c.id}>
            <h3>{c.ticker} - {c.name}</h3>
            <p>FCF: {c.fcf} {c.fcf_currency} - EPS: {c.eps} {c.eps_currency} - Debito totale: {c.total_debt} {c.debt_currency} - Target consenso: {c.consensus_target} {c.consensus_target_currency} - Analisti consenso: {c.consensus_analysts} - Fonte: {c.source_name} (<a href={c.source_url}>{c.source_url}</a>) - Verificato il: {c.verified_at ? new Date(c.verified_at).toLocaleDateString('it-IT') : '—'}</p>
          </div>
        ))}
        {holdingsList.map((h: any) => (
          <CompanyDataForm key={'form-' + h.id} ticker={h.ticker} currency={h.currency} />
        ))}
      </section>
      <section>
        <h2>Notizie</h2>
        {newsItems.length === 0 ? <p>Nessuna notizia verificata ancora per i tuoi titoli.</p> : newsItems.map((n: any) => (
          <div key={n.id}>
            <h3>{n.ticker} - {n.title}</h3>
            <p>Fonte: {n.source_name} (<a href={n.source_url}>{n.source_url}</a>) - Pubblicata il: {n.published_at ? new Date(n.published_at).toLocaleDateString('it-IT') : '—'}</p>
          </div>
        ))}
      </section>
    </main>
  );
}
