// Track record del metodo — backtest a 5 anni (Fase 2, punto 6).
// Ricostruisce il punteggio di qualità del dividendo come sarebbe stato
// il 31 dicembre 2021 e misura il rendimento totale (prezzo + dividendi
// reinvestiti) dei 5 anni successivi, fino a oggi.
// Regole di onestà (stesse del resto dell'app):
// - solo dati reali: prezzi e dividendi da Yahoo Finance (serie storiche),
//   EPS/debito/FCF FY2021 da SEC EDGAR (solo titoli USA);
// - il giudizio del team di allora NON è ricostruito: il target di
//   consenso di dicembre 2021 non è disponibile gratis da nessuna fonte
//   verificabile, quindi la classifica usa il solo punteggio di qualità;
// - i punteggi di allora sono ricostruiti con i dati disponibili oggi:
//   i bilanci FY2021 (10-K) sono stati depositati nel 2022, quindi a
//   dicembre 2021 non erano ancora noti — è un limite dichiarato, non
//   nascosto (vedi caveat nella pagina);
// - i titoli UE non hanno EDGAR: payout e debito/FCF sono n.d. e il
//   punteggio è rinormalizzato sulle componenti disponibili, come nel
//   metodo attuale (vedi dividend-quality.ts);
// - i rendimenti sono nella valuta di quotazione (USD per gli USA, EUR
//   per l'Europa): non convertiti in euro, perché il cambio storico
//   giornaliero non è disponibile gratis in modo affidabile;
// - il benchmark Euro Stoxx 50 è un indice di prezzo: i dividendi NON
//   sono inclusi, quindi il suo rendimento è sottostimato rispetto ai
//   titoli (confronto prudente, dichiarato).
// La pagina /backtest non tocca la home: è una route dedicata, con cache
// in memoria (24 ore) così le visite ripetute non rifanno le chiamate.

import { computeDividendQuality, type DividendQuality } from './dividend-quality';
import { fetchEdgarFacts } from './edgar';

export const BACKTEST_AS_OF_DATE = '2021-12-31';
export const BACKTEST_AS_OF_YEAR = 2021;
// Finestra di fetch Yahoo: dal 2011 (servono 5 anni completi di dividendi
// prima del 2021 per crescita e streak) fino a oggi.
export const BACKTEST_FETCH_START = '2011-01-01';

export interface BacktestUniverseEntry {
  ticker: string;
  name: string;
  region: 'USA' | 'UE';
  edgar: boolean;
}

// Universo: i titoli dei report del team e del portafoglio di prova con
// storia sufficiente a dicembre 2021 (quotati e con dividendi da almeno
// il 2017). Niente allargamenti: con 9 titoli il campione è già piccolo
// e va detto, non nascosto.
export const BACKTEST_UNIVERSE: BacktestUniverseEntry[] = [
  { ticker: 'PG', name: 'Procter & Gamble', region: 'USA', edgar: true },
  { ticker: 'V', name: 'Visa', region: 'USA', edgar: true },
  { ticker: 'JPM', name: 'JPMorgan Chase', region: 'USA', edgar: true },
  { ticker: 'ASML.AS', name: 'ASML', region: 'UE', edgar: false },
  { ticker: 'MSFT', name: 'Microsoft', region: 'USA', edgar: true },
  { ticker: 'KO', name: 'Coca-Cola', region: 'USA', edgar: true },
  { ticker: 'ENEL.MI', name: 'Enel', region: 'UE', edgar: false },
  { ticker: 'ALV.DE', name: 'Allianz', region: 'UE', edgar: false },
  { ticker: 'G.MI', name: 'Generali', region: 'UE', edgar: false },
];

export const BACKTEST_BENCHMARK = { ticker: '^STOXX50E', name: 'Euro Stoxx 50' };

// ---------------------------------------------------------------------------
// Serie storiche Yahoo (stesso endpoint di fundamentals.ts, con finestra
// esplicita: period1/period2 invece di "ultimi 11 anni").
// ---------------------------------------------------------------------------

export interface HistoricalSeries {
  symbol: string;
  name: string;
  currency: string;
  closes: { date: string; close: number }[];
  dividends: { date: string; amount: number }[];
}

const YAHOO_UA = { 'User-Agent': 'Mozilla/5.0' };

