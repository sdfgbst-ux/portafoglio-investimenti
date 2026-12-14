import { NextResponse } from 'next/server';
import { createClient, createAdminClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

async function authorized(req: Request) {
  const auth = req.headers.get('authorization');
  const secret = new URL(req.url).searchParams.get('secret');
  if (auth === `Bearer ${process.env.CRON_SECRET}` || (process.env.CRON_SECRET && secret === process.env.CRON_SECRET)) return true;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return !!user;
}

async function fetchYahooSeries(symbol: string) {
  for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
    try {
      const res = await fetch(`https://${host}/v8/finance/chart/${symbol.toLowerCase()}?range=3mo&interval=1d`, { headers: { 'User-Agent': 'Mozilla/5.0' }, cache: 'no-store' });
      if (!res.ok) continue;
      const json = await res.json();
      const result = json?.chart?.result?.[0];
      const timestamps: number[] = result?.timestamp ?? [];
      const closes: (number | null)[] = result?.indicators?.quote?.[0]?.close ?? [];
      if (timestamps.length && closes.length) return { timestamps, closes };
    } catch { /* prova il fallback */ }
  }
  return null;
}

export async function GET(req: Request) {
  if (!(await authorized(req))) return NextResponse.json({ ok: false, error: 'Non autorizzato' }, { status: 401 });
  const errors: string[] = [];
  const admin = createAdminClient();
  const today = new Date();
  const end = today.toISOString().slice(0, 10);
  const startDate = new Date(today);
  startDate.setDate(startDate.getDate() - 90);
  const start = startDate.toISOString().slice(0, 10);

  // Cambi storici reali EUR -> USD/GBP/CHF da Frankfurter (BCE). rate = 1 / rate_EUR.
  const fxByDate: Record<string, Record<string, number>> = {};
  try {
    const fxRes = await fetch(`https://api.frankfurter.app/${start}..${end}?from=EUR&to=USD,GBP,CHF`, { cache: 'no-store' });
    if (fxRes.ok) {
      const fxJson = await fxRes.json();
      for (const [date, rates] of Object.entries(fxJson?.rates ?? {}) as [string, Record<string, number>][]) {
        fxByDate[date] = {};
        for (const [cur, rate] of Object.entries(rates)) if (rate) fxByDate[date][cur] = 1 / rate;
      }
    } else errors.push(`Frankfurter HTTP ${fxRes.status}`);
  } catch (e) { errors.push(`Frankfurter: ${e instanceof Error ? e.message : 'errore'}`); }

  // Ultimo cambio noto da fx_rates come fallback per i giorni senza cambio.
  const lastKnownFx: Record<string, number> = {};
  const { data: fxRows } = await admin.from('fx_rates').select('base_currency, rate, as_of').order('as_of', { ascending: false });
  for (const row of fxRows ?? []) if (row.base_currency && !(row.base_currency in lastKnownFx)) lastKnownFx[row.base_currency] = Number(row.rate);
  const fxDates = Object.keys(fxByDate).sort();
  function fxFor(currency: string, date: string): number | null {
    if (currency === 'EUR') return 1;
    if (fxByDate[date]?.[currency]) return fxByDate[date][currency];
    let prev: string | null = null;
    for (const d of fxDates) { if (d <= date) prev = d; else break; }
    if (prev && fxByDate[prev]?.[currency]) return fxByDate[prev][currency];
    return lastKnownFx[currency] ?? null;
  }

  const { data: holdings, error: holdingsError } = await admin.from('holdings').select('user_id, ticker, quantity, average_price, currency');
  if (holdingsError) return NextResponse.json({ ok: false, snapshots_created: 0, days: 0, errors: [holdingsError.message] }, { status: 500 });
  if (!holdings?.length) return NextResponse.json({ ok: true, snapshots_created: 0, days: 0, errors });

  const byUser = new Map<string, typeof holdings>();
  for (const h of holdings) { const list = byUser.get(h.user_id) ?? []; list.push(h); byUser.set(h.user_id, list); }
  const tickers = [...new Set(holdings.map((h) => String(h.ticker)))];
  const seriesByTicker = new Map<string, Map<string, number>>();
  for (const ticker of tickers) {
    const series = await fetchYahooSeries(ticker);
    if (!series) { errors.push(`Yahoo: nessuna serie per ${ticker}`); continue; }
    const map = new Map<string, number>();
    series.timestamps.forEach((ts, i) => { const close = series.closes[i]; if (typeof close === 'number' && Number.isFinite(close)) map.set(new Date(ts * 1000).toISOString().slice(0, 10), close); });
    seriesByTicker.set(ticker, map);
  }

  const rows: { user_id: string; snapshot_date: string; total_value_eur: number; total_return_pct: number }[] = [];
  const allDays = new Set<string>();
  for (const [userId, userHoldings] of byUser) {
    const userTickers = [...new Set(userHoldings.map((h) => String(h.ticker)))];
    if (userTickers.some((t) => !seriesByTicker.has(t))) continue;
    let common: string[] | null = null;
    for (const t of userTickers) { const dates = [...(seriesByTicker.get(t)?.keys() ?? [])].sort(); common = common === null ? dates : common.filter((d) => seriesByTicker.get(t)?.has(d)); }
    const days = (common ?? []).slice(-60);
    for (const date of days) {
      let totalValue = 0;
      let totalCost = 0;
      let missingFx = false;
      for (const h of userHoldings) {
        const close = seriesByTicker.get(String(h.ticker))?.get(date);
        const fx = fxFor(h.currency ?? 'EUR', date);
        if (close === undefined || fx === null) { missingFx = true; break; }
        totalValue += Number(h.quantity) * close * fx;
        totalCost += Number(h.quantity) * Number(h.average_price) * fx;
      }
      if (missingFx) continue;
      allDays.add(date);
      rows.push({ user_id: userId, snapshot_date: date, total_value_eur: Math.round(totalValue * 100) / 100, total_return_pct: totalCost > 0 ? Math.round(((totalValue - totalCost) / totalCost) * 100 * 100) / 100 : 0 });
    }
  }

  let snapshotsCreated = 0;
  if (rows.length) {
    const { data: existing } = await admin.from('snapshots').select('user_id, snapshot_date').gte('snapshot_date', rows.map((r) => r.snapshot_date).sort()[0]);
    const existingKeys = new Set((existing ?? []).map((r) => `${r.user_id}|${r.snapshot_date}`));
    snapshotsCreated = rows.filter((r) => !existingKeys.has(`${r.user_id}|${r.snapshot_date}`)).length;
    const { error: upsertError } = await admin.from('snapshots').upsert(rows, { onConflict: 'user_id,snapshot_date', ignoreDuplicates: true });
    if (upsertError) return NextResponse.json({ ok: false, snapshots_created: 0, days: allDays.size, errors: [...errors, upsertError.message] }, { status: 500 });
  }
  return NextResponse.json({ ok: true, snapshots_created: snapshotsCreated, days: allDays.size, errors });
}
