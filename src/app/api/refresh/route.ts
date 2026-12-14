import { NextResponse } from 'next/server';
import { createClient, createAdminClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

// Aggiornamento giornaliero prezzi + cambi + notizie + snapshot + scenari + dividendi
// (Vercel Cron alle 07:25, vedi vercel.json; richiamabile anche da admin loggato).
// Prezzi e range 52 settimane: Yahoo Finance chart API (query1, fallback query2), simbolo in minuscolo.
// Cambi: Frankfurter (BCE). Notizie: Google News RSS. Snapshot giornalieri per utente in EUR.
// Scenari: studio del team da range 52 settimane + target consenso (company_data) quando disponibile.
// Dividendi: eventi Yahoo Finance degli ultimi 365 giorni, importo per azione x quantita.
// Stooq NON piu usabile: dal 2026 richiede API key via captcha e blocca gli script.

const AUTO_SCENARIO_SOURCE = 'Yahoo Finance (range 52 settimane) — automatico';
const PLACEHOLDER_SCENARIO_SOURCE = 'Modello interno / consenso analisti (citare la fonte)';
const AUTO_DIVIDEND_SOURCE = 'Yahoo Finance (automatico)';

async function authorized(req: Request) {
  const secret = process.env.REFRESH_SECRET;
  if (secret && req.headers.get('x-refresh-secret') === secret) return true;
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return !!data.user;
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

// Dividendi Yahoo Finance (ultimi 365 giorni): chiave 'dividends', non 'dividend'.
async function fetchYahooDividends(symbol: string): Promise<{ date: string; amount: number }[]> {
  const period2 = Math.floor(Date.now() / 1000);
  const period1 = period2 - 365 * 24 * 3600;
  for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
    try {
      const res = await fetch(
        'https://' + host + '/v8/finance/chart/' + symbol + '?period1=' + period1 + '&period2=' + period2 + '&interval=1d&events=div',
        {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36' },
          cache: 'no-store',
        },
      );
      if (!res.ok) continue;
      const json = await res.json();
      const result = json && json.chart && json.chart.result && json.chart.result[0];
      const dividends = (result && result.events && result.events.dividends) || {};
      const events = Object.values(dividends)
        .map((d: any) => ({ date: new Date(Number(d.date) * 1000).toISOString().slice(0, 10), amount: Number(d.amount) }))
        .filter((e) => e.date && e.amount > 0);
      events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      return events;
    } catch {
      // prova il fallback
    }
  }
  return [];
}

async function fetchFrankfurter(): Promise<Record<string, number>> {
  const rates: Record<string, number> = {};
  try {
    const res = await fetch('https://api.frankfurter.dev/v1/latest?base=EUR', { cache: 'no-store' });
    if (!res.ok) return rates;
    const json = await res.json();
    for (const [currency, rate] of Object.entries(json.rates || {})) {
      if (typeof rate === 'number' && rate > 0) rates[currency] = 1 / rate;
    }
  } catch {
    // cambi non disponibili: si usano i valori gia salvati
  }
  return rates;
}

async function fetchGoogleNews(tickers: string[]): Promise<any[]> {
  const items: any[] = [];
  for (const ticker of tickers) {
    try {
      const url = 'https://news.google.com/rss/search?q=' + encodeURIComponent(ticker + ' azioni') + '&hl=it&gl=IT&ceid=IT:it';
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) continue;
      const xml = await res.text();
      const entryRegex = /<item>([\s\S]*?)<\/item>/g;
      let match: RegExpExecArray | null;
      let count = 0;
      while ((match = entryRegex.exec(xml)) && count < 3) {
        const block = match[1];
        const title = /<title>([\s\S]*?)<\/title>/.exec(block)?.[1] || '';
        const link = /<link>([\s\S]*?)<\/link>/.exec(block)?.[1] || '';
        const pubDate = /<pubDate>([\s\S]*?)<\/pubDate>/.exec(block)?.[1] || '';
        const cleanTitle = title.replace(/<!\[CDATA\[|\]\]>/g, '').trim();
        if (!cleanTitle || !link) continue;
        items.push({ ticker, title: cleanTitle, url: link.trim(), published_at: pubDate ? new Date(pubDate).toISOString() : new Date().toISOString() });
        count++;
      }
    } catch {
      // notizie non disponibili per questo ticker
    }
  }
  return items;
}

