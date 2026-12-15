// Fondamentali chiave da Yahoo Finance (endpoint chart v8, senza autenticazione).
// - Prezzo, minimo/massimo 52 settimane: da chart meta.
// - Variazione 1 mese / 3 mesi: chiusure reali (ultima disponibile <= data obiettivo).
// - Dividendo 12 mesi e rendimento: somma degli eventi dividendo reali degli
//   ultimi 365 giorni / prezzo attuale.
// - dividendEvents: tutti gli eventi dividendo reali degli ultimi 11 anni
//   (servono al metodo del team per la crescita dei dividendi, al calendario
//   dividendi stimato e alla serie di crescita consecutiva). Il DDM usa solo
//   gli ultimi 4 anni (filtro in team-pricing.ts) così la finestra più lunga
//   non cambia il metodo.
// - dividendGrowth5y: crescita annua composta (CAGR) dei dividendi tra i
//   5 anni solari completi più recenti; null se non ci sono 5 anni completi
//   o il primo anno è zero. È la metrica della crescita dei dividendi.
// FCF, EPS, debito e target consenso non sono qui perche' Yahoo li blocca senza
// autenticazione: restano in company_data (bilancio o inserimento manuale).

export interface Fundamentals {
  symbol: string;
  name: string;
  currency: string;
  price: number;
  change1m: number | null;
  change3m: number | null;
  low52: number | null;
  high52: number | null;
  ttmDividend: number;
  dividendYield: number | null;
  dividendGrowth5y: number | null;
  dividendStreakYears: number;
  dividendEvents: { date: string; amount: number }[];
  // Chiusure giornaliere degli ultimi 3 anni (data ISO, close): riusano la
  // stessa fetch Yahoo a 11 anni qui sopra, senza richieste aggiuntive.
  // Servono al calcolo del rischio (beta, volatilità, drawdown, medie mobili)
  // in src/lib/risk.ts. I rendimenti giornalieri si derivano da queste.
  closes3y: { date: string; close: number }[];
  // Ultima chiusura di ogni anno solare presente nella serie (max 11 anni):
  // serve al P/E storico e allo yield storico di fine anno in
  // src/lib/stock-analysis.ts. Anche queste riusano la stessa fetch.
  yearEndCloses: { year: number; close: number }[];
  // Ultime 30 chiusure giornaliere reali (per la sparkline in Posizioni).
  // Vuoto se Yahoo non restituisce chiusure: mai inventato.
  closes30: { date: string; close: number }[];
}

const UA = { 'User-Agent': 'Mozilla/5.0' };

export async function fetchFundamentals(symbolRaw: string): Promise<Fundamentals | null> {
  const symbol = symbolRaw.trim().toUpperCase();
  if (!symbol) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  const yearAgoSec = nowSec - 365 * 24 * 60 * 60;
  const elevenYearsAgoSec = nowSec - 11 * 365 * 24 * 60 * 60;
  const url = (host: string) => `https://${host}/v8/finance/chart/${symbol.toLowerCase()}?period1=${elevenYearsAgoSec}&period2=${nowSec}&interval=1d&events=div`;
  let json: any = null;
  for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
    try {
      const res = await fetch(url(host), { headers: UA, cache: 'no-store' });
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
  const closes: (number | null)[] = result.indicators?.quote?.[0]?.close ?? [];
  const series = timestamps.map((t: number, i: number) => ({ t, close: closes[i] })).filter((p: { t: number; close: number | null }) => typeof p.close === 'number' && p.close > 0) as { t: number; close: number }[];
  if (series.length === 0) return null;
  // Chiusure degli ultimi 3 anni, dalla stessa serie (nessun fetch in più).
  const threeYearsAgoSec = nowSec - 3 * 365 * 24 * 60 * 60;
  const closes3y = series
    .filter((p) => p.t >= threeYearsAgoSec)
    .map((p) => ({ date: new Date(p.t * 1000).toISOString().slice(0, 10), close: p.close }));
  // Ultima chiusura per anno solare (per P/E e yield storici di fine anno).
  const yearEndByYear = new Map<number, number>();
  for (const p of series) {
    yearEndByYear.set(new Date(p.t * 1000).getUTCFullYear(), p.close);
  }
  const yearEndCloses = [...yearEndByYear.entries()]
    .map(([year, close]) => ({ year, close }))
    .sort((a, b) => a.year - b.year);
  const lastClose = series[series.length - 1].close;
  const price = typeof meta.regularMarketPrice === 'number' && meta.regularMarketPrice > 0 ? meta.regularMarketPrice : lastClose;
  const closeAtOrBefore = (targetSec: number): number | null => {
    let found: number | null = null;
    for (const p of series) { if (p.t <= targetSec) found = p.close; else break; }
    return found;
  };
  const close30 = closeAtOrBefore(nowSec - 30 * 24 * 60 * 60);
  const close90 = closeAtOrBefore(nowSec - 90 * 24 * 60 * 60);
  const dividends = result.events?.dividends ?? {};
  const dividendEvents: { date: string; amount: number }[] = [];
  let ttmDividend = 0;
  for (const ev of Object.values(dividends) as any[]) {
    if (ev && typeof ev.amount === 'number' && typeof ev.date === 'number' && ev.date >= elevenYearsAgoSec && ev.date <= nowSec) {
      const d = new Date(ev.date * 1000).toISOString().slice(0, 10);
      dividendEvents.push({ date: d, amount: ev.amount });
      if (ev.date >= yearAgoSec) ttmDividend += ev.amount;
    }
  }
  dividendEvents.sort((a, b) => a.date.localeCompare(b.date));
  // Crescita dei dividendi a 5 anni: solo anni solari completi.
  let dividendGrowth5y: number | null = null;
  const currentYear = new Date().getFullYear();
  const byYear = new Map<number, number>();
  for (const ev of dividendEvents) {
    const y = Number(ev.date.slice(0, 4));
    if (y < currentYear) byYear.set(y, (byYear.get(y) ?? 0) + ev.amount);
  }
  const completeYears = [...byYear.entries()].sort(([a], [b]) => a - b).slice(-5);
  if (completeYears.length === 5) {
    const first = completeYears[0][1];
    const last = completeYears[4][1];
    if (first > 0 && last > 0) dividendGrowth5y = Math.pow(last / first, 1 / 4) - 1;
  }
  // Anni consecutivi di crescita del dividendo: aumenti annuali consecutivi
  // fino all'ultimo anno solare completo (dati reali verificati, max 10).
  let dividendStreakYears = 0;
  const allCompleteYears = [...byYear.entries()].sort(([a], [b]) => a - b);
  for (let i = allCompleteYears.length - 1; i >= 1; i--) {
    if (allCompleteYears[i][1] > allCompleteYears[i - 1][1]) dividendStreakYears++;
    else break;
  }
  return {
    symbol,
    name: meta.longName || meta.shortName || symbol,
    currency: meta.currency || '',
    price,
    change1m: close30 ? price / close30 - 1 : null,
    change3m: close90 ? price / close90 - 1 : null,
    low52: typeof meta.fiftyTwoWeekLow === 'number' ? meta.fiftyTwoWeekLow : null,
    high52: typeof meta.fiftyTwoWeekHigh === 'number' ? meta.fiftyTwoWeekHigh : null,
    ttmDividend,
    dividendYield: price > 0 ? ttmDividend / price : null,
    dividendGrowth5y,
    dividendStreakYears,
    dividendEvents,
    closes3y,
    yearEndCloses,
    closes30: series.slice(-30).map((p) => ({ date: new Date(p.t * 1000).toISOString().slice(0, 10), close: p.close })),
  };
}
