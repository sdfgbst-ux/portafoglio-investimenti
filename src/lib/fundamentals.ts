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
  const series = timestamps.map((t: number, i: number) => ({ t, close: closes[i] })).filter((p: { t: number; close: number | null }) => typeof p.close === 'number');
  if (series.length === 0) return null;
  const lastClose = series[series.length - 1].close;
  const price = typeof meta.regularMarketPrice === 'number' && meta.regularMarketPrice > 0 ? meta.regularMarketPrice : lastClose;
  const closeAtOrBefore = (targetSec: number): number | null => {
    let found: number | null = null;
    for (const p of series) {
      if (p.t <= targetSec) found = p.close;
      else break;
    }
    return found;
  };
  const close1m = closeAtOrBefore(nowSec - 30 * 24 * 60 * 60);
  const close3m = closeAtOrBefore(nowSec - 90 * 24 * 60 * 60);
  const change1m = close1m != null && close1m > 0 ? price / close1m - 1 : null;
  const change3m = close3m != null && close3m > 0 ? price / close3m - 1 : null;
  const rawEvents = result.events?.div ?? {};
  const dividendEvents: { date: string; amount: number }[] = [];
  for (const key of Object.keys(rawEvents)) {
    const ev = rawEvents[key];
    if (ev && typeof ev.amount === 'number' && typeof ev.date === 'number' && ev.date >= elevenYearsAgoSec && ev.date <= nowSec) {
      dividendEvents.push({ date: new Date(ev.date * 1000).toISOString().slice(0, 10), amount: ev.amount });
    }
  }
  dividendEvents.sort((a, b) => a.date.localeCompare(b.date));
  let ttmDividend = 0;
  for (const e of dividendEvents) {
    const sec = Math.floor(new Date(e.date + 'T00:00:00Z').getTime() / 1000);
    if (sec >= yearAgoSec) ttmDividend += e.amount;
  }
  const byYear = new Map<number, number>();
  for (const e of dividendEvents) {
    const y = Number(e.date.slice(0, 4));
    byYear.set(y, (byYear.get(y) ?? 0) + e.amount);
  }
  let dividendGrowth5y: number | null = null;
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
    name: typeof meta.longName === 'string' && meta.longName ? meta.longName : typeof meta.shortName === 'string' && meta.shortName ? meta.shortName : symbol,
    currency: typeof meta.currency === 'string' && meta.currency ? meta.currency : 'EUR',
    price,
    change1m,
    change3m,
    low52: typeof meta.fiftyTwoWeekLow === 'number' ? meta.fiftyTwoWeekLow : null,
    high52: typeof meta.fiftyTwoWeekHigh === 'number' ? meta.fiftyTwoWeekHigh : null,
    ttmDividend,
    dividendYield: ttmDividend > 0 && price > 0 ? ttmDividend / price : null,
    dividendGrowth5y,
    dividendStreakYears,
    dividendEvents,
  };
}
