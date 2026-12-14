// Fondamentali chiave da Yahoo Finance (endpoint chart v8, senza autenticazione).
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
}

const UA = { 'User-Agent': 'Mozilla/5.0' };

export async function fetchFundamentals(symbolRaw: string): Promise<Fundamentals | null> {
  const symbol = symbolRaw.trim().toUpperCase();
  if (!symbol) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  const yearAgoSec = nowSec - 365 * 24 * 60 * 60;
  const url = (host: string) => `https://${host}/v8/finance/chart/${symbol.toLowerCase()}?period1=${yearAgoSec}&period2=${nowSec}&interval=1d&events=div`;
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
  let ttmDividend = 0;
  for (const ev of Object.values(dividends) as any[]) {
    if (ev && typeof ev.amount === 'number' && typeof ev.date === 'number' && ev.date >= yearAgoSec && ev.date <= nowSec) ttmDividend += ev.amount;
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
  };
}
