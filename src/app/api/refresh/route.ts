import { NextResponse } from 'next/server';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { checkGuardrails, DEFAULT_GUARDRAILS } from '@/lib/guardrails';
import { fetchEdgarFacts, companyFactsUrl, EDGAR_SOURCE_NAME } from '@/lib/edgar';
import { fetchFundamentals } from '@/lib/fundamentals';
import { computeDividendQuality } from '@/lib/dividend-quality';

export const dynamic = 'force-dynamic';

// Aggiornamento giornaliero prezzi + cambi + snapshot + scenari + dividendi
// (Vercel Cron alle 07:25, vedi vercel.json; richiamabile anche da utente loggato).
// Prezzi e range 52 settimane: Yahoo Finance chart API (query1, fallback query2), simbolo in minuscolo.
// Cambi: Frankfurter (BCE). Snapshot giornalieri per utente in EUR.
// Scenari: studio del team da range 52 settimane + target consenso (company_data) quando disponibile.
// Dividendi: eventi Yahoo Finance degli ultimi 365 giorni, importo per azione x quantita.
// Stooq NON piu usabile: dal 2026 richiede API key via captcha e blocca gli script.

const AUTO_SCENARIO_SOURCE = 'Yahoo Finance (range 52 settimane) — automatico';
const PLACEHOLDER_SCENARIO_SOURCE = 'Modello interno / consenso analisti (citare la fonte)';
const AUTO_DIVIDEND_SOURCE = 'Yahoo Finance (automatico)';

// Provenienza dell'arricchimento EDGAR (VOCE 2): quando EDGAR riempie solo
// alcuni campi nulli di una riga manuale/bilancio, la riga NON viene
// rietichettata come "SEC EDGAR" — la fonte originale resta e si aggiunge
// una nota con i campi riempiti. Scelta fatta perché in company_data c'è
// una sola colonna source_name (niente provenienza per campo senza una
// migrazione di schema): la nota in source_name conserva l'informazione
// senza cambiare lo schema. Se la riga è già interamente EDGAR, la fonte
// resta quella; se la nota esiste già, i campi si uniscono senza duplicati.
function enrichedSourceName(base: string | null, filledFields: string[]): string {
  if (!base || base === EDGAR_SOURCE_NAME) return EDGAR_SOURCE_NAME;
  const m = / \+ SEC EDGAR \(arricchimento: ([^)]*)\)$/.exec(base);
  const prev = m ? m[1].split(',').map((s) => s.trim()).filter(Boolean) : [];
  const all = [...new Set([...prev, ...filledFields])];
  const clean = m ? base.slice(0, m.index) : base;
  return clean + ` + SEC EDGAR (arricchimento: ${all.join(', ')})`;
}

async function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const authHeader = req.headers.get('authorization') || '';
    if (authHeader === `Bearer ${secret}`) return true;
    const url = new URL(req.url);
    if (url.searchParams.get('secret') === secret) return true;
  }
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

