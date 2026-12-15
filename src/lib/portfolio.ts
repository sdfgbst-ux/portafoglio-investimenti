// Caricatori di dati condivisi dalle schermate del portafoglio.
//
// La vecchia home caricava tutto in un'unica pagina; ora ogni schermata
// (Panoramica, Posizioni, Analisi, Dividendi, Fiscalità, Strumenti) chiama
// solo i caricatori che le servono, riusando le stesse funzioni di src/lib.
// Nessun fetch duplicato dentro la stessa schermata: i fondamentali Yahoo
// per un titolo vengono scaricati una sola volta per pagina e riusati per
// qualità, prezzo team, scheda titolo, check-up, proiezione e calendario.

import { redirect } from 'next/navigation';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { currencyMismatch } from '@/lib/format';
import { holdingCost, holdingValue, holdingReturnPct } from '@/lib/calculations';
import { fetchFundamentals } from '@/lib/fundamentals';
import { fetchEdgarFacts } from '@/lib/edgar';
import { analyzeStock, analyzePortfolio } from '@/lib/stock-analysis';
import { computeTeamPrice } from '@/lib/team-pricing';
import { computeDividendQuality } from '@/lib/dividend-quality';
import { buildCheckup } from '@/lib/checkup';
import { computeProjection } from '@/lib/projection';
import { pirEligible } from '@/lib/tax';
import { checkGuardrails, DEFAULT_GUARDRAILS } from '@/lib/guardrails';
import { computeGoal } from '@/lib/goals';
import { BENCHMARKS, DEFAULT_BENCHMARK, benchmarkName } from '@/lib/benchmarks';
import type { RebalanceOrder } from '@/components/OrdersList';

export type ToEur = (amount: number, currency: string) => number | null;

// ---------------------------------------------------------------------------
// Autenticazione e profilo (ogni schermata).
// ---------------------------------------------------------------------------

export async function loadAuth() {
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
  return { supabase, user, profile, isAdmin, benchmarkSymbol, benchmarkLabel };
}

// ---------------------------------------------------------------------------
// Dati di base: posizioni, dividendi, scenari, snapshot, documenti, chiusure,
// dati compagnia, cambi. Tutto ciò che quasi ogni schermata usa.
// ---------------------------------------------------------------------------

