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
import WatchlistForm from '@/components/WatchlistForm';
import Chart from '@/components/Chart';
import { fetchFundamentals } from '@/lib/fundamentals';
import AllocationChart from '@/components/AllocationChart'; import DividendsChart from '@/components/DividendsChart';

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
  const isAdmin = profile?.role === 'admin';
  const { data: holdings } = await supabase.from('holdings').select('*').eq('user_id', user.id).order('ticker');
  const { data: dividends } = await supabase.from('dividends').select('*').eq('user_id', user.id).order('payment_date', { ascending: false });
  const { data: scenarios } = await supabase.from('scenarios').select('*').eq('user_id', user.id);
  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const { data: snapshots } = await supabase.from('snapshots').select('*').eq('user_id', user.id).gte('snapshot_date', ninetyDaysAgo).order('snapshot_date');
  const { data: documents } = await supabase.from('documents').select('*').eq('user_id', user.id).order('uploaded_at', { ascending: false });
  const { data: closedHoldings } = await supabase.from('closed_holdings').select('*').eq('user_id', user.id).order('sell_date', { ascending: false });
  const holdingsList = holdings ?? [];
  const dividendsList = dividends ?? [];
  const scenariosList = scenarios ?? [];
  const snapshotsList = snapshots ?? [];
  const documentsList = documents ?? [];
  const closedList = closedHoldings ?? [];
  const tickers = [...new Set(holdingsList.map((h) => h.ticker))];
  const { data: companyData } = await supabase.from('company_data').select('*').in('ticker', tickers); // Correzione: company_data non ha la colonna user_id, e' un dato di mercato condiviso come news_items, quindi niente filtro per utente
  const companyDataList = companyData ?? [];
  const { data: newsItems } = await supabase.from('news_items').select('*').in('ticker', tickers).order('published_at', { ascending: false });
  const newsList = newsItems ?? [];
  const dividendsByYear: Record<string, Record<string, { total: number; count: number; currency: string }>> = {};
  for (const d of dividendsList) {
    const year = String(d.payment_date).slice(0, 4);
    const currency = d.currency ?? 'EUR';
    if (!dividendsByYear[year]) dividendsByYear[year] = {};
    if (!dividendsByYear[year][currency]) dividendsByYear[year][currency] = { total: 0, count: 0, currency };
    dividendsByYear[year][currency].total += Number(d.amount ?? 0);
    dividendsByYear[year][currency].count += 1;
  }
  const closedWithGain = closedList.map((c) => ({
    ...c,
    gain: (Number(c.sell_price) - Number(c.average_price)) * Number(c.quantity) + Number(c.dividends_received ?? 0),
    ret: c.average_price ? (Number(c.sell_price) - Number(c.average_price)) / Number(c.average_price) : null,
  }));
  const realizedByYear: Record<string, Record<string, number>> = {};
  for (const c of closedWithGain) {
    const year = String(c.sell_date).slice(0, 4);
    const currency = c.currency ?? 'EUR';
    if (!realizedByYear[year]) realizedByYear[year] = {};
    realizedByYear[year][currency] = (realizedByYear[year][currency] ?? 0) + c.gain;
  }
  const snapshotByYear: Record<string, { start: number; end: number }> = {};
  for (const s of snapshotsList) {
    const year = String(s.snapshot_date).slice(0, 4);
    const value = Number(s.total_value_eur);
    if (!snapshotByYear[year]) snapshotByYear[year] = { start: value, end: value };
    snapshotByYear[year].end = value;
  }
  const { data: fxRows } = await supabase.from('fx_rates').select('*').order('as_of', { ascending: false });
  const fxMap: Record<string, number> = { EUR: 1 };
  for (const row of fxRows ?? []) {
    if (!(row.base_currency in fxMap)) fxMap[row.base_currency] = Number(row.rate);
  }
  function toEur(amount: number, currency: string): number | null {
    const rate = fxMap[currency];
    if (rate == null) return null;
    return amount * rate;
  }
  const yearlyReturn = Object.entries(snapshotByYear).map(([year, { start, end }]) => {
    const divs = dividendsByYear[year] ? Object.values(dividendsByYear[year]).reduce((sum, cur) => sum + (toEur(cur.total, cur.currency) ?? 0), 0) : 0;
    const ret = start > 0 ? (end + divs - start) / start : null;
    return { year, startValue: start, endValue: end, dividends: divs, ret };
  }).sort((a, b) => b.year.localeCompare(a.year));
  const companyDocsByHolding: Record<string, typeof documentsList> = {};
  for (const d of documentsList) {
    if (!companyDocsByHolding[d.ticker]) companyDocsByHolding[d.ticker] = [];
    companyDocsByHolding[d.ticker].push(d);
  }
  const companyDataByHolding: Record<string, typeof companyDataList> = {};
  for (const c of companyDataList) {
    if (!companyDataByHolding[c.ticker]) companyDataByHolding[c.ticker] = [];
    companyDataByHolding[c.ticker].push(c);
  }
  const rows = holdingsList.map((h) => {
    const dividendsForHolding = dividendsList.filter((d) => d.holding_id === h.id);
    const dividendsReceived = dividendsForHolding.reduce((sum, d) => sum + Number(d.amount ?? 0), 0);
    const calc = { ticker: h.ticker, quantity: Number(h.quantity), averagePrice: Number(h.average_price), currency: h.currency, currentPrice: h.current_price != null ? Number(h.current_price) : null, dividendsReceived };
    const cost = holdingCost(calc);
    const value = holdingValue(calc);
    const ret = holdingReturnPct(calc);
    return { ...h, cost, value, ret, dividendsReceived };
  });
  let totalCost = 0;
  let totalValue = 0;
  let totalDivs = 0;
  let totalsPartial = false;
  for (const r of rows) {
    const costEur = toEur(r.cost, r.currency);
    if (costEur == null) totalsPartial = true; else totalCost += costEur;
    if (r.value != null) {
      const valueEur = toEur(r.value, r.current_price_currency ?? r.currency);
      if (valueEur == null) totalsPartial = true; else totalValue += valueEur;
    }
  }
  for (const d of dividendsList) {
    const divEur = toEur(Number(d.amount ?? 0), d.currency);
    if (divEur == null) totalsPartial = true; else totalDivs += divEur;
  }
  const hasVerifiedPrice = rows.some((r) => r.value != null);
  const totalRet = hasVerifiedPrice && totalCost > 0 ? (totalValue + totalDivs - totalCost) / totalCost : null;
  const chartData = snapshotsList.map((s) => ({ date: s.snapshot_date, value: Number(s.total_value_eur) })); let benchmarkData: { date: string; value: number }[] = []; let portRet90: number | null = null; let benchRet: number | null = null; try { const benchRes = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/%5ESTOXX50E?range=3mo&interval=1d', { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PortafoglioInvestimenti/1.0)' }, next: { revalidate: 3600 } }); if (benchRes.ok) { const benchJson = await benchRes.json(); const benchResult = benchJson?.chart?.result?.[0]; const benchTimestamps: number[] = benchResult?.timestamp ?? []; const benchCloses: (number | null)[] = benchResult?.indicators?.quote?.[0]?.close ?? []; const benchByDate = new Map<string, number>(); benchTimestamps.forEach((ts, i) => { const c = benchCloses[i]; if (c != null) benchByDate.set(new Date(ts * 1000).toISOString().slice(0, 10), c); }); benchmarkData = chartData.map((d) => { let best: number | null = null; let bestDate = ''; for (const [dt, v] of benchByDate) { if (dt <= d.date && dt >= bestDate) { best = v; bestDate = dt; } } return best == null ? null : { date: d.date, value: best }; }).filter((x): x is { date: string; value: number } => x != null); if (benchmarkData.length > 1 && chartData.length > 1) { benchRet = benchmarkData[benchmarkData.length - 1].value / benchmarkData[0].value - 1; portRet90 = chartData[chartData.length - 1].value / chartData[0].value - 1; } } } catch { benchmarkData = []; } const dividendsEurByYear: Record<string, number> = {}; for (const d of dividendsList) { const y = String(d.payment_date).slice(0, 4); const eur = toEur(Number(d.amount ?? 0), d.currency); if (eur != null) dividendsEurByYear[y] = (dividendsEurByYear[y] ?? 0) + eur; } const dividendsChartData = Object.entries(dividendsEurByYear).map(([year, total]) => ({ year: Number(year), total })).sort((a, b) => a.year - b.year); const allocationItems = rows.filter((r) => r.value != null).map((r) => ({ label: r.ticker, value: toEur(r.value as number, r.current_price_currency ?? r.currency) ?? 0 })).filter((item) => item.value > 0);
