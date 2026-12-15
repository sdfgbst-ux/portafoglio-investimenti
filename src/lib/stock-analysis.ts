// Analisi finanziaria approfondita per holding (specifica §3 del report di
// ricerca): valutazione multi-metodo, qualità 5 anni, sicurezza del dividendo,
// rischio. Funzioni pure e testabili: i dati arrivano in input (fondamentali
// Yahoo, fatti EDGAR, dati compagnia, prezzo obiettivo del team, chiusure
// del benchmark). Mai inventare dati: ogni metrica non calcolabile è null
// ("n.d." in pagina) con la fonte indicata.
// Regole della specifica: mediane, non medie, sulle serie 5 anni; dati
// manuali/bilancio hanno priorità e non vengono sovrascritti; verdetto solo
// se >= 3 metodi su 4 concordano, altrimenti "Giudizio sospeso".

import type { EdgarFacts, EdgarYear } from './edgar';
import type { Fundamentals } from './fundamentals';
import { computeTeamPrice, type TeamPrice } from './team-pricing';
import {
  alignReturns,
  annualizedVolatility,
  beta,
  correlation,
  dailyReturns,
  detectCross,
  maxDrawdown,
  median,
  movingAverages,
  type DatedClose,
} from './risk';

export type Vote = 'sconto' | 'in linea' | 'premio' | 'n.d.';

export interface ValuationMethod {
  label: string;
  value: string; // valore formattato in pagina (es. "18,4x vs mediana 15,2x")
  vote: Vote;
  upside: number | null; // per DDM e team: (target/prezzo - 1)
  detail: string; // fonte e definizione
}

export interface Valuation {
  peCurrent: number | null;
  peMedian5y: number | null;
  peHistory: { fy: number; pe: number }[];
  yieldCurrent: number | null;
  yieldAvg5y: number | null;
  yieldHistory: { year: number; yield: number }[];
  ddm: number | null;
  ddmUpside: number | null;
  teamTarget: number | null;
  teamUpside: number | null;
  methods: ValuationMethod[];
  verdict: 'Sottovalutato' | 'Equo' | 'Sopravvalutato' | 'Giudizio sospeso — metodi discordi' | 'n.d.';
  source: string;
}

export interface QualityYear {
  fy: number;
  roe: number | null;
  opMargin: number | null;
  revenues: number | null;
  eps: number | null;
  ocf: number | null;
  capex: number | null;
  fcf: number | null;
  debt: number | null;
  debtFcf: number | null;
  suspicious: string[];
}

export interface Quality {
  years: QualityYear[];
  roeMedian: number | null;
  opMarginMedian: number | null;
  revenueCagr: number | null;
  epsCagr: number | null;
  source: string;
  // Dati compagnia (bilancio/manuale, UE): solo ultimo anno, resto n.d.
  manualLatest: {
    eps: number | null;
    fcf: number | null;
    totalDebt: number | null;
    sourceName: string | null;
    verifiedAt: string | null;
  } | null;
}

export interface DividendSafety {
  payoutEps: number | null;
  payoutFcf: number | null;
  coverageFcf: number | null; // FCF / dividendi totali (inverso del payout su FCF)
  cuts10y: number[]; // anni con dividendo totale inferiore all'anno precedente
  streakYears: number;
  growth5y: number | null;
  source: string;
}

export interface RiskMetrics {
  beta1y: number | null;
  beta3y: number | null;
  volatility1y: number | null;
  maxDrawdown1y: number | null;
  ma50: number | null;
  ma200: number | null;
  priceVsMa50: 'sopra' | 'sotto' | 'n.d.';
  priceVsMa200: 'sopra' | 'sotto' | 'n.d.';
  cross: { type: 'golden' | 'death'; date: string } | null;
  benchmarkName: string;
  source: string;
}

export interface StockAnalysis {
  ticker: string;
  valuation: Valuation;
  quality: Quality;
  dividendSafety: DividendSafety;
  risk: RiskMetrics;
  /** Note sui dati (cambi di concetto EDGAR, anni sospetti, ecc.). */
  notes: string[];
}