export async function loadCore(supabase: any, userId: string) {
  const { data: holdings } = await supabase.from('holdings').select('*').eq('user_id', userId).order('ticker');
  const { data: dividends } = await supabase.from('dividends').select('*').eq('user_id', userId).order('payment_date', { ascending: false });
  const { data: scenarios } = await supabase.from('scenarios').select('*').eq('user_id', userId);
  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const { data: snapshots } = await supabase.from('snapshots').select('*').eq('user_id', userId).gte('snapshot_date', ninetyDaysAgo).order('snapshot_date');
  const { data: documents } = await supabase.from('documents').select('*').eq('user_id', userId).order('uploaded_at', { ascending: false });
  const { data: closedHoldings } = await supabase.from('closed_holdings').select('*').eq('user_id', userId).order('sell_date', { ascending: false });
  const holdingsList: any[] = holdings ?? [];
  const dividendsList: any[] = dividends ?? [];
  const scenariosList: any[] = scenarios ?? [];
  const snapshotsList: any[] = snapshots ?? [];
  const documentsList: any[] = documents ?? [];
  const closedList: any[] = closedHoldings ?? [];
  const tickers: string[] = [...new Set(holdingsList.map((h: any) => h.ticker as string))];
  const { data: companyData } = await supabase.from('company_data').select('*').in('ticker', tickers);
  const companyDataList: any[] = companyData ?? [];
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
  const dividendsByYear: Record<string, Record<string, { total: number; count: number; currency: string }>> = {};
  for (const d of dividendsList) {
    const year = String(d.payment_date).slice(0, 4);
    const currency = d.currency ?? 'EUR';
    if (!dividendsByYear[year]) dividendsByYear[year] = {};
    if (!dividendsByYear[year][currency]) dividendsByYear[year][currency] = { total: 0, count: 0, currency };
    dividendsByYear[year][currency].total += Number(d.amount ?? 0);
    dividendsByYear[year][currency].count += 1;
  }
  const closedWithGain = closedList.map((c: any) => ({
    ...c,
    gain: (Number(c.sell_price) - Number(c.average_price)) * Number(c.quantity) + Number(c.dividends_received ?? 0),
    ret: c.average_price ? (Number(c.sell_price) - Number(c.average_price)) / Number(c.average_price) : null,
  }));
  const realizedByYear: Record<string, Record<string, number>> = {};
  for (const c of closedWithGain) {
    const year = String(c.sell_date).slice(0, 4);
    const currency = c.currency ?? 'EUR';
    if (!realizedByYear[year]) realizedByYear[year] = {};
    if (!realizedByYear[year][currency]) realizedByYear[year][currency] = 0;
    realizedByYear[year][currency] = (realizedByYear[year][currency] ?? 0) + c.gain;
  }
  const snapshotByYear: Record<string, { start: number; end: number }> = {};
  for (const s of snapshotsList) {
    const year = String(s.snapshot_date).slice(0, 4);
    const value = Number(s.total_value_eur);
    if (!snapshotByYear[year]) snapshotByYear[year] = { start: value, end: value };
    snapshotByYear[year].end = value;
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
  const rows = holdingsList.map((h: any) => {
    const dividendsForHolding = dividendsList.filter((d: any) => d.holding_id === h.id);
    const dividendsReceived = dividendsForHolding.reduce((sum: number, d: any) => sum + Number(d.amount ?? 0), 0);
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
  const hasVerifiedPrice = rows.some((r: any) => r.value != null);
  const totalRet = hasVerifiedPrice && totalCost > 0 ? (totalValue + totalDivs - totalCost) / totalCost : null;
  const chartData: { date: string; value: number }[] = snapshotsList.map((s: any) => ({ date: s.snapshot_date as string, value: Number(s.total_value_eur) }));
  const dividendsEurByYear: Record<string, number> = {};
  for (const d of dividendsList) {
    const y = String(d.payment_date).slice(0, 4);
    const eur = toEur(Number(d.amount ?? 0), d.currency);
    if (eur != null) dividendsEurByYear[y] = (dividendsEurByYear[y] ?? 0) + eur;
  }
  const dividendsChartData = Object.entries(dividendsEurByYear).map(([year, total]) => ({ year: Number(year), total })).sort((a, b) => a.year - b.year);
  const allocationItems = rows.filter((r: any) => r.value != null).map((r: any) => ({ label: r.ticker, value: toEur(r.value as number, r.current_price_currency ?? r.currency) ?? 0, target: (r as any).target_allocation ?? null, sector: (r as any).sector ?? null })).filter((item: any) => item.value > 0);
  const totalAlloc = allocationItems.reduce((s: number, i: any) => s + i.value, 0);
  const valueEurByHoldingId = new Map<string, number>(rows.map((r: any): [string, number] => [r.id, r.value != null ? (toEur(r.value, r.current_price_currency ?? r.currency) ?? 0) : 0]));
  return {
    holdingsList, dividendsList, scenariosList, snapshotsList, documentsList, closedList,
    tickers, companyDataList, companyDataByHolding, companyDocsByHolding,
    fxMap, toEur, rows, totalCost, totalValue, totalDivs, totalRet, hasVerifiedPrice,
    totalsPartial, dividendsByYear, closedWithGain, realizedByYear, yearlyReturn,
    chartData, dividendsEurByYear, dividendsChartData, allocationItems, totalAlloc,
    valueEurByHoldingId,
  };
}

// ---------------------------------------------------------------------------
// Fondamentali Yahoo + derivati: rendimento ponderato, dividendi 12 mesi,
// prezzo team, qualità del dividendo, crescita ponderata, proiezione,
// risparmio PIR, calendario dividendi. Un solo fetch per titolo per pagina.
// ---------------------------------------------------------------------------

export async function loadFundamentalsData(
  holdingsList: any[],
  companyDataList: any[],
  scenariosList: any[],
  valueEurByHoldingId: Map<string, number>,
  totalValue: number,
  hasVerifiedPrice: boolean,
  toEur: ToEur,
) {
  const fundamentalsList = await Promise.all(holdingsList.map(async (holding: any) => ({ holding, f: await fetchFundamentals(holding.ticker), cd: companyDataList.find((c: any) => c.ticker === holding.ticker) })));
  const weightedYieldNum = fundamentalsList.reduce((acc, x) => acc + (x.f?.dividendYield != null ? x.f.dividendYield * (valueEurByHoldingId.get(x.holding.id) ?? 0) : 0), 0);
  const weightedYieldDen = fundamentalsList.reduce((acc, x) => acc + (x.f?.dividendYield != null ? (valueEurByHoldingId.get(x.holding.id) ?? 0) : 0), 0);
  const weightedYield = weightedYieldDen > 0 ? weightedYieldNum / weightedYieldDen : null;
  const ttmDivEur = fundamentalsList.reduce((acc, x) => acc + (x.f ? (toEur(x.f.ttmDividend * Number(x.holding.quantity ?? 0), x.f.currency || x.holding.currency) ?? 0) : 0), 0);
  const teamPricingList = fundamentalsList.map((x) => {
    const baseScenario = scenariosList.find((s: any) => s.holding_id === x.holding.id && s.scenario === 'base');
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
  const weightedGrowthNum = fundamentalsList.reduce((acc, x) => acc + (x.f?.dividendGrowth5y != null ? x.f.dividendGrowth5y * (valueEurByHoldingId.get(x.holding.id) ?? 0) : 0), 0);
  const weightedGrowthDen = fundamentalsList.reduce((acc, x) => acc + (x.f?.dividendGrowth5y != null ? (valueEurByHoldingId.get(x.holding.id) ?? 0) : 0), 0);
  const weightedGrowth5y = weightedGrowthDen > 0 ? weightedGrowthNum / weightedGrowthDen : null;
  const projectionRows = computeProjection({
    currentValue: hasVerifiedPrice ? totalValue : 0,
    annualDividends: ttmDivEur,
    dividendGrowth: weightedGrowth5y,
  });
  const pirSavingsRows = fundamentalsList.map((x) => {
    const eligible = pirEligible(x.holding.ticker).eligible;
    const annualDivEur = x.f ? (toEur(x.f.ttmDividend * Number(x.holding.quantity ?? 0), x.f.currency || x.holding.currency) ?? 0) : 0;
    const g = x.f?.dividendGrowth5y != null && x.f.dividendGrowth5y > -0.05 && x.f.dividendGrowth5y < 0.2 ? x.f.dividendGrowth5y : 0.05;
    let sum5y = 0;
    for (let t = 0; t < 5; t++) sum5y += annualDivEur * Math.pow(1 + g, t);
    return { ticker: x.holding.ticker, name: x.holding.name, annualDividendsEur: annualDivEur, saving5yEur: sum5y * 0.26, eligible };
  });
  const dividendCalendar = fundamentalsList.flatMap((x) => {
    const events = (x.f?.dividendEvents ?? []).filter((e: any) => e.date >= new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
    if (events.length === 0) return [];
    const quarterly = events.length >= 3;
    return events.map((e: any) => {
      const d = new Date(e.date + 'T00:00:00Z');
      d.setUTCMonth(d.getUTCMonth() + (quarterly ? 3 : 12));
      const iso = d.toISOString().slice(0, 10);
      return { ticker: x.holding.ticker, currency: x.f?.currency || x.holding.currency, date: iso, amount: e.amount * Number(x.holding.quantity ?? 0), quantity: Number(x.holding.quantity ?? 0) };
    }).filter((e: any) => e.date > new Date().toISOString().slice(0, 10) && e.date <= new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
  }).sort((a: any, b: any) => a.date.localeCompare(b.date));
  const monthNames = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
  const calendarMonths = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(new Date().getFullYear(), new Date().getMonth() + i, 1);
    return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: monthNames[d.getMonth()], year: d.getFullYear() };
  });
  const calendarByMonth = new Map<string, typeof dividendCalendar>();
  for (const e of dividendCalendar) {
    const k = e.date.slice(0, 7);
    if (!calendarByMonth.has(k)) calendarByMonth.set(k, []);
    calendarByMonth.get(k)!.push(e);
  }
  return {
    fundamentalsList, weightedYield, ttmDivEur, teamPricingList, qualityList,
    weightedGrowth5y, projectionRows, pirSavingsRows, dividendCalendar,
    calendarMonths, calendarByMonth,
  };
}

// ---------------------------------------------------------------------------
// Benchmark (serie Yahoo a 3 anni) per grafico e statistiche a 90 giorni.
// ---------------------------------------------------------------------------

export async function loadBenchmark(chartData: { date: string; value: number }[], benchmarkSymbol: string) {
  let benchmarkData: { date: string; value: number }[] = [];
  let portRet90: number | null = null;
  let benchRet: number | null = null;
  let benchCloses3y: { date: string; close: number }[] = [];
  try {
    const benchRes = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(benchmarkSymbol)}?range=3y&interval=1d`, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PortafoglioInvestimenti/1.0)' }, next: { revalidate: 3600 } });
    if (benchRes.ok) {
      const benchJson = await benchRes.json();
      const benchResult = benchJson?.chart?.result?.[0];
      const benchTimestamps: number[] = benchResult?.timestamp ?? [];
      const benchCloses: (number | null)[] = benchResult?.indicators?.quote?.[0]?.close ?? [];
      const benchByDate = new Map<string, number>();
      benchTimestamps.forEach((ts, i) => {
        const c = benchCloses[i];
        if (c != null) benchByDate.set(new Date(ts * 1000).toISOString().slice(0, 10), c);
      });
      benchCloses3y = [...benchByDate.entries()].map(([date, close]) => ({ date, close })).sort((a, b) => a.date.localeCompare(b.date));
      benchmarkData = chartData.map((d) => {
        let best: number | null = null;
        let bestDate = '';
        for (const [dt, v] of benchByDate) {
          if (dt <= d.date && dt >= bestDate) { best = v; bestDate = dt; }
        }
        return best == null ? null : { date: d.date, value: best };
      }).filter((x): x is { date: string; value: number } => x != null);
      if (benchmarkData.length > 1 && chartData.length > 1) {
        benchRet = benchmarkData[benchmarkData.length - 1].value / benchmarkData[0].value - 1;
        portRet90 = chartData[chartData.length - 1].value / chartData[0].value - 1;
      }
    }
  } catch { benchmarkData = []; }
  return { benchmarkData, benchCloses3y, portRet90, benchRet };
}

// ---------------------------------------------------------------------------
// Analisi approfondita: EDGAR (solo ticker USA), scheda titolo A–D,
// analisi di portafoglio E, check-up.
// ---------------------------------------------------------------------------

export async function loadAnalysis(
  fundamentalsList: any[],
  teamPricingList: any[],
  valueEurByHoldingId: Map<string, number>,
  benchCloses3y: { date: string; close: number }[],
  benchmarkLabel: string,
  toEur: ToEur,
) {
  const edgarList = await Promise.all(fundamentalsList.map(async (x: any) => ({
    ticker: x.holding.ticker,
    facts: !x.holding.ticker.includes('.') ? await fetchEdgarFacts(x.holding.ticker) : null,
  })));
  const edgarByTicker = new Map(edgarList.map((e) => [e.ticker, e.facts]));
  const analysisList = fundamentalsList.map((x: any) => {
    const tp = teamPricingList.find((t: any) => t.holding.id === x.holding.id)?.tp;
    return {
      holding: x.holding,
      f: x.f,
      a: analyzeStock({
        ticker: x.holding.ticker,
        fundamentals: x.f,
        edgar: edgarByTicker.get(x.holding.ticker) ?? null,
        companyData: x.cd
          ? {
              eps: x.cd.eps != null ? Number(x.cd.eps) : null,
              fcf: x.cd.fcf != null ? Number(x.cd.fcf) : null,
              totalDebt: x.cd.total_debt != null ? Number(x.cd.total_debt) : null,
              sourceName: x.cd.source_name ?? null,
              verifiedAt: x.cd.verified_at ?? null,
            }
          : null,
        teamPrice: tp ?? computeTeamPrice({
          price: x.f?.price ?? null,
          ttmDividend: x.f?.ttmDividend ?? null,
          dividendEvents: x.f?.dividendEvents ?? [],
          consensusTarget: null,
          scenarioBase: null,
          low52: x.f?.low52 ?? null,
          high52: x.f?.high52 ?? null,
        }),
        benchmarkCloses: benchCloses3y,
        benchmarkName: benchmarkLabel,
      }),
    };
  });
  const portfolioAnalysis = fundamentalsList.length > 0
    ? analyzePortfolio(fundamentalsList.map((x: any) => {
        const a = analysisList.find((y: any) => y.holding.id === x.holding.id)?.a;
        const valueEur = valueEurByHoldingId.get(x.holding.id) ?? 0;
        const annualDivEur = x.f ? (toEur(x.f.ttmDividend * Number(x.holding.quantity ?? 0), x.f.currency || x.holding.currency) ?? 0) : 0;
        return {
          ticker: x.holding.ticker,
          valueEur,
          beta1y: a?.risk.beta1y ?? null,
          yield: x.f?.dividendYield ?? null,
          annualDividendsEur: annualDivEur,
          closes3y: x.f?.closes3y ?? [],
        };
      }))
    : null;
  return { edgarByTicker, analysisList, portfolioAnalysis };
}

// Check-up: riusa analysisList e qualityList già calcolati, nessun nuovo fetch.
export function loadCheckup(
  analysisList: any[],
  qualityList: any[],
  valueEurByHoldingId: Map<string, number>,
  portfolioAnalysis: any,
) {
  return buildCheckup(
    analysisList.map((x: any) => {
      const q = qualityList.find((y: any) => y.holding.id === x.holding.id)?.q ?? null;
      const valueEur = valueEurByHoldingId.get(x.holding.id) ?? 0;
      const totalEur = portfolioAnalysis?.totalValueEur ?? 0;
      return {
        holdingId: x.holding.id,
        ticker: x.holding.ticker,
        verdict: x.a.valuation.verdict,
        qualityScore: q?.score ?? null,
        qualityVerdict: q?.verdict ?? 'n.d.',
        payoutEps: x.a.dividendSafety.payoutEps,
        cuts10y: x.a.dividendSafety.cuts10y,
        growth5y: x.a.dividendSafety.growth5y,
        beta1y: x.a.risk.beta1y,
        volatility1y: x.a.risk.volatility1y,
        weight: totalEur > 0 ? valueEur / totalEur : null,
      };
    }),
    portfolioAnalysis?.topTicker != null
      ? { ticker: portfolioAnalysis.topTicker, weight: portfolioAnalysis.topWeight }
      : null,
  );
}

// ---------------------------------------------------------------------------
// Watchlist, avvisi, notizie, obiettivi, guardrail, ribilanciamento,
// fiscalità, export, righe posizioni.
// ---------------------------------------------------------------------------

export async function loadWatchlist(supabase: any, userId: string) {
  const { data: watchlistRows } = await supabase.from('watchlist').select('*').eq('user_id', userId).order('ticker');
  const watchlistList: any[] = watchlistRows ?? [];
  const watchlistFundamentals = await Promise.all(watchlistList.map(async (w: any) => ({ w, f: await fetchFundamentals(w.ticker) })));
  return { watchlistList, watchlistFundamentals };
}

export async function loadAlerts(supabase: any, userId: string) {
  const { data: alertRows } = await supabase.from('alerts').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(10);
  const alertsList: any[] = alertRows ?? [];
  const unreadAlerts = alertsList.filter((a: any) => !a.is_read).length;
  return { alertsList, unreadAlerts };
}

export async function loadNews(supabase: any, tickers: string[]) {
  const { data: newsItems } = await supabase.from('news_items').select('*').in('ticker', tickers).order('published_at', { ascending: false });
  return newsItems ?? [];
}

export async function loadGoals(
  supabase: any,
  userId: string,
  totalValue: number,
  hasVerifiedPrice: boolean,
  ttmDivEur: number,
  weightedYield: number | null,
) {
  const { data: goalsRows } = await supabase.from('goals').select('*').eq('user_id', userId).order('created_at');
  const goalsList: any[] = goalsRows ?? [];
  const goalCalcs = goalsList.map((g: any) => ({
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
  return { goalsList, goalCalcs };
}

export function loadGuardrails(profile: any, allocationItems: any[], fundamentalsList: any[], totalAlloc: number) {
  const guardrailThresholds = {
    maxPositionWeight: Number((profile as any)?.max_position_weight ?? DEFAULT_GUARDRAILS.maxPositionWeight),
    maxSectorWeight: Number((profile as any)?.max_sector_weight ?? DEFAULT_GUARDRAILS.maxSectorWeight),
    minYield: Number((profile as any)?.min_yield ?? DEFAULT_GUARDRAILS.minYield),
  };
  const guardrailBreaches = checkGuardrails(
    allocationItems.map((i: any) => {
      const f = fundamentalsList.find((x: any) => x.holding.ticker === i.label)?.f;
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
  return { guardrailThresholds, guardrailBreaches };
}

export function loadRebalance(allocationItems: any[], rows: any[], totalAlloc: number, toEur: ToEur) {
  const rebalanceNotes = allocationItems.filter((i: any) => i.target != null && totalAlloc > 0).map((i: any) => {
    const actual = (i.value / totalAlloc) * 100;
    const diff = actual - Number(i.target);
    return { label: i.label, actual, target: Number(i.target), diff };
  }).filter((n: any) => Math.abs(n.diff) > 5);
  const rebalancePlan = allocationItems.filter((i: any) => i.target != null && totalAlloc > 0).map((i: any) => {
    const actual = (i.value / totalAlloc) * 100;
    const desired = (Number(i.target) / 100) * totalAlloc;
    const delta = desired - i.value;
    return { label: i.label, actual, target: Number(i.target), delta };
  }).filter((p: any) => Math.abs(p.delta) >= 100 && Math.abs(p.actual - p.target) > 1);
  const ordersList: RebalanceOrder[] = rebalancePlan.map((p: any) => {
    const r = rows.find((x: any) => x.ticker === p.label);
    const price = r?.current_price ?? null;
    const priceCurrency = r?.current_price_currency ?? r?.currency ?? 'EUR';
    const priceEur = price != null ? toEur(price, priceCurrency) : null;
    const quantity = priceEur != null && priceEur > 0 ? Math.floor(Math.abs(p.delta) / priceEur) : null;
    return {
      ticker: p.label,
      name: r?.name ?? null,
      side: p.delta > 0 ? 'Acquista' : 'Vendi',
      deltaEur: Math.abs(p.delta),
      price,
      priceCurrency,
      priceEur,
      quantity,
      estimatedEur: quantity != null && priceEur != null ? quantity * priceEur : null,
    };
  });
  const ordersSkipped = ordersList.filter((o) => o.quantity === 0);
  const ordersReady = ordersList.filter((o) => o.quantity !== 0);
  return { rebalanceNotes, rebalancePlan, ordersList, ordersReady, ordersSkipped };
}

export function loadTaxData(
  dividendsEurByYear: Record<string, number>,
  closedWithGain: any[],
  holdingsList: any[],
  toEur: ToEur,
) {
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
  const pirRows = holdingsList.map((h: any) => ({ ticker: h.ticker, name: h.name ?? '', ...pirEligible(h.ticker) }));
  return { dividendsEurByYearList, realizedEurByYearList, unusedLossesEur, pirRows };
}

export function loadExportSections(
  rows: any[],
  scenariosList: any[],
  dividendsList: any[],
  yearlyReturn: any[],
  watchlistFundamentals: any[],
  holdingsList: any[],
) {
  return [
    { title: 'Posizioni', headers: ['Titolo', 'Nome', 'Quantita', 'Prezzo medio', 'Valuta', 'Prezzo attuale', 'Valore', 'Rendimento %'], rows: rows.map((r: any) => [r.ticker, r.name ?? '', r.quantity, r.average_price, r.currency, r.current_price ?? '', r.value ?? '', r.ret != null ? (r.ret * 100).toFixed(2) : '']) },
    { title: 'Scenari', headers: ['Titolo', 'Scenario', 'Prezzo target', 'Probabilita %', 'Fonte'], rows: scenariosList.map((s: any) => [holdingsList.find((h: any) => h.id === s.holding_id)?.ticker ?? '', s.scenario ?? '', s.target_price ?? '', s.probability != null ? (Number(s.probability) * 100).toFixed(0) : '', s.source ?? '']) },
    { title: 'Dividendi', headers: ['Titolo', 'Importo', 'Valuta', 'Data pagamento'], rows: dividendsList.map((d: any) => [holdingsList.find((h: any) => h.id === d.holding_id)?.ticker ?? '', d.amount ?? '', d.currency ?? '', d.payment_date ?? '']) },
    { title: 'Rendimento per anno', headers: ['Anno', 'Valore inizio EUR', 'Valore fine EUR', 'Dividendi EUR', 'Rendimento %'], rows: yearlyReturn.map((y: any) => [y.year, y.startValue, y.endValue, y.dividends, y.ret != null ? (y.ret * 100).toFixed(2) : '']) },
    { title: 'Watchlist', headers: ['Titolo', 'Nome', 'Prezzo', 'Rendimento dividendo %'], rows: watchlistFundamentals.map((x: any) => [x.w.ticker, x.w.name ?? x.f?.name ?? '', x.f?.price ?? '', x.f?.dividendYield != null ? (x.f.dividendYield * 100).toFixed(2) : '']) },
  ];
}

export function loadPositionsRows(rows: any[], fundamentalsList: any[]) {
  return rows.map((r: any) => ({
    id: r.id,
    ticker: r.ticker,
    name: r.name ?? null,
    quantity: r.quantity,
    average_price: r.average_price,
    currency: r.currency,
    current_price: r.current_price,
    current_price_currency: r.current_price_currency ?? null,
    value: r.value,
    ret: r.ret,
    currencyMismatch: currencyMismatch(r.currency, r.current_price_currency ?? r.currency),
    closes30: fundamentalsList.find((x: any) => x.holding.id === r.id)?.f?.closes30 ?? [],
  }));
}

// ---------------------------------------------------------------------------
// Formattazione per le tabelle della scheda titolo.
// ---------------------------------------------------------------------------

export const fmtMld = (v: number | null, cur: string) => (v == null ? 'n.d.' : `${(v / 1e9).toFixed(2)} mld ${cur}`);
export const fmtX = (v: number | null) => (v == null ? 'n.d.' : `${v.toFixed(1)}x`);
export const voteLabel = (v: string) => (v === 'sconto' ? 'A sconto' : v === 'premio' ? 'A premio' : v === 'in linea' ? 'In linea' : 'n.d.');