// Watchlist personale.
const { data: watchlistRows } = await supabase.from('watchlist').select('*').eq('user_id', user.id).order('ticker');
const watchlistList = watchlistRows ?? [];
// Fondamentali chiave da Yahoo Finance (live a ogni apertura).
const fundamentalsList = await Promise.all(holdingsList.map(async (holding) => ({ holding, f: await fetchFundamentals(holding.ticker), cd: companyDataList.find((c) => c.ticker === holding.ticker) })));
const valueEurByHoldingId = new Map(rows.map((r) => [r.id, r.value != null ? (toEur(r.value, r.current_price_currency ?? r.currency) ?? 0) : 0]));
const weightedYieldNum = fundamentalsList.reduce((acc, x) => acc + (x.f?.dividendYield != null ? x.f.dividendYield * (valueEurByHoldingId.get(x.holding.id) ?? 0) : 0), 0);
const weightedYieldDen = fundamentalsList.reduce((acc, x) => acc + (x.f?.dividendYield != null ? (valueEurByHoldingId.get(x.holding.id) ?? 0) : 0), 0);
const weightedYield = weightedYieldDen > 0 ? weightedYieldNum / weightedYieldDen : null;
const ttmDivEur = fundamentalsList.reduce((acc, x) => acc + (x.f ? (toEur(x.f.ttmDividend * Number(x.holding.quantity ?? 0), x.f.currency || x.holding.currency) ?? 0) : 0), 0);
const watchlistFundamentals = await Promise.all(watchlistList.map(async (w) => ({ w, f: await fetchFundamentals(w.ticker) })));
const histStart = chartData.length > 0 ? chartData[0] : null;
const histLast = chartData.length > 0 ? chartData[chartData.length - 1] : null;
const histMinPoint = chartData.length > 0 ? chartData.reduce((a, b) => (b.value < a.value ? b : a)) : null;
const histMaxPoint = chartData.length > 0 ? chartData.reduce((a, b) => (b.value > a.value ? b : a)) : null;
const histMin = histMinPoint?.value ?? null;
const histMax = histMaxPoint?.value ?? null;
  return (
    <main className="container">
      <h1>Il mio portafoglio</h1>
      <p className="subtitle">
        {user.email}{' '}
        {isAdmin && (<>· Amministratore · <Link href="/admin">Amministrazione</Link></>)}{' '}
        <SignOutButton />
      </p>
      <p className="headline">
        {hasVerifiedPrice && totalRet != null
          ? `Il portafoglio vale ${formatMoney(totalValue, 'EUR')}, ${totalRet >= 0 ? '+' : ''}${formatPct(totalRet)} sul costo`
          : 'Nessun prezzo verificato: aggiorna i prezzi per vedere il valore'}
      </p>
      <div className="kpi-grid">
        <div className="kpi"><div className="label">Valore totale</div><div className="value">{formatMoney(totalValue, 'EUR')}</div></div>
        <div className="kpi"><div className="label">Costo totale</div><div className="value">{formatMoney(totalCost, 'EUR')}</div></div>
        <div className="kpi"><div className="label">Rendimento</div><div className={totalRet != null && totalRet >= 0 ? 'value pos' : totalRet != null ? 'value neg' : 'value'}>{totalRet != null ? formatPct(totalRet) : '—'}</div></div>
        <div className="kpi"><div className="label">Dividendi incassati</div><div className="value">{formatMoney(totalDivs, 'EUR')}</div></div>
      </div>
      {totalsPartial && <p className="small">Alcuni totali sono parziali: manca un cambio per una valuta.</p>}
      <RefreshButton />
      <p className="small">Prezzi: Yahoo Finance. Cambi: Frankfurter (BCE). Notizie: Google News RSS.</p>
      <section>
        <h2 className="section-title">Andamento — storico</h2>
        {chartData.length > 0 ? <Chart data={chartData} benchmark={benchmarkData} /> : <p>Ancora nessuno storico: lo storico compare quando il portafoglio ha almeno una posizione con prezzo verificato.</p>}
      {chartData.length > 0 && (
        <div className="kpi-grid">
          <div className="kpi"><div className="label">90 giorni fa</div><div className="value">{histStart ? formatMoney(histStart.value, 'EUR') : 'n.d.'}</div><div className="small">{histStart?.date ?? ''}</div></div>
          <div className="kpi"><div className="label">Minimo (90 gg)</div><div className="value">{histMin != null ? formatMoney(histMin, 'EUR') : 'n.d.'}</div><div className="small">{histMinPoint?.date ?? ''}</div></div>
          <div className="kpi"><div className="label">Massimo (90 gg)</div><div className="value">{histMax != null ? formatMoney(histMax, 'EUR') : 'n.d.'}</div><div className="small">{histMaxPoint?.date ?? ''}</div></div>
          <div className="kpi"><div className="label">Oggi</div><div className="value">{histLast ? formatMoney(histLast.value, 'EUR') : 'n.d.'}</div><div className="small">{histLast?.date ?? ''}</div></div>
        </div>
      )}
        <p className="small">Ultimo aggiornamento: {chartData.length > 0 ? chartData[chartData.length - 1].date : '—'} · {chartData.length} giorni registrati (ultimi 90) · Storico ricostruito dai prezzi reali Yahoo Finance, con cambi reali BCE.</p>{portRet90 != null && benchRet != null && (<p className="benchmark-note">Negli ultimi 90 giorni: portafoglio <strong>{portRet90 >= 0 ? '+' : ''}{formatPct(portRet90)}</strong> · Euro Stoxx 50 <strong>{benchRet >= 0 ? '+' : ''}{formatPct(benchRet)}</strong> · Differenza <strong>{portRet90 - benchRet >= 0 ? '+' : ''}{formatPct(portRet90 - benchRet)}</strong></p>)}
      </section>
      <section>
        <h2 className="section-title">Fondamentali del portafoglio</h2>
        {fundamentalsList.length === 0 ? (
          <p>I fondamentali appaiono aggiungendo la prima posizione (es. PST.MI). I dati di prova con storico e fondamentali sono sull'account andycosta6019@gmail.com.</p>
        ) : (
          <>
            <div className="kpi-grid">
              <div className="kpi"><div className="label">Rendimento dividendi</div><div className="value">{weightedYield != null ? formatPct(weightedYield) : 'n.d.'}</div></div>
              <div className="kpi"><div className="label">Dividendi 12 mesi</div><div className="value">{formatMoney(ttmDivEur, 'EUR')}</div></div>
              <div className="kpi"><div className="label">Rendimento 90 giorni</div><div className="value">{portRet90 != null ? formatPct(portRet90) : 'n.d.'}</div></div>
              <div className="kpi"><div className="label">Euro Stoxx 50 (90 gg)</div><div className="value">{benchRet != null ? formatPct(benchRet) : 'n.d.'}</div></div>
            </div>
            <table className="mbb">
              <thead><tr><th>Titolo</th><th>Prezzo</th><th>1 mese</th><th>3 mesi</th><th>Min 52s</th><th>Max 52s</th><th>Div. 12m</th><th>Rendimento</th><th>FCF</th><th>EPS</th><th>Debito</th><th>Target consenso</th></tr></thead>
              <tbody>
                {fundamentalsList.map((x) => (
                  <tr key={x.holding.id}>
                    <td><strong>{x.holding.ticker}</strong><br /><span className="small">{x.f?.name ?? x.holding.ticker}</span></td>
                    <td>{x.f ? formatMoney(x.f.price, x.f.currency || 'EUR') : 'n.d.'}</td>
                    <td><span className={x.f?.change1m != null && x.f.change1m >= 0 ? 'pos' : 'neg'}>{x.f?.change1m != null ? formatPct(x.f.change1m) : 'n.d.'}</span></td>
                    <td><span className={x.f?.change3m != null && x.f.change3m >= 0 ? 'pos' : 'neg'}>{x.f?.change3m != null ? formatPct(x.f.change3m) : 'n.d.'}</span></td>
                    <td>{x.f?.low52 != null ? formatMoney(x.f.low52, x.f.currency || 'EUR') : 'n.d.'}</td>
                    <td>{x.f?.high52 != null ? formatMoney(x.f.high52, x.f.currency || 'EUR') : 'n.d.'}</td>
                    <td>{x.f ? formatMoney(x.f.ttmDividend, x.f.currency || 'EUR') : 'n.d.'}</td>
                    <td>{x.f?.dividendYield != null ? formatPct(x.f.dividendYield) : 'n.d.'}</td>
                    <td>{x.cd?.fcf != null ? formatMoney(Number(x.cd.fcf), 'EUR') : 'n.d.'}</td>
                    <td>{x.cd?.eps ?? 'n.d.'}</td>
                    <td>{x.cd?.total_debt != null ? formatMoney(Number(x.cd.total_debt), 'EUR') : 'n.d.'}</td>
                    <td>{x.cd?.consensus_target != null ? formatMoney(Number(x.cd.consensus_target), x.holding.currency) : 'n.d.'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="small">Fonti: prezzi, variazioni, min/max 52 settimane e dividendi da Yahoo Finance (live a ogni apertura); FCF, EPS, debito e target consenso vengono da bilancio o inserimento manuale (company_data).</p>
          </>
        )}
      </section>
      <section>
        <h2 className="section-title">Posizioni</h2>
        {rows.length === 0 ? <p>Nessuna posizione. Aggiungi la prima posizione qui sotto.</p> : (
          <table className="mbb">
            <thead><tr><th>Titolo</th><th className="num">Qtà</th><th className="num">Prezzo medio</th><th className="num">Attuale</th><th className="num">Valore</th><th className="num">Rend.</th><th>Azioni</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><strong>{r.ticker}</strong><br /><span className="small">{r.name}</span>{currencyMismatch(r.currency, r.current_price_currency ?? r.currency) ? <><br /><span className="small">Valuta del prezzo diversa dalla valuta della posizione.</span></> : null}</td>
                  <td className="num">{r.quantity}</td>
                  <td className="num">{formatMoney(r.average_price, r.currency)}</td>
                  <td className="num">{r.value != null ? formatMoney(r.current_price, r.current_price_currency ?? r.currency) : '—'}</td>
                  <td className="num">{r.value != null ? formatMoney(r.value, r.currency) : '—'}</td>
                  <td className={r.ret != null && r.ret >= 0 ? 'num pos' : 'num neg'}>{r.ret != null ? formatPct(r.ret) : '—'}</td>
                  <td><HoldingActions holding={r} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {allocationItems.length > 0 ? (<><h3>Allocazione</h3><AllocationChart items={allocationItems} /></>) : null}<details className="secondary"><summary>Aggiungi posizione</summary>
          <HoldingForm />
        </details>
      </section>
      <section>
        <h2 className="section-title">Watchlist — titoli da seguire</h2>
        {watchlistFundamentals.length === 0 ? (
          <p>La watchlist è vuota: puoi seguire titoli senza possederli. Aggiungi il primo titolo qui sotto.</p>
        ) : (
          <table className="mbb">
            <thead><tr><th>Titolo</th><th>Prezzo</th><th>1 mese</th><th>3 mesi</th><th>Min 52s</th><th>Max 52s</th><th>Div. 12m</th><th>Rendimento</th><th></th></tr></thead>
            <tbody>
              {watchlistFundamentals.map((x) => (
                <tr key={x.w.id}>
                  <td><strong>{x.w.ticker}</strong><br /><span className="small">{x.w.name ?? x.f?.name ?? ''}</span></td>
                  <td>{x.f ? formatMoney(x.f.price, x.f.currency || 'EUR') : 'n.d.'}</td>
                  <td><span className={x.f?.change1m != null && x.f.change1m >= 0 ? 'pos' : 'neg'}>{x.f?.change1m != null ? formatPct(x.f.change1m) : 'n.d.'}</span></td>
                  <td><span className={x.f?.change3m != null && x.f.change3m >= 0 ? 'pos' : 'neg'}>{x.f?.change3m != null ? formatPct(x.f.change3m) : 'n.d.'}</span></td>
                  <td>{x.f?.low52 != null ? formatMoney(x.f.low52, x.f.currency || 'EUR') : 'n.d.'}</td>
                  <td>{x.f?.high52 != null ? formatMoney(x.f.high52, x.f.currency || 'EUR') : 'n.d.'}</td>
                  <td>{x.f ? formatMoney(x.f.ttmDividend, x.f.currency || 'EUR') : 'n.d.'}</td>
                  <td>{x.f?.dividendYield != null ? formatPct(x.f.dividendYield) : 'n.d.'}</td>
                  <td><DeleteButton table="watchlist" id={x.w.id} label={x.w.ticker} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <details>
          <summary>Aggiungi titolo da seguire</summary>
          <WatchlistForm />
        </details>
        <p className="small">Dati live da Yahoo Finance a ogni apertura. La watchlist è personale: solo tu vedi i tuoi titoli.</p>
      </section>
      <section>
        <h2 className="section-title">Dividendi per anno</h2>
        <DividendsChart data={dividendsChartData} /><DividendExport dividends={dividendsList} />
        <table className="mbb">
          <thead><tr><th>Anno</th><th>Valuta</th><th className="num">Totale</th><th className="num">Pagamenti</th></tr></thead>
          <tbody>
            {Object.entries(dividendsByYear).sort(([a], [b]) => b.localeCompare(a)).map(([year, byCurrency]) => Object.values(byCurrency).map((entry) => (
              <tr key={`${year}-${entry.currency}`}><td>{year}</td><td>{entry.currency}</td><td className="num">{formatMoney(entry.total, entry.currency)}</td><td className="num">{entry.count}</td></tr>
            )))}
          </tbody>
        </table>
      </section>
      <section>
        <h2 className="section-title">Notizie finanziarie</h2>
        {newsList.length === 0 ? <p className="small">Nessuna notizia disponibile.</p> : newsList.slice(0, 10).map((n) => (
          <article key={n.id} className="news-item">
            <span className="news-tag">{n.ticker}</span>
            <h3><a href={n.source_url} target="_blank" rel="noreferrer">{n.title}</a></h3>
            <p className="news-meta">{n.source_name} · {new Date(n.published_at).toLocaleDateString('it-IT')}</p>
          </article>
        ))}
        <p className="small">Solo notizie di borsa e di società.</p>
      </section>
      <details className="secondary">
        <summary>Dividendi e scenari</summary>
        {holdingsList.map((h) => {
          const scenariosForHolding = scenariosList.filter((s) => s.holding_id === h.id);
          const expected = scenariosForHolding.reduce((sum, s) => sum + Number(s.target_price ?? 0) * Number(s.probability ?? 0), 0);
          return (
            <div key={h.id}>
              <h3>{h.ticker} — {h.name}</h3>
              <table className="mbb">
                <thead><tr><th>Scenario</th><th className="num">Prezzo target</th><th className="num">Probabilità</th><th>Fonte</th><th></th></tr></thead>
                <tbody>
                  {scenariosForHolding.map((s) => (
                    <tr key={s.id}>
                      <td>{s.scenario}</td>
                      <td className="num">{formatMoney(Number(s.target_price ?? 0), s.target_currency ?? 'EUR')}</td>
                      <td className="num">{formatPct(Number(s.probability ?? 0))}</td>
                      <td>{s.source ?? '—'}</td>
                      <td><DeleteButton table="scenarios" id={s.id} label={s.scenario ?? 'scenario'} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {scenariosForHolding.length > 0 && <p>Valore atteso: {formatMoney(expected, scenariosForHolding[0]?.target_currency ?? 'EUR')}</p>}
              <ScenarioForm holdingId={h.id} currentPrice={h.current_price} currency={h.currency} />
              <DividendForm holdingId={h.id} ticker={h.ticker} />
            </div>
          );
        })}
        <h3>Dividendi</h3>
        <table className="mbb">
          <thead><tr><th>Ticker</th><th className="num">Importo</th><th>Valuta</th><th>Data pagamento</th><th></th></tr></thead>
          <tbody>
            {dividendsList.map((d) => (
              <tr key={d.id}>
                <td>{holdingsList.find((h) => h.id === d.holding_id)?.ticker ?? '—'}</td>
                <td className="num">{formatMoney(Number(d.amount ?? 0), d.currency)}</td>
                <td>{d.currency}</td>
                <td>{new Date(d.payment_date).toLocaleDateString('it-IT')}</td>
                <td><DeleteButton table="dividends" id={d.id} label="dividendo" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <details className="secondary">
        <summary>Storico: posizioni passate e rendimento per anno</summary>
        <ClosedHoldingForm />
        <h3>Posizioni passate</h3>
        <table className="mbb">
          <thead><tr><th>Ticker</th><th>Nome</th><th className="num">Qtà</th><th className="num">Prezzo medio</th><th className="num">Prezzo vendita</th><th>Data vendita</th><th className="num">Dividendi</th><th className="num">Guadagno</th><th className="num">Rendimento</th><th></th></tr></thead>
          <tbody>
            {closedWithGain.map((c) => (
              <tr key={c.id}>
                <td>{c.ticker}</td>
                <td>{c.name}</td>
                <td className="num">{c.quantity}</td>
                <td className="num">{formatMoney(Number(c.average_price), c.currency)}</td>
                <td className="num">{formatMoney(Number(c.sell_price), c.currency)}</td>
                <td>{new Date(c.sell_date).toLocaleDateString('it-IT')}</td>
                <td className="num">{formatMoney(Number(c.dividends_received ?? 0), c.currency)}</td>
                <td className="num">{formatMoney(c.gain, c.currency)}</td>
                <td className="num">{c.ret != null ? formatPct(c.ret) : '—'}</td>
                <td><DeleteButton table="closed_holdings" id={c.id} label={`posizione ${c.ticker}`} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3>Rendimento per anno</h3>
        <table className="mbb">
          <thead><tr><th>Anno</th><th className="num">Valore inizio</th><th className="num">Valore fine</th><th className="num">Dividendi</th><th className="num">Rendimento</th></tr></thead>
          <tbody>
            {yearlyReturn.map((y) => (
              <tr key={y.year}>
                <td>{y.year}</td>
                <td className="num">{formatMoney(y.startValue, 'EUR')}</td>
                <td className="num">{formatMoney(y.endValue, 'EUR')}</td>
                <td className="num">{formatMoney(y.dividends, 'EUR')}</td>
                <td className="num">{y.ret != null ? formatPct(y.ret) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3>Guadagno realizzato per anno</h3>
        <table className="mbb">
          <thead><tr><th>Anno</th><th>Valuta</th><th className="num">Guadagno realizzato</th></tr></thead>
          <tbody>
            {Object.entries(realizedByYear).sort(([a], [b]) => b.localeCompare(a)).map(([year, byCurrency]) => Object.entries(byCurrency).map(([currency, total]) => (
              <tr key={`${year}-${currency}`}><td>{year}</td><td>{currency}</td><td className="num">{formatMoney(total, currency)}</td></tr>
            )))}
          </tbody>
        </table>
      </details>
      <details className="secondary">
        <summary>Bilanci e dati compagnia</summary>
        <h3>Documenti</h3>
        <table className="mbb">
          <thead><tr><th>Nome file</th><th>Ticker</th><th>Tipo documento</th><th>Caricato il</th><th></th></tr></thead>
          <tbody>
            {documentsList.map((d) => (
              <tr key={d.id}>
                <td>{d.file_name}</td>
                <td>{d.ticker}</td>
                <td>{d.document_type}</td>
                <td>{new Date(d.uploaded_at).toLocaleDateString('it-IT')}</td>
                <td><a href={d.file_url} target="_blank" rel="noreferrer">Apri</a></td>
              </tr>
            ))}
          </tbody>
        </table>
        {holdingsList.map((h) => (
          <details key={h.id}>
            <summary>Carica bilancio — {h.ticker}</summary>
            <UploadBilancio holdingId={h.id} ticker={h.ticker} />
          </details>
        ))}
        <p><Link href="/bilanci">Vai alla pagina Bilanci</Link></p>
        <h3>Dati compagnia</h3>
        {holdingsList.map((h) => {
          const dataForHolding = companyDataByHolding[h.ticker] ?? [];
          return (
            <div key={h.id}>
              <h4>{h.ticker}</h4>
              {dataForHolding.length === 0 ? <p className="small">Nessun dato compagnia.</p> : (
                <table className="mbb">
                  <thead><tr><th className="num">FCF</th><th className="num">EPS</th><th className="num">Debito</th><th className="num">Target consenso</th><th className="num">Analisti</th><th>Fonte</th><th>Verificato il</th></tr></thead>
                  <tbody>
                    {dataForHolding.map((c) => (
                      <tr key={c.id}>
                        <td className="num">{c.fcf != null ? formatMoney(Number(c.fcf), h.currency) : '—'}</td>
                        <td className="num">{c.eps != null ? Number(c.eps) : '—'}</td>
                        <td className="num">{c.total_debt != null ? formatMoney(Number(c.total_debt), h.currency) : '—'}</td>
                        <td className="num">{c.consensus_target != null ? formatMoney(Number(c.consensus_target), h.currency) : '—'}</td>
                        <td className="num">{c.consensus_analysts ?? '—'}</td>
                        <td>{c.source_name ?? '—'}</td>
                        <td>{c.verified_at ? new Date(c.verified_at).toLocaleDateString('it-IT') : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <CompanyDataForm ticker={h.ticker} currency={h.currency} />
            </div>
          );
        })}
      </details>
            <p className="small">Automatico ogni mattina alle 07:25: prezzi (Yahoo Finance), cambi (Frankfurter/BCE), notizie finanziarie (Google News), dividendi rilevati, scenari da range 52 settimane e snapshot giornalieri. Restano manuali: le posizioni, i bilanci caricati e i dati compagnia (FCF, EPS, debito, target consenso) non disponibili gratis online. Nessun servizio a pagamento.</p>
    </main>
  );
}
