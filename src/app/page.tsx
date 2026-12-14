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
import { computeTeamPrice } from '@/lib/team-pricing';
import { BENCHMARKS, DEFAULT_BENCHMARK, benchmarkName } from '@/lib/benchmarks';
import BenchmarkForm from '@/components/BenchmarkForm';
import ThesisForm from '@/components/ThesisForm';
import ExportButton from '@/components/ExportButton';
import MarkAlertsRead from '@/components/MarkAlertsRead';
import TaxSection from '@/components/TaxSection';
import { pirEligible } from '@/lib/tax';
import GuardrailsForm from '@/components/GuardrailsForm';
import GoalForm from '@/components/GoalForm';
import { checkGuardrails, DEFAULT_GUARDRAILS } from '@/lib/guardrails';
import { computeGoal } from '@/lib/goals';
import ImportCsv from '@/components/ImportCsv';
import { computeDividendQuality } from '@/lib/dividend-quality';
import { computeProjection } from '@/lib/projection';

export default async function Dashboard({ searchParams }: { searchParams?: { add?: string; name?: string } }) {
  const addTicker = (searchParams?.add ?? '').trim().toUpperCase();
  const addName = (searchParams?.name ?? '').trim();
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
  const benchmarkSymbol = (profile as any)?.benchmark && BENCHMARKS[(profile as any).benchmark] ? (profile as any).benchmark : DEFAULT_BENCHMARK;
  const benchmarkLabel = benchmarkName(benchmarkSymbol);
  const { data: holdings } = await supabase.from('holdings').select('*').eq('user_id', user.id).order('ticker');
  const { data: dividends } = await supabase.from('dividends').select('*').eq('user_id', user.id).order('payment_date', { ascending: false });
  const { data: scenarios } = await supabase.from('scenarios').select('*').eq('user_id', user.id);
  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const { data: snapshots } = await supabase.from('snapshots').select('*').eq('user_id', user.id).gte('snapshot_date', ninetyDaysAgo).order('snapshot_date');
  const { data: documents } = await supabase.from('documents').select('*').eq('user_id', user.id).order('uploaded_at', { ascending: false });
  const { data: closedHoldings } = await supabase.from('closed_holdings').select('*').eq('user_id', user.id).order('sold_date', { ascending: false });
  const holdingsList = holdings ?? [];
  const dividendsList = dividends ?? [];
  const scenariosList = scenarios ?? [];
  const snapshotsList = snapshots ?? [];
  const documentsList = documents ?? [];
  const closedList = closedHoldings ?? [];
  const tickers = [...new Set(holdingsList.map((h) => h.ticker))];
  const { data: watchlist } = await supabase.from('watchlist').select('*').eq('user_id', user.id).order('ticker');
  const { data: alerts } = await supabase.from('alerts').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(50);
  const { data: companyData } = await supabase.from('company_data').select('*').in('ticker', tickers);
  const { data: newsItems } = await supabase.from('news_items').select('*').in('ticker', tickers).order('published_at', { ascending: false }).limit(30);
  const watchlistList = watchlist ?? [];
  const alertsList = alerts ?? [];
  const companyDataList = companyData ?? [];
  const newsList = newsItems ?? [];
  const dividendsByYear: Record<string, Record<string, { total: number; count: number; currency: string }>> = {};
  for (const d of dividendsList) {
    const y = String(d.payment_date).slice(0, 4);
    const key = `${y} ${d.currency}`;
    const amt = Number(d.amount ?? 0);
    dividendsByYear[key] = dividendsByYear[key] ?? {};
    if (!dividendsByYear[key][d.ticker]) dividendsByYear[key][d.ticker] = { total: 0, count: 0, currency: d.currency };
    dividendsByYear[key][d.ticker].total += amt;
    dividendsByYear[key][d.ticker].count += 1;
  }
  const closedWithGain = closedList.map((c) => ({ ...c, gain: (Number(c.sell_price) - Number(c.buy_price)) * Number(c.quantity) }));
  const realizedByYear: Record<string, number> = {};
  for (const c of closedWithGain) {
    const y = String(c.sell_date).slice(0, 4);
    realizedByYear[y] = (realizedByYear[y] ?? 0) + c.gain;
  }
  const snapshotByYear: Record<string, { start: number; end: number; startDate: string; endDate: string }> = {};
  for (const s of snapshotsList) {
    const y = String(s.snapshot_date).slice(0, 4);
    const v = Number(s.total_value_eur);
    if (!snapshotByYear[y]) snapshotByYear[y] = { start: v, end: v, startDate: s.snapshot_date, endDate: s.snapshot_date };
    else { snapshotByYear[y].end = v; snapshotByYear[y].endDate = s.snapshot_date; }
  }
  const { data: fxRates } = await supabase.from('fx_rates').select('*').order('as_of', { ascending: false });
  const fxMap: Record<string, number> = { EUR: 1 };
  for (const row of fxRates ?? []) {
    if (!(row.base_currency in fxMap)) fxMap[row.base_currency] = row.rate;
  }
  function toEur(amount: number, currency: string): number | null {
    const rate = fxMap[currency] ?? (currency === 'EUR' ? 1 : null);
    if (rate == null || rate === 0) return null;
    return amount / rate;
  }
  const yearlyReturn: Record<string, number | null> = {};
  for (const [y, v] of Object.entries(snapshotByYear)) {
    yearlyReturn[y] = v.start > 0 ? (v.end - v.start) / v.start : null;
  }
  const companyDocsByHolding = new Map<string, any[]>();
  for (const d of documentsList) {
    const key = String(d.holding_id);
    companyDocsByHolding.set(key, [...(companyDocsByHolding.get(key) ?? []), d]);
  }
  const companyDataByHolding = new Map<string, any>();
  for (const cd of companyDataList) {
    companyDataByHolding.set(String(cd.ticker).toUpperCase(), cd);
  }
  const rows = holdingsList.map((h) => {
    const dividendsForHolding = dividendsList.filter((d) => d.holding_id === h.id);
    const dividendsReceived = dividendsForHolding.reduce((sum, d) => sum + Number(d.amount ?? 0), 0);
    const cost = holdingCost(h);
    const value = holdingValue(h);
    const ret = holdingReturnPct(h);
    return { ...h, cost, value, ret, dividendsReceived, hasVerifiedPrice: h.current_price != null, missingPrice: h.current_price == null, currencyMismatch: currencyMismatch(h) };
  });
  const totalCost = rows.reduce((sum, r) => sum + r.cost, 0);
  const totalValue = rows.reduce((sum, r) => sum + (r.value ?? 0), 0);
  const totalDivs = dividendsList.reduce((sum, d) => sum + (toEur(Number(d.amount ?? 0), d.currency) ?? 0), 0);
  const totalsPartial = rows.some((r) => r.value == null);
  const hasVerifiedPrice = rows.some((r) => r.value != null);
  const totalRet = hasVerifiedPrice && totalCost > 0 ? (totalValue + totalDivs - totalCost) / totalCost : null;
  const chartData = snapshotsList.map((s) => ({ date: s.snapshot_date, value: Number(s.total_value_eur) })); let benchmarkData: { date: string; value: number }[] = []; let portRet90: number | null = null; let benchRet: number | null = null; try { const benchRes = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(benchmarkSymbol)}?range=3mo&interval=1d`, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PortafoglioInvestimenti/1.0)' }, next: { revalidate: 3600 } }); if (benchRes.ok) { const benchJson = await benchRes.json(); const benchResult = benchJson?.chart?.result?.[0]; const benchTimestamps: number[] = benchResult?.timestamp ?? []; const benchCloses: (number | null)[] = benchResult?.indicators?.quote?.[0]?.close ?? []; const benchByDate = new Map<string, number>(); benchTimestamps.forEach((ts, i) => { const c = benchCloses[i]; if (c != null) benchByDate.set(new Date(ts * 1000).toISOString().slice(0, 10), c); }); benchmarkData = chartData.map((d) => { let best: number | null = null; let bestDate = ''; for (const [dt, v] of benchByDate) { if (dt <= d.date && dt >= bestDate) { best = v; bestDate = dt; } } return best == null ? null : { date: d.date, value: best }; }).filter((x): x is { date: string; value: number } => x != null); if (benchmarkData.length > 1 && chartData.length > 1) { benchRet = benchmarkData[benchmarkData.length - 1].value / benchmarkData[0].value - 1; portRet90 = chartData[chartData.length - 1].value / chartData[0].value - 1; } } } catch { benchmarkData = []; } const dividendsEurByYear: Record<string, number> = {}; for (const d of dividendsList) { const y = String(d.payment_date).slice(0, 4); const eur = toEur(Number(d.amount ?? 0), d.currency); if (eur != null) dividendsEurByYear[y] = (dividendsEurByYear[y] ?? 0) + eur; } const dividendsChartData = Object.entries(dividendsEurByYear).map(([year, total]) => ({ year: Number(year), total })).sort((a, b) => a.year - b.year); const allocationItems = rows.filter((r) => r.value != null).map((r) => ({ label: r.ticker, value: toEur(r.value as number, r.current_price_currency ?? r.currency) ?? 0, target: (r as any).target_allocation ?? null, sector: (r as any).sector ?? null })).filter((item) => item.value > 0);
  const watchlistRows = watchlistList.map((w) => ({ ...w, hasPrice: false }));
  const alertsRows = alertsList;
  const unreadAlerts = alertsRows.filter((a) => !a.is_read);
  const { data: goalsRows } = await supabase.from('goals').select('*').eq('user_id', user.id).order('created_at', { ascending: false });
  const goalsList = goalsRows ?? [];
  const fundamentalsList = await Promise.all(holdingsList.map(async (holding) => ({ holding, f: await fetchFundamentals(holding.ticker), cd: companyDataList.find((c) => c.ticker === holding.ticker) })));
  const valueEurByHoldingId = new Map(rows.map((r) => [r.id, r.value != null ? (toEur(r.value, r.current_price_currency ?? r.currency) ?? 0) : 0]));
  const weightedYieldNum = fundamentalsList.reduce((acc, x) => acc + (x.f?.dividendYield != null ? x.f.dividendYield * (valueEurByHoldingId.get(x.holding.id) ?? 0) : 0), 0);
  const weightedYieldDen = fundamentalsList.reduce((acc, x) => acc + (x.f?.dividendYield != null ? (valueEurByHoldingId.get(x.holding.id) ?? 0) : 0), 0);
  const weightedYield = weightedYieldDen > 0 ? weightedYieldNum / weightedYieldDen : null;
  const ttmDivEur = fundamentalsList.reduce((acc, x) => acc + (x.f ? (toEur(x.f.ttmDividend * Number(x.holding.quantity ?? 0), x.f.currency || x.holding.currency) ?? 0) : 0), 0);
  const watchlistFundamentals = await Promise.all(watchlistRows.map(async (w) => ({ w, f: await fetchFundamentals(w.ticker) })));
  const histStart = snapshotsList.length > 0 ? Number(snapshotsList[0].total_value_eur) : null;
  const histLast = snapshotsList.length > 0 ? Number(snapshotsList[snapshotsList.length - 1].total_value_eur) : null;
  const histMinPoint = snapshotsList.length > 0 ? snapshotsList.reduce((a, b) => (Number(a.total_value_eur) < Number(b.total_value_eur) ? a : b)) : null;
  const histMaxPoint = snapshotsList.length > 0 ? snapshotsList.reduce((a, b) => (Number(a.total_value_eur) > Number(b.total_value_eur) ? a : b)) : null;
  const histMin = histMinPoint ? Number(histMinPoint.total_value_eur) : null;
  const histMax = histMaxPoint ? Number(histMaxPoint.total_value_eur) : null;
  const teamPricingList = fundamentalsList.map((x) => {
    const baseScenario = scenariosList.find((s) => s.holding_id === x.holding.id && s.scenario === 'base');
    return {
      holding: x.holding,
      tp: computeTeamPrice({
        price: x.f?.price ?? null,
        ttmDividend: x.f?.ttmDividend ?? null,
        dividendEvents: x.f?.dividendEvents ?? [],
        consensusTarget: x.cd?.consensus_target != null ? Number(x.cd.consensus_target) : null,
        scenarioBase: baseScenario?.target_price != null ? Number(baseScenario.target_price) : null,
        low52: x.f?.low52 ?? null,
        high52: x.f?.high52 ?? null,
        dividendGrowth5y: x.f?.dividendGrowth5y ?? null,
      }),
    };
  });
// Qualità del dividendo: crescita 5 anni, anni consecutivi, payout su EPS, debito/FCF.
const qualityList = fundamentalsList.map((x) => ({
  holding: x.holding,
  q: computeDividendQuality({
    dividendGrowth5y: x.f?.dividendGrowth5y ?? null,
    dividendStreakYears: x.f?.dividendStreakYears ?? 0,
    ttmDividend: x.f?.ttmDividend ?? 0,
    eps: x.cd?.eps != null ? Number(x.cd.eps) : null,
    totalDebt: x.cd?.total_debt != null ? Number(x.cd.total_debt) : null,
    fcf: x.cd?.fcf != null ? Number(x.cd.fcf) : null,
  }),
}));
// Crescita media ponderata dei dividendi (per la proiezione).
const weightedGrowthNum = fundamentalsList.reduce((acc, x) => acc + (x.f?.dividendGrowth5y != null ? x.f.dividendGrowth5y * (valueEurByHoldingId.get(x.holding.id) ?? 0) : 0), 0);
const weightedGrowthDen = fundamentalsList.reduce((acc, x) => acc + (x.f?.dividendGrowth5y != null ? (valueEurByHoldingId.get(x.holding.id) ?? 0) : 0), 0);
const weightedGrowth5y = weightedGrowthDen > 0 ? weightedGrowthNum / weightedGrowthDen : null;
// Proiezione con dividendi reinvestiti (10 e 20 anni, scenari bear/base/bull).
const projectionRows = computeProjection({
  currentValue: hasVerifiedPrice ? totalValue : 0,
  annualDividends: ttmDivEur,
  dividendGrowth: weightedGrowth5y,
});
// Risparmio PIR stimato in 5 anni sui soli dividendi (26% fuori PIR, 0% dentro).
const pirSavingsRows = fundamentalsList.map((x) => {
  const eligible = pirEligible(x.holding.ticker).eligible;
  const annualDivEur = x.f ? (toEur(x.f.ttmDividend * Number(x.holding.quantity ?? 0), x.f.currency || x.holding.currency) ?? 0) : 0;
  const g = x.f?.dividendGrowth5y != null && x.f.dividendGrowth5y > -0.05 && x.f.dividendGrowth5y < 0.2 ? x.f.dividendGrowth5y : 0.05;
  let sum5y = 0;
  for (let t = 0; t < 5; t++) sum5y += annualDivEur * Math.pow(1 + g, t);
  return { ticker: x.holding.ticker, name: x.holding.name, annualDividendsEur: annualDivEur, saving5yEur: sum5y * 0.26, eligible };
});
  const dividendCalendar = fundamentalsList.flatMap((x) => {
    const events = (x.f?.dividendEvents ?? []).filter((e) => {
      const d = new Date(e.date);
      return d >= new Date(Date.now() - 365 * 24 * 60 * 60 * 1000) && d <= new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
    });
    const perYear = new Map<number, number>();
    for (const e of events) {
      const y = Number(e.date.slice(0, 4));
      perYear.set(y, (perYear.get(y) ?? 0) + e.amount);
    }
    const lastEvent = events.length > 0 ? events[events.length - 1] : null;
    const quarterly = perYear.size >= 3 ? perYear.get(new Date().getFullYear() - 1) ?? 0 : 0;
    return [{ holding: x.holding, nextEvent: lastEvent, annualEstimate: quarterly > 0 ? quarterly : (x.f?.ttmDividend ?? 0) }];
  });
  const totalAlloc = allocationItems.reduce((sum, i) => sum + i.value, 0);
  const rebalanceNotes = allocationItems.filter((i) => i.target != null && totalAlloc > 0).map((i) => ({ label: i.label, currentPct: (i.value / totalAlloc) * 100, targetPct: i.target as number, deltaPct: (i.value / totalAlloc) * 100 - (i.target as number), deltaEur: i.value - ((i.target as number) / 100) * totalAlloc, sector: i.sector }));
// Piano di ribilanciamento: per ogni titolo con allocazione obiettivo, azione suggerita e importo.
const rebalancePlan = rebalanceNotes.map((n) => ({ ...n, action: n.deltaPct > 2 ? 'Vendi' : n.deltaPct < -2 ? 'Compra' : 'Mantieni', amountEur: Math.abs(n.deltaEur) }));
// Guardrail di costruzione: allocazione massima per titolo (35%), per settore (50%) e titoli sotto il 2% (rivedere).
const guardrailThresholds = { maxHoldingPct: 35, maxSectorPct: 50, minHoldingPct: 2 };
const guardrailBreaches = checkGuardrails(allocationItems.map((i) => ({ ticker: i.label, pct: totalAlloc > 0 ? (i.value / totalAlloc) * 100 : 0, sector: i.sector })), guardrailThresholds);
// Obiettivi: versamento mensile richiesto per ciascuno.
const goalCalcs = goalsList.map((g) => ({ goal: g, calc: computeGoal({ type: g.type as 'valore' | 'dividendo', targetValue: Number(g.target_value), targetDate: g.target_date ?? null, currentValue: hasVerifiedPrice ? totalValue : 0, currentAnnualDividends: ttmDivEur, weightedYield }) }));
// Fiscalità: stime in EUR (dividendi per anno, plusvalenze nette per anno, zainetto delle minusvalenze degli ultimi 4 anni, ammissibilità PIR).
const dividendsEurByYearList = Object.entries(dividendsEurByYear).map(([year, total]) => ({ year, total })).sort((a, b) => b.year.localeCompare(a.year));
const realizedEurByYearMap: Record<string, number> = {}; for (const c of closedWithGain) { const y = String(c.sell_date).slice(0, 4); const eur = toEur(c.gain, c.currency); if (eur != null) realizedEurByYearMap[y] = (realizedEurByYearMap[y] ?? 0) + eur; }
const realizedEurByYearList = Object.entries(realizedEurByYearMap).map(([year, net]) => ({ year, net })).sort((a, b) => b.year.localeCompare(a.year));
const fourYearsAgo = new Date().getFullYear() - 4;
const unusedLossesEur = Math.max(0, -closedWithGain.filter((c) => new Date(String(c.sell_date)).getFullYear() >= fourYearsAgo).reduce((s, c) => s + (c.gain < 0 ? c.gain : 0), 0));
const pirRows = holdingsList.map((h) => ({ ticker: h.ticker, name: h.name ?? '', ...pirEligible(h.ticker) }));
const exportSections = [
    { key: 'posizioni', label: 'Posizioni', rows: rows.map((r) => ({ ticker: r.ticker, nome: r.name, quantità: r.quantity, prezzo_medio: r.average_price, valuta: r.currency, valore_eur: r.value != null ? (toEur(r.value, r.current_price_currency ?? r.currency) ?? null) : null, rendimento: r.ret })) },
    { key: 'watchlist', label: 'Watchlist', rows: watchlistList.map((w) => ({ ticker: w.ticker, nome: w.name })) },
    { key: 'dividendi', label: 'Dividendi', rows: dividendsList.map((d) => ({ ticker: d.ticker, data: d.payment_date, importo: d.amount, valuta: d.currency })) },
    { key: 'fiscalita', label: 'Fiscalità', rows: dividendsEurByYearList.map((d) => ({ anno: d.year, dividendi_eur: d.total })) },
    { key: 'obiettivi', label: 'Obiettivi', rows: goalsList.map((g) => ({ tipo: g.type, obiettivo: g.target_value, data: g.target_date })) },
    { key: 'scenari', label: 'Scenari', rows: scenariosList.map((s) => ({ holding_id: s.holding_id, scenario: s.scenario, target_price: s.target_price, dividend_growth: s.dividend_growth, discount_rate: s.discount_rate })) },
  ];
  return (
    <main className="container">
      <h1>Il mio portafoglio</h1>
      <p className="small">Accesso come {user.email} — {isAdmin ? 'admin' : 'utente'} — {holdingsList.length} posizioni, {watchlistList.length} in watchlist.</p>
      {isAdmin && (<p><Link href="/admin">Pannello admin</Link></p>)}
      <SignOutButton />
      <h2 className="headline">{hasVerifiedPrice ? formatMoney(totalValue, 'EUR') : 'Valore non verificato'}{totalRet != null && <span> {formatPct(totalRet)}</span>}{totalsPartial && <span className="small"> (parziale: alcune posizioni senza prezzo verificato)</span>}</h2>
      <div className="kpi-grid">
        <div className="kpi"><span>Costo totale</span><strong>{formatMoney(totalCost, 'EUR')}</strong></div>
        <div className="kpi"><span>Dividendi 12 mesi</span><strong>{formatMoney(ttmDivEur, 'EUR')}</strong></div>
        <div className="kpi"><span>Rendimento da dividendi</span><strong>{weightedYield != null ? formatPct(weightedYield) : 'n.d.'}</strong></div>
        <div className="kpi"><span>90 giorni</span><strong>{portRet90 != null ? `${formatPct(portRet90)} (indice ${benchRet != null ? formatPct(benchRet) : 'n.d.'})` : 'n.d.'}</strong></div>
      </div>
      <div className="actions-row">
        <RefreshButton />
        <Link href="/report">Report PDF</Link>
        <ExportButton sections={exportSections} />
        <BenchmarkForm current={benchmarkSymbol} />
      </div>
      <p className="small">Prezzi: Yahoo Finance. Cambi: Frankfurter (BCE). Notizie: Google News RSS.</p>
      {unreadAlerts.length > 0 && (
        <section className="alerts">
          <h2 className="section-title">Avvisi</h2>
          <ul>{unreadAlerts.map((a) => (<li key={a.id}><strong>{a.type}</strong>: {a.message} — <span className="small">{new Date(a.created_at).toLocaleString('it-IT')}</span></li>))}</ul>
          <MarkAlertsRead />
        </section>
      )}
      <section>
        <h2 className="section-title">Andamento — storico</h2>
        {chartData.length > 0 ? <Chart data={chartData} benchmark={benchmarkData} benchmarkName={benchmarkLabel} /> : <p className="small">Nessuna istantanea disponibile.</p>}
        {histStart != null && histLast != null && (<p className="small">Periodo: da {formatMoney(histStart, 'EUR')} a {formatMoney(histLast, 'EUR')}. Minimo {histMin != null ? formatMoney(histMin, 'EUR') : 'n.d.'} ({histMinPoint?.snapshot_date ?? 'n.d.'}), massimo {histMax != null ? formatMoney(histMax, 'EUR') : 'n.d.'} ({histMaxPoint?.snapshot_date ?? 'n.d.'}).</p>)}
      </section>
      <section>
        <h2 className="section-title">Fondamentali del portafoglio</h2>
        {fundamentalsList.length > 0 ? (
          <table className="mbb">
            <thead><tr><th>Titolo</th><th>Prezzo</th><th>1 mese</th><th>3 mesi</th><th>Min 52s</th><th>Max 52s</th><th>Div. 12m</th><th>Rendimento</th><th>Cresc. div. 5a</th><th>FCF</th><th>EPS</th><th>Debito</th><th>Target consenso</th></tr></thead>
            <tbody>
              {fundamentalsList.map((x) => (
                <tr key={x.holding.id}>
                  <td><strong>{x.holding.ticker}</strong><br /><span className="small">{x.holding.name}</span></td>
                  <td>{x.f?.price != null ? formatMoney(x.f.price, x.f.currency) : 'n.d.'}</td>
                  <td>{x.f?.change1m != null ? formatPct(x.f.change1m) : 'n.d.'}</td>
                  <td>{x.f?.change3m != null ? formatPct(x.f.change3m) : 'n.d.'}</td>
                  <td>{x.f?.low52 != null ? formatMoney(x.f.low52, x.f.currency) : 'n.d.'}</td>
                  <td>{x.f?.high52 != null ? formatMoney(x.f.high52, x.f.currency) : 'n.d.'}</td>
                  <td>{x.f?.ttmDividend != null ? formatMoney(x.f.ttmDividend, x.f.currency) : 'n.d.'}</td>
                  <td>{x.f?.dividendYield != null ? formatPct(x.f.dividendYield) : 'n.d.'}</td>
                  <td>{x.f?.dividendGrowth5y != null ? formatPct(x.f.dividendGrowth5y) : 'n.d.'}</td>
                  <td>{x.cd?.fcf != null ? formatMoney(Number(x.cd.fcf), 'EUR') : 'n.d.'}</td>
                  <td>{x.cd?.eps != null ? formatMoney(Number(x.cd.eps), 'EUR') : 'n.d.'}</td>
                  <td>{x.cd?.total_debt != null ? formatMoney(Number(x.cd.total_debt), 'EUR') : 'n.d.'}</td>
                  <td>{x.cd?.consensus_target != null ? formatMoney(Number(x.cd.consensus_target), x.f?.currency || 'EUR') : 'n.d.'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="small">Aggiungi la prima posizione per vedere i fondamentali.</p>}
      </section>
      <section>
        <h2 className="section-title">Qualità del dividendo</h2>
        {qualityList.length === 0 ? (
          <p className="small">Il punteggio di qualità appare con la prima posizione: crescita del dividendo a 5 anni, anni consecutivi di crescita, payout su EPS e debito su FCF, da dati reali.</p>
        ) : (
          <>
            <table className="mbb">
              <thead><tr><th>Titolo</th><th className="num">Punteggio</th><th>Giudizio</th><th>Cresc. div. 5a</th><th>Anni consecutivi</th><th>Payout EPS</th><th>Debito / FCF</th></tr></thead>
              <tbody>
                {qualityList.map((x) => (
                  <tr key={x.holding.id}>
                    <td><strong>{x.holding.ticker}</strong></td>
                    <td className="num">{x.q.score != null ? `${x.q.score.toFixed(0)} / 100` : 'n.d.'}</td>
                    <td>{x.q.verdict}</td>
                    <td>{x.q.components[0].value}</td>
                    <td>{x.q.components[1].value}</td>
                    <td>{x.q.components[2].value}</td>
                    <td>{x.q.components[3].value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="small">Punteggio 0-100: crescita 5 anni (30 pt), anni consecutivi di crescita verificati (25 pt), payout su EPS (25 pt), debito su FCF (20 pt). I componenti senza dati (EPS, FCF o debito non inseriti) sono esclusi e il punteggio è rinormalizzato su quelli disponibili; &quot;n.d.&quot; non è un voto zero. Payout ed EPS arrivano dai dati compagnia (bilancio o inserimento manuale).</p>
          </>
        )}
      </section>
      <section>
        <h2 className="section-title">Prezzo obiettivo del team</h2>
        {teamPricingList.length === 0 ? (
          <p className="small">Il prezzo obiettivo del team appare con la prima posizione: DDM, scenario base e consenso, da dati reali.</p>
        ) : (
          <table className="mbb">
            <thead><tr><th>Titolo</th><th>Prezzo</th><th>Consenso</th><th>Base scenario</th><th>DDM</th><th>Obiettivo team</th><th>Upside</th><th>Giudizio</th></tr></thead>
            <tbody>
              {teamPricingList.map((x) => (
                <tr key={x.holding.id}>
                  <td><strong>{x.holding.ticker}</strong><br /><span className="small">{x.holding.name}</span></td>
                  <td>{x.tp.price != null ? formatMoney(x.tp.price, 'EUR') : 'n.d.'}</td>
                  <td>{x.tp.consensus != null ? formatMoney(x.tp.consensus, 'EUR') : 'n.d.'}</td>
                  <td>{x.tp.scenarioBase != null ? formatMoney(x.tp.scenarioBase, 'EUR') : 'n.d.'}</td>
                  <td>{x.tp.ddm != null ? formatMoney(x.tp.ddm, 'EUR') : 'n.d.'}</td>
                  <td>{x.tp.composite != null ? formatMoney(x.tp.composite, 'EUR') : 'n.d.'}</td>
                  <td>{x.tp.upside != null ? formatPct(x.tp.upside) : 'n.d.'}</td>
                  <td>{x.tp.verdict} ({x.tp.votesUsed})</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section>
        <h2 className="section-title">Posizioni</h2>
        {rows.length === 0 ? (
          <p className="small">Nessuna posizione: aggiungi la prima dal modulo qui sotto.</p>
        ) : (
          <table className="mbb">
            <thead><tr><th>Titolo</th><th className="num">Qtà</th><th className="num">Prezzo medio</th><th className="num">Attuale</th><th className="num">Valore</th><th className="num">Rend.</th><th></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><strong>{r.ticker}</strong><br /><span className="small">{r.name}</span>{r.currencyMismatch && <><br /><span className="warning">Valuta non coerente con la borsa</span></>}</td>
                  <td className="num">{r.quantity}</td>
                  <td className="num">{formatMoney(Number(r.average_price), r.currency)}</td>
                  <td className="num">{r.value != null ? formatMoney(Number(r.current_price ?? 0), r.current_price_currency ?? r.currency) : 'n.d.'}</td>
                  <td className="num">{r.value != null ? formatMoney(r.value, 'EUR') : 'n.d.'}</td>
                  <td className="num">{r.ret != null ? formatPct(r.ret) : 'n.d.'}</td>
                  <td><HoldingActions holding={r} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <AllocationChart data={allocationItems} title="Allocazione per titolo" />
        {rebalancePlan.length > 0 && (
          <>
            <h3>Ribilanciamento suggerito</h3>
            <table className="mbb">
              <thead><tr><th>Titolo</th><th className="num">Attuale</th><th className="num">Obiettivo</th><th>Azione</th><th className="num">Importo</th></tr></thead>
              <tbody>
                {rebalancePlan.map((p) => (
                  <tr key={p.label}>
                    <td><strong>{p.label}</strong></td>
                    <td className="num">{p.currentPct.toFixed(1)}%</td>
                    <td className="num">{p.targetPct.toFixed(1)}%</td>
                    <td>{p.action}</td>
                    <td className="num">{formatMoney(p.amountEur, 'EUR')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="small">Suggerimento: compra o vendi solo se la differenza supera il 2%; l&apos;importo è stimato sul valore attuale.</p>
          </>
        )}
        {guardrailBreaches.length > 0 && (
          <div className="warning-box">
            <h3>Regole automatiche — attenzione</h3>
            <ul>{guardrailBreaches.map((b, i) => <li key={i}>{b}</li>)}</ul>
          </div>
        )}
        {goalCalcs.length > 0 && (
          <>
            <h3>Obiettivi</h3>
            {goalCalcs.map(({ goal, calc }) => (
              <p key={goal.id}><strong>{goal.type === 'valore' ? 'Valore' : 'Dividendo'} {formatMoney(Number(goal.target_value), 'EUR')}</strong>{goal.target_date ? ` entro il ${goal.target_date}` : ''}: {calc.message}</p>
            ))}
          </>
        )}
        <details className="secondary"><summary>Aggiungi / modifica</summary>
          <HoldingForm />
          <ScenarioForm holdings={holdingsList} />
          <GoalForm />
          <GuardrailsForm />
        </details>
        <TaxSection dividendsByYear={dividendsEurByYearList} realizedByYear={realizedEurByYearList} unusedLossesEur={unusedLossesEur} pirRows={pirRows} portfolioValueEur={hasVerifiedPrice ? totalValue : 0} pirSavings={pirSavingsRows} />
        <details className="secondary" open={addTicker !== ''}><summary>Aggiungi posizione</summary>
          <HoldingForm initialTicker={addTicker} initialName={addName} />
        </details>
        <details className="secondary"><summary>Importa da CSV (broker)</summary>
          <ImportCsv />
          <p className="small">Carica un CSV del broker (o il modello scaricabile): colonne ticker, quantità, prezzo medio, valuta, data, nome, settore. I ticker già presenti vengono saltati, mai sovrascritti. I prezzi vengono aggiornati dal refresh delle 07:25.</p>
        </details>
      </section>
      <details className="secondary"><summary>Note di tesi</summary>
        <ThesisForm holdings={holdingsList} />
      </details>
      <section>
        <h2 className="section-title">Watchlist – titoli da seguire</h2>
        <WatchlistForm />
        {watchlistFundamentals.length === 0 ? (
          <p className="small">La watchlist è vuota: aggiungi i titoli che vuoi seguire e confrontare con il tuo portafoglio.</p>
        ) : (
          <table className="mbb">
            <thead><tr><th>Titolo</th><th>Prezzo</th><th>1 mese</th><th>3 mesi</th><th>Min 52s</th><th>Max 52s</th><th>Div. 12m</th><th>Rendimento</th><th>Prezzo obiettivo</th><th></th></tr></thead>
            <tbody>
              {watchlistFundamentals.map((x) => (
                <tr key={x.w.id}>
                  <td><strong>{x.w.ticker}</strong><br /><span className="small">{x.w.name ?? x.f?.name ?? ''}</span></td>
                  <td>{x.f ? formatMoney(x.f.price, x.f.currency || 'EUR') : 'n.d.'}</td>
                  <td>{x.f?.change1m != null ? <span className={x.f.change1m >= 0 ? 'pos' : 'neg'}>{formatPct(x.f.change1m)}</span> : 'n.d.'}</td>
                  <td>{x.f?.change3m != null ? <span className={x.f.change3m >= 0 ? 'pos' : 'neg'}>{formatPct(x.f.change3m)}</span> : 'n.d.'}</td>
                  <td>{x.f?.low52 != null ? formatMoney(x.f.low52, x.f.currency || 'EUR') : 'n.d.'}</td>
                  <td>{x.f?.high52 != null ? formatMoney(x.f.high52, x.f.currency || 'EUR') : 'n.d.'}</td>
                  <td>{x.f?.ttmDividend != null ? formatMoney(x.f.ttmDividend, x.f.currency || 'EUR') : 'n.d.'}</td>
                  <td>{x.f?.dividendYield != null ? formatPct(x.f.dividendYield) : 'n.d.'}</td>
                  <td>{(x.w as any).target_price != null ? (<>{formatMoney(Number((x.w as any).target_price), x.f?.currency || 'EUR')}{x.f && Number((x.w as any).target_price) > 0 ? (x.f.price <= Number((x.w as any).target_price) ? ' — raggiunto' : ` (${(((Number((x.w as any).target_price) / x.f.price) - 1) * 100).toFixed(1)}%)`) : ''}</>) : '—'}</td>
                  <td><Link href={`/?add=${x.w.ticker}&name=${encodeURIComponent(x.w.name ?? x.f?.name ?? '')}`}>Aggiungi al portafoglio</Link>{' '}<DeleteButton table="watchlist" id={x.w.id} label={x.w.ticker} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section>
        <h2 className="section-title">Proiezione con dividendi reinvestiti</h2>
        {holdingsList.length === 0 ? (
          <p className="small">La proiezione appare con la prima posizione: valore del portafoglio tra 10 e 20 anni reinvestendo i dividendi, in tre scenari.</p>
        ) : (
          <>
            <table className="mbb">
              <thead><tr><th>Orizzonte</th><th className="num">Bear (+2%/anno)</th><th className="num">Base (+6%/anno)</th><th className="num">Bull (+10%/anno)</th><th className="num">Dividendo / anno (base)</th></tr></thead>
              <tbody>
                {projectionRows.map((p) => (
                  <tr key={p.years}>
                    <td><strong>{p.years} anni</strong></td>
                    <td className="num">{formatMoney(p.bearValue, 'EUR')}</td>
                    <td className="num">{formatMoney(p.baseValue, 'EUR')}</td>
                    <td className="num">{formatMoney(p.bullValue, 'EUR')}</td>
                    <td className="num">{formatMoney(p.baseDividend, 'EUR')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="small">Ipotesi: rendimento di capitale bear +2%, base +6%, bull +10% l&apos;anno; dividendi reinvestiti ogni anno e in crescita del {weightedGrowth5y != null ? `${(weightedGrowth5y * 100).toFixed(1)}%` : '5%'} l&apos;anno (crescita media ponderata dei dividendi del portafoglio, o 5% se non verificabile). Valore attuale {formatMoney(hasVerifiedPrice ? totalValue : 0, 'EUR')}, dividendi annui {formatMoney(ttmDivEur, 'EUR')}. Non è una previsione: è una proiezione con ipotesi esplicite, senza versamenti aggiuntivi.</p>
          </>
        )}
      </section>
      <section>
        <h2 className="section-title">Notizie finanziarie</h2>
        {newsList.length === 0 ? <p className="small">Nessuna notizia disponibile.</p> : newsList.slice(0, 10).map((n) => (
          <article key={n.id} className="news-item">
            <h3><a href={n.url} target="_blank" rel="noreferrer">{n.title}</a></h3>
            <p className="small">{n.source} — {new Date(n.published_at).toLocaleString('it-IT')}</p>
            {n.summary && <p>{n.summary}</p>}
          </article>
        ))}
      </section>
      <details className="secondary"><summary>Dividendi e scenari</summary>
        <DividendForm holdings={holdingsList} />
        <DividendExport />
        <h3>Dividendi</h3>
        {dividendsList.length === 0 ? <p className="small">Nessun dividendo registrato.</p> : (
          <table className="mbb">
            <thead><tr><th>Data</th><th>Titolo</th><th>Importo</th><th>Valuta</th></tr></thead>
            <tbody>
              {dividendsList.map((d) => (
                <tr key={d.id}>
                  <td>{String(d.payment_date).slice(0, 10)}</td>
                  <td><strong>{d.ticker}</strong></td>
                  <td>{formatMoney(Number(d.amount ?? 0), d.currency)}</td>
                  <td>{d.currency}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <h3>Scenari</h3>
        {scenariosList.length === 0 ? <p className="small">Nessuno scenario salvato.</p> : (
          <table className="mbb">
            <thead><tr><th>Titolo</th><th>Scenario</th><th>Prezzo obiettivo</th><th>Cresc. div.</th><th>Tasso sconto</th></tr></thead>
            <tbody>
              {scenariosList.map((s) => (
                <tr key={s.id}>
                  <td><strong>{s.holding_id}</strong></td>
                  <td>{s.scenario}</td>
                  <td>{s.target_price != null ? formatMoney(Number(s.target_price), 'EUR') : 'n.d.'}</td>
                  <td>{s.dividend_growth != null ? `${Number(s.dividend_growth)}%` : 'n.d.'}</td>
                  <td>{s.discount_rate != null ? `${Number(s.discount_rate)}%` : 'n.d.'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </details>
      <details className="secondary"><summary>Storico: posizioni passate e rendimento per anno</summary>
        {closedList.length === 0 ? <p className="small">Nessuna posizione chiusa.</p> : (
          <table className="mbb">
            <thead><tr><th>Titolo</th><th>Data vendita</th><th className="num">Plusvalenza</th><th>Valuta</th></tr></thead>
            <tbody>
              {closedList.map((c) => (
                <tr key={c.id}>
                  <td><strong>{c.ticker}</strong></td>
                  <td>{String(c.sell_date).slice(0, 10)}</td>
                  <td className="num">{formatMoney(Number(c.sell_price) - Number(c.buy_price), c.currency)}</td>
                  <td>{c.currency}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <h3>Rendimento per anno</h3>
        {Object.keys(snapshotByYear).length === 0 ? <p className="small">Nessuna istantanea disponibile.</p> : (
          <table className="mbb">
            <thead><tr><th>Anno</th><th className="num">Inizio</th><th className="num">Fine</th><th className="num">Rendimento</th></tr></thead>
            <tbody>
              {Object.entries(snapshotByYear).map(([y, v]) => (
                <tr key={y}>
                  <td>{y}</td>
                  <td className="num">{formatMoney(v.start, 'EUR')}</td>
                  <td className="num">{formatMoney(v.end, 'EUR')}</td>
                  <td className="num">{yearlyReturn[y] != null ? formatPct(yearlyReturn[y] as number) : 'n.d.'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <DividendForm holdings={holdingsList} />
        <DividendExport />
      </details>
      <details className="secondary"><summary>Bilanci e dati compagnia</summary>
        <CompanyDataForm holdings={holdingsList} />
        <UploadBilancio holdings={holdingsList} documents={documentsList} />
        {companyDataList.length === 0 ? <p className="small">Nessun dato compagnia inserito.</p> : (
          <table className="mbb">
            <thead><tr><th>Titolo</th><th className="num">FCF</th><th className="num">EPS</th><th className="num">Debito</th><th className="num">Target consenso</th><th className="num">Q. attuale</th></tr></thead>
            <tbody>
              {companyDataList.map((c) => (
                <tr key={c.id}>
                  <td><strong>{c.ticker}</strong></td>
                  <td className="num">{c.fcf != null ? formatMoney(Number(c.fcf), 'EUR') : 'n.d.'}</td>
                  <td className="num">{c.eps != null ? formatMoney(Number(c.eps), 'EUR') : 'n.d.'}</td>
                  <td className="num">{c.total_debt != null ? formatMoney(Number(c.total_debt), 'EUR') : 'n.d.'}</td>
                  <td className="num">{c.consensus_target != null ? formatMoney(Number(c.consensus_target), 'EUR') : 'n.d.'}</td>
                  <td className="num">{companyDataByHolding.get(String(c.ticker).toUpperCase())?.q != null ? formatMoney(Number(companyDataByHolding.get(String(c.ticker).toUpperCase())?.q), 'EUR') : 'n.d.'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </details>
      <p className="small">Avvisi del mattino: movimento oltre il 5% del prezzo, minimo o massimo a 52 settimane, obiettivo raggiunto, avviso di ribilanciamento, obiettivo di prezzo raggiunto, target raggiunto.</p>
    </main>
  );
}