async function fetchYahooOnce(symbol: string, period1: number, period2: number): Promise<HistoricalSeries | null> {
  const url = (host: string) =>
    `https://${host}/v8/finance/chart/${encodeURIComponent(symbol.toLowerCase())}?period1=${period1}&period2=${period2}&interval=1d&events=div`;
  let json: any = null;
  for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
    try {
      const res = await fetch(url(host), { headers: YAHOO_UA, cache: 'no-store' });
      if (!res.ok) continue;
      json = await res.json();
      if (json?.chart?.result?.[0]) break;
      json = null;
    } catch {
      json = null;
    }
  }
  const result = json?.chart?.result?.[0];
  if (!result) return null;
  const meta = result.meta ?? {};
  const timestamps: number[] = result.timestamp ?? [];
  const closesRaw: (number | null)[] = result.indicators?.quote?.[0]?.close ?? [];
  const closes: { date: string; close: number }[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const c = closesRaw[i];
    if (typeof c === 'number' && c > 0) {
      closes.push({ date: new Date(timestamps[i] * 1000).toISOString().slice(0, 10), close: c });
    }
  }
  if (closes.length === 0) return null;
  const dividends: { date: string; amount: number }[] = [];
  for (const ev of Object.values(result.events?.dividends ?? {}) as any[]) {
    if (ev && typeof ev.amount === 'number' && typeof ev.date === 'number') {
      dividends.push({ date: new Date(ev.date * 1000).toISOString().slice(0, 10), amount: ev.amount });
    }
  }
  dividends.sort((a, b) => a.date.localeCompare(b.date));
  return {
    symbol: symbol.toUpperCase(),
    name: meta.longName || meta.shortName || symbol.toUpperCase(),
    currency: meta.currency || '',
    closes,
    dividends,
  };
}

async function fetchYahooWithRetry(symbol: string, period1: number, period2: number): Promise<HistoricalSeries | null> {
  const first = await fetchYahooOnce(symbol, period1, period2);
  if (first) return first;
  await new Promise((r) => setTimeout(r, 1500));
  return fetchYahooOnce(symbol, period1, period2);
}

// ---------------------------------------------------------------------------
// Funzioni pure: dividendi storici, crescita, streak, rendimento totale.
// ---------------------------------------------------------------------------

export function annualDividends(dividends: { date: string; amount: number }[]): Map<number, number> {
  const byYear = new Map<number, number>();
  for (const ev of dividends) {
    const y = Number(ev.date.slice(0, 4));
    byYear.set(y, (byYear.get(y) ?? 0) + ev.amount);
  }
  return byYear;
}

// Crescita dei dividendi a 5 anni "di allora": CAGR tra i 5 anni solari
// completi che finiscono in asOfYear (es. 2017-2021). Stessa regola del
// metodo attuale (fundamentals.ts). Null se manca un anno.
export function dividendGrowth5yAsOf(
  dividends: { date: string; amount: number }[],
  asOfYear: number,
): number | null {
  const byYear = annualDividends(dividends);
  const years: [number, number][] = [];
  for (let y = asOfYear - 4; y <= asOfYear; y++) {
    const v = byYear.get(y);
    if (v === undefined) return null;
    years.push([y, v]);
  }
  const first = years[0][1];
  const last = years[4][1];
  if (first <= 0 || last <= 0) return null;
  return Math.pow(last / first, 1 / 4) - 1;
}

// Anni consecutivi di crescita del dividendo fino ad asOfYear (max 10,
// come il metodo attuale): si conta a ritroso finché l'anno supera il
// precedente; un anno piatto o in calo interrompe la serie.
export function dividendStreakAsOf(
  dividends: { date: string; amount: number }[],
  asOfYear: number,
): number {
  const byYear = annualDividends(dividends);
  const years = [...byYear.entries()]
    .filter(([y]) => y <= asOfYear)
    .sort(([a], [b]) => a - b);
  let streak = 0;
  for (let i = years.length - 1; i >= 1 && streak < 10; i--) {
    if (years[i][1] > years[i - 1][1]) streak++;
    else break;
  }
  return streak;
}

// Dividendo dei 12 mesi precedenti asOfDate (es. 2021-12-31 -> anno 2021).
export function ttmDividendAsOf(
  dividends: { date: string; amount: number }[],
  asOfDate: string,
): number {
  const start = new Date(asOfDate + 'T00:00:00Z').getTime() - 365 * 24 * 60 * 60 * 1000;
  let sum = 0;
  for (const ev of dividends) {
    const t = new Date(ev.date + 'T00:00:00Z').getTime();
    if (t > start && t <= new Date(asOfDate + 'T00:00:00Z').getTime()) sum += ev.amount;
  }
  return sum;
}

// Ultima chiusura disponibile entro una data (inclusa).
export function closeAtOrBefore(
  closes: { date: string; close: number }[],
  date: string,
): number | null {
  let found: number | null = null;
  for (const p of closes) {
    if (p.date <= date) found = p.close;
    else break;
  }
  return found;
}