export interface CompanyDataLatest {
  eps: number | null;
  fcf: number | null;
  totalDebt: number | null;
  sourceName: string | null;
  verifiedAt: string | null;
}

function cagr(first: number, last: number, spanYears: number): number | null {
  if (first <= 0 || last <= 0 || spanYears <= 0) return null;
  return Math.pow(last / first, 1 / spanYears) - 1;
}

/**
 * Controllo di sanità della specifica §2 regola 4: |variazione YoY| > 50% su
 * ricavi o utile netto -> anno sospetto, SEGNALATO ma non escluso dai calcoli
 * (flag-only dal 15 dic 2026: la vecchia esclusione da mediane e CAGR
 * cancellava anni reali, es. utile JNJ FY2023/FY2025).
 * Restituisce le note da aggiungere all'anno. Lo fa anche l'implementazione
 * EDGAR; qui è un secondo controllo difensivo sui dati ricevuti.
 */
function sanityNotes(years: EdgarYear[]): Map<number, string[]> {
  const out = new Map<number, string[]>();
  const sorted = [...years].sort((a, b) => a.fy - b.fy);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    const notes: string[] = [];
    if (prev.revenues != null && cur.revenues != null && prev.revenues !== 0) {
      const chg = cur.revenues / prev.revenues - 1;
      if (Math.abs(chg) > 0.5) notes.push(`Ricavi ${cur.fy} anomali (variazione YoY ${(chg * 100).toFixed(0)}%)`);
    }
    if (prev.netIncome != null && cur.netIncome != null && prev.netIncome !== 0) {
      const chg = cur.netIncome / prev.netIncome - 1;
      if (Math.abs(chg) > 0.5) notes.push(`Utile netto ${cur.fy} anomalo (variazione YoY ${(chg * 100).toFixed(0)}%)`);
    }
    if (notes.length > 0) out.set(cur.fy, notes);
  }
  return out;
}

function voteFromUpside(upside: number | null): Vote {
  if (upside === null) return 'n.d.';
  if (upside > 0.1) return 'sconto';
  if (upside < -0.1) return 'premio';
  return 'in linea';
}

