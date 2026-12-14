import { NextResponse } from 'next/server';
import { createClient, createAdminClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

// Aggiornamento giornaliero prezzi + cambi + snapshot (Vercel Cron, vedi vercel.json).
// Prezzi: Yahoo Finance chart API (query1, fallback query2), simbolo in minuscolo.
// Cambi: Frankfurter (BCE). Snapshot giornalieri per utente in EUR.
// Stooq NON piu usabile: dal 2026 richiede API key via captcha e blocca gli script.

async function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  const authHeader = req.headers.get('authorization') || '';
  const url = new URL(req.url);
  if (secret && (authHeader === 'Bearer ' + secret || url.searchParams.get('secret') === secret)) return true;
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return Boolean(data.user);
}

async function fetchYahoo(symbol: string): Promise<{ result: any; status: number }> {
  let lastStatus = 0;
  for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
    try {
      const res = await fetch('https://' + host + '/v8/finance/chart/' + symbol + '?range=5d&interval=1d', {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36' },
        cache: 'no-store',
      });
      lastStatus = res.status;
      if (!res.ok) continue;
      const json = await res.json();
      const result = json && json.chart && json.chart.result && json.chart.result[0];
      if (result) return { result, status: res.status };
    } catch {
      // prova il fallback
    }
  }
  return { result: null, status: lastStatus };
}

export async function GET(req: Request) {
  if (!(await authorized(req))) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }
  const admin = createAdminClient();
  const errors: string[] = [];
  let holdings_checked = 0;
  let prices_updated = 0;

  const { data: holdings } = await admin.from('holdings').select('id, ticker, currency');
  for (const h of holdings || []) {
    holdings_checked++;
    try {
      const symbol = String(h.ticker).toLowerCase();
      const { result, status } = await fetchYahoo(symbol);
      if (!result) { errors.push(h.ticker + ': Yahoo Finance non raggiungibile (http ' + status + ')'); continue; }
      const meta = result.meta || {};
      const closes = (result.indicators && result.indicators.quote && result.indicators.quote[0] && result.indicators.quote[0].close) || [];
      const timestamps = result.timestamp || [];
      let price: number | null = null;
      let priceDate: Date | null = null;
      for (let i = closes.length - 1; i >= 0; i--) {
        if (closes[i] !== null && closes[i] !== undefined) {
          price = closes[i];
          priceDate = timestamps[i] ? new Date(timestamps[i] * 1000) : null;
          break;
        }
      }
      if (price === null && meta.regularMarketPrice) {
        price = meta.regularMarketPrice;
        priceDate = meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000) : null;
      }
      // Yahoo mette il simbolo in meta.symbol (non in result.symbol).
      const symbolOk = String(meta.symbol || result.symbol || '').toLowerCase() === symbol;
      const currencyOk = meta.currency === h.currency;
      const fresh = priceDate ? Date.now() - priceDate.getTime() <= 7 * 24 * 3600 * 1000 : false;
      if (!symbolOk || !currencyOk || !price || price <= 0 || !fresh) {
        errors.push(h.ticker + ': prezzo non verificato (simbolo=' + (meta.symbol || result.symbol || '?') + ' valuta=' + (meta.currency || '?') + ' prezzo=' + price + ' data=' + (priceDate ? priceDate.toISOString() : 'null') + ')');
        continue;
      }
      const { error } = await admin.from('holdings').update({
        current_price: price,
        current_price_currency: h.currency,
        price_source: 'Yahoo Finance',
        price_as_of: priceDate ? priceDate.toISOString() : new Date().toISOString(),
      }).eq('id', h.id);
      if (error) errors.push(h.ticker + ': ' + error.message);
      else prices_updated++;
    } catch (e) {
      errors.push(h.ticker + ': ' + String(e));
    }
  }

  let fx = 0;
  try {
    const res = await fetch('https://api.frankfurter.app/latest?from=EUR&to=USD,GBP,CHF', { cache: 'no-store' });
    const json = await res.json();
    const rates = (json && json.rates) || {};
    const asOf = (json && json.date) || new Date().toISOString().slice(0, 10);
    for (const cur of Object.keys(rates)) {
      const eurRate = Number(rates[cur]);
      if (!eurRate) continue;
      const { error } = await admin.from('fx_rates').upsert({
        base_currency: cur,
        quote_currency: 'EUR',
        rate: 1 / eurRate,
        source: 'Frankfurter (BCE)',
        as_of: asOf,
      }, { onConflict: 'base_currency,quote_currency,as_of' });
      if (!error) fx++;
      else errors.push('fx ' + cur + ': ' + error.message);
    }
  } catch (e) {
    errors.push('Frankfurter: ' + String(e));
  }

  const { data: fxRows } = await admin.from('fx_rates').select('base_currency, rate, as_of').order('as_of', { ascending: false });
  const fxMap: Record<string, number> = { EUR: 1 };
  for (const row of fxRows || []) {
    if (!(row.base_currency in fxMap)) fxMap[row.base_currency] = Number(row.rate);
  }
  const { data: allHoldings } = await admin.from('holdings').select('user_id, quantity, average_price, currency, current_price, current_price_currency');
  const byUser: Record<string, any[]> = {};
  for (const h of allHoldings || []) {
    if (!byUser[h.user_id]) byUser[h.user_id] = [];
    byUser[h.user_id].push(h);
  }
  let snapshots = 0;
  const today = new Date().toISOString().slice(0, 10);
  for (const userId of Object.keys(byUser)) {
    let totalValue = 0;
    let totalCost = 0;
    let hasPrice = false;
    for (const h of byUser[userId]) {
      const costRate = fxMap[h.currency];
      if (costRate) totalCost += Number(h.quantity) * Number(h.average_price) * costRate;
      if (h.current_price !== null && h.current_price !== undefined) {
        const priceRate = fxMap[h.current_price_currency || h.currency];
        if (priceRate) {
          totalValue += Number(h.quantity) * Number(h.current_price) * priceRate;
          hasPrice = true;
        }
      }
    }
    if (!hasPrice) continue;
    const totalReturnPct = totalCost > 0 ? ((totalValue - totalCost) / totalCost) * 100 : 0;
    const { error } = await admin.from('snapshots').upsert(
      { user_id: userId, snapshot_date: today, total_value_eur: totalValue, total_return_pct: totalReturnPct },
      { onConflict: 'user_id,snapshot_date' }
    );
    if (error) errors.push('snapshot ' + userId + ': ' + error.message);
    else snapshots++;
  }

  return NextResponse.json({ ok: true, holdings_checked, prices_updated, snapshots, fx, errors });
}