export interface TotalReturn {
  // Rendimento totale con dividendi reinvestiti alla chiusura del giorno
  // di stacco (senza tasse né commissioni): 1 azione a startDate diventa
  // `shares` azioni a endDate.
  totalReturn: number;
  priceReturn: number;
  startClose: number;
  endClose: number;
  dividendsReinvested: number;
}

// Rendimento totale tra startDate ed endDate, dividendi reinvestiti.
// Null se manca la chiusura di partenza o di arrivo.
export function totalReturnReinvested(
  closes: { date: string; close: number }[],
  dividends: { date: string; amount: number }[],
  startDate: string,
  endDate: string,
): TotalReturn | null {
  const startClose = closeAtOrBefore(closes, startDate);
  const endClose = closeAtOrBefore(closes, endDate);
  if (startClose === null || endClose === null || startClose <= 0) return null;
  let shares = 1;
  let dividendsReinvested = 0;
  for (const ev of dividends) {
    if (ev.date <= startDate || ev.date > endDate) continue;
    const price = closeAtOrBefore(closes, ev.date);
    if (price === null || price <= 0) continue;
    shares += (ev.amount * shares) / price;
    dividendsReinvested += ev.amount;
  }
  const endValue = shares * endClose;
  return {
    totalReturn: endValue / startClose - 1,
    priceReturn: endClose / startClose - 1,
    startClose,
    endClose,
    dividendsReinvested,
  };
}

// ---------------------------------------------------------------------------
// Classifica storica: punteggio qualità al 31 dic 2021.
// ---------------------------------------------------------------------------

export interface HistoricalQuality {
  quality: DividendQuality;
  componentsAvailable: number;
  dividendGrowth5y: number | null;
  dividendStreakYears: number;
  ttmDividend: number;
  eps: number | null;
  debtToFcf: number | null;
}

export function qualityAsOf(
  dividends: { date: string; amount: number }[],
  edgarYear2021: { eps: number | null; fcf: number | null; debt: number | null } | null,
): HistoricalQuality {
  const growth = dividendGrowth5yAsOf(dividends, BACKTEST_AS_OF_YEAR);
  const streak = dividendStreakAsOf(dividends, BACKTEST_AS_OF_YEAR);
  const ttm = ttmDividendAsOf(dividends, BACKTEST_AS_OF_DATE);
  const eps = edgarYear2021?.eps ?? null;
  const fcf = edgarYear2021?.fcf ?? null;
  const debt = edgarYear2021?.debt ?? null;
  const quality = computeDividendQuality({
    dividendGrowth5y: growth,
    dividendStreakYears: streak,
    ttmDividend: ttm,
    eps,
    totalDebt: debt,
    fcf,
  });
  const componentsAvailable = quality.components.filter((c) => c.points !== null).length;
  return {
    quality,
    componentsAvailable,
    dividendGrowth5y: growth,
    dividendStreakYears: streak,
    ttmDividend: ttm,
    eps,
    debtToFcf: debt !== null && fcf !== null && fcf > 0 ? debt / fcf : null,
  };
}

// ---------------------------------------------------------------------------
// Esecuzione del backtest.
// ---------------------------------------------------------------------------

export interface BacktestRow {
  ticker: string;
  name: string;
  region: 'USA' | 'UE';
  currency: string;
  quality: HistoricalQuality | null;
  totalReturn: TotalReturn | null;
  error: string | null;
}