export async function GET(req: Request) {
  if (!(await authorized(req))) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }
  const admin = createAdminClient();
  const errors: string[] = [];
  let holdings_checked = 0;
  let prices_updated = 0;
  const scenarioInputs: { id: string; user_id: string; ticker: string; currency: string; quantity: number; price: number; low52: number | null; high52: number | null }[] = [];
  const priceMoves: { user_id: string; ticker: string; currency: string; price: number; prevClose: number; change: number }[] = [];
  const divEventsByHolding = new Map<string, { h: { id: string; user_id: string; ticker: string; currency: string; quantity: number }; events: { date: string; amount: number }[] }>();

  const { data: holdings } = await admin.from('holdings').select('id, user_id, ticker, currency, quantity');
  for (const h of holdings || []) {
    holdings_checked++;
    try {
      const symbol = String(h.ticker).toLowerCase();
      const { result, status } = await fetchYahoo(symbol);
      if (!result) {
        errors.push(h.ticker + ': Yahoo Finance non raggiungibile (http ' + status + ')');
        continue;
      }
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
      const symbolOk = String(meta.symbol || result.symbol || '').toLowerCase() === symbol;
      const currencyOk = meta.currency === h.currency;
      const fresh = priceDate ? Date.now() - priceDate.getTime() <= 7 * 24 * 3600 * 1000 : false;
      if (!symbolOk || !currencyOk || !price || price <= 0 || !fresh) {
        errors.push(h.ticker + ': prezzo non verificato (simbolo=' + (meta.symbol || result.symbol || '?') + ' valuta=' + (meta.currency || '?') + ' prezzo=' + price + ' data=' + (priceDate ? priceDate.toISOString() : 'null') + ')');
        continue;
      }
      const low52 = meta.fiftyTwoWeekLow != null && Number(meta.fiftyTwoWeekLow) > 0 ? Number(meta.fiftyTwoWeekLow) : null;
      const high52 = meta.fiftyTwoWeekHigh != null && Number(meta.fiftyTwoWeekHigh) > 0 ? Number(meta.fiftyTwoWeekHigh) : null;
      let prevClose: number | null = null;
      let seenLast = false;
      for (let i = closes.length - 1; i >= 0; i--) {
        const c = closes[i];
        if (c === null || c === undefined) continue;
        if (!seenLast) { seenLast = true; continue; }
        prevClose = c;
        break;
      }
      if (prevClose !== null && price > 0 && prevClose > 0) {
        priceMoves.push({ user_id: h.user_id, ticker: h.ticker, currency: h.currency, price, prevClose, change: price / prevClose - 1 });
      }
      const { error } = await admin
        .from('holdings')
        .update({
          current_price: price,
          current_price_currency: h.currency,
          price_source: 'Yahoo Finance',
          price_as_of: priceDate ? priceDate.toISOString() : new Date().toISOString(),
        })
        .eq('id', h.id);
      if (error) errors.push(h.ticker + ': ' + error.message);
      else {
        prices_updated++;
        scenarioInputs.push({
          id: h.id,
          user_id: h.user_id,
          ticker: h.ticker,
          currency: h.currency,
          quantity: Number(h.quantity ?? 0),
          price,
          low52,
          high52,
        });
      }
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
      const { error } = await admin.from('fx_rates').upsert(
        {
          base_currency: cur,
          quote_currency: 'EUR',
          rate: 1 / eurRate,
          source: 'Frankfurter (BCE)',
          as_of: asOf,
        },
        { onConflict: 'base_currency,quote_currency,as_of' },
      );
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

  const { data: allHoldings } = await admin.from('holdings').select('id, user_id, ticker, quantity, average_price, currency, current_price, current_price_currency, sector');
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
    if (events.length > 0) divEventsByHolding.set(h.id, { h: { id: h.id, user_id: h.user_id, ticker: h.ticker, currency: h.currency, quantity: h.quantity }, events });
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

  // SEC EDGAR — dati compagnia automatici per i titoli USA (VOCE 2).
  // Solo titoli senza suffisso di borsa (stessa logica di pirEligible in
  // tax.ts: senza suffisso = quotata in USA); i titoli UE restano
  // manuali/bilancio, nessun fetch EDGAR per loro.
  // Regole: si riempiono SOLO i campi mancanti (fcf/eps/total_debt) con i
  // valori dell'ultimo anno fiscale; una riga la cui source contiene
  // "Bilancio" non viene mai toccata; se la riga esiste già con source
  // EDGAR e verified_at di oggi, il fetch viene saltato. Al massimo una
  // chiamata EDGAR per titolo per esecuzione. Errori EDGAR tollerati: il
  // refresh non fallisce se EDGAR non risponde.
  // Provenienza: la source_name originale viene mantenuta con una nota di
  // arricchimento (vedi enrichedSourceName sopra), mai rietichettata come
  // "SEC EDGAR" quando EDGAR riempie solo alcuni campi; source_url si
  // imposta solo se assente (stesso principio "solo campi nulli").
  let edgar_checked = 0;
  let edgar_updated = 0;
  let edgar_skipped = 0;
  try {
    const usTickers = [...new Set((allHoldings || []).map((h: any) => String(h.ticker)).filter((t) => !t.includes('.')))];
    for (const ticker of usTickers) {
      edgar_checked++;
      try {
        const { data: row } = await admin
          .from('company_data')
          .select('id, fcf, eps, total_debt, source_name, source_url, verified_at')
          .eq('ticker', ticker)
          .order('verified_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (row && String(row.source_name || '').includes('Bilancio')) {
          edgar_skipped++;
          continue;
        }
        if (row && String(row.source_name || '').includes('EDGAR') && row.verified_at && String(row.verified_at).slice(0, 10) === today) {
          edgar_skipped++;
          continue;
        }
        const needsFetch = !row || row.fcf == null || row.eps == null || row.total_debt == null;
        if (!needsFetch) {
          edgar_skipped++;
          continue;
        }
        const facts = await fetchEdgarFacts(ticker);
        if (!facts || facts.years.length === 0) {
          errors.push('EDGAR ' + ticker + ': dati non trovati');
          continue;
        }
        const latest = facts.years[facts.years.length - 1];
        const patch: Record<string, any> = {};
        const filled: string[] = [];
        if ((!row || row.fcf == null) && latest.fcf != null) {
          patch.fcf = latest.fcf;
          patch.fcf_currency = 'USD';
          filled.push('fcf');
        }
        if ((!row || row.eps == null) && latest.eps != null) {
          patch.eps = latest.eps;
          patch.eps_currency = 'USD';
          filled.push('eps');
        }
        if ((!row || row.total_debt == null) && latest.debt != null) {
          patch.total_debt = latest.debt;
          patch.debt_currency = 'USD';
          filled.push('total_debt');
        }
        if (Object.keys(patch).length === 0) {
          edgar_skipped++;
          continue;
        }
        if (!row) {
          patch.source_name = EDGAR_SOURCE_NAME;
          patch.source_url = companyFactsUrl(facts.cik);
        } else {
          patch.source_name = enrichedSourceName(row.source_name, filled);
          if (!row.source_url) patch.source_url = companyFactsUrl(facts.cik);
        }
        patch.verified_at = new Date().toISOString();
        if (!row) {
          patch.ticker = ticker;
          patch.name = facts.name;
          const { error } = await admin.from('company_data').insert(patch);
          if (error) errors.push('EDGAR ' + ticker + ': ' + error.message);
          else edgar_updated++;
        } else {
          const { error } = await admin.from('company_data').update(patch).eq('id', row.id);
          if (error) errors.push('EDGAR ' + ticker + ': ' + error.message);
          else edgar_updated++;
        }
        // Fair access SEC: max 10 richieste/secondo; qui ne bastano poche.
        await new Promise((r) => setTimeout(r, 200));
      } catch (e) {
        errors.push('EDGAR ' + ticker + ': ' + String(e));
      }
    }
  } catch (e) {
    errors.push('EDGAR: ' + String(e));
  }

  // Avvisi intelligenti (Fase 2, punto 4): qualita' del dividendo.
  // Per ogni holding si ricalcola il punteggio con gli stessi dati della home
  // (fondamentali Yahoo a 11 anni + company_data: EPS, debito, FCF) e lo si
  // confronta con l'ultimo salvato in holdings (last_quality_score,
  // last_quality_verdict, last_payout_eps, last_dividend_cut_year). I campi
  // salvati si aggiornano a ogni run, con o senza avviso. Un solo avviso
  // 'qualita' per holding al giorno, con tutte le condizioni scattate nel
  // messaggio. Primo run dopo la migration: solo baseline, nessun avviso
  // (tranne payout sopra soglia e taglio dividendo, che sono soglie assolute
  // e vanno segnalati anche alla prima misurazione). Errori tollerati: il
  // refresh non fallisce se la qualita' di un titolo non e' calcolabile.
  let quality_checked = 0;
  let quality_alerts = 0;
  const qualityQueue: { user_id: string; ticker: string; type: string; message: string }[] = [];
  try {
    const { data: tracked } = await admin
      .from('holdings')
      .select('id, user_id, ticker, last_quality_score, last_quality_verdict, last_payout_eps, last_dividend_cut_year');
    const { data: companyRows } = await admin
      .from('company_data')
      .select('ticker, eps, total_debt, fcf')
      .order('verified_at', { ascending: false });
    const companyByTicker = new Map<string, any>();
    for (const c of companyRows || []) {
      if (!companyByTicker.has(c.ticker)) companyByTicker.set(c.ticker, c);
    }
    const VERDICT_RANK: Record<string, number> = { Eccellente: 4, Buono: 3, Medio: 2, Debole: 1 };
    for (const h of tracked || []) {
      try {
        const f = await fetchFundamentals(String(h.ticker));
        if (!f) {
          errors.push('qualita ' + h.ticker + ': fondamentali non disponibili');
          continue;
        }
        const cd = companyByTicker.get(String(h.ticker));
        const eps = cd?.eps != null ? Number(cd.eps) : null;
        const q = computeDividendQuality({
          dividendGrowth5y: f.dividendGrowth5y,
          dividendStreakYears: f.dividendStreakYears,
          ttmDividend: f.ttmDividend,
          eps,
          totalDebt: cd?.total_debt != null ? Number(cd.total_debt) : null,
          fcf: cd?.fcf != null ? Number(cd.fcf) : null,
        });
        const payout = eps !== null && eps > 0 && f.ttmDividend > 0 ? f.ttmDividend / eps : null;
        // Taglio dividendo: somma dividendi dell'ultimo anno solare completo
        // contro l'anno precedente (eventi Yahoo reali). Se l'ultimo anno non
        // ha eventi, vale 0 (dividendo sospeso); serve che l'anno precedente
        // abbia dividendi reali, altrimenti non c'e' storia da confrontare.
        const currentYear = new Date().getFullYear();
        const byYear = new Map<number, number>();
        for (const ev of f.dividendEvents) {
          const y = Number(ev.date.slice(0, 4));
          if (y < currentYear) byYear.set(y, (byYear.get(y) ?? 0) + ev.amount);
        }
        const lastYear = currentYear - 1;
        const prevYear = currentYear - 2;
        const cutLast = byYear.get(lastYear) ?? 0;
        const cutPrev = byYear.get(prevYear) ?? 0;
        const cutYear = byYear.has(prevYear) && cutPrev > 0 && cutLast < cutPrev ? lastYear : null;

        const prevScore = h.last_quality_score != null ? Number(h.last_quality_score) : null;
        const prevVerdict = typeof h.last_quality_verdict === 'string' ? h.last_quality_verdict : null;
        const prevPayout = h.last_payout_eps != null ? Number(h.last_payout_eps) : null;
        const reasons: string[] = [];
        if (q.score !== null && prevScore !== null && prevScore - q.score >= 15) {
          reasons.push(
            `${h.ticker}: qualità del dividendo scesa da ${Math.round(prevScore)} a ${Math.round(q.score)} (−${Math.round(prevScore - q.score)} punti).`,
          );
        }
        if (payout !== null && payout > 0.8 && (prevPayout === null || prevPayout <= 0.8)) {
          reasons.push(
            `${h.ticker}: payout su EPS al ${Math.round(payout * 100)}%, sopra la soglia dell'80% (dividendo ${f.ttmDividend.toFixed(2)} per azione, EPS ${eps !== null ? eps.toFixed(2) : 'n.d.'}).`,
          );
        }
        if (
          q.verdict !== 'n.d.' &&
          prevVerdict !== null &&
          VERDICT_RANK[prevVerdict] != null &&
          VERDICT_RANK[q.verdict] != null &&
          VERDICT_RANK[q.verdict] < VERDICT_RANK[prevVerdict]
        ) {
          reasons.push(
            `${h.ticker}: giudizio qualità peggiorato da ${prevVerdict} a ${q.verdict} (punteggio ${Math.round(q.score ?? 0)}).`,
          );
        }
        if (cutYear !== null && h.last_dividend_cut_year !== cutYear) {
          const pct = Math.round((1 - cutLast / cutPrev) * 100);
          reasons.push(
            `${h.ticker}: dividendo tagliato — nel ${cutYear} ${cutLast.toFixed(2)} per azione contro ${cutPrev.toFixed(2)} nel ${prevYear} (−${pct}%).`,
          );
        }

        const patch: Record<string, any> = {
          last_quality_score: q.score,
          last_quality_verdict: q.verdict === 'n.d.' ? null : q.verdict,
          last_payout_eps: payout,
          quality_checked_at: new Date().toISOString(),
        };
        if (cutYear !== null) patch.last_dividend_cut_year = cutYear;
        const { error } = await admin.from('holdings').update(patch).eq('id', h.id);
        if (error) errors.push('qualita ' + h.ticker + ': ' + error.message);
        else quality_checked++;
        if (reasons.length > 0) {
          qualityQueue.push({ user_id: h.user_id, ticker: h.ticker, type: 'qualita', message: reasons.join(' ') });
        }
      } catch (e) {
        errors.push('qualita ' + h.ticker + ': ' + String(e));
      }
    }
  } catch (e) {
    errors.push('qualita: ' + String(e));
  }

  // Guardrail di costruzione: pesi per posizione/settore e rendimento minimo.
  // Avvisi sulla watchlist: movimento oltre il 5% o prezzo vicino al minimo
  // a 52 settimane (entro il 5% sopra il minimo).
  let guardrails_checked = 0;
  let watchlist_checked = 0;
  const guardrailQueue: { user_id: string; ticker: string; type: string; message: string }[] = [];
  const watchlistQueue: { user_id: string; ticker: string; type: string; message: string }[] = [];
  try {
    const { data: profilesRows } = await admin.from('profiles').select('id, max_position_weight, max_sector_weight, min_yield');
    const thresholdsByUser = new Map((profilesRows || []).map((p: any) => [p.id, {
      maxPositionWeight: Number(p.max_position_weight ?? DEFAULT_GUARDRAILS.maxPositionWeight),
      maxSectorWeight: Number(p.max_sector_weight ?? DEFAULT_GUARDRAILS.maxSectorWeight),
      minYield: Number(p.min_yield ?? DEFAULT_GUARDRAILS.minYield),
    }]));
    const priceByHoldingId = new Map(scenarioInputs.map((s) => [s.id, s.price]));
    const byUserValue: Record<string, { total: number; items: { ticker: string; sector: string | null; value: number; yieldPct: number | null; paysDividends: boolean }[] }> = {};
    for (const h of allHoldings || []) {
      if (h.current_price === null || h.current_price === undefined) continue;
      const rate = fxMap[h.current_price_currency || h.currency];
      if (!rate) continue;
      const value = Number(h.quantity) * Number(h.current_price) * rate;
      if (!byUserValue[h.user_id]) byUserValue[h.user_id] = { total: 0, items: [] };
      byUserValue[h.user_id].total += value;
      const divs = divEventsByHolding.get((h as any).id);
      const ttm = divs ? divs.events.reduce((s, e) => s + e.amount, 0) : 0;
      const price = priceByHoldingId.get((h as any).id);
      byUserValue[h.user_id].items.push({
        ticker: h.ticker,
        sector: (h as any).sector ?? null,
        value,
        yieldPct: price && price > 0 && ttm > 0 ? (ttm / price) * 100 : null,
        paysDividends: (divs?.events.length ?? 0) > 0,
      });
    }
    for (const [userId, data] of Object.entries(byUserValue)) {
      if (data.total <= 0) continue;
      guardrails_checked++;
      const thresholds = thresholdsByUser.get(userId) ?? DEFAULT_GUARDRAILS;
      const breaches = checkGuardrails(data.items.map((i) => ({ ...i, weightPct: (i.value / data.total) * 100 })), thresholds);
      for (const b of breaches) {
        guardrailQueue.push({ user_id: userId, ticker: b.ticker, type: 'guardrail', message: `Guardrail: ${b.message}` });
      }
    }
  } catch (e) {
    errors.push('guardrail: ' + String(e));
  }
  try {
    const { data: watchRows } = await admin.from('watchlist').select('user_id, ticker, target_price');
    for (const w of watchRows || []) {
      watchlist_checked++;
      try {
        const { result } = await fetchYahoo(String(w.ticker).toLowerCase());
        if (!result) continue;
        const meta = result.meta || {};
        const closes = (result.indicators?.quote?.[0]?.close ?? []) as (number | null)[];
        let last: number | null = null;
        let prev: number | null = null;
        for (let i = closes.length - 1; i >= 0; i--) {
          const c = closes[i];
          if (c === null || c === undefined) continue;
          if (last === null) { last = c; continue; }
          prev = c;
          break;
        }
        const low52 = meta.fiftyTwoWeekLow != null && Number(meta.fiftyTwoWeekLow) > 0 ? Number(meta.fiftyTwoWeekLow) : null;
        const target = (w as any).target_price != null ? Number((w as any).target_price) : null;
        if (last !== null && target !== null && target > 0 && last <= target) {
          watchlistQueue.push({ user_id: w.user_id, ticker: w.ticker, type: 'watchlist', message: `Watchlist ${w.ticker}: ha raggiunto il prezzo obiettivo d'acquisto di ${target.toFixed(2)} ${meta.currency || ''} (ora ${last.toFixed(2)})` });
        } else if (last !== null && prev !== null && prev > 0 && Math.abs(last / prev - 1) >= 0.05) {
          watchlistQueue.push({ user_id: w.user_id, ticker: w.ticker, type: 'watchlist', message: `Watchlist ${w.ticker}: ${last / prev - 1 >= 0 ? '+' : ''}${((last / prev - 1) * 100).toFixed(1)}% oggi (da ${prev.toFixed(2)} a ${last.toFixed(2)} ${meta.currency || ''})` });
        } else if (last !== null && low52 !== null && last <= low52 * 1.05) {
          watchlistQueue.push({ user_id: w.user_id, ticker: w.ticker, type: 'watchlist', message: `Watchlist ${w.ticker}: vicino al minimo a 52 settimane (${last.toFixed(2)} ${meta.currency || ''}, minimo ${low52.toFixed(2)})` });
        }
      } catch (e) {
        errors.push('watchlist ' + w.ticker + ': ' + String(e));
      }
    }
  } catch (e) {
    errors.push('watchlist: ' + String(e));
  }

  let alerts_created = 0;
  try {
    const todayStart = new Date(today + 'T00:00:00Z').toISOString();
    const { data: existingAlerts } = await admin.from('alerts').select('user_id, ticker, type').gte('created_at', todayStart);
    const seen = new Set((existingAlerts || []).map((a: any) => `${a.user_id}|${a.ticker}|${a.type}`));
    const queue: { user_id: string; ticker: string; type: string; message: string }[] = [];
    for (const m of priceMoves) {
      if (Math.abs(m.change) >= 0.05) {
        queue.push({
          user_id: m.user_id,
          ticker: m.ticker,
          type: 'movimento',
          message: `${m.ticker}: ${m.change >= 0 ? '+' : ''}${(m.change * 100).toFixed(1)}% oggi (da ${m.prevClose.toFixed(2)} a ${m.price.toFixed(2)} ${m.currency})`,
        });
      }
    }
    for (const h of scenarioInputs) {
      const { data: sc } = await admin.from('scenarios').select('scenario, target_price').eq('holding_id', h.id);
      const bear = (sc || []).find((s: any) => s.scenario === 'bear');
      const bull = (sc || []).find((s: any) => s.scenario === 'bull');
      if (bull && Number(bull.target_price) > 0 && h.price >= Number(bull.target_price)) {
        queue.push({ user_id: h.user_id, ticker: h.ticker, type: 'target', message: `${h.ticker}: ha raggiunto il target bull di ${Number(bull.target_price).toFixed(2)} ${h.currency} (prezzo ${h.price.toFixed(2)})` });
      } else if (bear && Number(bear.target_price) > 0 && h.price <= Number(bear.target_price)) {
        queue.push({ user_id: h.user_id, ticker: h.ticker, type: 'target', message: `${h.ticker}: è sotto il target bear di ${Number(bear.target_price).toFixed(2)} ${h.currency} (prezzo ${h.price.toFixed(2)})` });
      }
    }
    for (const { h, events } of divEventsByHolding.values()) {
      if (events.length === 0) continue;
      const last = events[events.length - 1];
      const quarterly = events.length >= 3;
      const next = new Date(last.date + 'T00:00:00Z');
      next.setUTCMonth(next.getUTCMonth() + (quarterly ? 3 : 12));
      const daysAhead = Math.round((next.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
      if (daysAhead >= 0 && daysAhead <= 7) {
        queue.push({
          user_id: h.user_id,
          ticker: h.ticker,
          type: 'dividendo',
          message: `${h.ticker}: dividendo atteso intorno al ${next.toISOString().slice(0, 10)} (stimato: ${last.amount.toFixed(2)} ${h.currency} per azione × ${h.quantity} azioni)`,
        });
      }
    }
    for (const a of guardrailQueue) queue.push(a);
    for (const a of watchlistQueue) queue.push(a);
    for (const a of qualityQueue) queue.push(a);
    for (const a of queue) {
      const key = `${a.user_id}|${a.ticker}|${a.type}`;
      if (seen.has(key)) continue;
      const { error } = await admin.from('alerts').insert(a);
      if (!error) {
        alerts_created++;
        seen.add(key);
        if (a.type === 'qualita') quality_alerts++;
      }
    }
  } catch (e) {
    errors.push('avvisi: ' + String(e));
  }

  return NextResponse.json({ ok: true, holdings_checked, prices_updated, snapshots, fx, scenarios, dividends_found, dividends_inserted, alerts_created, guardrails_checked, watchlist_checked, edgar_checked, edgar_updated, edgar_skipped, quality_checked, quality_alerts, errors });
}