export function analyzeStock(input: {
  ticker: string;
  fundamentals: Fundamentals | null;
  edgar: EdgarFacts | null;
  companyData: CompanyDataLatest | null;
  teamPrice: TeamPrice;
  benchmarkCloses: DatedClose[];
  benchmarkName: string;
}): StockAnalysis {
  const { ticker, fundamentals: f, edgar, companyData: cd, teamPrice: tp, benchmarkCloses, benchmarkName } = input;
  const notes: string[] = [];
  if (edgar) notes.push(...edgar.conceptNotes);

  // ---- A. Valutazione multi-metodo ----
  const yearEnd = new Map((f?.yearEndCloses ?? []).map((y) => [y.year, y.close]));
  const price = f?.price ?? null;

  // P/E: EPS EDGAR (US) oppure EPS da company_data per il solo P/E corrente.
  const edgarYears = edgar ? [...edgar.years].sort((a, b) => a.fy - b.fy) : [];
  const sanity = sanityNotes(edgarYears);
  const epsLatest =
    edgarYears.length > 0 ? edgarYears[edgarYears.length - 1].eps : null;
  const epsForPe = epsLatest ?? cd?.eps ?? null;
  const peHistory: { fy: number; pe: number }[] = edgarYears
    .filter((y) => y.eps != null && y.eps > 0 && yearEnd.has(y.fy))
    .map((y) => ({ fy: y.fy, pe: yearEnd.get(y.fy)! / (y.eps as number) }));
  const peMedian5y = median(peHistory.slice(-5).map((p) => p.pe));
  const peCurrent = price != null && epsForPe != null && epsForPe > 0 ? price / epsForPe : null;
  let peVote: Vote = 'n.d.';
  if (peCurrent != null && peMedian5y != null) {
    peVote = peCurrent < peMedian5y * 0.9 ? 'sconto' : peCurrent > peMedian5y * 1.1 ? 'premio' : 'in linea';
  }

  // Yield: DPS per anno solare (eventi Yahoo) / chiusura di fine anno.
  const dpsByYear = new Map<number, number>();
  for (const ev of f?.dividendEvents ?? []) {
    const y = Number(ev.date.slice(0, 4));
    dpsByYear.set(y, (dpsByYear.get(y) ?? 0) + ev.amount);
  }
  const currentYear = new Date().getFullYear();
  const yieldHistory: { year: number; yield: number }[] = [...dpsByYear.entries()]
    .filter(([y]) => y < currentYear && yearEnd.has(y))
    .map(([y, dps]) => ({ year: y, yield: dps / yearEnd.get(y)! }))
    .sort((a, b) => a.year - b.year)
    .slice(-5);
  const yieldAvg5y =
    yieldHistory.length >= 2
      ? yieldHistory.reduce((s, y) => s + y.yield, 0) / yieldHistory.length
      : null;
  const yieldCurrent = f?.dividendYield ?? null;
  let yieldVote: Vote = 'n.d.';
  if (yieldCurrent != null && yieldAvg5y != null && yieldAvg5y > 0) {
    yieldVote = yieldCurrent > yieldAvg5y * 1.1 ? 'sconto' : yieldCurrent < yieldAvg5y * 0.9 ? 'premio' : 'in linea';
  }

  const ddmUpside = tp.ddm != null && price != null && price > 0 ? tp.ddm / price - 1 : null;
  const ddmVote = voteFromUpside(ddmUpside);
  const teamUpside = tp.upside;
  const teamVote = voteFromUpside(teamUpside);

  const methods: ValuationMethod[] = [
    {
      label: 'P/E vs mediana 5 anni',
      value:
        peCurrent != null && peMedian5y != null
          ? `${peCurrent.toFixed(1)}x vs mediana ${peMedian5y.toFixed(1)}x`
          : peCurrent != null
            ? `${peCurrent.toFixed(1)}x (mediana 5 anni n.d.)`
            : 'n.d.',
      vote: peVote,
      upside: null,
      detail:
        edgarYears.length > 0
          ? 'P/E storico = prezzo fine anno / EPS (SEC EDGAR, 10-K); P/E corrente = prezzo / EPS ultimo anno.'
          : cd?.eps != null
            ? 'P/E corrente da EPS in dati compagnia (ultimo anno); P/E storico 5 anni n.d. senza bilancio EDGAR.'
            : 'EPS non disponibile: P/E n.d.',
    },
    {
      label: 'Rendimento dividendo vs media 5 anni',
      value:
        yieldCurrent != null && yieldAvg5y != null
          ? `${(yieldCurrent * 100).toFixed(2)}% vs media ${(yieldAvg5y * 100).toFixed(2)}%`
          : yieldCurrent != null
            ? `${(yieldCurrent * 100).toFixed(2)}% (media 5 anni n.d.)`
            : 'n.d.',
      vote: yieldVote,
      upside: null,
      detail: 'Yield di fine anno = DPS anno / prezzo fine anno (dividendi e chiusure Yahoo Finance).',
    },
    {
      label: 'DDM a due stadi',
      value: tp.ddm != null ? `${tp.ddm.toFixed(2)} (${ddmUpside != null ? `${ddmUpside >= 0 ? '+' : ''}${(ddmUpside * 100).toFixed(1)}%` : ''})` : 'n.d.',
      vote: ddmVote,
      upside: ddmUpside,
      detail: 'DDM esistente del team: crescita dividendi reali 4 anni (0–6%), poi 3%, richiesto 8%, dentro il range 52 settimane.',
    },
    {
      label: 'Prezzo obiettivo team',
      value: tp.composite != null ? `${tp.composite.toFixed(2)} (${teamUpside != null ? `${teamUpside >= 0 ? '+' : ''}${(teamUpside * 100).toFixed(1)}%` : ''})` : 'n.d.',
      vote: teamVote,
      upside: teamUpside,
      detail: 'Obiettivo team: consenso 50%, base scenari 35%, DDM 15% (voci disponibili rinormalizzate).',
    },
  ];
  const votes = methods.map((m) => m.vote).filter((v) => v !== 'n.d.');
  const count = (v: Vote) => votes.filter((x) => x === v).length;
  let verdict: Valuation['verdict'];
  if (votes.length === 0) verdict = 'n.d.';
  else if (count('sconto') >= 3) verdict = 'Sottovalutato';
  else if (count('premio') >= 3) verdict = 'Sopravvalutato';
  else if (count('in linea') >= 3) verdict = 'Equo';
  else verdict = 'Giudizio sospeso — metodi discordi';
  const valuation: Valuation = {
    peCurrent,
    peMedian5y,
    peHistory,
    yieldCurrent,
    yieldAvg5y,
    yieldHistory,
    ddm: tp.ddm,
    ddmUpside,
    teamTarget: tp.composite,
    teamUpside,
    methods,
    verdict,
    source: edgar ? 'SEC EDGAR (10-K) + Yahoo Finance' : 'Yahoo Finance + dati compagnia',
  };

  // ---- B. Qualità 5 anni ----
  const qualityYears: QualityYear[] = edgarYears.slice(-5).map((y) => {
    const extra = sanity.get(y.fy) ?? [];
    const suspicious = [...y.suspicious, ...extra];
    // Flag-only: l'anno sospetto resta incluso nei calcoli (mediane, CAGR)
    // con il valore reale; è solo marcato in `suspicious` (asterisco in
    // tabella + nota). Non si azzera più nulla.
    return {
      fy: y.fy,
      roe: y.netIncome != null && y.equity != null && y.equity !== 0 ? y.netIncome / y.equity : null,
      opMargin: y.operatingIncome != null && y.revenues != null && y.revenues !== 0 ? y.operatingIncome / y.revenues : null,
      revenues: y.revenues,
      eps: y.eps,
      ocf: y.ocf,
      capex: y.capex,
      fcf: y.fcf,
      debt: y.debt,
      debtFcf: y.debt != null && y.fcf != null && y.fcf > 0 ? y.debt / y.fcf : null,
      suspicious,
    };
  });
  for (const qy of qualityYears) {
    if (qy.suspicious.length > 0) notes.push(`Anno ${qy.fy} sospetto: ${qy.suspicious.join('; ')} — segnalato, non escluso dai calcoli.`);
  }
  const roeMedian = median(qualityYears.map((y) => y.roe).filter((v): v is number => v != null));
  const opMarginMedian = median(qualityYears.map((y) => y.opMargin).filter((v): v is number => v != null));
  const revSeries = qualityYears.filter((y) => y.revenues != null);
  const revenueCagr =
    revSeries.length >= 2
      ? cagr(revSeries[0].revenues as number, revSeries[revSeries.length - 1].revenues as number, revSeries[revSeries.length - 1].fy - revSeries[0].fy)
      : null;
  const epsSeries = qualityYears.filter((y) => y.eps != null && y.eps > 0);
  const epsCagr =
    epsSeries.length >= 2
      ? cagr(epsSeries[0].eps as number, epsSeries[epsSeries.length - 1].eps as number, epsSeries[epsSeries.length - 1].fy - epsSeries[0].fy)
      : null;
  const quality: Quality = {
    years: qualityYears,
    roeMedian,
    opMarginMedian,
    revenueCagr,
    epsCagr,
    source: edgar ? 'SEC EDGAR (10-K)' : 'Dati compagnia (bilancio o inserimento manuale)',
    manualLatest:
      edgar == null && cd != null && (cd.eps != null || cd.fcf != null || cd.totalDebt != null)
        ? { eps: cd.eps, fcf: cd.fcf, totalDebt: cd.totalDebt, sourceName: cd.sourceName, verifiedAt: cd.verifiedAt }
        : null,
  };

  // ---- C. Sicurezza del dividendo ----
  const latestEdgar = edgarYears.length > 0 ? edgarYears[edgarYears.length - 1] : null;
  const ttmDividend = f?.ttmDividend ?? 0;
  const payoutEps = ttmDividend > 0 && epsForPe != null && epsForPe > 0 ? ttmDividend / epsForPe : null;
  const payoutFcf =
    latestEdgar?.dividendsPaid != null && latestEdgar?.fcf != null && latestEdgar.fcf > 0
      ? latestEdgar.dividendsPaid / latestEdgar.fcf
      : null;
  const coverageFcf = payoutFcf != null && payoutFcf > 0 ? 1 / payoutFcf : null;
  // Tagli: somme annuali reali dei dividendi; solo anni solari completi.
  const cuts10y: number[] = [];
  const completeYears = [...dpsByYear.entries()]
    .filter(([y]) => y < currentYear)
    .sort(([a], [b]) => a - b)
    .slice(-11);
  for (let i = 1; i < completeYears.length; i++) {
    if (completeYears[i][1] < completeYears[i - 1][1]) cuts10y.push(completeYears[i][0]);
  }
  const dividendSafety: DividendSafety = {
    payoutEps,
    payoutFcf,
    coverageFcf,
    cuts10y,
    streakYears: f?.dividendStreakYears ?? 0,
    growth5y: f?.dividendGrowth5y ?? null,
    source:
      latestEdgar?.dividendsPaid != null
        ? 'SEC EDGAR (dividendi totali pagati) + Yahoo Finance'
        : 'Yahoo Finance (eventi dividendo) + dati compagnia per EPS',
  };

  // ---- D. Rischio ----
  const closes = f?.closes3y ?? [];
  const oneYearAgo = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const closes1y = closes.filter((c) => c.date >= oneYearAgo);
  const bench1y = benchmarkCloses.filter((c) => c.date >= oneYearAgo);
  const aligned1y = alignReturns(closes1y, bench1y);
  const aligned3y = alignReturns(closes, benchmarkCloses);
  const beta1y = beta(aligned1y.a, aligned1y.b);
  const beta3y = beta(aligned3y.a, aligned3y.b);
  const volatility1y = annualizedVolatility(dailyReturns(closes1y));
  const maxDrawdown1y = maxDrawdown(closes1y);
  const { ma50, ma200 } = movingAverages(closes);
  const risk: RiskMetrics = {
    beta1y,
    beta3y,
    volatility1y,
    maxDrawdown1y,
    ma50,
    ma200,
    priceVsMa50: price != null && ma50 != null ? (price >= ma50 ? 'sopra' : 'sotto') : 'n.d.',
    priceVsMa200: price != null && ma200 != null ? (price >= ma200 ? 'sopra' : 'sotto') : 'n.d.',
    cross: detectCross(closes),
    benchmarkName,
    source: `Yahoo Finance (chiusure giornaliere titolo vs ${benchmarkName})`,
  };

  return { ticker, valuation, quality, dividendSafety, risk, notes };
}