export interface BacktestResult {
  asOfDate: string;
  endDate: string;
  rows: BacktestRow[];
  benchmark: { ticker: string; name: string; totalReturn: TotalReturn | null; error: string | null };
  top3Avg: number | null;
  bottom3Avg: number | null;
  top3Tickers: string[];
  bottom3Tickers: string[];
  warnings: string[];
  computedAt: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchEdgar2021(ticker: string): Promise<{ eps: number | null; fcf: number | null; debt: number | null } | null> {
  // Anni fiscali estesi (10): per PG e MSFT l'ultimo FY è il 2026, quindi
  // con i 5 anni standard il FY2021 non ci sarebbe. Retry: la SEC a
  // volte risponde 403 per eccesso di richieste.
  for (let attempt = 0; attempt < 2; attempt++) {
    const facts = await fetchEdgarFacts(ticker, 10);
    if (facts) {
      const y = facts.years.find((yy) => yy.fy === BACKTEST_AS_OF_YEAR);
      if (y) return { eps: y.eps, fcf: y.fcf, debt: y.debt };
      return null;
    }
    await sleep(1000);
  }
  return null;
}

async function computeBacktest(): Promise<BacktestResult> {
  const endDate = new Date().toISOString().slice(0, 10);
  const period1 = Math.floor(new Date(BACKTEST_FETCH_START + 'T00:00:00Z').getTime() / 1000);
  const period2 = Math.floor(Date.now() / 1000);
  const warnings: string[] = [];

  // Yahoo ed EDGAR in parallelo tra loro (due batch indipendenti): a
  // freddo il costo è il più lento dei due (~5 s, i companyfacts SEC
  // sono JSON di alcuni MB), poi la cache di 24 ore rende istantanee le
  // visite successive.
  const symbols = [...BACKTEST_UNIVERSE.map((u) => u.ticker), BACKTEST_BENCHMARK.ticker];
  const yahooPromise = Promise.all(symbols.map((s) => fetchYahooWithRetry(s, period1, period2)));
  const edgarTickers = BACKTEST_UNIVERSE.filter((x) => x.edgar).map((x) => x.ticker);
  const edgarPromise = Promise.all(edgarTickers.map((t) => fetchEdgar2021(t)));
  const [seriesList, edgarResults] = await Promise.all([yahooPromise, edgarPromise]);
  const seriesByTicker = new Map<string, HistoricalSeries>();
  for (const s of seriesList) if (s) seriesByTicker.set(s.symbol, s);
  const edgarByTicker = new Map<string, { eps: number | null; fcf: number | null; debt: number | null } | null>();
  edgarTickers.forEach((t, i) => edgarByTicker.set(t, edgarResults[i]));

  const rows: BacktestRow[] = BACKTEST_UNIVERSE.map((u) => {
    const series = seriesByTicker.get(u.ticker);
    if (!series) {
      return { ticker: u.ticker, name: u.name, region: u.region, currency: '', quality: null, totalReturn: null, error: 'Dati storici Yahoo non disponibili' };
    }
    const edgarYear = u.edgar ? edgarByTicker.get(u.ticker) ?? null : null;
    if (u.edgar && edgarYear === null) {
      warnings.push(
        `${u.ticker}: dati EDGAR FY2021 non disponibili (EPS non taggato o SEC non raggiungibile) — payout e debito/FCF n.d., punteggio sulle sole componenti dividendo.`,
      );
    }
    if (u.ticker === 'JPM' && edgarYear && edgarYear.fcf === null) {
      warnings.push('JPMorgan: banca — capex e debito non riportati come per le industriali in EDGAR, quindi debito/FCF n.d.');
    }
    const quality = qualityAsOf(series.dividends, edgarYear);
    const totalReturn = totalReturnReinvested(series.closes, series.dividends, BACKTEST_AS_OF_DATE, endDate);
    return {
      ticker: u.ticker,
      name: series.name || u.name,
      region: u.region,
      currency: series.currency,
      quality,
      totalReturn,
      error: totalReturn === null ? 'Rendimento non calcolabile (manca una chiusura)' : null,
    };
  });

  const benchSeries = seriesByTicker.get(BACKTEST_BENCHMARK.ticker);
  const benchmark = {
    ticker: BACKTEST_BENCHMARK.ticker,
    name: BACKTEST_BENCHMARK.name,
    totalReturn: benchSeries ? totalReturnReinvested(benchSeries.closes, benchSeries.dividends, BACKTEST_AS_OF_DATE, endDate) : null,
    error: benchSeries ? null : 'Dati storici Yahoo non disponibili',
  };

  // Migliori 3 / peggiori 3 per punteggio di allora; a parità di punteggio
  // vale l'ordine alfabetico del ticker (regola dichiarata in pagina).
  const ranked = rows
    .filter((r) => r.quality?.quality.score !== null && r.totalReturn !== null)
    .sort((a, b) => {
      const sa = a.quality?.quality.score ?? -1;
      const sb = b.quality?.quality.score ?? -1;
      return sb - sa || a.ticker.localeCompare(b.ticker);
    });
  const avg = (list: BacktestRow[]): number | null =>
    list.length === 0 ? null : list.reduce((s, r) => s + (r.totalReturn?.totalReturn ?? 0), 0) / list.length;
  const top3 = ranked.slice(0, 3);
  const bottom3 = ranked.slice(-3);
  return {
    asOfDate: BACKTEST_AS_OF_DATE,
    endDate,
    rows,
    benchmark,
    top3Avg: avg(top3),
    bottom3Avg: avg(bottom3),
    top3Tickers: top3.map((r) => r.ticker),
    bottom3Tickers: bottom3.map((r) => r.ticker),
    warnings,
    computedAt: new Date().toISOString(),
  };
}

// Cache in memoria (24 ore): il backtest è storico, i numeri cambiano
// solo con la chiusura di oggi; le visite ripetute non rifanno le
// chiamate a Yahoo e SEC.
let cache: { at: number; result: BacktestResult } | null = null;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export async function runBacktest(): Promise<BacktestResult> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.result;
  const result = await computeBacktest();
  cache = { at: Date.now(), result };
  return result;
}
