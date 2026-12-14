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
  const { data: closedHoldings } = await supabase.from('closed_holdings').select('*').eq('user_id', user.id).order('sell_date', { ascending: false });
  const holdingsList = holdings ?? [];
  const dividendsList = dividends ?? [];
  const scenariosList = scenarios ?? [];
  const snapshotsList = snapshots ?? [];
  const documentsList = documents ?? [];
  const closedList = closedHoldings ?? [];
  const tickers = [...new Set(holdingsList.map((h) => h.ticker))];
  const { data: companyData } = await supabase.from('company_data').select('*').in('ticker', tickers);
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
  const chartData = snapshotsList.map((s) => ({ date: s.snapshot_date, value: Number(s.total_value_eur) })); let benchmarkData: { date: string; value: number }[] = []; let portRet90: number | null = null; let benchRet: number | null = null; try { const benchRes = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(benchmarkSymbol)}?range=3mo&interval=1d`, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PortafoglioInvestimenti/1.0)' }, next: { revalidate: 3600 } }); if (benchRes.ok) { const benchJson = await benchRes.json(); const benchResult = benchJson?.chart?.result?.[0]; const benchTimestamps: number[] = benchResult?.timestamp ?? []; const benchCloses: (number | null)[] = benchResult?.indicators?.quote?.[0]?.close ?? []; const benchByDate = new Map<string, number>(); benchTimestamps.forEach((ts, i) => { const c = benchCloses[i]; if (c != null) benchByDate.set(new Date(ts * 1000).toISOString().slice(0, 10), c); }); benchmarkData = chartData.map((d) => { let best: number | null = null; let bestDate = ''; for (const [dt, v] of benchByDate) { if (dt <= d.date && dt >= bestDate) { best = v; bestDate = dt; } } return best == null ? null : { date: d.date, value: best }; }).filter((x): x is { date: string; value: number } => x != null); if (benchmarkData.length > 1 && chartData.length > 1) { benchRet = benchmarkData[benchmarkData.length - 1].value / benchmarkData[0].value - 1; portRet90 = chartData[chartData.length - 1].value / chartData[0].value - 1; } } } catch { benchmarkData = []; } const dividendsEurByYear: Record<string, number> = {}; for (const d of dividendsList) { const y = String(d.payment_date).slice(0, 4); const eur = toEur(Number(d.amount ?? 0), d.currency); if (eur != null) dividendsEurByYear[y] = (dividendsEurByYear[y] ?? 0) + eur; } const dividendsChartData = Object.entries(dividendsEurByYear).map(([year, total]) => ({ year: Number(year), total })).sort((a, b) => a.year - b.year); const allocationItems = rows.filter((r) => r.value != null).map((r) => ({ label: r.ticker, value: toEur(r.value as number, r.current_price_currency ?? r.currency) ?? 0, target: (r as any).target_allocation ?? null, sector: (r as any).sector ?? null })).filter((item) => item.value > 0);
  const { data: watchlistRows } = await supabase.from('watchlist').select('*').eq('user_id', user.id).order('ticker');
  const watchlistList = watchlistRows ?? [];
  const { data: alertRows } = await supabase.from('alerts').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(10);
  const alertsList = alertRows ?? [];
  const unreadAlerts = alertsList.filter((a) => !a.is_read).length;
// Obiettivi di risparmio dell'utente.
const { data: goalsRows } = await supabase.from('goals').select('*').eq('user_id', user.id).order('created_at');
const goalsList = goalsRows ?? [];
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
    const events = (x.f?.dividendEvents ?? []).filter((e) => e.date >= new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
    if (events.length === 0) return [];
    const quarterly = events.length >= 3;
    return events.map((e) => {
      const d = new Date(e.date + 'T00:00:00Z');
      d.setUTCMonth(d.getUTCMonth() + (quarterly ? 3 : 12));
      const iso = d.toISOString().slice(0, 10);
      return { ticker: x.holding.ticker, currency: x.f?.currency || x.holding.currency, date: iso, amount: e.amount * Number(x.holding.quantity ?? 0), quantity: Number(x.holding.quantity ?? 0) };
    }).filter((e) => e.date > new Date().toISOString().slice(0, 10) && e.date <= new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
  }).sort((a, b) => a.date.localeCompare(b.date));
  const totalAlloc = allocationItems.reduce((s, i) => s + i.value, 0);
  const rebalanceNotes = allocationItems.filter((i) => i.target != null && totalAlloc > 0).map((i) => {
    const actual = (i.value / totalAlloc) * 100;
    const diff = actual - Number(i.target);
    return { label: i.label, actual, target: Number(i.target), diff };
  }).filter((n) => Math.abs(n.diff) > 5);
// Piano di ribilanciamento con importi: quanto comprare o vendere per tornare all'obiettivo.
const rebalancePlan = allocationItems.filter((i) => i.target != null && totalAlloc > 0).map((i) => {
  const actual = (i.value / totalAlloc) * 100;
  const desired = (Number(i.target) / 100) * totalAlloc;
  const delta = desired - i.value;
  return { label: i.label, actual, target: Number(i.target), delta };
}).filter((p) => Math.abs(p.delta) >= 100 && Math.abs(p.actual - p.target) > 1);
// Guardrail di costruzione: soglie dell'utente (predefinite 25% / 40% / 2%).
const guardrailThresholds = {
  maxPositionWeight: Number((profile as any)?.max_position_weight ?? DEFAULT_GUARDRAILS.maxPositionWeight),
  maxSectorWeight: Number((profile as any)?.max_sector_weight ?? DEFAULT_GUARDRAILS.maxSectorWeight),
  minYield: Number((profile as any)?.min_yield ?? DEFAULT_GUARDRAILS.minYield),
};
const guardrailBreaches = checkGuardrails(
  allocationItems.map((i) => {
    const f = fundamentalsList.find((x) => x.holding.ticker === i.label)?.f;
    return {
      ticker: i.label,
      weightPct: totalAlloc > 0 ? (i.value / totalAlloc) * 100 : 0,
      sector: i.sector,
      yieldPct: f?.dividendYield != null ? f.dividendYield * 100 : null,
      paysDividends: (f?.dividendEvents?.length ?? 0) > 0,
    };
  }),
  guardrailThresholds,
);
// Obiettivi: versamento mensile richiesto per ciascuno.
const goalCalcs = goalsList.map((g) => ({
  goal: g,
  calc: computeGoal({
    type: g.type as 'valore' | 'dividendo',
    targetValue: Number(g.target_value),
    targetDate: g.target_date ?? null,
    currentValue: hasVerifiedPrice ? totalValue : 0,
    currentAnnualDividends: ttmDivEur,
    weightedYield,
  }),
}));
  // Fiscalità: stime in EUR (dividendi per anno, plusvalenze nette per anno,
// zainetto delle minusvalenze degli ultimi 4 anni, ammissibilità PIR).
const dividendsEurByYearList = Object.entries(dividendsEurByYear).map(([year, total]) => ({ year, total })).sort((a, b) => b.year.localeCompare(a.year));
const realizedEurByYearMap: Record<string, number> = {};
for (const c of closedWithGain) {
  const y = String(c.sell_date).slice(0, 4);
  const eur = toEur(c.gain, c.currency);
  if (eur != null) realizedEurByYearMap[y] = (realizedEurByYearMap[y] ?? 0) + eur;
}
const realizedEurByYearList = Object.entries(realizedEurByYearMap).map(([year, net]) => ({ year, net })).sort((a, b) => b.year.localeCompare(a.year));
const fourYearsAgo = new Date(Date.now() - 4 * 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
let unusedLossesEur = 0;
for (const c of closedWithGain) {
  if (String(c.sell_date) < fourYearsAgo) continue;
  const eur = toEur(c.gain, c.currency);
  if (eur != null) unusedLossesEur += eur;
}
unusedLossesEur = Math.max(0, -unusedLossesEur);
const pirRows = holdingsList.map((h) => ({ ticker: h.ticker, name: h.name ?? '', ...pirEligible(h.ticker) }));
const exportSections = [
    { title: 'Posizioni', headers: ['Titolo', 'Nome', 'Quantita', 'Prezzo medio', 'Valuta', 'Prezzo attuale', 'Valore', 'Rendimento %'], rows: rows.map((r) => [r.ticker, r.name ?? '', r.quantity, r.average_price, r.currency, r.current_price ?? '', r.value ?? '', r.ret != null ? (r.ret * 100).toFixed(2) : '']) },
    { title: 'Scenari', headers: ['Titolo', 'Scenario', 'Prezzo target', 'Probabilita %', 'Fonte'], rows: scenariosList.map((s) => [holdingsList.find((h) => h.id === s.holding_id)?.ticker ?? '', s.scenario ?? '', s.target_price ?? '', s.probability != null ? (Number(s.probability) * 100).toFixed(0) : '', s.source ?? '']) },
    { title: 'Dividendi', headers: ['Titolo', 'Importo', 'Valuta', 'Data pagamento'], rows: dividendsList.map((d) => [holdingsList.find((h) => h.id === d.holding_id)?.ticker ?? '', d.amount ?? '', d.currency ?? '', d.payment_date ?? '']) },
    { title: 'Rendimento per anno', headers: ['Anno', 'Valore inizio EUR', 'Valore fine EUR', 'Dividendi EUR', 'Rendimento %'], rows: yearlyReturn.map((y) => [y.year, y.startValue, y.endValue, y.dividends, y.ret != null ? (y.ret * 100).toFixed(2) : '']) },
    { title: 'Watchlist', headers: ['Titolo', 'Nome', 'Prezzo', 'Rendimento dividendo %'], rows: watchlistFundamentals.map((x) => [x.w.ticker, x.w.name ?? x.f?.name ?? '', x.f?.price ?? '', x.f?.dividendYield != null ? (x.f.dividendYield * 100).toFixed(2) : '']) },
  ];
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
      <RefreshButton />{' '}
      <Link href="/report">Report PDF</Link>{' '}
      <ExportButton filename="portafoglio.csv" sections={exportSections} />{' '}
      <BenchmarkForm current={benchmarkSymbol} />
      <p className="small">Prezzi: Yahoo Finance. Cambi: Frankfurter (BCE). Notizie: Google News RSS.</p>
      <section>
        <h2 className="section-title">Avvisi{unreadAlerts > 0 ? ` (${unreadAlerts} nuovi)` : ''}</h2>
        {alertsList.length === 0 ? (
          <p className="small">Nessun avviso. Il controllo delle 07:25 segnala qui un titolo che si muove oltre il 5% in un giorno, un target raggiunto o un dividendo atteso entro 7 giorni.</p>
        ) : (
          <>
            <ul>
              {alertsList.map((a) => (
                <li key={a.id} style={a.is_read ? {} : { fontWeight: 700 }}>
                  {new Date(a.created_at).toLocaleDateString('it-IT')} — {a.message}
                </li>
              ))}
            </ul>
            {unreadAlerts > 0 && <MarkAlertsRead />}
          </>
        )}
      </section>
      <section>
        <h2 className="section-title">Andamento — storico</h2>
        {chartData.length > 0 ? <Chart data={chartData} benchmark={benchmarkData} benchmarkName={benchmarkLabel} /> : <p>Ancora nessuno storico: lo storico compare quando il portafoglio ha almeno una posizione con prezzo verificato.</p>}
      {chartData.length > 0 && (
        <div className="kpi-grid">
          <div className="kpi"><div className="label">90 giorni fa</div><div className="value">{histStart ? formatMoney(histStart.value, 'EUR') : 'n.d.'}</div><div className="small">{histStart?.date ?? ''}</div></div>
          <div className="kpi"><div className="label">Minimo (90 gg)</div><div className="value">{histMin != null ? formatMoney(histMin, 'EUR') : 'n.d.'}</div><div className="small">{histMinPoint?.date ?? ''}</div></div>
          <div className="kpi"><div className="label">Massimo (90 gg)</div><div className="value">{histMax != null ? formatMoney(histMax, 'EUR') : 'n.d.'}</div><div className="small">{histMaxPoint?.date ?? ''}</div></div>
          <div className="kpi"><div className="label">Oggi</div><div className="value">{histLast ? formatMoney(histLast.value, 'EUR') : 'n.d.'}</div><div className="small">{histLast?.date ?? ''}</div></div>
        </div>
      )}
        <p className="small">Ultimo aggiornamento: {chartData.length > 0 ? chartData[chartData.length - 1].date : '—'} · {chartData.length} giorni registrati (ultimi 90) · Storico ricostruito dai prezzi reali Yahoo Finance, con cambi reali BCE.</p>{portRet90 != null && benchRet != null && (<p className="benchmark-note">Negli ultimi 90 giorni: portafoglio <strong>{portRet90 >= 0 ? '+' : ''}{formatPct(portRet90)}</strong> · {benchmarkLabel} <strong>{benchRet >= 0 ? '+' : ''}{formatPct(benchRet)}</strong> · Differenza <strong>{portRet90 - benchRet >= 0 ? '+' : ''}{formatPct(portRet90 - benchRet)}</strong></p>)}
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
              <div className="kpi"><div className="label">{benchmarkLabel} (90 gg)</div><div className="value">{benchRet != null ? formatPct(benchRet) : 'n.d.'}</div></div>
            </div>
            <table className="mbb">
              <thead><tr><th>Titolo</th><th>Prezzo</th><th>1 mese</th><th>3 mesi</th><th>Min 52s</th><th>Max 52s</th><th>Div. 12m</th><th>Rendimento</th><th>Cresc. div. 5a</th><th>FCF</th><th>EPS</th><th>Debito</th><th>Target consenso</th></tr></thead>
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
                    <td>{x.f?.dividendGrowth5y != null ? formatPct(x.f.dividendGrowth5y) : 'n.d.'}</td>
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
          <p className="small">Il prezzo obiettivo del team appare con la prima posizione.</p>
        ) : (
          <>
            <table className="mbb">
              <thead><tr><th>Titolo</th><th className="num">Prezzo</th><th className="num">Consenso</th><th className="num">Base scenari</th><th className="num">DDM</th><th className="num">Obiettivo team</th><th className="num">Upside</th><th>Giudizio</th></tr></thead>
              <tbody>
                {teamPricingList.map((x) => (
                  <tr key={x.holding.id}>
                    <td><strong>{x.holding.ticker}</strong></td>
                    <td className="num">{x.tp.composite != null || x.holding.current_price != null ? formatMoney(Number(x.holding.current_price ?? 0), x.holding.currency) : 'n.d.'}</td>
                    <td className="num">{x.tp.consensus != null ? formatMoney(x.tp.consensus, x.holding.currency) : 'n.d.'}</td>
                    <td className="num">{x.tp.scenarioBase != null ? formatMoney(x.tp.scenarioBase, x.holding.currency) : 'n.d.'}</td>
                    <td className="num">{x.tp.ddm != null ? formatMoney(x.tp.ddm, x.holding.currency) : 'n.d.'}</td>
                    <td className="num"><strong>{x.tp.composite != null ? formatMoney(x.tp.composite, x.holding.currency) : 'n.d.'}</strong></td>
                    <td className={x.tp.upside != null && x.tp.upside >= 0 ? 'num pos' : 'num neg'}>{x.tp.upside != null ? formatPct(x.tp.upside) : 'n.d.'}</td>
                    <td>{x.tp.verdict}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="small">Metodo del team — media ponderata delle voci disponibili: Consenso 50%, Base scenari del team 35%, Fondamentale DDM a due stadi 15%. Il DDM usa i dividendi reali degli ultimi 4 anni (crescita CAGR limitata 0–6%, 10 anni di crescita esplicita, poi 3% terminale, tasso richiesto 8%) e resta dentro il range reale a 52 settimane. Voci usate: {teamPricingList.map((x) => `${x.holding.ticker}: ${x.tp.votesUsed.join(', ') || 'nessuna'}`).join(' · ')}. Non è consulenza finanziaria.</p>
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
        {allocationItems.length > 0 ? (<><h3>Allocazione</h3><AllocationChart items={allocationItems} /></>) : null}
        {rebalancePlan.length > 0 && (
          <>
            <h3>Piano di ribilanciamento</h3>
            <table className="mbb">
              <thead><tr><th>Titolo</th><th className="num">Attuale</th><th className="num">Obiettivo</th><th>Azione</th><th className="num">Importo</th></tr></thead>
              <tbody>
                {rebalancePlan.map((p) => (
                  <tr key={p.label}>
                    <td><strong>{p.label}</strong></td>
                    <td className="num">{p.actual.toFixed(1)}%</td>
                    <td className="num">{p.target.toFixed(0)}%</td>
                    <td>{p.delta > 0 ? 'Compra' : 'Vendi'}</td>
                    <td className="num">{formatMoney(Math.abs(p.delta), 'EUR')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="small">Per tornare agli obiettivi di allocazione, con importi in euro. Vengono mostrate solo le operazioni sopra i 100 € e oltre 1 punto percentuale di distanza.</p>
          </>
        )}
        {rebalanceNotes.length > 0 && (
          <p className="small"><strong>Ribilanciamento:</strong> {rebalanceNotes.map((n) => `${n.label} è al ${n.actual.toFixed(1)}% contro un obiettivo del ${n.target.toFixed(0)}% (${n.diff >= 0 ? '+' : ''}${n.diff.toFixed(1)} punti)`).join('; ')}.</p>
        )}
        <details className="secondary" open={addTicker !== ''}><summary>Aggiungi posizione</summary>
          <HoldingForm initialTicker={addTicker} initialName={addName} />
        </details>
        <details className="secondary"><summary>Importa da CSV (broker)</summary>
          <ImportCsv />
          <p className="small">Carica un CSV del broker (o il modello scaricabile): colonne ticker, quantità, prezzo medio, valuta, data, nome, settore. I ticker già presenti vengono saltati, mai sovrascritti. I prezzi vengono aggiornati dal refresh delle 07:25.</p>
        </details>
      </section>
      <details className="secondary">
        <summary>Note di tesi</summary>
        {holdingsList.length === 0 ? <p className="small">Nessuna posizione: la tesi del team si scrive per ogni titolo posseduto.</p> : holdingsList.map((h) => (
          <ThesisForm key={h.id} holdingId={h.id} ticker={h.ticker} initial={(h as any).notes ?? null} />
        ))}
      </details>
      <section>
        <h2 className="section-title">Watchlist — titoli da seguire</h2>
        {watchlistFundamentals.length === 0 ? (
          <p>La watchlist è vuota: puoi seguire titoli senza possederli. Aggiungi il primo titolo qui sotto.</p>
        ) : (
          <table className="mbb">
            <thead><tr><th>Titolo</th><th>Prezzo</th><th>1 mese</th><th>3 mesi</th><th>Min 52s</th><th>Max 52s</th><th>Div. 12m</th><th>Rendimento</th><th>Prezzo obiettivo</th><th></th></tr></thead>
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
                  <td>{(x.w as any).target_price != null ? (<>{formatMoney(Number((x.w as any).target_price), x.f?.currency || 'EUR')}{x.f && Number((x.w as any).target_price) > 0 ? (x.f.price <= Number((x.w as any).target_price) ? ' — raggiunto' : ` (${(((Number((x.w as any).target_price) / x.f.price) - 1) * 100).toFixed(1)}%)`) : ''}</>) : '—'}</td>
                  <td><Link href={`/?add=${x.w.ticker}&name=${encodeURIComponent(x.w.name ?? x.f?.name ?? '')}`}>Aggiungi al portafoglio</Link>{' '}<DeleteButton table="watchlist" id={x.w.id} label={x.w.ticker} /></td>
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
        <h2 className="section-title">Calendario dividendi</h2>
        {dividendCalendar.length === 0 ? (
          <p className="small">Nessun dividendo atteso nei prossimi 12 mesi dai dati disponibili. Le date sono stimate dalle date reali di pagamento dell'anno scorso (stesso giorno +1 anno, +3 mesi per i pagatori trimestrali) e gli importi sono quelli dell'ultimo pagamento per le quantità possedute.</p>
        ) : (
          <>
            <table className="mbb">
              <thead><tr><th>Data stimata</th><th>Titolo</th><th className="num">Importo atteso</th><th>Valuta</th></tr></thead>
              <tbody>
          {dividendCalendar.map((e, i) => (
              <tr key={`${e.ticker}-${e.date}-${i}`}><td>{new Date(e.date).toLocaleDateString('it-IT')}</td><td><strong>{e.ticker}</strong></td><td className="num">{formatMoney(e.amount, e.currency)}</td><td>{e.currency}</td></tr>
                ))}
              </tbody>
            </table>
            <p className="small">Date e importi stimati dalle date reali di pagamento dell'anno scorso; l'importo netto accreditato può differire per la ritenuta alla fonte.</p>
          </>
        )}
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
        <h2 className="section-title">Fiscalità</h2>
        <TaxSection dividendsByYear={dividendsEurByYearList} realizedByYear={realizedEurByYearList} unusedLossesEur={unusedLossesEur} pirRows={pirRows} portfolioValueEur={hasVerifiedPrice ? totalValue : 0} pirSavings={pirSavingsRows} />
      </section>

      <section>
        <h2 className="section-title">Guardrail di costruzione</h2>
        {guardrailBreaches.length === 0 ? (
          <p className="small">Tutti i guardrail rispettati: nessuna posizione oltre il {guardrailThresholds.maxPositionWeight}% del portafoglio, nessun settore oltre il {guardrailThresholds.maxSectorWeight}%, nessun titolo che paga dividendi sotto il rendimento minimo del {guardrailThresholds.minYield}%. Il controllo gira ogni mattina alle 07:25 e segnala i superamenti negli Avvisi.</p>
        ) : (
          <ul>
            {guardrailBreaches.map((b, i) => (
              <li key={`${b.kind}-${b.ticker}-${i}`}>{b.message}</li>
            ))}
          </ul>
        )}
        <GuardrailsForm current={guardrailThresholds} />
        <p className="small">Il settore di ogni posizione si imposta con "Modifica" in Posizioni (es. Banche, Energia, Beni di consumo). Senza settore, il guardrail per settore ignora la posizione.</p>
      </section>
      <section>
        <h2 className="section-title">Obiettivi</h2>
        {goalCalcs.length === 0 ? (
          <p className="small">Nessun obiettivo: crea il primo qui sotto, per esempio un valore del portafoglio o un dividendo annuo da raggiungere entro una data.</p>
        ) : (
          <table className="mbb">
            <thead><tr><th>Obiettivo</th><th className="num">Target</th><th>Scadenza</th><th className="num">Ora</th><th className="num">Versamento mensile</th><th className="num">Avanzamento</th><th></th></tr></thead>
            <tbody>
              {goalCalcs.map((x) => (
                <tr key={x.goal.id}>
                  <td>{x.goal.type === 'valore' ? 'Valore del portafoglio' : 'Dividendo annuo'}</td>
                  <td className="num">{formatMoney(Number(x.goal.target_value), 'EUR')}</td>
                  <td>{x.goal.target_date ? new Date(x.goal.target_date).toLocaleDateString('it-IT') : '—'}</td>
                  <td className="num">{x.goal.type === 'valore' ? formatMoney(hasVerifiedPrice ? totalValue : 0, 'EUR') : formatMoney(ttmDivEur, 'EUR')}</td>
                  <td className="num">{x.calc.monthly != null ? formatMoney(x.calc.monthly, 'EUR') : 'n.d.'}</td>
                  <td className="num">{x.calc.progress != null ? formatPct(x.calc.progress) : '—'}</td>
                  <td><DeleteButton table="goals" id={x.goal.id} label="obiettivo" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {goalCalcs.length > 0 && <p className="small">{goalCalcs.map((x) => x.calc.note).join(' ')}</p>}
        <GoalForm />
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
      <p className="small">Automatico ogni mattina alle 07:25: prezzi (Yahoo Finance), cambi (Frankfurter/BCE), notizie finanziarie (Google News), dividendi rilevati, scenari da range 52 settimane, snapshot giornalieri e avvisi (movimento oltre il 5%, target raggiunto, dividendo atteso). Restano manuali: le posizioni, i bilanci caricati e i dati compagnia (FCF, EPS, debito, target consenso) non disponibili gratis online. Nessun servizio a pagamento.</p>
    </main>
  );
}