// ---- E. Analisi di portafoglio ----

export interface PortfolioHoldingInput {
  ticker: string;
  valueEur: number;
  beta1y: number | null;
  yield: number | null; // rendimento dividendo (frazione), null se n.d.
  annualDividendsEur: number;
  closes3y: DatedClose[];
}

export interface PortfolioAnalysis {
  weightedBeta: number | null;
  correlation: { a: string; b: string; value: number | null }[];
  topTicker: string | null;
  topWeight: number | null;
  hhi: number | null; // somma dei quadrati dei pesi in % (scala 0-10000)
  stress: {
    marketMove: number; // -0,20
    perHolding: { ticker: string; beta: number | null; impactPct: number | null; valueAfterEur: number | null }[];
    totalImpactPct: number | null;
    valueAfterEur: number | null;
    dividendsEur: number; // dividendi attesi invariati (stima)
  };
  dividendValueEur: number;
  dividendShare: number | null;
  growthValueEur: number;
  totalValueEur: number;
}

export function analyzePortfolio(holdings: PortfolioHoldingInput[]): PortfolioAnalysis {
  const totalValueEur = holdings.reduce((s, h) => s + h.valueEur, 0);
  const weight = (h: PortfolioHoldingInput) => (totalValueEur > 0 ? h.valueEur / totalValueEur : 0);

  // Beta ponderato per valore EUR (solo titoli con beta calcolabile).
  const withBeta = holdings.filter((h) => h.beta1y != null);
  const betaDen = withBeta.reduce((s, h) => s + h.valueEur, 0);
  const weightedBeta =
    betaDen > 0 ? withBeta.reduce((s, h) => s + (h.beta1y as number) * h.valueEur, 0) / betaDen : null;

  // Matrice di correlazione 1 anno (>= 200 giorni comuni, altrimenti null).
  const oneYearAgo = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const correlationPairs: PortfolioAnalysis['correlation'] = [];
  for (let i = 0; i < holdings.length; i++) {
    for (let j = i + 1; j < holdings.length; j++) {
      const a = holdings[i].closes3y.filter((c) => c.date >= oneYearAgo);
      const b = holdings[j].closes3y.filter((c) => c.date >= oneYearAgo);
      const aligned = alignReturns(a, b);
      correlationPairs.push({
        a: holdings[i].ticker,
        b: holdings[j].ticker,
        value: correlation(aligned.a, aligned.b),
      });
    }
  }

  // Concentrazione.
  const sorted = [...holdings].sort((a, b) => b.valueEur - a.valueEur);
  const top = sorted[0];
  const topWeight = top && totalValueEur > 0 ? weight(top) : null;
  const hhi =
    totalValueEur > 0
      ? holdings.reduce((s, h) => s + Math.pow(weight(h) * 100, 2), 0)
      : null;

  // Stress test -20% mercato (STIMA, etichettata come tale in pagina).
  const marketMove = -0.2;
  const perHolding = holdings.map((h) => {
    const impactPct = h.beta1y != null ? h.beta1y * marketMove : null;
    return {
      ticker: h.ticker,
      beta: h.beta1y,
      impactPct,
      valueAfterEur: impactPct != null ? h.valueEur * (1 + impactPct) : null,
    };
  });
  const stressedValue = perHolding.reduce((s, p) => s + (p.valueAfterEur ?? 0), 0);
  const unstressedPart = perHolding.filter((p) => p.valueAfterEur == null).reduce((s, p) => {
    const h = holdings.find((x) => x.ticker === p.ticker);
    return s + (h?.valueEur ?? 0);
  }, 0);
  const valueAfterEur = totalValueEur > 0 ? stressedValue + unstressedPart : null;
  const totalImpactPct =
    totalValueEur > 0 && valueAfterEur != null ? valueAfterEur / totalValueEur - 1 : null;
  const dividendsEur = holdings.reduce((s, h) => s + h.annualDividendsEur, 0);

  // Quota dividendi (yield > 0) vs growth.
  const dividendValueEur = holdings
    .filter((h) => h.yield != null && h.yield > 0)
    .reduce((s, h) => s + h.valueEur, 0);
  const dividendShare = totalValueEur > 0 ? dividendValueEur / totalValueEur : null;

  return {
    weightedBeta,
    correlation: correlationPairs,
    topTicker: top?.ticker ?? null,
    topWeight,
    hhi,
    stress: { marketMove, perHolding, totalImpactPct, valueAfterEur, dividendsEur },
    dividendValueEur,
    dividendShare,
    growthValueEur: totalValueEur - dividendValueEur,
    totalValueEur,
  };
}

// Riusa il prezzo obiettivo del team esistente per un holding (comodità per
// chi chiama analyzeStock senza averlo già calcolato).
export function teamPriceFor(input: Parameters<typeof computeTeamPrice>[0]): TeamPrice {
  return computeTeamPrice(input);
}