export async function GET(req: Request) {
  if (!(await authorized(req))) return NextResponse.json({ ok: false, error: 'Non autorizzato' }, { status: 401 });
  const admin = createAdminClient();
  const errors: string[] = [];

  const { data: holdings, error: holdingsError } = await admin.from('holdings').select('id, user_id, ticker, currency, quantity');
  if (holdingsError) return NextResponse.json({ ok: false, error: holdingsError.message }, { status: 500 });

  let holdings_checked = 0;
  let prices_updated = 0;
  const tickers: string[] = [];
  const scenarioInputs: { id: string; user_id: string; ticker: string; currency: string; quantity: number; price: number; low52: number | null; high52: number | null }[] = [];

  for (const h of holdings || []) {
    holdings_checked++;
    const symbol = (h.ticker || '').toLowerCase();
    if (!symbol) continue;
    if (!tickers.includes(h.ticker)) tickers.push(h.ticker);
    try {
      const { result, status } = await fetchYahoo(symbol);
      if (!result || !result.meta) {
        errors.push('Yahoo ' + h.ticker + ': nessun dato (HTTP ' + status + ')');
        continue;
      }
      const meta = result.meta;
      if (String(meta.symbol || '').toLowerCase() !== symbol) {
        errors.push('Yahoo ' + h.ticker + ': simbolo non verificato (' + meta.symbol + ')');
        continue;
      }
      const currency = String(meta.currency || '').toUpperCase();
      if (currency && currency !== String(h.currency || '').toUpperCase()) {
        errors.push('Yahoo ' + h.ticker + ': valuta non verificata (' + currency + ' vs ' + h.currency + ')');
        continue;
      }
      const quote = (result.indicators && result.indicators.quote && result.indicators.quote[0] && result.indicators.quote[0].close) || [];
      const timestamps = result.timestamp || [];
      let latestPrice: number | null = null;
      let latestTs = 0;
      for (let i = quote.length - 1; i >= 0; i--) {
        if (quote[i] != null && timestamps[i]) {
          latestPrice = Number(quote[i]);
          latestTs = Number(timestamps[i]);
          break;
        }
      }
      if (latestPrice === null || !(latestPrice > 0)) {
        errors.push('Yahoo ' + h.ticker + ': prezzo non valido');
        continue;
      }
      if (latestTs && Date.now() / 1000 - latestTs > 7 * 24 * 3600) {
        errors.push('Yahoo ' + h.ticker + ': quotazione vecchia');
        continue;
      }
      const low52 = meta.fiftyTwoWeekLow != null && Number(meta.fiftyTwoWeekLow) > 0 ? Number(meta.fiftyTwoWeekLow) : null;
      const high52 = meta.fiftyTwoWeekHigh != null && Number(meta.fiftyTwoWeekHigh) > 0 ? Number(meta.fiftyTwoWeekHigh) : null;
      const { error } = await admin
        .from('holdings')
        .update({ current_price: latestPrice, current_price_currency: currency || h.currency, updated_at: new Date().toISOString() })
        .eq('id', h.id);
      if (error) {
        errors.push('holdings ' + h.ticker + ': ' + error.message);
        continue;
      }
      prices_updated++;
      scenarioInputs.push({
        id: h.id,
        user_id: h.user_id,
        ticker: h.ticker,
        currency: currency || h.currency,
        quantity: Number(h.quantity ?? 0),
        price: latestPrice,
        low52,
        high52,
      });
    } catch (e) {
      errors.push('Yahoo ' + h.ticker + ': ' + String(e));
    }
  }

  const fx = await fetchFrankfurter();
  const fxMap: Record<string, number> = { EUR: 1 };
  let fxUpdated = 0;
  for (const [currency, rate] of Object.entries(fx)) {
    if (currency === 'EUR') continue;
    fxMap[currency] = rate;
    const { error } = await admin.from('fx_rates').upsert(
      { base_currency: currency, rate, as_of: new Date().toISOString() },
      { onConflict: 'base_currency' },
    );
    if (!error) fxUpdated++;
    else errors.push('fx ' + currency + ': ' + error.message);
  }

  const news = await fetchGoogleNews(tickers);
  let newsInserted = 0;
  for (const item of news) {
    const { error } = await admin.from('news_items').upsert(
      { ticker: item.ticker, title: item.title, url: item.url, published_at: item.published_at, source: 'Google News' },
      { onConflict: 'ticker,url' },
    );
    if (!error) newsInserted++;
    else errors.push('news ' + item.ticker + ': ' + error.message);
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
      { onConflict: 'user_id,snapshot_date' },
    );
    if (error) errors.push('snapshot ' + userId + ': ' + error.message);
    else snapshots++;
  }

  // Scenari automatici (studio del team): range 52 settimane + target consenso quando disponibile.
  // Uno scenario manuale vero (fonte diversa da quella automatica e da quella segnaposto) non viene mai toccato.
  let scenarios = 0;
  for (const h of scenarioInputs) {
    if (h.low52 == null || h.high52 == null || !(h.high52 > h.low52)) continue;
    let consensus: number | null = null;
    try {
      const { data: company } = await admin
        .from('company_data')
        .select('consensus_target')
        .eq('ticker', h.ticker)
        .not('consensus_target', 'is', null)
        .order('verified_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (company && Number(company.consensus_target) > 0) consensus = Number(company.consensus_target);
    } catch (e) {
      errors.push('company_data ' + h.ticker + ': ' + String(e));
    }
    const base = consensus !== null ? consensus : (h.low52 + h.high52) / 2;
    const bear = Math.min(h.low52, base * 0.9);
    const bull = Math.max(h.high52, base * 1.1);
    const method = 'Metodo del team: consenso come base quando disponibile, altrimenti range reale 52 settimane (Yahoo Finance).';
    const rows = [
      { scenario: 'bear', target_price: bear, probability: 0.25, rationale: 'Bear: minimo 52 settimane (' + h.low52 + ' ' + h.currency + '). ' + method },
      {
        scenario: 'base',
        target_price: base,
        probability: 0.5,
        rationale:
          (consensus !== null
            ? 'Base: target consenso (' + consensus + ' ' + h.currency + '). '
            : 'Base: valore centrale del range 52 settimane (' + base.toFixed(2) + ' ' + h.currency + '). ') + method,
      },
      { scenario: 'bull', target_price: bull, probability: 0.25, rationale: 'Bull: massimo 52 settimane (' + h.high52 + ' ' + h.currency + '). ' + method },
    ];
    for (const row of rows) {
      const { data: existing } = await admin.from('scenarios').select('source').eq('holding_id', h.id).eq('scenario', row.scenario).maybeSingle();
      if (existing && existing.source && existing.source !== AUTO_SCENARIO_SOURCE && existing.source !== PLACEHOLDER_SCENARIO_SOURCE) continue;
      const { error } = await admin.from('scenarios').upsert(
        {
          user_id: h.user_id,
          holding_id: h.id,
          scenario: row.scenario,
          target_price: row.target_price,
          target_currency: h.currency,
          probability: row.probability,
          horizon_months: 12,
          rationale: row.rationale,
          source: AUTO_SCENARIO_SOURCE,
        },
        { onConflict: 'holding_id,scenario' },
      );
      if (error) errors.push('scenarios ' + h.ticker + ' ' + row.scenario + ': ' + error.message);
      else scenarios++;
    }
  }

  // Dividendi automatici: eventi Yahoo Finance degli ultimi 365 giorni, mai duplicati (stessa holding + stessa data).
  let dividends_found = 0;
  let dividends_inserted = 0;
  for (const h of scenarioInputs) {
    if (!(h.quantity > 0)) continue;
    let events: { date: string; amount: number }[] = [];
    try {
      events = await fetchYahooDividends(h.ticker.toLowerCase());
    } catch (e) {
      errors.push('dividendi ' + h.ticker + ': ' + String(e));
      continue;
    }
    dividends_found += events.length;
    if (events.length === 0) continue;
    const { data: existingDivs } = await admin.from('dividends').select('payment_date').eq('holding_id', h.id);
    const existingDates = new Set((existingDivs || []).map((d: any) => d.payment_date));
    for (const ev of events) {
      if (existingDates.has(ev.date)) continue;
      const { error } = await admin.from('dividends').insert({
        user_id: h.user_id,
        holding_id: h.id,
        ticker: h.ticker,
        amount: ev.amount * h.quantity,
        currency: h.currency,
        payment_date: ev.date,
        source: AUTO_DIVIDEND_SOURCE,
      });
      if (error) errors.push('dividendi ' + h.ticker + ' ' + ev.date + ': ' + error.message);
      else {
        dividends_inserted++;
        existingDates.add(ev.date);
      }
    }
  }

  return NextResponse.json({ ok: true, holdings_checked, prices_updated, snapshots, fx: fxUpdated, scenarios, dividends_found, dividends_inserted, errors });
}
